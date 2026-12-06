/**
 * The song's shape as its position line: one bar per few pixels, each as
 * tall as the song is loud there. The played part takes the accent; the
 * part under the pointer brightens. Press or drag to seek.
 *
 * Until the shape is read the bars lie flat, then grow into it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { usePlayerState } from "../../../contexts/PlayerStateContext";
import { clock } from "../../../utils/library";
import { nowPlayingText } from "../../../utils/nowPlayingText";
import { shapeBars, useSongShape } from "../../../utils/songAnalysis";

const HEIGHT = 64;
const BAR = 3;
const GAP = 2;
const FLAT = 0.08;
const GROW_MS = 520;

const easeOut = (value: number) => 1 - (1 - value) ** 3;

export function ShapeScrub({ path, position, duration }: { path: string; position: number; duration: number }) {
  const t = nowPlayingText();
  const { seekTo } = usePlayerState();
  const shape = useSongShape(path);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [held, setHeld] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [grown, setGrown] = useState(1);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(() => setWidth(Math.floor(box.clientWidth)));
    observer.observe(box);
    setWidth(Math.floor(box.clientWidth));
    return () => observer.disconnect();
  }, []);

  // The bars grow from flat when a shape arrives.
  useEffect(() => {
    if (!shape) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setGrown(1);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - began) / GROW_MS);
      setGrown(easeOut(progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    setGrown(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [shape]);

  const played = held ?? (duration > 0 ? Math.min(1, position / duration) : 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
    if (canvas.height !== Math.round(HEIGHT * scale)) canvas.height = Math.round(HEIGHT * scale);
    const context = canvas.getContext("2d");
    if (!context) return;
    const count = Math.max(1, Math.floor((width + GAP) / (BAR + GAP)));
    const levels = shape ? shapeBars(shape, count) : new Array<number>(count).fill(0);
    const style = getComputedStyle(canvas);
    const accent = style.getPropertyValue("--accent").trim() || "#e8c26a";
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, HEIGHT);
    for (let bar = 0; bar < count; bar++) {
      const at = (bar + 0.5) / count;
      const level = FLAT + (Math.max(FLAT, levels[bar]) - FLAT) * (shape ? grown : 0);
      const height = Math.max(BAR, level * (HEIGHT - 4));
      context.fillStyle =
        at <= played ? accent : hover !== null && at <= hover ? "rgba(255, 255, 255, 0.5)" : "rgba(255, 255, 255, 0.2)";
      context.beginPath();
      context.roundRect(bar * (BAR + GAP), (HEIGHT - height) / 2, BAR, height, BAR / 2);
      context.fill();
    }
  }, [shape, width, played, hover, grown]);

  const at = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  };

  return (
    <div className="np-shape">
      <div
        ref={boxRef}
        className="np-shape__bars"
        role="slider"
        aria-label={shape === undefined ? t.shapeLoading : t.shape}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(position)}
        aria-valuetext={`${clock(position)} / ${clock(duration)}`}
        data-loading={shape === undefined || undefined}
        onPointerDown={(event) => {
          if (event.button !== 0 || duration <= 0) return;
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          setHeld(at(event));
        }}
        onPointerMove={(event) => {
          const fraction = at(event);
          setHover(fraction);
          if (held !== null) setHeld(fraction);
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(event) => {
          if (held === null) return;
          const fraction = at(event);
          setHeld(null);
          void seekTo(fraction * duration);
        }}
        onPointerCancel={() => setHeld(null)}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <canvas ref={canvasRef} className="np-shape__canvas" style={{ width, height: HEIGHT }} />
        {hover !== null && duration > 0 && (
          <span className="np-shape__hint" style={{ left: `${hover * 100}%` }}>
            {clock((held ?? hover) * duration)}
          </span>
        )}
      </div>
      <div className="np-shape__times">
        <span>{clock(held !== null ? held * duration : position)}</span>
        <span>{duration > 0 ? clock(duration) : ""}</span>
      </div>
    </div>
  );
}
