/**
 * Privacy-friendly product counter (roadmap M.10, script 031): a view when a
 * live product page opens, a bag add, and roughly where the shopper came from.
 * Only a random visitor id made here is sent: no name, account or contact.
 */
import { supabaseClient } from './live-api';

let current = '';
let previous = '';
let fromBea = false;
/** Call on every page change, before the page draws. */
export function notePath(path: string) { if (path !== current) { previous = current; current = path; } }
/** Bea's suggestions open products: remember that for the next product page. */
export function noteBea() { fromBea = true; }

export function sourceFor(prev: string, bea = false): string {
  if (bea) return 'bea';
  if (!prev) return 'direct';
  if (prev === '/') return 'home';
  if (prev.startsWith('/shop') || prev.startsWith('/product/') || prev.startsWith('/wishlist')) return 'shop';
  if (prev.startsWith('/makers/')) return 'maker';
  if (prev.startsWith('/journal') || prev.startsWith('/blog')) return 'journal';
  if (prev.startsWith('/gift') || prev.startsWith('/the-gifting-edit')) return 'gifting';
  if (prev.startsWith('/search')) return 'search';
  return 'other';
}
function visitor(): string {
  try {
    let v = localStorage.getItem('baksa-visitor');
    if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) {
      const b = new Uint8Array(15); crypto.getRandomValues(b);
      v = Array.from(b, x => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[x % 64]).join('');
      localStorage.setItem('baksa-visitor', v);
    }
    return v;
  } catch { return ''; }
}
export function trackProduct(productId: string, kind: 'view' | 'bag') {
  const v = visitor();
  if (!v || !/^[0-9a-f-]{36}$/i.test(productId)) return; // sample pieces aren't counted
  try { if (window.self !== window.top) return; } catch { return; } // Site Studio previews aren't shoppers
  const source = sourceFor(previous, fromBea);
  if (kind === 'view') fromBea = false;
  void (async () => {
    try {
      const supabase = await supabaseClient();
      const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined;
      await fetch('/api/track/product', { method: 'POST', keepalive: true,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ productId, kind, source, visitor: v }) });
    } catch { /* counting never gets in the way */ }
  })();
}
