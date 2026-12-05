/**
 * Ghosts, the controller: remembers how a film is watched and shows how it
 * was watched before, by the viewer or by someone who sent their ghost file.
 *
 * It runs from the player's own state poll (`ghostsOnPoll`). While a film
 * plays it records the current viewing, saves it every so often, and says a
 * line when playback reaches a mark an earlier viewing left. The rules live
 * in `ghostTrace.ts`; storage and ghost files live in the backend.
 */
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { showOsd } from "../hooks/useOsd";
import { requestElasticEnvelope } from "./elasticEnvelope";
import {
  GhostRecorder,
  alignEnvelopes,
  markToAnnounce,
  packEnvelope,
  sessionMarks,
  unpackEnvelope,
  type GhostMark,
  type GhostSession,
} from "./ghostTrace";
import { formatGhostAmount, formatGhostNote, ghostsText } from "./ghostsText";

const STORAGE_KEY = "l-mpv-ghosts";
const FILE_FORMAT = "aura-ghost";
const FILE_EXTENSION = "aura-ghost";
/** The row id of the viewer's own earlier viewings. */
export const OWN_GHOST = "own";
/** A viewing shorter than this is not kept. */
const MIN_PLAYED_TO_KEEP_SEC = 30;
const SAVE_EVERY_SEC = 15;
const NOTE_GAP_MS = 4000;
const NOTE_MS = 3600;
/** A larger step between two polls is a seek; marks passed that way stay silent. */
const MAX_NATURAL_STEP_SEC = 3;
const MAX_HIDDEN = 200;
export const MAX_GHOST_NAME = 40;

export type GhostsStatus = "off" | "waiting" | "ready" | "unavailable";

/** One ghost of the film that is open, as the panel lists it. */
export interface GhostRow {
  id: string;
  /** Null for the viewer's own earlier viewings. */
  name: string | null;
  viewings: number;
  marks: number;
  shown: boolean;
  /** Seconds this ghost's times were moved to fit this copy of the film. */
  offset: number;
}

export interface ShownGhostMark extends GhostMark {
  ghost: string;
  /** Null for the viewer's own mark. */
  who: string | null;
}

export interface GhostsSnapshot {
  enabled: boolean;
  /** The viewer's name, written into the ghost files they save. */
  name: string;
  status: GhostsStatus;
  rows: GhostRow[];
  /** Marks of the shown ghosts, sorted by time. */
  marks: ShownGhostMark[];
  duration: number;
  /** A ghost file is being read or written. */
  busy: boolean;
}

/** The fields of the player's polled state that Ghosts reads. */
export interface GhostsPollState {
  path: string;
  position: number;
  duration: number;
  paused: boolean;
  current_aid: string;
}

interface Guest {
  id: string;
  name: string;
  added: number;
  offset: number;
  exact: boolean;
  sessions: GhostSession[];
}

interface Film {
  path: string;
  filmId: string;
  own: GhostSession[];
  guests: Guest[];
  /** This copy's packed loudness envelope, once it has been needed. */
  envelope?: string;
}

interface FilmReply {
  film_id: string;
  own: GhostSession[];
  guests: Guest[];
}

interface GhostFile {
  format: string;
  version: number;
  name: string;
  made: number;
  film: { id: string; duration: number };
  envelope?: string | null;
  sessions: GhostSession[];
}

interface StoredConfig {
  enabled: boolean;
  name: string;
  /** Ghosts the viewer chose to hide, as "film:ghost". */
  hidden: string[];
}

function cleanName(name: unknown): string {
  return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, MAX_GHOST_NAME) : "";
}

function readConfig(): StoredConfig {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<StoredConfig> | null;
    const hidden = Array.isArray(stored?.hidden) ? stored.hidden.filter((key) => typeof key === "string") : [];
    return { enabled: stored?.enabled === true, name: cleanName(stored?.name), hidden: hidden.slice(-MAX_HIDDEN) };
  } catch {
    return { enabled: false, name: "", hidden: [] };
  }
}

function writeConfig(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Storage may be unavailable; the setting then lasts for this session only.
  }
}

const config = readConfig();

let snapshot: GhostsSnapshot = {
  enabled: config.enabled,
  name: config.name,
  status: config.enabled ? "waiting" : "off",
  rows: [],
  marks: [],
  duration: 0,
  busy: false,
};
const listeners = new Set<() => void>();

function publish(patch: Partial<GhostsSnapshot>): void {
  const keys = Object.keys(patch) as (keyof GhostsSnapshot)[];
  if (keys.every((key) => snapshot[key] === patch[key])) return;
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function subscribeGhosts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getGhostsSnapshot(): GhostsSnapshot {
  return snapshot;
}

/** Path the controller is on, also while the film is still being looked up. */
let filmPath = "";
let film: Film | null = null;
let ticket = 0;
let recorder: GhostRecorder | null = null;
/** Seconds played when the current viewing was last saved. */
let savedPlayed = 0;
let wasPaused = false;
let lastPosition: number | null = null;
let lastNoteAt = 0;
let duration = 0;
let currentAid = "";

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function note(text: string, isError = false): void {
  showOsd(text, { icon: isError ? "error" : "info", isError, durationMs: 2600 });
}

function hiddenKey(current: Film, ghost: string): string {
  return `${current.filmId}:${ghost}`;
}

/** Works out the rows and marks of the open film from its stored traces. */
function rebuild(): void {
  const current = film;
  if (!current) {
    publish({ rows: [], marks: [], duration: 0 });
    return;
  }
  const rows: GhostRow[] = [];
  const marks: ShownGhostMark[] = [];
  const collect = (id: string, name: string | null, sessions: GhostSession[], offset: number) => {
    const own = sessions.flatMap((session) => sessionMarks(session, offset, duration));
    const shown = !config.hidden.includes(hiddenKey(current, id));
    rows.push({ id, name, viewings: sessions.length, marks: own.length, shown, offset });
    if (shown) for (const mark of own) marks.push({ ...mark, ghost: id, who: name });
  };
  if (current.own.length > 0) collect(OWN_GHOST, null, current.own, 0);
  for (const guest of current.guests) {
    collect(guest.id, guest.name || ghostsText().guest, guest.sessions, guest.offset);
  }
  marks.sort((a, b) => a.time - b.time);
  publish({ rows, marks, duration });
}

function saveSession(): void {
  if (!film || !recorder) return;
  savedPlayed = recorder.session.played;
  void invoke("ghost_save_session", { filmId: film.filmId, session: recorder.session }).catch(() => undefined);
}

function leaveFilm(): void {
  ticket += 1;
  if (film && recorder) {
    recorder.flush();
    if (recorder.session.played >= MIN_PLAYED_TO_KEEP_SEC) saveSession();
  }
  film = null;
  recorder = null;
  filmPath = "";
  lastPosition = null;
  duration = 0;
  savedPlayed = 0;
  publish({ status: config.enabled ? "waiting" : "off", rows: [], marks: [], duration: 0 });
}

function enterFilm(path: string): void {
  filmPath = path;
  if (!path) return;
  const mine = ++ticket;
  invoke<FilmReply>("ghost_open", { path })
    .then((reply) => {
      if (mine !== ticket) return;
      film = { path, filmId: reply.film_id, own: reply.own, guests: reply.guests };
      recorder = new GhostRecorder(newId(), Date.now());
      savedPlayed = 0;
      rebuild();
      publish({ status: "ready" });
    })
    .catch(() => {
      // Streams and other sources that are not local files have no ghosts.
      if (mine === ticket) publish({ status: "unavailable" });
    });
}

/** Says a line when playback, running on its own, reaches a mark. */
function announce(state: GhostsPollState): void {
  const previous = lastPosition;
  lastPosition = state.position;
  if (previous === null || state.paused) return;
  const step = state.position - previous;
  if (step <= 0 || step > MAX_NATURAL_STEP_SEC) return;
  const mark = markToAnnounce(snapshot.marks, previous, state.position);
  if (!mark) return;
  const now = performance.now();
  if (now - lastNoteAt < NOTE_GAP_MS) return;
  lastNoteAt = now;
  showOsd(formatGhostNote(mark, mark.who), { icon: "info", durationMs: NOTE_MS });
}

/** Called with every polled player state. */
export function ghostsOnPoll(state: GhostsPollState): void {
  if (!config.enabled) return;
  currentAid = state.current_aid;
  if (state.path !== filmPath) {
    leaveFilm();
    enterFilm(state.path);
  }
  if (!film || !recorder) return;
  if (Math.abs(state.duration - duration) > 0.5) {
    duration = state.duration;
    rebuild();
  }
  const added = recorder.push({
    wall: performance.now(),
    position: state.position,
    paused: state.paused,
    duration: state.duration,
  });
  announce(state);

  // Saved on every event, when a pause begins, and every so often, so closing the player loses little.
  const played = recorder.session.played;
  const pausedNow = state.paused && !wasPaused;
  wasPaused = state.paused;
  if (played >= MIN_PLAYED_TO_KEEP_SEC && (added || pausedNow || played - savedPlayed >= SAVE_EVERY_SEC)) {
    saveSession();
  }
}

export function setGhostsEnabled(enabled: boolean): void {
  if (config.enabled === enabled) return;
  config.enabled = enabled;
  writeConfig();
  if (!enabled) leaveFilm();
  publish({ enabled, status: enabled ? "waiting" : "off" });
  showOsd(enabled ? ghostsText().on : ghostsText().off, { icon: "info" });
  // While paused the player polls once a second; a change should not wait for that.
  window.dispatchEvent(new Event("l-mpv-force-poll"));
}

export function toggleGhosts(): void {
  setGhostsEnabled(!config.enabled);
}

export function setGhostName(name: string): void {
  config.name = cleanName(name);
  writeConfig();
  publish({ name: config.name });
}

/** Shows or hides one ghost's marks in the open film. */
export function toggleGhostShown(ghost: string): void {
  if (!film) return;
  const key = hiddenKey(film, ghost);
  config.hidden = config.hidden.includes(key)
    ? config.hidden.filter((hidden) => hidden !== key)
    : [...config.hidden, key].slice(-MAX_HIDDEN);
  writeConfig();
  rebuild();
}

/** Removes a guest, or the viewer's own earlier viewings of the open film. */
export function removeGhost(ghost: string): void {
  const current = film;
  if (!current) return;
  const text = ghostsText();
  const who =
    ghost === OWN_GHOST
      ? text.youEarlier
      : current.guests.find((guest) => guest.id === ghost)?.name || text.guest;
  invoke("ghost_remove", { filmId: current.filmId, ghostId: ghost })
    .then(() => {
      if (film !== current) return;
      if (ghost === OWN_GHOST) {
        current.own = [];
        // Forgetting includes the viewing in progress: it starts over from here.
        recorder = new GhostRecorder(newId(), Date.now());
        savedPlayed = 0;
      } else {
        current.guests = current.guests.filter((guest) => guest.id !== ghost);
      }
      rebuild();
      note(text.removed(who));
    })
    .catch(() => note(text.failed, true));
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** This copy's loudness envelope, packed. Takes a pass over the audio the first time. */
async function myEnvelope(current: Film): Promise<string> {
  if (current.envelope) return current.envelope;
  const aid = Number(currentAid);
  if (!Number.isInteger(aid)) throw new Error("GhostNoAudio");
  // A cached envelope answers at once; only a real pass is worth a message.
  const slow = window.setTimeout(() => note(ghostsText().readingAudio), 700);
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const envelope = await requestElasticEnvelope(current.path, aid);
        current.envelope = packEnvelope(envelope.levels, envelope.window_sec);
        return current.envelope;
      } catch (error) {
        // Another feature may have stopped the pass; ask again a couple of times.
        if (attempt >= 2 || film !== current || !String(error).includes("TaskCancelled")) throw error;
        await delay(600);
      }
    }
  } finally {
    window.clearTimeout(slow);
  }
}

function fileStem(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Writes the viewer's own trace of the open film, with this viewing so far, to `path`. */
export async function exportGhostTo(path: string): Promise<boolean> {
  const current = film;
  const text = ghostsText();
  if (!current) return false;
  const sessions = [...current.own];
  if (recorder && (recorder.session.played >= MIN_PLAYED_TO_KEEP_SEC || recorder.session.events.length > 0)) {
    sessions.push(recorder.session);
  }
  if (sessions.length === 0) {
    note(text.nothingToSave);
    return false;
  }
  const target = path.toLowerCase().endsWith(`.${FILE_EXTENSION}`) ? path : `${path}.${FILE_EXTENSION}`;
  // The envelope lets the receiver line the trace up with another copy; without audio the file still works for the same file.
  const envelope = await myEnvelope(current).catch(() => undefined);
  const file: GhostFile = {
    format: FILE_FORMAT,
    version: 1,
    name: config.name,
    made: Date.now(),
    film: { id: current.filmId, duration },
    envelope,
    sessions,
  };
  await invoke("ghost_write_file", { path: target, file });
  note(text.saved);
  return true;
}

/** Adds the ghost in the file at `path` to the open film, lined up with this copy. */
export async function importGhostFrom(path: string): Promise<boolean> {
  const current = film;
  const text = ghostsText();
  if (!current) return false;

  let file: GhostFile;
  try {
    file = await invoke<GhostFile>("ghost_read_file", { path });
  } catch {
    note(text.notAGhost, true);
    return false;
  }
  if (film !== current) return false;

  const mine = new Set(current.own.map((session) => session.id));
  if (recorder) mine.add(recorder.session.id);
  if (file.sessions.every((session) => mine.has(session.id))) {
    note(text.yourOwn);
    return false;
  }

  let offset = 0;
  let exact = false;
  if (file.film.id !== "" && file.film.id === current.filmId) {
    exact = true;
  } else if (file.envelope) {
    const theirs = unpackEnvelope(file.envelope);
    const ours = unpackEnvelope(await myEnvelope(current).catch(() => ""));
    const found = theirs && ours ? alignEnvelopes(ours, theirs) : null;
    if (!found) {
      note(text.notThisCopy, true);
      return false;
    }
    offset = found.offset;
  } else if (!(file.film.duration > 0 && Math.abs(file.film.duration - duration) <= 1)) {
    note(text.notThisCopy, true);
    return false;
  }
  if (film !== current) return false;

  // The same person's file added again replaces their earlier ghost.
  const incoming = new Set(file.sessions.map((session) => session.id));
  const earlier = current.guests.find((guest) => guest.sessions.some((session) => incoming.has(session.id)));
  const guest: Guest = {
    id: earlier?.id ?? newId(),
    name: cleanName(file.name),
    added: Date.now(),
    offset,
    exact,
    sessions: file.sessions,
  };
  try {
    await invoke("ghost_add_guest", { filmId: current.filmId, guest });
  } catch (error) {
    note(String(error).includes("GhostTooMany") ? text.tooMany : text.failed, true);
    return false;
  }
  if (film !== current) return false;

  current.guests = [...current.guests.filter((kept) => kept.id !== guest.id), guest];
  const key = hiddenKey(current, guest.id);
  if (config.hidden.includes(key)) {
    config.hidden = config.hidden.filter((hidden) => hidden !== key);
    writeConfig();
  }
  rebuild();
  const who = guest.name || text.guest;
  note(
    Math.abs(offset) >= 1 ? text.joinedShifted(who, formatGhostAmount(Math.abs(offset))) : text.joined(who),
  );
  return true;
}

async function whileBusy(work: () => Promise<unknown>): Promise<void> {
  if (snapshot.busy) return;
  publish({ busy: true });
  try {
    await work();
  } catch {
    note(ghostsText().failed, true);
  } finally {
    publish({ busy: false });
  }
}

const fileFilters = () => [{ name: ghostsText().fileKind, extensions: [FILE_EXTENSION] }];

/** Asks where to save, then writes the viewer's ghost of the open film. */
export function exportGhost(): Promise<void> {
  return whileBusy(async () => {
    if (!film) return;
    const who = config.name.replace(/[\\/:*?"<>|]/g, "").trim();
    const target = await save({
      defaultPath: `${fileStem(film.path)}${who ? ` (${who})` : ""}.${FILE_EXTENSION}`,
      filters: fileFilters(),
    });
    if (target) await exportGhostTo(target);
  });
}

/** Asks for a ghost file, then adds it to the open film. */
export function importGhost(): Promise<void> {
  return whileBusy(async () => {
    if (!film) return;
    const picked = await open({ multiple: false, directory: false, filters: fileFilters() });
    if (typeof picked === "string") await importGhostFrom(picked);
  });
}
