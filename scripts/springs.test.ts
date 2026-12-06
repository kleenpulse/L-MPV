// Aura's springs (src/components/motion/springs.ts), their CSS copies
// (src/styles/aura/springs.css), the press physics' maths and the spring
// added to upstream's surface motion.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rubberBand, spring, springAt, springEasing, SPRINGS, springTime, stepSpring } from "../src/components/motion/springs";
import { pullOffset, pullReach, pullScale } from "../src/components/motion/pressPhysics";
import { auraSurfacePose, auraSurfaceSeconds, auraSurfaceTransition } from "../src/components/motion/auraSurfaceMotion";
import { surfacePose, surfaceTransition } from "../src/components/motion/motionPresets";

function run(params: { omega: number; zeta: number }, target: number, dt = 1 / 60, frames = 600) {
  const s = spring();
  let peak = 0;
  let settledAt = -1;
  for (let i = 0; i < frames; i++) {
    const moving = stepSpring(s, target, params, dt);
    peak = Math.max(peak, s.x);
    if (!moving && settledAt < 0) settledAt = i;
  }
  return { s, peak, settledAt };
}

describe("stepSpring", () => {
  test("comes to rest exactly on its target", () => {
    for (const params of Object.values(SPRINGS)) {
      const { s, settledAt } = run(params, 10);
      expect(settledAt).toBeGreaterThan(0);
      expect(s.x).toBe(10);
      expect(s.v).toBe(0);
    }
  });

  test("an underdamped spring overshoots, a critically damped one never does", () => {
    expect(run(SPRINGS.release, 1).peak).toBeGreaterThan(1.05);
    expect(run(SPRINGS.follow, 1).peak).toBeLessThanOrEqual(1);
  });

  test("stays stable over a long frame", () => {
    const s = spring();
    stepSpring(s, 1, SPRINGS.drag, 0.5);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x - 1)).toBeLessThan(0.01);
  });

  test("agrees with the closed form springEasing samples", () => {
    const params = SPRINGS.pop;
    const s = spring();
    let t = 0;
    for (let i = 0; i < 12; i++) {
      stepSpring(s, 1, params, 1 / 120);
      t += 1 / 120;
    }
    expect(s.x).toBeCloseTo(springAt(params, t), 6);
  });
});

describe("springEasing", () => {
  test("runs from 0 to 1 over the spring's settle time", () => {
    const { time, easing } = springEasing(SPRINGS.pop);
    const points = easing.slice("linear(".length, -1).split(", ").map(Number);
    expect(points).toHaveLength(25);
    expect(points[0]).toBe(0);
    expect(points.at(-1)).toBe(1);
    expect(Math.max(...points)).toBeGreaterThan(1.05);
    expect(time).toBeCloseTo(springTime(SPRINGS.pop), 3);
  });

  test("the CSS copies match the springs they are drawn from", () => {
    const css = readFileSync(join(import.meta.dir, "../src/styles/aura/springs.css"), "utf8");
    for (const name of ["pop", "open"] as const) {
      const { time, easing } = springEasing(SPRINGS[name]);
      expect(css).toContain(`--spring-${name}: ${easing};`);
      expect(css).toContain(`--spring-${name}-time: ${time}s;`);
    }
  });
});

describe("rubberBand", () => {
  test("follows a short pull almost one to one and never reaches its limit", () => {
    expect(rubberBand(1, 10)).toBeGreaterThan(0.5);
    expect(rubberBand(10_000, 10)).toBeLessThan(10);
    expect(rubberBand(-50, 10)).toBe(-rubberBand(50, 10));
    expect(rubberBand(5, 0)).toBe(0);
  });
});

describe("press physics", () => {
  test("small buttons reach further for their size than large ones, capped", () => {
    expect(pullReach(40, 40)).toBeCloseTo(10, 5);
    expect(pullReach(88, 88)).toBeCloseTo(6.52, 2);
    expect(pullReach(400, 40)).toBe(10);
  });

  test("a small button follows from the press point, a large one only past its edge", () => {
    expect(pullOffset(110, 100, 80, 120, true, 10)).toBeGreaterThan(0);
    expect(pullOffset(110, 100, 0, 200, false, 10)).toBe(0);
    expect(pullOffset(230, 100, 0, 200, false, 10)).toBeGreaterThan(0);
    expect(pullOffset(-30, 100, 0, 200, false, 10)).toBeLessThan(0);
  });

  test("a pull stretches along itself and thins across", () => {
    const [x, y] = pullScale({ x: 8, v: 0 }, { x: 0, v: 0 }, 40, 40);
    expect(x).toBeGreaterThan(1);
    expect(y).toBeLessThan(1);
    expect(x).toBeLessThanOrEqual(1.2);
    expect(pullScale({ x: 0, v: 0 }, { x: 0, v: 0 }, 40, 40)).toEqual([1, 1]);
  });
});

describe("surface springs", () => {
  test("under Liquid Glass, surfaces keep upstream's fade exactly", () => {
    for (const phase of ["initial", "visible", "exit"] as const) {
      expect(auraSurfacePose("popover", phase, true, true)).toEqual(surfacePose("popover", phase, true, true));
    }
    expect(auraSurfaceTransition("popover", "enter", true, true)).toEqual(surfaceTransition("popover", "enter", true));
  });

  test("with motion off, nothing changes either", () => {
    expect(auraSurfacePose("dialog", "initial", false)).toEqual(surfacePose("dialog", "initial", false));
    expect(auraSurfaceTransition("dialog", "enter", false)).toEqual(surfaceTransition("dialog", "enter", false));
  });

  test("otherwise a popover grows from smaller on a spring, and fades as before", () => {
    expect(auraSurfacePose("popover", "initial", true)).toMatchObject({ opacity: 0, "--surface-scale": 0.94 });
    expect(auraSurfacePose("popover", "visible", true)).toMatchObject({ opacity: 1, "--surface-scale": 1 });
    expect(auraSurfacePose("dialog", "initial", true)).toMatchObject({ scale: 0.96 });
    const enter = auraSurfaceTransition("popover", "enter", true) as Record<string, unknown>;
    expect(enter.type).toBe("spring");
    expect(enter.opacity).toEqual(surfaceTransition("popover", "enter", true));
    expect(auraSurfaceTransition("popover", "exit", true)).toEqual(surfaceTransition("popover", "exit", true));
    expect(auraSurfaceSeconds("popover", "enter", true)).toBeCloseTo(springTime(SPRINGS.pop), 5);
  });

  test("backdrops only fade", () => {
    expect(auraSurfacePose("backdrop", "initial", true)).toEqual(surfacePose("backdrop", "initial", true));
    expect(auraSurfaceTransition("settingsBackdrop", "enter", true)).toEqual(surfaceTransition("settingsBackdrop", "enter", true));
  });
});
