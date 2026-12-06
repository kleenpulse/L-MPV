/** The songs after the playing one, in queue order. */
import type { PlaylistItem } from "../contexts/PlayerStateContext";

export function upNext(playlist: readonly PlaylistItem[], count: number): PlaylistItem[] {
  const current = playlist.findIndex((item) => item.current);
  return current < 0 ? [] : playlist.slice(current + 1, current + 1 + count);
}
