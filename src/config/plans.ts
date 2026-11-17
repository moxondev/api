import { RATE_LIMIT_NETWORK_FACTOR } from '../constants.js';
import { env } from './env.js';

/**
 * Rate limit plans configuration.
 *
 * hourly  — max requests per hour (matches pricing page)
 * burst   — max requests per 10-second window
 * tokens  — list of bearer tokens for this tier
 *
 * To adjust limits, edit the values below or override via .env:
 *   DEFAULT_LIMIT, ADVANCED_LIMIT, PRO_LIMIT, BUSINESS_LIMIT
 *   DEFAULT_BURST, ADVANCED_BURST, PRO_BURST, BUSINESS_BURST
 */

export interface Plan {
    hourly: number;
    burst: number;
    tokens: string[];
}

export const plans: Record<string, Plan> = {
    business: {
        hourly: env.BUSINESS_LIMIT,
        burst: env.BUSINESS_BURST,
        tokens: env.BUSINESS_TOKEN_LIST,
    },
    pro: {
        hourly: env.PRO_LIMIT,
        burst: env.PRO_BURST,
        tokens: env.PRO_TOKEN_LIST,
    },
    advanced: {
        hourly: env.ADVANCED_LIMIT,
        burst: env.ADVANCED_BURST,
        tokens: env.ADVANCED_TOKEN_LIST,
    },
    default: {
        hourly: env.DEFAULT_LIMIT,
        burst: env.DEFAULT_BURST,
        tokens: [],
    },
};

export const globalLimit = env.GLOBAL_LIMIT; // 50 000/h

/**
 * Checks the limits of every plan and the instance-wide budget.
 *
 * The limiters refuse a cap that is not a safe integer of 1 or more, which would
 * answer every request of the tier with a 500, and the network quota of an IPv6
 * client is a multiple of the hourly limit. Checking once at startup makes a
 * mistyped variable stop the instance with the name of the variable instead.
 *
 * @param table - Plans keyed by tier name, in the shape of the plans export
 * @param global - Instance-wide hourly budget
 * @throws {RangeError} When a limit is out of range, naming its environment variable
 */
export function validatePlans(table: Record<string, Plan>, global: number): void {
    const maxHourly = Math.floor(Number.MAX_SAFE_INTEGER / RATE_LIMIT_NETWORK_FACTOR);

    for (const [name, plan] of Object.entries(table)) {
        const prefix = name.toUpperCase();

        if (!Number.isSafeInteger(plan.hourly) || plan.hourly < 1 || plan.hourly > maxHourly) {
            throw new RangeError(`${prefix}_LIMIT must be an integer from 1 to ${maxHourly}, got ${plan.hourly}.`);
        }
        if (!Number.isSafeInteger(plan.burst) || plan.burst < 1) {
            throw new RangeError(`${prefix}_BURST must be an integer of 1 or more, got ${plan.burst}.`);
        }
    }

    if (!Number.isSafeInteger(global)) throw new RangeError(`GLOBAL_LIMIT must be a safe integer, got ${global}.`);
}

validatePlans(plans, globalLimit);

/**
 * Returns the plan matching a bearer token, or 'default'.
 * Returns null if the token is provided but invalid.
 */
export function getPlan(token: string): { name: string; plan: Plan } | null {
    if (!token) return { name: 'default', plan: plans.default! };
    if (token === 'undefined') return null;

    for (const [name, plan] of Object.entries(plans)) {
        if (name === 'default') continue;
        if (plan.tokens.includes('undefined')) continue;
        if (plan.tokens.includes(token)) return { name, plan };
    }

    return null;
}
