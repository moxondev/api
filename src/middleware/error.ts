import type { NextFunction, Request, Response } from 'express';

import { ApiError, parserCode, refuse } from '../utils/errors.js';

/**
 * Answers an error raised by a route, a middleware or the body parser.
 *
 * A status outside 400-599 becomes a 500, and the message of a 500 that shows a path or a stack frame is replaced
 * so that nothing internal leaves the server.
 *
 * @param err - Error handed over by Express, with the status set by the body parser when it has one
 * @param req - Request being answered, so the answer follows the version it was made for
 * @param res - Express response object
 * @param _next - Next middleware, unused since the handler always answers
 */
export function errorHandler(err: Error & { status?: number }, req: Request, res: Response, _next: NextFunction): void {
    console.error(err.stack);

    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    const sensitive = status === 500 && /\/[a-z]|\\[a-z]|ECONNREFUSED|ENOENT|EPERM|at\s+\w/i.test(err.message);
    refuse(
        res,
        new ApiError(sensitive ? 'An unexpected error occurred.' : err.message, { status, code: parserCode(err) }),
        req,
    );
}
