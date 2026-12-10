import { isIP, isIPv4, isIPv6 } from 'node:net';

import { createCounter, createLimiter, createQuota, type Quota } from '@moxon/limiter';
import type { NextFunction, Request, Response } from 'express';

import { getPlan, globalLimit, plans } from '../config/plans.js';
import {
    RATE_LIMIT_HOUR,
    RATE_LIMIT_IPV6_NETWORK,
    RATE_LIMIT_IPV6_PREFIX,
    RATE_LIMIT_NETWORK_FACTOR,
    RATE_LIMIT_WINDOW,
    SESSION_TTL,
} from '../constants.js';
import { ipLimits } from '../storage/index.js';
import { error } from '../utils/response.js';

export interface RateLimiterOptions {
    now?: () => number;
    burst?: boolean;
    global?: number;
    limits?: Quota;
}

/**
 * Expands an IPv6 address into its eight 16-bit groups.
 *
 * @param address - IPv6 address accepted by node:net, without a zone index
 * @returns The eight groups, in lowercase hex without leading zeros
 */
function expandIPv6(address: string): string[] {
    let text = address.toLowerCase();
    const last = text.lastIndexOf(':');
    const tail = text.slice(last + 1);

    if (isIPv4(tail)) {
        const [a = 0, b = 0, c = 0, d = 0] = tail.split('.').map(Number);
        text = `${text.slice(0, last + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    }

    const [head = '', rest] = text.split('::');
    const left = head ? head.split(':') : [];
    const right = rest ? rest.split(':') : [];
    const fill = rest === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0');

    return [...left, ...fill, ...right].map((group) => parseInt(group, 16).toString(16));
}

/**
 * Tells whether expanded IPv6 groups hold an IPv4-mapped address.
 *
 * @param groups - The eight groups returned by expandIPv6
 * @returns true for ::ffff:a.b.c.d in any spelling
 */
function isMapped(groups: string[]): boolean {
    return groups.slice(0, 5).every((group) => group === '0') && groups[5] === 'ffff';
}

/**
 * Derives the key a client is rate limited under.
 *
 * An IPv4-mapped IPv6 address counts as its IPv4 form, so a dual-stack socket
 * and a proxy header naming the same caller share one quota. Any other IPv6
 * address counts as its /64 prefix, the block a single subscriber is usually
 * handed, so rotating addresses inside it does not reset the quota.
 *
 * @param ip - Client address as resolved by Express
 * @returns The IPv4 address, the IPv6 prefix, or the input unchanged when it is not an IP address
 */
export function clientKey(ip: string): string {
    const address = ip.split('%')[0] ?? '';
    if (!isIPv6(address)) return ip;

    const groups = expandIPv6(address);
    if (isMapped(groups)) {
        const high = parseInt(groups[6]!, 16);
        const low = parseInt(groups[7]!, 16);
        return [high >> 8, high & 255, low >> 8, low & 255].join('.');
    }

    return `${groups.slice(0, RATE_LIMIT_IPV6_PREFIX / 16).join(':')}::/${RATE_LIMIT_IPV6_PREFIX}`;
}

/**
 * Derives the IPv6 network a client belongs to, the largest block one subscriber is usually handed.
 *
 * @param ip - Client address as resolved by Express
 * @returns The /48 prefix of an IPv6 address, or null for IPv4, IPv4-mapped and non-IP input
 */
export function networkKey(ip: string): string | null {
    const address = ip.split('%')[0] ?? '';
    if (!isIPv6(address)) return null;

    const groups = expandIPv6(address);
    if (isMapped(groups)) return null;
    return `${groups.slice(0, RATE_LIMIT_IPV6_NETWORK / 16).join(':')}::/${RATE_LIMIT_IPV6_NETWORK}`;
}

/**
 * Builds a rate limiting middleware with its own counters.
 *
 * A request is checked against the instance-wide hourly budget, then against
 * the burst window and the hourly quota of its plan for its client key, and an
 * IPv6 client also against a larger quota for its whole /48 network. Only a
 * request that passes every check uses the instance-wide and network budgets,
 * so a client being refused cannot exhaust them for everybody else. A forged
 * proxy header that is not an IP address counts as the socket peer instead.
 * The counters are the limiters of @moxon/limiter, all driven by the clock.
 *
 * @param options - Clock, burst switch, instance-wide budget and hourly quota, each with a production default; the quota must be created with countRefused: true
 * @returns An Express middleware enforcing the limits
 */
export function createRateLimiter(
    options: RateLimiterOptions = {},
): (req: Request, res: Response, next: NextFunction) => void {
    const { now = Date.now, burst = true, global = globalLimit, limits = ipLimits } = options;
    const fallback = plans.default!;

    // Placeholder caps, since every call passes the cap of the plan of its request
    const bursts = createLimiter({ window: RATE_LIMIT_WINDOW, client: fallback.burst, countRefused: true });
    const networks = createQuota({ window: RATE_LIMIT_HOUR, limit: fallback.hourly });
    const budget = createCounter({ window: SESSION_TTL, limit: fallback.hourly, start: now() });

    setInterval(() => {
        const time = now();
        bursts.sweep(time);
        limits.sweep(time);
        networks.sweep(time);
    }, SESSION_TTL).unref();

    return (req: Request, res: Response, next: NextFunction): void => {
        const address = req.ip && isIP(req.ip) ? req.ip : req.socket.remoteAddress || '';
        const key = clientKey(address);
        const network = networkKey(address);
        const token = req.headers.authorization?.split(' ')[1] || '';

        const time = now();

        const match = getPlan(token);
        if (!match) {
            res.setHeader('WWW-Authenticate', 'Bearer');
            error(res, 401, 'Invalid token.', 'invalid_token');
            return;
        }

        const { plan } = match;

        const total = budget.peek(time, Math.max(global, plan.hourly));
        if (!total.ok) {
            res.setHeader('Retry-After', total.retryAfter);
            error(res, 429, 'Global rate limit exceeded.', 'rate_limit_global');
            return;
        }

        const spike = burst ? bursts.check(key, time, plan.burst) : null;
        if (spike && !spike.ok) {
            // The hourly quota is only read here, since a request refused for its burst is not counted in it
            res.setHeader('Retry-After', spike.retryAfter);
            res.setHeader('X-RateLimit-Limit', plan.hourly);
            res.setHeader('X-RateLimit-Remaining', Math.max(0, plan.hourly - limits.used(key, time)));
            res.setHeader('X-RateLimit-Reset', limits.peek(key, time, plan.hourly).resetAt);
            error(res, 429, 'Too many requests, please slow down.', 'rate_limit_burst');
            return;
        }

        const hourly = limits.check(key, time, plan.hourly);

        res.setHeader('X-RateLimit-Limit', hourly.limit);
        res.setHeader('X-RateLimit-Remaining', hourly.remaining);
        res.setHeader('X-RateLimit-Reset', hourly.resetAt);

        if (!hourly.ok) {
            res.setHeader('Retry-After', hourly.retryAfter);
            error(res, 429, `You have exceeded the limit of ${plan.hourly} requests per hour.`, 'rate_limit_hourly');
            return;
        }

        // Each /64 has its own quota, so a subscriber holding many of them is also capped as a whole
        const area = network ? networks.peek(network, time, plan.hourly * RATE_LIMIT_NETWORK_FACTOR) : null;
        if (area && !area.ok) {
            res.setHeader('Retry-After', area.retryAfter);
            error(res, 429, 'Too many requests from your network.', 'rate_limit_network');
            return;
        }

        budget.commit(time);
        if (network) networks.commit(network, time);
        next();
    };
}

// Burst protection stays off under test, where every suite shares one client address
export const rateLimitMiddleware = createRateLimiter({ burst: process.env.NODE_ENV !== 'test' });
