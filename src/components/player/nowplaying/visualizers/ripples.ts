/**
 * Ripples (behind the view): every hit in the song sends a ring out from the
 * middle of the view. The hits are found in the song's map, so each ring
 * starts on the frame its hit plays, never after it is heard. A hit's
 * strength sets its ring's width and brightness; a hit mostly in the lows
 * takes the art's tint, one in the highs the accent. Beneath, a soft pool
 * of light breathes with the bass.
 */
import type { SongMap } from "../../../../utils/songAnalysis";
import { bandMean, ease, mixRgb, rgba, vivid, type Visual, type VisualFrame, type VisualizerDef } from "./types";

/** A hit at least this strong (against the song's strong hits) makes a ring. */
export const RING_ONSET = 0.5;
/** Frames between rings at the least (160 ms at 50 fps): a roll of hits makes one ring, not a stack. */
export const RING_GAP = 8;
/** A ring's life, seconds. */
const LIFE = 1.8;
const MOST = 28;
/** A gap larger than this (frames) is a seek or a stall: start from the playhead, no backlog of rings. */
const JUMP = 12;

interface Ring {
  age: number;
  strength: number;
  /** 0 for a hit in the lows, 1 for one in the highs. */
  tone: number;
}

/** The frames from `after` (exclusive) to `upTo` (inclusive) where a ring starts: onsets that peak, are strong enough, and come `RING_GAP` after the last ring. */
export function ringFrames(map: SongMap, after: number, upTo: number, lastRing = -Infinity): number[] {
  const found: number[] = [];
  let previous = lastRing;
  for (let frame = Math.max(1, after + 1); frame <= upTo && frame < map.frames; frame++) {
    const value = map.onset[frame];
    if (value < RING_ONSET) continue;
    const next = frame + 1 < map.frames ? map.onset[frame + 1] : 0;
    // On a flat top, the first frame: that is when the hit starts.
    if (value > map.onset[frame - 1] && value >= next && frame - previous >= RING_GAP) {
      found.push(frame);
      previous = frame;
    }
  }
  return found;
}

function toneAt(map: SongMap, frame: number): number {
  let low = 0;
  let high = 0;
  const half = map.bands >> 1;
  for (let band = 0; band < map.bands; band++) {
    const value = map.data[frame * map.bands + band];
    if (band < half) low += value;
    else high += value;
  }
  return high / Math.max(1, low + high);
}

function ripples(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rings: Ring[] = [];
  let seen = -1;
  let seenMap: SongMap | null = null;
  let lastRing = -Infinity;
  let bass = 0;
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      const { dt, playing, map } = frame;
      if (map && playing && !frame.reduced) {
        const now = Math.floor(frame.t * map.fps);
        if (map !== seenMap || now < seen || now - seen > JUMP) {
          seen = now;
          lastRing = -Infinity;
        }
        for (const at of ringFrames(map, seen, now, lastRing)) {
          rings.push({ age: (now - at) / map.fps, strength: map.onset[at], tone: toneAt(map, at) });
          lastRing = at;
        }
        seen = now;
        seenMap = map;
        if (rings.length > MOST) rings = rings.slice(-MOST);
      } else if (!playing) {
        seen = -1;
      }
      if (playing && !frame.reduced) for (const ring of rings) ring.age += dt;
      rings = rings.filter((ring) => ring.age < LIFE);
      const level = playing ? Math.max(bandMean(frame.bands, 0, 7), bandMean(frame.ahead, 0, 7) * 0.9) : 0;
      bass = frame.reduced ? level * 0.6 : ease(bass, level, dt, level > bass ? 10 : 2.5);

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height * 0.55;
      const reach = Math.hypot(width, height) * 0.6;
      const low = vivid(frame.colors.tint, 190);
      const high = vivid(frame.colors.accent, 190);

      const pool = context.createRadialGradient(cx, cy, 0, cx, cy, reach * 0.5);
      pool.addColorStop(0, rgba(low, 0.06 + bass * 0.2));
      pool.addColorStop(1, rgba(low, 0));
      context.fillStyle = pool;
      context.fillRect(0, 0, width, height);

      for (const ring of rings) {
        const life = ring.age / LIFE;
        const spread = 1 - (1 - life) ** 3;
        const colour = mixRgb(low, high, Math.min(1, ring.tone * 1.6));
        context.beginPath();
        context.arc(cx, cy, 12 + spread * reach, 0, Math.PI * 2);
        context.lineWidth = 1 + ring.strength * 4 * (1 - life);
        context.strokeStyle = rgba(colour, ring.strength * 0.3 * (1 - life) ** 1.8);
        context.stroke();
      }
      // On a pause the rings hold where they are; only the pool settles.
      return playing || bass > 0.003;
    },
    dispose() {},
  };
}

export const RIPPLES: VisualizerDef = {
  id: "ripples",
  label: { en: "Ripples", ru: "Рябь" },
  placement: "backdrop",
  create: ripples,
};
