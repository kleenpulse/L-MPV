/**
 * Song covers are often video thumbnails (16:9), and the tile maker fits a
 * picture inside its square with black bands. This finds such bands so the
 * picture can be shown without them, filling its square.
 *
 * Bands count only when they are near-black across the whole picture and
 * match on both sides, so a dark cover keeps its own dark edges.
 */

/** Percentages to cut from each side, as an `object-view-box` inset. */
export interface Bands {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const SIZE = 96;
const DARK = 14;
/** Bands thinner than this (share of the side) are not worth cutting. */
const MIN_SHARE = 0.04;

/** Bands in an RGBA pixel grid of `size`×`size`, or null when there are none. */
export function bandsIn(data: Uint8ClampedArray, size: number): Bands | null {
  const dark = (x: number, y: number) => {
    const at = (y * size + x) * 4;
    return Math.max(data[at], data[at + 1], data[at + 2]) <= DARK;
  };
  const row = (y: number) => {
    for (let x = 0; x < size; x++) if (!dark(x, y)) return false;
    return true;
  };
  const column = (x: number) => {
    for (let y = 0; y < size; y++) if (!dark(x, y)) return false;
    return true;
  };
  const run = (test: (index: number) => boolean, from: number, step: number) => {
    let count = 0;
    for (let index = from; index >= 0 && index < size && test(index); index += step) count++;
    return count;
  };
  const matched = (first: number, second: number) =>
    first === size || Math.abs(first - second) > 2 || Math.min(first, second) < size * MIN_SHARE ? 0 : Math.min(first, second);
  const vertical = matched(run(row, 0, 1), run(row, size - 1, -1));
  const horizontal = matched(run(column, 0, 1), run(column, size - 1, -1));
  if (!vertical && !horizontal) return null;
  const share = (count: number) => Math.round((count / size) * 1000) / 10;
  return { top: share(vertical), bottom: share(vertical), left: share(horizontal), right: share(horizontal) };
}

export function bandsOf(image: HTMLImageElement): Bands | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, SIZE, SIZE);
    return bandsIn(context.getImageData(0, 0, SIZE, SIZE).data, SIZE);
  } catch {
    return null;
  }
}

/** Style that shows the picture without its bands, filling its box. */
export function withoutBands(bands: Bands | null): { objectViewBox?: string; objectFit?: "cover" } {
  return bands ? { objectViewBox: `inset(${bands.top}% ${bands.right}% ${bands.bottom}% ${bands.left}%)`, objectFit: "cover" } : {};
}
