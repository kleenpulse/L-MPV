/**
 * The Explorer's side bar: Home, the two library sections, saved playlists,
 * and Settings at the foot. Narrows to icons; the active item is a shade, not a line.
 */
import { Film, House, ListMusic, Music, PanelLeftClose, PanelLeftOpen, Settings } from "lucide-react";
import type { ReactNode } from "react";
import type { Section } from "../../utils/library";
import { libraryText } from "../../utils/libraryText";
import type { SavedPlaylist } from "../../utils/savedPlaylists";

function RailItem({
  icon,
  label,
  detail,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  detail?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="explorer-rail__item"
      aria-current={active || undefined}
      title={detail ? `${label}\n${detail}` : label}
      onClick={onClick}
    >
      <span className="explorer-rail__icon">{icon}</span>
      <span className="explorer-rail__text">
        <span className="explorer-rail__label">{label}</span>
      </span>
    </button>
  );
}

export function LibraryRail({
  current,
  playlists,
  collapsed,
  onToggle,
  onHome,
  onSection,
  onPlaylist,
  onSettings,
}: {
  /** The section on screen, or null at home. */
  current: Section | null;
  playlists: SavedPlaylist[];
  collapsed: boolean;
  onToggle: () => void;
  onHome: () => void;
  onSection: (section: Section) => void;
  onPlaylist: (playlist: SavedPlaylist) => void;
  onSettings: () => void;
}) {
  const t = libraryText();
  return (
    <nav className="explorer-rail" data-collapsed={collapsed || undefined} aria-label={t.library}>
      <div className="explorer-rail__top">
        <button type="button" className="explorer-rail__toggle" onClick={onToggle} title={collapsed ? t.expandRail : t.collapseRail}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
      <div className="explorer-rail__scroll">
        <RailItem icon={<House size={17} />} label={t.home} active={current === null} onClick={onHome} />
        <RailItem icon={<Film size={17} />} label={t.section.videos} active={current === "videos"} onClick={() => onSection("videos")} />
        <RailItem icon={<Music size={17} />} label={t.section.music} active={current === "music"} onClick={() => onSection("music")} />

        <div className="explorer-rail__group">
          <span className="explorer-rail__heading">{t.playlists}</span>
          {playlists.length === 0 && !collapsed && <span className="explorer-rail__none">{t.noPlaylists}</span>}
          {playlists.map((playlist) => (
            <RailItem
              key={playlist.id}
              icon={<ListMusic size={17} />}
              label={playlist.name}
              detail={t.playlistItems(playlist.paths.length)}
              onClick={() => onPlaylist(playlist)}
            />
          ))}
        </div>
      </div>
      <div className="explorer-rail__foot">
        <RailItem icon={<Settings size={17} />} label={t.settings} onClick={onSettings} />
      </div>
    </nav>
  );
}
