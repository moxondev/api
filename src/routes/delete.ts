import { type Request, type Response, Router } from 'express';

import { chatStorage, ticTacToeStorage } from '../storage/index.js';
import { refuse } from '../utils/errors.js';
import { since } from '../utils/helpers.js';
import { error } from '../utils/response.js';

const router = Router();

// Clear a private chat
router.delete('/:version/chat/:token', (req: Request, res: Response) => {
    if (since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${req.version}.`, 'not_available_in_version');
        return;
    }

    const token = req.params.token as string;
    const { username, session } = (req.body as Record<string, string>) || {};

    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }

    try {
        const result = req.module.chat('clear', {
            username,
            token,
            session,
            storage: chatStorage,
        });
        res.jsonResponse(result);
    } catch (err) {
        refuse(res, err, req);
    }
});

// Forfeit a tic-tac-toe game
router.delete('/:version/tic-tac-toe/:game', (req: Request, res: Response) => {
    if (since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${req.version}.`, 'not_available_in_version');
        return;
    }

    const game = req.params.game as string;
    const { username, session } = (req.body as Record<string, string>) || {};

    if (!username) {
        error(res, 400, 'Please provide a username (?username={username})', 'missing_parameter');
        return;
    }
    if (!session) {
        error(res, 400, 'Please provide a valid session ID (&session={ID})', 'missing_parameter');
        return;
    }

    try {
        const result = req.module.tic_tac_toe('forfeit', {
            username,
            session,
            game,
            storage: ticTacToeStorage,
        });
        res.jsonResponse(result);
    } catch (err) {
        refuse(res, err, req);
    }
});

export default router;
