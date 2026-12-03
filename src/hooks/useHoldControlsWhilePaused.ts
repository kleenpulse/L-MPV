import { useSyncExternalStore } from "react";
import { getSavedControlBarStyle } from "../theme/controlBarStyle";

const STYLE_EVENTS = ["l-mpv-settings-changed", "l-mpv-player-theme-changed", "storage"] as const;

function subscribe(onChange: () => void): () => void {
  for (const name of STYLE_EVENTS) window.addEventListener(name, onChange);
  return () => {
    for (const name of STYLE_EVENTS) window.removeEventListener(name, onChange);
  };
}

const isCinemaStyle = () => getSavedControlBarStyle() === "cinema";

/**
 * In the cinema style a paused picture keeps its controls on screen: the large
 * play button in the middle is the way back in. The other styles keep
 * upstream's behaviour and hide the controls after a few idle seconds.
 */
export function useHoldControlsWhilePaused(paused: boolean): boolean {
  const cinema = useSyncExternalStore(subscribe, isCinemaStyle);
  return cinema && paused;
}
