/**
 * Hooks behind the Explorer: where it is (with back and forward), whether a
 * tile is on screen, and a tile's picture and tags once it is.
 */
import { useCallback, useEffect, useRef, useState, type RefCallback } from "react";
import { bindExplorerHistoryMouse, commitExplorerHistory, type ExplorerHistory, type ExplorerHistoryMove } from "../utils/explorerHistory";
import {
  libraryApi,
  loadTile,
  pathKey,
  peekTile,
  releaseTile,
  tileKey,
  type LibraryListing,
  type Section,
  type TileRequest,
} from "../utils/library";

// ─── On screen ─────────────────────────────────────────

const watchers = new WeakMap<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | null = null;

function sharedObserver(): IntersectionObserver {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) watchers.get(entry.target)?.(entry.isIntersecting);
    },
    // Start a little before a tile scrolls in, so its picture is ready on arrival.
    { rootMargin: "240px 0px" },
  );
  return observer;
}

export function useInView<T extends Element>(): [RefCallback<T>, boolean] {
  const [visible, setVisible] = useState(false);
  const current = useRef<T | null>(null);
  const ref = useCallback((node: T | null) => {
    if (current.current) {
      sharedObserver().unobserve(current.current);
      watchers.delete(current.current);
    }
    current.current = node;
    if (node) {
      watchers.set(node, setVisible);
      sharedObserver().observe(node);
    }
  }, []);
  return [ref, visible];
}

// ─── Pictures and tags ─────────────────────────────────

/** A tile's picture: a URL, null when the file has none, undefined while unknown. */
export function useTile(request: TileRequest | null, visible: boolean): string | null | undefined {
  const key = request ? tileKey(request) : "";
  const [url, setUrl] = useState<string | null | undefined>(() => (request ? peekTile(request) : undefined));
  const requestRef = useRef(request);
  requestRef.current = request;
  useEffect(() => {
    const wanted = requestRef.current;
    if (!wanted) {
      setUrl(undefined);
      return;
    }
    const cached = peekTile(wanted);
    if (cached !== undefined) {
      setUrl(cached);
      return;
    }
    setUrl(undefined);
    if (!visible) return;
    let live = true;
    void loadTile(wanted).then((value) => {
      if (live) setUrl(value);
    });
    return () => {
      live = false;
      releaseTile(wanted);
    };
  }, [key, visible]);
  return url;
}

interface Batcher<T> {
  peek(key: string): T | undefined;
  get(key: string): Promise<T | undefined>;
}

export function useBatched<T>(batcher: Batcher<T>, key: string | null, visible: boolean): T | undefined {
  const [value, setValue] = useState<T | undefined>(() => (key ? batcher.peek(key) : undefined));
  useEffect(() => {
    if (!key) return;
    const known = batcher.peek(key);
    if (known !== undefined) {
      setValue(known);
      return;
    }
    if (!visible) return;
    let live = true;
    void batcher.get(key).then((found) => {
      if (live) setValue(found);
    });
    return () => {
      live = false;
    };
  }, [batcher, key, visible]);
  return value;
}

// ─── Where the Explorer is ─────────────────────────────

export type ExplorerRoute =
  | { kind: "home" }
  | { kind: "section"; section: Section }
  | { kind: "folder"; section: Section; path: string };

const HOME = "aura:home";
const SECTION = "aura:section:";
const FOLDER = "aura:folder:";

/** Routes travel through the shared history helper as plain strings. */
export function routeKey(route: ExplorerRoute): string {
  if (route.kind === "home") return HOME;
  if (route.kind === "section") return SECTION + route.section;
  return `${FOLDER}${route.section}|${route.path}`;
}

export function parseRoute(key: string): ExplorerRoute {
  if (key.startsWith(SECTION)) {
    const section = key.slice(SECTION.length);
    if (section === "videos" || section === "music") return { kind: "section", section };
  }
  if (key.startsWith(FOLDER)) {
    const rest = key.slice(FOLDER.length);
    const bar = rest.indexOf("|");
    const section = rest.slice(0, bar);
    if (bar > 0 && (section === "videos" || section === "music")) return { kind: "folder", section, path: rest.slice(bar + 1) };
  }
  return { kind: "home" };
}

/**
 * Back and forward follow the drawer Explorer's rules (`explorerHistory.ts`):
 * only a place that opened is recorded, so a failed or overtaken load never
 * moves the cursor. Mouse buttons 4 and 5 go back and forward.
 */
export function useExplorerNav(active: boolean) {
  const [route, setRoute] = useState<ExplorerRoute>({ kind: "home" });
  const [listing, setListing] = useState<LibraryListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Goes up on every refresh, so pages that read their own data read again. */
  const [version, setVersion] = useState(0);
  const [navigation, setNavigation] = useState({ canGoBack: false, canGoForward: false });
  const history = useRef<ExplorerHistory>({ paths: [], index: -1 });
  const pendingIndex = useRef<number | null>(null);
  const request = useRef(0);
  /** The first "last seen" of each folder this session, so a refresh keeps its new marks. */
  const firstSeen = useRef(new Map<string, number>());
  const location = useRef<string>(HOME);

  const commit = useCallback((where: string, move: ExplorerHistoryMove) => {
    history.current = commitExplorerHistory(history.current, where, move);
    location.current = where;
    setNavigation({
      canGoBack: history.current.index > 0,
      canGoForward: history.current.index < history.current.paths.length - 1,
    });
  }, []);

  const read = useCallback(
    async (where: string, move: ExplorerHistoryMove) => {
      const sequence = ++request.current;
      pendingIndex.current = move.kind === "traverse" ? move.index : null;
      setError(null);
      if (move.kind === "refresh") setVersion((value) => value + 1);
      const next = parseRoute(where);
      if (next.kind !== "folder") {
        commit(where, move);
        setRoute(next);
        setListing(null);
        setLoading(false);
        pendingIndex.current = null;
        return;
      }
      setLoading(true);
      try {
        const result = await libraryApi.list(next.path, move.kind !== "refresh");
        if (sequence !== request.current) return;
        const key = pathKey(result.path);
        if (!firstSeen.current.has(key)) firstSeen.current.set(key, result.lastSeen);
        const opened: ExplorerRoute = { kind: "folder", section: next.section, path: result.path };
        commit(routeKey(opened), move);
        setListing({ ...result, lastSeen: firstSeen.current.get(key) ?? result.lastSeen });
        setRoute(opened);
      } catch (failure) {
        if (sequence === request.current) setError(String(failure));
      } finally {
        if (sequence === request.current) {
          pendingIndex.current = null;
          setLoading(false);
        }
      }
    },
    [commit],
  );

  const go = useCallback((to: ExplorerRoute) => read(routeKey(to), { kind: "push" }), [read]);
  const refresh = useCallback(() => read(location.current, { kind: "refresh" }), [read]);
  const traverse = useCallback(
    (direction: -1 | 1) => {
      const index = (pendingIndex.current ?? history.current.index) + direction;
      const where = history.current.paths[index];
      return where === undefined ? Promise.resolve() : read(where, { kind: "traverse", index });
    },
    [read],
  );
  const back = useCallback(() => traverse(-1), [traverse]);
  const forward = useCallback(() => traverse(1), [traverse]);

  useEffect(() => {
    if (history.current.index < 0) void read(HOME, { kind: "push" });
  }, [read]);

  useEffect(() => {
    if (!active) return;
    return bindExplorerHistoryMouse(window, (direction) => void traverse(direction));
  }, [active, traverse]);

  return { route, listing, loading, error, version, go, back, forward, refresh, ...navigation };
}
