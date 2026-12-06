/**
 * The shared part of the shader visualizers: one full-view quad, a fragment
 * shader, and named uniforms. Each shader visual keeps its own state and
 * sets its uniforms every frame; `uResolution` is set here.
 */
import type { Visual, VisualFrame } from "./types";

/** Full precision where the GPU has it: noise hashes break into specks at medium. */
export const PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

/** Value noise and fractal noise, five octaves. */
export const NOISE = `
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
`;

const VERTEX = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

export interface Uniforms {
  f1(name: string, value: number): void;
  f3(name: string, a: number, b: number, c: number): void;
}

function compile(gl: WebGLRenderingContext, type: number, source: string, name: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error(`${name} shader:`, gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * A visual drawn by one fragment shader over the whole canvas. `step` sets
 * the frame's uniforms and says whether anything is still moving. Null when
 * WebGL is unavailable or the shader does not build.
 */
export function shaderVisual(
  canvas: HTMLCanvasElement,
  name: string,
  fragment: string,
  step: (frame: VisualFrame, uniforms: Uniforms) => boolean,
): Visual | null {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, premultipliedAlpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX, name);
  const pixels = compile(gl, gl.FRAGMENT_SHADER, fragment, name);
  const program = gl.createProgram();
  if (!vertex || !pixels || !program) return null;
  gl.attachShader(program, vertex);
  gl.attachShader(program, pixels);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(`${name} program:`, gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const locations = new Map<string, WebGLUniformLocation | null>();
  const at = (uniform: string) => {
    if (!locations.has(uniform)) locations.set(uniform, gl.getUniformLocation(program, uniform));
    return locations.get(uniform) ?? null;
  };
  const uniforms: Uniforms = {
    f1: (uniform, value) => gl.uniform1f(at(uniform), value),
    f3: (uniform, a, b, c) => gl.uniform3f(at(uniform), a, b, c),
  };

  return {
    resize(width, height, dpr) {
      const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
      gl.viewport(0, 0, w, h);
      gl.uniform2f(at("uResolution"), w, h);
    },
    draw(frame) {
      const moving = step(frame, uniforms);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return moving;
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(pixels);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

/** A colour as the 0–1 triple a shader takes. */
export const unit = (color: readonly number[]): [number, number, number] => [color[0] / 255, color[1] / 255, color[2] / 255];
