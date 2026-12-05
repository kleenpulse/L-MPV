import { useSyncExternalStore } from "react";
import { Wind } from "lucide-react";
import {
  cycleElasticTopSpeed,
  getElasticSnapshot,
  subscribeElastic,
  toggleElasticTime,
} from "../../../utils/elasticTime";
import { elasticText, formatElasticFactor, formatSavedTime } from "../../../utils/elasticTimeText";

/**
 * The Elastic time switch in the control bar. Click turns it on or off, right
 * click moves to the next top speed. While it is on, the button shows the
 * multiplier in effect, in a fixed width so the bar never shifts as it changes.
 */
export function ElasticTimeButton() {
  const elastic = useSyncExternalStore(subscribeElastic, getElasticSnapshot);
  const text = elasticText();
  const fast = elastic.factor > 1;

  let tip = text.tip;
  if (elastic.status === "reading") tip = text.reading;
  else if (elastic.status === "unavailable") tip = text.unavailable;
  else if (elastic.status === "ready" && elastic.savedSec >= 1) {
    tip = text.saves(formatSavedTime(elastic.savedSec), formatElasticFactor(elastic.topSpeed));
  }

  const classes = ["control-btn", "elastic-btn"];
  if (elastic.enabled) classes.push("control-btn--with-label", "control-btn--active");
  if (fast) classes.push("elastic-btn--fast");
  if (elastic.status === "reading") classes.push("elastic-btn--reading");
  if (elastic.status === "unavailable") classes.push("elastic-btn--unavailable");

  return (
    <button
      type="button"
      id="btn-elastic-time"
      className={classes.join(" ")}
      aria-label={text.name}
      aria-pressed={elastic.enabled}
      data-tip={tip}
      onClick={toggleElasticTime}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        cycleElasticTopSpeed();
      }}
    >
      <Wind size={18} aria-hidden="true" />
      {elastic.enabled && (
        <span className="control-btn__label t-sub">{formatElasticFactor(elastic.factor)}</span>
      )}
    </button>
  );
}
