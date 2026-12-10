import { type Request, type Response, Router } from 'express';

import type { CaptchaVerification } from '../modules/v5/captcha.js';
import { challengeStorage, chatStorage, ticTacToeStorage } from '../storage/index.js';
import type { ChallengeStorage } from '../types/storage.js';
import type { ChallengeVerification } from '../utils/challenge.js';
import { refuse } from '../utils/errors.js';
import { since } from '../utils/helpers.js';
import { error } from '../utils/response.js';

const router = Router();

// Verify a captcha answer against its token
router.post('/:version/captcha', (req: Request, res: Response) => {
    const body = (req.body as Record<string, unknown>) || {};
    const { token, answer, minLength } = body;
    const { version } = req.params;

    const verifyFn = (
        req.module as {
            verifyCaptcha?: (t: string, a: string, s: ChallengeStorage, m?: number) => CaptchaVerification;
        }
    ).verifyCaptcha;
    if (!verifyFn) {
        error(res, 404, `Endpoint not available in ${version}.`, 'not_available_in_version');
        return;
    }
    if (!token || typeof token !== 'string') {
        error(res, 400, 'Please provide a token (?token={token})', 'missing_parameter');
        return;
    }
    if (!answer || typeof answer !== 'string') {
        error(res, 400, 'Please provide an answer (&answer={answer})', 'missing_parameter');
        return;
    }
    const min = minLength === undefined ? undefined : Number(minLength);
    if (min !== undefined && (!Number.isInteger(min) || min < 1)) {
        error(res, 400, 'Please provide a valid minimum length (&minLength={number})', 'missing_parameter');
        return;
    }

    try {
        res.jsonResponse(verifyFn(token, answer, challengeStorage, min));
    } catch (err) {
        refuse(res, err, req);
    }
});

// Generate a chart as SVG
router.post('/:version/chart', (req: Request, res: Response) => {
    const body = (req.body as Record<string, unknown>) || {};
    const { type, data, title, width, height, colors, bg, legend, mode } = body;
    const { version } = req.params;

    type ChartOutput = { contentType: string; body: string | Record<string, unknown> };
    const chartMod = (req.module as { chart?: Record<string, (d: unknown, o: unknown) => ChartOutput> }).chart;
    if (!chartMod) {
        error(res, 404, `Endpoint not available in ${version}.`, 'not_available_in_version');
        return;
    }
    if (!type || typeof type !== 'string' || !Object.hasOwn(chartMod, type)) {
        error(res, 400, 'Please provide a valid chart type (?type=bar|line|pie|donut)', 'missing_parameter');
        return;
    }

    try {
        const output = chartMod[type]!(data, { title, width, height, colors, bg, legend, mode });
        if (output.contentType === 'application/json') {
            res.jsonResponse(output.body as Record<string, unknown>);
        } else {
            res.type(output.contentType).send(output.body as string);
        }
    } catch (err) {
        refuse(res, err, req);
    }
});

// Store chat messages
router.post('/:version/chat', (req: Request, res: Response) => {
    const { username, message, timestamp, session, token } = (req.body as Record<string, string>) || {};

    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!message) {
        error(res, 400, 'Please provide a message (&message={message})', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }

    try {
        const result = req.module.chat('message', {
            username,
            message,
            timestamp,
            session,
            token,
            storage: chatStorage,
        });
        res.jsonResponse(result);
    } catch (err) {
        refuse(res, err, req);
    }
});

// Clear a private chat
router.post('/:version/chat/clear', (req: Request, res: Response) => {
    const { username, session, token } = (req.body as Record<string, string>) || {};
    const { version } = req.params;

    if (!since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${version}.`, 'not_available_in_version');
        return;
    }
    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!token) {
        error(res, 400, 'Please provide a valid token (&token={key}).', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }

    try {
        res.jsonResponse(req.module.chat('clear', { username, token, session, storage: chatStorage }));
    } catch (err) {
        refuse(res, err, req);
    }
});

// Display a private chat with a token
router.post('/:version/chat/private', (req: Request, res: Response) => {
    const { username, token } = (req.body as Record<string, string>) || {};

    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!token) {
        error(res, 400, 'Please provide a valid token (&token={key}).', 'missing_parameter');
        return;
    }

    try {
        const messages = req.module.chat('private', {
            username,
            token,
            storage: chatStorage,
        });
        res.jsonResponse(messages);
    } catch (err) {
        refuse(res, err, req);
    }
});

// Verify a solved proof-of-work challenge
router.post('/:version/pow', (req: Request, res: Response) => {
    const body = (req.body as Record<string, unknown>) || {};
    const { token, nonce } = body;
    const { version } = req.params;

    const verifyFn = (
        req.module as { verifyPow?: (t: string, n: string, s: ChallengeStorage) => ChallengeVerification }
    ).verifyPow;
    if (!verifyFn) {
        error(res, 404, `Endpoint not available in ${version}.`, 'not_available_in_version');
        return;
    }
    if (!token || typeof token !== 'string') {
        error(res, 400, 'Please provide a token (?token={token})', 'missing_parameter');
        return;
    }
    if (nonce === undefined || nonce === null) {
        error(res, 400, 'Please provide a nonce (&nonce={nonce})', 'missing_parameter');
        return;
    }

    try {
        res.jsonResponse(verifyFn(token, String(nonce), challengeStorage));
    } catch (err) {
        refuse(res, err, req);
    }
});

// Store tic tac toe games
router.post('/:version/tic-tac-toe', (req: Request, res: Response) => {
    if (since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${req.version}.`, 'not_available_in_version');
        return;
    }

    const { username, move, session, game } = (req.body as Record<string, string>) || {};

    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!move) {
        error(res, 400, 'Please provide a valid move (&move={move})', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }
    if (!game) {
        error(res, 400, 'Please provide a valid game ID (&game={ID})', 'missing_parameter');
        return;
    }

    try {
        const result = req.module.tic_tac_toe('play', {
            username,
            move,
            session,
            game,
            storage: ticTacToeStorage,
        });
        res.jsonResponse(result);
    } catch (err) {
        refuse(res, err, req);
    }
});

// Display a tic tac toe game with a token
router.post('/:version/tic-tac-toe/fetch', (req: Request, res: Response) => {
    const { username, game } = (req.body as Record<string, string>) || {};
    const privateGame = ((req.body as Record<string, unknown>) || {}).private as boolean | undefined;

    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }

    try {
        const result = req.module.tic_tac_toe('fetch', {
            username,
            game,
            private: privateGame,
            storage: ticTacToeStorage,
        });
        res.jsonResponse(result);
    } catch (err) {
        refuse(res, err, req);
    }
});

// Forfeit a tic-tac-toe game
router.post('/:version/tic-tac-toe/forfeit', (req: Request, res: Response) => {
    const { username, session, game } = (req.body as Record<string, string>) || {};
    const { version } = req.params;

    if (!since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${version}.`, 'not_available_in_version');
        return;
    }
    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }
    if (!game) {
        error(res, 400, 'Please provide a game ID (&game={ID})', 'missing_parameter');
        return;
    }

    try {
        res.jsonResponse(req.module.tic_tac_toe('forfeit', { username, session, game, storage: ticTacToeStorage }));
    } catch (err) {
        refuse(res, err, req);
    }
});

// List public tic tac toe games
router.post('/:version/tic-tac-toe/list', (req: Request, res: Response) => {
    try {
        const result = req.module.tic_tac_toe('list', {
            storage: ticTacToeStorage,
        });
        res.jsonResponse(result);
    } catch (err) {
        refuse(res, err, req);
    }
});

// Play a tic-tac-toe move
router.post('/:version/tic-tac-toe/play', (req: Request, res: Response) => {
    const { username, move, session, game } = (req.body as Record<string, string>) || {};
    const { version } = req.params;

    if (!since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${version}.`, 'not_available_in_version');
        return;
    }
    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!move) {
        error(res, 400, 'Please provide a valid move (&move={move})', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }
    if (!game) {
        error(res, 400, 'Please provide a game ID (&game={ID})', 'missing_parameter');
        return;
    }

    try {
        res.jsonResponse(req.module.tic_tac_toe('play', { username, move, session, game, storage: ticTacToeStorage }));
    } catch (err) {
        refuse(res, err, req);
    }
});

export default router;
