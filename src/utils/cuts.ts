/**
 * Cut files, the controller: plays a film the way a cut says, lets the viewer
 * make a cut while watching, and reads and writes the files cuts travel in.
 *
 * It runs from the player's own state poll (`cutsOnPoll`). While a cut is
 * chosen it moves playback from the end of each part to the start of the next
 * and shows the cut's notes as their moments pass. The rules live in
 * `cutPlan.ts`; storage and cut files live in the backend.
 */
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { showOsd } from "../hooks/useOsd";
import {
  MAX_NOTES,
  addNote,
  cutStep,
  isInOrder,
  noteToShow,
  removeRange,
  removedRanges,
  restoreSkip,
  shiftCut,
  wholeFilm,
  type Cut,
  type CutNote,
  type CutPart,
} from "./cutPlan";
import { cutsText } from "./cutsText";
import { lineUpFilm, packedFilmEnvelope } from "./filmLineUp";
import { fileStem, getGhostsSnapshot, ghostsExpectJump } from "./ghosts";
import { formatGhostAmount } from "./ghostsText";
import { formatTime } from "./timeUtils";

const FILE_FORMAT = "aura-cut";
const FILE_EXTENSION = "aura-cut";
export const MAX_CUTS = 12;
export const MAX_CUT_TITLE = 60;
export const MAX_NOTE_TEXT = 280;
/** Two marks closer than this clear the mark instead of making a skip. */
const MIN_SKIP_SEC = 0.5;
/** Film seconds, at normal speed, before the end of a part at which the move to the next is set up. */
const LOOKAHEAD_SEC = 0.25;
/** The polled position is this old, give or take, by the time it is acted on. */
const LEAD_MS = 15;
/**
 * A seek is given this long to show up in the polled position before the cut
 * looks again. Generous on purpose: sending a slow seek again would restart it.
 */
const SEEK_SETTLE_MS = 2000;
/** A cut whose last part ends this close to the film's end simply runs out with the film. */
const END_SLACK_SEC = 0.5;
/** A larger step between two polls is a seek; notes passed that way stay silent. */
const MAX_NATURAL_STEP_SEC = 3;
const RENAME_SAVE_MS = 500;
/** A note up to this long fits the one-line on-screen message in a small window too. */
const ONE_LINE_NOTE_CHARS = 44;

export type CutsStatus = "waiting" | "ready" | "unavailable";

export interface CutsSnapshot {
  status: CutsStatus;
  /** The cuts kept for the open film. */
  cuts: Cut[];
  /** The cut the film plays with; null is the whole film. */
  active: Cut | null;
  duration: number;
  /** The stretches the active cut leaves out, for the timeline. */
  removed: CutPart[];
  /** Where a skip was started and not yet ended. */
  markFrom: number | null;
  /** A cut file is being read or written. */
  busy: boolean;
}

/** The fields of the player's polled state that Cut files reads. */
export interface CutsPollState {
  path: string;
  position: number;
  duration: number;
  paused: boolean;
  speed: number;
  current_aid: string;
}

interface FilmReply {
  film_id: string;
  cuts: Cut[];
  active: string | null;
}

interface CutFile {
  format: string;
  version: number;
  title: string;
  author: string;
  made: number;
  film: { id: string; duration: number };
  envelope?: string | null;
  parts: CutPart[];
  notes: CutNote[];
}

let snapshot: CutsSnapshot = {
  status: "waiting",
  cuts: [],
  active: null,
  duration: 0,
  removed: [],
  markFrom: null,
  busy: false,
};
const listeners = new Set<() => void>();

function publish(patch: Partial<CutsSnapshot>): void {
  const keys = Object.keys(patch) as (keyof CutsSnapshot)[];
  if (keys.every((key) => snapshot[key] === patch[key])) return;
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function subscribeCuts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCutsSnapshot(): CutsSnapshot {
  return snapshot;
}

/** Path the controller is on, also while the film is still being looked up. */
let filmPath = "";
let film: { path: string; filmId: string } | null = null;
let ticket = 0;
let cuts: Cut[] = [];
let activeId: string | null = null;
/** The cut to go back to when the viewer switches from the whole film. */
let lastChosen: string | null = null;
let markFrom: number | null = null;
let duration = 0;
let position = 0;
let paused = true;
let speed = 1;
let currentAid = "";

/** The part believed to be playing. */
let partIndex = 0;
let lastPosition: number | null = null;
/** The film was just opened and the cut has not looked at it yet. */
let fresh = false;
/** The seek last sent, until the polled position shows it. */
let sent: { target: number; at: number } | null = null;
/** A move set up for the moment the playing part ends. */
let due: { timer: number; partEnd: number } | null = null;
/** A cut whose new name still has to be stored. */
let unsaved: string | null = null;
let unsavedTimer: number | null = null;

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function note(text: string, isError = false): void {
  showOsd(text, { icon: isError ? "error" : "info", isError, durationMs: 2600 });
}

function clean(text: unknown, max: number): string {
  return typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function activeCut(): Cut | null {
  return activeId === null ? null : (cuts.find((cut) => cut.id === activeId) ?? null);
}

/** The name a cut goes by in the interface. */
export function cutTitle(cut: Cut): string {
  return cut.title || cutsText().untitled;
}

function refresh(): void {
  const active = activeCut();
  publish({
    cuts,
    active,
    duration,
    removed: active && duration > 0 ? removedRanges(active.parts, duration) : [],
    markFrom,
  });
}

/** Store changes go out one after another, so a cut is never chosen before it is stored. */
let writes: Promise<unknown> = Promise.resolve();

function write(command: string, args: Record<string, unknown>): Promise<void> {
  const next = writes.then(() => invoke(command, args));
  writes = next.catch(() => undefined);
  return next.then(() => undefined);
}

function reportFailure(error: unknown): void {
  const text = cutsText();
  note(String(error).includes("CutTooMany") ? text.tooMany : text.failed, true);
}

function flushUnsaved(): void {
  if (unsavedTimer !== null) window.clearTimeout(unsavedTimer);
  unsavedTimer = null;
  const cut = cuts.find((kept) => kept.id === unsaved);
  unsaved = null;
  if (film && cut) void write("cut_save", { filmId: film.filmId, cut }).catch(reportFailure);
}

/** Keeps the new state of a cut, here and in the store. `soon` waits for typing to stop. */
function keep(cut: Cut, soon = false): void {
  if (!film) return;
  cuts = cuts.some((kept) => kept.id === cut.id)
    ? cuts.map((kept) => (kept.id === cut.id ? cut : kept))
    : [...cuts, cut];
  if (soon) {
    if (unsaved !== null && unsaved !== cut.id) flushUnsaved();
    unsaved = cut.id;
    if (unsavedTimer !== null) window.clearTimeout(unsavedTimer);
    unsavedTimer = window.setTimeout(flushUnsaved, RENAME_SAVE_MS);
  } else {
    if (unsaved === cut.id) {
      if (unsavedTimer !== null) window.clearTimeout(unsavedTimer);
      unsavedTimer = null;
      unsaved = null;
    }
    void write("cut_save", { filmId: film.filmId, cut }).catch(reportFailure);
  }
  refresh();
}

function cancelDue(): void {
  if (!due) return;
  window.clearTimeout(due.timer);
  due = null;
}

function seekNow(target: number): void {
  sent = { target, at: performance.now() };
  // The jump is the cut's doing; the viewer's ghost must not record it as theirs.
  ghostsExpectJump();
  void invoke("seek_absolute", { seconds: target }).catch(() => undefined);
}

/** Makes `id` the way the film plays, without a word on screen. */
function choose(id: string | null): void {
  if (!film) return;
  activeId = id;
  if (id !== null) lastChosen = id;
  partIndex = 0;
  lastPosition = null;
  sent = null;
  fresh = false;
  cancelDue();
  void write("cut_set_active", { filmId: film.filmId, cutId: id }).catch(reportFailure);
  refresh();
  const cut = activeCut();
  // A cut with an order of its own is watched from its first part.
  if (cut && !isInOrder(cut.parts)) seekNow(cut.parts[0].from);
  // While paused the player polls once a second; a change should not wait for that.
  window.dispatchEvent(new Event("l-mpv-force-poll"));
}

function leaveFilm(): void {
  ticket += 1;
  flushUnsaved();
  cancelDue();
  film = null;
  filmPath = "";
  cuts = [];
  activeId = null;
  lastChosen = null;
  markFrom = null;
  duration = 0;
  partIndex = 0;
  lastPosition = null;
  sent = null;
  fresh = false;
  publish({ status: "waiting", cuts, active: null, duration: 0, removed: [], markFrom: null });
}

function enterFilm(path: string): void {
  filmPath = path;
  if (!path) return;
  const mine = ++ticket;
  invoke<FilmReply>("cut_open", { path })
    .then((reply) => {
      if (mine !== ticket) return;
      film = { path, filmId: reply.film_id };
      cuts = reply.cuts;
      activeId = reply.active;
      lastChosen = reply.active;
      fresh = true;
      refresh();
      publish({ status: "ready" });
      const cut = activeCut();
      // The film will not play the way the file alone would; say why.
      if (cut) note(cutsText().playing(cutTitle(cut)));
    })
    .catch(() => {
      // Streams and other sources that are not local files have no cuts.
      if (mine === ticket) publish({ status: "unavailable" });
    });
}

function arrived(at: number, target: number): boolean {
  return at >= target - 0.35 && at <= target + 1.5;
}

function showNote(shown: CutNote): void {
  // Long enough to read: about eighteen characters a second, unless the cut says otherwise.
  const seconds = shown.for ?? Math.min(14, Math.max(3, 1.5 + shown.text.length * 0.055));
  // The on-screen message keeps to one line unless its text holds a line break; a note that
  // would not fit one line gets a break at its end, which wraps it and adds no line.
  const text = shown.text.length > ONE_LINE_NOTE_CHARS ? `${shown.text}\n` : shown.text;
  showOsd(text, { icon: "info", durationMs: Math.round(seconds * 1000) });
}

/** One look at the player while a cut is chosen: shows a note that is due and moves playback on. */
function follow(cut: Cut, state: CutsPollState): void {
  const now = performance.now();
  let previous = lastPosition;
  if (sent) {
    if (arrived(state.position, sent.target)) {
      // Playback landed on the start of a part; a note set right there is due.
      previous = sent.target - 0.01;
      sent = null;
    } else if (now - sent.at < SEEK_SETTLE_MS) {
      return;
    } else {
      sent = null;
    }
  }
  lastPosition = state.position;

  if (fresh) {
    fresh = false;
    if (state.position < 1) previous = -0.01;
    if (!isInOrder(cut.parts) && state.position < 2) {
      partIndex = 0;
      if (cut.parts[0].from > 2) {
        seekNow(cut.parts[0].from);
        return;
      }
    }
  }

  // A paused film stays where the viewer put it, and a drag along the timeline is theirs to finish.
  if (state.paused || document.querySelector(".timeline--dragging")) {
    cancelDue();
    return;
  }

  if (previous !== null) {
    const moved = state.position - previous;
    if (moved > 0 && moved <= MAX_NATURAL_STEP_SEC) {
      const shown = noteToShow(cut.notes, previous, state.position);
      if (shown) showNote(shown);
    }
  }

  const lookahead = LOOKAHEAD_SEC * speed;
  if (due) {
    if (Math.abs(state.position - due.partEnd) <= 1 + lookahead) return;
    // The viewer went elsewhere before the part ended.
    cancelDue();
  }

  const step = cutStep(cut.parts, partIndex, state.position, lookahead);
  partIndex = step.index;
  let target = step.seek;
  if (step.end) {
    const partEnd = step.wait !== undefined ? cut.parts[step.index].to : state.position;
    if (duration - partEnd <= END_SLACK_SEC) return;
    // The cut is over before the film is: go to the film's end, so the player ends it as it always does.
    target = duration;
  }
  if (target === undefined) return;

  const goal = target;
  const waitMs = step.wait !== undefined ? (step.wait / speed) * 1000 - LEAD_MS : 0;
  if (waitMs <= 4) {
    seekNow(goal);
    return;
  }
  const forFilm = film;
  due = {
    partEnd: state.position + (step.wait ?? 0),
    timer: window.setTimeout(() => {
      due = null;
      if (film !== forFilm || activeCut() !== cut || paused) return;
      if (document.querySelector(".timeline--dragging")) return;
      seekNow(goal);
    }, waitMs),
  };
}

/** Called with every polled player state. */
export function cutsOnPoll(state: CutsPollState): void {
  position = state.position;
  paused = state.paused;
  speed = state.speed > 0 ? state.speed : 1;
  currentAid = state.current_aid;
  if (state.path !== filmPath) {
    leaveFilm();
    enterFilm(state.path);
  }
  if (!film) return;
  if (Math.abs(state.duration - duration) > 0.5) {
    duration = state.duration;
    refresh();
  }
  const cut = activeCut();
  if (!cut || duration <= 0) {
    lastPosition = null;
    return;
  }
  follow(cut, state);
}

/** Where playback is now; the polled position may be a second old while paused. */
async function positionNow(): Promise<number> {
  try {
    const state = await invoke<{ position: number }>("get_playback_state");
    if (Number.isFinite(state.position)) return state.position;
  } catch {
    // The polled position will do.
  }
  return position;
}

function freeTitle(): string {
  const base = cutsText().myCut;
  if (!cuts.some((cut) => cut.title === base)) return base;
  for (let number = 2; ; number++) {
    const title = `${base} ${number}`;
    if (!cuts.some((cut) => cut.title === title)) return title;
  }
}

/** A new cut of the open film that plays all of it. Null when the film cannot take another. */
function blankCut(): Cut | null {
  if (cuts.length >= MAX_CUTS) {
    note(cutsText().tooMany, true);
    return null;
  }
  return { id: newId(), title: freeTitle(), author: "", made: Date.now(), parts: wholeFilm(duration), notes: [] };
}

/** Chooses how the film plays: a cut, or the whole film with `null`. */
export function chooseCut(id: string | null): void {
  if (!film || activeId === id) return;
  choose(id);
  const cut = activeCut();
  note(cut ? cutsText().playing(cutTitle(cut)) : cutsText().playingWhole);
}

/** Switches between the whole film and the cut that was chosen last. */
export function toggleCut(): void {
  if (!film) {
    if (snapshot.status === "unavailable") note(cutsText().needsFile);
    return;
  }
  if (activeId !== null) {
    chooseCut(null);
    return;
  }
  const back = cuts.find((cut) => cut.id === lastChosen) ?? cuts[0];
  if (back) chooseCut(back.id);
  else note(cutsText().noCuts);
}

/** Starts a cut that plays the whole film, ready to be edited. */
export function newCut(): void {
  if (!film || duration <= 0) return;
  const cut = blankCut();
  if (!cut) return;
  keep(cut);
  choose(cut.id);
  note(cutsText().created(cutTitle(cut)));
}

/**
 * Marks where a skip starts; called again, takes everything from that mark to
 * here out of the cut. With no cut chosen, the first skip starts one.
 */
export async function cutMark(): Promise<void> {
  const current = film;
  const text = cutsText();
  if (!current || duration <= 0) {
    if (snapshot.status === "unavailable") note(text.needsFile);
    return;
  }
  const at = await positionNow();
  if (film !== current) return;
  if (markFrom === null) {
    markFrom = at;
    refresh();
    note(text.markSet(formatTime(at)));
    return;
  }
  const from = markFrom;
  markFrom = null;
  if (Math.abs(at - from) < MIN_SKIP_SEC) {
    refresh();
    note(text.markCleared);
    return;
  }
  const cut = activeCut() ?? blankCut();
  if (!cut) {
    refresh();
    return;
  }
  const parts = removeRange(cut.parts, from, at);
  if (parts.length === 0) {
    refresh();
    note(text.nothingLeft, true);
    return;
  }
  keep({ ...cut, parts });
  if (activeId !== cut.id) choose(cut.id);
  note(text.skipDone(formatGhostAmount(Math.abs(at - from))));
}

export function cancelCutMark(): void {
  if (markFrom === null) return;
  markFrom = null;
  refresh();
}

/** Puts a skipped stretch of the chosen cut back. `after` is the part before it, -1 for the opening. */
export function restoreCutSkip(after: number): void {
  const cut = activeCut();
  if (!cut) return;
  keep({ ...cut, parts: restoreSkip(cut.parts, after, duration) });
  note(cutsText().restored);
}

export function renameCut(title: string): void {
  const cut = activeCut();
  if (!cut) return;
  keep({ ...cut, title: clean(title, MAX_CUT_TITLE) }, true);
}

/** Adds a note at the moment that is playing. With no cut chosen, the note starts one. */
export async function addCutNote(text: string): Promise<boolean> {
  const current = film;
  const line = clean(text, MAX_NOTE_TEXT);
  if (!current || duration <= 0 || line === "") return false;
  const at = Math.round((await positionNow()) * 100) / 100;
  if (film !== current) return false;
  const cut = activeCut() ?? blankCut();
  if (!cut || cut.notes.length >= MAX_NOTES) return false;
  keep({ ...cut, notes: addNote(cut.notes, { at, text: line }) });
  if (activeId !== cut.id) choose(cut.id);
  note(cutsText().noteAdded(formatTime(at)));
  return true;
}

export function removeCutNote(index: number): void {
  const cut = activeCut();
  if (!cut || index < 0 || index >= cut.notes.length) return;
  keep({ ...cut, notes: cut.notes.filter((_, place) => place !== index) });
}

/** Removes a cut of the open film. */
export function removeCut(id: string): void {
  const current = film;
  const cut = cuts.find((kept) => kept.id === id);
  if (!current || !cut) return;
  if (unsaved === id) {
    if (unsavedTimer !== null) window.clearTimeout(unsavedTimer);
    unsavedTimer = null;
    unsaved = null;
  }
  cuts = cuts.filter((kept) => kept.id !== id);
  if (activeId === id) {
    activeId = null;
    cancelDue();
    sent = null;
  }
  if (lastChosen === id) lastChosen = null;
  void write("cut_remove", { filmId: current.filmId, cutId: id }).catch(reportFailure);
  refresh();
  note(cutsText().removed(cutTitle(cut)));
}

/** Moves playback to `seconds`, for the panel's lists. */
export function goToCutTime(seconds: number): void {
  void invoke("seek_absolute", { seconds: Math.max(0, seconds) }).catch(() => undefined);
  window.dispatchEvent(new Event("l-mpv-force-poll"));
}

function myEnvelope(current: { path: string }): Promise<string> {
  return packedFilmEnvelope(current.path, currentAid, {
    onSlow: () => note(cutsText().readingAudio),
    stillWanted: () => film === current,
  });
}

/** Writes the chosen cut to `path`, with what another copy of the film needs to line it up. */
export async function exportCutTo(path: string): Promise<boolean> {
  const current = film;
  const cut = activeCut();
  if (!current || !cut) return false;
  const target = path.toLowerCase().endsWith(`.${FILE_EXTENSION}`) ? path : `${path}.${FILE_EXTENSION}`;
  // Without audio the file still works for this very file and for copies of the same length.
  const envelope = await myEnvelope(current).catch(() => undefined);
  const file: CutFile = {
    format: FILE_FORMAT,
    version: 1,
    title: cut.title,
    // A cut made here carries the viewer's name; one that came from a file keeps its author.
    author: cut.author || getGhostsSnapshot().name,
    made: cut.made,
    film: { id: current.filmId, duration },
    envelope,
    parts: cut.parts,
    notes: cut.notes,
  };
  await invoke("cut_write_file", { path: target, file });
  note(cutsText().saved);
  return true;
}

/** Adds the cut in the file at `path` to the open film, lined up with this copy, and plays it. */
export async function importCutFrom(path: string): Promise<boolean> {
  const current = film;
  const text = cutsText();
  if (!current) return false;

  let file: CutFile;
  try {
    file = await invoke<CutFile>("cut_read_file", { path });
  } catch {
    note(text.notACut, true);
    return false;
  }
  if (film !== current) return false;

  // A file written by hand may say nothing about its film; it is then taken as made for this one.
  const found = await lineUpFilm(
    { id: file.film.id, duration: file.film.duration, envelope: file.envelope },
    { filmId: current.filmId, duration, envelope: () => myEnvelope(current) },
    true,
  );
  if (film !== current) return false;
  const moved = found ? shiftCut(file.parts, file.notes, found.offset, duration) : null;
  if (!found || !moved || moved.parts.length === 0) {
    note(text.notThisFilm, true);
    return false;
  }

  const cut: Cut = {
    id: newId(),
    title: clean(file.title, MAX_CUT_TITLE) || clean(fileStem(path), MAX_CUT_TITLE),
    author: file.author,
    made: file.made > 0 ? file.made : Date.now(),
    parts: moved.parts,
    notes: moved.notes,
  };
  // The same file opened again plays the cut that is already here.
  const same = cuts.find(
    (kept) =>
      kept.title === cut.title &&
      JSON.stringify([kept.parts, kept.notes]) === JSON.stringify([cut.parts, cut.notes]),
  );
  if (same) {
    if (activeId !== same.id) choose(same.id);
    note(text.playing(cutTitle(same)));
    return true;
  }
  if (cuts.length >= MAX_CUTS) {
    note(text.tooMany, true);
    return false;
  }
  try {
    await write("cut_save", { filmId: current.filmId, cut });
  } catch (error) {
    reportFailure(error);
    return false;
  }
  if (film !== current) return false;

  cuts = [...cuts, cut];
  choose(cut.id);
  const shift = Math.abs(found.offset);
  note(shift >= 1 ? text.addedShifted(cutTitle(cut), formatGhostAmount(shift)) : text.added(cutTitle(cut)));
  return true;
}

async function whileBusy(work: () => Promise<unknown>): Promise<void> {
  if (snapshot.busy) return;
  publish({ busy: true });
  try {
    await work();
  } catch {
    note(cutsText().failed, true);
  } finally {
    publish({ busy: false });
  }
}

const fileFilters = () => [{ name: cutsText().fileKind, extensions: [FILE_EXTENSION] }];

/** Asks where to save, then writes the chosen cut. */
export function exportCut(): Promise<void> {
  return whileBusy(async () => {
    const cut = activeCut();
    if (!film || !cut) return;
    const title = cutTitle(cut).replace(/[\\/:*?"<>|]/g, "").trim();
    const target = await save({
      defaultPath: `${fileStem(film.path)}${title ? ` (${title})` : ""}.${FILE_EXTENSION}`,
      filters: fileFilters(),
    });
    if (target) await exportCutTo(target);
  });
}

/** Asks for a cut file, then adds it to the open film. */
export function importCut(): Promise<void> {
  return whileBusy(async () => {
    if (!film) return;
    const picked = await open({ multiple: false, directory: false, filters: fileFilters() });
    if (typeof picked === "string") await importCutFrom(picked);
  });
}
