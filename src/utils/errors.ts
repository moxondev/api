import type { Request, Response } from 'express';

import { error } from './response.js';

/**
 * Error of the API that can carry the status of the answer, a stable machine-readable code and a delay to wait.
 * It does not override the name, so it prints as a plain Error.
 */
export class ApiError extends Error {
    status?: number;
    code?: string;
    retryAfter?: number;

    /**
     * Builds the error.
     *
     * @param message - Message sent in the body of the answer
     * @param options - Status of the answer, code of the failure and seconds to wait before retrying, all optional
     */
    constructor(message: string, options: { status?: number; code?: string; retryAfter?: number } = {}) {
        super(message);
        this.status = options.status;
        this.code = options.code;
        this.retryAfter = options.retryAfter;
    }
}

const PARSER_CODES: Record<string, string> = {
    'entity.too.large': 'payload_too_large',
    'parameters.too.many': 'payload_too_large',
    'entity.parse.failed': 'malformed_body',
    'request.aborted': 'malformed_body',
    'request.size.invalid': 'malformed_body',
    'charset.unsupported': 'unsupported_media_type',
    'encoding.unsupported': 'unsupported_media_type',
};

/**
 * Finds the code of a failure raised by the body parser, from the type it attaches to its errors.
 *
 * @param err - Error handed to the error handler
 * @returns The code of the failure, or undefined when the error is not one the body parser is known to raise
 */
export function parserCode(err: unknown): string | undefined {
    const type = (err as { type?: unknown } | null)?.type;
    return typeof type === 'string' && Object.hasOwn(PARSER_CODES, type) ? PARSER_CODES[type] : undefined;
}

/**
 * Answers a failure with the shared error format: the status of an ApiError when it has one, a 400 otherwise,
 * the message of the error as the description and, from v6 on, its code.
 *
 * @param res - Express response object
 * @param err - Value thrown or rejected by a module, an endpoint or the body parser
 * @param req - Request being answered, so the answer follows the version it was made for
 */
export function refuse(res: Response, err: unknown, req: Request): void {
    const status = err instanceof ApiError && err.status !== undefined ? err.status : 400;
    error(res, status, (err as Error).message, err instanceof ApiError ? err.code : undefined, req);
}
