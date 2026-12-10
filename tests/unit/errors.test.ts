import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import type { Request, Response } from 'express';

import { HttpError } from '../../src/endpoints/define.js';
import { ApiError, parserCode, refuse } from '../../src/utils/errors.js';

/**
 * Runs refuse against a minimal response and collects what it sent.
 *
 * @param err - Value handed to refuse
 * @returns The status and the parsed body that were sent
 */
function run(err: unknown): { status: number; body: Record<string, unknown> } {
    const sent = { status: 0, body: {} as Record<string, unknown> };
    const res = {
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
    refuse(res as unknown as Response, err, {} as Request);
    return sent;
}

describe('ApiError', () => {
    test('is an Error that keeps the plain Error name', () => {
        const err = new ApiError('Boom');
        assert.ok(err instanceof Error);
        assert.equal(err.name, 'Error');
        assert.equal(String(err), 'Error: Boom');
        assert.match(String(err.stack), /^Error: Boom/);
    });

    test('carries the status, the code and the retry delay when it is given them', () => {
        const err = new ApiError('Boom', { status: 503, code: 'busy', retryAfter: 7 });
        assert.equal(err.message, 'Boom');
        assert.equal(err.status, 503);
        assert.equal(err.code, 'busy');
        assert.equal(err.retryAfter, 7);
    });

    test('leaves them undefined otherwise', () => {
        const err = new ApiError('Boom');
        assert.equal(err.status, undefined);
        assert.equal(err.code, undefined);
        assert.equal(err.retryAfter, undefined);
    });
});

describe('HttpError', () => {
    test('is an ApiError with the status it was built with', () => {
        const err = new HttpError(409, 'Taken');
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 409);
        assert.equal(err.message, 'Taken');
        assert.equal(String(err), 'Error: Taken');
    });
});

describe('parserCode', () => {
    test('names the failures of the body parser by their type', () => {
        assert.equal(parserCode({ type: 'entity.too.large' }), 'payload_too_large');
        assert.equal(parserCode({ type: 'entity.parse.failed' }), 'invalid_json');
        assert.equal(parserCode({ type: 'charset.unsupported' }), 'unsupported_charset');
        assert.equal(parserCode({ type: 'encoding.unsupported' }), 'unsupported_encoding');
    });

    test('gives nothing for any other value', () => {
        for (const value of [null, undefined, 'entity.too.large', {}, { type: 'other' }, { type: 5 }]) {
            assert.equal(parserCode(value), undefined, String(value));
        }
        for (const type of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
            assert.equal(parserCode({ type }), undefined, type);
        }
    });
});

describe('refuse', () => {
    test('answers a plain error with a 400 and its message', () => {
        const sent = run(new Error('Bad input'));
        assert.equal(sent.status, 400);
        assert.deepEqual(sent.body, { message: 'Bad Request', error: 'Bad input', status: 400 });
    });

    test('answers an ApiError without a status with a 400', () => {
        assert.equal(run(new ApiError('Bad input', { code: 'x' })).status, 400);
    });

    test('answers an ApiError or an HttpError with its status', () => {
        assert.deepEqual(run(new ApiError('Busy', { status: 503, code: 'busy' })).body, {
            message: 'Service Unavailable',
            error: 'Busy',
            status: 503,
        });
        assert.equal(run(new HttpError(409, 'Taken')).status, 409);
    });

    test('ignores the status of an error that is not an ApiError', () => {
        const err = Object.assign(new Error('Odd'), { status: 503 });
        assert.equal(run(err).status, 400);
    });

    test('does not send the code in the body yet', () => {
        const sent = run(new ApiError('Busy', { status: 503, code: 'busy', retryAfter: 3 }));
        assert.deepEqual(Object.keys(sent.body), ['message', 'error', 'status']);
    });
});
