/**
 * Foresight (under the title): one rounded bar per band, lows first, and
 * behind each a pale ghost of the band's loudest moment in the next half
 * second. A ghost standing taller than its bar is a hit on its way; the bar
 * rises into it as it lands. A small cap marks each bar's recent peak and
 * settles slowly.
 */
import { peakAhead } from "../../../../utils/songAnalysis";
import { ease, mixRgb, rgba, vivid, type Visual, type VisualFrame, type VisualizerDef } from "./types";

/** How far ahead the ghosts look, seconds. */
const GHOST = 0.5;
const GAP = 3;

/** A band's height from its level: the map's quiet parts lifted a little. */
const lift = (value: number) => Math.min(1, value ** 0.85 * 1.3);

function foresight(canvas: HTMLCanvasElement): Visual | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let bars = new Float32Array(0);
  let ghosts = new Float32Array(0);
  let caps = new Float32Array(0);
  let ahead = new Float32Array(0);
  return {
    resize(nextWidth, nextHeight, nextDpr) {
      [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
    },
    draw(frame: VisualFrame) {
      const count = frame.bands.length;
      if (bars.length !== count) [bars, ghosts, caps, ahead] = [0, 0, 0, 0].map(() => new Float32Array(count));
      const { dt, playing, map } = frame;
      if (map && playing) peakAhead(map, frame.t, GHOST, ahead);
      else ahead.fill(0);
      let moving = false;
      for (let band = 0; band < count; band++) {
        const now = playing ? lift(frame.bands[band]) : 0;
        const coming = playing ? lift(ahead[band]) : 0;
        if (frame.reduced) {
          bars[band] = now;
          ghosts[band] = coming;
          caps[band] = now;
        } else {
          bars[band] = ease(bars[band], now, dt, now > bars[band] ? 40 : 9);
          ghosts[band] = ease(ghosts[band], coming, dt, 14);
          caps[band] = bars[band] > caps[band] ? bars[band] : Math.max(0, caps[band] - dt * 0.35);
        }
        if (bars[band] > 0.003 || ghosts[band] > 0.003 || caps[band] > 0.003) moving = true;
      }

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const bar = Math.max(2, (width - GAP * (count - 1)) / count);
      const radius = Math.min(bar / 2, 3);
      const floor = 3;
      const low = vivid(frame.colors.tint, 190);
      const high = vivid(frame.colors.accent, 190);
      for (let band = 0; band < count; band++) {
        const x = band * (bar + GAP);
        const colour = mixRgb(low, high, band / Math.max(1, count - 1));
        const ghost = floor + ghosts[band] * (height - floor);
        context.fillStyle = rgba(colour, 0.2);
        context.beginPath();
        context.roundRect(x, height - ghost, bar, ghost, radius);
        context.fill();
        const tall = floor + bars[band] * (height - floor);
        context.fillStyle = rgba(colour, 0.92);
        context.beginPath();
        context.roundRect(x, height - tall, bar, tall, radius);
        context.fill();
        if (caps[band] > bars[band] + 0.04) {
          context.fillStyle = rgba(mixRgb(colour, [255, 255, 255], 0.5), 0.8);
          context.fillRect(x, height - floor - caps[band] * (height - floor), bar, 2);
        }
      }
      return playing || moving;
    },
    dispose() {},
  };
}

export const FORESIGHT: VisualizerDef = {
  id: "foresight",
  label: { en: "Foresight (sees ahead)", ru: "Предвидение (видит наперёд)" },
  placement: "strip",
  create: foresight,
};
