/**
 * The approved designs link product cards to the placeholder "/shop/[product]".
 * Point each such card at the real product it shows (matched by the product
 * name inside the card), or at the shop when that product isn't on sale.
 */
import { isLiveMode } from './live';
import { formatINR, getState, imgUrl, liveProducts, makerById } from './store';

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

/**
 * Product cards in the designed pages (Landing "a.find", Home "div.lp") keep the
 * design's picks but always show the real product: name, maker, price and photo
 * come from the catalogue. A pick that isn't on sale becomes another real piece
 * that isn't already shown; with nothing left the card is hidden.
 */
export function refreshProductCards(root: HTMLElement) {
  const s = getState();
  const onSale = liveProducts(s);
  const cards = [
    ...Array.from(root.querySelectorAll<HTMLElement>('a.find')).filter(c => c.querySelector('.fnm')),
    ...Array.from(root.querySelectorAll<HTMLElement>('div.lp')).filter(c => c.querySelector('.pn')),
  ];
  if (!cards.length) return;
  if (!onSale.length) {
    // Live shop with nothing on sale yet: no sample pieces; hide their sections.
    if (isLiveMode()) for (const c of cards) { c.style.display = 'none'; const sec = c.closest('section'); if (sec && !Array.from(sec.querySelectorAll<HTMLElement>('a.find, div.lp')).some(x => x.style.display !== 'none')) sec.style.display = 'none'; }
    return;
  }
  const nameEl = (c: HTMLElement) => c.querySelector('.fnm, .pn');
  const brandOf = (id: string) => norm(makerById(s, id)?.brand);
  // The design may shorten names ("The Essential Box" for "The Mushhk Essential Box").
  const bare = (name: string, brand: string) => norm(name.toLowerCase().split(brand).join(' '));
  const match = (c: HTMLElement) => {
    const n = norm(nameEl(c)?.textContent); const designMaker = norm(nameEl(c)?.previousElementSibling?.textContent);
    return onSale.find(p => norm(p.name) === n)
      ?? onSale.find(p => brandOf(p.makerId) === designMaker && bare(p.name, designMaker) === bare(n, designMaker));
  };
  const picks = cards.map(match);
  const used = new Set(picks.filter(Boolean).map(p => p!.id));
  // A pick that isn't on sale: another unused piece, by the same maker where possible.
  const takeSpare = (designMaker: string) => {
    const p = onSale.find(x => !used.has(x.id) && brandOf(x.makerId) === designMaker) ?? onSale.find(x => !used.has(x.id));
    if (p) used.add(p.id);
    return p;
  };
  for (const [i, card] of cards.entries()) {
    const p = picks[i] ?? takeSpare(norm(nameEl(card)?.previousElementSibling?.textContent));
    if (!p) { card.style.display = 'none'; continue; }
    const maker = makerById(s, p.makerId)?.brand ?? '';
    const to = `/product/${p.slug}`;
    card.setAttribute('data-testid', `card-product-${p.slug}`);
    const img = card.querySelector<HTMLImageElement>('img');
    if (img) { img.src = imgUrl(p.img); if (img.getAttribute('alt')) img.alt = `${p.name} by ${maker}`; }
    const nm = nameEl(card);
    if (nm) {
      nm.textContent = p.name;
      const makerEl = nm.previousElementSibling; if (makerEl) makerEl.textContent = maker;
      const priceEl = nm.nextElementSibling; if (priceEl) priceEl.textContent = formatINR(p.pricePaise);
    }
    const heart = card.querySelector('button[aria-label^="Save "]');
    if (heart) heart.setAttribute('aria-label', `Save ${p.name} to wishlist`);
    const links = card.tagName === 'A' ? [card as HTMLAnchorElement] : Array.from(card.querySelectorAll<HTMLAnchorElement>('a'));
    links.forEach(a => { a.setAttribute('href', `${BASE}${to}`); a.setAttribute('data-route', to); });
  }
}
