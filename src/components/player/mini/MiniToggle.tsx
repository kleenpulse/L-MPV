/** The title bar button that sends the playing film to the mini card and opens the library. */
import { ChevronDown } from "lucide-react";
import { miniPlayerKeyHint, setMiniPlayer } from "../../../utils/miniPlayer";
import { miniPlayerText } from "../../../utils/miniPlayerText";

export function MiniToggle() {
  const t = miniPlayerText();
  return (
    <button type="button" className="titlebar__btn titlebar__btn--mini" onClick={() => setMiniPlayer(true)} title={t.shrink + miniPlayerKeyHint()} aria-label={t.shrink}>
      <ChevronDown size={18} strokeWidth={2.6} />
    </button>
  );
}
