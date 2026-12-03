/** Largest side, in px, of a photo inside a saved picture. A shape is shown at about 50-100 px, while some
 * templates embed a 1000 px photo of about 1 MB. */
export const PHOTO_SIZE = 300;
/** Largest side, in px, of a photo inside a shape file (public/polymerShapes, see scripts/compact-shapes.ts): large
 * enough for a 1x1 shape at the highest zoom on a high-DPI screen. */
export const SHAPE_PHOTO_SIZE = 500;

const PHOTO = /(data:image\/png;base64,)((?:[A-Za-z0-9+/=\s]|&#1[03];)+)/g;

/** Base64 PNG in, smaller base64 PNG out; null keeps the photo as it is. */
export type ResizePhoto = (base64: string) => Promise<string | null>;

/** Replaces every embedded PNG photo of an SVG with a smaller copy. A photo that cannot be made smaller is kept:
 * a large picture is better than a wrong one. */
export async function compactPhotos(svg: string, resize: ResizePhoto): Promise<string> {
  const found = [...svg.matchAll(PHOTO)];
  if (found.length === 0) return svg;
  const smaller = await Promise.all(found.map(async (m) => {
    try { return await resize(m[2].replace(/&#1[03];|\s/g, '')); } catch { return null; }
  }));
  let i = 0;
  return svg.replace(PHOTO, (whole, prefix: string) => {
    const s = smaller[i++];
    return s === null ? whole : `${prefix}${s}`;
  });
}

/** In the browser: draws the photo on a canvas at most PHOTO_SIZE px wide or high. */
export const resizePhotoInBrowser: ResizePhoto = async (base64) => {
  const img = new Image();
  img.src = `data:image/png;base64,${base64}`;
  await img.decode();
  const k = PHOTO_SIZE / Math.max(img.naturalWidth, img.naturalHeight);
  if (!(k < 1)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
};
