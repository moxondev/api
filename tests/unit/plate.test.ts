import { strict as assert } from 'node:assert';
import { afterEach, describe, mock, test } from 'node:test';

import * as v5 from '../../src/modules/v5.js';
import * as v6 from '../../src/modules/v6.js';
import plate, { type PlateMode } from '../../src/modules/v6/plate.js';

const DRAWS = 300;

const FR = 'ABCDEFGHJKLMNPQRSTVWXYZ';
const ES = 'BCDFGHJKLMNPRSTVWXYZ';
const IT = 'ABCDEFGHJKLMNPRSTVWXYZ';
const UK_FIRST = 'ABCDEFGHKLMNOPRSVWY';
const UK_SECOND = 'ABCDEFGHJKLMNOPRSTUVWXY';
const UK_RANDOM = 'ABCDEFGHJKLMNOPRSTUVWXYZ';

/**
 * Draws plates of a country and checks that the batch is well formed.
 *
 * @param country - Country code
 * @param mode - Mode of the plates
 * @param count - Number of plates to draw
 * @returns The drawn plates, as strings
 */
function draw(country: string, mode: PlateMode, count: number = DRAWS): string[] {
    const plates: string[] = [];
    while (plates.length < count) {
        const batch = plate(country, 10, mode).plates;
        for (const p of batch) assert.equal(p.mode, mode);
        plates.push(...batch.map((p) => p.plate));
    }
    return plates;
}

/**
 * Runs a function with the clock frozen on a date.
 *
 * @param date - ISO date the clock reads
 * @param fn - Function to run
 */
function at(date: string, fn: () => void): void {
    mock.timers.enable({ apis: ['Date'], now: new Date(date) });
    fn();
}

/**
 * Reads the index of a pair of letters in an alphabet, the first letter changing the slowest.
 *
 * @param pair - The two letters
 * @param alphabet - Letters of the sequence
 * @returns Position of the pair in the sequence
 */
function indexOf(pair: string, alphabet: string): number {
    return alphabet.indexOf(pair[0]!) * alphabet.length + alphabet.indexOf(pair[1]!);
}

afterEach(() => mock.timers.reset());

describe('plate', () => {
    describe('arguments', () => {
        test('gives one fake plate of a random country by default', () => {
            const { plates } = plate();
            assert.equal(plates.length, 1);
            assert.equal(plates[0]!.mode, 'fake');
        });

        test('answers the documented fields', () => {
            const [one] = plate('fr', 1, 'fake').plates;
            assert.deepEqual(Object.keys(one!), [
                'plate',
                'compact',
                'country',
                'countryCode',
                'mode',
                'format',
                'rule',
            ]);
            assert.equal(one!.country, 'France');
            assert.equal(one!.countryCode, 'FR');
            assert.equal(one!.format, 'AA-123-AA');
        });

        test('writes the compact form without spaces and hyphens', () => {
            for (const country of ['fr', 'es', 'it', 'uk', 'de']) {
                for (const p of plate(country, 10).plates) assert.equal(p.compact, p.plate.replace(/[ -]/g, ''));
            }
        });

        test('names the rule of a fake plate and no rule for a probable one', () => {
            for (const country of ['fr', 'es', 'it', 'uk', 'de']) {
                assert.ok(plate(country, 1, 'fake').plates[0]!.rule);
                assert.equal(plate(country, 1, 'probable').plates[0]!.rule, null);
            }
        });

        test('draws a batch in one country', () => {
            for (let i = 0; i < 50; i++) {
                const codes = new Set(plate(undefined, 10).plates.map((p) => p.countryCode));
                assert.equal(codes.size, 1);
            }
        });

        test('reaches every country when none is asked', () => {
            const codes = new Set<string>();
            for (let i = 0; i < 400; i++) codes.add(plate().plates[0]!.countryCode);
            assert.deepEqual([...codes].sort(), ['DE', 'ES', 'FR', 'IT', 'UK']);
        });

        test('accepts the country in any case, gb as uk, and an empty one as none', () => {
            assert.equal(plate('FR').plates[0]!.countryCode, 'FR');
            assert.equal(plate('Fr').plates[0]!.countryCode, 'FR');
            assert.equal(plate('gb').plates[0]!.countryCode, 'UK');
            assert.equal(plate('GB').plates[0]!.countryCode, 'UK');
            assert.ok(plate('').plates[0]!.countryCode);
        });

        test('refuses an unknown country', () => {
            assert.throws(() => plate('xx'), { message: 'Unknown country code "xx". Supported: de, es, fr, it, uk' });
            assert.throws(() => plate('constructor'), /Unknown country code "constructor"/);
            assert.throws(() => plate('__proto__'), /Unknown country code "__proto__"/);
        });

        test('refuses a count out of range or not an integer', () => {
            const message = 'Count must be an integer between 1 and 10';
            for (const count of [0, -1, 11, 1.5, NaN, Infinity]) {
                assert.throws(() => plate('fr', count), { message });
            }
            assert.equal(plate('fr', 10).plates.length, 10);
        });

        test('refuses an unknown mode', () => {
            assert.throws(() => plate('fr', 1, 'real' as PlateMode), { message: 'Mode must be "fake" or "probable"' });
            assert.throws(() => plate('fr', 1, '' as PlateMode), { message: 'Mode must be "fake" or "probable"' });
        });

        test('is exported by v6 and by no older version', () => {
            assert.equal(typeof v6.plate, 'function');
            assert.ok(!('plate' in v5));
        });
    });

    describe('France', () => {
        const shape = /^([A-Z]{2})-(\d{3})-([A-Z]{2})$/;

        test('fake plates carry exactly one of I, O, U, never in the first letter', () => {
            for (const p of draw('fr', 'fake')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                const letters = m[1]! + m[3]!;
                assert.equal([...letters].filter((c) => 'IOU'.includes(c)).length, 1, p);
                assert.ok(!'IOU'.includes(m[1]![0]!), p);
                assert.ok(m[2] !== '000', p);
            }
        });

        test('probable plates use the 23 letters, a number from 001, and never SS on the right', () => {
            for (const p of draw('fr', 'probable')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                for (const c of m[1]! + m[3]!) assert.ok(FR.includes(c), p);
                assert.ok(m[2] !== '000', p);
                assert.notEqual(m[3], 'SS', p);
            }
        });

        test('the left block stays below the frontier, which moves one block every 68 days', () => {
            const frontiers: [string, string][] = [
                ['2026-11-23', 'HN'],
                ['2026-12-17', 'HN'],
                ['2027-01-29', 'HN'],
                ['2027-01-30', 'HP'],
                ['2027-06-01', 'HQ'],
            ];
            for (const [date, last] of frontiers) {
                at(date, () => {
                    const max = indexOf(last, FR);
                    for (const p of draw('fr', 'probable', 600)) {
                        assert.ok(indexOf(p.slice(0, 2), FR) <= max, `${date} ${p} is past ${last}`);
                    }
                });
                mock.timers.reset();
            }
        });

        test('the frontier is clamped before the date of its anchor and before SS', () => {
            at('2020-01-01', () => {
                for (const p of draw('fr', 'probable', 600)) assert.ok(indexOf(p.slice(0, 2), FR) <= 173, p);
            });
            mock.timers.reset();
            at('2060-01-01', () => {
                for (const p of draw('fr', 'probable', 600)) assert.ok(indexOf(p.slice(0, 2), FR) <= 383, p);
            });
        });
    });

    describe('Spain', () => {
        const shape = /^(\d{4}) ([A-Z]{3})$/;

        test('fake plates carry exactly one vowel and never Q', () => {
            for (const p of draw('es', 'fake')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                assert.equal([...m[2]!].filter((c) => 'AEIOU'.includes(c)).length, 1, p);
                assert.ok(!m[2]!.includes('Q'), p);
                for (const c of m[2]!) assert.ok((ES + 'AEIOU').includes(c), p);
            }
        });

        test('probable plates use consonants only', () => {
            for (const p of draw('es', 'probable')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                for (const c of m[2]!) assert.ok(ES.includes(c), p);
            }
        });

        test('the series stays between DBB and a ceiling below what the DGT had issued', () => {
            const observed: [string, number][] = [
                ['2026-10-28', 4291],
                ['2026-11-20', 4304],
                ['2026-12-16', 4319],
            ];
            for (const [date, last] of observed) {
                at(date, () => {
                    for (const p of draw('es', 'probable', 600)) {
                        const index = indexOf(p.slice(5, 7), ES) * 20 + ES.indexOf(p[7]!);
                        assert.ok(index >= 800 && index < last, `${date} ${p} reaches ${index}`);
                    }
                });
                mock.timers.reset();
            }
        });

        test('the series never leaves the 8000 that three letters make', () => {
            at('2100-01-01', () => {
                for (const p of draw('es', 'probable', 600)) {
                    const index = indexOf(p.slice(5, 7), ES) * 20 + ES.indexOf(p[7]!);
                    assert.ok(index <= 7999, p);
                }
            });
        });
    });

    describe('Italy', () => {
        const shape = /^([A-Z]{2}) (\d{3}) ([A-Z]{2})$/;

        test('fake plates open with an excluded letter after a first letter without special series', () => {
            for (const p of draw('it', 'fake')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                assert.ok('ABDFGH'.includes(m[1]![0]!), p);
                assert.ok('IOQU'.includes(m[1]![1]!), p);
                for (const c of m[3]!) assert.ok(IT.includes(c), p);
            }
        });

        test('probable plates stay between DA and HB, skip EE and use the 22 letters', () => {
            for (const p of draw('it', 'probable')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                const index = indexOf(m[1]!, IT);
                assert.ok(index >= indexOf('DA', IT) && index <= indexOf('HB', IT), p);
                assert.notEqual(m[1], 'EE', p);
                for (const c of m[1]! + m[3]!) assert.ok(IT.includes(c), p);
            }
        });
    });

    describe('United Kingdom', () => {
        const shape = /^([A-Z]{2})(\d{2}) ([A-Z]{3})$/;

        test('fake plates carry a Z as the second letter of the memory tag', () => {
            for (const p of draw('uk', 'fake')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                assert.equal(m[1]![1], 'Z', p);
                assert.ok(UK_FIRST.includes(m[1]![0]!), p);
                for (const c of m[3]!) assert.ok(UK_RANDOM.includes(c), p);
            }
        });

        test('probable plates use the tag letters, never I, Q or Z, and no tag the DVLA skips', () => {
            for (const p of draw('uk', 'probable')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                assert.ok(UK_FIRST.includes(m[1]![0]!), p);
                assert.ok(UK_SECOND.includes(m[1]![1]!), p);
                assert.ok(!['MN', 'FO', 'FU', 'NF', 'HW'].includes(m[1]!), p);
                for (const c of m[3]!) assert.ok(!'IQ'.includes(c), p);
            }
        });

        test('the age identifier follows the clock', () => {
            const march = (from: number, to: number) =>
                Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
            const september = (from: number, to: number) => march(from + 50, to + 50);
            const periods: [string, string[]][] = [
                ['2026-10-28', [...march(12, 26), ...september(12, 26)]],
                ['2027-02-28', [...march(12, 26), ...september(12, 26)]],
                ['2027-03-01', [...march(13, 27), ...september(12, 26)]],
                ['2027-09-01', [...march(13, 27), ...september(13, 27)]],
            ];
            for (const [date, allowed] of periods) {
                at(date, () => {
                    const seen = new Set<string>();
                    for (const mode of ['fake', 'probable'] as const) {
                        for (const p of draw('uk', mode, 600)) seen.add(p.slice(2, 4));
                    }
                    for (const age of seen) assert.ok(allowed.includes(age), `${date} issued ${age}`);
                });
                mock.timers.reset();
            }
        });

        test('never issues the identifier of a period that has not started', () => {
            at('2027-02-28', () => {
                for (const p of draw('uk', 'probable', 600)) assert.notEqual(p.slice(2, 4), '27', p);
            });
            mock.timers.reset();
            at('2026-10-28', () => {
                for (const p of draw('uk', 'probable', 600)) assert.notEqual(p.slice(2, 4), '77', p);
            });
        });
    });

    describe('Germany', () => {
        const shape = /^([A-Z]{1,3})-([A-Z]{1,2}) (\d{1,4})$/;
        const bannedLetters = ['HJ', 'KZ', 'NS', 'SA', 'SS'];
        const bannedNumbers = ['14', '18', '28', '88', '188', '888', '1488', '1888', '8818', '8888'];

        test('fake plates have 9 characters, a 3-letter district and a 4-digit number', () => {
            for (const p of draw('de', 'fake')) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                assert.equal(m[1]!.length, 3, p);
                assert.equal(m[2]!.length, 2, p);
                assert.equal(m[3]!.length, 4, p);
                assert.ok(Number(m[3]) >= 1000, p);
                assert.ok(p.replace(/[ -]/g, '').length >= 9, p);
            }
        });

        test('probable plates keep to 8 characters, without leading zero or banned letters and numbers', () => {
            for (const p of draw('de', 'probable', 1000)) {
                const m = shape.exec(p)!;
                assert.ok(m, p);
                assert.ok(p.replace(/[ -]/g, '').length <= 8, p);
                assert.ok(!m[3]!.startsWith('0'), p);
                assert.ok(!bannedLetters.includes(m[2]!), p);
                assert.ok(!bannedNumbers.includes(m[3]!), p);
                assert.ok(!['Y', 'X', 'BD', 'BP', 'BW', 'THW'].includes(m[1]!), p);
            }
        });

        test('neither mode draws a banned number or banned letters', () => {
            for (const mode of ['fake', 'probable'] as const) {
                for (const p of draw('de', mode, 1000)) {
                    const m = shape.exec(p)!;
                    assert.ok(!bannedLetters.includes(m[2]!), p);
                    assert.ok(!bannedNumbers.includes(m[3]!), p);
                }
            }
        });
    });
});
