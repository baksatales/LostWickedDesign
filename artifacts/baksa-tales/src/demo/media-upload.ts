/**
 * Maker photo upload (scripts 024/025): shrink to at most 1600 px as WebP in the
 * browser, then upload into the maker's own folder in the public "maker-media"
 * bucket. Returns the public address, which the server checks is in that folder.
 */
import { supabaseClient } from './live-api';

export interface MediaTarget { bucket: string; folder: string; publicBase: string }

export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, bad) => c.toBlob(b => b ? ok(b) : bad(new Error('Photo could not be read')), 'image/webp', 0.86));
}

/** Uploads each photo into <folder>/<area>/; returns the public addresses and how many failed. */
export async function uploadPhotos(files: File[], media: MediaTarget, area: 'products' | 'page'): Promise<{ urls: string[]; failed: number }> {
  const supabase = await supabaseClient();
  if (!supabase) return { urls: [], failed: files.length };
  const urls: string[] = []; let failed = 0;
  for (const file of files) {
    try {
      if (file.size > 25 * 1024 * 1024 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || 'image/jpeg')) throw new Error('not a photo');
      const blob = await shrinkPhoto(file);
      const name = `${area}/${crypto.randomUUID()}.webp`;
      const up = await supabase.storage.from(media.bucket).upload(`${media.folder}/${name}`, blob, { contentType: 'image/webp', upsert: false });
      if (up.error) throw up.error;
      urls.push(media.publicBase + name);
    } catch (e) { console.warn('photo upload failed', e); failed++; }
  }
  return { urls, failed };
}
