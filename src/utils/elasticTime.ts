/**
 * Elastic time, the controller: quiet stretches play faster, everything else
 * at the speed the user chose.
 *
 * It runs from the player's own state poll (`elasticOnPoll`), so it needs no
 * timer of its own. The player has a single `speed` value, so the speeds set
 * here carry a mark (see `elasticCurve.ts`): the poll reports the user's speed
 * to the rest of the interface, never the momentary one, and every existing
 * speed control keeps working on the user's speed.
 */
import { invoke } from "@tauri-apps/api/core";
import { showOsd } from "../hooks/useOsd";
import { buildFastness, factorAt, isMarkedSpeed, markSpeed, savedSeconds } from "./elasticCurve";
import { elasticText, formatElasticFactor, formatSavedTime } from "./elasticTimeText";

const STORAGE_KEY = "l-mpv-elastic-time";
/** Top speeds the button cycles through. */
export const ELASTIC_TOP_SPEEDS = [1.5, 2, 2.5, 3] as const;
const DEFAULT_TOP_SPEED = 2;
/** The user's speed times the elastic factor never goes above this. */
const MAX_TOTAL_SPEED = 4;
/** The poll runs about every 100 ms; look this far ahead (in played seconds) to cover the gap. */
const LOOKAHEAD_SEC = 0.12;
/** Do not repeat the same speed command while the last one may still be on its way. */
const RESEND_AFTER_MS = 400;
const RETRY_AFTER_MS = 1500;
/** Under this share of the running time, the saving is not worth announcing. */
const WORTHWHILE_SHARE = 0.005;

export type ElasticStatus = "off" | "waiting" | "reading" | "ready" | "unavailable";

export interface ElasticSnapshot {
  enabled: boolean;
  topSpeed: number;
  status: ElasticStatus;
  /** Multiplier in effect right now; 1 when playing at the user's speed. */
  factor: number;
  /** Watching time saved over the whole file at the current top speed, in seconds. */
  savedSec: number;
}

/** The fields of the player's polled state that Elastic time reads. */
export interface ElasticPollState {
  path: string;
  position: number;
  duration: number;
  paused: boolean;
  speed: number;
  current_aid: string;
}

interface Envelope {
  source_path: string;
  stream: number;
  window_sec: number;
  levels: number[];
}

interface StoredConfig {
  enabled: boolean;
  topSpeed: number;
}

function readConfig(): StoredConfig {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<StoredConfig> | null;
    const topSpeed = ELASTIC_TOP_SPEEDS.find((speed) => speed === stored?.topSpeed) ?? DEFAULT_TOP_SPEED;
    return { enabled: stored?.enabled === true, topSpeed };
  } catch {
    return { enabled: false, topSpeed: DEFAULT_TOP_SPEED };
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

let snapshot: ElasticSnapshot = {
  enabled: config.enabled,
  topSpeed: config.topSpeed,
  status: config.enabled ? "waiting" : "off",
  factor: 1,
  savedSec: 0,
};
const listeners = new Set<() => void>();

function publish(patch: Partial<ElasticSnapshot>): void {
  const keys = Object.keys(patch) as (keyof ElasticSnapshot)[];
  if (keys.every((key) => snapshot[key] === patch[key])) return;
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((listener) => listener());
}

export function subscribeElastic(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getElasticSnapshot(): ElasticSnapshot {
  return snapshot;
}

/** The speed the user chose, as last seen in the poll. */
let userSpeed = 1;
/** File and audio track the curve belongs to; empty when there is none. */
let streamKey = "";
let fastness: Float32Array | null = null;
let windowSec = 0.25;
let durationSec = 0;
let request = 0;
let retryAt = 0;
let lastSent = Number.NaN;
let lastSentAt = 0;
/** Set by a toggle: the next result is worth an on-screen message. */
let announce = false;

function forgetCurve(): void {
  request += 1;
  streamKey = "";
  fastness = null;
}

function sendSpeed(speed: number): void {
  const now = performance.now();
  if (speed === lastSent && now - lastSentAt < RESEND_AFTER_MS) return;
  lastSent = speed;
  lastSentAt = now;
  void invoke("set_speed", { speed }).catch(() => undefined);
}

function describeReady(): string {
  const text = elasticText();
  const saved = fastness ? savedSeconds(fastness, windowSec, config.topSpeed) : 0;
  const length = durationSec > 0 ? durationSec : (fastness?.length ?? 0) * windowSec;
  if (saved < 1 || saved < length * WORTHWHILE_SHARE) return text.nothingQuiet;
  return text.saves(formatSavedTime(saved), formatElasticFactor(config.topSpeed));
}

function loadCurve(key: string, path: string, aid: string): void {
  streamKey = key;
  fastness = null;
  const ticket = ++request;
  const track = Number(aid);
  if (!Number.isInteger(track)) {
    publish({ status: "unavailable", savedSec: 0 });
    if (announce) showOsd(elasticText().unavailable, { icon: "speed", durationMs: 2200 });
    announce = false;
    return;
  }
  publish({ status: "reading", savedSec: 0 });
  // A cached curve answers at once; only a real pass is worth a message.
  const slow = window.setTimeout(() => {
    if (ticket === request && announce) showOsd(elasticText().reading, { icon: "speed", durationMs: 2200 });
  }, 600);
  invoke<Envelope>("get_elastic_envelope", { path, aid: track })
    .then((envelope) => {
      if (ticket !== request) return;
      fastness = buildFastness(envelope.levels);
      windowSec = envelope.window_sec;
      publish({ status: "ready", savedSec: savedSeconds(fastness, windowSec, config.topSpeed) });
      if (announce) showOsd(describeReady(), { icon: "speed", durationMs: 2600 });
      announce = false;
    })
    .catch((error) => {
      if (ticket !== request) return;
      if (String(error).includes("TaskCancelled")) {
        // The player moved on while the request was on its way: ask again shortly.
        streamKey = "";
        retryAt = performance.now() + RETRY_AFTER_MS;
        publish({ status: "waiting" });
        return;
      }
      publish({ status: "unavailable", savedSec: 0 });
      if (announce) showOsd(elasticText().unavailable, { icon: "speed", durationMs: 2200 });
      announce = false;
    })
    .finally(() => window.clearTimeout(slow));
}

/**
 * Called with every polled player state, before the interface reads it.
 * Replaces a marked speed with the user's speed and steers the player.
 */
export function elasticOnPoll(state: ElasticPollState): void {
  const playerSpeed = state.speed;
  if (isMarkedSpeed(playerSpeed)) {
    state.speed = userSpeed;
  } else {
    userSpeed = playerSpeed;
  }

  let factor = 1;
  if (config.enabled && state.path) {
    durationSec = state.duration;
    const key = `${state.path}\n${state.current_aid}`;
    if (key !== streamKey && performance.now() >= retryAt) loadCurve(key, state.path, state.current_aid);
    if (fastness && key === streamKey && !state.paused) {
      const ahead = state.position + LOOKAHEAD_SEC * playerSpeed;
      factor = factorAt(fastness, windowSec, ahead, config.topSpeed);
    }
  } else if (streamKey) {
    forgetCurve();
    if (config.enabled) publish({ status: "waiting", savedSec: 0 });
  }

  factor = Math.max(1, Math.min(factor, MAX_TOTAL_SPEED / Math.max(userSpeed, 0.01)));
  const wanted = factor > 1.001 ? markSpeed(userSpeed * factor) : userSpeed;
  if (Math.abs(playerSpeed - wanted) > 1e-6) sendSpeed(wanted);
  publish({ factor: factor > 1.001 ? factor : 1 });
}

function wakePoll(): void {
  // While paused the player polls once a second; a change should not wait for that.
  window.dispatchEvent(new Event("l-mpv-force-poll"));
}

export function setElasticEnabled(enabled: boolean): void {
  if (config.enabled === enabled) return;
  config.enabled = enabled;
  writeConfig();
  if (enabled) {
    // The curve's own message (saving, or why there is none) follows once it is known.
    announce = true;
    retryAt = 0;
    publish({ enabled: true, status: "waiting" });
    showOsd(elasticText().on, { icon: "speed" });
  } else {
    announce = false;
    forgetCurve();
    void invoke("cancel_elastic_analysis").catch(() => undefined);
    publish({ enabled: false, status: "off", factor: 1, savedSec: 0 });
    showOsd(elasticText().off, { icon: "speed" });
  }
  wakePoll();
}

export function toggleElasticTime(): void {
  setElasticEnabled(!config.enabled);
}

/** Moves to the next top speed and says which one it is. */
export function cycleElasticTopSpeed(): void {
  const index = ELASTIC_TOP_SPEEDS.findIndex((speed) => speed === config.topSpeed);
  config.topSpeed = ELASTIC_TOP_SPEEDS[(index + 1) % ELASTIC_TOP_SPEEDS.length];
  writeConfig();
  publish({
    topSpeed: config.topSpeed,
    savedSec: fastness ? savedSeconds(fastness, windowSec, config.topSpeed) : 0,
  });
  showOsd(elasticText().topSpeed(formatElasticFactor(config.topSpeed)), { icon: "speed" });
  wakePoll();
}
