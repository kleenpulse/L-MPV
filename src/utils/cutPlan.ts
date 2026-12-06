/**
 * Cut files, the pure part: what a cut is, how it is edited, and what the
 * player should do next while one is playing.
 *
 * A cut is a list of parts of a film, played in the order they are listed,
 * with notes that appear at given moments. It holds instructions only, never
 * any of the film. Nothing here touches the player, storage or the clock.
 */

/** A stretch of the film to play. Times are film seconds. */
export interface CutPart {
  from: number;
  to: number;
}

/** A line of commentary shown when playback reaches `at`. */
export interface CutNote {
  at: number;
  text: string;
  /** Seconds the line stays on screen. */
  for?: number;
}

export interface Cut {
  id: string;
  title: string;
  author: string;
  /** When the cut was made, in milliseconds since 1970. */
  made: number;
  /** Played in this order; a later part may lie earlier in the film. */
  parts: CutPart[];
  notes: CutNote[];
}

/** A removed stretch between two parts of a cut that runs in film order. */
export interface CutSkip {
  from: number;
  to: number;
  /** Index of the part before the skip; -1 when the skip is the film's opening. */
  after: number;
}

/** Shorter parts are leftovers of an edit, not something to play. */
export const MIN_PART_SEC = 0.2;
export const MAX_PARTS = 500;
export const MAX_NOTES = 300;
/** Parts closer than this run straight on, with no seek between them. */
const JOIN_SEC = 0.05;
/** A seek may land a hair before its target. */
const BEFORE_SLACK_SEC = 0.35;

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function wholeFilm(duration: number): CutPart[] {
  return duration > MIN_PART_SEC ? [{ from: 0, to: round2(duration) }] : [];
}

/** Takes the stretch from `a` to `b` out of every part. */
export function removeRange(parts: readonly CutPart[], a: number, b: number): CutPart[] {
  const from = Math.min(a, b);
  const to = Math.max(a, b);
  const result: CutPart[] = [];
  for (const part of parts) {
    if (to <= part.from || from >= part.to) {
      result.push({ ...part });
      continue;
    }
    if (from - part.from >= MIN_PART_SEC) result.push({ from: part.from, to: round2(from) });
    if (part.to - to >= MIN_PART_SEC) result.push({ from: round2(to), to: part.to });
  }
  return result.slice(0, MAX_PARTS);
}

/** True when every part starts where the one before it ended, or later. */
export function isInOrder(parts: readonly CutPart[]): boolean {
  for (let i = 1; i < parts.length; i++) {
    if (parts[i].from < parts[i - 1].to - JOIN_SEC) return false;
  }
  return true;
}

/** The removed stretches of a cut that runs in film order, opening and ending included. */
export function cutSkips(parts: readonly CutPart[], duration: number): CutSkip[] {
  if (parts.length === 0 || !isInOrder(parts)) return [];
  const skips: CutSkip[] = [];
  if (parts[0].from > JOIN_SEC) skips.push({ from: 0, to: parts[0].from, after: -1 });
  for (let i = 0; i < parts.length; i++) {
    const end = i + 1 < parts.length ? parts[i + 1].from : duration;
    if (end - parts[i].to > JOIN_SEC) skips.push({ from: parts[i].to, to: end, after: i });
  }
  return skips;
}

/** Puts a removed stretch back, joining the parts on both sides of it. */
export function restoreSkip(parts: readonly CutPart[], after: number, duration: number): CutPart[] {
  const result = parts.map((part) => ({ ...part }));
  if (result.length === 0) return result;
  if (after < 0) {
    result[0].from = 0;
  } else if (after >= result.length - 1) {
    result[result.length - 1].to = round2(duration);
  } else {
    result.splice(after, 2, { from: result[after].from, to: result[after + 1].to });
  }
  return result;
}

/** Every stretch of the film no part plays, whatever the order of the parts. */
export function removedRanges(parts: readonly CutPart[], duration: number): CutPart[] {
  const sorted = [...parts].sort((a, b) => a.from - b.from);
  const removed: CutPart[] = [];
  let reached = 0;
  for (const part of sorted) {
    if (part.from - reached > JOIN_SEC) removed.push({ from: reached, to: part.from });
    reached = Math.max(reached, part.to);
  }
  if (duration - reached > JOIN_SEC) removed.push({ from: reached, to: duration });
  return removed;
}

/** Running time of the cut in seconds. */
export function cutLength(parts: readonly CutPart[]): number {
  return parts.reduce((sum, part) => sum + (part.to - part.from), 0);
}

/** Moves a cut made on another copy of the film onto this one. */
export function shiftCut(
  parts: readonly CutPart[],
  notes: readonly CutNote[],
  offset: number,
  duration: number,
): { parts: CutPart[]; notes: CutNote[] } {
  const limit = duration > 0 ? duration : Number.POSITIVE_INFINITY;
  const moved: CutPart[] = [];
  for (const part of parts) {
    const from = Math.max(0, part.from + offset);
    const to = Math.min(limit, part.to + offset);
    if (to - from >= MIN_PART_SEC) moved.push({ from: round2(from), to: round2(to) });
  }
  return {
    parts: moved,
    notes: notes
      .map((note) => ({ ...note, at: round2(note.at + offset) }))
      .filter((note) => note.at >= 0 && note.at <= limit),
  };
}

export interface CutStep {
  /** The part that is playing after this step. */
  index: number;
  /** Film time to seek to, when playback has to move. */
  seek?: number;
  /** The cut has run out. */
  end?: boolean;
  /** Film seconds the playing part still has before `seek` or `end` is due; absent when it is due now. */
  wait?: number;
}

function holds(part: CutPart, position: number): boolean {
  return position >= part.from - BEFORE_SLACK_SEC && position < part.to;
}

/**
 * What to do at `position` while a cut plays. `current` is the part believed
 * to be playing, `lookahead` how far playback moves before the next check.
 *
 * Inside a part nothing happens until its end comes within reach; then
 * playback moves to the part listed after it. A position no part holds (the
 * viewer seeked into a removed stretch) moves to the next part that starts
 * later in the film.
 */
export function cutStep(parts: readonly CutPart[], current: number, position: number, lookahead: number): CutStep {
  if (parts.length === 0) return { index: 0, end: true };
  let index = -1;
  if (current >= 0 && current < parts.length && holds(parts[current], position)) index = current;
  else index = parts.findIndex((part) => holds(part, position));

  if (index < 0) {
    let next = -1;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].from > position && (next < 0 || parts[i].from < parts[next].from)) next = i;
    }
    return next < 0 ? { index: Math.max(0, current), end: true } : { index: next, seek: parts[next].from };
  }
  if (position < parts[index].to - lookahead) return { index };

  const wait = Math.max(0, parts[index].to - position);
  const next = index + 1;
  if (next >= parts.length) return { index, end: true, wait };
  if (Math.abs(parts[next].from - parts[index].to) <= JOIN_SEC) return { index: next };
  return { index: next, seek: parts[next].from, wait };
}

/** The first note playback just passed (`from` excluded, `to` included). `notes` must be sorted by time. */
export function noteToShow(notes: readonly CutNote[], from: number, to: number): CutNote | null {
  for (const note of notes) {
    if (note.at > to) break;
    if (note.at > from) return note;
  }
  return null;
}

/** Adds a note, keeping the list in time order. */
export function addNote(notes: readonly CutNote[], note: CutNote): CutNote[] {
  return [...notes, note].sort((a, b) => a.at - b.at).slice(0, MAX_NOTES);
}
