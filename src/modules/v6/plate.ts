import { MAX_PLATE_COUNT } from '../../constants.js';
import { random, randomNumber } from '../../utils/helpers.js';

export type PlateMode = 'fake' | 'probable';

export interface Plate {
    plate: string;
    compact: string;
    country: string;
    countryCode: string;
    mode: PlateMode;
    format: string;
    rule: string | null;
}

export interface PlateResult {
    plates: Plate[];
}

// A fake plate breaks a rule the authority never relaxes, a probable one stays below what was issued
interface Country {
    name: string;
    code: string;
    format: string;
    rule: string;
    fake: (now: Date) => string;
    probable: (now: Date) => string;
}

// Milliseconds in a day
const DAY = 86_400_000;

// French SIV letters: I, O and U are never issued. Source: arrete du 9 fevrier 2009, as of 2026-10-28
const FR_LETTERS = 'ABCDEFGHJKLMNPQRSTVWXYZ';

// HP opened on 2026-11-23, so HN (index 173) is the last complete block. Source: pdlv.fr, HP seen on 2026-12-17
const FR_ANCHOR = { time: Date.UTC(2026, 10, 23), index: 173 };

// The slowest left block observed lasted 68 days, so the frontier is never ahead of the real one
const FR_BLOCK_DAYS = 68;

// SS is reserved and never issued, so the left block stops right before it (index 384)
const FR_LAST_INDEX = 383;

// Spanish letters: consonants only, without Q and N-tilde. Source: DGT, as of 2026-10-28
const ES_LETTERS = 'BCDFGHJKLMNPRSTVWXYZ';

// NVZ (index 4319) ended the DGT daily file of 2026-12-16. Source: berencar.com, siago.org
const ES_ANCHOR = { time: Date.UTC(2026, 11, 16), index: 4319 };

// Series kept below the observed frontier
const ES_MARGIN = 30;

// Series issued a day, as assumed, below the observed 0.53
const ES_DAILY = 0.4;

// DBB (index 800) opened in 2004
const ES_FIRST_INDEX = 800;

// Three letters out of 20 make 8000 series
const ES_LAST_INDEX = 7999;

// Italian letters: I, O, Q and U are never used in civil plates
const IT_LETTERS = 'ABCDEFGHJKLMNPRSTVWXYZ';

// DA (index 66) opens the sequence of the pairs
const IT_FIRST_INDEX = 66;

// HB (index 155) is the last pair confirmed as issued, raised by hand only from a dated source
const IT_LAST_INDEX = 155;

// EE is skipped in the sequence (index 92)
const IT_SKIPPED_INDEX = 92;

// First letters with no special series, which the fake plates put before a letter that civil plates never use
const IT_FAKE_FIRST = 'ABDFGH';

// First letters of the British memory tags, which are those of the issuing areas
const UK_FIRST = 'ABCDEFGHKLMNOPRSVWY';

// Second letters of the memory tags, without I, Q and Z
const UK_SECOND = 'ABCDEFGHJKLMNOPRSTUVWXY';

// Random letters closing a British plate, without I and Q
const UK_RANDOM = 'ABCDEFGHJKLMNOPRSTUVWXYZ';

// Tags the DVLA never issues. Source: DVLA INF104
const UK_EXCLUDED = new Set(['MN', 'FO', 'FU', 'NF', 'HW']);

// The age identifiers of the last 15 years, at two a year
const UK_PERIODS = 30;

// Civil districts of one letter, from the KBA list, without umlauts and without the federal and Land codes
const DE_ONE = 'A B C D E F G H K L M N P R S W Z'.split(' ');

// Civil districts of two letters, on the same terms
const DE_TWO = (
    'AC AS BI BN BO BS DA DD DO DU ES FR GE GL HA HB HD HH HI HL HN IN KA KI KO KR KS LB LU MA MD MG MH MS MZ OB ' +
    'OF OL OS PA PB PF RE RO RS RT SB SG SI SN TR UL UN WN'
).split(' ');

// Civil districts of three letters, on the same terms
const DE_THREE = (
    'BAD BOT BRB CHA COE CUX DEG DEL EMD ERH FDS FFO GAP GER HAL HAM HER HRO HSK KLE LER LEV MTK MYK NMS NOH OHZ ' +
    'PIN ROW SIG STD TUT VEC VER WAF WES WHV WOB'
).split(' ');

// Letter pairs that the German authorities refuse, kept out of the probable plates as well
const DE_BANNED_LETTERS = new Set(['HJ', 'KZ', 'NS', 'SA', 'SS']);

// Numbers that the German authorities refuse, kept out of the probable plates as well
const DE_BANNED_NUMBERS = new Set(['14', '18', '28', '88', '188', '888', '1488', '1888', '8818', '8888']);

/**
 * Draws one character of an alphabet.
 *
 * @param alphabet - Characters to choose from
 * @returns One character of the alphabet
 */
function pick(alphabet: string): string {
    return alphabet[randomNumber(0, alphabet.length - 1)]!;
}

/**
 * Draws several characters of an alphabet, repeats allowed.
 *
 * @param alphabet - Characters to choose from
 * @param length - Number of characters to draw
 * @returns The drawn characters, as a string
 */
function pickMany(alphabet: string, length: number): string {
    return Array.from({ length }, () => pick(alphabet)).join('');
}

/**
 * Turns the index of a pair of letters into the pair, the first letter changing the slowest.
 *
 * @param index - Position of the pair in the sequence
 * @param alphabet - Letters of the sequence
 * @returns The two letters
 */
function pairAt(index: number, alphabet: string): string {
    return alphabet[Math.floor(index / alphabet.length)]! + alphabet[index % alphabet.length]!;
}

/**
 * Pads a number with zeros on the left.
 *
 * @param value - Number to write
 * @param width - Number of digits to reach
 * @returns The padded number
 */
function pad(value: number, width: number): string {
    return String(value).padStart(width, '0');
}

/**
 * Draws the letters and the number of a French plate below the frontier of the left block.
 * The frontier moves by one block every 68 days from its anchor, and never goes past the SS block.
 *
 * @param now - Date of the request
 * @returns The four letters, as left pair then right pair, and the three digits
 */
function frenchDraw(now: Date): { letters: string[]; number: string } {
    const elapsed = Math.floor((now.getTime() - FR_ANCHOR.time) / (FR_BLOCK_DAYS * DAY));
    const frontier = Math.min(FR_LAST_INDEX, Math.max(FR_ANCHOR.index, FR_ANCHOR.index + elapsed));

    let right = pickMany(FR_LETTERS, 2);
    while (right === 'SS') right = pickMany(FR_LETTERS, 2);

    return {
        letters: [...pairAt(randomNumber(0, frontier), FR_LETTERS), ...right],
        number: pad(randomNumber(1, 999), 3),
    };
}

/**
 * Writes a French plate in the SIV format.
 *
 * @param draw - Letters and number of the plate
 * @returns The plate, such as AB-123-CD
 */
function frenchFormat(draw: { letters: string[]; number: string }): string {
    const [a, b, c, d] = draw.letters;
    return `${a}${b}-${draw.number}-${c}${d}`;
}

/**
 * Draws a French plate that may exist today.
 *
 * @param now - Date of the request
 * @returns The plate, such as AB-123-CD
 */
function frenchProbable(now: Date): string {
    return frenchFormat(frenchDraw(now));
}

/**
 * Draws a French plate with one letter that the SIV never issues.
 * The first letter is left alone, so the plate still reads as a plate of the current series.
 *
 * @param now - Date of the request
 * @returns The plate, such as AB-123-CD
 */
function frenchFake(now: Date): string {
    const draw = frenchDraw(now);
    draw.letters[randomNumber(1, 3)] = pick('IOU');
    return frenchFormat(draw);
}

/**
 * Draws the series and the number of a Spanish plate below the frontier of the series.
 * The frontier advances slower than the real one, so a plate is never ahead of what the DGT issued.
 *
 * @param now - Date of the request
 * @param vowel - Whether one letter is replaced by a vowel, which Spanish plates never carry
 * @returns The plate, such as 1234 BCD
 */
function spanishPlate(now: Date, vowel: boolean): string {
    const days = Math.floor((now.getTime() - ES_ANCHOR.time) / DAY);
    const ceiling = ES_ANCHOR.index - ES_MARGIN + Math.floor(ES_DAILY * days);
    const index = randomNumber(ES_FIRST_INDEX, Math.min(ES_LAST_INDEX, Math.max(ES_FIRST_INDEX, ceiling)));

    const letters = [
        ES_LETTERS[Math.floor(index / 400)]!,
        ES_LETTERS[Math.floor(index / 20) % 20]!,
        ES_LETTERS[index % 20]!,
    ];
    if (vowel) letters[randomNumber(0, 2)] = pick('AEIOU');

    return `${pad(randomNumber(0, 9999), 4)} ${letters.join('')}`;
}

/**
 * Draws an Italian plate, whose first pair is chosen by the caller.
 *
 * @param first - Two letters opening the plate
 * @returns The plate, such as AB 123 CD
 */
function italianPlate(first: string): string {
    return `${first} ${pad(randomNumber(0, 999), 3)} ${pickMany(IT_LETTERS, 2)}`;
}

/**
 * Draws an Italian plate that may exist today, between DA and the last pair confirmed as issued.
 *
 * @returns The plate, such as FB 123 CD
 */
function italianProbable(): string {
    let index = randomNumber(IT_FIRST_INDEX, IT_LAST_INDEX);
    while (index === IT_SKIPPED_INDEX) index = randomNumber(IT_FIRST_INDEX, IT_LAST_INDEX);
    return italianPlate(pairAt(index, IT_LETTERS));
}

/**
 * Draws an Italian plate that opens with a letter pair no civil series uses.
 * The second letter is one that civil plates exclude, after a first letter without any special series.
 * The guarantee holds for the sequential series only: the personalised plates planned from 2028 may break it.
 *
 * @returns The plate, such as BU 123 CD
 */
function italianFake(): string {
    return italianPlate(pick(IT_FAKE_FIRST) + pick('IOQU'));
}

/**
 * Finds the age period a British plate is issued in, counted in half years.
 * March to August belongs to the year, September to February to the second half of the year that started it.
 *
 * @param now - Date of the request
 * @returns Number of the period, twice the year plus one for the September half
 */
function britishPeriod(now: Date): number {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();

    if (month >= 8) return 2 * year + 1;
    if (month <= 1) return 2 * (year - 1) + 1;
    return 2 * year;
}

/**
 * Writes the age identifier of a period: the year in March, the year plus 50 in September.
 *
 * @param period - Period number, as given by britishPeriod
 * @returns The two digits of the identifier
 */
function britishAge(period: number): string {
    const year = Math.floor(period / 2) % 100;
    return pad(period % 2 === 0 ? year : year + 50, 2);
}

/**
 * Draws a British plate dated in one of the last 15 years, never in a period still to come.
 *
 * @param now - Date of the request
 * @param tag - Draws the two letters of the memory tag
 * @returns The plate, such as AB12 CDE
 */
function britishPlate(now: Date, tag: () => string): string {
    const age = britishAge(britishPeriod(now) - randomNumber(0, UK_PERIODS - 1));
    return `${tag()}${age} ${pickMany(UK_RANDOM, 3)}`;
}

/**
 * Draws the memory tag of a British plate that the DVLA can issue.
 *
 * @returns Two letters, the second one without I, Q or Z
 */
function britishTag(): string {
    let tag = pick(UK_FIRST) + pick(UK_SECOND);
    while (UK_EXCLUDED.has(tag)) tag = pick(UK_FIRST) + pick(UK_SECOND);
    return tag;
}

/**
 * Draws a German district code, one letter being the rarest and two letters the most common.
 *
 * @returns The district code
 */
function germanDistrict(): string {
    const roll = randomNumber(1, 100);
    return random(roll <= 25 ? DE_ONE : roll <= 75 ? DE_TWO : DE_THREE);
}

/**
 * Draws a German plate of at most 8 characters, which is the longest the registration rules allow.
 * Letters and numbers with a bad reputation are drawn again, as a heuristic and not as a guarantee.
 *
 * @returns The plate, such as K-LM 4821
 */
function germanProbable(): string {
    for (;;) {
        const district = germanDistrict();
        const letters = pickMany('ABCDEFGHIJKLMNOPQRSTUVWXYZ', randomNumber(1, 100) <= 85 ? 2 : 1);
        const room = Math.min(4, 8 - district.length - letters.length);
        const digits = randomNumber(1, 100) <= 75 ? room : randomNumber(1, room);
        const number = String(randomNumber(10 ** (digits - 1), 10 ** digits - 1));

        const reputed = (district === 'HH' || letters === 'AH' || letters === 'HH') && ['18', '88'].includes(number);
        if (DE_BANNED_LETTERS.has(letters) || DE_BANNED_NUMBERS.has(number) || reputed) continue;
        return `${district}-${letters} ${number}`;
    }
}

/**
 * Draws a German plate of 9 characters, one more than the registration rules allow.
 *
 * @returns The plate, such as MYK-AB 4821
 */
function germanFake(): string {
    for (;;) {
        const letters = pickMany('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 2);
        const number = String(randomNumber(1000, 9999));
        if (DE_BANNED_LETTERS.has(letters) || DE_BANNED_NUMBERS.has(number)) continue;
        return `${random(DE_THREE)}-${letters} ${number}`;
    }
}

// One entry per supported country, in the alphabetical order of its code
const COUNTRIES: Record<string, Country> = {
    de: {
        name: 'Germany',
        code: 'DE',
        format: 'B-AB 1234',
        rule: 'German plates never exceed 8 characters',
        fake: germanFake,
        probable: germanProbable,
    },
    es: {
        name: 'Spain',
        code: 'ES',
        format: '1234 BCD',
        rule: 'Spanish plates never use vowels',
        fake: (now) => spanishPlate(now, true),
        probable: (now) => spanishPlate(now, false),
    },
    fr: {
        name: 'France',
        code: 'FR',
        format: 'AA-123-AA',
        rule: 'I, O and U are never used in French plates',
        fake: frenchFake,
        probable: frenchProbable,
    },
    it: {
        name: 'Italy',
        code: 'IT',
        format: 'AA 123 BB',
        rule: 'I, O, Q and U are never used in Italian plates',
        fake: italianFake,
        probable: italianProbable,
    },
    uk: {
        name: 'United Kingdom',
        code: 'UK',
        format: 'AB12 CDE',
        rule: 'Z is never used in a UK memory tag',
        fake: (now) => britishPlate(now, () => pick(UK_FIRST) + 'Z'),
        probable: (now) => britishPlate(now, britishTag),
    },
};

const SUPPORTED = Object.keys(COUNTRIES);

/**
 * Generates one or more licence plates of a country, either impossible to issue or plausible today.
 * A fake plate follows the format of the country but breaks a rule the registration authority never relaxes, so no
 * vehicle can carry it. A probable plate follows every rule and stays below the series issued so far, so it may
 * match a real vehicle.
 *
 * @param countryCode - Country code: "fr", "de", "es", "it" or "uk" ("gb" is accepted), random if omitted or empty
 * @param count - Number of plates, from 1 to 10
 * @param mode - "fake" for plates that can never exist, "probable" for plates that may exist
 * @returns Array of plates with their compact form, country, format and, when fake, the rule they break
 * @throws Error if the mode, the count or the country code is invalid
 */
export default function plate(countryCode?: string, count: number = 1, mode: PlateMode = 'fake'): PlateResult {
    if (mode !== 'fake' && mode !== 'probable') throw new Error('Mode must be "fake" or "probable"');
    if (!Number.isInteger(count) || count < 1 || count > MAX_PLATE_COUNT) {
        throw new Error(`Count must be an integer between 1 and ${MAX_PLATE_COUNT}`);
    }

    const asked = (countryCode ?? '').toLowerCase();
    const code = asked === '' ? random(SUPPORTED) : asked === 'gb' ? 'uk' : asked;
    if (!Object.hasOwn(COUNTRIES, code)) {
        throw new Error(`Unknown country code "${code}". Supported: ${SUPPORTED.join(', ')}`);
    }

    const country = COUNTRIES[code]!;
    const now = new Date();

    return {
        plates: Array.from({ length: count }, () => {
            const value = country[mode](now);
            return {
                plate: value,
                compact: value.replace(/[ -]/g, ''),
                country: country.name,
                countryCode: country.code,
                mode,
                format: country.format,
                rule: mode === 'fake' ? country.rule : null,
            };
        }),
    };
}
