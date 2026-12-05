import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, RefObject } from "react";
import { createPortal } from "react-dom";
import { FileDown, FileUp, Ghost, Trash2, X } from "lucide-react";
import { TrackRadioDot } from "../../common/TrackRadioDot";
import { ControlsVisibilityContext } from "./ControlsVisibilityContext";
import {
  MAX_GHOST_NAME,
  OWN_GHOST,
  exportGhost,
  getGhostsSnapshot,
  importGhost,
  removeGhost,
  setGhostName,
  subscribeGhosts,
  toggleGhostShown,
  toggleGhosts,
  type GhostRow,
} from "../../../utils/ghosts";
import { formatGhostAmount, ghostsText } from "../../../utils/ghostsText";

/** A press on the remove button must be repeated within this time to count. */
const CONFIRM_MS = 3000;

/**
 * The Ghosts button in the control bar. Click opens the panel, right click
 * switches Ghosts on or off.
 */
export function GhostsButton() {
  const ghosts = useSyncExternalStore(subscribeGhosts, getGhostsSnapshot);
  const controlsVisible = useContext(ControlsVisibilityContext);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const text = ghostsText();

  useEffect(() => {
    if (!controlsVisible) setOpen(false);
  }, [controlsVisible]);

  let tip = text.tipOff;
  if (ghosts.enabled) tip = ghosts.rows.length > 0 ? text.tipCount(ghosts.rows.length) : text.tipNone;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        id="btn-ghosts"
        className={`control-btn ghosts-btn ${ghosts.enabled ? "control-btn--active" : ""}`}
        aria-label={text.name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? "player-ghosts-panel" : undefined}
        data-tip={tip}
        onClick={() => setOpen((value) => !value)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toggleGhosts();
        }}
      >
        <Ghost size={18} aria-hidden="true" />
      </button>
      {open && <GhostsPanel anchorRef={buttonRef} onClose={() => setOpen(false)} />}
    </>
  );
}

function rowName(row: GhostRow): string {
  return row.name ?? ghostsText().youEarlier;
}

function rowDetails(row: GhostRow): string {
  const text = ghostsText();
  const parts = [text.viewings(row.viewings), text.marks(row.marks)];
  if (Math.abs(row.offset) >= 1) parts.push(text.shifted(formatGhostAmount(Math.abs(row.offset))));
  return parts.join(" · ");
}

interface GhostsPanelProps {
  anchorRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

/**
 * The Ghosts panel. It mounts inside the control bar and carries the popover
 * classes, so it takes the bar's material, hides with the bar and sits above
 * the button the way the track and speed popovers do.
 */
function GhostsPanel({ anchorRef, onClose }: GhostsPanelProps) {
  const ghosts = useSyncExternalStore(subscribeGhosts, getGhostsSnapshot);
  const text = ghostsText();
  const panelRef = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden" });
  const [draftName, setDraftName] = useState(ghosts.name);
  const [armed, setArmed] = useState<string | null>(null);

  useLayoutEffect(() => {
    setHost(anchorRef.current?.closest<HTMLElement>(".player-controls") ?? null);
  }, [anchorRef]);

  // Centred above the button, kept inside the bar.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!host || !anchor || !panel) return;
    const update = () => {
      const anchorRect = anchor.getBoundingClientRect();
      const hostRect = host.getBoundingClientRect();
      if (hostRect.width <= 0) return;
      // The interface may be zoomed; work in the bar's own pixels.
      const scale = host.offsetWidth > 0 ? hostRect.width / host.offsetWidth : 1;
      const centre = (anchorRect.left - hostRect.left + anchorRect.width / 2) / scale;
      const half = panel.offsetWidth / 2;
      const least = half + 8;
      const most = Math.max(least, host.offsetWidth - half - 8);
      setPlace({
        left: `${Math.round(Math.max(least, Math.min(centre, most)))}px`,
        right: "auto",
        transform: "translateX(-50%)",
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("l-mpv-ui-scale-changed", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("l-mpv-ui-scale-changed", update);
    };
  }, [host, anchorRef]);

  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
      anchorRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchorRef, onClose]);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(null), CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  if (!host) return null;

  const ready = ghosts.enabled && ghosts.status === "ready";

  return createPortal(
    <div
      ref={panelRef}
      id="player-ghosts-panel"
      className="track-popover ghosts-popover"
      style={place}
      role="dialog"
      aria-label={text.name}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="track-popover__header">
        <div className="track-popover__heading">
          <Ghost size={14} aria-hidden="true" />
          <span className="track-popover__title">{text.name}</span>
        </div>
        <div className="track-popover__header-actions">
          <button type="button" className="track-popover__icon-btn" onClick={onClose} aria-label={text.close}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="ghosts-popover__body">
        <button
          type="button"
          role="switch"
          aria-checked={ghosts.enabled}
          className="track-popover__item ghosts-popover__switch"
          onClick={toggleGhosts}
        >
          <span className="track-popover__item-title">{text.switchLabel}</span>
          <span className="ghosts-switch" data-on={ghosts.enabled || undefined} aria-hidden="true" />
        </button>

        {!ghosts.enabled && <p className="ghosts-popover__text">{text.about}</p>}
        {ghosts.enabled && ghosts.status === "unavailable" && (
          <p className="ghosts-popover__text">{text.needsFile}</p>
        )}

        {ready && (
          <>
            <div className="ghosts-popover__section">{text.inThisFilm}</div>
            {ghosts.rows.length === 0 ? (
              <p className="ghosts-popover__text">{text.noneYet}</p>
            ) : (
              <div className="track-popover__list">
                {ghosts.rows.map((row) => {
                  const name = rowName(row);
                  const isArmed = armed === row.id;
                  return (
                    <div className="track-popover__row" key={row.id}>
                      <button
                        type="button"
                        className={`track-popover__item ghosts-popover__ghost ${
                          row.shown ? "track-popover__item--active" : ""
                        }`}
                        aria-pressed={row.shown}
                        aria-label={`${name}: ${row.shown ? text.hide : text.show}`}
                        onClick={() => toggleGhostShown(row.id)}
                      >
                        <span className="ghosts-popover__ghost-text">
                          <span className="track-popover__item-title">{name}</span>
                          <span className="ghosts-popover__details">{rowDetails(row)}</span>
                        </span>
                        <span className="track-popover__item-check" aria-hidden="true">
                          <TrackRadioDot active={row.shown} />
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`track-popover__icon-btn ghosts-popover__remove ${
                          isArmed ? "ghosts-popover__remove--armed" : ""
                        }`}
                        aria-label={isArmed ? text.confirmRemove(name) : text.remove(name)}
                        onClick={() => {
                          if (!isArmed) {
                            setArmed(row.id);
                            return;
                          }
                          setArmed(null);
                          removeGhost(row.id === OWN_GHOST ? OWN_GHOST : row.id);
                        }}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="ghosts-popover__actions">
              <button
                type="button"
                className="track-popover__item ghosts-popover__action"
                disabled={ghosts.busy}
                onClick={() => void importGhost()}
              >
                <FileUp size={15} aria-hidden="true" />
                <span className="track-popover__item-title">{text.add}</span>
              </button>
              <button
                type="button"
                className="track-popover__item ghosts-popover__action"
                disabled={ghosts.busy}
                onClick={() => void exportGhost()}
              >
                <FileDown size={15} aria-hidden="true" />
                <span className="track-popover__item-title">{text.save}</span>
              </button>
              <input
                type="text"
                className="ghosts-popover__name"
                value={draftName}
                maxLength={MAX_GHOST_NAME}
                placeholder={text.yourName}
                aria-label={text.yourName}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => {
                  setDraftName(event.target.value);
                  setGhostName(event.target.value);
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>,
    host,
  );
}
