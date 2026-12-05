/**
 * The loudness envelope of the audio track that is playing, for every feature
 * that reads it (Elastic time, Ghosts).
 *
 * The backend runs one pass at a time and a new request replaces the one in
 * flight. Callers asking for the same file and track therefore share a single
 * request here, so they never cancel each other.
 */
import { invoke } from "@tauri-apps/api/core";

export interface ElasticEnvelope {
  source_path: string;
  stream: number;
  window_sec: number;
  /** One value per window: 0 is -90 dBFS or quieter, 180 is 0 dBFS, in half-decibel steps. */
  levels: number[];
}

const inFlight = new Map<string, Promise<ElasticEnvelope>>();

/** Rejects with a code from the backend; `TaskCancelled` means a newer request took its place. */
export function requestElasticEnvelope(path: string, aid: number): Promise<ElasticEnvelope> {
  const key = `${path}\n${aid}`;
  let pending = inFlight.get(key);
  if (!pending) {
    pending = invoke<ElasticEnvelope>("get_elastic_envelope", { path, aid }).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, pending);
  }
  return pending;
}
