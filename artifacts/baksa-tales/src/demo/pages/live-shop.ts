/**
 * Live Shop page: fills the approved Shop template's product grid with the real
 * catalogue, reusing the first designed card as the template for every product.
 */
import { $, $$, type Ctx, tid } from '../dom';
import { formatINR, getState, imgUrl, liveProducts, makerById, subscribe, toggleWishlist, update } from '../store';
import type { DemoProduct } from '../catalog';

export function hydrateLiveShop(ctx: Ctx) {
  const { root } = ctx;
  const first = $<HTMLElement>(root, 'div.lp');
  const grid = first?.parentElement;
  if (!first || !grid) return;
  const template = first.cloneNode(true) as HTMLElement;
  const count = $$<HTMLSpanElement>(root, 'span').find(s => /^\d+ gifts?$/.test(s.textContent?.trim() ?? ''));
  tid(count, 'text-shop-count');
  const href = (p: DemoProduct) => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/product/${p.slug}`;

  const card = (p: DemoProduct) => {
    const c = template.cloneNode(true) as HTMLElement;
    tid(c, `card-product-${p.slug}`);
    const img = $<HTMLImageElement>(c, 'img'); if (img) { img.src = imgUrl(p.img); img.alt = p.name; }
    $$<HTMLAnchorElement>(c, 'a').forEach(a => {
      a.href = href(p); a.setAttribute('data-route', `/product/${p.slug}`);
      a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate(`/product/${p.slug}`); });
    });
    const textLink = $$<HTMLAnchorElement>(c, 'a').find(a => !a.hasAttribute('aria-hidden'));
    const spans = textLink ? $$<HTMLSpanElement>(textLink, ':scope > span') : [];
    if (spans[0]) spans[0].textContent = makerById(getState(), p.makerId)?.brand ?? '';
    if (spans[1]) spans[1].textContent = p.name;
    if (spans[2]) { spans[2].textContent = formatINR(p.pricePaise); tid(spans[2], `text-price-${p.slug}`); }
    const heart = $<HTMLButtonElement>(c, 'button[aria-label^="Save "]');
    if (heart) {
      heart.setAttribute('aria-label', `Save ${p.name} to wishlist`); tid(heart, `button-wishlist-${p.slug}`);
      const saved = getState().wishlist.includes(p.id);
      heart.setAttribute('aria-pressed', String(saved));
      const path = $(heart, 'path'); if (path) path.setAttribute('fill', saved ? 'currentColor' : 'none');
      heart.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); update(st => toggleWishlist(st, p.id)); });
    }
    return c;
  };

  const render = () => {
    const products = liveProducts(getState());
    grid.replaceChildren(...products.map(card));
    if (!products.length) {
      const empty = document.createElement('p'); tid(empty, 'empty-shop');
      empty.setAttribute('style', "grid-column: 1 / -1; margin: 0; text-align: center; font-family: 'Bodoni Moda', Georgia, serif; font-size: 22px; color: #71645E");
      empty.textContent = 'New pieces are on their way. Please check back soon.';
      grid.appendChild(empty);
    }
    if (count) count.textContent = `${products.length} gift${products.length === 1 ? '' : 's'}`;
  };
  render();
  ctx.cleanups.push(subscribe(render));
}
