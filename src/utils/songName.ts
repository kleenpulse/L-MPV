/**
 * A song's name for display. Tags win. Without them the file name is cleaned
 * of what downloaders leave behind ("(MP3_320K)", "(256k)", "[HQ]",
 * underscores standing in for spaces and for characters a file name cannot
 * hold), and "Artist - Title" is read from it.
 */
import { stem } from "./library";

export interface SongName {
  title: string;
  artist: string;
}

/** Bitrate and quality tags that say nothing about the song. */
const LEFTOVERS = [
  /\((?:mp3|m4a|aac|opus|ogg|flac|wav)?[_ ]?\d{2,4}\s?k(?:bps)?\)/gi,
  /\[(?:hq|hd|4k|1080p|720p|\d{2,4}\s?k(?:bps)?)\]/gi,
  /\((?:hq|hd|audio|official audio|official video|official music video|lyrics?|lyric video|visuali[sz]er)\)/gi,
];

const SEPARATOR = " · ";

export function cleanSongFileName(fileStem: string): string {
  let name = fileStem;
  for (const pattern of LEFTOVERS) name = name.replace(pattern, " ");
  name = name
    // " _ " and "___" stood for a "|" or a run of names.
    .replace(/\s_+\s|_{2,}/g, SEPARATOR)
    // "Duty_ Mobile", "Season 8_ 2nd": a ":" a file name could not hold.
    .replace(/(\S)_\s/g, "$1: ")
    .replace(/_/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s·|:\-–—]+|[\s·|:\-–—]+$/g, "");
  return name || fileStem;
}

export function songName(path: string, tags?: { title?: string; artist?: string } | null): SongName {
  const tidy = (text?: string) => (text ?? "").replace(/\s{2,}/g, " ").trim();
  const title = tidy(tags?.title);
  const artist = tidy(tags?.artist);
  if (title) return { title, artist };
  const cleaned = cleanSongFileName(stem(path));
  if (artist) return { title: cleaned, artist };
  const split = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return split ? { artist: split[1].trim(), title: split[2].trim() } : { title: cleaned, artist: "" };
}

/** A steady number for a name, for colours and art that stay the same per song. */
export function nameHash(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
