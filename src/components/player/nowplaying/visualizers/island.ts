/**
 * The island: the two visuals of the Wanheda dynamic island's media activity,
 * brought over as they are.
 *
 * - Island bars: the pill's equalizer. Four bars, the spectrum in four bands
 *   spaced like hearing; each bar keeps an auto-gain (its recent floor and
 *   ceiling) and is stretched across that span, so the hats dance as hard as
 *   the kick. Bars snap up and drop fast.
 * - Island glow: the card's backdrop. A liquid of light rising from the
 *   bottom centre: the overall level lifts the surface and quickens its roll,
 *   the bass swells the centre and brightens the core; a light blur keeps
 *   the surface liquid. It settles to a low glow on pause.
 *
 * The island reads an AnalyserNode; here the map is read instead, and the
 * glow's rise is fed what arrives in the next moment, so it crests on the
 * beat rather than after it.
 */
import { ease, mixRgb, rgba, vivid, type Rgb, type Visual, type VisualFrame, type VisualizerDef } from "./types";

// ─── Levels (the island's lib/media/levels.ts) ─────────

export const BARS = 4;
/** Where a bar rests: silence, a pause, or no music. */
export const REST = 0.18;
/**
 * The map's 32 bands (25 Hz up, log-spaced) in four groups: the kick
 * (to ~85 Hz), bass and low mids (~280 Hz), mids (~1.2 kHz), and the highs
 * where the hats live (~6 kHz). Above that, as the island, nothing is read.
 */
export const GROUPS = [0, 6, 12, 19, 27] as const;

/** Each group as 0–1: mostly its peak, so a hit is not averaged away. */
export function groupLevels(bands: ArrayLike<number>, edges: readonly number[] = GROUPS): number[] {
  const out: number[] = [];
  for (let group = 0; group + 1 < edges.length; group++) {
    const from = edges[group];
    const to = Math.min(bands.length, edges[group + 1]);
    let sum = 0;
    let peak = 0;
    for (let index = from; index < to; index++) {
      const value = bands[index] ?? 0;
      sum += value;
      if (value > peak) peak = value;
    }
    out.push(to > from ? 0.65 * peak + (0.35 * sum) / (to - from) : 0);
  }
  return out;
}

/** Per bar: the recent floor and ceiling it is stretched between. */
export type Gain = { lo: number[]; hi: number[] };

export function newGain(bars = BARS): Gain {
  return { lo: Array.from({ length: bars }, () => 1), hi: Array.from({ length: bars }, () => 0) };
}

/** Narrowest span a bar is stretched over: below it, near-silence would turn into full-height noise. */
const MIN_SPAN = 0.12;

/**
 * Stretches each level across its bar's recent range. The ceiling jumps to a
 * new peak and sinks slowly; the floor drops to a new low and creeps up. A
 * gentle curve then lifts the middle. Updates `gain` in place.
 */
export function autoGain(gain: Gain, levels: readonly number[]): number[] {
  return levels.map((value, index) => {
    const hi = Math.max(value, (gain.hi[index] ?? 0) * 0.992 + value * 0.008);
    const lo = Math.min(value, (gain.lo[index] ?? 1) * 0.985 + value * 0.015);
    gain.hi[index] = hi;
    gain.lo[index] = lo;
    const span = Math.max(MIN_SPAN, hi - lo);
    const t = Math.min(1, Math.max(0, (value - lo) / span));
    return t ** 0.7;
  });
}

/** A bar's next height: snaps up, drops quickly, never below its rest. */
export function easeBar(previous: number, target: number, rise = 0.85, fall = 0.28): number {
  const t = Math.max(REST, Math.min(1, REST + target * (1 - REST)));
  return previous + (t - previous) * (t > previous ? rise : fall);
}

// ─── Island bars ───────────────────────────────────────

/** Still heights for reduced motion: reads as an equalizer, never as four dots. */
const STILL = [0.55, 0.9, 0.45, 0.7] as const;

function islandBars(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  const gain = newGain();
  let heights: number[] = Array.from({ length: BARS }, () => REST);
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      if (frame.reduced) {
        heights = frame.playing ? [...STILL] : heights.map(() => REST);
      } else {
        const levels = frame.playing && frame.map ? autoGain(gain, groupLevels(frame.bands)) : [];
        heights = heights.map((value, index) => easeBar(value, levels[index] ?? 0));
      }
      // The island's proportions: bars as wide as the gaps, a sixth of the height each.
      const tall = Math.min(height, 46);
      const bar = Math.max(3, Math.round(tall * 0.19));
      const top = (height - tall) / 2;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = "rgba(255, 255, 255, 0.85)";
      heights.forEach((value, index) => {
        const h = Math.max(bar, tall * value);
        context.beginPath();
        context.roundRect(index * bar * 2, top + (tall - h) / 2, bar, h, bar / 2);
        context.fill();
      });
      return frame.playing || heights.some((value) => value - REST > 0.002);
    },
    dispose() {},
  };
}

// ─── Island glow ───────────────────────────────────────

/** The surface's height at rest, and how much more the music adds, as parts of the view. */
const GLOW_REST = 0.12;
const GLOW_LIFT = 0.14;
/** The highest the surface may reach, from the bottom; a peak past it is pressed flat, softly. */
const CEILING = 0.4;
/** Reduced motion: the still glow's stand-in level. */
const GLOW_STILL = 0.3;

function islandGlow(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  const state = { energy: 0, bass: 0, phase: 0 };
  const gain = newGain();
  const aheadGain = newGain();
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      const { dt, playing: on } = frame;
      if (frame.reduced) {
        state.energy = on ? GLOW_STILL : 0;
        state.bass = on ? GLOW_STILL : 0;
      } else {
        const levels = on && frame.map ? autoGain(gain, groupLevels(frame.bands)) : [];
        const coming = on && frame.map ? autoGain(aheadGain, groupLevels(frame.ahead)) : [];
        const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
        // The rise aims at what is about to arrive, so the swell crests on the beat.
        const energy = Math.max(mean(levels), mean(coming) * 0.9);
        const bass = Math.max(levels[0] ?? 0, (coming[0] ?? 0) * 0.9);
        // Rises quickly, falls slowly: a beat lifts it, the fall reads as liquid settling.
        state.energy = ease(state.energy, energy, dt, energy > state.energy ? 9 : 2.5);
        state.bass = ease(state.bass, bass, dt, bass > state.bass ? 14 : 3.5);
        if (on) state.phase += dt * (0.8 + state.energy * 1.4);
      }

      const signal: Rgb = vivid(mixRgb(frame.colors.tint, frame.colors.accent, 0.25));
      const light: Rgb = [255, 255, 255];
      const w = width;
      const h = height;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, w, h);

      const level = h * (1 - (GLOW_REST + state.energy * GLOW_LIFT));
      const swell = h * (0.03 + state.bass * 0.07);
      const roll = 3 + state.energy * 8;
      const lid = h * (1 - CEILING);
      // A hump at the centre (where the sound "comes from") on two rolling sines,
      // squeezed to a fifth of whatever pokes above the lid.
      const surface = (x: number) => {
        const u = x / w - 0.5;
        const y = level - swell * Math.exp(-(u * u) / 0.05) + Math.sin(x * 0.018 + state.phase) * roll * 0.6 + Math.sin(x * 0.031 - state.phase * 1.4) * roll * 0.4;
        return y < lid ? lid - (lid - y) * 0.2 : y;
      };
      const crest = Math.max(level - swell - roll, lid - (lid - (level - swell - roll)) * 0.2);
      const line = new Path2D();
      line.moveTo(0, surface(0));
      for (let x = 4; x <= w + 4; x += 4) line.lineTo(x, surface(x));
      const liquid = new Path2D(line);
      liquid.lineTo(w, h);
      liquid.lineTo(0, h);
      liquid.closePath();

      // The body: the signal, deepening from the surface down.
      const body = context.createLinearGradient(0, crest, 0, h);
      // Lighter than the island's card: here the liquid spans a whole window.
      body.addColorStop(0, rgba(signal, 0.34));
      body.addColorStop(0.45, rgba(signal, 0.16));
      body.addColorStop(1, rgba(signal, 0.28));
      context.fillStyle = body;
      context.fill(liquid);

      // The core: a pool of light at the bottom centre that the bass brightens.
      const core = context.createRadialGradient(w / 2, h, 0, w / 2, h, w * 0.45);
      core.addColorStop(0, rgba(mixRgb(signal, light, 0.35), 0.18 + state.bass * 0.32));
      core.addColorStop(1, rgba(signal, 0));
      context.fillStyle = core;
      context.fill(liquid);

      // The surface itself catches the light: a thin bright rolling edge.
      context.lineWidth = 2 + state.energy * 2;
      context.strokeStyle = rgba(mixRgb(signal, light, 0.55), 0.45 + state.energy * 0.45);
      context.stroke(line);

      return on || state.energy > 0.003 || state.bass > 0.003;
    },
    dispose() {},
  };
}

export const ISLAND_BARS: VisualizerDef = {
  id: "island",
  label: { en: "Island bars", ru: "Столбики острова" },
  placement: "strip",
  create: islandBars,
};

export const ISLAND_GLOW: VisualizerDef = {
  id: "island-glow",
  label: { en: "Island glow", ru: "Свечение острова" },
  placement: "backdrop",
  className: "np-visual--blur",
  create: islandGlow,
};
