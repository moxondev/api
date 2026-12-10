import { hexToRgb, rgbToHex } from '../../utils/colors.js';

export interface ContrastLevels {
    normal: boolean;
    large: boolean;
}

export interface ContrastResult {
    fg: string;
    bg: string;
    ratio: number;
    aa: ContrastLevels;
    aaa: ContrastLevels;
    ui: boolean;
}

/**
 * Computes the relative luminance of an sRGB color as defined by WCAG 2.x.
 *
 * @param rgb - RGB tuple with values 0-255
 * @returns Relative luminance between 0 (black) and 1 (white)
 */
function luminance(rgb: [number, number, number]): number {
    const [r, g, b] = rgb.map((channel) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes the WCAG contrast ratio of two colors and tells which conformance levels it reaches.
 * The ratio is truncated to 2 decimals, never rounded, and the thresholds are tested on the exact value.
 *
 * @param fg - Foreground color (#RRGGBB or RRGGBB)
 * @param bg - Background color (#RRGGBB or RRGGBB)
 * @returns Normalized colors, truncated ratio, AA and AAA results for normal and large text, and the 3:1 interface check
 * @throws Error if one of the colors is invalid
 */
export default function contrast(fg: string, bg: string): ContrastResult {
    const first = hexToRgb(fg);
    const second = hexToRgb(bg);
    const a = luminance(first);
    const b = luminance(second);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

    return {
        fg: rgbToHex(...first),
        bg: rgbToHex(...second),
        ratio: Math.floor(ratio * 100) / 100,
        aa: { normal: ratio >= 4.5, large: ratio >= 3 },
        aaa: { normal: ratio >= 7, large: ratio >= 4.5 },
        ui: ratio >= 3,
    };
}
