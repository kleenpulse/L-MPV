/**
 * Scrollbars show only while something is being scrolled. Any element that
 * scrolls is marked `data-scrolling` and loses the mark a moment after the
 * last scroll; `styles/aura/quiet-scrollbars.css` shows thumbs only on marked
 * elements (and under the pointer, so a thumb can still be grabbed).
 */
const ATTRIBUTE = "data-scrolling";
const LINGER_MS = 900;

export function initQuietScrollbars(): () => void {
  const timers = new WeakMap<Element, number>();
  const onScroll = (event: Event) => {
    const target = event.target;
    const element = target instanceof Element ? target : target instanceof Document ? target.scrollingElement : null;
    if (!element) return;
    if (!element.hasAttribute(ATTRIBUTE)) element.setAttribute(ATTRIBUTE, "");
    const previous = timers.get(element);
    if (previous !== undefined) window.clearTimeout(previous);
    timers.set(
      element,
      window.setTimeout(() => {
        element.removeAttribute(ATTRIBUTE);
        timers.delete(element);
      }, LINGER_MS),
    );
  };
  // Scroll events do not bubble; listening while they travel down catches every scroller.
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => document.removeEventListener("scroll", onScroll, { capture: true });
}
