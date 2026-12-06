/**
 * OLED black is the default theme. Before it, Nebula was the default, and
 * installs from that time saved Nebula as if it had been chosen. This moves
 * them to OLED once; a theme picked after that, Nebula included, stays.
 */
import { PLAYER_THEME_STORAGE_KEY } from "./colors";

const MOVED_KEY = "aura-oled-default-adopted";
const OLD_DEFAULT = "nebula";

/** True when the saved theme was the old default and is now OLED. Runs once per install. */
export function adoptOledDefault(): boolean {
  try {
    if (localStorage.getItem(MOVED_KEY)) return false;
    localStorage.setItem(MOVED_KEY, "1");
    if (localStorage.getItem(PLAYER_THEME_STORAGE_KEY) !== OLD_DEFAULT) return false;
    localStorage.setItem(PLAYER_THEME_STORAGE_KEY, "oled");
    return true;
  } catch {
    return false;
  }
}
