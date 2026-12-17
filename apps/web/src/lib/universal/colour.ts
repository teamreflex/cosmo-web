/**
 * Red, green and blue of a `#rrggbb` colour, each from 0 to 255.
 */
function hexChannels(hex: string): [number, number, number] {
  const channel = (offset: number) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16);
  return [channel(1), channel(3), channel(5)];
}

/**
 * WCAG relative luminance of a `#rrggbb` colour, from 0 (black) to 1 (white).
 */
export function luminance(hex: string) {
  const linear = (value: number) => {
    const share = value / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexChannels(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * WCAG contrast ratio between two `#rrggbb` colours, from 1 (the same) to 21 (black on white).
 */
export function contrast(a: string, b: string) {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/**
 * A colour as COSMO's metadata writes it, as a lowercase `#rrggbb`: hex with or without its `#`
 * and with stray spaces, or `rgb(r, g, b)`. Null for anything else.
 */
export function parseColour(value: string) {
  const text = value.trim().toLowerCase();
  const hex = /^#?([0-9a-f]{6})$/.exec(text);
  if (hex !== null) return `#${hex[1]}`;
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(
    text,
  );
  if (rgb === null) return null;
  const channels = rgb.slice(1).map(Number);
  return channels.every((channel) => channel <= 255) ? toHex(channels) : null;
}

/**
 * `#rrggbb` from red, green and blue, each from 0 to 255.
 */
function toHex(channels: number[]) {
  return `#${channels.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * `#rrggbb` as a CSS `rgba()` at the given opacity.
 */
export function withAlpha(color: string, alpha: number) {
  return `rgba(${hexChannels(color).join(", ")}, ${alpha})`;
}

/**
 * The colour `share` of the way from `from` to `to`, each channel mixed in sRGB.
 */
export function mix(from: string, to: string, share: number) {
  const [r1, g1, b1] = hexChannels(from);
  const [r2, g2, b2] = hexChannels(to);
  const lerp = (a: number, b: number) => a + (b - a) * share;
  return toHex([lerp(r1, r2), lerp(g1, g2), lerp(b1, b2)]);
}

/**
 * Hue in degrees, then saturation and lightness from 0 to 1, of a `#rrggbb` colour.
 */
export function toHsl(color: string): [number, number, number] {
  const [red, green, blue] = hexChannels(color);
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return [0, 0, lightness];
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  const hue =
    max === r
      ? ((g - b) / delta + 6) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  return [hue * 60, saturation, lightness];
}

/**
 * `#rrggbb` from a hue in degrees and a saturation and lightness from 0 to 1.
 */
export function fromHsl(hue: number, saturation: number, lightness: number) {
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return 255 * (lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return toHex([channel(0), channel(8), channel(4)]);
}
