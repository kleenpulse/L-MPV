import { describe, expect, test } from "bun:test";
import {
  addNote,
  cutLength,
  cutSkips,
  cutStep,
  isInOrder,
  noteToShow,
  removeRange,
  removedRanges,
  restoreSkip,
  shiftCut,
  wholeFilm,
  type CutPart,
} from "../src/utils/cutPlan";

describe("editing a cut", () => {
  test("a new cut is the whole film", () => {
    expect(wholeFilm(600)).toEqual([{ from: 0, to: 600 }]);
    expect(wholeFilm(0)).toEqual([]);
  });

  test("removing a stretch splits the part around it", () => {
    expect(removeRange(wholeFilm(600), 100, 160)).toEqual([
      { from: 0, to: 100 },
      { from: 160, to: 600 },
    ]);
  });

  test("the two ends of a stretch may come in either order", () => {
    expect(removeRange(wholeFilm(600), 160, 100)).toEqual(removeRange(wholeFilm(600), 100, 160));
  });

  test("removing the opening or the ending leaves one part", () => {
    expect(removeRange(wholeFilm(600), 0, 90)).toEqual([{ from: 90, to: 600 }]);
    expect(removeRange(wholeFilm(600), 540, 600)).toEqual([{ from: 0, to: 540 }]);
  });

  test("a second removal can swallow the gap left by the first", () => {
    const once = removeRange(wholeFilm(600), 100, 160);
    expect(removeRange(once, 90, 200)).toEqual([
      { from: 0, to: 90 },
      { from: 200, to: 600 },
    ]);
  });

  test("slivers left by a removal are dropped", () => {
    expect(removeRange([{ from: 0, to: 100 }], 0.1, 99.95)).toEqual([]);
  });

  test("a removal applies to every part of a reordered cut", () => {
    const reordered: CutPart[] = [
      { from: 300, to: 600 },
      { from: 0, to: 300 },
    ];
    expect(removeRange(reordered, 250, 350)).toEqual([
      { from: 350, to: 600 },
      { from: 0, to: 250 },
    ]);
  });

  test("skips are the gaps of a cut that runs in film order", () => {
    const parts: CutPart[] = [
      { from: 30, to: 100 },
      { from: 160, to: 500 },
    ];
    expect(isInOrder(parts)).toBe(true);
    expect(cutSkips(parts, 600)).toEqual([
      { from: 0, to: 30, after: -1 },
      { from: 100, to: 160, after: 0 },
      { from: 500, to: 600, after: 1 },
    ]);
    expect(cutLength(parts)).toBe(410);
  });

  test("a reordered cut has no skips to list, but its removed stretches are known", () => {
    const parts: CutPart[] = [
      { from: 300, to: 500 },
      { from: 0, to: 250 },
    ];
    expect(isInOrder(parts)).toBe(false);
    expect(cutSkips(parts, 600)).toEqual([]);
    expect(removedRanges(parts, 600)).toEqual([
      { from: 250, to: 300 },
      { from: 500, to: 600 },
    ]);
  });

  test("restoring a skip joins the parts beside it", () => {
    const parts: CutPart[] = [
      { from: 30, to: 100 },
      { from: 160, to: 500 },
    ];
    expect(restoreSkip(parts, 0, 600)).toEqual([{ from: 30, to: 500 }]);
    expect(restoreSkip(parts, -1, 600)[0]).toEqual({ from: 0, to: 100 });
    expect(restoreSkip(parts, 1, 600)[1]).toEqual({ from: 160, to: 600 });
    // The original is left as it was.
    expect(parts[0].from).toBe(30);
  });

  test("a cut moves onto another copy of the film", () => {
    const moved = shiftCut(
      [
        { from: 0, to: 100 },
        { from: 160, to: 600 },
      ],
      [
        { at: 2, text: "early" },
        { at: 300, text: "middle" },
      ],
      -7,
      590,
    );
    expect(moved.parts).toEqual([
      { from: 0, to: 93 },
      { from: 153, to: 590 },
    ]);
    expect(moved.notes).toEqual([{ at: 293, text: "middle" }]);
  });

  test("notes stay in time order", () => {
    const notes = addNote([{ at: 50, text: "b" }], { at: 10, text: "a" });
    expect(notes.map((note) => note.text)).toEqual(["a", "b"]);
    expect(noteToShow(notes, 9.9, 10.1)?.text).toBe("a");
    expect(noteToShow(notes, 10, 10.2)).toBeNull();
    expect(noteToShow(notes, 0, 100)?.text).toBe("a");
  });
});

describe("playing a cut", () => {
  const parts: CutPart[] = [
    { from: 0, to: 100 },
    { from: 160, to: 500 },
  ];

  test("inside a part nothing happens", () => {
    expect(cutStep(parts, 0, 50, 0.15)).toEqual({ index: 0 });
  });

  test("at the end of a part playback moves to the next one", () => {
    const step = cutStep(parts, 0, 99.9, 0.15);
    expect(step).toMatchObject({ index: 1, seek: 160 });
    // The part still has a tenth of a second to play before the move is due.
    expect(step.wait).toBeCloseTo(0.1, 5);
  });

  test("fast playback reaches for the end sooner", () => {
    expect(cutStep(parts, 0, 99.5, 0.6)).toMatchObject({ index: 1, seek: 160 });
    expect(cutStep(parts, 0, 99.3, 0.6)).toEqual({ index: 0 });
  });

  test("right after the seek the new part is playing, even a hair before its start", () => {
    expect(cutStep(parts, 1, 159.8, 0.15)).toEqual({ index: 1 });
    expect(cutStep(parts, 1, 160.2, 0.15)).toEqual({ index: 1 });
  });

  test("a seek into a removed stretch moves on to the next part", () => {
    expect(cutStep(parts, 0, 130, 0.15)).toEqual({ index: 1, seek: 160 });
  });

  test("a seek into another part simply continues there", () => {
    expect(cutStep(parts, 0, 300, 0.15)).toEqual({ index: 1 });
    expect(cutStep(parts, 1, 20, 0.15)).toEqual({ index: 0 });
  });

  test("the cut ends after its last part, and past everything", () => {
    expect(cutStep(parts, 1, 499.95, 0.15)).toMatchObject({ index: 1, end: true });
    expect(cutStep(parts, 1, 550, 0.15)).toEqual({ index: 1, end: true });
    expect(cutStep([], 0, 10, 0.15)).toEqual({ index: 0, end: true });
  });

  test("parts that touch run straight on without a seek", () => {
    const touching: CutPart[] = [
      { from: 0, to: 100 },
      { from: 100, to: 200 },
    ];
    expect(cutStep(touching, 0, 99.9, 0.15)).toEqual({ index: 1 });
  });

  test("a reordered cut plays its parts in the listed order", () => {
    const reordered: CutPart[] = [
      { from: 300, to: 400 },
      { from: 0, to: 100 },
      { from: 200, to: 250 },
    ];
    expect(cutStep(reordered, 0, 399.9, 0.15)).toMatchObject({ index: 1, seek: 0 });
    expect(cutStep(reordered, 1, 99.9, 0.15)).toMatchObject({ index: 2, seek: 200 });
    expect(cutStep(reordered, 2, 249.9, 0.15)).toMatchObject({ index: 2, end: true });
  });

  test("a stretch used twice keeps the part that is playing", () => {
    const twice: CutPart[] = [
      { from: 0, to: 100 },
      { from: 50, to: 150 },
    ];
    expect(cutStep(twice, 1, 70, 0.15)).toEqual({ index: 1 });
    expect(cutStep(twice, 0, 70, 0.15)).toEqual({ index: 0 });
    expect(cutStep(twice, 0, 99.9, 0.15)).toMatchObject({ index: 1, seek: 50 });
  });
});
