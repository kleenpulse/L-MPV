/**
 * A song's picture: its cover (embedded, or a cover file beside it), or,
 * when it has none, art made from the song itself: two colours from its name
 * and its shape drawn across them. Either way the picture lends Now Playing
 * its tint.
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useTile } from "../../../hooks/useExplorer";
import { bandsOf, withoutBands, type Bands } from "../../../utils/letterbox";
import { nameHash } from "../../../utils/songName";
import { shapeBars } from "../../../utils/songAnalysis";

export type Tint = readonly [number, number, number];

const ART_BARS = 28;

/** The two hues a song without a cover is drawn in. */
export function artHues(name: string): [number, number] {
  const hash = nameHash(name);
  const first = hash % 360;
  return [first, (first + 40 + ((hash >>> 9) % 80)) % 360];
}

function hslToRgb(hue: number, saturation: number, lightness: number): Tint {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const part = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const base = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60 ? [chroma, part, 0] : hue < 120 ? [part, chroma, 0] : hue < 180 ? [0, chroma, part] : hue < 240 ? [0, part, chroma] : hue < 300 ? [part, 0, chroma] : [chroma, 0, part];
  return [Math.round((r + base) * 255), Math.round((g + base) * 255), Math.round((b + base) * 255)];
}

/** The colour a picture leans to: an average that favours vivid pixels over greys. */
function tintOf(image: HTMLImageElement, bands: Bands | null): Tint | null {
  try {
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    // Only the picture itself, without the tile's black bands.
    const [left, top] = [(bands?.left ?? 0) / 100, (bands?.top ?? 0) / 100];
    const [width, height] = [image.naturalWidth * (1 - 2 * left), image.naturalHeight * (1 - 2 * top)];
    context.drawImage(image, image.naturalWidth * left, image.naturalHeight * top, width, height, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let [red, green, blue, weight] = [0, 0, 0, 0];
    for (let index = 0; index < data.length; index += 4) {
      const [r, g, b] = [data[index], data[index + 1], data[index + 2]];
      const high = Math.max(r, g, b);
      const low = Math.min(r, g, b);
      const vivid = high === 0 ? 0 : (high - low) / high;
      const amount = 0.05 + vivid * (high / 255);
      red += r * amount;
      green += g * amount;
      blue += b * amount;
      weight += amount;
    }
    return weight > 0 ? [Math.round(red / weight), Math.round(green / weight), Math.round(blue / weight)] : null;
  } catch {
    return null;
  }
}

export function SongArt({
  path,
  name,
  shape,
  onTint,
}: {
  path: string;
  name: string;
  shape: Uint8Array | null | undefined;
  onTint: (tint: Tint) => void;
}) {
  const url = useTile({ path, width: 640, square: true }, true);
  const hues = useMemo(() => artHues(name), [name]);
  const [bands, setBands] = useState<Bands | null>(null);
  const bars = useMemo(() => (shape ? shapeBars(shape, ART_BARS) : new Array<number>(ART_BARS).fill(0.1)), [shape]);

  // Without a cover the tint comes from the art's first colour.
  useEffect(() => {
    if (url === null) onTint(hslToRgb(hues[0], 0.55, 0.45));
  }, [url, hues, onTint]);

  if (url) {
    return (
      <img
        className="np-art"
        src={url}
        alt=""
        draggable={false}
        style={withoutBands(bands) as CSSProperties}
        onLoad={(event) => {
          const found = bandsOf(event.currentTarget);
          setBands(found);
          const tint = tintOf(event.currentTarget, found);
          if (tint) onTint(tint);
        }}
      />
    );
  }

  return (
    <div
      className="np-art np-art--made"
      data-loading={url === undefined || undefined}
      style={{ background: `linear-gradient(135deg, hsl(${hues[0]} 55% 42%), hsl(${hues[1]} 60% 22%))` }}
      aria-hidden="true"
    >
      <svg className="np-art__shape" viewBox={`0 0 ${ART_BARS * 2} 40`} preserveAspectRatio="none">
        {bars.map((level, index) => {
          const height = Math.max(1.2, level * 36);
          return <rect key={index} x={index * 2 + 0.4} y={(40 - height) / 2} width={1.2} height={height} rx={0.6} />;
        })}
      </svg>
    </div>
  );
}
