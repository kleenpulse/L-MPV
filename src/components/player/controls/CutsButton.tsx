import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { FileDown, FileUp, Plus, Scissors, Trash2, Undo2, X } from "lucide-react";
import { TrackRadioDot } from "../../common/TrackRadioDot";
import { ControlBarPanel, useArmed } from "./ControlBarPanel";
import { ControlsVisibilityContext } from "./ControlsVisibilityContext";
import { cutLength, cutSkips, isInOrder, type Cut } from "../../../utils/cutPlan";
import {
  MAX_CUT_TITLE,
  MAX_NOTE_TEXT,
  addCutNote,
  cancelCutMark,
  chooseCut,
  cutMark,
  cutTitle,
  exportCut,
  getCutsSnapshot,
  goToCutTime,
  importCut,
  newCut,
  removeCut,
  removeCutNote,
  renameCut,
  restoreCutSkip,
  subscribeCuts,
  toggleCut,
} from "../../../utils/cuts";
import { cutsText } from "../../../utils/cutsText";
import { MAX_GHOST_NAME, getGhostsSnapshot, setGhostName, subscribeGhosts } from "../../../utils/ghosts";
import { formatGhostAmount } from "../../../utils/ghostsText";
import { formatTime } from "../../../utils/timeUtils";

/** A row in the panel's lists starts playback this long before its moment, so the moment is seen coming. */
const LEAD_IN_SEC = 3;

/**
 * The Cut files button in the control bar. Click opens the panel, right click
 * switches between the chosen cut and the whole film.
 */
export function CutsButton() {
  const cuts = useSyncExternalStore(subscribeCuts, getCutsSnapshot);
  const controlsVisible = useContext(ControlsVisibilityContext);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const text = cutsText();

  useEffect(() => {
    if (!controlsVisible) setOpen(false);
  }, [controlsVisible]);

  let tip = text.tipNone;
  if (cuts.active) tip = text.tipPlaying(cutTitle(cuts.active));
  else if (cuts.cuts.length > 0) tip = text.tipWhole(cuts.cuts.length);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        id="btn-cuts"
        className={`control-btn cuts-btn ${cuts.active ? "control-btn--active" : ""}`}
        aria-label={text.name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? "player-cuts-panel" : undefined}
        data-tip={tip}
        onClick={() => setOpen((value) => !value)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toggleCut();
        }}
      >
        <Scissors size={18} aria-hidden="true" />
      </button>
      {open && <CutsPanel anchorRef={buttonRef} onClose={() => setOpen(false)} />}
    </>
  );
}

function cutDetails(cut: Cut, duration: number): string {
  const text = cutsText();
  const parts = [formatGhostAmount(cutLength(cut.parts))];
  if (!isInOrder(cut.parts)) parts.push(text.ownOrder);
  else {
    const skips = cutSkips(cut.parts, duration).length;
    if (skips > 0) parts.push(text.skips(skips));
  }
  if (cut.notes.length > 0) parts.push(text.notes(cut.notes.length));
  if (cut.author) parts.push(text.by(cut.author));
  return parts.join(" · ");
}

interface CutsPanelProps {
  anchorRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

function CutsPanel({ anchorRef, onClose }: CutsPanelProps) {
  const cuts = useSyncExternalStore(subscribeCuts, getCutsSnapshot);
  const viewer = useSyncExternalStore(subscribeGhosts, getGhostsSnapshot);
  const text = cutsText();
  const [draftName, setDraftName] = useState(viewer.name);
  const [armed, setArmed] = useArmed();

  const ready = cuts.status === "ready" && cuts.duration > 0;

  return (
    <ControlBarPanel
      anchorRef={anchorRef}
      onClose={onClose}
      id="player-cuts-panel"
      className="cuts-popover"
      label={text.name}
      closeLabel={text.close}
      icon={<Scissors size={14} aria-hidden="true" />}
    >
      {cuts.status === "unavailable" && <p className="bar-panel__text">{text.needsFile}</p>}
      {cuts.status !== "unavailable" && (!ready || cuts.cuts.length === 0) && (
        <p className="bar-panel__text">{text.about}</p>
      )}

      {ready && (
        <>
          <div className="bar-panel__section">{text.playsAs}</div>
          <div className="track-popover__list" role="radiogroup" aria-label={text.playsAs}>
            <div className="track-popover__row">
              <button
                type="button"
                role="radio"
                aria-checked={cuts.active === null}
                className={`track-popover__item ${cuts.active === null ? "track-popover__item--active" : ""}`}
                onClick={() => chooseCut(null)}
              >
                <span className="track-popover__item-title">{text.wholeFilm}</span>
                <span className="track-popover__item-check" aria-hidden="true">
                  <TrackRadioDot active={cuts.active === null} />
                </span>
              </button>
            </div>
            {cuts.cuts.map((cut) => {
              const title = cutTitle(cut);
              const chosen = cuts.active?.id === cut.id;
              const isArmed = armed === cut.id;
              return (
                <div className="track-popover__row" key={cut.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    className={`track-popover__item ${chosen ? "track-popover__item--active" : ""}`}
                    onClick={() => chooseCut(cut.id)}
                  >
                    <span className="bar-panel__row-text">
                      <span className="track-popover__item-title">{title}</span>
                      <span className="bar-panel__details">{cutDetails(cut, cuts.duration)}</span>
                    </span>
                    <span className="track-popover__item-check" aria-hidden="true">
                      <TrackRadioDot active={chosen} />
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`track-popover__icon-btn bar-panel__remove ${
                      isArmed ? "bar-panel__remove--armed" : ""
                    }`}
                    aria-label={isArmed ? text.confirmRemove(title) : text.remove(title)}
                    onClick={() => {
                      if (!isArmed) {
                        setArmed(cut.id);
                        return;
                      }
                      setArmed(null);
                      removeCut(cut.id);
                    }}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>

          <CutEditor key={cuts.active?.id ?? "whole"} cut={cuts.active} duration={cuts.duration} markFrom={cuts.markFrom} />

          <div className="bar-panel__actions">
            <button type="button" className="track-popover__item bar-panel__action" onClick={newCut}>
              <Plus size={15} aria-hidden="true" />
              <span className="track-popover__item-title">{text.newCut}</span>
            </button>
            <button
              type="button"
              className="track-popover__item bar-panel__action bar-panel__action--busy"
              disabled={cuts.busy}
              onClick={() => void importCut()}
            >
              <FileUp size={15} aria-hidden="true" />
              <span className="track-popover__item-title">{text.open}</span>
            </button>
            {cuts.active && (
              <>
                <button
                  type="button"
                  className="track-popover__item bar-panel__action bar-panel__action--busy"
                  disabled={cuts.busy}
                  onClick={() => void exportCut()}
                >
                  <FileDown size={15} aria-hidden="true" />
                  <span className="track-popover__item-title">{text.save}</span>
                </button>
                <input
                  type="text"
                  className="bar-panel__field"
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
              </>
            )}
          </div>
        </>
      )}
    </ControlBarPanel>
  );
}

interface CutEditorProps {
  cut: Cut | null;
  duration: number;
  markFrom: number | null;
}

/** The tools for the chosen cut: its name, what it skips and its notes. */
function CutEditor({ cut, duration, markFrom }: CutEditorProps) {
  const text = cutsText();
  const [draftTitle, setDraftTitle] = useState(cut?.title ?? "");
  const [draftNote, setDraftNote] = useState("");
  const skips = cut ? cutSkips(cut.parts, duration) : [];
  const ownOrder = cut !== null && !isInOrder(cut.parts);

  const submitNote = () => {
    if (draftNote.trim() === "") return;
    void addCutNote(draftNote).then((added) => {
      if (added) setDraftNote("");
    });
  };

  return (
    <>
      {cut && (
        <>
          <div className="bar-panel__section">{text.editing}</div>
          <input
            type="text"
            className="bar-panel__field cuts-popover__title"
            value={draftTitle}
            maxLength={MAX_CUT_TITLE}
            placeholder={text.title}
            aria-label={text.title}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setDraftTitle(event.target.value);
              renameCut(event.target.value);
            }}
          />
        </>
      )}

      <div className="bar-panel__actions">
        <div className="track-popover__row">
          <button
            type="button"
            className={`track-popover__item bar-panel__action ${markFrom !== null ? "cuts-popover__mark--set" : ""}`}
            onClick={() => void cutMark()}
          >
            <Scissors size={15} aria-hidden="true" />
            <span className="track-popover__item-title">
              {markFrom === null ? text.skipFromHere : text.skipToHere(formatTime(markFrom))}
            </span>
          </button>
          {markFrom !== null && (
            <button
              type="button"
              className="track-popover__icon-btn bar-panel__remove"
              aria-label={text.cancelMark}
              onClick={cancelCutMark}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {cut && (
        <>
          <div className="bar-panel__section">{text.skipped}</div>
          {ownOrder && <p className="bar-panel__text">{text.ownOrderText}</p>}
          {!ownOrder && skips.length === 0 && <p className="bar-panel__text">{text.noSkips}</p>}
          {skips.length > 0 && (
            <div className="track-popover__list">
              {skips.map((skip) => {
                const range = `${formatTime(skip.from)} – ${formatTime(skip.to)}`;
                return (
                  <div className="track-popover__row" key={`${skip.from}-${skip.to}`}>
                    <button
                      type="button"
                      className="track-popover__item cuts-popover__entry"
                      aria-label={`${range}. ${text.goTo(formatTime(Math.max(0, skip.from - LEAD_IN_SEC)))}`}
                      onClick={() => goToCutTime(skip.from - LEAD_IN_SEC)}
                    >
                      <span className="track-popover__item-title cuts-popover__time">{range}</span>
                      <span className="bar-panel__details">{formatGhostAmount(skip.to - skip.from)}</span>
                    </button>
                    <button
                      type="button"
                      className="track-popover__icon-btn bar-panel__remove"
                      aria-label={text.restore(range)}
                      onClick={() => restoreCutSkip(skip.after)}
                    >
                      <Undo2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <div className="bar-panel__section">{text.notesSection}</div>
      <div className="cuts-popover__note-row">
        <input
          type="text"
          className="bar-panel__field"
          value={draftNote}
          maxLength={MAX_NOTE_TEXT}
          placeholder={text.notePlaceholder}
          aria-label={text.notePlaceholder}
          autoComplete="off"
          onChange={(event) => setDraftNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            submitNote();
          }}
        />
        <button
          type="button"
          className="track-popover__icon-btn bar-panel__remove"
          aria-label={text.addNote}
          disabled={draftNote.trim() === ""}
          onClick={submitNote}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
      {cut && cut.notes.length > 0 && (
        <div className="track-popover__list">
          {cut.notes.map((kept, index) => {
            const time = formatTime(kept.at);
            return (
              <div className="track-popover__row" key={`${kept.at}-${index}`}>
                <button
                  type="button"
                  className="track-popover__item cuts-popover__entry"
                  aria-label={`${time}. ${kept.text}. ${text.goTo(formatTime(Math.max(0, kept.at - LEAD_IN_SEC)))}`}
                  onClick={() => goToCutTime(kept.at - LEAD_IN_SEC)}
                >
                  <span className="track-popover__item-title cuts-popover__time">{time}</span>
                  <span className="bar-panel__details cuts-popover__note-text">{kept.text}</span>
                </button>
                <button
                  type="button"
                  className="track-popover__icon-btn bar-panel__remove"
                  aria-label={text.removeNote(time)}
                  onClick={() => removeCutNote(index)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
