/** Wording for the mini player, in both interface languages. */
import { getEffectiveLocale } from "../i18n";

export interface MiniPlayerText {
  shrink: string;
  expand: string;
  stop: string;
  play: string;
  pause: string;
  previous: string;
  next: string;
  seek: string;
  card: string;
}

const TEXT: Record<"en" | "ru", MiniPlayerText> = {
  en: {
    shrink: "Keep playing in a small card and browse the library",
    expand: "Back to the full player",
    stop: "Stop",
    play: "Play",
    pause: "Pause",
    previous: "Previous",
    next: "Next",
    seek: "Position",
    card: "Mini player. Drag it to any corner; double-click the picture for the full player.",
  },
  ru: {
    shrink: "Играть в маленькой карточке и открыть медиатеку",
    expand: "Вернуться к полному плееру",
    stop: "Остановить",
    play: "Воспроизвести",
    pause: "Пауза",
    previous: "Предыдущий",
    next: "Следующий",
    seek: "Позиция",
    card: "Мини-плеер. Перетащите его в любой угол; двойной щелчок по картинке открывает полный плеер.",
  },
};

export function miniPlayerText(): MiniPlayerText {
  return TEXT[getEffectiveLocale() === "ru" ? "ru" : "en"];
}

export const MINI_PLAYER_TEXT = TEXT;
