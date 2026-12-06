/**
 * The window's size: kept where the user puts it (the default), or fitted to
 * each video (upstream's way). The choice and the remembered place live in
 * Rust (window_memory.rs, `config/window.json`), which also restores them
 * before the window is shown.
 */
import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isFloatMode } from "./floatMode";

export type WindowSizeMode = "remember" | "fit";

export const DEFAULT_WINDOW_SIZE_MODE: WindowSizeMode = "remember";

let mode: WindowSizeMode = DEFAULT_WINDOW_SIZE_MODE;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

function load(): Promise<void> {
  loading ??= invoke<{ mode?: string }>("get_window_memory")
    .then((memory) => {
      mode = memory.mode === "fit" ? "fit" : "remember";
      notify();
    })
    .catch(() => {});
  return loading;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void load();
  return () => listeners.delete(listener);
}

/** The current choice; re-renders when it changes. */
export function useWindowSizeMode(): WindowSizeMode {
  return useSyncExternalStore(subscribe, () => mode, () => DEFAULT_WINDOW_SIZE_MODE);
}

export async function setWindowSizeMode(next: WindowSizeMode): Promise<void> {
  if (next === mode) return;
  mode = next;
  notify();
  await invoke("set_window_size_mode", { mode: next }).catch((error) => console.error("Window size:", error));
}

/** How long the window must stay still before its place is written. */
const SETTLE_MS = 500;

/**
 * Remembers where the user leaves the window, once it has stayed still for
 * a moment. Not while it floats, is in full screen or is minimized: those are
 * not the user's window.
 */
export function useWindowRectMemory(): void {
  useEffect(() => {
    const win = getCurrentWindow();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = async () => {
      if (isFloatMode()) return;
      const [fullscreen, minimized, maximized] = await Promise.all([win.isFullscreen(), win.isMinimized(), win.isMaximized()]);
      if (fullscreen || minimized || isFloatMode()) return;
      if (maximized) {
        await invoke("remember_window_rect", { rect: null, maximized: true });
        return;
      }
      const [place, size] = await Promise.all([win.outerPosition(), win.innerSize()]);
      await invoke("remember_window_rect", {
        rect: { x: place.x, y: place.y, width: size.width, height: size.height },
        maximized: false,
      });
    };
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void save().catch(() => {}), SETTLE_MS);
    };
    const stops = [win.onResized(later), win.onMoved(later)];
    return () => {
      clearTimeout(timer);
      for (const stop of stops) void stop.then((off) => off()).catch(() => {});
    };
  }, []);
}
