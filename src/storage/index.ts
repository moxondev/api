import { createQuota } from '@moxon/limiter';

import { plans } from '../config/plans.js';
import { RATE_LIMIT_HOUR } from '../constants.js';
import type { ChallengeStorage, ChatStorage, TicTacToeStorage } from '../types/storage.js';

// Hourly requests per client, shared with the health route; a request refused by the quota still counts in it
export const ipLimits = createQuota({ window: RATE_LIMIT_HOUR, limit: plans.default!.hourly, countRefused: true });

export const challengeStorage: ChallengeStorage = { usedNonces: new Map(), attempts: new Map() };

// Keys come from clients, so the stores have no prototype ('constructor' or '__proto__' stay plain keys)
export const chatStorage: ChatStorage = {
    messages: [],
    privateChats: Object.create(null),
    sessions: Object.create(null),
    rateLimits: Object.create(null),
};

export const ticTacToeStorage: TicTacToeStorage = {
    games: Object.create(null),
    sessions: Object.create(null),
    rateLimits: Object.create(null),
};
