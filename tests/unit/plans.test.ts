import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { envLimit } from '../../src/config/env.js';
import { globalLimit, type Plan, plans, validatePlans } from '../../src/config/plans.js';
import { RATE_LIMIT_NETWORK_FACTOR } from '../../src/constants.js';

const TIERS = ['default', 'advanced', 'pro', 'business'];
const WRONG = [0, -1, 1.5, NaN, Infinity, 2 ** 53];
const MAX_HOURLY = 2 ** 51 - 1;
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Copies the plans of the instance, changing one limit.
 *
 * @param tier - Tier to change
 * @param key - Limit of the tier to change
 * @param value - New value of the limit
 * @returns A plans table that is valid except for that limit
 */
function withLimit(tier: string, key: 'hourly' | 'burst', value: number): Record<string, Plan> {
    const copy = Object.fromEntries(Object.entries(plans).map(([name, plan]) => [name, { ...plan }]));
    copy[tier]![key] = value;
    return copy;
}

describe('validatePlans', () => {
    test('accepts the plans of the instance and the production budget', () => {
        assert.doesNotThrow(() => validatePlans(plans, globalLimit));
    });

    test('accepts the smallest and the largest limit, and the largest burst', () => {
        for (const value of [1, MAX_HOURLY]) {
            assert.doesNotThrow(() => validatePlans(withLimit('pro', 'hourly', value), globalLimit), String(value));
        }
        assert.doesNotThrow(() => validatePlans(withLimit('pro', 'burst', Number.MAX_SAFE_INTEGER), globalLimit));
    });

    test('rejects a limit whose network quota would not be a safe integer', () => {
        for (const tier of TIERS) {
            assert.throws(
                () => validatePlans(withLimit(tier, 'hourly', MAX_HOURLY + 1), globalLimit),
                {
                    name: 'RangeError',
                    message: new RegExp(`^${tier.toUpperCase()}_LIMIT must be an integer from 1 to`),
                },
                tier,
            );
        }
        assert.ok(Number.isSafeInteger(MAX_HOURLY * RATE_LIMIT_NETWORK_FACTOR));
        assert.equal(Number.isSafeInteger((MAX_HOURLY + 1) * RATE_LIMIT_NETWORK_FACTOR), false);
    });

    test('names the faulty value in the message', () => {
        assert.throws(() => validatePlans(withLimit('pro', 'burst', 0), globalLimit), {
            message: 'PRO_BURST must be an integer of 1 or more, got 0.',
        });
        assert.throws(() => validatePlans(plans, 1.5), { message: 'GLOBAL_LIMIT must be a safe integer, got 1.5.' });
    });

    for (const tier of TIERS) {
        test(`rejects an unusable hourly limit of the ${tier} tier, naming its variable`, () => {
            for (const value of WRONG) {
                assert.throws(
                    () => validatePlans(withLimit(tier, 'hourly', value), globalLimit),
                    {
                        name: 'RangeError',
                        message: new RegExp(`^${tier.toUpperCase()}_LIMIT must be an integer from 1 to`),
                    },
                    String(value),
                );
            }
        });

        test(`rejects an unusable burst of the ${tier} tier, naming its variable`, () => {
            for (const value of WRONG) {
                assert.throws(
                    () => validatePlans(withLimit(tier, 'burst', value), globalLimit),
                    { name: 'RangeError', message: new RegExp(`^${tier.toUpperCase()}_BURST must be`) },
                    String(value),
                );
            }
        });
    }

    test('rejects an unsafe instance budget, and accepts a budget below the plan quotas', () => {
        for (const value of [NaN, Infinity, 2 ** 53, 1.5]) {
            assert.throws(() => validatePlans(plans, value), /^RangeError: GLOBAL_LIMIT must be/, String(value));
        }
        for (const value of [0, -5, 1]) assert.doesNotThrow(() => validatePlans(plans, value), String(value));
    });
});

describe('startup', () => {
    const run = (variables: Record<string, string>): { status: number | null; stderr: string } => {
        const { status, stderr } = spawnSync(
            process.execPath,
            ['--import', 'tsx', '--input-type=module', '-e', "await import('./src/config/plans.ts')"],
            { cwd: ROOT, env: { ...process.env, ...variables }, encoding: 'utf8', timeout: 30_000 },
        );
        return { status, stderr };
    };

    test('starts with the defaults', () => {
        const { status, stderr } = run({});
        assert.equal(status, 0, stderr);
    });

    for (const variable of ['DEFAULT_LIMIT', 'GLOBAL_LIMIT', 'PRO_BURST']) {
        for (const value of ['2k', 'abc', '1.5e3']) {
            test(`stops on ${variable}=${value} with the name of the variable`, () => {
                const { status, stderr } = run({ [variable]: value });
                assert.notEqual(status, 0);
                assert.match(stderr, new RegExp(`${variable} must be an integer made of digits only`));
            });
        }
    }

    test('starts with a blank limit, which falls back to the default', () => {
        const { status, stderr } = run({ DEFAULT_LIMIT: '  ' });
        assert.equal(status, 0, stderr);
    });

    test('starts with a spaced limit', () => {
        const { status, stderr } = run({ DEFAULT_LIMIT: ' 2500 ' });
        assert.equal(status, 0, stderr);
    });

    for (const variable of ['DEFAULT_LIMIT', 'ADVANCED_LIMIT', 'PRO_BURST', 'BUSINESS_BURST']) {
        test(`stops on ${variable}=0 with the name of the variable`, () => {
            const { status, stderr } = run({ [variable]: '0' });
            assert.notEqual(status, 0);
            assert.match(stderr, new RegExp(`${variable} must be an integer`));
        });
    }
});

describe('envLimit', () => {
    const KEY = 'MOXON_TEST_LIMIT';
    const read = (value: string | undefined): number => {
        if (value === undefined) delete process.env[KEY];
        else process.env[KEY] = value;
        try {
            return envLimit(KEY, 42);
        } finally {
            delete process.env[KEY];
        }
    };

    test('reads whole numbers, ignoring the spaces around them', () => {
        assert.equal(read('2000'), 2000);
        assert.equal(read('  75 '), 75);
        assert.equal(read('007'), 7);
        assert.equal(read('0'), 0);
    });

    test('gives the fallback when the variable is unset, empty, blank or left as undefined', () => {
        for (const value of [undefined, '', '   ', 'undefined']) assert.equal(read(value), 42, String(value));
    });

    test('rejects a value that is not made of digits only, naming the variable', () => {
        for (const value of ['2k', 'abc', '1.5e3', '1.5', '-1', '+5', '0x10', '1e3', '1 000', 'Infinity']) {
            assert.throws(
                () => read(value),
                { name: 'RangeError', message: `${KEY} must be an integer made of digits only, got "${value}".` },
                value,
            );
        }
    });
});
