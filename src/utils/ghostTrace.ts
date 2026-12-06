/**
 * Ghosts, the pure part: how a viewing becomes a trace, how a trace becomes
 * marks on the timeline, and how two copies of one film are lined up.
 *
 * A trace keeps only what the viewer did and where in the film: pauses, jumps
 * back, jumps ahead, and where the viewing ended. Nothing here touches the
 * player, storage or the clock, so every rule can be tested on its own.
 */

/** One thing the viewer did. Times are film seconds. */
export interface GhostEvent {
  /** "p" paused at `t` for `d` seconds; "r" at `t` jumped back to `to`; "s" at `t` jumped ahead to `to`. */
  k: "p" | "r" | "s";
  t: number;
  d?: number;
  to?: number;
}

/** One viewing of a film, from opening it to leaving it. */
export interface GhostSession {
  id: string;
  /** When the viewing began, in milliseconds since 1970. */
  started: number;
  /** Length of the film as the player reported it, in seconds. */
  duration: number;
  /** Last position seen, in film seconds. */
  end: number;
  /** Seconds spent playing, by the wall clock. */
  played: number;
  events: GhostEvent[];
}

/** One reading of the player, as the state poll delivers it. */
export interface GhostSample {
  /** Wall clock in milliseconds; any steady clock will do. */
  wall: number;
  position: number;
  paused: boolean;
  duration: number;
}

/** Jumps right after a file opens are the player returning to the saved position. */
const ARM_AFTER_MS = 2000;
/** Jumps this close together are one gesture: a drag, or a key pressed several times. */
const SETTLE_MS = 2500;
/** A shorter pause is a reflex or part of a seek, not a moment worth remembering. */
const MIN_PAUSE_MS = 3000;
const MIN_REWIND_SEC = 3;
const MIN_SKIP_SEC = 10;
const MAX_EVENTS = 400;
/** Fastest playback the player allows, with room to spare. */
const MAX_PLAY_RATE = 4.5;
const PLAY_SLACK_SEC = 0.75;
/** Frame steps move a paused film a little; that is not a jump. */
const PAUSED_DRIFT_SEC = 0.35;
const BACK_SLACK_SEC = 1;
/** A viewing shorter than this leaves no "stopped here" mark. */
const MIN_PLAYED_FOR_STOP_SEC = 60;
/** Stopping in the last part of a film is finishing it, not leaving it. */
const FINISHED_SHARE = 0.93;
/** Up to this length a jump back means "watched this part twice". */
const TWICE_MAX_SEC = 120;

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Turns the stream of polled player states into the events of one viewing. */
export class GhostRecorder {
  readonly session: GhostSession;
  private last: { wall: number; position: number; paused: boolean } | null = null;
  private armAt = 0;
  private gesture: { from: number; to: number; lastJump: number } | null = null;
  private pause: { t: number; since: number; brokenAt: number | null } | null = null;

  constructor(id: string, started: number) {
    this.session = { id, started, duration: 0, end: 0, played: 0, events: [] };
  }

  /** Feeds one reading. Returns true when an event was added. */
  push(sample: GhostSample): boolean {
    const { wall, position, paused, duration } = sample;
    if (!Number.isFinite(wall) || !Number.isFinite(position)) return false;
    if (Number.isFinite(duration) && duration > 0) this.session.duration = duration;

    const prev = this.last;
    this.last = { wall, position, paused };
    this.session.end = position;
    if (!prev) {
      this.armAt = wall + ARM_AFTER_MS;
      if (paused) this.pause = { t: position, since: wall, brokenAt: null };
      return false;
    }

    const elapsedMs = Math.max(0, wall - prev.wall);
    const moved = position - prev.position;
    const natural =
      prev.paused && paused ? PAUSED_DRIFT_SEC : (elapsedMs / 1000) * MAX_PLAY_RATE + PLAY_SLACK_SEC;
    const jumped = moved < -BACK_SLACK_SEC || moved > natural;
    let added = false;

    if (paused && !prev.paused) this.pause = { t: position, since: wall, brokenAt: null };

    if (jumped) {
      if (wall >= this.armAt) {
        if (this.gesture) {
          this.gesture.to = position;
          this.gesture.lastJump = wall;
        } else {
          this.gesture = { from: prev.position, to: position, lastJump: wall };
        }
      }
      if (this.pause && this.pause.brokenAt === null) this.pause.brokenAt = wall;
    } else {
      if (this.gesture && wall - this.gesture.lastJump >= SETTLE_MS) added = this.closeGesture();
      if (!prev.paused && !paused) this.session.played += Math.min(elapsedMs, 2000) / 1000;
    }

    if (!paused && prev.paused && this.pause) {
      const held = wall - this.pause.since;
      // A pause counts by the time it sat untouched: seeking while paused is a search, not a pause.
      const untouched = (this.pause.brokenAt ?? wall) - this.pause.since;
      const atEnd = this.session.duration > 0 && this.pause.t >= this.session.duration - 1.5;
      if (untouched >= MIN_PAUSE_MS && this.pause.since >= this.armAt && !atEnd) {
        added = this.add({ k: "p", t: round1(this.pause.t), d: Math.round(held / 1000) }) || added;
      }
      this.pause = null;
    }
    return added;
  }

  /** Jumps seen before `wall` are the player's own doing (a cut moving on), not the viewer's. */
  quietUntil(wall: number): void {
    this.armAt = Math.max(this.armAt, wall);
  }

  /** Closes a jump that had no time to settle, for example when the file is left right after it. */
  flush(): boolean {
    return this.gesture ? this.closeGesture() : false;
  }

  private closeGesture(): boolean {
    const gesture = this.gesture;
    this.gesture = null;
    if (!gesture) return false;
    const { from, to } = gesture;
    const length = this.session.duration;
    // Starting over after the end is a replay, not a rewind.
    if (length > 0 && from >= length - 2 && to <= 2) return false;
    if (to - from <= -MIN_REWIND_SEC) return this.add({ k: "r", t: round1(from), to: round1(to) });
    if (to - from >= MIN_SKIP_SEC) return this.add({ k: "s", t: round1(from), to: round1(to) });
    return false;
  }

  private add(event: GhostEvent): boolean {
    if (this.session.events.length >= MAX_EVENTS) return false;
    this.session.events.push(event);
    return true;
  }
}

export type GhostMarkKind = "pause" | "twice" | "back" | "skip" | "stop";

/** One mark on the timeline of the film being watched. */
export interface GhostMark {
  /** Film seconds in the copy being watched. */
  time: number;
  kind: GhostMarkKind;
  /** Seconds: how long the pause lasted, or how far the jump went. Zero for a stop. */
  amount: number;
  /** When the viewing that left the mark began, in milliseconds since 1970. */
  started: number;
}

/**
 * The marks one viewing leaves. `offset` moves the viewing's times onto the
 * copy being watched; marks that fall outside that copy are dropped.
 */
export function sessionMarks(session: GhostSession, offset: number, duration: number): GhostMark[] {
  const marks: GhostMark[] = [];
  const put = (time: number, kind: GhostMarkKind, amount: number) => {
    const at = time + offset;
    if (Number.isFinite(at) && at >= 0 && (duration <= 0 || at <= duration)) {
      marks.push({ time: at, kind, amount, started: session.started });
    }
  };
  for (const event of session.events) {
    if (event.k === "p") {
      put(event.t, "pause", event.d ?? 0);
    } else if (event.k === "r" && event.to !== undefined) {
      const length = event.t - event.to;
      // A short jump back is shown where the repeated part begins, so the note arrives in time.
      if (length <= TWICE_MAX_SEC) put(event.to, "twice", length);
      else put(event.t, "back", length);
    } else if (event.k === "s" && event.to !== undefined) {
      put(event.t, "skip", event.to - event.t);
    }
  }
  const length = session.duration;
  if (session.played >= MIN_PLAYED_FOR_STOP_SEC && session.end > 5 && length > 0 && session.end < length * FINISHED_SHARE) {
    put(session.end, "stop", 0);
  }
  return marks.sort((a, b) => a.time - b.time);
}

const NOTE_RANK: Record<GhostMarkKind, number> = { stop: 4, pause: 3, twice: 2, back: 1, skip: 0 };

/**
 * The mark worth a note among those playback just passed (`from` excluded,
 * `to` included). `marks` must be sorted by time.
 */
export function markToAnnounce<T extends GhostMark>(marks: readonly T[], from: number, to: number): T | null {
  let best: T | null = null;
  for (const mark of marks) {
    if (mark.time > to) break;
    if (mark.time <= from) continue;
    if (
      !best ||
      NOTE_RANK[mark.kind] > NOTE_RANK[best.kind] ||
      (NOTE_RANK[mark.kind] === NOTE_RANK[best.kind] && mark.amount > best.amount)
    ) {
      best = mark;
    }
  }
  return best;
}

// ─── Lining up two copies of one film ────────────────────────────────────────

/** Loudness is compared in windows of this length. */
export const FINGERPRINT_WINDOW_SEC = 1;
/** Levels at or under this are digital silence; encoders disagree about what lies below it. */
const SILENCE_FLOOR = 30;
const MAX_SHIFT_SEC = 600;
const MIN_OVERLAP_WINDOWS = 120;
const MIN_OVERLAP_SHARE = 0.5;
const MIN_SCORE = 0.6;
/**
 * The best match must stand this far above the next best place. Loudness that
 * nearly repeats (a looped score, a test pattern) gives strong rivals; a real
 * match still leads them, a guess between two equal places does not.
 */
const MIN_LEAD = 0.05;
const NEIGHBOUR_WINDOWS = 5;

/**
 * Packs a loudness envelope (see the Elastic time backend) into one value per
 * second, as text. A two-hour film takes under ten kilobytes.
 */
export function packEnvelope(levels: ArrayLike<number>, windowSec: number): string {
  const group = Math.max(1, Math.round(FINGERPRINT_WINDOW_SEC / windowSec));
  const count = Math.floor((levels.length + group / 2) / group);
  let binary = "";
  for (let index = 0; index < count; index++) {
    const start = index * group;
    const end = Math.min(levels.length, start + group);
    let sum = 0;
    for (let i = start; i < end; i++) sum += levels[i];
    binary += String.fromCharCode(Math.max(0, Math.min(255, Math.round(sum / (end - start)))));
  }
  return btoa(binary);
}

export function unpackEnvelope(text: string): Uint8Array | null {
  try {
    const binary = atob(text);
    const levels = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) levels[i] = binary.charCodeAt(i);
    return levels.length > 0 ? levels : null;
  } catch {
    return null;
  }
}

/** How alike two envelopes are when `theirs[i]` is laid over `mine[i + shift]`; 0 when they barely overlap. */
function likeness(mine: Float32Array, theirs: Float32Array, shift: number, minOverlap: number): number {
  const start = Math.max(0, -shift);
  const end = Math.min(theirs.length, mine.length - shift);
  const count = end - start;
  if (count < minOverlap) return 0;
  let sumA = 0;
  let sumB = 0;
  let sumAB = 0;
  let sumAA = 0;
  let sumBB = 0;
  for (let i = start; i < end; i++) {
    const a = theirs[i];
    const b = mine[i + shift];
    sumA += a;
    sumB += b;
    sumAB += a * b;
    sumAA += a * a;
    sumBB += b * b;
  }
  const varA = sumAA - (sumA * sumA) / count;
  const varB = sumBB - (sumB * sumB) / count;
  if (varA <= 1e-6 || varB <= 1e-6) return 0;
  return (sumAB - (sumA * sumB) / count) / Math.sqrt(varA * varB);
}

export interface GhostAlignment {
  /** Seconds to add to a time in their copy to get the time in mine. */
  offset: number;
  /** Likeness of the two envelopes at that offset, from 0 to 1. */
  score: number;
}

/**
 * Finds where their copy of a film sits against mine, from the two packed
 * loudness envelopes. Handles a different start (a longer logo, a trimmed
 * opening) and a different volume. Returns null when the two do not line up:
 * another film, another cut, or a copy that runs at another speed.
 */
export function alignEnvelopes(mine: Uint8Array, theirs: Uint8Array): GhostAlignment | null {
  const shorter = Math.min(mine.length, theirs.length);
  if (shorter < MIN_OVERLAP_WINDOWS) return null;
  const lift = (levels: Uint8Array) => Float32Array.from(levels, (level) => Math.max(level, SILENCE_FLOOR));
  const a = lift(mine);
  const b = lift(theirs);
  const minOverlap = Math.max(MIN_OVERLAP_WINDOWS, Math.floor(shorter * MIN_OVERLAP_SHARE));
  const maxShift = Math.round(MAX_SHIFT_SEC / FINGERPRINT_WINDOW_SEC);

  const scores = new Float32Array(maxShift * 2 + 1);
  let best = 0;
  for (let shift = -maxShift; shift <= maxShift; shift++) {
    const score = likeness(a, b, shift, minOverlap);
    scores[shift + maxShift] = score;
    if (score > scores[best]) best = shift + maxShift;
  }
  const score = scores[best];
  if (score < MIN_SCORE) return null;
  let rival = 0;
  for (let i = 0; i < scores.length; i++) {
    if (Math.abs(i - best) > NEIGHBOUR_WINDOWS && scores[i] > rival) rival = scores[i];
  }
  if (score - rival < MIN_LEAD) return null;

  // The true offset rarely falls on a whole window: fit a parabola through the peak.
  let fine = 0;
  if (best > 0 && best < scores.length - 1) {
    const before = scores[best - 1];
    const after = scores[best + 1];
    const bend = before - 2 * score + after;
    if (bend < -1e-6) fine = Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / bend));
  }
  return { offset: round1((best - maxShift + fine) * FINGERPRINT_WINDOW_SEC), score };
}
