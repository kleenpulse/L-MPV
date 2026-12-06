/**
 * The cinema bar's glass lens: while the scrub line or the volume slider is
 * held, its knob opens into a pill of clear glass that magnifies the line
 * under it and bends it at its rim. The lens follows the knob on a spring,
 * stretches with its speed, and closes back into the knob when let go.
 *
 * It watches the bar from outside (pointer events on its root), so the
 * timeline and the slider stay upstream's. The bending is an SVG filter run
 * by `backdrop-filter`, which sees the page and not the video under it; the
 * line and its marks are the page's own, so that is all the lens needs.
 * Off under reduced motion, where the knob stays as it is.
 */
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { spring, SPRINGS, stepSpring } from "../../motion/springs";
import { useMotionAllowed } from "../../motion/useMotionAllowed";
import { lensMap, lensMapUrl, type LensMap } from "./lensMap";

type Kind = "seek" | "volume";

/** Each lens's size in CSS px, and the knob it opens from. */
const SIZES: Record<Kind, { width: number; height: number; knob: number }> = {
  seek: { width: 64, height: 28, knob: 12 },
  volume: { width: 40, height: 22, knob: 8 },
};

/** A pull that stretches the lens: px/s of travel for each 1% of stretch. */
const STRETCH_PER_SPEED = 0.00035;
const STRETCH_MAX = 0.28;

const filterId = (kind: Kind) => `aura-lens-${kind}`;

/** Where the held knob is now, in client px, or null if it is gone. */
function knobAt(kind: Kind, held: Element): { x: number; y: number } | null {
  if (!held.isConnected) return null;
  if (kind === "seek") {
    const track = held.querySelector(".timeline__track")?.getBoundingClientRect();
    const thumb = held.querySelector(".timeline__thumb")?.getBoundingClientRect();
    if (!track || !thumb) return null;
    return { x: thumb.left + thumb.width / 2, y: track.top + track.height / 2 };
  }
  const input = held as HTMLInputElement;
  const rect = input.getBoundingClientRect();
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const share = max > min ? (Number(input.value) - min) / (max - min) : 0;
  return { x: rect.left + Math.min(1, Math.max(0, share)) * rect.width, y: rect.top + rect.height / 2 };
}

function LensFilter({ kind, map, url }: { kind: Kind; map: LensMap; url: string }) {
  const { width, height } = SIZES[kind];
  // One bend for all three colours. Splitting them (as real glass splits
  // light) would mean adding three passes, and their alpha would add up too,
  // turning the see-through scrim under the lens solid.
  return (
    <filter id={filterId(kind)} x="0" y="0" width={width} height={height} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
      <feImage href={url} x="0" y="0" width={width} height={height} preserveAspectRatio="none" result="map" />
      <feDisplacementMap in="SourceGraphic" in2="map" scale={map.scale} xChannelSelector="R" yChannelSelector="G" result="bent" />
      {/* Glass lifts what is under it a little: slightly brighter, slightly richer. */}
      <feColorMatrix in="bent" type="saturate" values="1.25" result="rich" />
      <feComponentTransfer in="rich">
        <feFuncR type="linear" slope="1.08" />
        <feFuncG type="linear" slope="1.08" />
        <feFuncB type="linear" slope="1.08" />
      </feComponentTransfer>
    </filter>
  );
}

/** The lens for one bar. Mount inside the bar's root, which it positions against. */
export function ScrubLens({ rootRef }: { rootRef: RefObject<HTMLDivElement | null> }) {
  const allowed = useMotionAllowed();
  const seekRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  const maps = useMemo(() => {
    if (!allowed || typeof document === "undefined") return null;
    const density = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    const build = (kind: Kind) => {
      const map = lensMap(SIZES[kind].width, SIZES[kind].height, density);
      return { map, url: lensMapUrl(map) };
    };
    return { seek: build("seek"), volume: build("volume") };
  }, [allowed]);

  useEffect(() => {
    const root = rootRef.current;
    if (!allowed || !root || !maps) return;
    const lenses: Record<Kind, HTMLDivElement | null> = { seek: seekRef.current, volume: volumeRef.current };
    const state = {
      kind: null as Kind | null,
      held: null as Element | null,
      pointer: -1,
      open: spring(),
      x: spring(),
      y: spring(),
      shown: null as Kind | null,
    };
    let frame = 0;
    let last = 0;

    const draw = (dt: number): boolean => {
      const kind = state.shown;
      const lens = kind && lenses[kind];
      if (!kind || !lens) return false;
      const knob = state.held ? knobAt(kind, state.held) : null;
      if (state.held && !knob) state.held = null;
      let moving = stepSpring(state.open, state.held ? 1 : 0, state.held ? SPRINGS.lens : SPRINGS.lensClose, dt);
      if (knob) {
        moving = stepSpring(state.x, knob.x, SPRINGS.drag, dt) || moving;
        moving = stepSpring(state.y, knob.y, SPRINGS.drag, dt) || moving;
      }
      const { width, height, knob: knobSize } = SIZES[kind];
      const open = Math.max(0, state.open.x);
      if (open < 0.02 && !state.held && !moving) {
        lens.style.display = "none";
        root.removeAttribute("data-lens");
        state.shown = null;
        return false;
      }
      const origin = (lens.offsetParent ?? root).getBoundingClientRect();
      const stretch = Math.min(STRETCH_MAX, Math.abs(state.x.v) * STRETCH_PER_SPEED);
      const sx = (knobSize / width + (1 - knobSize / width) * open) * (1 + stretch);
      const sy = (knobSize / height + (1 - knobSize / height) * open) / Math.sqrt(1 + stretch);
      lens.style.display = "block";
      // Kept inside the bar at the line's ends, so it never hangs off the window.
      const left = Math.min(Math.max(state.x.x - origin.left - width / 2, 0), Math.max(0, origin.width - width));
      lens.style.translate = `${left.toFixed(2)}px ${(state.y.x - origin.top - height / 2).toFixed(2)}px`;
      lens.style.scale = `${sx.toFixed(4)} ${sy.toFixed(4)}`;
      lens.style.opacity = String(Math.min(1, open * 1.6));
      return moving || state.held !== null;
    };

    const tick = (now: number) => {
      const dt = Math.min(1 / 30, last ? (now - last) / 1000 : 1 / 60);
      last = now;
      frame = draw(dt) ? requestAnimationFrame(tick) : 0;
      if (!frame) last = 0;
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const seek = event.target.closest(".timeline");
      const volume = event.target.closest(".volume-slider__input");
      const held = seek ?? volume;
      if (!held || !root.contains(held)) return;
      const kind: Kind = seek ? "seek" : "volume";
      if (state.shown && state.shown !== kind && lenses[state.shown]) lenses[state.shown]!.style.display = "none";
      if (state.shown !== kind) {
        // A fresh lens starts closed, right on the knob.
        state.open = spring();
        const knob = knobAt(kind, held);
        state.x = spring(knob?.x ?? event.clientX);
        state.y = spring(knob?.y ?? event.clientY);
      }
      state.kind = kind;
      state.shown = kind;
      state.held = held;
      state.pointer = event.pointerId;
      root.setAttribute("data-lens", kind);
      wake();
    };
    const onMove = (event: PointerEvent) => {
      if (state.held && event.pointerId === state.pointer) wake();
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== state.pointer) return;
      state.held = null;
      wake();
    };
    const onInput = () => {
      if (state.held) wake();
    };

    const listen = { capture: true, passive: true } as const;
    root.addEventListener("pointerdown", onDown, listen);
    window.addEventListener("pointermove", onMove, listen);
    window.addEventListener("pointerup", onUp, listen);
    window.addEventListener("pointercancel", onUp, listen);
    root.addEventListener("input", onInput, listen);
    return () => {
      root.removeEventListener("pointerdown", onDown, listen);
      window.removeEventListener("pointermove", onMove, listen);
      window.removeEventListener("pointerup", onUp, listen);
      window.removeEventListener("pointercancel", onUp, listen);
      root.removeEventListener("input", onInput, listen);
      root.removeAttribute("data-lens");
      if (frame) cancelAnimationFrame(frame);
    };
  }, [allowed, maps, rootRef]);

  if (!allowed || !maps) return null;
  return (
    <>
      <svg className="scrub-lens__defs" aria-hidden="true" focusable="false">
        <LensFilter kind="seek" map={maps.seek.map} url={maps.seek.url} />
        <LensFilter kind="volume" map={maps.volume.map} url={maps.volume.url} />
      </svg>
      {(["seek", "volume"] as const).map((kind) => (
        <div
          key={kind}
          ref={kind === "seek" ? seekRef : volumeRef}
          className={`scrub-lens scrub-lens--${kind}`}
          style={{ width: SIZES[kind].width, height: SIZES[kind].height, backdropFilter: `url(#${filterId(kind)})` }}
          aria-hidden="true"
        />
      ))}
    </>
  );
}
