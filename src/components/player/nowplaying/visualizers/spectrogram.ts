/**
 * Two visualizers that draw the song's map itself, so the music can be seen
 * before it is heard:
 *
 * - Horizon (under the title): the song as a skyline, one bar per moment,
 *   as tall as it is loud and coloured by how high it sounds, scrolling
 *   right to left past a playhead a third of the way in. Behind it, dimmed,
 *   what just played; ahead of it, the next few seconds, already there.
 * - Waterfall (behind the view): the map falls from the top of the view and
 *   lands on the bottom edge as it plays, the lows in the middle, the highs
 *   out to the sides. A drop is visible seconds before it lands.
 *
 * Both place each moment by the playhead's exact time, fractions of a frame
 * included, so they scroll without steps. The waterfall paints the map into
 * a small image (a lane per band, a row per frame) and scales it up without
 * smoothing, so its lanes stay sharp.
 */
import type { SongMap } from "../../../../utils/songAnalysis";
import { mixRgb, rgba, vivid, type Rgb, type Visual, type VisualFrame, type VisualizerDef } from "./types";

/** A band's colour: the art's tint in the lows, toward the accent in the highs. */
function palette(tint: Rgb, accent: Rgb, bands: number): Rgb[] {
  const low = vivid(tint, 190);
  const high = vivid(accent, 190);
  return Array.from({ length: bands }, (_, band) => mixRgb(low, high, band / Math.max(1, bands - 1)));
}

/** A small image to paint the map into, grown as needed. */
function scratch() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  let image: ImageData | null = null;
  return {
    canvas,
    image(width: number, height: number): ImageData | null {
      if (!context) return null;
      if (!image || image.width !== width || image.height !== height) {
        canvas.width = width;
        canvas.height = height;
        image = context.createImageData(width, height);
      }
      return image;
    },
    put(data: ImageData) {
      context?.putImageData(data, 0, 0);
    },
  };
}

// ─── Horizon ───────────────────────────────────────────

/** Seconds shown behind and ahead of the playhead. */
const PAST = 1.2;
const FUTURE = 2.8;
/** Where the playhead sits, as a part of the width. */
const PLAYHEAD = PAST / (PAST + FUTURE);

/** A frame's loudness (mostly its peak band) and its tone (0 low to 1 high), from the map. */
export function frameLevel(data: Uint8Array, bands: number, index: number): { level: number; tone: number } {
  let sum = 0;
  let peak = 0;
  let weighted = 0;
  for (let band = 0; band < bands; band++) {
    const value = data[index * bands + band] / 255;
    sum += value;
    weighted += value * band;
    if (value > peak) peak = value;
  }
  return { level: 0.6 * peak + (0.4 * sum) / bands, tone: sum > 0 ? weighted / sum / Math.max(1, bands - 1) : 0 };
}

export interface Skyline {
  /** Each frame's height, 0..1, stretched across the song's own range. */
  level: Float32Array;
  tone: Float32Array;
}

/**
 * Every frame's height and tone, once per song. Heights are stretched from
 * the song's quiet floor (its 5th percentile) to its loud ceiling (its 99th),
 * so a song mastered loud still rises and falls.
 */
export function skylineOf(data: Uint8Array, bands: number, frames: number): Skyline {
  const level = new Float32Array(frames);
  const tone = new Float32Array(frames);
  for (let index = 0; index < frames; index++) {
    const reading = frameLevel(data, bands, index);
    level[index] = reading.level;
    tone[index] = reading.tone;
  }
  const sorted = Float32Array.from(level).sort();
  const floor = sorted[Math.floor(frames * 0.05)] ?? 0;
  const ceiling = sorted[Math.min(frames - 1, Math.floor(frames * 0.99))] ?? 1;
  const span = Math.max(0.05, ceiling - floor);
  for (let index = 0; index < frames; index++) level[index] = Math.min(1, Math.max(0, (level[index] - floor) / span)) ** 1.2;
  return { level, tone };
}

const skylines = new WeakMap<SongMap, Skyline>();

function horizon(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const map = frame.map;
      if (!map) return false;
      const { fps } = map;
      let skyline = skylines.get(map);
      if (!skyline) {
        skyline = skylineOf(map.data, map.bands, map.frames);
        skylines.set(map, skyline);
      }
      const perSecond = width / (PAST + FUTURE);
      const playX = width * PLAYHEAD;
      // One bar per frame when they fit; otherwise every second or third frame, each its span's loudest.
      const step = Math.max(1, Math.ceil(3 / (perSecond / fps)));
      const pitch = (perSecond / fps) * step;
      const bar = Math.max(1, pitch - 1);
      const low = vivid(frame.colors.tint, 190);
      const high = vivid(frame.colors.accent, 190);
      const middle = height / 2;
      const first = Math.floor(((frame.t - PAST) * fps) / step) * step;
      const last = Math.ceil((frame.t + FUTURE) * fps);
      for (let index = first; index <= last; index += step) {
        let level = 0;
        let tone = 0;
        for (let inner = index; inner < index + step; inner++) {
          if (inner < 0 || inner >= map.frames) continue;
          if (skyline.level[inner] >= level) [level, tone] = [skyline.level[inner], skyline.tone[inner]];
        }
        const x = playX + (index / fps - frame.t) * perSecond;
        if (x < -bar || x > width) continue;
        // The ends fade out rather than stop; what has played is dimmed.
        const edge = Math.min(1, x / (width * 0.08), (width - x) / (width * 0.1));
        const played = index + step <= frame.t * fps;
        const alpha = Math.max(0, edge) * (played ? 0.35 : 0.95);
        const half = Math.max(1, (0.06 + 0.94 * level) * (middle - 1));
        context.fillStyle = rgba(mixRgb(low, high, Math.min(1, tone * 2.2)), alpha);
        context.fillRect(x, middle - half, bar, half * 2);
      }
      // The playhead: a soft column of light where the song is now.
      const glow = context.createLinearGradient(playX - 5, 0, playX + 5, 0);
      glow.addColorStop(0, "rgba(255, 255, 255, 0)");
      glow.addColorStop(0.5, "rgba(255, 255, 255, 0.85)");
      glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      context.fillStyle = glow;
      context.fillRect(playX - 5, 0, 10, height);
      return frame.playing;
    },
    dispose() {},
  };
}

// ─── Waterfall ─────────────────────────────────────────

/** Seconds of the song falling toward the bottom edge. */
const FALL = 5;
const LANE = 4;

function waterfall(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  const paint = scratch();
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const map = frame.map;
      if (!map) return false;
      const { fps, bands, data } = map;
      const rows = Math.round(FALL * fps);
      // Each band is a lane of LANE pixels, the last one left dark: crisp lanes, no smear.
      const columns = bands * 2 * LANE;
      const image = paint.image(columns, rows + 1);
      if (!image) return false;
      const colours = palette(frame.colors.tint, frame.colors.accent, bands);
      const at = frame.t * fps;
      const now = Math.floor(at);
      for (let row = 0; row <= rows; row++) {
        // Row 0 of the image is the farthest ahead; the last row is now.
        const index = now + (rows - row);
        const inSong = index >= 0 && index < map.frames;
        // Faint far ahead, full as it lands.
        const shade = 0.12 + 0.88 * (row / rows) ** 1.6;
        for (let column = 0; column < columns; column++) {
          const lane = Math.floor(column / LANE);
          // The lows in the middle, the highs out to both sides.
          const band = lane < bands ? bands - 1 - lane : lane - bands;
          const value = inSong && column % LANE !== LANE - 1 ? data[index * bands + band] / 255 : 0;
          const pixel = (row * columns + column) * 4;
          const [r, g, b] = colours[band];
          image.data[pixel] = r;
          image.data[pixel + 1] = g;
          image.data[pixel + 2] = b;
          image.data[pixel + 3] = Math.round(150 * shade * Math.min(1, value ** 1.6 * 1.3));
        }
      }
      paint.put(image);

      // Each row's middle sits where its frame is, by the playhead's fraction of a frame.
      const rowHeight = height / rows;
      context.imageSmoothingEnabled = false;
      context.drawImage(paint.canvas, 0, (at - now - 0.5) * rowHeight, width, (rows + 1) * rowHeight);
      return frame.playing;
    },
    dispose() {},
  };
}

export const HORIZON: VisualizerDef = {
  id: "horizon",
  label: { en: "Horizon (sees ahead)", ru: "Горизонт (видит наперёд)" },
  placement: "strip",
  create: horizon,
};

export const WATERFALL: VisualizerDef = {
  id: "waterfall",
  label: { en: "Waterfall (sees ahead)", ru: "Водопад (видит наперёд)" },
  placement: "backdrop",
  create: waterfall,
};
