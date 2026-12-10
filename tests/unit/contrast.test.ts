import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import contrast from '../../src/modules/v6/contrast.js';

describe('contrast', () => {
    test('answers the documented example', () => {
        assert.deepEqual(contrast('#767676', '#ffffff'), {
            fg: '#767676',
            bg: '#ffffff',
            ratio: 4.54,
            aa: { normal: true, large: true },
            aaa: { normal: false, large: true },
            ui: true,
        });
    });

    test('black on white is 21:1 and passes every level', () => {
        const result = contrast('#000000', '#ffffff');
        assert.equal(result.ratio, 21);
        assert.deepEqual(result.aa, { normal: true, large: true });
        assert.deepEqual(result.aaa, { normal: true, large: true });
        assert.equal(result.ui, true);
    });

    test('the same color on itself is 1:1 and passes nothing', () => {
        const result = contrast('#336699', '#336699');
        assert.equal(result.ratio, 1);
        assert.deepEqual(result.aa, { normal: false, large: false });
        assert.deepEqual(result.aaa, { normal: false, large: false });
        assert.equal(result.ui, false);
    });

    test('the order of the colors does not change the ratio', () => {
        assert.equal(contrast('#ffffff', '#767676').ratio, contrast('#767676', '#ffffff').ratio);
        assert.equal(contrast('#ff0000', '#0000ff').ratio, contrast('#0000ff', '#ff0000').ratio);
    });

    test('#767676 on white (4.5422) is the lightest gray that passes AA for normal text', () => {
        assert.equal(contrast('#767676', '#ffffff').aa.normal, true);
        assert.equal(contrast('#767676', '#ffffff').ratio, 4.54);
    });

    test('#777777 on white (4.4781) fails AA for normal text but passes it for large text', () => {
        const result = contrast('#777777', '#ffffff');
        assert.equal(result.ratio, 4.47);
        assert.equal(result.aa.normal, false);
        assert.equal(result.aa.large, true);
        assert.equal(result.aaa.large, false);
    });

    test('the ratio is truncated, not rounded', () => {
        // 3.9985 would round to 4.00 and 4.4781 to 4.48
        assert.equal(contrast('#ff0000', '#ffffff').ratio, 3.99);
        assert.equal(contrast('#777777', '#ffffff').ratio, 4.47);
    });

    test('the levels are tested on the exact ratio, not on the rounded one', () => {
        // The exact ratios are 4.4992, 6.9996 and 2.9998: rounded they would all reach their threshold
        const aa = contrast('#00848a', '#ffffff');
        assert.equal(aa.ratio, 4.49);
        assert.equal(aa.aa.normal, false);
        assert.equal(aa.aaa.large, false);

        const aaa = contrast('#0651c6', '#ffffff');
        assert.equal(aaa.ratio, 6.99);
        assert.equal(aaa.aaa.normal, false);
        assert.equal(aaa.aa.normal, true);

        const ui = contrast('#0099ff', '#ffffff');
        assert.equal(ui.ratio, 2.99);
        assert.equal(ui.ui, false);
        assert.equal(ui.aa.large, false);
    });

    test('the interface threshold of 3:1 sits between #949494 (3.0335) and #959595 (2.9953)', () => {
        const pass = contrast('#949494', '#ffffff');
        const fail = contrast('#959595', '#ffffff');
        assert.equal(pass.ratio, 3.03);
        assert.equal(pass.ui, true);
        assert.equal(pass.aa.large, true);
        assert.equal(fail.ratio, 2.99);
        assert.equal(fail.ui, false);
        assert.equal(fail.aa.large, false);
    });

    test('the AAA thresholds are 7:1 for normal text and 4.5:1 for large text', () => {
        // #595959 on white reaches 7:1, #5c5c5c does not
        const near = contrast('#595959', '#ffffff');
        assert.equal(near.aaa.normal, true);
        assert.equal(near.aaa.large, true);
        const under = contrast('#5c5c5c', '#ffffff');
        assert.equal(under.aaa.normal, false);
        assert.equal(under.aaa.large, true);
    });

    test('works on a dark background', () => {
        const result = contrast('#ffffff', '#000000');
        assert.equal(result.ratio, 21);
        assert.equal(result.fg, '#ffffff');
        assert.equal(result.bg, '#000000');
    });

    test('accepts the hex without #, in any case, and normalizes it', () => {
        const result = contrast('FFFFFF', '767676');
        assert.equal(result.fg, '#ffffff');
        assert.equal(result.bg, '#767676');
        assert.equal(result.ratio, 4.54);
    });

    test('refuses three digit colors, as /color does', () => {
        assert.throws(() => contrast('#fff', '#000000'), /Invalid HEX color \(use #RRGGBB\)/);
        assert.throws(() => contrast('#000000', '#fff'), /Invalid HEX color \(use #RRGGBB\)/);
    });

    test('refuses anything else than hexadecimal digits', () => {
        for (const bad of ['', 'zzzzzz', '#12345', '#1234567', 'rgb(0,0,0)', '#ff66gg']) {
            assert.throws(() => contrast(bad, '#ffffff'), /Invalid HEX color/, JSON.stringify(bad));
        }
    });
});
