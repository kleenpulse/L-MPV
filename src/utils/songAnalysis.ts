/**
 * A song's reading, made once in Rust and kept on disk (song_analysis):
 *
 * - its shape, loudness from start to end, drawn as the position line;
 * - its map, the spectrum 50 times a second for the whole song. Visualizers
 *   read the map at the playhead and ahead of it, so they follow the file:
 *   on time, at any volume, muted or not, and they see a drop coming.
 *
 * Asking for a new song stops the decode of the one before.
 */
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface SongMap {
  fps: number;
  bands: number;
  frames: number;
  /** Frame after frame, `bands` values from 0 to 255 each. */
  data: Uint8Array;
  /** How much new sound starts at each frame, 0..1 against the song's own strong hits. */
  onset: Float32Array;
}

export interface SongAnalysis {
  shape: Uint8Array;
  map: SongMap | null;
}

/** How much new sound starts at each frame: rises summed over the bands, scaled to the song's strong hits. */
export function onsetsOf(data: Uint8Array, bands: number, frames: number): Float32Array {
  const onset = new Float32Array(frames);
  for (let frame = 1; frame < frames; frame++) {
    let rise = 0;
    for (let band = 0; band < bands; band++) {
      const step = data[frame * bands + band] - data[(frame - 1) * bands + band];
      if (step > 0) rise += step;
    }
    onset[frame] = rise / (255 * bands);
  }
  // Scaled so the song's strongest few hits (the top 2 %) reach 1.
  const sorted = Float32Array.from(onset).sort();
  const strong = sorted[Math.floor(sorted.length * 0.98)] || sorted[sorted.length - 1] || 0;
  if (strong > 0) for (let frame = 0; frame < frames; frame++) onset[frame] = Math.min(1, onset[frame] / strong);
  return onset;
}

/** The analysis from `song_analysis`'s bytes, or null when they do not add up. */
export function parseAnalysis(buffer: ArrayBuffer): SongAnalysis | null {
  if (buffer.byteLength < 16) return null;
  const view = new DataView(buffer);
  const [fps, bands, frames, steps] = [0, 4, 8, 12].map((offset) => view.getUint32(offset, true));
  if (!fps || !bands || buffer.byteLength < 16 + steps + frames * bands) return null;
  const shape = new Uint8Array(buffer, 16, steps);
  const data = new Uint8Array(buffer, 16 + steps, frames * bands);
  return { shape, map: frames > 1 ? { fps, bands, frames, data, onset: onsetsOf(data, bands, frames) } : null };
}

/** Each band at `seconds`, 0..1, between the two nearest frames. Outside the song: silence. */
export function sampleMap(map: SongMap, seconds: number, out: Float32Array): Float32Array {
  const at = seconds * map.fps;
  const frame = Math.floor(at);
  const part = at - frame;
  for (let band = 0; band < map.bands; band++) {
    const here = frame >= 0 && frame < map.frames ? map.data[frame * map.bands + band] : 0;
    const next = frame + 1 >= 0 && frame + 1 < map.frames ? map.data[(frame + 1) * map.bands + band] : 0;
    out[band] = (here + (next - here) * part) / 255;
  }
  return out;
}

/** The onset at `seconds`, between the two nearest frames. */
export function onsetAt(map: SongMap, seconds: number): number {
  const at = seconds * map.fps;
  const frame = Math.floor(at);
  if (frame < 0 || frame >= map.frames) return 0;
  const next = frame + 1 < map.frames ? map.onset[frame + 1] : 0;
  return map.onset[frame] + (next - map.onset[frame]) * (at - frame);
}

/** Each band's strongest value from `seconds` to `seconds + span`: what is about to arrive. */
export function peakAhead(map: SongMap, seconds: number, span: number, out: Float32Array): Float32Array {
  out.fill(0);
  const first = Math.max(0, Math.floor(seconds * map.fps));
  const last = Math.min(map.frames - 1, Math.ceil((seconds + span) * map.fps));
  for (let frame = first; frame <= last; frame++) {
    for (let band = 0; band < map.bands; band++) out[band] = Math.max(out[band], map.data[frame * map.bands + band] / 255);
  }
  return out;
}

// ─── Fetching ──────────────────────────────────────────

/** Recent songs only: an hour-long mix's map is a few megabytes. */
const KEEP = 6;
const known = new Map<string, SongAnalysis | null>();
/** One decode per song, shared by everything on screen that reads it. */
const asked = new Map<string, Promise<SongAnalysis | null>>();

function remember(path: string, value: SongAnalysis | null) {
  known.delete(path);
  known.set(path, value);
  while (known.size > KEEP) known.delete(known.keys().next().value as string);
}

/** Resolves with the analysis (null when the song has none); rejects when a newer song stopped it. */
function fetchAnalysis(path: string): Promise<SongAnalysis | null> {
  let pending = asked.get(path);
  if (!pending) {
    pending = invoke<ArrayBuffer>("song_analysis", { path })
      .then((buffer) => {
        const value = parseAnalysis(buffer);
        remember(path, value);
        return value;
      })
      .catch((error) => {
        // A decode stopped for a newer song is asked again when it comes back.
        if (String(error).includes("CANCELLED")) throw error;
        remember(path, null);
        return null;
      })
      .finally(() => asked.delete(path));
    asked.set(path, pending);
  }
  return pending;
}

/** The analysis, `null` when the song has none, `undefined` while it is read. */
export function useSongAnalysis(path: string | null): SongAnalysis | null | undefined {
  const [value, setValue] = useState<SongAnalysis | null | undefined>(() => (path ? known.get(path) : undefined));
  useEffect(() => {
    if (!path) {
      setValue(undefined);
      return;
    }
    if (known.has(path)) {
      setValue(known.get(path));
      return;
    }
    setValue(undefined);
    let alive = true;
    fetchAnalysis(path).then(
      (result) => {
        if (alive) setValue(result);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [path]);
  return value;
}

/** The shape alone: `null` when the song has none, `undefined` while it is read. */
export function useSongShape(path: string | null): Uint8Array | null | undefined {
  const analysis = useSongAnalysis(path);
  return analysis === undefined ? undefined : (analysis?.shape ?? null);
}

/** `count` bars from a shape: each the loudest step it covers, 0 to 1. */
export function shapeBars(shape: Uint8Array, count: number): number[] {
  if (count <= 0) return [];
  if (!shape.length) return new Array(count).fill(0);
  return Array.from({ length: count }, (_, bar) => {
    const start = Math.floor((bar * shape.length) / count);
    const end = Math.max(start + 1, Math.floor(((bar + 1) * shape.length) / count));
    let loudest = 0;
    for (let step = start; step < Math.min(end, shape.length); step++) loudest = Math.max(loudest, shape[step]);
    return loudest / 255;
  });
}
