/**
 * The Explorer's top bar: back, forward, up, where you are (starting at the
 * section, never at a drive), and view controls.
 */
import { ArrowUp, ChevronLeft, ChevronRight, LayoutGrid, List, RotateCw, Search } from "lucide-react";
import { libraryText } from "../../utils/libraryText";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

export type ExplorerSort = "name" | "date" | "size";
export type ExplorerLayout = "grid" | "list";

export interface TrailStep {
  name: string;
  /** Leaves the last step, where you already are, without one. */
  onClick?: () => void;
  title?: string;
}

export function CrumbBar({
  trail,
  canGoBack,
  canGoForward,
  canGoUp,
  viewTools,
  layout,
  sort,
  onBack,
  onForward,
  onUp,
  onRefresh,
  onSearch,
  onLayout,
  onSort,
}: {
  trail: TrailStep[];
  canGoBack: boolean;
  canGoForward: boolean;
  canGoUp: boolean;
  /** Sort and layout belong to pages that list files. */
  viewTools: boolean;
  layout: ExplorerLayout;
  sort: ExplorerSort;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onRefresh: () => void;
  onSearch: () => void;
  onLayout: (layout: ExplorerLayout) => void;
  onSort: (sort: ExplorerSort) => void;
}) {
  const t = libraryText();
  return (
    <div className="explorer-bar">
      <div className="explorer-bar__nav">
        <button type="button" className="explorer-bar__btn" onClick={onBack} disabled={!canGoBack} title={t.back}>
          <ChevronLeft size={18} />
        </button>
        <button type="button" className="explorer-bar__btn" onClick={onForward} disabled={!canGoForward} title={t.forward}>
          <ChevronRight size={18} />
        </button>
        <button type="button" className="explorer-bar__btn" onClick={onUp} disabled={!canGoUp} title={t.up}>
          <ArrowUp size={17} />
        </button>
      </div>

      <ol className="explorer-bar__crumbs">
        {trail.map((step, index) => (
          <li key={`${index}:${step.name}`}>
            {index > 0 && <ChevronRight size={13} className="explorer-bar__sep" aria-hidden="true" />}
            <button
              type="button"
              className="explorer-bar__crumb"
              data-last={index === trail.length - 1 || undefined}
              onClick={step.onClick}
              disabled={!step.onClick}
              title={step.title}
            >
              {step.name}
            </button>
          </li>
        ))}
      </ol>

      <div className="explorer-bar__tools">
        <button type="button" className="explorer-bar__search" onClick={onSearch} title={t.search}>
          <Search size={15} />
          <span>{t.searchPlaceholder}</span>
        </button>
        {viewTools && (
          <>
            <Select value={sort} onValueChange={(value) => onSort(value as ExplorerSort)}>
              <SelectTrigger className="explorer-bar__select" title={t.sortBy} aria-label={t.sortBy}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="name">{t.sortName}</SelectItem>
                <SelectItem value="date">{t.sortDate}</SelectItem>
                <SelectItem value="size">{t.sortSize}</SelectItem>
              </SelectContent>
            </Select>
            <div className="explorer-bar__segment" role="group">
              <button type="button" className="explorer-bar__btn" aria-pressed={layout === "grid"} onClick={() => onLayout("grid")} title={t.grid}>
                <LayoutGrid size={16} />
              </button>
              <button type="button" className="explorer-bar__btn" aria-pressed={layout === "list"} onClick={() => onLayout("list")} title={t.list}>
                <List size={16} />
              </button>
            </div>
          </>
        )}
        <button type="button" className="explorer-bar__btn" onClick={onRefresh} title={t.refresh}>
          <RotateCw size={15} />
        </button>
      </div>
    </div>
  );
}
