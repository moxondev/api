import { api, define } from './define.js';

export default define({
    name: 'contrast',
    method: 'get',
    path: '/contrast',
    category: 'images',
    since: 6,
    params: {
        fg: { required: true, type: 'string', missing: 'Please provide a foreground color (?fg=#767676)' },
        bg: { required: true, type: 'string', missing: 'Please provide a background color (&bg=#ffffff)' },
    },
    example: { fg: '#767676', bg: '#ffffff' },
    run: ({ fg, bg }, req) => api(req).contrast(fg as string, bg as string),
});
