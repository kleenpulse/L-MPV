/**
 * Aurora: a WebGL shader behind the whole view. Three curtains of light, one
 * each for the lows, the mids and the highs, drift on noise; each band's
 * level raises its curtain and widens it, and new sound (an onset) brightens
 * the floor. The curtains take the song's art tint and the player's accent,
 * and fade out toward the top where the song's name sits.
 *
 * The canvas is drawn on black and blended with `screen`, so black adds
 * nothing and the tinted field beneath shows through.
 */
import { NOISE, PRECISION, shaderVisual, unit } from "./gl";
import { bandMean, ease, vivid, type Visual, type VisualizerDef } from "./types";

const FRAGMENT = `${PRECISION}
uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uLevels;
uniform float uOnset;
uniform vec3 uTint;
uniform vec3 uAccent;
${NOISE}
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float across = uv.x * uResolution.x / uResolution.y;
  vec3 color = vec3(0.0);
  for (int curtain = 0; curtain < 3; curtain++) {
    float index = float(curtain);
    float level = curtain == 0 ? uLevels.x : (curtain == 1 ? uLevels.y : uLevels.z);
    float drift = fbm(vec2(across * 1.3 + index * 3.1 + uTime * (0.04 + 0.025 * index), uTime * 0.07 + index));
    float centre = 0.16 + 0.13 * index + (drift - 0.5) * 0.32 + level * 0.1;
    float width = 0.04 + 0.09 * level + 0.03 * drift;
    float distance = uv.y - centre;
    // Soft below the curtain's edge, a longer fall of light above it.
    float body = exp(-(distance * distance) / (width * width * (distance > 0.0 ? 3.0 : 0.6)));
    float rays = 0.55 + 0.45 * fbm(vec2(across * 8.0 + index * 7.0, uTime * 0.25));
    vec3 hue = mix(uTint, uAccent, index * 0.45);
    color += hue * body * rays * (0.22 + 0.95 * level);
  }
  color += uAccent * uOnset * 0.16 * smoothstep(0.55, 0.0, uv.y);
  color *= smoothstep(0.95, 0.3, uv.y);
  gl_FragColor = vec4(color, 1.0);
}
`;

function aurora(canvas: HTMLCanvasElement): Visual | null {
  const state = { time: 0, low: 0, mid: 0, high: 0, onset: 0 };
  return shaderVisual(canvas, "Aurora", FRAGMENT, (frame, uniforms) => {
    const { dt, playing } = frame;
    const reach = (from: number, to: number) => (playing ? Math.max(bandMean(frame.bands, from, to), bandMean(frame.ahead, from, to) * 0.85) : 0);
    const targets = [reach(0, 7), reach(7, 19), reach(19, 31)];
    if (frame.reduced) {
      [state.low, state.mid, state.high] = playing ? [0.5, 0.4, 0.3] : [0.15, 0.1, 0.05];
    } else {
      state.low = ease(state.low, targets[0], dt, targets[0] > state.low ? 10 : 2.2);
      state.mid = ease(state.mid, targets[1], dt, targets[1] > state.mid ? 10 : 2.6);
      state.high = ease(state.high, targets[2], dt, targets[2] > state.high ? 12 : 3);
      state.onset = ease(state.onset, playing ? frame.onset : 0, dt, frame.onset > state.onset ? 30 : 4);
      if (playing) state.time += dt * (0.6 + state.low * 0.8);
    }
    uniforms.f1("uTime", state.time);
    uniforms.f3("uLevels", state.low, state.mid, state.high);
    uniforms.f1("uOnset", state.onset);
    uniforms.f3("uTint", ...unit(vivid(frame.colors.tint, 200)));
    uniforms.f3("uAccent", ...unit(vivid(frame.colors.accent, 200)));
    return playing || state.low + state.mid + state.high + state.onset > 0.01;
  });
}

export const AURORA: VisualizerDef = {
  id: "aurora",
  label: { en: "Aurora (WebGL)", ru: "Сияние (WebGL)" },
  placement: "backdrop",
  className: "np-visual--screen",
  create: aurora,
};
