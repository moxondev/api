import { api, define } from './define.js';

export default define({
    name: 'plate',
    method: 'get',
    path: '/plate',
    category: 'fakeData',
    since: 6,
    params: {
        country: { type: 'string', options: ['fr', 'de', 'es', 'it', 'uk'], default: 'random' },
        mode: { type: 'string', options: ['fake', 'probable'], default: 'fake' },
        count: { type: 'integer', default: '1' },
    },
    example: { country: 'fr', mode: 'fake', count: '2' },
    run: ({ country, mode, count }, req) => {
        if (country !== undefined && typeof country !== 'string') {
            throw new Error('Please provide a valid country (&country={code})');
        }
        if (mode !== undefined && typeof mode !== 'string') throw new Error('Mode must be "fake" or "probable"');

        const amount = count === undefined ? 1 : typeof count === 'string' ? Number(count) : NaN;
        return api(req).plate(country, amount, mode as 'fake' | 'probable' | undefined);
    },
});
