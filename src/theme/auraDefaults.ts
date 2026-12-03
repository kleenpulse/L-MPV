/**
 * First-run defaults that have no single constant upstream.
 *
 * The accent colour falls back to a literal in many places. Writing it to
 * storage once, before anything reads it, gives this fork its own default
 * without editing each of those places. A value the user has chosen is never
 * replaced. This module must stay the first import in main.tsx.
 */

/** Gold, the accent the Nebula palette is built around. */
export const AURA_ACCENT_COLOR = "#e6c27a";

const SEEDS: Record<string, string> = {
  "l-mpv-accent-color": AURA_ACCENT_COLOR,
  // Gold is not among the built-in swatches, so keep one saved to return to.
  "l-mpv-custom-accent-colors": JSON.stringify([AURA_ACCENT_COLOR]),
};

try {
  for (const [key, value] of Object.entries(SEEDS)) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }
} catch {
  // Storage is unavailable: upstream's own fallbacks apply.
}
