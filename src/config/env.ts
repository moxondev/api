import dotenv from 'dotenv';

import { DEFAULT_PORT } from '../constants.js';

dotenv.config();

export function envList(key: string): string[] | null {
    const v = process.env[key];
    if (!v || v === 'undefined') return null;

    const items = v.split(/[\s,]+/).filter(Boolean);
    return items.length ? items : null;
}

function envNumber(key: string, fallback: number): number {
    const v = parseInt(process.env[key] ?? '', 10);
    return isNaN(v) ? fallback : v;
}

/**
 * Reads a limit or burst variable, strictly.
 *
 * An unset, empty or blank variable (or the literal 'undefined' left by a template) gives the fallback.
 * Any other value must be made of digits only once trimmed, so that '2k' or '1.5e3' stops the instance
 * instead of being read as 2 or 1.
 *
 * @param key - Name of the environment variable
 * @param fallback - Value used when the variable is not set
 * @returns The value of the variable as a number, or the fallback
 * @throws {RangeError} When the variable is set to something that is not a non-negative integer
 */
export function envLimit(key: string, fallback: number): number {
    const v = process.env[key]?.trim();
    if (!v || v === 'undefined') return fallback;

    if (!/^\d+$/.test(v)) throw new RangeError(`${key} must be an integer made of digits only, got "${v}".`);
    return Number(v);
}

export const env = {
    PORT: envNumber('PORT', DEFAULT_PORT),
    TRUSTED_PROXIES: envList('TRUSTED_PROXIES'),

    DOCS_URL: (process.env.DOCS_URL ?? '').replace(/\/+$/, ''),
    REPO_URL: process.env.REPO_URL ?? '',
    INSTANCE_CREATED: process.env.INSTANCE_CREATED ?? '',

    LOGS_TOKEN: process.env.LOGS_TOKEN ?? '',
    CHALLENGE_SECRET: process.env.CHALLENGE_SECRET ?? '',

    DEFAULT_LIMIT: envLimit('DEFAULT_LIMIT', 2000),
    ADVANCED_LIMIT: envLimit('ADVANCED_LIMIT', 3500),
    PRO_LIMIT: envLimit('PRO_LIMIT', 6000),
    BUSINESS_LIMIT: envLimit('BUSINESS_LIMIT', 10000),
    GLOBAL_LIMIT: envLimit('GLOBAL_LIMIT', 50000),

    DEFAULT_BURST: envLimit('DEFAULT_BURST', 50),
    ADVANCED_BURST: envLimit('ADVANCED_BURST', 80),
    PRO_BURST: envLimit('PRO_BURST', 120),
    BUSINESS_BURST: envLimit('BUSINESS_BURST', 200),

    BUSINESS_TOKEN_LIST: envList('BUSINESS_TOKEN_LIST') ?? [],
    PRO_TOKEN_LIST: envList('PRO_TOKEN_LIST') ?? [],
    ADVANCED_TOKEN_LIST: envList('ADVANCED_TOKEN_LIST') ?? [],
};
