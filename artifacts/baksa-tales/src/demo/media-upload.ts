/**
 * Photo upload (scripts 024/025, 035): resize and compress in the browser (see
 * shrinkPhoto), then upload into the maker's own folder in the public "maker-media"
 * bucket. Returns the public address, which the server checks is in that folder.
 */
import { supabaseClient } from './live-api';

export interface MediaTarget { bucket: string; folder: string; publicBase: string }

/** Aim for photos that look sharp on a phone or laptop but stay light (bug #10). */
const TARGET_BYTES = 350 * 1024;

/**
 * Resize and compress a photo in the browser before it is uploaded:
 * - turned the right way up (phone photos carry their rotation separately);
 * - at most `max` pixels on the long side, scaled down in halves for a clean result;
 * - WebP where the browser can make it (JPEG otherwise, e.g. older Safari), lowering
 *   the quality step by step until the file is about 350 KB or less;
 * - a photo that is already small and light is still re-saved (this also removes
 *   location and camera details from it).
 */
export async function shrinkPhoto(file: Blob, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  // Halve repeatedly while far bigger than the target, then draw at the final size.
  let src: CanvasImageSource = bmp, sw = bmp.width, sh = bmp.height;
  while (sw / 2 >= w * 1.5) {
    const half = document.createElement('canvas'); half.width = Math.round(sw / 2); half.height = Math.round(sh / 2);
    const hx = half.getContext('2d')!; hx.imageSmoothingQuality = 'high'; hx.drawImage(src, 0, 0, half.width, half.height);
    src = half; sw = half.width; sh = half.height;
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d')!; cx.imageSmoothingQuality = 'high';
  cx.fillStyle = '#FFFFFF'; cx.fillRect(0, 0, w, h); // transparent PNGs get a white background, not black
  cx.drawImage(src, 0, 0, w, h);
  bmp.close?.();
  const encode = (type: string, q: number) => new Promise<Blob>((ok, bad) => c.toBlob(b => b ? ok(b) : bad(new Error('Photo could not be read')), type, q));
  let type = 'image/webp';
  let out = await encode(type, 0.84);
  if (out.type !== 'image/webp') { type = 'image/jpeg'; out = await encode(type, 0.84); } // browser can't make WebP
  for (const q of [0.76, 0.68, 0.6]) { if (out.size <= TARGET_BYTES) break; out = await encode(type, q); }
  return out;
}

/** Uploads each photo into <folder>/<area>/; returns the public addresses and how many failed. */
export async function uploadPhotos(files: File[], media: MediaTarget, area: string): Promise<{ urls: string[]; failed: number }> {
  const supabase = await supabaseClient();
  if (!supabase) return { urls: [], failed: files.length };
  const urls: string[] = []; let failed = 0;
  for (const file of files) {
    try {
      if (file.size > 25 * 1024 * 1024 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || 'image/jpeg')) throw new Error('not a photo');
      const blob = await shrinkPhoto(file);
      const jpeg = blob.type === 'image/jpeg';
      const name = `${area}/${crypto.randomUUID()}.${jpeg ? 'jpg' : 'webp'}`;
      const up = await supabase.storage.from(media.bucket).upload(`${media.folder}/${name}`, blob, { contentType: jpeg ? 'image/jpeg' : 'image/webp', upsert: false, cacheControl: '31536000' });
      if (up.error) throw up.error;
      urls.push(media.publicBase + name);
    } catch (e) { console.warn('photo upload failed', e); failed++; }
  }
  return { urls, failed };
}
