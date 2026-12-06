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
import { bandMean, ease, vivid, type Visual, type VisualFrame, type VisualizerDef } from "./types";

const VERTEX = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

const FRAGMENT = `
// The noise hash needs full precision: at medium it breaks into bright specks.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uLevels;
uniform float uOnset;
uniform vec3 uTint;
uniform vec3 uAccent;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amount = 0.5;
  for (int octave = 0; octave < 5; octave++) {
    value += amount * noise(p);
    p *= 2.02;
    amount *= 0.5;
  }
  return value;
}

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

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error("Aurora shader:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function aurora(canvas: HTMLCanvasElement): Visual | null {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("Aurora program:", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    resolution: at("uResolution"),
    time: at("uTime"),
    levels: at("uLevels"),
    onset: at("uOnset"),
    tint: at("uTint"),
    accent: at("uAccent"),
  };
  const state = { time: 0, low: 0, mid: 0, high: 0, onset: 0 };

  return {
    resize(width, height, dpr) {
      gl.viewport(0, 0, Math.round(width * dpr), Math.round(height * dpr));
      gl.uniform2f(uniforms.resolution, Math.round(width * dpr), Math.round(height * dpr));
    },
    draw(frame: VisualFrame) {
      const { dt, playing } = frame;
      const reach = (band: [number, number]) => (playing ? Math.max(bandMean(frame.bands, ...band), bandMean(frame.ahead, ...band) * 0.85) : 0);
      const targets = [reach([0, 7]), reach([7, 19]), reach([19, 31])];
      if (frame.reduced) {
        [state.low, state.mid, state.high] = playing ? [0.5, 0.4, 0.3] : [0.15, 0.1, 0.05];
      } else {
        state.low = ease(state.low, targets[0], dt, targets[0] > state.low ? 10 : 2.2);
        state.mid = ease(state.mid, targets[1], dt, targets[1] > state.mid ? 10 : 2.6);
        state.high = ease(state.high, targets[2], dt, targets[2] > state.high ? 12 : 3);
        state.onset = ease(state.onset, playing ? frame.onset : 0, dt, frame.onset > state.onset ? 30 : 4);
        if (playing) state.time += dt * (0.6 + state.low * 0.8);
      }
      const tint = vivid(frame.colors.tint, 200).map((value) => value / 255);
      const accent = vivid(frame.colors.accent, 200).map((value) => value / 255);
      gl.uniform1f(uniforms.time, state.time);
      gl.uniform3f(uniforms.levels, state.low, state.mid, state.high);
      gl.uniform1f(uniforms.onset, state.onset);
      gl.uniform3f(uniforms.tint, tint[0], tint[1], tint[2]);
      gl.uniform3f(uniforms.accent, accent[0], accent[1], accent[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return playing || state.low + state.mid + state.high + state.onset > 0.01;
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

export const AURORA: VisualizerDef = {
  id: "aurora",
  label: { en: "Aurora (WebGL)", ru: "Сияние (WebGL)" },
  placement: "backdrop",
  className: "np-visual--screen",
  create: aurora,
};
