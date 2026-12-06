/**
 * Aura's surfaces open on a spring: they grow from a little smaller and land
 * with a small overshoot, instead of a fixed-length fade. Upstream's poses and
 * fades stay as they are and are only extended here.
 *
 * Not under the Liquid Glass theme: there mpv draws the glass at each
 * surface's box, so the surfaces only fade (upstream's `fadeOnly`) and their
 * boxes never move or change size.
 */
import type { Transition } from "motion/react";
import { motionPresets, surfacePose, surfaceTransition, type MotionSurfaceKind } from "./motionPresets";
import { SPRINGS, springTime, type SpringParams } from "./springs";

type Sprung = { spring: SpringParams; from: number; exitTo: number };

/** Each kind's spring, the scale it opens from, and the scale it leaves toward. Backdrops only fade. */
const SPRUNG: Partial<Record<MotionSurfaceKind, Sprung>> = {
  popover: { spring: SPRINGS.pop, from: 0.94, exitTo: 0.97 },
  panel: { spring: SPRINGS.open, from: 0.97, exitTo: 0.985 },
  dialog: { spring: SPRINGS.open, from: 0.96, exitTo: 0.98 },
  settingsDialog: { spring: SPRINGS.open, from: 0.97, exitTo: 0.985 },
  sidebar: { spring: SPRINGS.open, from: 1, exitTo: 1 },
};

function sprung(kind: MotionSurfaceKind, allowed: boolean, fadeOnly: boolean): Sprung | undefined {
  return allowed && !fadeOnly ? SPRUNG[kind] : undefined;
}

/** Upstream's pose, plus the scale the spring moves. */
export function auraSurfacePose(
  kind: MotionSurfaceKind,
  phase: "initial" | "visible" | "exit",
  allowed: boolean,
  fadeOnly = false,
) {
  const pose = surfacePose(kind, phase, allowed, fadeOnly);
  const motion = sprung(kind, allowed, fadeOnly);
  if (!motion || motion.from === 1) return pose;
  const scale = phase === "visible" ? 1 : phase === "initial" ? motion.from : motion.exitTo;
  // Motion owns the dialog's transform already (`y`); the others move through
  // CSS's own `translate` and `scale`, which compose with their anchoring.
  // A number, not a string: Motion only eases a unitless custom property given as one.
  return kind === "dialog" ? { ...pose, scale } : { ...pose, "--surface-scale": scale };
}

/**
 * Opening runs on the spring; opacity and colour keep upstream's fade, so
 * nothing ever shows more than fully. Closing keeps upstream's quick ease-in.
 */
export function auraSurfaceTransition(
  kind: MotionSurfaceKind,
  phase: "enter" | "exit",
  motionAllowed: boolean,
  fadeOnly = false,
): Transition {
  const fade = surfaceTransition(kind, phase, motionAllowed);
  const motion = sprung(kind, motionAllowed, fadeOnly);
  if (!motion || phase === "exit") return fade;
  const { omega, zeta } = motion.spring;
  return {
    type: "spring",
    stiffness: omega * omega,
    damping: 2 * zeta * omega,
    mass: 1,
    restDelta: 0.0005,
    opacity: fade,
    backgroundColor: fade,
  };
}

/** How long the move takes, in seconds. */
export function auraSurfaceSeconds(kind: MotionSurfaceKind, phase: "enter" | "exit", allowed: boolean, fadeOnly = false): number {
  const motion = sprung(kind, allowed, fadeOnly);
  return motion && phase === "enter" ? springTime(motion.spring) : motionPresets[kind][phase];
}
