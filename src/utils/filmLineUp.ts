/**
 * Lining a file made on one copy of a film up with another copy, for the
 * features whose files travel between viewers (Ghosts, Cut files).
 *
 * Two copies of a film may differ in container, quality and a few seconds of
 * opening. A file names its film and carries the film's loudness envelope, so
 * the receiver can find where the two copies meet.
 */
import { requestElasticEnvelope } from "./elasticEnvelope";
import { alignEnvelopes, packEnvelope, unpackEnvelope } from "./ghostTrace";

/** What a file says about the film it was made on. */
export interface FileFilm {
  /** Empty when the file does not name its film. */
  id: string;
  duration: number;
  envelope?: string | null;
}

export interface LineUp {
  /** Seconds to add to the file's times to get this copy's. */
  offset: number;
  /** The file was made on this very file. */
  exact: boolean;
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** The last envelope packed, so features asking about the same film share it. */
let kept: { key: string; packed: string } | null = null;

/**
 * The packed loudness envelope of the audio track `aid` of the file at `path`.
 * Takes a pass over the audio the first time; `onSlow` is called when that
 * pass is long enough to be worth a message.
 */
export async function packedFilmEnvelope(
  path: string,
  aid: string,
  options: { onSlow?: () => void; stillWanted?: () => boolean } = {},
): Promise<string> {
  const track = Number(aid);
  if (aid.trim() === "" || !Number.isInteger(track)) throw new Error("NoAudio");
  const key = `${path}\n${track}`;
  if (kept?.key === key) return kept.packed;
  // A cached envelope answers at once; only a real pass is worth a message.
  const slow = options.onSlow ? window.setTimeout(options.onSlow, 700) : undefined;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const envelope = await requestElasticEnvelope(path, track);
        kept = { key, packed: packEnvelope(envelope.levels, envelope.window_sec) };
        return kept.packed;
      } catch (error) {
        // Another feature may have stopped the pass; ask again a couple of times.
        const wanted = options.stillWanted?.() ?? true;
        if (attempt >= 2 || !wanted || !String(error).includes("TaskCancelled")) throw error;
        await delay(600);
      }
    }
  } finally {
    window.clearTimeout(slow);
  }
}

/**
 * Finds how a file's times map onto this copy of the film: at once when the
 * file was made on this very file, by the loudness envelopes when it carries
 * one, by the running time otherwise. Null when it is not this film.
 *
 * A file that says nothing about its film (one written by hand) is taken as
 * it is when `acceptUnknown` is set.
 */
export async function lineUpFilm(
  theirs: FileFilm,
  mine: { filmId: string; duration: number; envelope: () => Promise<string> },
  acceptUnknown = false,
): Promise<LineUp | null> {
  if (theirs.id !== "" && theirs.id === mine.filmId) return { offset: 0, exact: true };
  if (theirs.envelope) {
    const their = unpackEnvelope(theirs.envelope);
    const ours = unpackEnvelope(await mine.envelope().catch(() => ""));
    const found = their && ours ? alignEnvelopes(ours, their) : null;
    return found ? { offset: found.offset, exact: false } : null;
  }
  if (theirs.duration > 0) {
    return Math.abs(theirs.duration - mine.duration) <= 1 ? { offset: 0, exact: false } : null;
  }
  return acceptUnknown && theirs.id === "" ? { offset: 0, exact: false } : null;
}
