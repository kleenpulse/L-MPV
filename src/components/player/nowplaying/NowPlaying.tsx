/**
 * Now Playing: what the full player shows for a song instead of a black
 * picture. The song's art, its name (cleaned when it has no tags), its
 * visualizers (chosen in Settings, fed from the song's map, so on time at
 * any volume), the song's shape as its position line, and the next songs in
 * the queue. Its colours lean on the art.
 *
 * It lives inside the video area, so the area's clicks (play and pause),
 * right-click menu and wheel volume keep working around it.
 */
import { useCallback, useMemo, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePlayerProgress, usePlayerState, type PlaylistItem } from "../../../contexts/PlayerStateContext";
import { useBatched } from "../../../hooks/useExplorer";
import { clock, metaBatcher, pathKey } from "../../../utils/library";
import { nowPlayingText } from "../../../utils/nowPlayingText";
import { songName } from "../../../utils/songName";
import { useSongAnalysis } from "../../../utils/songAnalysis";
import { upNext } from "../../../utils/upNext";
import { Picture } from "../../explorer/Tiles";
import { VisualizerStage } from "./visualizers/VisualizerStage";
import { ShapeScrub } from "./ShapeScrub";
import { SongArt, artHues, type Tint } from "./SongArt";
import "../../../styles/player/now-playing.css";

const UP_NEXT = 3;
/** The view's own tint until the art gives one (the CSS default). */
const NEUTRAL: Tint = [96, 96, 110];

function UpNextRow({ item }: { item: PlaylistItem }) {
  const t = nowPlayingText();
  const meta = useBatched(metaBatcher, item.filename, true);
  const name = songName(item.filename, meta);
  const [first, second] = artHues(name.title);
  return (
    <li>
      <button
        type="button"
        className="np-next__item"
        title={t.playThis(name.title)}
        onClick={(event) => {
          event.stopPropagation();
          void invoke("play_playlist_item", { index: item.index }).catch(() => {});
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <span className="np-next__art" style={{ background: `linear-gradient(135deg, hsl(${first} 55% 42%), hsl(${second} 60% 22%))` }}>
          <Picture path={item.filename} kind="audio" visible width={96} />
        </span>
        <span className="np-next__names">
          <span className="np-next__title">{name.title}</span>
          {name.artist && <span className="np-next__artist">{name.artist}</span>}
        </span>
        {meta?.duration ? <span className="np-next__time">{clock(meta.duration)}</span> : null}
      </button>
    </li>
  );
}

export function NowPlaying({ path, paused, speed }: { path: string; paused: boolean; speed: number }) {
  const t = nowPlayingText();
  const { playlist } = usePlayerState();
  const { position, duration } = usePlayerProgress();
  const meta = useBatched(metaBatcher, path, true);
  const analysis = useSongAnalysis(path);
  const shape = analysis === undefined ? undefined : (analysis?.shape ?? null);
  const map = analysis?.map ?? null;
  const name = songName(path, meta);
  const [tint, setTint] = useState<{ key: string; value: Tint } | null>(null);
  const key = pathKey(path);
  const onTint = useCallback((value: Tint) => setTint({ key, value }), [key]);
  const next = useMemo(() => upNext(playlist, UP_NEXT), [playlist]);
  const shown = tint?.key === key ? tint.value : null;
  const tintNow = shown ?? NEUTRAL;
  const style = (shown ? { "--np-tint": shown.join(" ") } : {}) as CSSProperties;
  // Without tags, what the file itself says: its format and length.
  const album = meta?.album && meta.album !== name.artist ? meta.album : "";
  const facts = [name.artist, album].filter(Boolean);
  const sub = facts.length ? facts : [path.split(".").pop()?.toUpperCase() ?? "", duration > 0 ? clock(duration) : ""].filter(Boolean);

  return (
    <section className="now-playing" style={style} aria-label={t.view}>
      <VisualizerStage placement="backdrop" map={map} playing={!paused} position={position} speed={speed} tint={tintNow} />
      <div className="now-playing__body">
        <div className="np-art-frame">
          <SongArt key={key} path={path} name={name.title} shape={shape} onTint={onTint} />
        </div>
        <div className="np-info">
          <div className="np-names">
            <h1 className="np-title" title={name.title}>{name.title}</h1>
            <p className="np-sub" data-plain={!facts.length || undefined}>
              {sub.map((part, index) => (
                <span key={index} className={index ? "np-sub__more" : undefined}>
                  {part}
                </span>
              ))}
            </p>
          </div>
          <VisualizerStage placement="strip" map={map} playing={!paused} position={position} speed={speed} tint={tintNow} />
          <ShapeScrub path={path} position={position} duration={duration} />
          {next.length > 0 && (
            <div className="np-next">
              <h2 className="np-next__heading">{t.upNext}</h2>
              <ol className="np-next__list">
                {next.map((item) => (
                  <UpNextRow key={`${item.index}|${item.filename}`} item={item} />
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
