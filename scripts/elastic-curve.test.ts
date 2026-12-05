// Elastic time: the speed curve must leave speech alone, speed up only real
// quiet stretches, and never mistake its own speed for one the user chose.
import { describe, expect, test } from "bun:test";
import {
  LEAD_IN_WINDOWS,
  LEAD_OUT_WINDOWS,
  activityThreshold,
  buildFastness,
  factorAt,
  isMarkedSpeed,
  markSpeed,
  savedSeconds,
} from "../src/utils/elasticCurve";

const SPEECH = 140; // -20 dBFS
const ROOM = 60; // -60 dBFS
const WINDOW = 0.25;

/** Builds an envelope from [level, windows] pairs. */
const envelope = (...parts: [number, number][]) => parts.flatMap(([level, count]) => Array<number>(count).fill(level));

describe("activity threshold", () => {
  test("sits a quarter of the way up from the quiet end", () => {
    expect(activityThreshold(envelope([SPEECH, 40], [ROOM, 40], [SPEECH, 40]))).toBe(80);
  });

  test("a track with no quiet end has no threshold", () => {
    expect(activityThreshold(envelope([150, 400]))).toBeNull();
    expect(activityThreshold(envelope([150, 200], [140, 200]))).toBeNull();
    expect(activityThreshold([])).toBeNull();
  });

  test("digital silence does not hide the film's own room tone", () => {
    // 10% digital silence, room tone at -55 dBFS, speech at -20 dBFS: the room
    // tone must stay under the threshold, or quiet scenes would never speed up.
    const levels = envelope([0, 40], [70, 160], [SPEECH, 200]);
    const threshold = activityThreshold(levels)!;
    expect(threshold).toBeGreaterThan(70);
    expect(threshold).toBeLessThan(SPEECH);
    const fastness = buildFastness(levels);
    expect(fastness[20]).toBe(1); // digital silence
    expect(fastness[120]).toBe(1); // room tone
    expect(fastness[300]).toBe(0); // speech
  });

  test("a silent track has no curve at all", () => {
    expect(activityThreshold(envelope([0, 400]))).toBeNull();
    expect(activityThreshold(envelope([0, 399], [SPEECH, 1]))).toBeNull();
    expect(buildFastness(envelope([0, 400])).some((value) => value > 0)).toBe(false);
  });
});

describe("fastness curve", () => {
  test("a long gap between two lines is fast, with margins and a step at each end", () => {
    const fastness = buildFastness(envelope([SPEECH, 40], [ROOM, 40], [SPEECH, 40]));
    const firstFast = 40 + LEAD_OUT_WINDOWS; // 42
    const lastFast = 80 - LEAD_IN_WINDOWS - 1; // 76
    for (let i = 0; i < firstFast; i++) expect(fastness[i]).toBe(0);
    expect(fastness[firstFast]).toBe(0.5);
    for (let i = firstFast + 1; i < lastFast; i++) expect(fastness[i]).toBe(1);
    expect(fastness[lastFast]).toBe(0.5);
    for (let i = lastFast + 1; i < fastness.length; i++) expect(fastness[i]).toBe(0);
  });

  test("a breath between sentences stays at normal speed", () => {
    // Two seconds: after the margins only three windows are left, under the minimum.
    const fastness = buildFastness(envelope([SPEECH, 40], [ROOM, 8], [SPEECH, 40], [ROOM, 40]));
    for (let i = 0; i < 88; i++) expect(fastness[i]).toBe(0);
  });

  test("a single sound in a quiet stretch gets its own normal-speed island", () => {
    const fastness = buildFastness(envelope([SPEECH, 20], [ROOM, 30], [SPEECH, 1], [ROOM, 30], [SPEECH, 20]));
    const click = 50;
    for (let i = click - LEAD_IN_WINDOWS; i <= click + LEAD_OUT_WINDOWS; i++) expect(fastness[i]).toBe(0);
    expect(fastness[click - LEAD_IN_WINDOWS - 1]).toBe(0.5);
    expect(fastness[click + LEAD_OUT_WINDOWS + 1]).toBe(0.5);
    expect(fastness[40]).toBe(1);
    expect(fastness[60]).toBe(1);
  });

  test("quiet at the very start and end runs at full speed up to the edge", () => {
    const fastness = buildFastness(envelope([ROOM, 20], [SPEECH, 40], [ROOM, 20]));
    expect(fastness[0]).toBe(1);
    expect(fastness[20 - LEAD_IN_WINDOWS - 1]).toBe(0.5);
    expect(fastness[20 - LEAD_IN_WINDOWS]).toBe(0);
    expect(fastness[60 + LEAD_OUT_WINDOWS]).toBe(0.5);
    expect(fastness[79]).toBe(1);
  });

  test("whispered speech well above the room tone is kept", () => {
    // Whisper at -45 dBFS against a -62 dBFS room and -15 dBFS loud scenes.
    const fastness = buildFastness(envelope([150, 40], [56, 40], [90, 40], [56, 40]));
    for (let i = 80; i < 120; i++) expect(fastness[i]).toBe(0);
    expect(fastness[60]).toBe(1);
  });

  test("uniform sound is never sped up", () => {
    expect(buildFastness(envelope([130, 300])).some((value) => value > 0)).toBe(false);
  });
});

describe("speed and savings", () => {
  const fastness = buildFastness(envelope([SPEECH, 40], [ROOM, 40], [SPEECH, 40]));

  test("factor follows the curve and the chosen top speed", () => {
    expect(factorAt(fastness, WINDOW, 5, 2)).toBe(1);
    expect(factorAt(fastness, WINDOW, 42 * WINDOW, 2)).toBe(1.5);
    expect(factorAt(fastness, WINDOW, 15, 2)).toBe(2);
    expect(factorAt(fastness, WINDOW, 15, 3)).toBe(3);
    expect(factorAt(fastness, WINDOW, 9999, 3)).toBe(1);
    expect(factorAt(fastness, WINDOW, -1, 3)).toBe(1);
    expect(factorAt(fastness, WINDOW, Number.NaN, 3)).toBe(1);
  });

  test("saved time is the fast stretch minus the time it takes at speed", () => {
    // 33 windows at 2x save half their length; the 2 step windows at 1.5x save a third.
    const expected = 33 * WINDOW * 0.5 + 2 * WINDOW * (1 / 3);
    expect(savedSeconds(fastness, WINDOW, 2)).toBeCloseTo(expected, 9);
    expect(savedSeconds(fastness, WINDOW, 1)).toBe(0);
  });
});

describe("speed ownership mark", () => {
  test("no speed a control can set looks marked", () => {
    for (let hundredths = 1; hundredths <= 1000; hundredths++) {
      expect(isMarkedSpeed(hundredths / 100)).toBe(false);
    }
    for (const speed of [0.1 + 0.2, 1 / 3, 2.005, 1.0007 - 0.0007, 100]) {
      expect(isMarkedSpeed(speed)).toBe(false);
    }
  });

  test("every speed Elastic time sets is marked and stays near the target", () => {
    for (let hundredths = 25; hundredths <= 800; hundredths++) {
      const marked = markSpeed(hundredths / 100);
      expect(isMarkedSpeed(marked)).toBe(true);
      expect(Math.abs(marked - hundredths / 100)).toBeLessThan(0.001);
    }
    expect(isMarkedSpeed(markSpeed(1.23456))).toBe(true);
  });
});
