/**
 * Press physics for Aura's round buttons (the cinema bar, the big centre
 * buttons, the mini card and Float):
 * - hovered, a button swells a few pixels, its width and height on two
 *   springs that bounce out of step, so it wobbles like a drop;
 * - pressed, it squishes, and a held press pulls it a little way after the
 *   pointer through a rubber band, stretching along the pull and thinning
 *   across it;
 * - let go, it swings back like gel.
 *
 * It writes CSS's own `translate` and `scale` properties, which compose with
 * whatever `transform` the button already has, and removes them at rest.
 * One set of listeners on the document serves every button. Never under the
 * Liquid Glass theme: those buttons are not in the list, and the cinema style
 * is not offered there.
 *
 * The pull's numbers are Liquid Glass UI's (MIT, Bilal Abdullah Gürşen,
 * https://github.com/bilalgursen/liquid-glass), which took them from Glass
 * HQ's liquid-glass (MIT).
 */
import { useEffect } from "react";
import { rubberBand, spring, SPRINGS, stepSpring, type Spring } from "./springs";
import { useMotionAllowed } from "./useMotionAllowed";

/** The buttons that move. */
export const PRESSABLE = [
  ".player-controls--cinema .control-btn",
  ".cinema-centre__btn",
  ".mini-card__btn",
  ".float-controls__btn",
].join(", ");

/** Capture, so a handler that stops a press from bubbling (a drag) cannot hide it. */
const LISTEN = { capture: true, passive: true } as const;

/** How much a hovered button grows, px across its whole width and height. */
const SWELL = 2.5;
/** How much a press squishes, as a share of the size. */
const SQUISH = 0.08;

const PULL = {
  /** Up to this long side (px) a button is small: it follows from the point it was pressed. */
  smallUntil: 72,
  smallReach: 4,
  smallReachPerPx: 0.15,
  /** Larger buttons move only once the pointer is past their edge. */
  reach: 3,
  reachPerPx: 0.04,
  reachMax: 10,
  resistance: 0.55,
  stretch: 0.5,
  stretchPerSpeed: 7e-5,
  smallStretchMax: 0.2,
  stretchMax: 0.12,
};

/** How far a held press may pull a button of this size, px. */
export function pullReach(width: number, height: number): number {
  const long = Math.max(width, height);
  return long <= PULL.smallUntil
    ? PULL.smallReach + PULL.smallReachPerPx * long
    : Math.min(PULL.reachMax, PULL.reach + PULL.reachPerPx * long);
}

/**
 * The pull on one axis. Small buttons follow the pointer from where it was
 * pressed; larger ones only by how far the pointer is past their edge.
 */
export function pullOffset(pointer: number, pressedAt: number, start: number, end: number, small: boolean, reach: number): number {
  const offset = small ? pointer - pressedAt : pointer < start ? pointer - start : pointer > end ? pointer - end : 0;
  return rubberBand(offset, reach, PULL.resistance);
}

/**
 * The scale a pull gives: longer along it (by its distance and speed), and
 * thinner across it by the square root of the other axis's stretch.
 */
export function pullScale(
  x: Spring,
  y: Spring,
  width: number,
  height: number,
): [number, number] {
  const max = Math.max(width, height) <= PULL.smallUntil ? PULL.smallStretchMax : PULL.stretchMax;
  const along = (s: Spring, size: number) =>
    Math.min(max, (PULL.stretch * Math.abs(s.x)) / Math.max(1, size) + PULL.stretchPerSpeed * Math.abs(s.v));
  const sx = along(x, width);
  const sy = along(y, height);
  return [(1 + sx) / Math.sqrt(1 + sy), (1 + sy) / Math.sqrt(1 + sx)];
}

type Held = { pointer: number; atX: number; atY: number; px: number; py: number; rect: DOMRect };

type Press = {
  el: HTMLElement;
  width: number;
  height: number;
  hovered: boolean;
  held: Held | null;
  hoverX: Spring;
  hoverY: Spring;
  press: Spring;
  pullX: Spring;
  pullY: Spring;
};

/** Starts press physics on the page. Returns the function that stops it. */
export function installPressPhysics(root: Document = document): () => void {
  const presses = new Map<HTMLElement, Press>();
  let frame = 0;
  let last = 0;

  const pressOf = (el: HTMLElement): Press => {
    let press = presses.get(el);
    if (!press) {
      press = {
        el,
        width: el.offsetWidth,
        height: el.offsetHeight,
        hovered: false,
        held: null,
        hoverX: spring(),
        hoverY: spring(),
        press: spring(),
        pullX: spring(),
        pullY: spring(),
      };
      presses.set(el, press);
    }
    return press;
  };

  const target = (event: Event): HTMLElement | null => {
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(PRESSABLE) : null;
    return el && !(el as HTMLButtonElement).disabled ? el : null;
  };

  const step = (press: Press, dt: number): boolean => {
    const { held, width, height } = press;
    let moving = false;
    moving = stepSpring(press.hoverX, press.hovered ? 1 : 0, SPRINGS.hoverX, dt) || moving;
    moving = stepSpring(press.hoverY, press.hovered ? 1 : 0, SPRINGS.hoverY, dt) || moving;
    moving = stepSpring(press.press, held ? 1 : 0, SPRINGS.press, dt) || moving;
    let toX = 0;
    let toY = 0;
    if (held) {
      const small = Math.max(width, height) <= PULL.smallUntil;
      const reach = pullReach(width, height);
      toX = pullOffset(held.px, held.atX, held.rect.left, held.rect.right, small, reach);
      toY = pullOffset(held.py, held.atY, held.rect.top, held.rect.bottom, small, reach);
    }
    const pull = held ? SPRINGS.follow : SPRINGS.release;
    moving = stepSpring(press.pullX, toX, pull, dt) || moving;
    moving = stepSpring(press.pullY, toY, pull, dt) || moving;

    const squish = 1 - SQUISH * press.press.x;
    const [stretchX, stretchY] = pullScale(press.pullX, press.pullY, width, height);
    const scaleX = squish * (1 + (press.hoverX.x * SWELL) / Math.max(1, width)) * stretchX;
    const scaleY = squish * (1 + (press.hoverY.x * SWELL) / Math.max(1, height)) * stretchY;
    const rest = !moving && !held && !press.hovered;
    if (rest) {
      press.el.style.removeProperty("translate");
      press.el.style.removeProperty("scale");
    } else {
      press.el.style.translate = `${press.pullX.x.toFixed(2)}px ${press.pullY.x.toFixed(2)}px`;
      press.el.style.scale = `${scaleX.toFixed(4)} ${scaleY.toFixed(4)}`;
    }
    if (rest || !press.el.isConnected) presses.delete(press.el);
    return moving || held !== null;
  };

  const tick = (now: number) => {
    const dt = Math.min(1 / 30, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    let moving = false;
    for (const press of [...presses.values()]) moving = step(press, dt) || moving;
    frame = moving ? requestAnimationFrame(tick) : 0;
    if (!moving) last = 0;
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const onOver = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const el = target(event);
    if (!el) return;
    const press = pressOf(el);
    if (!press.hovered) {
      press.hovered = true;
      // Sizes are read when the hover starts, before anything here has scaled the button.
      if (!press.held && press.pullX.x === 0 && press.press.x === 0) {
        press.width = el.offsetWidth;
        press.height = el.offsetHeight;
      }
      wake();
    }
  };
  const onOut = (event: PointerEvent) => {
    const el = target(event);
    if (!el || (event.relatedTarget instanceof Node && el.contains(event.relatedTarget))) return;
    const press = presses.get(el);
    if (press) {
      press.hovered = false;
      wake();
    }
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const el = target(event);
    if (!el) return;
    const press = pressOf(el);
    // The resting box: take back whatever pull is still running, so the rubber band starts from the real edge.
    const rect = el.getBoundingClientRect();
    const box = new DOMRect(rect.left - press.pullX.x, rect.top - press.pullY.x, press.width, press.height);
    press.held = { pointer: event.pointerId, atX: event.clientX, atY: event.clientY, px: event.clientX, py: event.clientY, rect: box };
    wake();
  };
  const onMove = (event: PointerEvent) => {
    for (const press of presses.values()) {
      if (press.held?.pointer === event.pointerId) {
        press.held.px = event.clientX;
        press.held.py = event.clientY;
        wake();
      }
    }
  };
  const onUp = (event: PointerEvent) => {
    for (const press of presses.values()) {
      if (press.held?.pointer === event.pointerId) {
        press.held = null;
        wake();
      }
    }
  };
  const releaseAll = () => {
    for (const press of presses.values()) {
      press.held = null;
      press.hovered = false;
    }
    wake();
  };

  root.addEventListener("pointerover", onOver, LISTEN);
  root.addEventListener("pointerout", onOut, LISTEN);
  root.addEventListener("pointerdown", onDown, LISTEN);
  root.addEventListener("pointermove", onMove, LISTEN);
  root.addEventListener("pointerup", onUp, LISTEN);
  root.addEventListener("pointercancel", onUp, LISTEN);
  window.addEventListener("blur", releaseAll);
  root.documentElement.setAttribute("data-press-physics", "");

  return () => {
    root.removeEventListener("pointerover", onOver, LISTEN);
    root.removeEventListener("pointerout", onOut, LISTEN);
    root.removeEventListener("pointerdown", onDown, LISTEN);
    root.removeEventListener("pointermove", onMove, LISTEN);
    root.removeEventListener("pointerup", onUp, LISTEN);
    root.removeEventListener("pointercancel", onUp, LISTEN);
    window.removeEventListener("blur", releaseAll);
    root.documentElement.removeAttribute("data-press-physics");
    if (frame) cancelAnimationFrame(frame);
    for (const press of presses.values()) {
      press.el.style.removeProperty("translate");
      press.el.style.removeProperty("scale");
    }
    presses.clear();
  };
}

/** Turns press physics on while motion is allowed (not under reduced motion or with animations off). */
export function PressPhysics(): null {
  const allowed = useMotionAllowed();
  useEffect(() => (allowed ? installPressPhysics() : undefined), [allowed]);
  return null;
}
