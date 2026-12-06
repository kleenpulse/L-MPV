/** Wording for Now Playing, in both interface languages. */
import { getEffectiveLocale } from "../i18n";

export interface NowPlayingText {
  view: string;
  upNext: string;
  playThis: (title: string) => string;
  shape: string;
  shapeLoading: string;
  visualsSection: string;
  visualsHint: string;
  strip: string;
  stripHint: string;
  backdrop: string;
  backdropHint: string;
  off: string;
  reset: string;
}

const TEXT: Record<"en" | "ru", NowPlayingText> = {
  en: {
    view: "Now playing",
    upNext: "Up next",
    playThis: (title) => `Play ${title}`,
    shape: "Position. The shape is how loud the song is from start to end.",
    shapeLoading: "Reading the song's shape…",
    visualsSection: "Now Playing visualizers",
    visualsHint: "What moves with a song in the full player. They read the song ahead of the playhead, so they stay on time at any volume, muted too.",
    strip: "Under the title",
    stripHint: "Beside the song's name and its shape.",
    backdrop: "Behind the view",
    backdropHint: "Light across the whole view, coloured by the art.",
    off: "Off",
    reset: "Back to the default",
  },
  ru: {
    view: "Сейчас играет",
    upNext: "Далее",
    playThis: (title) => `Включить «${title}»`,
    shape: "Позиция. Форма показывает громкость трека от начала до конца.",
    shapeLoading: "Читаю форму трека…",
    visualsSection: "Визуализаторы «Сейчас играет»",
    visualsHint: "То, что движется вместе с треком в полном плеере. Они читают трек наперёд, поэтому не отстают при любой громкости, даже без звука.",
    strip: "Под названием",
    stripHint: "Рядом с названием трека и его формой.",
    backdrop: "За всем видом",
    backdropHint: "Свет на весь вид в цветах обложки.",
    off: "Выкл.",
    reset: "Вернуть по умолчанию",
  },
};

export function nowPlayingText(): NowPlayingText {
  return TEXT[getEffectiveLocale() === "ru" ? "ru" : "en"];
}

export const NOW_PLAYING_TEXT = TEXT;
