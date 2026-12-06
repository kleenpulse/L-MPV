import React, { useContext } from "react";
import { Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import type { ControlsLayoutProps } from "./types";
import { ControlsVisibilityContext } from "./ControlsVisibilityContext";
import { TimeDisplay } from "../TimeDisplay";
import { AudioVisualizer } from "../AudioVisualizer";
import { ScrubLens } from "../lens/ScrubLens";
import { usePlayerState } from "../../../contexts/PlayerStateContext";
import { useTranslation } from "../../../i18n/LanguageContext";
import { getSavedSeekStepSeconds, triggerSeekIndicator } from "../../../utils/seekUtils";

/**
 * The "cinema" control style: no panel. The scrub line and one row of round
 * buttons sit straight on the picture, over a scrim drawn by the wrapper.
 * Playback is on the left, tracks and utilities on the right.
 */
export const CinemaControlsLayout: React.FC<ControlsLayoutProps> = ({
  controlsPillRef,
  onPointerEnter,
  onPointerLeave,
  visualizerConfig,
  timePosition,
  timeFormat,
  mediaInfo,
  onCycleTimeFormat,
  renderTrackPopovers,
  renderAudioVisualizerAbove,
  renderFloatingCenterTime,
  renderTimelineRow,
  renderTrackButtons,
  renderVolumeSlider,
  renderTransportButtons,
  renderUtilityButtons,
  isFullscreen = false,
}) => {
  const toolbarTime = (
    <TimeDisplay
      className="time-display--toolbar"
      timeFormat={timeFormat}
      onCycleFormat={onCycleTimeFormat}
      speed={mediaInfo?.speed}
    />
  );

  return (
    <div
      ref={controlsPillRef}
      className={`player-controls player-controls--cinema ${
        isFullscreen ? "player-controls--fullscreen" : ""
      } ${
        visualizerConfig.enabled && visualizerConfig.placement === "above_timeline"
          ? "player-controls--has-visualizer-above"
          : ""
      }`}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {renderTrackPopovers()}
      {renderAudioVisualizerAbove()}
      {renderFloatingCenterTime()}
      {renderTimelineRow()}

      <div className="controls-row">
        <div className="controls-row__left">
          {renderTransportButtons()}
          {renderVolumeSlider()}
          {timePosition === "volume_right" && toolbarTime}
          <AudioVisualizer placement="toolbar" />
        </div>

        <div className="controls-row__right">
          {timePosition === "toolbar_right" && toolbarTime}
          {renderTrackButtons()}
          {renderUtilityButtons()}
        </div>
      </div>
      {/* Last, so it paints over the line it bends. */}
      <ScrubLens rootRef={controlsPillRef} />
    </div>
  );
};

/**
 * The large play button and the two skip buttons in the middle of the picture.
 * Shown with the controls while paused, and whenever they are up in full
 * screen. Rendered beside the controls wrapper, not inside it: the wrapper is
 * measured by other panels and has to stay the height of the bar.
 */
export function CinemaCentreControls() {
  const controlsVisible = useContext(ControlsVisibilityContext);
  const { mediaInfo, isFullscreen, togglePause, seekBy } = usePlayerState();
  const { dict } = useTranslation();
  const paused = mediaInfo?.paused ?? true;

  if (!controlsVisible || !(paused || isFullscreen)) return null;

  const skip = (direction: "left" | "right") => {
    const step = getSavedSeekStepSeconds();
    triggerSeekIndicator(direction, step);
    seekBy(direction === "left" ? -step : step).catch(console.error);
  };
  const step = getSavedSeekStepSeconds();

  return (
    <div className="cinema-centre">
      <button
        type="button"
        className="cinema-centre__btn cinema-centre__btn--skip"
        aria-label={dict.controls.seekBackward(step)}
        onClick={() => skip("left")}
      >
        <RotateCcw aria-hidden="true" strokeWidth={1.6} />
        <span aria-hidden="true">{step}</span>
      </button>
      <button
        type="button"
        className="cinema-centre__btn cinema-centre__btn--play"
        aria-label={paused ? dict.controls.play : dict.controls.pause}
        onClick={() => togglePause().catch(console.error)}
      >
        {paused ? (
          <Play aria-hidden="true" className="cinema-centre__play-glyph" fill="currentColor" />
        ) : (
          <Pause aria-hidden="true" fill="currentColor" />
        )}
      </button>
      <button
        type="button"
        className="cinema-centre__btn cinema-centre__btn--skip"
        aria-label={dict.controls.seekForward(step)}
        onClick={() => skip("right")}
      >
        <RotateCw aria-hidden="true" strokeWidth={1.6} />
        <span aria-hidden="true">{step}</span>
      </button>
    </div>
  );
}
