import { strict as assert } from 'node:assert';
import { describe, mock, test } from 'node:test';

import { createQuota, type Quota } from '@moxon/limiter';
import type { Request, Response } from 'express';

import { plans } from '../../src/config/plans.js';
import { RATE_LIMIT_HOUR, RATE_LIMIT_WINDOW, SESSION_TTL } from '../../src/constants.js';
import { clientKey, createRateLimiter, networkKey, type RateLimiterOptions } from '../../src/middleware/ratelimit.js';
import { ipLimits } from '../../src/storage/index.js';

interface Outcome {
    passed: boolean;
    status: number;
    headers: Record<string, string>;
    body: { message?: string; error?: string; status?: number };
}

// 10:15:00 UTC, so the hourly window ends 45 minutes later
const START = Date.UTC(2026, 0, 1, 10, 15, 0);
const HOURLY = plans.default!.hourly;
const BURST = plans.default!.burst;

/**
 * Builds a limiter on a private store with a clock the test moves by hand.
 *
 * @param options - Limiter options overriding the defaults used here
 * @returns The request helper, the clock setter and the private hourly quota
 */
function setup(options: RateLimiterOptions = {}): {
    send: (ip: string, authorization?: string, peer?: string) => Outcome;
    flood: (ips: (i: number) => string, count: number) => Outcome[];
    at: (time: number) => void;
    limits: Quota;
} {
    let time = START;
    const limits = options.limits ?? createQuota({ window: RATE_LIMIT_HOUR, limit: HOURLY, countRefused: true });
    const limiter = createRateLimiter({ now: () => time, burst: false, ...options, limits });

    const send = (ip: string, authorization?: string, peer?: string): Outcome => {
        const outcome: Outcome = { passed: false, status: 200, headers: {}, body: {} };
        const headers = authorization ? { authorization } : {};
        const req = { ip, socket: { remoteAddress: peer }, headers } as unknown as Request;
        const res = {
            setHeader: (name: string, value: unknown) => {
                outcome.headers[name.toLowerCase()] = String(value);
                return res;
            },
            status: (code: number) => {
                outcome.status = code;
                return res;
            },
            send: (text: string) => {
                outcome.body = JSON.parse(text) as Outcome['body'];
                return res;
            },
        } as unknown as Response;

        limiter(req, res, () => {
            outcome.passed = true;
        });
        return outcome;
    };

    const flood = (ips: (i: number) => string, count: number): Outcome[] =>
        Array.from({ length: count }, (_, i) => send(ips(i)));

    return { send, flood, at: (value: number) => (time = value), limits };
}

describe('rate limiter: admitted requests', () => {
    test('passes a request and reports the hourly quota', () => {
        const { send } = setup();
        const outcome = send('203.0.113.7');
        assert.equal(outcome.passed, true);
        assert.deepEqual(outcome.headers, {
            'x-ratelimit-limit': String(HOURLY),
            'x-ratelimit-remaining': String(HOURLY - 1),
            'x-ratelimit-reset': String(Date.UTC(2026, 0, 1, 11) / 1000),
        });
        assert.deepEqual(Object.keys(outcome.headers), [
            'x-ratelimit-limit',
            'x-ratelimit-remaining',
            'x-ratelimit-reset',
        ]);
    });

    test('counts down the remaining quota per client', () => {
        const { send } = setup();
        send('203.0.113.7');
        send('203.0.113.7');
        assert.equal(send('203.0.113.7').headers['x-ratelimit-remaining'], String(HOURLY - 3));
        assert.equal(send('203.0.113.8').headers['x-ratelimit-remaining'], String(HOURLY - 1));
    });

    test('starts a fresh quota when the hour changes', () => {
        const { send, at } = setup();
        send('203.0.113.7');
        at(Date.UTC(2026, 0, 1, 11, 0, 1));
        assert.equal(send('203.0.113.7').headers['x-ratelimit-remaining'], String(HOURLY - 1));
    });
});

describe('rate limiter: refusals', () => {
    test('answers 401 for an unknown bearer token', () => {
        const outcome = setup().send('203.0.113.7', 'Bearer nope');
        assert.equal(outcome.passed, false);
        assert.equal(outcome.status, 401);
        assert.deepEqual(outcome.body, {
            message: 'Unauthorized',
            error: 'Invalid token.',
            status: 401,
            code: 'invalid_token',
        });
    });

    test('counts a forwarded address that is not an IP, such as a prototype key, as the socket peer', () => {
        const { send, limits } = setup();
        for (const ip of ['__proto__', 'constructor', 'prototype', 'toString', 'not an ip']) {
            assert.equal(send(ip, undefined, '198.51.100.9').passed, true, ip);
        }
        assert.equal(limits.size, 1);
        assert.equal(limits.used('198.51.100.9', START), 5);
        assert.equal(limits.used('__proto__', START), 0);
        assert.equal(Object.keys(Object.prototype).length, 0);
    });

    test('a forged /64 key cannot spend the quota of that network', () => {
        const { flood, send } = setup();
        send('2001:db8:1:2::1');
        flood(() => '2001:db8:1:2::/64', 100).forEach((o) => assert.equal(o.passed, true));
        assert.equal(send('2001:db8:1:2::1').headers['x-ratelimit-remaining'], String(HOURLY - 2));
    });

    test('burst: answers 429 past the burst size, with a Retry-After of the window', () => {
        const { flood, send, at } = setup({ burst: true });
        assert.ok(flood(() => '203.0.113.7', BURST).every((o) => o.passed));

        const refused = send('203.0.113.7');
        assert.equal(refused.passed, false);
        assert.equal(refused.status, 429);
        assert.equal(refused.headers['retry-after'], String(RATE_LIMIT_WINDOW / 1000));
        assert.deepEqual(refused.body, {
            message: 'Too Many Requests',
            error: 'Too many requests, please slow down.',
            status: 429,
            code: 'rate_limit_burst',
        });

        assert.equal(send('203.0.113.8').passed, true);
        at(START + RATE_LIMIT_WINDOW);
        assert.equal(send('203.0.113.7').passed, true);
    });

    test('burst: answers a Retry-After that waits for the request that frees a slot, not the whole window', () => {
        const { send, at } = setup({ burst: true });
        assert.equal(send('203.0.113.7').passed, true);

        at(START + 4000);
        for (let i = 1; i < BURST; i++) assert.equal(send('203.0.113.7').passed, true);

        // The refused request counts in the window, so the second request has to leave: it was made 4 s in
        at(START + 5000);
        const refused = send('203.0.113.7');
        assert.equal(refused.status, 429);
        assert.equal(refused.headers['retry-after'], '9');

        at(START + 13_999);
        assert.equal(send('203.0.113.7').status, 429);
    });

    test('burst: reports the hourly quota without counting the refused request', () => {
        const { flood, send, limits } = setup({ burst: true });
        assert.ok(flood(() => '203.0.113.7', BURST).every((o) => o.passed));

        for (let i = 0; i < 3; i++) {
            const refused = send('203.0.113.7');
            assert.equal(refused.status, 429);
            assert.equal(refused.headers['x-ratelimit-limit'], String(HOURLY));
            assert.equal(refused.headers['x-ratelimit-remaining'], String(HOURLY - BURST));
            assert.equal(refused.headers['x-ratelimit-reset'], String(Date.UTC(2026, 0, 1, 11, 0, 0) / 1000));
        }

        assert.equal(limits.used('203.0.113.7', START), BURST);
    });

    test('burst: stays off when disabled', () => {
        assert.ok(
            setup({ burst: false })
                .flood(() => '203.0.113.7', BURST * 2)
                .every((o) => o.passed),
        );
    });

    test('hourly: answers 429 past the quota, with a Retry-After to the end of the hour', () => {
        const { flood, send, at } = setup();
        assert.ok(flood(() => '203.0.113.7', HOURLY).every((o) => o.passed));

        const refused = send('203.0.113.7');
        assert.equal(refused.passed, false);
        assert.equal(refused.status, 429);
        assert.equal(refused.headers['retry-after'], String(45 * 60));
        assert.equal(refused.headers['x-ratelimit-remaining'], '0');
        assert.deepEqual(refused.body, {
            message: 'Too Many Requests',
            error: `You have exceeded the limit of ${HOURLY} requests per hour.`,
            status: 429,
            code: 'rate_limit_hourly',
        });

        at(Date.UTC(2026, 0, 1, 11, 0, 1));
        assert.equal(send('203.0.113.7').passed, true);
    });

    test('global: answers 429 once the instance budget is spent, with a Retry-After to its reset', () => {
        const { flood, send, at } = setup({ global: 0 });
        assert.ok(flood((i) => `10.0.${i >> 8}.${i & 255}`, HOURLY).every((o) => o.passed));

        at(START + 60_000);
        const refused = send('203.0.113.7');
        assert.equal(refused.passed, false);
        assert.equal(refused.status, 429);
        assert.equal(refused.headers['retry-after'], String(SESSION_TTL / 1000 - 60));
        assert.equal(refused.headers['x-ratelimit-remaining'], undefined);
        assert.deepEqual(refused.body, {
            message: 'Too Many Requests',
            error: 'Global rate limit exceeded.',
            status: 429,
            code: 'rate_limit_global',
        });

        at(START + SESSION_TTL + 1);
        assert.equal(send('203.0.113.7').passed, true);
    });

    test('global: the budget never drops below the plan quota', () => {
        const { flood } = setup({ global: 10 });
        assert.ok(flood((i) => `10.0.${i >> 8}.${i & 255}`, HOURLY).every((o) => o.passed));
    });
});

describe('rate limiter: global budget window', () => {
    test('opens when the limiter is created, not on its first request', () => {
        const { flood, send, at } = setup({ global: 0 });
        at(START + 30_000);
        assert.ok(flood((i) => `10.0.${i >> 8}.${i & 255}`, HOURLY).every((o) => o.passed));

        at(START + SESSION_TTL - 1);
        assert.equal(send('203.0.113.7').body.error, 'Global rate limit exceeded.');
        at(START + SESSION_TTL + 1);
        assert.equal(send('203.0.113.7').passed, true);
    });
});

describe('rate limiter: refused requests do not use the global budget', () => {
    test('a client refused by the burst check leaves the budget to others', () => {
        const { flood, send } = setup({ burst: true, global: 0 });
        const outcomes = flood(() => '203.0.113.66', HOURLY + 1000);
        assert.equal(outcomes.filter((o) => o.passed).length, BURST);

        const other = send('203.0.113.7');
        assert.equal(other.passed, true);
        assert.equal(other.status, 200);
    });

    test('a client refused by the hourly check leaves the budget to others', () => {
        const global = HOURLY + 1000;
        const { flood, send } = setup({ global });
        assert.equal(flood(() => '203.0.113.66', HOURLY + 500).filter((o) => o.passed).length, HOURLY);

        const others = flood((i) => `10.1.${i >> 8}.${i & 255}`, global - HOURLY);
        assert.ok(others.every((o) => o.passed));
        assert.equal(send('203.0.113.7').body.error, 'Global rate limit exceeded.');
    });

    test('a request refused globally is not counted against its client', () => {
        const { flood, send, limits } = setup({ global: 0 });
        flood((i) => `10.0.${i >> 8}.${i & 255}`, HOURLY);
        assert.equal(send('203.0.113.7').status, 429);
        assert.equal(limits.used('203.0.113.7', START), 0);
        assert.equal(limits.size, HOURLY);
    });
});

describe('rate limiter: client keys', () => {
    test('IPv6 addresses of one /64 share a burst window', () => {
        const { flood, send } = setup({ burst: true });
        assert.ok(flood((i) => `2001:db8:0:0:${i.toString(16)}::1`, BURST).every((o) => o.passed));
        assert.equal(send('2001:db8::ffff:1').status, 429);
        assert.equal(send('2001:db8:0:1::1').passed, true);
    });

    test('IPv6 addresses of one /64 share an hourly quota', () => {
        const { send, limits } = setup();
        send('2001:db8::1');
        assert.equal(send('2001:0DB8:0000:0000:abcd::2').headers['x-ratelimit-remaining'], String(HOURLY - 2));
        assert.equal(limits.size, 1);
        assert.equal(limits.used('2001:db8:0:0::/64', START), 2);
    });

    test('an IPv4-mapped IPv6 address shares the quota of its IPv4 form', () => {
        const { flood, send, limits } = setup({ burst: true });
        assert.ok(flood(() => '::ffff:198.51.100.7', BURST).every((o) => o.passed));
        assert.equal(send('198.51.100.7').status, 429);
        assert.equal(limits.size, 1);
        assert.equal(limits.used('198.51.100.7', START), BURST);
    });

    test('the /64s of one /48 share a network quota of four plan quotas', () => {
        const { flood, send, at } = setup();
        const admitted = flood((i) => `2001:db8:0:${(i % 256).toString(16)}::1`, 4 * HOURLY + 100);
        assert.equal(admitted.filter((o) => o.passed).length, 4 * HOURLY);

        const refused = send('2001:db8:0:ff00::1');
        assert.equal(refused.status, 429);
        assert.equal(refused.headers['retry-after'], String(45 * 60));
        assert.deepEqual(refused.body, {
            message: 'Too Many Requests',
            error: 'Too many requests from your network.',
            status: 429,
            code: 'rate_limit_network',
        });
        assert.equal(send('2001:db8:1::1').passed, true);
        assert.equal(send('203.0.113.7').passed, true);

        at(Date.UTC(2026, 0, 1, 11, 0, 1));
        assert.equal(send('2001:db8:0:ff00::1').passed, true);
    });

    test('256 /64s of one /56 cannot spend the global budget of everybody else', () => {
        const { flood, send } = setup({ global: 5 * HOURLY });
        flood((i) => `2001:db8:0:${(i % 256).toString(16)}::1`, 6 * HOURLY);
        const outsider = send('203.0.113.7');
        assert.equal(outsider.passed, true);
        assert.equal(outsider.status, 200);
    });

    test('networkKey groups IPv6 addresses by /48 and leaves IPv4 alone', () => {
        assert.equal(networkKey('2001:db8:1:2::1'), '2001:db8:1::/48');
        assert.equal(networkKey('2001:db8:1:ffff:1::1'), '2001:db8:1::/48');
        assert.equal(networkKey('fe80::1%eth0'), 'fe80:0:0::/48');
        for (const ip of ['203.0.113.7', '::ffff:203.0.113.7', 'not an ip', '']) assert.equal(networkKey(ip), null, ip);
    });

    test('clientKey keeps IPv4 addresses as they are', () => {
        assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
    });

    test('clientKey unwraps every spelling of an IPv4-mapped address', () => {
        for (const ip of ['::ffff:203.0.113.7', '::FFFF:cb00:7107', '0:0:0:0:0:ffff:203.0.113.7', '::ffff:CB00:7107']) {
            assert.equal(clientKey(ip), '203.0.113.7', ip);
        }
    });

    test('clientKey truncates IPv6 addresses to their /64', () => {
        assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
        assert.equal(clientKey('2001:0db8:0000:0000:ffff:0000:0000:0001'), '2001:db8:0:0::/64');
        assert.equal(clientKey('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
        assert.equal(clientKey('2001:db8:1:2::'), '2001:db8:1:2::/64');
        assert.equal(clientKey('2001:db8:1:2:3:4:1.2.3.4'), '2001:db8:1:2::/64');
        assert.equal(clientKey('::1'), '0:0:0:0::/64');
        assert.equal(clientKey('::'), '0:0:0:0::/64');
        assert.equal(clientKey('fe80::1%eth0'), 'fe80:0:0:0::/64');
    });

    test('clientKey leaves anything that is not an IP address untouched', () => {
        for (const value of ['', 'constructor', '__proto__', '1.2.3.4:5678', 'not::an::ip', '::ffff:999.0.0.1']) {
            assert.equal(clientKey(value), value, value);
        }
    });
});

describe('rate limiter: hourly quota', () => {
    test('counts the requests a client was refused, so a larger plan later in the hour starts from them', () => {
        const token = 'ratelimit-test-token';
        plans.pro!.tokens.push(token);
        try {
            const { flood, send } = setup();
            flood(() => '203.0.113.7', HOURLY + 5);

            const upgraded = send('203.0.113.7', `Bearer ${token}`);
            assert.equal(upgraded.passed, true);
            assert.equal(upgraded.headers['x-ratelimit-limit'], String(plans.pro!.hourly));
            assert.equal(upgraded.headers['x-ratelimit-remaining'], String(plans.pro!.hourly - (HOURLY + 6)));
        } finally {
            plans.pro!.tokens.pop();
        }
    });

    test('counts a request the network refuses in the quota of its client', () => {
        const { flood, send } = setup();
        flood((i) => `2001:db8:0:${(i % 256).toString(16)}::1`, 4 * HOURLY);

        const refused = send('2001:db8:0:ff00::1');
        assert.equal(refused.status, 429);
        assert.equal(refused.body.error, 'Too many requests from your network.');
        assert.equal(refused.headers['x-ratelimit-remaining'], String(HOURLY - 1));
        assert.equal(send('2001:db8:0:ff00::1').headers['x-ratelimit-remaining'], String(HOURLY - 2));
    });

    test('forgets the clients of a past hour on the first request of the next one', () => {
        const { send, at, limits } = setup();
        send('203.0.113.7');
        send('203.0.113.8');
        assert.equal(limits.size, 2);

        at(Date.UTC(2026, 0, 1, 11, 0, 1));
        send('203.0.113.9');
        assert.equal(limits.size, 1);
    });

    test('keeps the hour of the epoch, so the quota of a client ends on the full hour whatever its first request', () => {
        const { send, at } = setup();
        send('203.0.113.7');
        at(Date.UTC(2026, 0, 1, 10, 59, 59, 999));
        const last = send('203.0.113.7');
        assert.equal(last.headers['x-ratelimit-reset'], String(Date.UTC(2026, 0, 1, 11) / 1000));
        assert.equal(last.headers['x-ratelimit-remaining'], String(HOURLY - 2));

        at(Date.UTC(2026, 0, 1, 11));
        assert.equal(send('203.0.113.7').headers['x-ratelimit-remaining'], String(HOURLY - 1));
    });
});

describe('rate limiter: plan of the request', () => {
    const token = 'plan-test-token';
    const bearer = `Bearer ${token}`;

    /**
     * Runs a test body with a bearer token that maps to the pro plan.
     *
     * @param body - Test body, run while the token is registered
     */
    function withPro(body: () => void): void {
        plans.pro!.tokens.push(token);
        try {
            body();
        } finally {
            plans.pro!.tokens.pop();
        }
    }

    test('burst: applies the burst size of the plan', () => {
        withPro(() => {
            const { send } = setup({ burst: true });
            for (let i = 0; i < plans.pro!.burst; i++)
                assert.equal(send('203.0.113.7', bearer).passed, true, String(i));
            assert.equal(send('203.0.113.7', bearer).status, 429);
        });
    });

    test('burst: keeps counting the requests it refuses, so hammering a client does not let it through again', () => {
        const { flood, send, at } = setup({ burst: true });
        assert.ok(flood(() => '203.0.113.7', BURST).every((o) => o.passed));

        at(START + RATE_LIMIT_WINDOW / 2);
        assert.ok(flood(() => '203.0.113.7', BURST).every((o) => o.status === 429));

        at(START + RATE_LIMIT_WINDOW);
        assert.equal(send('203.0.113.7').status, 429);
        at(START + RATE_LIMIT_WINDOW * 1.5 + 1);
        assert.equal(send('203.0.113.7').passed, true);
    });

    test('network: applies four times the hourly quota of the plan', () => {
        withPro(() => {
            const { send } = setup();
            for (let i = 0; i < 4 * HOURLY + 100; i++) {
                assert.equal(send(`2001:db8:0:${(i % 256).toString(16)}::1`, bearer).passed, true, String(i));
            }
        });
    });

    test('global: the budget never drops below the quota of the plan', () => {
        withPro(() => {
            const { send } = setup({ global: 10 });
            for (let i = 0; i < plans.pro!.hourly; i++) {
                assert.equal(send(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`, bearer).passed, true, String(i));
            }
            assert.equal(send('203.0.113.7', bearer).body.error, 'Global rate limit exceeded.');
        });
    });
});

describe('rate limiter: housekeeping', () => {
    test('sweeps the quota every session lifetime from an interval that does not keep the process alive', () => {
        let tick: () => void = () => undefined;
        let delay = 0;
        let unref = false;
        const timer = mock.method(globalThis, 'setInterval', ((callback: () => void, ms: number) => {
            tick = callback;
            delay = ms;
            return {
                unref() {
                    unref = true;
                    return this;
                },
            };
        }) as unknown as typeof setInterval);

        try {
            const { send, at, limits } = setup();
            send('203.0.113.7');
            assert.equal(limits.size, 1);

            at(START + 60_000);
            tick();
            assert.equal(limits.size, 1);

            at(START + 2 * RATE_LIMIT_HOUR);
            tick();
            assert.equal(limits.size, 0);
            assert.equal(delay, SESSION_TTL);
            assert.equal(unref, true);
        } finally {
            timer.mock.restore();
        }
    });
});

describe('rate limiter: production quota', () => {
    test('counts the requests it refuses, as the hourly quota of the instance is shared with /health', () => {
        const key = 'production-quota-test';
        ipLimits.check(key, START, 1);
        assert.equal(ipLimits.check(key, START, 1).ok, false);
        assert.equal(ipLimits.check(key, START, 1).ok, false);
        assert.equal(ipLimits.used(key, START), 3);
    });

    test('forgets a client on the full hour', () => {
        const key = 'production-window-test';
        ipLimits.check(key, START, 10);
        assert.equal(ipLimits.used(key, Date.UTC(2026, 0, 1, 10, 59, 59)), 1);
        assert.equal(ipLimits.used(key, Date.UTC(2026, 0, 1, 11)), 0);
    });
});
