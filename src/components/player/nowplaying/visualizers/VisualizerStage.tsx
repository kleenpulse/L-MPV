/**
 * Runs the visualizer chosen for one place in Now Playing. Each frame it
 * reads the song's map at the playhead (a clock that runs smoothly between
 * the player's reports) and a moment ahead, and hands that to the visual.
 * The loop rests once the visual has settled on a pause, while the window
 * is hidden, and off screen.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPlayClock } from "../../../../utils/playClock";
import { onsetAt, peakAhead, sampleMap, type SongMap } from "../../../../utils/songAnalysis";
import { AHEAD, type Placement, type Rgb, type Visual, type VisualFrame } from "./types";
import { useVisualChoice } from ".";

const BANDS = 32;

/** The accent as RGB, read through the canvas so any CSS colour form works. */
function accentRgb(element: Element): Rgb {
  const probe = document.createElement("canvas").getContext("2d");
  const value = getComputedStyle(element).getPropertyValue("--accent").trim();
  if (!probe || !value) return [232, 194, 106];
  probe.fillStyle = "#e8c26a";
  probe.fillStyle = value;
  const hex = probe.fillStyle;
  if (/^#[0-9a-f]{6}$/i.test(hex)) return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;
  const parts = hex.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  return parts.length >= 3 ? [parts[0], parts[1], parts[2]] : [232, 194, 106];
}

export function VisualizerStage({
  placement,
  map,
  playing,
  position,
  speed,
  tint,
}: {
  placement: Placement;
  map: SongMap | null;
  playing: boolean;
  position: number;
  speed: number;
  tint: Rgb;
}) {
  const def = useVisualChoice(placement);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visualRef = useRef<Visual | null>(null);
  const clock = useRef(createPlayClock()).current;
  const live = useRef({ map, playing, tint });
  live.current = { map, playing, tint };
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    clock.sync(position, playing, speed);
  }, [clock, position, playing, speed]);

  // The visual for the chosen visualizer, made again when the choice changes.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !def) return;
    const visual = def.create(canvas);
    visualRef.current = visual;
    let frame = 0;
    let running = false;
    let last = performance.now();
    let size = { width: 0, height: 0, dpr: 1 };
    let accent = accentRgb(canvas);
    let onScreen = true;
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const bands = new Float32Array(BANDS);
    const ahead = new Float32Array(BANDS);

    const fit = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, placement === "backdrop" ? 1 : 2) * (def.resolution ?? 1);
      if (width <= 0 || height <= 0) return;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      size = { width, height, dpr };
      visual?.resize(width, height, dpr);
    };

    const step = (now: number) => {
      frame = 0;
      if (!visual || document.hidden || !onScreen || size.width <= 0) {
        running = false;
        return;
      }
      const dt = Math.min(0.064, Math.max(0.001, (now - last) / 1000));
      last = now;
      const { map: songMap, playing: on, tint: songTint } = live.current;
      const t = clock.now();
      if (songMap) {
        sampleMap(songMap, t, bands);
        peakAhead(songMap, t, AHEAD, ahead);
      } else {
        bands.fill(0);
        ahead.fill(0);
      }
      const input: VisualFrame = {
        t,
        dt,
        playing: on,
        bands,
        ahead,
        onset: songMap ? onsetAt(songMap, t) : 0,
        map: songMap,
        colors: { accent, tint: songTint },
        reduced: reducedQuery.matches,
      };
      const moving = visual.draw(input);
      if ((moving || on) && !reducedQuery.matches) frame = requestAnimationFrame(step);
      else running = false;
    };

    const start = () => {
      if (running) return;
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };
    wake.current = () => {
      accent = accentRgb(canvas);
      start();
    };

    fit();
    const resize = new ResizeObserver(() => {
      fit();
      start();
    });
    resize.observe(canvas);
    const sight = new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting);
      if (onScreen) start();
    });
    sight.observe(canvas);
    const onVisible = () => !document.hidden && start();
    document.addEventListener("visibilitychange", onVisible);
    start();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      sight.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      wake.current = () => {};
      visual?.dispose();
      visualRef.current = null;
    };
  }, [def, placement, clock]);

  // A play, a seek, a new song or a new tint wakes a resting loop (a running one ignores it).
  useEffect(() => {
    wake.current();
  }, [playing, position, map, tint]);

  if (!def) return null;
  // A fresh canvas per visual: a canvas keeps the first kind of context it gave (2D or WebGL).
  return <canvas key={def.id} ref={canvasRef} className={`np-visual np-visual--${placement} ${def.className ?? ""}`} data-visual={def.id} aria-hidden="true" />;
}
