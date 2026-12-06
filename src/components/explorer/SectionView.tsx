/**
 * The top of a library section (Videos or Music): its two views, the button
 * that adds a folder, and the folders already in it. A section with no
 * folders asks for one instead.
 */
import { Film, FolderPlus, Music, X } from "lucide-react";
import { folderLabels, type LibraryFolder, type Section } from "../../utils/library";
import { libraryText } from "../../utils/libraryText";

export type SectionTab = "folders" | "all" | "songs";

export const SECTION_TABS: Record<Section, readonly SectionTab[]> = {
  videos: ["folders", "all"],
  music: ["songs", "folders"],
};

export function SectionHeader({
  section,
  tab,
  folders,
  onTab,
  onAdd,
  onOpen,
  onRemove,
}: {
  section: Section;
  tab: SectionTab;
  folders: LibraryFolder[];
  onTab: (tab: SectionTab) => void;
  onAdd: () => void;
  onOpen: (folder: LibraryFolder) => void;
  onRemove: (folder: LibraryFolder) => void;
}) {
  const t = libraryText();
  const labels = folderLabels(folders);
  return (
    <header className="explorer-head">
      <div className="explorer-head__row">
        <h1 className="explorer-head__title">{t.section[section]}</h1>
        <div className="explorer-tabs" role="tablist">
          {SECTION_TABS[section].map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              className="explorer-tabs__tab"
              aria-selected={tab === value}
              onClick={() => onTab(value)}
            >
              {t.tabs[value]}
            </button>
          ))}
        </div>
        <button type="button" className="explorer-head__add" onClick={onAdd}>
          <FolderPlus size={16} />
          <span>{t.addFolder}</span>
        </button>
      </div>
      <ul className="explorer-chips" aria-label={t.library}>
        {folders.map((folder) => (
          <li key={folder.path} className="explorer-chip" data-missing={folder.missing || undefined}>
            <button
              type="button"
              className="explorer-chip__name"
              disabled={folder.missing}
              title={folder.missing ? `${folder.path}\n${t.missing}` : folder.path}
              onClick={() => onOpen(folder)}
            >
              {labels.get(folder.path) ?? folder.name}
            </button>
            <button type="button" className="explorer-chip__remove" title={t.removeFolder(labels.get(folder.path) ?? folder.name)} aria-label={t.removeFolder(labels.get(folder.path) ?? folder.name)} onClick={() => onRemove(folder)}>
              <X size={13} />
            </button>
          </li>
        ))}
      </ul>
    </header>
  );
}

/** Shown where a section, or the whole library, has no folders yet. */
export function AskForFolder({ sections, onAdd }: { sections: readonly Section[]; onAdd: (section: Section) => void }) {
  const t = libraryText();
  const both = sections.length > 1;
  return (
    <div className="explorer-ask">
      <span className="explorer-ask__icon" aria-hidden="true">
        {sections[0] === "music" ? <Music size={30} strokeWidth={1.5} /> : <Film size={30} strokeWidth={1.5} />}
      </span>
      <strong className="explorer-ask__title">{both ? t.welcomeTitle : t.askTitle[sections[0]]}</strong>
      <span className="explorer-ask__text">{both ? t.welcomeText : t.askText}</span>
      <div className="explorer-ask__actions">
        {sections.map((section, index) => (
          <button key={section} type="button" className="explorer-ask__button" data-primary={index === 0 || undefined} onClick={() => onAdd(section)}>
            <FolderPlus size={16} />
            {t.addFolderTo[section]}
          </button>
        ))}
      </div>
    </div>
  );
}
