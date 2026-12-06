/**
 * Starfield (behind the view): stars stream out from the middle of the view
 * as if flown through. The song's energy sets the speed, what is about to
 * arrive included, so the field surges into a drop rather than after it;
 * each strong hit adds a kick. Fast stars draw short trails. A pause brings
 * the field to a stop.
 */
import { bandMean, ease, mixRgb, rgba, vivid, type Visual, type VisualFrame, type VisualizerDef } from "./types";

const STARS = 380;
/** Depth units per second: at rest, and the most the music adds. */
const CRUISE = 0.05;
const BOOST = 0.75;
const NEAREST = 0.04;

function starfield(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  const x = new Float32Array(STARS);
  const y = new Float32Array(STARS);
  const z = new Float32Array(STARS);
  const place = (star: number, depth: number) => {
    x[star] = (Math.random() * 2 - 1) * 1.2;
    y[star] = (Math.random() * 2 - 1) * 1.2;
    z[star] = depth;
  };
  for (let star = 0; star < STARS; star++) place(star, NEAREST + Math.random() * (1 - NEAREST));
  let speed = 0;
  let kick = 0;
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      const { dt, playing } = frame;
      const energy = playing ? Math.max(bandMean(frame.bands, 0, 28), bandMean(frame.ahead, 0, 28) * 0.9) : 0;
      if (frame.reduced) {
        speed = 0;
      } else {
        const target = playing ? CRUISE + energy * BOOST : 0;
        speed = ease(speed, target, dt, target > speed ? 6 : 2.4);
        kick = ease(kick, playing ? frame.onset : 0, dt, frame.onset > kick ? 30 : 5);
      }
      const travel = (speed + kick * 0.5) * dt;
      for (let star = 0; star < STARS; star++) {
        z[star] -= travel;
        if (z[star] < NEAREST) place(star, 1);
      }

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const scale = Math.max(width, height) * 0.5;
      const low = vivid(frame.colors.tint, 200);
      const high = vivid(frame.colors.accent, 200);
      const colours = [low, high, mixRgb(low, [255, 255, 255], 0.6)];
      // A trail is a share of the star's own depth, so near and far stars streak alike on screen.
      const trail = Math.min(0.18, (speed + kick * 0.5) * 0.25);
      context.lineCap = "round";
      for (let star = 0; star < STARS; star++) {
        const depth = z[star];
        const sx = cx + (x[star] / depth) * scale;
        const sy = cy + (y[star] / depth) * scale;
        if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) continue;
        const near = 1 - depth;
        const behind = depth * (1 + trail);
        const tx = cx + (x[star] / behind) * scale;
        const ty = cy + (y[star] / behind) * scale;
        context.strokeStyle = rgba(colours[star % 3], 0.2 + near * near * 0.7);
        context.lineWidth = 0.8 + near * near * 2.4;
        context.beginPath();
        context.moveTo(tx, ty);
        context.lineTo(sx + 0.01, sy);
        context.stroke();
      }
      return playing || speed + kick > 0.002;
    },
    dispose() {},
  };
}

export const STARFIELD: VisualizerDef = {
  id: "starfield",
  label: { en: "Starfield", ru: "Звёздное поле" },
  placement: "backdrop",
  create: starfield,
};
