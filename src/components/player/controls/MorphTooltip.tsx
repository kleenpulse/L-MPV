import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMotionAllowed } from "../../motion/useMotionAllowed";

/**
 * Tooltips for the control bar's buttons, drawn as a morphing pill.
 *
 * The pill and its arrow sit inside an SVG goo filter (blur, then an alpha
 * threshold), which melts them together with soft fillets. On open the pill
 * starts shrunk against the button and travels up, stretching a neck from the
 * arrow until the stem shrinks away and the neck snaps. Moving to a
 * neighbouring button glides the open pill across instead of re-opening it;
 * closing shrinks it back into the point it came from. The label sits outside
 * the filter so text stays crisp.
 *
 * It listens on the document and only answers buttons inside `rootRef`, so the
 * bar's buttons need nothing but their existing `aria-label` (or `data-tip`
 * when the tooltip should say more than the accessible name).
 */

const TRIGGER = "button.control-btn";
/** An open menu in the bar (track list, speed, overflow): tooltips stay out of its way. */
const OPEN_POPOVER = ".track-popover, [role='menu'], [role='dialog']";
const GAP = 8;
const EDGE = 8;
const ARROW_INSET = 12;
/** Bridges the gap between neighbouring buttons so the pill glides. */
const CLOSE_GRACE_MS = 60;
const EXIT_MS = 260;
const SWAP_MS = 200;

type Phase = "starting" | "open" | "ending";

interface Placement {
  left: number;
  top: number;
  width: number;
  height: number;
  arrowX: number;
}

interface TipState {
  target: HTMLElement;
  label: string;
  placement: Placement;
  phase: Phase;
  glide: boolean;
  /** Changes on every fresh open, so a new pill never glides from an old spot. */
  openKey: number;
  /** Changes on every label swap while open. */
  labelKey: number;
  labelStarting: boolean;
  previous: { label: string; key: number; width: number } | null;
}

function labelOf(el: HTMLElement): string {
  return (el.dataset.tip ?? el.getAttribute("aria-label") ?? "").trim();
}

function findTrigger(root: HTMLElement | null, node: EventTarget | null): HTMLElement | null {
  if (!root || !(node instanceof Element)) return null;
  const el = node.closest<HTMLElement>(TRIGGER);
  if (!el || !root.contains(el)) return null;
  if (el.closest(OPEN_POPOVER) || root.querySelector(OPEN_POPOVER)) return null;
  if (el.getAttribute("aria-expanded") === "true") return null;
  return labelOf(el) ? el : null;
}

function afterNextPaint(run: () => void): () => void {
  let second = 0;
  const first = requestAnimationFrame(() => {
    second = requestAnimationFrame(run);
  });
  return () => {
    cancelAnimationFrame(first);
    cancelAnimationFrame(second);
  };
}

export function MorphTooltip({
  rootRef,
  enabled = true,
}: {
  rootRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
}) {
  const motionAllowed = useMotionAllowed();
  const motionRef = useRef(motionAllowed);
  motionRef.current = motionAllowed;
  // useId output isn't a valid url(#…) fragment as-is.
  const filterId = `morph-tip-goo-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const [tip, setTip] = useState<TipState | null>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const currentRef = useRef<HTMLElement | null>(null);
  const suppressedRef = useRef<HTMLElement | null>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const exitTimer = useRef<number | undefined>(undefined);

  const place = useCallback((el: HTMLElement, label: string): Placement | null => {
    const measure = measureRef.current;
    if (!measure) return null;
    measure.textContent = label;
    const box = measure.getBoundingClientRect();
    const width = Math.ceil(box.width);
    const height = Math.ceil(box.height);
    const trigger = el.getBoundingClientRect();
    const centre = trigger.left + trigger.width / 2;
    const left = Math.round(
      Math.max(EDGE, Math.min(centre - width / 2, window.innerWidth - EDGE - width)),
    );
    const top = Math.round(trigger.top - GAP - height);
    const arrowX = Math.max(ARROW_INSET, Math.min(centre - left, width - ARROW_INSET));
    return { left, top, width, height, arrowX };
  }, []);

  const show = useCallback(
    (el: HTMLElement) => {
      window.clearTimeout(closeTimer.current);
      window.clearTimeout(exitTimer.current);
      const label = labelOf(el);
      const placement = label ? place(el, label) : null;
      if (!placement) return;
      currentRef.current = el;
      const instant = !motionRef.current;
      setTip((prev) => {
        if (prev && prev.phase !== "ending") {
          if (prev.label === label) return { ...prev, target: el, placement, glide: true };
          return {
            ...prev,
            target: el,
            label,
            placement,
            glide: true,
            labelKey: prev.labelKey + 1,
            labelStarting: !instant,
            previous: instant
              ? null
              : { label: prev.label, key: prev.labelKey, width: prev.placement.width },
          };
        }
        return {
          target: el,
          label,
          placement,
          phase: instant ? "open" : "starting",
          glide: false,
          openKey: (prev?.openKey ?? 0) + 1,
          labelKey: 0,
          labelStarting: false,
          previous: null,
        };
      });
    },
    [place],
  );

  const hide = useCallback((grace: boolean) => {
    window.clearTimeout(closeTimer.current);
    const finish = () => {
      currentRef.current = null;
      window.clearTimeout(exitTimer.current);
      if (!motionRef.current) {
        setTip(null);
        return;
      }
      setTip((prev) => (prev ? { ...prev, phase: "ending" } : prev));
      exitTimer.current = window.setTimeout(() => setTip(null), EXIT_MS);
    };
    if (grace) closeTimer.current = window.setTimeout(finish, CLOSE_GRACE_MS);
    else finish();
  }, []);

  useEffect(() => {
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = findTrigger(rootRef.current, e.target);
      const current = currentRef.current;
      if (!el) {
        // Covers a button that vanished under the pointer: no pointerout came.
        if (current && !(e.target instanceof Node && current.contains(e.target))) hide(true);
        return;
      }
      if (el === suppressedRef.current) return;
      if (el === current) {
        window.clearTimeout(closeTimer.current);
        return;
      }
      show(el);
    };
    const onOut = (e: PointerEvent) => {
      const leaves = (el: HTMLElement | null) =>
        el !== null &&
        e.target instanceof Node &&
        el.contains(e.target) &&
        !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget));
      if (leaves(suppressedRef.current)) suppressedRef.current = null;
      if (leaves(currentRef.current)) hide(true);
    };
    const onDown = (e: PointerEvent) => {
      const current = currentRef.current;
      if (!current) return;
      if (e.target instanceof Node && current.contains(e.target)) suppressedRef.current = current;
      hide(false);
    };
    const onFocusIn = (e: FocusEvent) => {
      const el = findTrigger(rootRef.current, e.target);
      if (el && el.matches(":focus-visible")) show(el);
    };
    const onFocusOut = (e: FocusEvent) => {
      if (e.target === currentRef.current) hide(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && currentRef.current) hide(false);
    };
    const onDismiss = () => {
      if (currentRef.current) hide(false);
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("blur", onDismiss);
    return () => {
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("blur", onDismiss);
      window.clearTimeout(closeTimer.current);
      window.clearTimeout(exitTimer.current);
    };
  }, [rootRef, show, hide]);

  useEffect(() => {
    if (!enabled && currentRef.current) hide(false);
  }, [enabled, hide]);

  // A label that changes while shown (play becomes pause) is swapped in place.
  const target = tip?.target;
  useEffect(() => {
    if (!target) return;
    const observer = new MutationObserver(() => {
      if (currentRef.current === target && target.isConnected) show(target);
    });
    observer.observe(target, { attributes: true, attributeFilter: ["aria-label", "data-tip"] });
    return () => observer.disconnect();
  }, [target, show]);

  const starting = tip?.phase === "starting";
  const openKey = tip?.openKey;
  useEffect(() => {
    if (!starting) return;
    return afterNextPaint(() =>
      setTip((prev) => (prev?.phase === "starting" ? { ...prev, phase: "open" } : prev)),
    );
  }, [starting, openKey]);

  const labelStarting = tip?.labelStarting ?? false;
  const labelKey = tip?.labelKey;
  useEffect(() => {
    if (!labelStarting) return;
    return afterNextPaint(() =>
      setTip((prev) => (prev && prev.labelKey === labelKey ? { ...prev, labelStarting: false } : prev)),
    );
  }, [labelStarting, labelKey]);

  const previousKey = tip?.previous?.key;
  useEffect(() => {
    if (previousKey === undefined) return;
    const timer = window.setTimeout(
      () =>
        setTip((prev) => (prev && prev.previous?.key === previousKey ? { ...prev, previous: null } : prev)),
      SWAP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [previousKey]);

  const p = tip?.placement;
  return createPortal(
    <>
      <span ref={measureRef} className="morph-tip__label morph-tip__measure" aria-hidden="true" />
      {tip && p && (
        <div
          key={tip.openKey}
          className="morph-tip"
          role="tooltip"
          data-starting={tip.phase === "starting" || undefined}
          data-ending={tip.phase === "ending" || undefined}
          data-glide={tip.glide || undefined}
          data-instant={!motionAllowed || undefined}
          style={
            {
              left: p.left,
              top: p.top,
              width: p.width,
              height: p.height,
              "--gap": `${GAP}px`,
              "--arrow-x": `${p.arrowX}px`,
              "--transform-origin": `${p.arrowX}px ${p.height + GAP}px`,
            } as React.CSSProperties
          }
        >
          <svg aria-hidden="true" width="0" height="0" className="morph-tip__defs">
            <filter id={filterId} x="-20%" y="-50%" width="140%" height="200%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="4" />
              <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7" />
            </filter>
          </svg>
          <span aria-hidden="true" className="morph-tip__goo" style={{ filter: `url(#${filterId})` }}>
            <span className="morph-tip__body" />
            <span className="morph-tip__frame">
              <span className="morph-tip__arrow">
                <span className="morph-tip__stem" />
              </span>
            </span>
          </span>
          <span className="morph-tip__viewport">
            <span
              key={tip.labelKey}
              className="morph-tip__label"
              data-current=""
              data-starting={tip.labelStarting || undefined}
            >
              {tip.label}
            </span>
            {tip.previous && (
              <span
                key={tip.previous.key}
                className="morph-tip__label"
                data-previous=""
                data-ending=""
                aria-hidden="true"
                style={{ width: tip.previous.width } as React.CSSProperties}
              >
                {tip.previous.label}
              </span>
            )}
          </span>
        </div>
      )}
    </>,
    document.body,
  );
}
