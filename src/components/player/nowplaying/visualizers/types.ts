/**
 * What a Now Playing visualizer is given each frame, and what it must do.
 *
 * Every visualizer reads the song's map (see utils/songAnalysis): the
 * spectrum at the playhead, what arrives in the next moment, and where new
 * sound starts. Nothing listens to the speakers, so a visualizer is on time
 * and moves the same at any volume.
 */
import type { SongMap } from "../../../../utils/songAnalysis";

export type Rgb = readonly [number, number, number];

export interface VisualFrame {
  /** Seconds into the song, smooth between the player's reports. */
  t: number;
  /** Seconds since the last frame. */
  dt: number;
  playing: boolean;
  /** Each band now, 0..1, lows first. All zero without a map. */
  bands: Float32Array;
  /** Each band's strongest value over the next `AHEAD` seconds. */
  ahead: Float32Array;
  /** How much new sound starts now, 0..1. */
  onset: number;
  map: SongMap | null;
  /** The player's accent and the song's art tint. */
  colors: { accent: Rgb; tint: Rgb };
  /** Reduced motion: draw a still picture that reads as the visual. */
  reduced: boolean;
}

/** How far ahead `VisualFrame.ahead` looks, seconds. */
export const AHEAD = 0.12;

export interface Visual {
  /** CSS pixels and the device pixel ratio; the canvas buffer is already sized. */
  resize(width: number, height: number, dpr: number): void;
  /** Draws one frame. False once nothing is moving (paused and settled). */
  draw(frame: VisualFrame): boolean;
  dispose(): void;
}

/** Where a visualizer lives: a strip under the song's name, or behind the whole view. */
export type Placement = "strip" | "backdrop";

export interface VisualizerDef {
  id: string;
  label: { en: string; ru: string };
  placement: Placement;
  /** A class for the canvas, for a visual that wants CSS (a blur, a blend). */
  className?: string;
  /** Draw at this part of the canvas's resolution (soft visuals need less). Default 1. */
  resolution?: number;
  create(canvas: HTMLCanvasElement): Visual | null;
}

/** Eases `from` toward `to` at `rate` per second, the same at any frame rate. */
export const ease = (from: number, to: number, dt: number, rate: number) => from + (to - from) * (1 - Math.exp(-dt * rate));

export const rgba = ([r, g, b]: Rgb, alpha: number) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;

export const mixRgb = (a: Rgb, b: Rgb, amount: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * amount),
  Math.round(a[1] + (b[1] - a[1]) * amount),
  Math.round(a[2] + (b[2] - a[2]) * amount),
];

/** The same hue made bright enough to glow on black. */
export function vivid(color: Rgb, floor = 170): Rgb {
  const high = Math.max(...color, 1);
  const lift = high < floor ? floor / high : 1;
  return [Math.min(255, color[0] * lift), Math.min(255, color[1] * lift), Math.min(255, color[2] * lift)].map(Math.round) as unknown as Rgb;
}

/** The mean of bands `from` to `to` (exclusive). */
export function bandMean(bands: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let band = from; band < to; band++) sum += bands[band] ?? 0;
  return to > from ? sum / (to - from) : 0;
}
