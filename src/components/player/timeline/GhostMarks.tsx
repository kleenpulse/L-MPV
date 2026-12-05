import { useSyncExternalStore } from "react";
import { getGhostsSnapshot, subscribeGhosts } from "../../../utils/ghosts";

/** More marks than this would only smear into a band. */
const MAX_MARKS = 300;

/**
 * Dots above the timeline where earlier viewings left a mark. They are there
 * to be seen, not pressed: the timeline under them keeps every pointer event.
 */
export function GhostMarks() {
  const ghosts = useSyncExternalStore(subscribeGhosts, getGhostsSnapshot);
  if (!ghosts.enabled || ghosts.duration <= 0 || ghosts.marks.length === 0) return null;
  return (
    <div className="ghost-marks" aria-hidden="true">
      {ghosts.marks.slice(0, MAX_MARKS).map((mark, index) => (
        <i
          key={`${mark.ghost}-${mark.kind}-${mark.time}-${index}`}
          className={`ghost-mark ghost-mark--${mark.kind}${mark.who === null ? " ghost-mark--own" : ""}`}
          style={{ left: `${(mark.time / ghosts.duration) * 100}%` }}
        />
      ))}
    </div>
  );
}
