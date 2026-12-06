/**
 * The control bar visualizer's nine styles, fed from the song's map instead
 * of what the speakers play. The map's bands are measured the way the control
 * bar measures them, and smoothed the same way here, so each style looks as
 * it does there, only on time and at any volume.
 */
import {
  VISUALIZER_BANDS_COUNT,
  VISUALIZER_MODES,
  createInitialAnimState,
  getVisualizerConfig,
  renderVisualizerFrame,
  type VisualizerMode,
} from "../../visualizer";
import type { Visual, VisualFrame, VisualizerDef } from "./types";

const NAMES: Record<VisualizerMode, { en: string; ru: string }> = {
  waveform: { en: "Waveform", ru: "Волна" },
  spectrum: { en: "Spectrum", ru: "Спектр" },
  bars: { en: "Rhythm bars", ru: "Ритм-столбики" },
  matrix: { en: "LED matrix", ru: "LED-матрица" },
  ribbon: { en: "Liquid ribbon", ru: "Жидкая лента" },
  particles: { en: "Star dust", ru: "Звёздная пыль" },
  circular: { en: "Radial radar", ru: "Радар" },
  blob: { en: "Plasma sphere", ru: "Плазменная сфера" },
  strings: { en: "String resonance", ru: "Резонанс струн" },
};

function classic(mode: VisualizerMode) {
  return (canvas: HTMLCanvasElement): Visual | null => {
    const context = canvas.getContext("2d");
    if (!context) return null;
    let width = 0;
    let height = 0;
    let dpr = 1;
    const state = createInitialAnimState();
    const smooth = new Array<number>(VISUALIZER_BANDS_COUNT).fill(0);
    const scaled = new Array<number>(VISUALIZER_BANDS_COUNT).fill(0);
    return {
      resize(nextWidth, nextHeight, nextDpr) {
        [width, height, dpr] = [nextWidth, nextHeight, nextDpr];
      },
      draw(frame: VisualFrame) {
        for (let band = 0; band < VISUALIZER_BANDS_COUNT; band++) {
          const value = frame.playing ? (frame.bands[band] ?? 0) : 0;
          // The control bar's attack and release.
          smooth[band] = value > smooth[band] ? smooth[band] * 0.15 + value * 0.85 : smooth[band] * 0.82;
          scaled[band] = smooth[band] > 0 ? Math.min(1, smooth[band] ** 0.85 * 1.6) : 0;
        }
        const config = { ...getVisualizerConfig(), enabled: true, mode };
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, width, height);
        renderVisualizerFrame(context, width, height, config, state, scaled, frame.reduced ? 0 : frame.dt, {
          isAudible: frame.playing,
          isPaused: !frame.playing,
        });
        return frame.playing || state.currentAmp > 0.004 || smooth.some((value) => value > 0.002);
      },
      dispose() {},
    };
  };
}

export const CLASSIC: VisualizerDef[] = VISUALIZER_MODES.map((mode) => ({
  id: `classic-${mode}`,
  label: NAMES[mode],
  placement: "strip" as const,
  create: classic(mode),
}));
