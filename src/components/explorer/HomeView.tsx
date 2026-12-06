/**
 * Home: what you were watching, at the very frame you stopped, then the
 * folders in your library. Takes the place of the old "resume where you
 * left off" prompt. With no library yet, it asks where your media lives.
 */
import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { useInView } from "../../hooks/useExplorer";
import { baseName, clock, folderLabels, isAudioPath, isResumable, libraryApi, parentOf, stem, type LibraryEntry, type LibraryFolders, type RecentItem, type Section } from "../../utils/library";
import { libraryText } from "../../utils/libraryText";
import { AskForFolder } from "./SectionView";
import { FolderTile, Picture, dragMedia, type TileHandlers } from "./Tiles";

function ContinueCard({ item, index, onPlay }: { item: RecentItem; index: number; onPlay: (item: RecentItem) => void }) {
  const t = libraryText();
  const [ref, visible] = useInView<HTMLButtonElement>();
  const percent = item.duration > 0 ? Math.min(100, (item.position / item.duration) * 100) : 0;
  const left = item.duration > 0 ? Math.max(0, Math.round((item.duration - item.position) / 60)) : -1;
  const kind = isAudioPath(item.path) ? "audio" : "video";
  return (
    <button
      ref={ref}
      type="button"
      className="explorer-continue__card"
      data-tile-index={index}
      title={item.path}
      draggable
      onDragStart={(event) => dragMedia(event, [item.path])}
      onClick={() => onPlay(item)}
    >
      <span className="explorer-continue__frame">
        <Picture path={item.path} kind={kind} visible={visible} seconds={kind === "video" ? item.position : undefined} width={400} />
        <span className="explorer-continue__play" aria-hidden="true">
          <Play size={20} fill="currentColor" />
        </span>
        <span className="explorer-continue__bar" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </span>
      </span>
      <span className="explorer-tile__name">{stem(item.path)}</span>
      <span className="explorer-tile__sub">
        {item.duration > 0 ? t.progress(clock(item.position), clock(item.duration)) : clock(item.position)}
        {left >= 0 ? ` · ${t.left(left)}` : ""}
        {" · "}
        {baseName(parentOf(item.path))}
      </span>
    </button>
  );
}

export function HomeView({
  folders,
  handlers,
  onPlay,
  onAdd,
}: {
  /** null until the library has been read. */
  folders: LibraryFolders | null;
  handlers: TileHandlers;
  onPlay: (path: string) => void;
  onAdd: (section: Section) => void;
}) {
  const t = libraryText();
  const [recent, setRecent] = useState<RecentItem[] | null>(null);
  useEffect(() => {
    let live = true;
    libraryApi
      .recent(30)
      .then((items) => live && setRecent(items.filter(isResumable).slice(0, 12)))
      .catch(() => live && setRecent([]));
    return () => {
      live = false;
    };
  }, []);

  const seen = new Set<string>();
  const present = [...(folders?.videos ?? []), ...(folders?.music ?? [])].filter((folder) => !folder.missing && !seen.has(folder.path) && seen.add(folder.path));
  const labels = folderLabels(present);
  const library: LibraryEntry[] = present.map((folder) => ({ name: labels.get(folder.path) ?? folder.name, path: folder.path, kind: "directory", size: 0, modified: 0 }));
  const empty = folders !== null && !folders.videos.length && !folders.music.length;

  return (
    <div className="explorer-home">
      {recent && recent.length > 0 && (
        <section className="explorer-section">
          <h2 className="explorer-section__title">{t.continueWatching}</h2>
          <div className="explorer-continue" data-tile-group="continue">
            {recent.map((item, index) => (
              <ContinueCard key={item.path} item={item} index={index} onPlay={(chosen) => onPlay(chosen.path)} />
            ))}
          </div>
        </section>
      )}

      {empty && <AskForFolder sections={["videos", "music"]} onAdd={onAdd} />}

      {library.length > 0 && (
        <section className="explorer-section">
          <h2 className="explorer-section__title">{t.library}</h2>
          <div className="explorer-grid" data-tile-group="folders">
            {library.map((entry, index) => (
              <FolderTile key={entry.path} entry={entry} index={index} handlers={handlers} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
