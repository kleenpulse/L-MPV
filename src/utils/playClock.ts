/**
 * Where the song is, every frame. The player reports its position about ten
 * times a second; between reports the clock runs on its own at the play
 * speed, and a small difference at the next report is eased away rather than
 * jumped, so whatever follows the clock never stutters. A seek, a pause or a
 * large difference is taken at once.
 */
export interface PlayClock {
  sync(position: number, playing: boolean, speed: number): void;
  now(): number;
}

/** A difference larger than this (seconds) is a jump, taken at once. */
const JUMP = 0.25;
/** How quickly a small difference is eased away (ms). */
const EASE_MS = 150;

export function createPlayClock(time: () => number = () => performance.now()): PlayClock {
  let base = 0;
  let at = time();
  let playing = false;
  let speed = 1;
  let pending = 0;
  let pendingAt = at;

  const correction = (moment: number) => pending * (1 - Math.exp(-(moment - pendingAt) / EASE_MS));
  const read = (moment: number) => base + (playing ? ((moment - at) / 1000) * speed : 0) + correction(moment);

  return {
    sync(position, isPlaying, rate) {
      const moment = time();
      const predicted = read(moment);
      const drift = position - predicted;
      const jump = Math.abs(drift) > JUMP || !isPlaying || isPlaying !== playing;
      base = jump ? position : predicted;
      at = moment;
      pending = jump ? 0 : drift;
      pendingAt = moment;
      playing = isPlaying;
      speed = Number.isFinite(rate) && rate > 0 ? rate : 1;
    },
    now() {
      return read(time());
    },
  };
}
