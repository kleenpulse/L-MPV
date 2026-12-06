// The scrub lens's displacement map (src/components/player/lens/lensMap.ts).
import { describe, expect, test } from "bun:test";
import { lensMap, LENS_DEFAULTS, pillDistance } from "../src/components/player/lens/lensMap";

const at = (map: ReturnType<typeof lensMap>, x: number, y: number) => {
  const i = (y * map.width + x) * 4;
  return { r: map.data[i], g: map.data[i + 1], a: map.data[i + 3] };
};
/** The shift a pixel's colour stands for, in CSS px, as feDisplacementMap reads it. */
const shift = (value: number, scale: number) => scale * (value / 255 - 0.5);

describe("pillDistance", () => {
  test("is negative inside, zero on the rim, positive outside", () => {
    expect(pillDistance(0, 0, 32, 14).d).toBe(-14);
    expect(pillDistance(0, 14, 32, 14).d).toBeCloseTo(0, 9);
    expect(pillDistance(40, 0, 32, 14).d).toBeCloseTo(8, 9);
  });

  test("points outward from the round ends", () => {
    const right = pillDistance(30, 0, 32, 14);
    expect(right.nx).toBeCloseTo(1, 9);
    const top = pillDistance(0, -10, 32, 14);
    expect(top.ny).toBe(-1);
  });
});

describe("lensMap", () => {
  const map = lensMap(64, 28, 1);

  test("is the lens's size at the given density, fully opaque", () => {
    expect(lensMap(64, 28, 2).width).toBe(128);
    expect(map.height).toBe(28);
    expect(at(map, 5, 5).a).toBe(255);
  });

  test("leaves everything outside the pill where it is", () => {
    const corner = at(map, 0, 0);
    expect(corner.r).toBe(128);
    expect(corner.g).toBe(128);
  });

  test("magnifies: right of the middle shows a point further left, below shows above", () => {
    const right = at(map, 44, 14);
    expect(shift(right.r, map.scale)).toBeLessThan(0);
    const expected = -(44.5 - 32) * (1 - 1 / LENS_DEFAULTS.magnify);
    expect(shift(right.r, map.scale)).toBeCloseTo(expected, 0);
    expect(shift(at(map, 32, 20).g, map.scale)).toBeLessThan(0);
  });

  test("bends harder at the rim than the magnify alone", () => {
    const nearTop = at(map, 32, 1);
    const magnifyOnly = -(1.5 - 14) * (1 - 1 / LENS_DEFAULTS.magnify);
    expect(shift(nearTop.g, map.scale)).toBeGreaterThan(magnifyOnly + 1);
  });

  test("no shift needs more than the map can say", () => {
    for (let i = 0; i < map.data.length; i += 4) {
      expect(map.data[i]).toBeGreaterThanOrEqual(1);
      expect(map.data[i]).toBeLessThanOrEqual(255);
    }
  });
});
