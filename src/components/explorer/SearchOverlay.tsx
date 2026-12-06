/**
 * Search across pinned and usual folders. Opens on any typed letter, starts
 * with that letter, and is driven from the keyboard: arrows move, Enter opens.
 */
import { useEffect, useRef, useState } from "react";
import { Clapperboard, Folder, Music2, Search } from "lucide-react";
import { libraryApi, parentOf, type SearchHit } from "../../utils/library";
import { libraryText } from "../../utils/libraryText";

export function SearchOverlay({
  initial,
  onClose,
  onPick,
}: {
  initial: string;
  onClose: () => void;
  onPick: (hit: SearchHit) => void;
}) {
  const t = libraryText();
  const [query, setQuery] = useState(initial);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  useEffect(() => {
    const words = query.trim();
    if (!words) {
      setHits([]);
      setAsked("");
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      setBusy(true);
      libraryApi
        .search(words)
        .then((found) => {
          if (!live) return;
          setHits(found);
          setAsked(words);
          setActive(0);
        })
        .catch(() => live && setHits([]))
        .finally(() => live && setBusy(false));
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    list.current?.querySelector(`[data-hit="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      className="explorer-search"
      role="dialog"
      aria-label={t.searchPlaceholder}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="explorer-search__panel">
        <label className="explorer-search__field">
          <Search size={17} />
          <input
            ref={input}
            value={query}
            placeholder={t.searchPlaceholder}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onClose();
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((index) => Math.min(hits.length - 1, index + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((index) => Math.max(0, index - 1));
              } else if (event.key === "Enter" && hits[active]) {
                event.preventDefault();
                onPick(hits[active]);
              }
              event.stopPropagation();
            }}
          />
        </label>
        <ol className="explorer-search__hits" ref={list}>
          {hits.map((hit, index) => (
            <li key={hit.path}>
              <button
                type="button"
                className="explorer-search__hit"
                data-hit={index}
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => onPick(hit)}
              >
                <span className="explorer-search__icon">
                  {hit.kind === "directory" ? <Folder size={16} /> : hit.kind === "audio" ? <Music2 size={16} /> : <Clapperboard size={16} />}
                </span>
                <span className="explorer-search__name">{hit.name}</span>
                <span className="explorer-search__where">{parentOf(hit.path)}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="explorer-search__note">
          {busy && !hits.length ? t.searchBuilding : asked && !hits.length && !busy ? t.searchNothing : !query.trim() ? t.searchWhere : t.searchKeys}
        </p>
      </div>
    </div>
  );
}
