/**
 * The approved designs link product cards to the placeholder "/shop/[product]".
 * Point each such card at the real product it shows (matched by the product
 * name inside the card), or at the shop when that product isn't on sale.
 */
import { getState } from './store';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export function wireProductCardLinks(root: HTMLElement) {
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href*="/shop/[product]"], a[href*="/shop/%5Bproduct%5D"]'))
    .filter(a => !a.hasAttribute('data-route'));
  if (!links.length) return;
  // Longest names first so "Blue Lotus Pond" wins over "Lotus Pond".
  const products = getState().products.filter(p => p.status === 'live' && p.slug)
    .map(p => ({ slug: p.slug, name: norm(p.name) })).sort((a, b) => b.name.length - a.name.length);
  for (const a of links) {
    let slug: string | undefined;
    // Walk up from the link to the smallest card that names exactly one product.
    for (let el: HTMLElement | null = a, depth = 0; el && el !== root && depth < 5; el = el.parentElement, depth++) {
      const text = norm(el.textContent);
      if (!text) continue;
      const hits = products.filter(p => text.includes(p.name));
      if (!hits.length) continue;
      // Drop names that are only part of a longer matched name.
      const distinct = hits.filter(h => !hits.some(o => o !== h && o.name.includes(h.name)));
      if (distinct.length === 1) slug = distinct[0].slug;
      break; // several different products: a grid, not one card
    }
    const to = slug ? `/product/${slug}` : '/shop';
    a.setAttribute('href', `${BASE}${to}`);
    a.setAttribute('data-route', to);
  }
}
