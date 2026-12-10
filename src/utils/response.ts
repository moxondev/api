import type { Request, Response } from 'express';

import { versions } from '../config/versions.js';
import { STATUS_MESSAGES } from '../constants.js';
import { since } from './helpers.js';

const DEFAULT_CODES: Record<number, string> = {
    400: 'invalid_parameter',
    500: 'internal_error',
};

/**
 * Tells whether the error body of a request carries the machine-readable code. The code belongs to the v6 format:
 * a request made for a frozen version (v4, v5) keeps the body it always had, while a request whose version is
 * unknown or not in the path (a missing version, /auth, /health) is answered in the current format.
 *
 * @param req - Request being answered, when there is one
 * @returns False only when the request targets a known version older than v6
 */
function carriesCode(req: Request | undefined): boolean {
    let version = req?.version;
    if (version === undefined) {
        const segment = req?.originalUrl?.match(/^\/([^/?#]*)/)?.[1] ?? '';
        try {
            version = decodeURIComponent(segment);
        } catch {
            version = segment;
        }
    }
    return !(Object.hasOwn(versions, version) && !since(version, 6));
}

/**
 * Sends a standardized JSON error response. From v6 on the body also carries a stable code: the one given, or
 * invalid_parameter for a 400 and internal_error for a 500 that have none.
 *
 * @param res - Express response object
 * @param status - HTTP status code
 * @param message - Error description
 * @param code - Stable machine-readable name of the failure, sent from v6 on
 * @param req - Request being answered, which says whether the body carries the code (the one of the response by default)
 */
export function error(
    res: Response,
    status: number,
    message: string,
    code?: string,
    req: Request | undefined = res.req,
): void {
    const body: Record<string, unknown> = {
        message: STATUS_MESSAGES[status] ?? 'Error',
        error: message,
        status,
    };

    const named = code ?? DEFAULT_CODES[status];
    if (named !== undefined && carriesCode(req)) body.code = named;

    if (typeof res.jsonResponse === 'function') {
        res.status(status).jsonResponse(body);
    } else {
        res.status(status)
            .setHeader('Content-Type', 'application/json')
            .send(JSON.stringify(body, null, 2));
    }
}
