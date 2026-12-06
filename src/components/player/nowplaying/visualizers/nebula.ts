/**
 * Nebula: a WebGL shader behind the whole view. A cloud of the art's colour
 * folded through itself (noise warped by noise). The bass deepens the fold,
 * the overall level brightens the cloud, the highs thread it with the
 * accent, and each new hit flares its core. It drifts slowly on its own.
 *
 * It is soft by nature, so it is drawn at half resolution and scaled up.
 * Blended with `screen`, like Aurora.
 */
import { NOISE, PRECISION, shaderVisual, unit } from "./gl";
import { bandMean, ease, vivid, type Visual, type VisualizerDef } from "./types";

const FRAGMENT = `${PRECISION}
uniform vec2 uResolution;
uniform float uTime;
uniform float uWarp;
uniform float uEnergy;
uniform float uHigh;
uniform float uOnset;
uniform vec3 uTint;
uniform vec3 uAccent;
${NOISE}
void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y * 1.6;
  vec2 q = vec2(fbm(p + vec2(0.0, uTime * 0.05)), fbm(p + vec2(5.2, 1.3) - uTime * 0.03));
  vec2 r = vec2(fbm(p + uWarp * 4.0 * q + vec2(1.7, 9.2) + uTime * 0.07), fbm(p + uWarp * 4.0 * q + vec2(8.3, 2.8)));
  float cloud = fbm(p + 3.0 * r);
  vec3 color = uTint * smoothstep(0.25, 0.95, cloud * cloud * 1.8);
  color = mix(color, uAccent, clamp(length(r - 0.5) * uHigh * 1.4, 0.0, 0.7) * cloud);
  // The core: where the fold runs deepest, a hit flares.
  color += mix(uTint, vec3(1.0), 0.4) * pow(cloud, 4.0) * uOnset * 1.2;
  color *= 0.22 + 0.85 * uEnergy;
  // Quieter where the text sits (the upper right) and at the far edges.
  color *= 1.0 - 0.45 * smoothstep(0.35, 0.95, uv.y) * smoothstep(0.3, 0.8, uv.x);
  color *= smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.4, 1.0)));
  gl_FragColor = vec4(color, 1.0);
}
`;

function nebula(canvas: HTMLCanvasElement): Visual | null {
  const state = { time: 0, warp: 0, energy: 0, high: 0, onset: 0 };
  return shaderVisual(canvas, "Nebula", FRAGMENT, (frame, uniforms) => {
    const { dt, playing } = frame;
    const reach = (from: number, to: number) => (playing ? Math.max(bandMean(frame.bands, from, to), bandMean(frame.ahead, from, to) * 0.85) : 0);
    const bass = reach(0, 7);
    const energy = reach(0, 28);
    const high = reach(19, 31);
    if (frame.reduced) {
      [state.warp, state.energy, state.high] = playing ? [0.45, 0.5, 0.3] : [0.3, 0.2, 0.1];
    } else {
      state.warp = ease(state.warp, bass, dt, bass > state.warp ? 6 : 1.6);
      state.energy = ease(state.energy, energy, dt, energy > state.energy ? 8 : 2);
      state.high = ease(state.high, high, dt, high > state.high ? 10 : 2.5);
      state.onset = ease(state.onset, playing ? frame.onset : 0, dt, frame.onset > state.onset ? 28 : 3.5);
      if (playing) state.time += dt * (0.5 + state.energy * 0.9);
    }
    uniforms.f1("uTime", state.time);
    uniforms.f1("uWarp", 0.35 + state.warp * 0.9);
    uniforms.f1("uEnergy", state.energy);
    uniforms.f1("uHigh", state.high);
    uniforms.f1("uOnset", state.onset);
    uniforms.f3("uTint", ...unit(vivid(frame.colors.tint, 210)));
    uniforms.f3("uAccent", ...unit(vivid(frame.colors.accent, 210)));
    return playing || state.energy + state.onset > 0.01;
  });
}

export const NEBULA: VisualizerDef = {
  id: "nebula",
  label: { en: "Nebula (WebGL)", ru: "Туманность (WebGL)" },
  placement: "backdrop",
  className: "np-visual--screen",
  resolution: 0.5,
  create: nebula,
};
