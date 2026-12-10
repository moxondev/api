import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import type { Request, Response } from 'express';

import { error } from '../../src/utils/response.js';

/**
 * Builds a minimal response that records what error sends.
 *
 * @param req - Request the response belongs to, as Express exposes it on res.req
 * @returns The response and the object that receives the status and the body
 */
function reply(req?: object): { res: Response; sent: { status: number; body: Record<string, unknown> } } {
    const sent = { status: 0, body: {} as Record<string, unknown> };
    const res = {
        req,
        status(code: number) {
            sent.status = code;
            return res;
        },
        setHeader() {
            return res;
        },
        send(payload: string) {
            sent.body = JSON.parse(payload) as Record<string, unknown>;
            return res;
        },
    };
    return { res: res as unknown as Response, sent };
}

describe('error', () => {
    test('sends the code that is given from v6 on', () => {
        const { res, sent } = reply({ version: 'v6' });
        error(res, 404, 'Gone', 'endpoint_not_found');
        assert.deepEqual(sent.body, { message: 'Not Found', error: 'Gone', status: 404, code: 'endpoint_not_found' });
    });

    test('follows the request of the response when none is passed', () => {
        const frozen = reply({ version: 'v5' });
        error(frozen.res, 404, 'Gone', 'endpoint_not_found');
        assert.deepEqual(frozen.sent.body, { message: 'Not Found', error: 'Gone', status: 404 });
    });

    test('prefers the request that is passed over the one of the response', () => {
        const { res, sent } = reply({ version: 'v6' });
        error(res, 404, 'Gone', 'endpoint_not_found', { version: 'v4' } as Request);
        assert.equal('code' in sent.body, false);
    });

    test('sends the code when the response has no request', () => {
        const { res, sent } = reply();
        error(res, 429, 'Slow down', 'rate_limit_burst');
        assert.equal(sent.body.code, 'rate_limit_burst');
    });

    test('falls back to invalid_parameter for a 400 and internal_error for a 500', () => {
        const bad = reply();
        error(bad.res, 400, 'x');
        assert.equal(bad.sent.body.code, 'invalid_parameter');
        const broken = reply();
        error(broken.res, 500, 'x');
        assert.equal(broken.sent.body.code, 'internal_error');
    });

    test('sends no code for another status without one', () => {
        const { res, sent } = reply();
        error(res, 404, 'x');
        assert.deepEqual(Object.keys(sent.body), ['message', 'error', 'status']);
    });
});
