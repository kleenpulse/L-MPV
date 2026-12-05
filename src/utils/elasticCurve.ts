/**
 * Elastic time, the pure part: turns the loudness envelope of an audio stream
 * into a "fastness" curve, and marks the speeds Elastic time sets so they can
 * be told apart from a speed the user chose.
 *
 * Nothing here touches the player or the DOM, so it runs under `bun test`.
 */

/** Levels are half-decibel steps: 0 is -90 dBFS or quieter, 180 is 0 dBFS. */
const MAX_RANGE = 100; // The quiet end is never taken as more than 50 dB under the loud end.
const MIN_RANGE = 24; // Under 12 dB between quiet and loud, nothing counts as quiet.
const MIN_STEP_UP = 12; // Sound has to rise at least 6 dB over the quiet end to count as activity.
const RANGE_SHARE = 0.25; // ...or a quarter of the range, whichever is more.
const SILENT_LEVEL = 30; // -75 dBFS and under: digital silence and codec noise.
const MIN_SOUND_SHARE = 0.01; // Below this share of audible windows there is nothing to measure.
const QUIET_SHARE = 0.02;
const LOUD_SHARE = 0.95;

/** Windows kept at normal speed before sound starts, so the first word is never rushed. */
export const LEAD_IN_WINDOWS = 3;
/** Windows kept at normal speed after sound ends, so the tail of a line is never cut. */
export const LEAD_OUT_WINDOWS = 2;
/** A quiet stretch shorter than this (after the two margins) is left alone. */
export const MIN_FAST_WINDOWS = 4;

/**
 * The level from which a window counts as activity, or `null` when the track
 * has no quiet stretches to speak of (music, constant noise).
 */
export function activityThreshold(levels: ArrayLike<number>): number | null {
  // Digital silence says nothing about how quiet the film's own quiet is, so it
  // is left out of the measure. A track that is almost all silence has no curve.
  const sorted = Uint8Array.from(levels as ArrayLike<number>)
    .filter((level) => level > SILENT_LEVEL)
    .sort();
  const count = sorted.length;
  if (count === 0 || count < levels.length * MIN_SOUND_SHARE) return null;
  const at = (share: number) => sorted[Math.min(count - 1, Math.floor(count * share))];
  const loud = at(LOUD_SHARE);
  const quiet = Math.max(at(QUIET_SHARE), loud - MAX_RANGE);
  const range = loud - quiet;
  if (range < MIN_RANGE) return null;
  return quiet + Math.max(MIN_STEP_UP, range * RANGE_SHARE);
}

/**
 * One value per envelope window: 0 plays at normal speed, 1 at the top speed,
 * 0.5 is the step between them at each end of a fast stretch.
 */
export function buildFastness(levels: ArrayLike<number>): Float32Array {
  const count = levels.length;
  const fastness = new Float32Array(count);
  const threshold = activityThreshold(levels);
  if (threshold === null) return fastness;

  // Distance, in windows, to the nearest activity behind and ahead of each window.
  const far = count + LEAD_IN_WINDOWS + LEAD_OUT_WINDOWS;
  const sinceActive = new Int32Array(count);
  let distance = far;
  for (let i = 0; i < count; i++) {
    distance = levels[i] >= threshold ? 0 : Math.min(far, distance + 1);
    sinceActive[i] = distance;
  }
  distance = far;
  let runStart = -1;
  const closeRun = (end: number) => {
    if (runStart < 0) return;
    if (end - runStart >= MIN_FAST_WINDOWS) {
      fastness.fill(1, runStart, end);
      if (runStart > 0) fastness[runStart] = 0.5;
      if (end < count) fastness[end - 1] = 0.5;
    }
    runStart = -1;
  };
  const quietAt = new Uint8Array(count);
  for (let i = count - 1; i >= 0; i--) {
    distance = levels[i] >= threshold ? 0 : Math.min(far, distance + 1);
    quietAt[i] = sinceActive[i] > LEAD_OUT_WINDOWS && distance > LEAD_IN_WINDOWS ? 1 : 0;
  }
  for (let i = 0; i < count; i++) {
    if (quietAt[i]) {
      if (runStart < 0) runStart = i;
    } else {
      closeRun(i);
    }
  }
  closeRun(count);
  return fastness;
}

/** The speed multiplier at a time in the film. */
export function factorAt(
  fastness: ArrayLike<number>,
  windowSec: number,
  timeSec: number,
  topSpeed: number
): number {
  if (!(windowSec > 0) || !(timeSec >= 0)) return 1;
  const index = Math.floor(timeSec / windowSec);
  if (index >= fastness.length) return 1;
  return 1 + fastness[index] * (Math.max(1, topSpeed) - 1);
}

/** Seconds of watching time the curve saves at a top speed. */
export function savedSeconds(
  fastness: ArrayLike<number>,
  windowSec: number,
  topSpeed: number
): number {
  const extra = Math.max(1, topSpeed) - 1;
  let saved = 0;
  for (let i = 0; i < fastness.length; i++) {
    if (fastness[i] > 0) saved += windowSec * (1 - 1 / (1 + fastness[i] * extra));
  }
  return saved;
}

/*
 * Speed ownership. The player has one `speed` value and every speed control
 * reads it. Elastic time sets it too, so its values carry a mark no control
 * can produce: two decimals plus 0.0007. A marked speed is Elastic time's own;
 * any other speed is the one the user chose.
 */
const MARK = 0.0007;

export function markSpeed(speed: number): number {
  return Math.round(speed * 100) / 100 + MARK;
}

export function isMarkedSpeed(speed: number): boolean {
  const hundredths = speed * 100;
  return Math.abs(hundredths - Math.round(hundredths) - MARK * 100) < 0.01;
}
