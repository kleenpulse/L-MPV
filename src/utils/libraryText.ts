/** Wording for the Explorer, in both interface languages. */
import { getEffectiveLocale } from "../i18n";

export interface LibraryText {
  home: string;
  library: string;
  section: Record<"videos" | "music", string>;
  tabs: { folders: string; all: string; songs: string };
  addFolder: string;
  addFolderTo: Record<"videos" | "music", string>;
  removeFolder: (name: string) => string;
  added: (name: string) => string;
  askTitle: Record<"videos" | "music", string>;
  askText: string;
  nothingHere: Record<"videos" | "music", string>;
  playlists: string;
  settings: string;
  collapseRail: string;
  expandRail: string;
  missing: string;
  back: string;
  forward: string;
  up: string;
  refresh: string;
  search: string;
  grid: string;
  list: string;
  sortBy: string;
  sortName: string;
  sortDate: string;
  sortSize: string;
  continueWatching: string;
  welcomeTitle: string;
  welcomeText: string;
  openFile: string;
  progress: (at: string, of: string) => string;
  left: (minutes: number) => string;
  videos: (count: number) => string;
  songs: (count: number) => string;
  folders: (count: number) => string;
  watchedOf: (watched: number, total: number) => string;
  emptyFolder: string;
  nothingPlayable: string;
  manyMore: string;
  newHere: string;
  watched: string;
  nowPlaying: string;
  truncated: (count: number) => string;
  cannotOpen: string;
  searchPlaceholder: string;
  searchBuilding: string;
  searchNothing: string;
  searchWhere: string;
  searchKeys: string;
  selected: (count: number) => string;
  playThese: string;
  saveAsPlaylist: string;
  clearSelection: string;
  savedPlaylist: (name: string) => string;
  playlistItems: (count: number) => string;
  noPlaylists: string;
  play: string;
  playNext: string;
  addedNext: (name: string) => string;
  showInExplorer: string;
  mediaInfo: string;
  openFolder: string;
}

function ruPlural(count: number, one: string, few: string, many: string): string {
  const tens = count % 100;
  const units = count % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  if (units >= 2 && units <= 4) return few;
  return many;
}

const en = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const ru = (count: number, one: string, few: string, many: string) => `${count} ${ruPlural(count, one, few, many)}`;

const TEXT: Record<"en" | "ru", LibraryText> = {
  en: {
    home: "Home",
    library: "Your library",
    section: { videos: "Videos", music: "Music" },
    tabs: { folders: "Folders", all: "All videos", songs: "Songs" },
    addFolder: "Add folder",
    addFolderTo: { videos: "Add a videos folder", music: "Add a music folder" },
    removeFolder: (name) => `Take ${name} out of the library`,
    added: (name) => `Added ${name}`,
    askTitle: { videos: "Where do your videos live?", music: "Where does your music live?" },
    askText: "Add a folder and everything in it shows up here, grouped. Nothing is moved or copied.",
    nothingHere: { videos: "No videos in these folders yet.", music: "No songs in these folders yet." },
    playlists: "Playlists",
    settings: "Settings",
    collapseRail: "Narrow the side bar",
    expandRail: "Widen the side bar",
    missing: "Not found",
    back: "Back",
    forward: "Forward",
    up: "Up one folder",
    refresh: "Look again",
    search: "Search your library (or just start typing)",
    grid: "Tiles",
    list: "List",
    sortBy: "Order",
    sortName: "Name",
    sortDate: "Newest first",
    sortSize: "Largest first",
    continueWatching: "Continue",
    welcomeTitle: "Show Aura play where your media lives",
    welcomeText: "Pick the folders that hold your films and your music. Aura play groups everything inside them here.",
    openFile: "Open a file",
    progress: (at, of) => `${at} of ${of}`,
    left: (minutes) => (minutes < 1 ? "under a minute left" : `${minutes} min left`),
    videos: (count) => en(count, "video", "videos"),
    songs: (count) => en(count, "song", "songs"),
    folders: (count) => en(count, "folder", "folders"),
    watchedOf: (watched, total) => `${watched} of ${total} watched`,
    emptyFolder: "Empty",
    nothingPlayable: "Nothing to play in this folder.",
    manyMore: "many",
    newHere: "New since your last visit",
    watched: "Watched",
    nowPlaying: "Playing now",
    truncated: (count) => `Showing the first ${count} items.`,
    cannotOpen: "This folder can't be opened.",
    searchPlaceholder: "Search films, songs and folders",
    searchBuilding: "Looking through your folders…",
    searchNothing: "Nothing by that name in your library.",
    searchWhere: "Searches the folders in Videos and Music.",
    searchKeys: "↑↓ to move · Enter to open · Esc to close",
    selected: (count) => en(count, "file chosen", "files chosen"),
    playThese: "Play these",
    saveAsPlaylist: "Save as a playlist",
    clearSelection: "Clear",
    savedPlaylist: (name) => `Saved as the playlist “${name}”`,
    playlistItems: (count) => en(count, "item", "items"),
    noPlaylists: "No saved playlists",
    play: "Play",
    playNext: "Play next",
    addedNext: (name) => `Next up: ${name}`,
    showInExplorer: "Show in Windows Explorer",
    mediaInfo: "Media info",
    openFolder: "Open",
  },
  ru: {
    home: "Главная",
    library: "Ваша медиатека",
    section: { videos: "Видео", music: "Музыка" },
    tabs: { folders: "Папки", all: "Все видео", songs: "Треки" },
    addFolder: "Добавить папку",
    addFolderTo: { videos: "Добавить папку с видео", music: "Добавить папку с музыкой" },
    removeFolder: (name) => `Убрать «${name}» из медиатеки`,
    added: (name) => `Добавлено: ${name}`,
    askTitle: { videos: "Где лежат ваши видео?", music: "Где лежит ваша музыка?" },
    askText: "Добавьте папку — всё, что в ней есть, появится здесь, по группам. Файлы никуда не перемещаются и не копируются.",
    nothingHere: { videos: "В этих папках пока нет видео.", music: "В этих папках пока нет треков." },
    playlists: "Плейлисты",
    settings: "Настройки",
    collapseRail: "Сузить боковую панель",
    expandRail: "Расширить боковую панель",
    missing: "Не найдено",
    back: "Назад",
    forward: "Вперёд",
    up: "На папку выше",
    refresh: "Обновить",
    search: "Поиск по медиатеке (или просто начните печатать)",
    grid: "Плитки",
    list: "Список",
    sortBy: "Порядок",
    sortName: "По имени",
    sortDate: "Сначала новые",
    sortSize: "Сначала большие",
    continueWatching: "Продолжить",
    welcomeTitle: "Покажите Aura play, где лежат ваши файлы",
    welcomeText: "Выберите папки с фильмами и музыкой. Aura play соберёт здесь всё, что в них лежит.",
    openFile: "Открыть файл",
    progress: (at, of) => `${at} из ${of}`,
    left: (minutes) => (minutes < 1 ? "осталось меньше минуты" : `осталось ${minutes} мин`),
    videos: (count) => ru(count, "видео", "видео", "видео"),
    songs: (count) => ru(count, "трек", "трека", "треков"),
    folders: (count) => ru(count, "папка", "папки", "папок"),
    watchedOf: (watched, total) => `просмотрено ${watched} из ${total}`,
    emptyFolder: "Пусто",
    nothingPlayable: "В этой папке нечего воспроизвести.",
    manyMore: "много",
    newHere: "Появилось после вашего прошлого визита",
    watched: "Просмотрено",
    nowPlaying: "Сейчас играет",
    truncated: (count) => `Показаны первые ${count}.`,
    cannotOpen: "Эту папку не удалось открыть.",
    searchPlaceholder: "Поиск фильмов, треков и папок",
    searchBuilding: "Просматриваю ваши папки…",
    searchNothing: "В медиатеке ничего с таким именем.",
    searchWhere: "Ищет в папках из разделов «Видео» и «Музыка».",
    searchKeys: "↑↓ — выбор · Enter — открыть · Esc — закрыть",
    selected: (count) => `Выбрано: ${count}`,
    playThese: "Воспроизвести",
    saveAsPlaylist: "Сохранить как плейлист",
    clearSelection: "Сбросить",
    savedPlaylist: (name) => `Сохранено как плейлист «${name}»`,
    playlistItems: (count) => ru(count, "файл", "файла", "файлов"),
    noPlaylists: "Нет сохранённых плейлистов",
    play: "Воспроизвести",
    playNext: "Следующим",
    addedNext: (name) => `Следующим: ${name}`,
    showInExplorer: "Показать в Проводнике",
    mediaInfo: "Сведения о файле",
    openFolder: "Открыть",
  },
};

export function libraryText(): LibraryText {
  return TEXT[getEffectiveLocale() === "ru" ? "ru" : "en"];
}

export const LIBRARY_TEXT = TEXT;
