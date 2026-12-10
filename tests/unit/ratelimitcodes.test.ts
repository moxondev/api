import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { createQuota } from '@moxon/limiter';
import type { Request, Response } from 'express';

import { plans } from '../../src/config/plans.js';
import { RATE_LIMIT_HOUR } from '../../src/constants.js';
import { createRateLimiter, type RateLimiterOptions } from '../../src/middleware/ratelimit.js';

interface Outcome {
    passed: boolean;
    status: number;
    body: Record<string, unknown>;
}

const START = Date.UTC(2026, 0, 1, 10, 15, 0);
const HOURLY = plans.default!.hourly;
const BURST = plans.default!.burst;

/**
 * Builds a limiter on a private store with a frozen clock.
 *
 * @param options - Limiter options overriding the defaults used here
 * @returns A function that sends one request through the limiter
 */
function setup(options: RateLimiterOptions = {}): (ip: string, url?: string, authorization?: string) => Outcome {
    const limits = createQuota({ window: RATE_LIMIT_HOUR, limit: HOURLY, countRefused: true });
    const limiter = createRateLimiter({ now: () => START, burst: false, ...options, limits });

    return (ip, url = '/v6/color', authorization) => {
        const outcome: Outcome = { passed: false, status: 200, body: {} };
        const req = {
            ip,
            originalUrl: url,
            socket: {},
            headers: authorization ? { authorization } : {},
        } as unknown as Request;
        const res = {
            req,
            setHeader: () => res,
            status: (code: number) => {
                outcome.status = code;
                return res;
            },
            send: (text: string) => {
                outcome.body = JSON.parse(text) as Record<string, unknown>;
                return res;
            },
        } as unknown as Response;

        limiter(req, res, () => {
            outcome.passed = true;
        });
        return outcome;
    };
}

/**
 * Sends requests of one client until the limiter refuses one.
 *
 * @param send - Request helper of the limiter
 * @param ip - Client address
 * @param url - Path of the requests
 * @returns The refusal
 */
function refusal(send: ReturnType<typeof setup>, ip: string, url: string): Outcome {
    for (let i = 0; i < 2 * HOURLY + BURST; i++) {
        const outcome = send(ip, url);
        if (!outcome.passed) return outcome;
    }
    throw new Error('the limiter never refused');
}

describe('rate limiter: codes of the refusals', () => {
    test('invalid_token for an unknown bearer token', () => {
        const outcome = setup()('203.0.113.7', '/v6/color', 'Bearer nope');
        assert.equal(outcome.status, 401);
        assert.deepEqual(outcome.body, {
            message: 'Unauthorized',
            error: 'Invalid token.',
            status: 401,
            code: 'invalid_token',
        });
    });

    test('rate_limit_burst past the burst size', () => {
        const refused = refusal(setup({ burst: true }), '203.0.113.7', '/v6/color');
        assert.equal(refused.status, 429);
        assert.equal(refused.body.error, 'Too many requests, please slow down.');
        assert.equal(refused.body.code, 'rate_limit_burst');
    });

    test('rate_limit_hourly past the hourly quota', () => {
        const refused = refusal(setup(), '203.0.113.7', '/v6/color');
        assert.equal(refused.status, 429);
        assert.equal(refused.body.error, `You have exceeded the limit of ${HOURLY} requests per hour.`);
        assert.equal(refused.body.code, 'rate_limit_hourly');
    });

    test('rate_limit_global once the instance budget is spent', () => {
        const send = setup({ global: 0 });
        for (let i = 0; i < HOURLY; i++) assert.equal(send(`10.0.${i >> 8}.${i & 255}`).passed, true);
        const refused = send('203.0.113.7');
        assert.equal(refused.status, 429);
        assert.equal(refused.body.error, 'Global rate limit exceeded.');
        assert.equal(refused.body.code, 'rate_limit_global');
    });

    test('rate_limit_network once the network quota is spent', () => {
        const send = setup();
        for (let i = 0; i < 4 * HOURLY; i++) send(`2001:db8:0:${(i % 256).toString(16)}::1`);
        const refused = send('2001:db8:0:ff00::1');
        assert.equal(refused.status, 429);
        assert.equal(refused.body.error, 'Too many requests from your network.');
        assert.equal(refused.body.code, 'rate_limit_network');
    });

    test('the refusals of the frozen versions carry no code', () => {
        for (const version of ['v4', 'v5']) {
            const url = `/${version}/color?x=1`;
            const unknown = setup()('203.0.113.7', url, 'Bearer nope');
            assert.deepEqual(Object.keys(unknown.body), ['message', 'error', 'status'], version);
            for (const refused of [
                refusal(setup({ burst: true }), '203.0.113.7', url),
                refusal(setup(), '203.0.113.7', url),
            ]) {
                assert.equal(refused.status, 429, version);
                assert.deepEqual(Object.keys(refused.body), ['message', 'error', 'status'], version);
            }
        }
    });

    test('a request without a version in its path is answered in the current format', () => {
        const outcome = setup()('203.0.113.7', '/auth', 'Bearer nope');
        assert.equal(outcome.body.code, 'invalid_token');
    });
});
