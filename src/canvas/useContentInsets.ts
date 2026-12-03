import { useCallback, useRef, useState } from 'react';
import { alphaInsets } from '../geometry/contentBox';
import type { Insets } from '../geometry/contentBox';

/** Width in px of the canvas a picture is measured on: enough for a margin to within about 1%. */
const MEASURE_PX = 160;

/**
 * The picture stretched to a width x height box, as the canvas draws it (preserveAspectRatio="none"). Drawing the
 * file itself is not enough: Firefox keeps a file's own proportions in drawImage, so it would measure empty bands
 * that the canvas does not show.
 */
async function stretchedPicture(url: string, width: number, height: number): Promise<string> {
  const svg = new DOMParser().parseFromString(await (await fetch(url)).text(), 'image/svg+xml').documentElement;
  if (svg.localName !== 'svg') return url;
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  return URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
}

/** Draws a picture as the canvas shows it (stretched to the box) and measures its transparent margins. */
async function measure(url: string, aspect: number): Promise<Insets | null> {
  const canvas = document.createElement('canvas');
  canvas.width = MEASURE_PX;
  canvas.height = Math.max(8, Math.min(4 * MEASURE_PX, Math.round(MEASURE_PX / aspect)));
  const src = await stretchedPicture(url, canvas.width, canvas.height).catch(() => url);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return alphaInsets(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  } finally {
    if (src !== url) URL.revokeObjectURL(src);
  }
}

/**
 * The visible part of each shape picture, measured once per picture and box shape. Until a picture is measured,
 * or when it cannot be, there are no insets and the whole box is used.
 */
export function useContentInsets(): (url: string | undefined, w: number, h: number) => Insets | undefined {
  const cache = useRef(new Map<string, Insets | null | 'pending'>());
  const [, setVersion] = useState(0);
  return useCallback((url, w, h) => {
    if (!url || !(w > 0) || !(h > 0)) return undefined;
    const aspect = w / h;
    const key = `${url}|${aspect.toFixed(2)}`;
    const known = cache.current.get(key);
    if (known === undefined) {
      cache.current.set(key, 'pending');
      measure(url, aspect)
        .catch(() => null)
        .then((insets) => { cache.current.set(key, insets); setVersion((v) => v + 1); });
      return undefined;
    }
    return known === 'pending' || known === null ? undefined : known;
  }, []);
}
