import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import type { Request, Response } from 'express';

import { HttpError } from '../../src/endpoints/define.js';
import { ApiError, parserCode, refuse } from '../../src/utils/errors.js';

/**
 * Runs refuse against a minimal response and collects what it sent.
 *
 * @param err - Value handed to refuse
 * @param req - Request being answered, an empty one by default
 * @returns The status and the parsed body that were sent
 */
function run(err: unknown, req: object = {}): { status: number; body: Record<string, unknown> } {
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
    refuse(res as unknown as Response, err, req as Request);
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
        assert.equal(parserCode({ type: 'parameters.too.many' }), 'payload_too_large');
        assert.equal(parserCode({ type: 'entity.parse.failed' }), 'malformed_body');
        assert.equal(parserCode({ type: 'request.aborted' }), 'malformed_body');
        assert.equal(parserCode({ type: 'request.size.invalid' }), 'malformed_body');
        assert.equal(parserCode({ type: 'charset.unsupported' }), 'unsupported_media_type');
        assert.equal(parserCode({ type: 'encoding.unsupported' }), 'unsupported_media_type');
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
        assert.deepEqual(sent.body, {
            message: 'Bad Request',
            error: 'Bad input',
            status: 400,
            code: 'invalid_parameter',
        });
    });

    test('answers an ApiError without a status with a 400', () => {
        assert.equal(run(new ApiError('Bad input', { code: 'x' })).status, 400);
    });

    test('answers an ApiError or an HttpError with its status', () => {
        assert.deepEqual(run(new ApiError('Busy', { status: 503, code: 'busy' })).body, {
            message: 'Service Unavailable',
            error: 'Busy',
            status: 503,
            code: 'busy',
        });
        assert.equal(run(new HttpError(409, 'Taken')).status, 409);
    });

    test('ignores the status of an error that is not an ApiError', () => {
        const err = Object.assign(new Error('Odd'), { status: 503 });
        assert.equal(run(err).status, 400);
    });

    test('sends the code of an ApiError as it is, whatever its status', () => {
        const sent = run(new ApiError('Missing', { status: 400, code: 'missing_parameter' }));
        assert.deepEqual(sent.body, {
            message: 'Bad Request',
            error: 'Missing',
            status: 400,
            code: 'missing_parameter',
        });
        assert.equal(
            run(new ApiError('Gone', { status: 404, code: 'endpoint_not_found' })).body.code,
            'endpoint_not_found',
        );
    });

    test('sends invalid_parameter for a 400 without a code and internal_error for a 500', () => {
        assert.equal(run(new ApiError('Bad input')).body.code, 'invalid_parameter');
        assert.equal(run(new ApiError('Bad input', { status: 400 })).body.code, 'invalid_parameter');
        assert.equal(run(new ApiError('Broken', { status: 500 })).body.code, 'internal_error');
    });

    test('sends no code for another status without one', () => {
        assert.equal('code' in run(new HttpError(409, 'Taken')).body, false);
        assert.equal('code' in run(new ApiError('Busy', { status: 503 })).body, false);
    });

    test('ignores the code of an error that is not an ApiError', () => {
        const err = Object.assign(new Error('Odd'), { code: 'ENOENT' });
        assert.equal(run(err).body.code, 'invalid_parameter');
    });

    test('keeps the retry delay out of the body', () => {
        const sent = run(new ApiError('Busy', { status: 503, code: 'busy', retryAfter: 3 }));
        assert.deepEqual(Object.keys(sent.body), ['message', 'error', 'status', 'code']);
    });

    test('sends no code on a frozen version', () => {
        for (const version of ['v4', 'v5']) {
            const req = { version };
            assert.deepEqual(run(new Error('Bad input'), req).body, {
                message: 'Bad Request',
                error: 'Bad input',
                status: 400,
            });
            assert.equal('code' in run(new ApiError('Busy', { status: 503, code: 'busy' }), req).body, false);
        }
    });

    test('sends the code on v6, on a later version and on an unknown one', () => {
        for (const req of [{ version: 'v6' }, { version: 'v7' }, { version: 'v3' }, { version: 'constructor' }, {}]) {
            assert.equal(run(new Error('Bad input'), req).body.code, 'invalid_parameter', JSON.stringify(req));
        }
    });

    test('finds the version in the URL while the version middleware has not run', () => {
        assert.equal('code' in run(new Error('x'), { originalUrl: '/v4/jwt' }).body, false);
        assert.equal('code' in run(new Error('x'), { originalUrl: '/v5' }).body, false);
        assert.equal('code' in run(new Error('x'), { originalUrl: '/v%34/jwt?a=/v6' }).body, false);
        assert.equal(run(new Error('x'), { originalUrl: '/v6/jwt' }).body.code, 'invalid_parameter');
        assert.equal(run(new Error('x'), { originalUrl: '/auth' }).body.code, 'invalid_parameter');
        assert.equal(run(new Error('x'), { originalUrl: '/%E0%A4%A' }).body.code, 'invalid_parameter');
    });
});
