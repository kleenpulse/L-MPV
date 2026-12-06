/** Wording for Cut files, in both interface languages. */
import { getEffectiveLocale } from "../i18n";
import { APP_NAME } from "./auraName";

interface CutsText {
  name: string;
  tipNone: string;
  tipPlaying: (title: string) => string;
  tipWhole: (count: number) => string;
  close: string;
  about: string;
  needsFile: string;
  playsAs: string;
  wholeFilm: string;
  myCut: string;
  untitled: string;
  skips: (count: number) => string;
  notes: (count: number) => string;
  by: (author: string) => string;
  ownOrder: string;
  remove: (title: string) => string;
  confirmRemove: (title: string) => string;
  editing: string;
  title: string;
  skipFromHere: string;
  skipToHere: (from: string) => string;
  cancelMark: string;
  skipped: string;
  noSkips: string;
  restore: (range: string) => string;
  goTo: (time: string) => string;
  ownOrderText: string;
  notesSection: string;
  notePlaceholder: string;
  addNote: string;
  removeNote: (time: string) => string;
  newCut: string;
  open: string;
  save: string;
  yourName: string;
  fileKind: string;
  readingAudio: string;
  playing: (title: string) => string;
  playingWhole: string;
  noCuts: string;
  markSet: (time: string) => string;
  markCleared: string;
  skipDone: (amount: string) => string;
  restored: string;
  nothingLeft: string;
  noteAdded: (time: string) => string;
  created: (title: string) => string;
  added: (title: string) => string;
  addedShifted: (title: string, amount: string) => string;
  saved: string;
  removed: (title: string) => string;
  notACut: string;
  notThisFilm: string;
  tooMany: string;
  failed: string;
}

/** Russian has three plural forms: 1 пропуск, 2 пропуска, 5 пропусков. */
function ruPlural(count: number, one: string, few: string, many: string): string {
  const tens = count % 100;
  const units = count % 10;
  if (tens >= 11 && tens <= 14) return many;
  if (units === 1) return one;
  if (units >= 2 && units <= 4) return few;
  return many;
}

const TEXT: Record<"en" | "ru", CutsText> = {
  en: {
    name: "Cut files",
    tipNone: "Cut files: play this film your way.\nRight click: cut / whole film",
    tipPlaying: (title) => `Cut files: playing "${title}".\nRight click: cut / whole film`,
    tipWhole: (count) =>
      `Cut files: ${count === 1 ? "1 cut" : `${count} cuts`} for this film, playing whole.\nRight click: cut / whole film`,
    close: "Close",
    about:
      "A cut is a list of what to play and what to skip, with notes along the way. It never holds any of the film, so it is safe to pass on: the other person plays it on their own copy.",
    needsFile: "Cut files work with files on this computer.",
    playsAs: "This film plays as",
    wholeFilm: "The whole film",
    myCut: "My cut",
    untitled: "Untitled cut",
    skips: (count) => (count === 1 ? "1 skip" : `${count} skips`),
    notes: (count) => (count === 1 ? "1 note" : `${count} notes`),
    by: (author) => `by ${author}`,
    ownOrder: "own order",
    remove: (title) => `Remove ${title}`,
    confirmRemove: (title) => `Press again to remove ${title}`,
    editing: "This cut",
    title: "Name of the cut",
    skipFromHere: "Skip from here",
    skipToHere: (from) => `Skip to here, from ${from}`,
    cancelMark: "Forget the start",
    skipped: "Skipped",
    noSkips: "Nothing is skipped yet. Play to where a skip should begin and press Skip from here.",
    restore: (range) => `Put back ${range}`,
    goTo: (time) => `Go to ${time}`,
    ownOrderText: "This cut plays its parts in an order of its own. The order is edited in the cut file.",
    notesSection: "Notes",
    notePlaceholder: "A note for this moment",
    addNote: "Add the note here",
    removeNote: (time) => `Remove the note at ${time}`,
    newCut: "Start a new cut",
    open: "Open a cut file",
    save: "Save this cut to a file",
    yourName: "Your name, for the file",
    fileKind: `${APP_NAME} cut`,
    readingAudio: "Cut files: reading the audio to line the copies up",
    playing: (title) => `Playing the cut "${title}"`,
    playingWhole: "Playing the whole film",
    noCuts: "Cut files: no cuts for this film yet",
    markSet: (time) => `Skip starts at ${time}. Press again where it ends`,
    markCleared: "Skip start forgotten",
    skipDone: (amount) => `Skipped ${amount}`,
    restored: "Put back",
    nothingLeft: "That would leave nothing to play",
    noteAdded: (time) => `Note added at ${time}`,
    created: (title) => `New cut: ${title}`,
    added: (title) => `Cut added: ${title}`,
    addedShifted: (title, amount) => `Cut added: ${title}, shifted ${amount}`,
    saved: "Cut saved",
    removed: (title) => `${title} removed`,
    notACut: "This is not a cut file",
    notThisFilm: "This cut does not line up with this copy of the film",
    tooMany: "This film already has as many cuts as it can hold",
    failed: "Cut files: that did not work",
  },
  ru: {
    name: "Монтажные файлы",
    tipNone: "Монтажные файлы: смотрите фильм по-своему.\nПКМ: монтаж / весь фильм",
    tipPlaying: (title) => `Монтажные файлы: идёт «${title}».\nПКМ: монтаж / весь фильм`,
    tipWhole: (count) =>
      `Монтажные файлы: ${count} ${ruPlural(count, "монтаж", "монтажа", "монтажей")} для этого фильма, идёт весь фильм.\nПКМ: монтаж / весь фильм`,
    close: "Закрыть",
    about:
      "Монтаж — это список того, что показывать и что пропускать, с заметками по ходу. В нём нет ни кадра фильма, поэтому его можно передавать: другой человек включит его на своей копии.",
    needsFile: "Монтажные файлы работают с файлами на этом компьютере.",
    playsAs: "Этот фильм идёт как",
    wholeFilm: "Весь фильм",
    myCut: "Мой монтаж",
    untitled: "Монтаж без названия",
    skips: (count) => `${count} ${ruPlural(count, "пропуск", "пропуска", "пропусков")}`,
    notes: (count) => `${count} ${ruPlural(count, "заметка", "заметки", "заметок")}`,
    by: (author) => `автор: ${author}`,
    ownOrder: "свой порядок",
    remove: (title) => `Удалить: ${title}`,
    confirmRemove: (title) => `Нажмите ещё раз, чтобы удалить: ${title}`,
    editing: "Этот монтаж",
    title: "Название монтажа",
    skipFromHere: "Пропускать отсюда",
    skipToHere: (from) => `Пропустить досюда, от ${from}`,
    cancelMark: "Забыть начало",
    skipped: "Пропущено",
    noSkips: "Пока ничего не пропущено. Дойдите до начала пропуска и нажмите «Пропускать отсюда».",
    restore: (range) => `Вернуть ${range}`,
    goTo: (time) => `Перейти к ${time}`,
    ownOrderText: "Этот монтаж показывает части в своём порядке. Порядок меняется в файле монтажа.",
    notesSection: "Заметки",
    notePlaceholder: "Заметка к этому моменту",
    addNote: "Добавить заметку сюда",
    removeNote: (time) => `Удалить заметку на ${time}`,
    newCut: "Начать новый монтаж",
    open: "Открыть файл монтажа",
    save: "Сохранить этот монтаж в файл",
    yourName: "Ваше имя, для файла",
    fileKind: `Монтаж ${APP_NAME}`,
    readingAudio: "Монтажные файлы: анализ звука, чтобы совместить копии",
    playing: (title) => `Идёт монтаж «${title}»`,
    playingWhole: "Идёт весь фильм",
    noCuts: "Монтажные файлы: для этого фильма пока нет монтажей",
    markSet: (time) => `Пропуск начинается на ${time}. Нажмите ещё раз там, где он кончается`,
    markCleared: "Начало пропуска забыто",
    skipDone: (amount) => `Пропущено ${amount}`,
    restored: "Возвращено",
    nothingLeft: "Тогда показывать будет нечего",
    noteAdded: (time) => `Заметка добавлена на ${time}`,
    created: (title) => `Новый монтаж: ${title}`,
    added: (title) => `Монтаж добавлен: ${title}`,
    addedShifted: (title, amount) => `Монтаж добавлен: ${title}, сдвиг ${amount}`,
    saved: "Монтаж сохранён",
    removed: (title) => `${title}: удалено`,
    notACut: "Это не файл монтажа",
    notThisFilm: "Этот монтаж не совпадает с этой копией фильма",
    tooMany: "У этого фильма уже максимум монтажей",
    failed: "Монтажные файлы: не получилось",
  },
};

export function cutsText(): CutsText {
  return TEXT[getEffectiveLocale() === "ru" ? "ru" : "en"];
}
