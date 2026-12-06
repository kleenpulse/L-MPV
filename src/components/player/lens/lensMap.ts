/**
 * The displacement map of a glass lens shaped like a pill: for each pixel,
 * how far away (and which way) the lens shows what is behind it. Fed to an SVG
 * `feDisplacementMap` that a CSS `backdrop-filter` runs, so the lens bends the
 * page under it (the scrub line, its marks), never the video, which the page
 * cannot see.
 *
 * Two effects, added together:
 * - the middle magnifies: each pixel shows a point nearer the centre;
 * - near the rim the glass bends inward, as a rounded edge does, so the edge
 *   of whatever passes under it curves.
 *
 * The idea of baking the bend into a map for `backdrop-filter` is from Liquid
 * Glass UI (MIT, Bilal Abdullah Gürşen, https://github.com/bilalgursen/liquid-glass).
 */

export type LensOptions = {
  /** How much the middle magnifies: 1.6 shows the middle 1/1.6 of what is under it. */
  magnify: number;
  /** How far the rim pulls inward at the very edge, px. */
  bend: number;
  /** How wide the rim is, as a share of the pill's half-height (0 to 1). */
  bevel: number;
};

export const LENS_DEFAULTS: LensOptions = { magnify: 1.6, bend: 3, bevel: 0.8 };

export type LensMap = {
  width: number;
  height: number;
  /** RGBA: red is the horizontal shift, green the vertical, 128 is none. */
  data: Uint8ClampedArray;
  /** The `scale` to give `feDisplacementMap`: the largest shift is half of it. */
  scale: number;
};

/** Signed distance from a point to a pill centred on 0 (negative inside), and the outward direction there. */
export function pillDistance(x: number, y: number, halfWidth: number, radius: number): { d: number; nx: number; ny: number } {
  const straight = Math.max(0, halfWidth - radius);
  const qx = Math.max(0, Math.abs(x) - straight);
  const qy = Math.abs(y);
  const length = Math.hypot(qx, qy);
  const d = length - radius;
  if (length < 1e-6) return { d, nx: 0, ny: Math.sign(y) || 1 };
  return { d, nx: (qx / length) * (Math.sign(x) || 1), ny: (qy / length) * (Math.sign(y) || 1) };
}

/** The map for a lens `width` x `height` CSS px, drawn at `density` pixels per CSS px. */
export function lensMap(width: number, height: number, density = 2, options: LensOptions = LENS_DEFAULTS): LensMap {
  const w = Math.max(1, Math.round(width * density));
  const h = Math.max(1, Math.round(height * density));
  const radius = height / 2;
  const bevel = Math.max(0.5, radius * options.bevel);
  const toward = 1 - 1 / options.magnify;
  // The largest shift: the magnify at the pill's far end plus the full bend.
  const most = (width / 2) * toward + options.bend + 1;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const x = (column + 0.5) / density - width / 2;
      const y = (row + 0.5) / density - height / 2;
      const { d, nx, ny } = pillDistance(x, y, width / 2, radius);
      let dx = 0;
      let dy = 0;
      if (d < 0) {
        dx = -x * toward;
        dy = -y * toward;
        const rim = Math.min(1, Math.max(0, 1 + d / bevel));
        const pull = options.bend * rim ** 2.5;
        dx -= nx * pull;
        dy -= ny * pull;
      }
      const at = (row * w + column) * 4;
      data[at] = Math.round(128 + (dx / most) * 127);
      data[at + 1] = Math.round(128 + (dy / most) * 127);
      data[at + 2] = 128;
      data[at + 3] = 255;
    }
  }
  return { width: w, height: h, data, scale: most * 2 };
}

/** The map as a PNG data URL, for an `feImage`. Browser only. */
export function lensMapUrl(map: LensMap): string {
  const canvas = document.createElement("canvas");
  canvas.width = map.width;
  canvas.height = map.height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.putImageData(new ImageData(new Uint8ClampedArray(map.data), map.width, map.height), 0, 0);
  return canvas.toDataURL("image/png");
}
