import { useSyncExternalStore } from "react";
import { getCutsSnapshot, subscribeCuts } from "../../../utils/cuts";

/** More than this would only smear into a band. */
const MAX_SHOWN = 300;

/**
 * What the chosen cut does to the film, drawn on the timeline: the stretches
 * it leaves out are dimmed, its notes sit under the track, and a skip that was
 * started shows where it began. They are there to be seen, not pressed: the
 * timeline under them keeps every pointer event.
 */
export function CutMarks() {
  const cuts = useSyncExternalStore(subscribeCuts, getCutsSnapshot);
  const { duration, active, removed, markFrom } = cuts;
  if (duration <= 0 || (!active && markFrom === null)) return null;
  const at = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;
  return (
    <div className="cut-marks" aria-hidden="true">
      {removed.slice(0, MAX_SHOWN).map((range) => (
        <i
          key={`${range.from}-${range.to}`}
          className="cut-gap"
          style={{ left: at(range.from), width: at(range.to - range.from) }}
        />
      ))}
      {active?.notes.slice(0, MAX_SHOWN).map((note, index) => (
        <i key={`${note.at}-${index}`} className="cut-note" style={{ left: at(note.at) }} />
      ))}
      {markFrom !== null && <i className="cut-start" style={{ left: at(markFrom) }} />}
    </div>
  );
}
