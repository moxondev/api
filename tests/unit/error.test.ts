import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import type { NextFunction, Request, Response } from 'express';

import { errorHandler } from '../../src/middleware/error.js';

interface Sent {
    status: number;
    headers: Record<string, string>;
    body: Record<string, unknown>;
    through: 'jsonResponse' | 'send';
}

/**
 * Runs the error handler against a minimal response and collects what it sent.
 *
 * @param err - Error handed to the handler
 * @param withJsonResponse - Whether the response carries the jsonResponse helper
 * @param req - Request being answered, an empty one by default
 * @returns The status, headers and parsed body that were sent, and which path sent them
 */
function run(err: Error & { status?: number }, withJsonResponse = false, req: object = {}): Sent {
    const sent: Sent = { status: 0, headers: {}, body: {}, through: 'send' };
    const res = {
        status(code: number) {
            sent.status = code;
            return res;
        },
        setHeader(name: string, value: string) {
            sent.headers[name] = value;
            return res;
        },
        send(payload: string) {
            sent.body = JSON.parse(payload) as Record<string, unknown>;
            return res;
        },
        ...(withJsonResponse && {
            jsonResponse(payload: Record<string, unknown>) {
                sent.through = 'jsonResponse';
                sent.body = payload;
                return res;
            },
        }),
    };

    const original = console.error;
    console.error = () => {};
    try {
        errorHandler(err, req as Request, res as unknown as Response, (() => {}) as NextFunction);
    } finally {
        console.error = original;
    }
    return sent;
}

/**
 * Builds an error carrying an HTTP status, the way body-parser and http-errors do.
 *
 * @param message - Error message
 * @param status - HTTP status attached to the error
 * @returns The error
 */
function failure(message: string, status?: number): Error & { status?: number } {
    const err: Error & { status?: number } = new Error(message);
    if (status !== undefined) err.status = status;
    return err;
}

describe('errorHandler status', () => {
    test('passes through a client or server status carried by the error', () => {
        for (const status of [400, 401, 404, 405, 413, 415, 429, 500, 503, 599]) {
            const sent = run(failure('Boom', status));
            assert.equal(sent.status, status);
            assert.equal(sent.body.status, status);
            assert.equal(sent.body.error, 'Boom');
        }
    });

    test('answers 500 when the error has no status', () => {
        const sent = run(failure('Boom'));
        assert.equal(sent.status, 500);
        assert.deepEqual(sent.body, {
            message: 'Internal Server Error',
            error: 'Boom',
            status: 500,
            code: 'internal_error',
        });
    });

    test('answers 500 when the status is outside 400-599', () => {
        for (const status of [0, 200, 302, 399, 600, 1000, -500]) {
            const sent = run(failure('Boom', status));
            assert.equal(sent.status, 500, String(status));
            assert.equal(sent.body.error, 'Boom', String(status));
        }
    });

    test('answers 500 when the status is not a number', () => {
        for (const status of [null, {}, NaN, 'abc']) {
            const err = failure('Boom');
            (err as { status?: unknown }).status = status;
            assert.equal(run(err).status, 500, String(status));
        }
    });

    test('sends the body through jsonResponse when the response has it', () => {
        const sent = run(failure('Boom', 404), true);
        assert.equal(sent.through, 'jsonResponse');
        assert.equal(sent.status, 404);
        assert.equal(sent.body.code, undefined);
        assert.deepEqual(sent.body, { message: 'Not Found', error: 'Boom', status: 404 });
    });

    test('sends a pretty-printed JSON body otherwise', () => {
        const sent = run(failure('Boom', 404));
        assert.equal(sent.through, 'send');
        assert.equal(sent.headers['Content-Type'], 'application/json');
    });
});

describe('errorHandler 500 sanitizer', () => {
    const generic = 'An unexpected error occurred.';

    test('hides messages that look like paths, system codes or stack frames', () => {
        const leaks = [
            'ENOENT: no such file or directory, open /srv/app/data.json',
            'connect ECONNREFUSED 127.0.0.1:5432',
            'EPERM: operation not permitted',
            'Cannot read file /etc/passwd',
            'Failed to load C:\\Users\\app\\config',
            'TypeError at Object.run',
            'Unexpected token at position 4',
        ];
        for (const message of leaks) {
            const sent = run(failure(message));
            assert.equal(sent.status, 500, message);
            assert.equal(sent.body.error, generic, message);
            assert.equal(sent.body.message, 'Internal Server Error', message);
        }
    });

    test('also hides them when the error carries an explicit 500', () => {
        assert.equal(run(failure('ENOENT: missing', 500)).body.error, generic);
    });

    test('keeps a plain message', () => {
        for (const message of ['Boom', 'Something broke', 'Out of memory']) {
            assert.equal(run(failure(message)).body.error, message);
        }
    });

    test('matches system codes in any case', () => {
        assert.equal(run(failure('enoent while reading')).body.error, generic);
        assert.equal(run(failure('econnrefused')).body.error, generic);
    });

    test('does not sanitize a message sent with another status', () => {
        const message = 'ENOENT: no such file or directory, open /srv/app/data.json';
        for (const status of [400, 404, 413, 503]) {
            const sent = run(failure(message, status));
            assert.equal(sent.status, status);
            assert.equal(sent.body.error, message);
        }
    });
});

describe('errorHandler body-parser errors', () => {
    test('a malformed JSON body keeps its parser message under 400', () => {
        const message = "Expected property name or '}' in JSON at position 1 (line 1 column 2)";
        const sent = run(failure(message, 400));
        assert.deepEqual(sent.body, { message: 'Bad Request', error: message, status: 400, code: 'invalid_parameter' });
    });

    test('an oversized body keeps its parser message under 413', () => {
        const sent = run(failure('request entity too large', 413));
        assert.deepEqual(sent.body, {
            message: 'Payload Too Large',
            error: 'request entity too large',
            status: 413,
        });
    });

    test('an unsupported charset keeps its parser message under 415 with its own title', () => {
        const sent = run(failure('unsupported charset "UTF-16"', 415));
        assert.deepEqual(sent.body, {
            message: 'Unsupported Media Type',
            error: 'unsupported charset "UTF-16"',
            status: 415,
        });
    });

    test('names the code of a parser error from its type', () => {
        const codes: Record<string, [number, string]> = {
            'entity.too.large': [413, 'payload_too_large'],
            'parameters.too.many': [413, 'payload_too_large'],
            'entity.parse.failed': [400, 'malformed_body'],
            'request.aborted': [400, 'malformed_body'],
            'request.size.invalid': [400, 'malformed_body'],
            'charset.unsupported': [415, 'unsupported_media_type'],
            'encoding.unsupported': [415, 'unsupported_media_type'],
        };
        for (const [type, [status, code]] of Object.entries(codes)) {
            const err = failure('x', status);
            (err as { type?: string }).type = type;
            const sent = run(err, false, { originalUrl: '/v6/jwt' });
            assert.deepEqual(Object.keys(sent.body), ['message', 'error', 'status', 'code'], type);
            assert.equal(sent.body.code, code, type);
            assert.equal(sent.body.status, status, type);
        }
    });

    test('keeps the type itself out of the body', () => {
        const err = failure('x', 400);
        (err as { type?: string }).type = 'entity.parse.failed';
        assert.equal(JSON.stringify(run(err).body).includes('entity.parse.failed'), false);
    });

    test('sends no code for a parser status without a type', () => {
        assert.equal(run(failure('request entity too large', 413)).body.code, undefined);
        assert.equal(run(failure('unsupported charset "UTF-16"', 415)).body.code, undefined);
    });

    test('sends no code on a frozen version', () => {
        for (const url of ['/v4/jwt', '/v5/jwt?x=1']) {
            const err = failure('x', 400);
            (err as { type?: string }).type = 'entity.parse.failed';
            assert.deepEqual(run(err, false, { originalUrl: url }).body, {
                message: 'Bad Request',
                error: 'x',
                status: 400,
            });
            assert.deepEqual(Object.keys(run(failure('Boom'), false, { originalUrl: url }).body), [
                'message',
                'error',
                'status',
            ]);
        }
    });

    test('sends the code of the 500 on v6 and when the version is unknown', () => {
        for (const url of ['/v6/jwt', '/v9/jwt', '/health', undefined]) {
            assert.equal(run(failure('Boom'), false, { originalUrl: url }).body.code, 'internal_error', String(url));
        }
    });
});

describe('errorHandler status titles', () => {
    test('names every status of the table', () => {
        const titles: Record<number, string> = {
            400: 'Bad Request',
            401: 'Unauthorized',
            403: 'Forbidden',
            404: 'Not Found',
            405: 'Method Not Allowed',
            409: 'Conflict',
            413: 'Payload Too Large',
            415: 'Unsupported Media Type',
            422: 'Unprocessable Entity',
            429: 'Too Many Requests',
            500: 'Internal Server Error',
            502: 'Bad Gateway',
            503: 'Service Unavailable',
            504: 'Gateway Timeout',
        };
        for (const [status, title] of Object.entries(titles)) {
            assert.equal(run(failure('x', Number(status))).body.message, title, status);
        }
    });

    test('falls back to a generic title for a status outside the table', () => {
        for (const status of [402, 408, 418, 507, 599]) {
            const sent = run(failure('x', status));
            assert.equal(sent.status, status);
            assert.equal(sent.body.message, 'Error', String(status));
        }
    });
});
