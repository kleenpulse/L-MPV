import { describe, expect, test } from "bun:test";
import {
  GhostRecorder,
  alignEnvelopes,
  markToAnnounce,
  packEnvelope,
  sessionMarks,
  unpackEnvelope,
  type GhostSession,
} from "../src/utils/ghostTrace";

/** Drives a recorder the way the player's poll does: every 100 ms playing, every second paused. */
class Viewing {
  recorder = new GhostRecorder("test", 0);
  wall = 0;
  position = 0;
  paused = false;
  duration: number;

  constructor(duration = 3600, startAt = 0) {
    this.duration = duration;
    this.position = startAt;
    this.sample();
  }

  private sample() {
    this.recorder.push({ wall: this.wall, position: this.position, paused: this.paused, duration: this.duration });
  }

  play(seconds: number, speed = 1) {
    this.paused = false;
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      this.wall += 100;
      this.position += 0.1 * speed;
      this.sample();
    }
    return this;
  }

  pause(seconds: number) {
    this.paused = true;
    this.wall += 100;
    this.sample();
    for (let i = 0; i < Math.round(seconds); i++) {
      this.wall += 1000;
      this.sample();
    }
    return this;
  }

  /** A seek: the next reading is simply somewhere else. */
  seek(to: number) {
    this.wall += this.paused ? 1000 : 100;
    this.position = to;
    this.sample();
    return this;
  }

  get events() {
    return this.recorder.session.events;
  }
}

describe("recording a viewing", () => {
  test("plain playback leaves no events and counts the time played", () => {
    const viewing = new Viewing().play(120);
    expect(viewing.events).toEqual([]);
    expect(viewing.recorder.session.played).toBeCloseTo(120, 0);
    expect(viewing.recorder.session.end).toBeCloseTo(120, 0);
  });

  test("fast playback is not mistaken for jumping", () => {
    const viewing = new Viewing().play(60, 4);
    expect(viewing.events).toEqual([]);
  });

  test("a pause is kept with its place and length", () => {
    const viewing = new Viewing().play(30).pause(90).play(5);
    expect(viewing.events).toEqual([{ k: "p", t: 30, d: 90 }]);
  });

  test("a reflex pause is not kept", () => {
    const viewing = new Viewing().play(30).pause(1).play(5);
    expect(viewing.events).toEqual([]);
  });

  test("a jump back is kept once playback settles", () => {
    const viewing = new Viewing().play(100).seek(70).play(1);
    expect(viewing.events).toEqual([]);
    viewing.play(3);
    expect(viewing.events).toEqual([{ k: "r", t: 100, to: 70 }]);
  });

  test("a jump the player made itself is not the viewer's", () => {
    const viewing = new Viewing().play(100);
    viewing.recorder.quietUntil(viewing.wall + 700);
    viewing.seek(160).play(5);
    expect(viewing.events).toEqual([]);
    // The viewer's own jump afterwards still counts.
    viewing.seek(120).play(4);
    expect(viewing.events).toEqual([{ k: "r", t: 165, to: 120 }]);
  });

  test("several presses of the back key are one rewind", () => {
    const viewing = new Viewing().play(100);
    viewing.seek(95).play(0.5).seek(90.5).play(0.5).seek(86).play(4);
    expect(viewing.events).toHaveLength(1);
    expect(viewing.events[0].k).toBe("r");
    expect(viewing.events[0].t).toBeCloseTo(100, 0);
    expect(viewing.events[0].to).toBeCloseTo(86, 0);
  });

  test("a jump ahead is kept, a small nudge is not", () => {
    const viewing = new Viewing().play(20).seek(110).play(4).seek(119).play(4);
    expect(viewing.events).toEqual([{ k: "s", t: 20, to: 110 }]);
  });

  test("dragging the timeline is one jump and no pause", () => {
    const viewing = new Viewing().play(200);
    // The drag pauses playback, scrubs through several places, then resumes.
    viewing.paused = true;
    viewing.seek(180).seek(150).seek(120).seek(100);
    viewing.play(4);
    expect(viewing.events).toEqual([{ k: "r", t: 200, to: 100 }]);
  });

  test("a long pause followed by a rewind keeps both", () => {
    const viewing = new Viewing().play(50).pause(60);
    viewing.seek(40);
    viewing.play(4);
    expect(viewing.events).toEqual([
      { k: "p", t: 50, d: 61 },
      { k: "r", t: 50, to: 40 },
    ]);
  });

  test("the player returning to the saved position on open is not a jump", () => {
    const viewing = new Viewing(3600, 0);
    viewing.seek(1500).play(10);
    expect(viewing.events).toEqual([]);
  });

  test("starting over after the end is not a rewind", () => {
    const viewing = new Viewing(100, 0).play(99.5);
    viewing.seek(0).play(5);
    expect(viewing.events).toEqual([]);
  });

  test("a jump right before leaving is kept by flush", () => {
    const viewing = new Viewing().play(100).seek(60);
    expect(viewing.recorder.flush()).toBe(true);
    expect(viewing.events).toEqual([{ k: "r", t: 100, to: 60 }]);
  });

  test("frame stepping while paused is not a jump", () => {
    const viewing = new Viewing().play(30).pause(2);
    for (let i = 0; i < 10; i++) viewing.seek(viewing.position - 0.04);
    viewing.play(4);
    expect(viewing.events.filter((event) => event.k !== "p")).toEqual([]);
  });
});

function session(patch: Partial<GhostSession>): GhostSession {
  return { id: "s", started: 1000, duration: 6000, end: 6000, played: 6000, events: [], ...patch };
}

describe("marks", () => {
  test("each kind of event becomes its mark", () => {
    const marks = sessionMarks(
      session({
        end: 3000,
        events: [
          { k: "p", t: 100, d: 45 },
          { k: "r", t: 500, to: 470 },
          { k: "r", t: 2000, to: 1000 },
          { k: "s", t: 2500, to: 2600 },
        ],
      }),
      0,
      6000,
    );
    expect(marks.map((mark) => [mark.time, mark.kind, mark.amount])).toEqual([
      [100, "pause", 45],
      [470, "twice", 30],
      [2000, "back", 1000],
      [2500, "skip", 100],
      [3000, "stop", 0],
    ]);
  });

  test("a finished or very short viewing leaves no stop mark", () => {
    expect(sessionMarks(session({ end: 5800 }), 0, 6000)).toEqual([]);
    expect(sessionMarks(session({ end: 3000, played: 20 }), 0, 6000)).toEqual([]);
  });

  test("the offset moves marks onto this copy and drops those outside it", () => {
    const marks = sessionMarks(
      session({ events: [{ k: "p", t: 3, d: 10 }, { k: "p", t: 100, d: 10 }] }),
      -7,
      6000,
    );
    expect(marks.map((mark) => mark.time)).toEqual([93]);
  });

  test("the note goes to the weightiest mark just passed", () => {
    const marks = sessionMarks(
      session({ events: [{ k: "s", t: 100, to: 300 }, { k: "p", t: 100.05, d: 20 }, { k: "p", t: 150, d: 500 }] }),
      0,
      6000,
    );
    expect(markToAnnounce(marks, 99.9, 100.1)?.kind).toBe("pause");
    expect(markToAnnounce(marks, 100.1, 100.2)).toBeNull();
    expect(markToAnnounce(marks, 100.05, 100.2)).toBeNull();
  });
});

/** A made-up film: scenes of different loudness with small movement inside them. */
function film(seconds: number, seed: number): Uint8Array {
  let state = seed;
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const levels = new Uint8Array(seconds);
  let i = 0;
  while (i < seconds) {
    const base = 60 + random() * 90;
    const length = 2 + Math.floor(random() * 40);
    for (let j = 0; j < length && i < seconds; j++, i++) levels[i] = Math.round(base + (random() - 0.5) * 12);
  }
  return levels;
}

describe("lining up two copies", () => {
  test("an envelope survives packing, at one value per second", () => {
    const quarterSeconds = Uint8Array.from({ length: 4000 }, (_, i) => (Math.floor(i / 4) % 150) + 20);
    const packed = unpackEnvelope(packEnvelope(quarterSeconds, 0.25));
    expect(packed?.length).toBe(1000);
    expect(packed?.[0]).toBe(20);
    expect(packed?.[149]).toBe(169);
    expect(unpackEnvelope("not base64 !!")).toBeNull();
  });

  test("the same copy lines up at zero", () => {
    const mine = film(5400, 7);
    const result = alignEnvelopes(mine, mine);
    expect(result?.offset).toBe(0);
    expect(result?.score).toBeGreaterThan(0.99);
  });

  test("a copy with a longer opening, quieter and noisier, is found", () => {
    const theirs = film(5400, 11);
    // My copy starts with 7 extra seconds of logo, is 6 dB quieter and re-encoded.
    const mine = new Uint8Array(theirs.length + 7).fill(40);
    let state = 99;
    for (let i = 0; i < theirs.length; i++) {
      state = (state * 1103515245 + 12345) >>> 0;
      mine[i + 7] = Math.max(0, theirs[i] - 12 + ((state >>> 16) % 7) - 3);
    }
    const result = alignEnvelopes(mine, theirs);
    expect(result?.offset).toBe(7);
    expect(result?.score).toBeGreaterThan(0.9);
  });

  test("a copy with the opening trimmed is found the other way", () => {
    const theirs = film(5400, 13);
    const mine = theirs.slice(30);
    expect(alignEnvelopes(mine, theirs)?.offset).toBe(-30);
  });

  test("another film does not line up", () => {
    expect(alignEnvelopes(film(5400, 1), film(5400, 2))).toBeNull();
  });

  test("a copy that runs at another speed does not line up", () => {
    const theirs = film(5400, 17);
    const mine = Uint8Array.from({ length: 5184 }, (_, i) => theirs[Math.floor(i * 1.0417)]);
    expect(alignEnvelopes(mine, theirs)).toBeNull();
  });

  test("clips too short to tell apart are refused", () => {
    expect(alignEnvelopes(film(60, 3), film(60, 3))).toBeNull();
  });
});
