import { type Request, type Response, Router } from 'express';

import { ticTacToeStorage } from '../storage/index.js';
import { refuse } from '../utils/errors.js';
import { since } from '../utils/helpers.js';
import { error } from '../utils/response.js';

const router = Router();

// Play a tic-tac-toe move
router.patch('/:version/tic-tac-toe/:game', (req: Request, res: Response) => {
    if (since(req.version, 6)) {
        error(res, 404, `Endpoint not available in ${req.version}.`, 'not_available_in_version');
        return;
    }

    const game = req.params.game as string;
    const { username, move, session } = (req.body as Record<string, string>) || {};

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

export default router;
