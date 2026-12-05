import { attachSuggestions, scoreProduct } from '../search-suggest';
import { $, $$, BTN_OUTLINE, byText, cloneEl, type Ctx, fieldError, norm, on, pillGroup, setStyle, setVisible, styleOf, tid } from '../dom';
import {
  COURSES_BY_TITLE, DEFAULT_RESULTS_ANSWERS, FINDER_STEPS, SHOP_FEELS, addAllToWishlist, addToBag, filterShop, finderResult, finderSummary,
  formatINR, getState, imgUrl, liveProducts, makerById, productById, productByName, productBySlug, setBagOpen, setFinderAnswer,
  submitBrief, subscribe, toggleWishlist, update, type PriceBand, type ShopFilters, type ShopSort, TODAY,
  areOrdersPaused,
} from '../store';
import { canDeliver, stateFromPincode, type FinderAnswers, type NeedBy } from '../domain';
import type { DemoProduct } from '../catalog';
import { requestOpenBea } from '../BeaPopover';
import { sampleApi, submitSampleCorporateEnquiry } from '../sample-api';
import { isLiveMode, isLiveSettled } from '../live';
import { hydrateLiveShop } from './live-shop';
import { awayText, fillProductLive } from './product-live';
import { trackProduct } from '../track';
import { fillMakerPageLive, hydrateMakersDirectoryLive } from './makers-live';
import { showOrdersPaused } from '../orders-paused';

/** POST a vendor application to Supabase. Called from hydrateSell. */
async function submitVendorApplication(supabaseUrl: string, anonKey: string, sessionToken: string, fields: {
  brand: string; contact_name: string; phone: string; craft: string; city: string; applicant_user_id: string;
}) {
  const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/vendor_applications`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${sessionToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ ...fields, status: 'pending', gst_registered: false }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { message?: string };
    throw new Error(err.message ?? 'Your application could not be saved. Please try again.');
  }
}

const HEART_FILLED = 'currentColor';

function paintHeart(el: Element | null, saved: boolean) {
  const path = el?.querySelector('path');
  if (path) path.setAttribute('fill', saved ? HEART_FILLED : 'none');
  if (el && el.tagName === 'BUTTON') el.setAttribute('aria-pressed', String(saved));
}

function bagAndOpen(id: string, qty = 1) { update(s => addToBag(s, id, qty)); setBagOpen(true); if (isLiveMode()) trackProduct(id, 'bag'); }

/* ------------------------------------------------------------------ Main */
export function hydrateMain(ctx: Ctx) {
  const { root } = ctx;
  const finderTeaser = byText(root, 'p', /^The gift finder,/);
  if (finderTeaser) finderTeaser.textContent = 'Meet Bea, your gifting concierge';
  const paint = () => {
    const s = getState();
    $$<HTMLButtonElement>(root, 'button[aria-label^="Save "]').forEach(b => {
      const name = (b.getAttribute('aria-label') ?? '').replace(/^Save /, '').replace(/ to wishlist$/, '');
      const p = productByName(s, name); if (p) paintHeart(b, s.wishlist.includes(p.id));
    });
  };
  $$<HTMLButtonElement>(root, 'button[aria-label]').forEach(b => {
    const label = b.getAttribute('aria-label') ?? '';
    const add = label.match(/^Add (.+) to bag$/); const save = label.match(/^Save (.+) to wishlist$/);
    const p = productByName(getState(), (add ?? save)?.[1] ?? '');
    if (!p) return;
    if (add) { tid(b, `button-add-${p.slug}`); on(ctx, b, 'click', e => { e.preventDefault(); bagAndOpen(p.id); }); }
    if (save) { tid(b, `button-wishlist-${p.slug}`); on(ctx, b, 'click', e => { e.preventDefault(); update(s => toggleWishlist(s, p.id)); }); }
  });
  paint(); ctx.cleanups.push(subscribe(paint));
  // "Who are you shopping for?" cards start the finder with that answer.
  const finder = $(root, 'section#finder');
  if (finder) {
    const keys = ['parent', 'partner', 'friend', 'colleague', 'self'];
    $$<HTMLAnchorElement>(finder, 'a.lift').forEach((a, i) => {
      tid(a, `link-finder-start-${keys[i]}`);
      on(ctx, a, 'click', e => { e.preventDefault(); e.stopPropagation(); update(s => ({ ...setFinderAnswer(s, 'recipient', keys[i]), finder: { ...s.finder, answers: { recipient: keys[i] as FinderAnswers['recipient'] }, done: false, query: '' } })); requestOpenBea({ recipient: keys[i] as FinderAnswers['recipient'], step: 1 }); });
    });
  }
  // product tiles in the Edit: whole tile opens the product
  $$<HTMLElement>(root, 'section#edit div.lift').forEach(tile => {
    const img = $(tile, 'img'); const p = img && productByName(getState(), img.getAttribute('alt') ?? '');
    if (!p) return;
    tid(tile, `card-product-${p.slug}`);
    tile.style.cursor = 'pointer';
    on(ctx, tile, 'click', e => { if ((e.target as Element).closest('button')) return; ctx.navigate(`/product/${p.slug}`); });
  });
}

/* ------------------------------------------------------------------ Shop */
export function hydrateShop(ctx: Ctx) {
  if (isLiveMode()) { hydrateLiveShop(ctx); return; }
  const { root } = ctx;
  const filters = $(root, 'section[aria-label="Filters"]');
  if (!filters) return;
  const pills = $$<HTMLButtonElement>(filters, 'button[aria-pressed]');
  const activeStyle = styleOf(pills.find(p => p.getAttribute('aria-pressed') === 'true'));
  const idleStyle = styleOf(pills.find(p => p.getAttribute('aria-pressed') === 'false'));
  const selects = $$<HTMLSelectElement>(filters, 'select');
  const [priceSel, makerSel, sortSel] = selects;
  const fast = $<HTMLInputElement>(filters, 'input[type="checkbox"]');
  tid(priceSel, 'select-price'); tid(makerSel, 'select-maker'); tid(sortSel, 'select-sort'); tid(fast, 'checkbox-fast');
  ['any', 'under1500', '1500to3500', '3500plus'].forEach((v, i) => { if (priceSel?.options[i]) priceSel.options[i].value = v; });
  ['all', 'Tathaastu', 'Mushhk', 'Svara', 'Anirveda'].forEach((v, i) => { if (makerSel?.options[i]) makerSel.options[i].value = v; });
  ['editor', 'priceAsc', 'priceDesc', 'newest'].forEach((v, i) => { if (sortSel?.options[i]) sortSel.options[i].value = v; });

  const firstCard = $<HTMLAnchorElement>(root, 'a[data-route^="/product/"]');
  const grid = firstCard?.parentElement;
  if (!grid || !firstCard) return;
  const cards = $$<HTMLAnchorElement>(grid, 'a[data-route^="/product/"]');
  const tplBadge = cards.find(c => $$(c, ':scope > span:first-child > span').length >= 2)!;
  const makerCard = $<HTMLAnchorElement>(grid, 'a[data-route^="/makers/"]');
  tid(makerCard, 'card-maker-spotlight');
  const moreLink = byText<HTMLAnchorElement>(root, 'a', /^Show \d+ more pieces$/);
  tid(moreLink, 'button-show-more');
  const intro = $(root, 'section h1');
  let countP = byText(root, 'p', /handmade pieces from/);
  if (!countP && intro) {
    countP = document.createElement('p');
    countP.setAttribute('style', 'margin: 0; font-family: Jost, Georgia, serif; font-size: 13px; color: #34514B');
    intro.before(countP);
  }
  tid(countP, 'text-shop-count');
  const emptyBox = document.createElement('div');
  emptyBox.setAttribute('data-testid', 'empty-shop');
  emptyBox.setAttribute('style', 'grid-column: 1 / -1; background: #FFFDF9; border-radius: 28px; padding: 36px; text-align: center; font-size: 20px; color: #71645E');

  // Mood strip: shown when a feel is active, hidden on 'all'
  const MOOD_META: Record<string, { name: string; tagline: string; route: string }> = {
    heart:       { name: 'The Heart-Giver',       tagline: 'for the gift that lives on long after the moment has passed.', route: '/the-heart-giver' },
    showstopper: { name: 'The Showstopper',       tagline: 'for the one who deserves to be seen.', route: '/the-showstopper' },
    soother:     { name: 'The Soul Soother',      tagline: 'for the moment that asks for quiet and care.', route: '/the-soul-soother' },
    thoughtful:  { name: 'The Thoughtful Planner',tagline: 'for the gift that makes everyday life a little more beautiful.', route: '/the-thoughtful-planner' },
    explorer:    { name: 'The Explorer',           tagline: 'for the curious soul always seeking something new.', route: '/the-explorer' },
  };
  let moodStrip: HTMLDivElement | null = null;
  if (filters) {
    moodStrip = document.createElement('div');
    moodStrip.setAttribute('data-testid', 'mood-strip');
    moodStrip.style.cssText = 'display:none; margin: 20px 0 0; padding: 22px 28px; background: #F8ECE7; border-radius: 4px; display_: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;';
    filters.before(moodStrip);
  }
  const renderMoodStrip = () => {
    if (!moodStrip) return;
    const meta = MOOD_META[f.feel];
    if (!meta) { moodStrip.style.display = 'none'; return; }
    moodStrip.style.cssText = 'margin: 20px 0 0; padding: 22px 28px; background: #F8ECE7; border-radius: 4px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;';
    moodStrip.innerHTML = `<p style="margin:0;font-family:'Bodoni Moda',Didot,Georgia,serif;font-size:22px;color:#352C2B">${meta.name}: <em style="color:#752F43">${meta.tagline}</em></p><span style="display:flex;gap:24px;font-size:13px"><a href="${meta.route}" data-route="${meta.route}" style="color:#752F43;text-decoration:underline;text-underline-offset:2px">Why this mood? →</a><a href="/shop" data-route="/shop" style="color:#71645E;text-decoration:underline;text-underline-offset:2px">Clear ✕</a></span>`;
    moodStrip.querySelectorAll<HTMLAnchorElement>('a[data-route]').forEach(a => {
      a.addEventListener('click', e => { e.preventDefault(); const r = a.getAttribute('data-route')!; window.history.pushState({}, '', import.meta.env.BASE_URL.replace(/\/$/, '') + r); window.dispatchEvent(new PopStateEvent('popstate')); });
    });
  };

  // ?mood= (new nav) maps to feel slugs; ?feel= (legacy) also accepted
  const MOOD_TO_FEEL: Record<string, string> = {
    'explorer': 'explorer', 'heart-giver': 'heart', 'showstopper': 'showstopper',
    'soul-soother': 'soother', 'thoughtful-planner': 'thoughtful',
  };
  const rawMood = ctx.search.get('mood') ?? ctx.search.get('feel') ?? 'all';
  const requestedFeel = MOOD_TO_FEEL[rawMood] ?? rawMood;
  const initialFeel = SHOP_FEELS.find(option => option.feel === requestedFeel)?.feel ?? 'all';
  // ?sort=new → newest, ?sort=best → editor (best-seller logic via editor sort)
  const rawSort = ctx.search.get('sort');
  const initialSort = rawSort === 'new' ? 'newest' : rawSort === 'best' ? 'editor' : 'editor';
  const makerParam = ctx.search.get('maker');
  const initialMaker = makerParam ? (getState().makers.find(m => m.slug === makerParam || m.id === makerParam)?.brand ?? 'all') : 'all';
  const f: ShopFilters = { feel: initialFeel, price: 'any', maker: initialMaker, fast: false, sort: initialSort, q: ctx.search.get('q') ?? '', wishlistOnly: ctx.search.get('wishlist') === '1' };
  let showAll = false;

  const buildCard = (p: DemoProduct) => {
    const c = cloneEl(tplBadge);
    const s = getState();
    c.setAttribute('href', `${import.meta.env.BASE_URL.replace(/\/$/, '')}/product/${p.slug}`);
    c.setAttribute('data-route', `/product/${p.slug}`);
    tid(c, `card-product-${p.slug}`);
    const media = c.firstElementChild!; const img = $<HTMLImageElement>(media, 'img')!;
    img.src = imgUrl(p.img); img.alt = p.name;
    const spans = $$(media, ':scope > span');
    const badge = spans[0], heart = spans[spans.length - 1];
    if (p.badge) badge.textContent = p.badge; else badge.remove();
    heart.setAttribute('role', 'button'); heart.setAttribute('tabindex', '0');
    heart.setAttribute('aria-label', `Save ${p.name} to wishlist`);
    tid(heart, `button-wishlist-${p.slug}`);
    paintHeart(heart, s.wishlist.includes(p.id));
    heart.setAttribute('aria-pressed', String(s.wishlist.includes(p.id)));
    const toggle = (e: Event) => { e.preventDefault(); e.stopPropagation(); update(st => toggleWishlist(st, p.id)); };
    heart.addEventListener('click', toggle);
    heart.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') toggle(e); });
    const info = c.children[1];
    const leaf = $$(info, 'span').filter(x => !x.children.length);
    leaf[0].textContent = makerById(s, p.makerId)?.brand ?? '';
    leaf[1].textContent = p.name;
    leaf[2].textContent = formatINR(p.pricePaise);
    leaf[3].textContent = `Ships in ${p.dispatchDays} days`;
    tid(leaf[2], `text-price-${p.slug}`);
    return c;
  };

  const render = () => {
    const s = getState();
    pillGroup(pills, activeStyle, idleStyle, SHOP_FEELS.findIndex(x => x.feel === f.feel));
    const list = filterShop(s, f);
    const shown = showAll ? list : list.slice(0, 8);
    grid.replaceChildren();
    shown.forEach((p, i) => { grid.appendChild(buildCard(p)); if (i === 3 && makerCard && f.feel === 'all' && !f.q && !f.wishlistOnly) grid.appendChild(makerCard); });
    if (!list.length) {
      emptyBox.innerHTML = '';
      const t = document.createElement('p'); t.style.margin = '0 0 16px';
      t.textContent = f.wishlistOnly ? 'Nothing saved yet. Tap the heart on anything you love.' : 'Nothing matches all of those. Try another feeling or price.';
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('style', BTN_OUTLINE); b.textContent = 'Show everything';
      tid(b, 'button-clear-filters');
      b.onclick = () => { Object.assign(f, { feel: 'all', price: 'any', maker: 'all', fast: false, q: '', wishlistOnly: false }); if (priceSel) priceSel.value = 'any'; if (makerSel) makerSel.value = 'all'; if (fast) fast.checked = false; render(); };
      emptyBox.append(t, b); grid.appendChild(emptyBox);
    }
    const remaining = list.length - shown.length;
    if (moreLink) { moreLink.textContent = `Show ${remaining} more pieces`; moreLink.parentElement!.style.display = remaining > 0 ? '' : 'none'; }
    const makers = new Set(list.map(p => p.makerId)).size;
    if (countP) countP.textContent = `${list.length} handmade piece${list.length === 1 ? '' : 's'} from ${makers} maker${makers === 1 ? '' : 's'}`;
    if (intro) intro.setAttribute('data-filter', f.wishlistOnly ? 'wishlist' : f.q ? 'search' : 'all');
    renderMoodStrip();
  };
  pills.forEach((b, i) => { tid(b, `button-feel-${SHOP_FEELS[i]?.feel}`); on(ctx, b, 'click', () => { f.feel = SHOP_FEELS[i].feel; render(); }); });
  on(ctx, priceSel, 'change', () => { f.price = priceSel!.value as PriceBand; render(); });
  if (makerSel && f.maker !== 'all') makerSel.value = f.maker;
  on(ctx, makerSel, 'change', () => { f.maker = makerSel!.value; render(); });
  on(ctx, sortSel, 'change', () => { f.sort = sortSel!.value as ShopSort; render(); });
  on(ctx, fast, 'change', () => { f.fast = !!fast?.checked; render(); });
  on(ctx, moreLink, 'click', e => { e.preventDefault(); e.stopPropagation(); showAll = true; render(); });
  if (f.q) { const hq = $<HTMLInputElement>(root, '#hq'); if (hq) hq.value = f.q; }
  render();
  ctx.cleanups.push(subscribe(render));
}

/* ------------------------------------------------------------------ Product */
export function hydrateProduct(ctx: Ctx) {
  const { root } = ctx;
  const s0 = getState();
  const exact = productBySlug(s0, ctx.params.slug ?? 'blue-lotus-pond');
  // Opened directly (refresh, shared link): the real catalogue may still be
  // loading. Keep the page blank until it has; the page then re-opens itself.
  if (!exact && !isLiveSettled()) { root.style.visibility = 'hidden'; ctx.cleanups.push(() => { root.style.visibility = ''; }); return; }
  const found = exact ?? (isLiveMode() ? undefined : productBySlug(s0, 'blue-lotus-pond'));
  const foundMaker = found ? makerById(s0, found.makerId) : undefined;
  // A product that isn't on sale (or doesn't exist): send shoppers to the shop.
  if (!found || !foundMaker) { ctx.navigate('/shop'); return; }
  const p = found, m = foundMaker;
  const isSource = p.id === 't-bluelotus';
  const mainImg = $$<HTMLImageElement>(root, 'section img').find(i => !i.closest('button')) ?? null; // the large photo, not a thumbnail
  const thumbs = $$<HTMLButtonElement>(root, 'button[aria-label^="Photo "]');
  const h1 = $(root, 'h1');
  const priceSpan = h1?.nextElementSibling?.firstElementChild as HTMLElement | null;
  tid(h1, 'text-product-name'); tid(priceSpan, 'text-product-price'); tid(mainImg, 'img-product-main');

  if (isLiveMode()) {
    // Real pieces: every part of the page comes from this product and its own maker.
    fillProductLive(ctx, p, m, s0, ids => { update(st => ids.reduce((acc, id) => addToBag(acc, id, 1), st)); setBagOpen(true); ids.forEach(id => trackProduct(id, 'bag')); },
      id => { update(st => addToBag(st, id, 1, 'bundle')); setBagOpen(true); });
    trackProduct(p.id, 'view');
    if (h1) h1.textContent = p.name;
  } else if (!isSource) {
    const others = liveProducts(s0).filter(x => x.makerId === p.makerId && x.id !== p.id).map(x => x.img);
    const photos = [p.img, ...others].slice(0, 3);
    thumbs.forEach((t, i) => { const im = $<HTMLImageElement>(t, 'img'); if (photos[i] && im) im.src = imgUrl(photos[i]); else t.remove(); });
    if (mainImg) { mainImg.src = imgUrl(p.img); mainImg.alt = `${p.name} by ${m.brand}`; }
    if (h1) h1.textContent = p.name;
    if (priceSpan) priceSpan.textContent = formatINR(p.pricePaise);
    const crumb = $(root, 'nav[aria-label="Breadcrumb"]');
    if (crumb) { const last = crumb.lastChild; if (last) last.textContent = ` ${p.name}`; const ml = $$(crumb, 'a')[1]; if (ml) ml.textContent = m.brand; }
    const makerLink = $$<HTMLAnchorElement>(root, 'section a[data-route^="/makers/"]')[0];
    if (makerLink) { const im = $<HTMLImageElement>(makerLink, 'img'); if (im) im.src = imgUrl(m.img); makerLink.lastChild!.textContent = m.brand; const tag = makerLink.nextElementSibling as HTMLElement | null; if (tag && m.id !== 'm1') tag.remove(); }
    const desc = h1?.nextElementSibling?.nextElementSibling;
    if (desc) desc.textContent = m.bio;
    const chips = desc?.nextElementSibling;
    if (chips) { const c = $$(chips, 'span'); if (c[0]) c[0].textContent = p.material; if (c[1]) c[1].textContent = p.technique; if (c[2]) c[2].textContent = p.madeToOrder ? `Made to order, dispatched within ${p.dispatchDays} days` : `Dispatched within ${p.dispatchDays} days`; }
    const story = byText(root, 'p', 'The story behind it')?.closest('section');
    if (story && m.id !== 'm1') {
      const h2 = $(story, 'h2'); if (h2) h2.textContent = m.tagline;
      const ps = $$(story, 'p').filter(x => norm(x.textContent) !== 'The story behind it');
      if (ps[0]) ps[0].textContent = m.story; if (ps[1]) ps[1].textContent = m.bio;
      const a = $(story, 'a[data-route^="/makers/"]'); if (a) a.textContent = `Read ${m.brand}’s full story →`;
    }
    const pairs = byText(root, 'h2', 'Pairs beautifully with')?.parentElement;
    if (pairs) {
      const tiles = $$<HTMLAnchorElement>(pairs, 'a[data-route^="/product/"]');
      const alt = liveProducts(s0).filter(x => x.id !== p.id && x.makerId !== p.makerId).slice(0, tiles.length);
      tiles.forEach((t, i) => { const x = alt[i]; if (!x) return; const im = $<HTMLImageElement>(t, 'img')!; im.src = imgUrl(x.img); im.alt = x.name; const leaf = $$(t, 'span').filter(e => !e.children.length); leaf[0].textContent = makerById(s0, x.makerId)!.brand; leaf[1].textContent = x.name; leaf[2].textContent = formatINR(x.pricePaise); t.setAttribute('data-route', `/product/${x.slug}`); });
    }
  }
  // "Pairs beautifully with" tiles route to their own product.
  $$<HTMLAnchorElement>(root, 'a[data-route^="/product/"]').forEach(a => {
    const name = $(a, 'img')?.getAttribute('alt'); const x = name ? productByName(s0, name) : null;
    if (x) { a.setAttribute('data-route', `/product/${x.slug}`); tid(a, `card-product-${x.slug}`); }
  });

  // photo thumbnails
  const activeT = styleOf(thumbs[0]); const idleT = styleOf(thumbs[1]) || activeT.replace('3px solid #752F43', '3px solid transparent');
  thumbs.forEach((t, i) => {
    tid(t, `button-photo-${i + 1}`);
    on(ctx, t, 'click', () => {
      const src = $<HTMLImageElement>(t, 'img')?.src; if (src && mainImg) mainImg.src = src;
      thumbs.forEach((x, j) => { setStyle(x, j === i ? activeT : idleT); x.setAttribute('aria-pressed', String(j === i)); });
    });
  });

  // quantity and add to bag
  const minus = $<HTMLButtonElement>(root, 'button[aria-label="One fewer"]');
  const plus = $<HTMLButtonElement>(root, 'button[aria-label="One more"]');
  const qtySpan = minus?.nextElementSibling as HTMLElement | null;
  const addLink = byText<HTMLAnchorElement>(root, 'a', /^Add to bag(,|$)/);
  const wishBtn = $<HTMLButtonElement>(root, 'button[aria-label="Save to wishlist"]');
  tid(minus, 'button-qty-minus'); tid(plus, 'button-qty-plus'); tid(qtySpan, 'text-qty'); tid(addLink, 'button-add-to-bag'); tid(wishBtn, 'button-save-wishlist');
  let qty = 1;
  const cap = () => (p.madeToOrder ? 20 : Math.max(1, productById(getState(), p.id)?.stock ?? 1));
  const paintQty = () => {
    if (qtySpan) qtySpan.textContent = String(qty);
    if (addLink) addLink.textContent = areOrdersPaused() ? (getState().wishlist.includes(p.id) ? 'Saved · orders open soon' : 'Orders open soon · save it ♥')
      : m.away && !m.away.takeOrders ? 'Back soon' : `Add to bag, ${formatINR(p.pricePaise * qty)}`;
    if (addLink && m.away && !m.away.takeOrders) { addLink.setAttribute('aria-disabled', 'true'); addLink.style.opacity = '.55'; addLink.style.cursor = 'not-allowed'; }
    if (minus) minus.disabled = qty <= 1;
    if (plus) plus.disabled = qty >= cap();
  };
  on(ctx, minus, 'click', () => { qty = Math.max(1, qty - 1); paintQty(); });
  on(ctx, plus, 'click', () => { qty = Math.min(cap(), qty + 1); paintQty(); });
  // Holiday mode (script 026): say so by the button; when the maker isn't taking orders, the button waits.
  const paused = !!m.away && !m.away.takeOrders;
  if (m.away && addLink) {
    const n = document.createElement('p');
    n.textContent = awayText(m); n.setAttribute('data-testid', 'text-maker-away');
    n.style.cssText = 'margin:0 0 12px;padding:10px 14px;border-radius:10px;background:#EEEAF3;font-size:13.5px;line-height:1.5;color:#3A1824';
    (addLink.parentElement?.parentElement ?? addLink.parentElement)?.insertBefore(n, addLink.parentElement?.parentElement ? addLink.parentElement : addLink);
  }
  // Launch before payments: the button saves the piece to the wishlist and says orders open soon.
  if (areOrdersPaused() && addLink) {
    const qtyRow = minus?.parentElement; if (qtyRow) qtyRow.style.display = 'none';
    const label = () => { addLink.textContent = getState().wishlist.includes(p.id) ? 'Saved · orders open soon' : 'Orders open soon · save it ♥'; };
    label(); addLink.setAttribute('data-orders-paused', '');
    ctx.cleanups.push(subscribe(label));
    on(ctx, addLink, 'click', e => { e.preventDefault(); e.stopPropagation(); if (!getState().wishlist.includes(p.id)) update(s => toggleWishlist(s, p.id)); showOrdersPaused('Saved to your wishlist. Orders open very soon.'); });
  } else on(ctx, addLink, 'click', e => { e.preventDefault(); e.stopPropagation(); if (!paused) bagAndOpen(p.id, qty); });
  on(ctx, wishBtn, 'click', () => update(s => toggleWishlist(s, p.id)));
  const paintWish = () => paintHeart(wishBtn, getState().wishlist.includes(p.id));
  paintQty(); paintWish(); ctx.cleanups.push(subscribe(paintWish));

  // delivery check
  const pin = $<HTMLInputElement>(root, '#pin');
  const check = pin?.parentElement?.querySelector('button') ?? null;
  const msg = pin?.parentElement?.nextElementSibling as HTMLElement | null;
  tid(pin, 'input-pin'); tid(check, 'button-check-pin'); tid(msg, 'text-delivery');
  const okColor = msg ? msg.style.color : '#2C4640';
  if (!isSource && msg) msg.textContent = `Usually dispatched within ${p.dispatchDays} days; the courier confirms the date at checkout.`;
  on(ctx, check, 'click', () => {
    if (!pin || !msg) return;
    const st = stateFromPincode(pin.value.trim());
    if (!st) { msg.textContent = 'Enter a valid 6-digit PIN code.'; msg.style.color = '#752F43'; return; }
    msg.style.color = okColor;
    msg.textContent = canDeliver(m, st)
      ? `Delivers to ${st}. Usually dispatched within ${p.dispatchDays} days; the courier confirms the date at checkout.`
      : `Sorry, ${m.brand} can’t deliver to ${st} yet.`;
    if (!canDeliver(m, st)) msg.style.color = '#752F43';
  });
  on(ctx, pin, 'keydown', e => { if ((e as KeyboardEvent).key === 'Enter') check?.click(); });
}

/* ------------------------------------------------------------------ Finder */
export function hydrateFinder(ctx: Ctx) {
  const { root } = ctx;
  const counter = byText(root, 'p', /^Question \d of 4$/);
  const skip = byText<HTMLAnchorElement>(root, 'a', 'Skip and see all gifts');
  const bars = $$(counter?.parentElement?.nextElementSibling ?? root, 'span');
  const onBar = styleOf(bars[0]); const offBar = styleOf(bars[1]);
  const h1 = $(root, 'h1'); const em = h1 && $(h1, 'em'); const emStyle = styleOf(em);
  const optWrap = h1?.nextElementSibling as HTMLElement | null;
  const optTpl = optWrap && cloneEl($<HTMLButtonElement>(optWrap, 'button')!);
  const foot = optWrap?.nextElementSibling as HTMLElement | null;
  const card = counter?.parentElement?.parentElement;
  const intro = document.createElement('div');
  intro.className = 'bt-bea-intro';
  intro.innerHTML = '<span>BEA · YOUR GIFTING CONCIERGE</span><p>I’ll help you find a thoughtful gift from the Baksa Tales catalogue. Choose a reply and I’ll narrow it down.</p>';
  const freeText = document.createElement('details');
  freeText.className = 'bt-bea-free-text';
  freeText.innerHTML = '<summary>Or ask Bea in your own words</summary><form><label for="bea-message">What are you looking for?</label><textarea id="bea-message" data-testid="input-bea-message" maxlength="500" required placeholder="For example: a birthday gift for my mother under ₹1,500"></textarea><button type="submit" data-testid="button-bea-send">Ask Bea</button><p class="bt-bea-disclosure">Sample concierge: uses your words to filter the sample catalogue. It does not use an AI service.</p><p class="bt-bea-error" role="alert" hidden></p></form>';
  intro.appendChild(freeText);
  card?.insertBefore(intro, counter?.parentElement ?? null);
  const transcript = document.createElement('div');
  transcript.className = 'bt-bea-transcript';
  transcript.setAttribute('role', 'log');
  transcript.setAttribute('aria-label', 'Your conversation with Bea');
  h1?.before(transcript);
  tid(counter, 'text-question-count'); tid(skip, 'link-skip-finder'); tid(h1, 'text-question');
  if (skip) skip.textContent = 'Browse the catalogue instead';
  on(ctx, skip, 'click', event => {
    event.preventDefault();
    event.stopPropagation();
    update(s => ({ ...s, finder: { ...s.finder, done: true, query: '' } }));
    ctx.navigate('/results');
  });
  const back = document.createElement('button');
  back.type = 'button'; back.textContent = 'Back'; tid(back, 'button-finder-back');
  back.setAttribute('style', 'min-height: 44px; padding: 0 18px; border-radius: 999px; border: 1.5px solid #752F43; background: transparent; color: #752F43; font-family: Jost, Georgia, serif; font-size: 13px; cursor: pointer; margin-bottom: 12px');
  foot?.prepend(back);
  if (foot) foot.style.display = 'flex', foot.style.flexDirection = 'column', foot.style.alignItems = 'flex-start';

  const startStep = Number(ctx.search.get('step') ?? '1');
  let step = Math.min(4, Math.max(1, Number.isFinite(startStep) ? startStep : 1)) - 1;
  if (step === 0 && !ctx.search.get('step')) update(s => ({ ...s, finder: { ...s.finder, answers: {}, done: false, query: '' } }));

  const freeForm = $<HTMLFormElement>(freeText, 'form')!;
  const freeInput = $<HTMLTextAreaElement>(freeForm, 'textarea')!;
  const freeError = $<HTMLParagraphElement>(freeForm, '[role="alert"]')!;
  on(ctx, freeForm, 'submit', event => {
    event.preventDefault();
    const query = freeInput.value.trim();
    if (query.length < 3) { freeError.textContent = 'Tell Bea a little more about the gift.'; freeError.hidden = false; return; }
    const text = query.toLowerCase();
    const answers: Partial<FinderAnswers> = {};
    if (/\b(mum|mom|mother|father|dad|parent)\b/.test(text)) answers.recipient = 'parent';
    else if (/\b(wife|husband|partner|girlfriend|boyfriend)\b/.test(text)) answers.recipient = 'partner';
    else if (/\b(friend|bestie)\b/.test(text)) answers.recipient = 'friend';
    else if (/\b(colleague|client|coworker|boss)\b/.test(text)) answers.recipient = 'colleague';
    else if (/\bmyself|for me\b/.test(text)) answers.recipient = 'self';
    if (/\bdiwali|festival\b/.test(text)) answers.occasion = 'diwali';
    else if (/\bwedding|marriage\b/.test(text)) answers.occasion = 'wedding';
    else if (/\bbirthday|bday\b/.test(text)) answers.occasion = 'birthday';
    else if (/\bthank|thanks|gratitude\b/.test(text)) answers.occasion = 'thanks';
    else if (/\bhousewarming|new home\b/.test(text)) answers.occasion = 'housewarming';
    if (/\brelax|calm|soothe|unwind\b/.test(text)) answers.feel = 'soother';
    else if (/\buseful|practical|everyday\b/.test(text)) answers.feel = 'thoughtful';
    else if (/\bsurprise|special|memorable|showstopper\b/.test(text)) answers.feel = 'showstopper';
    else if (/\bpersonal|heartfelt|meaningful\b/.test(text)) answers.feel = 'heart';
    const amountMatch = text.match(/(?:under|below|less than|up to|upto|max(?:imum)?|budget(?: is)?)[^\d]{0,12}(\d[\d,]*)/);
    const amount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : null;
    if (amount !== null && amount > 0) answers.budget = amount < 1500 ? 'b1' : amount < 3500 ? 'b2' : amount < 8000 ? 'b3' : 'b4';
    freeError.hidden = true;
    update(s => ({ ...s, finder: { ...s.finder, answers, query, done: true } }));
    ctx.navigate('/results');
  });

  const render = () => {
    const st = FINDER_STEPS[step];
    const ans = getState().finder.answers as Record<string, string>;
    transcript.replaceChildren();
    for (let index = 0; index < step; index += 1) {
      const past = FINDER_STEPS[index];
      const selected = past.opts.find(([value]) => value === ans[past.key]);
      if (!selected) continue;
      const pair = document.createElement('div');
      pair.className = 'bt-bea-turn';
      const question = document.createElement('p');
      question.className = 'bt-bea-message';
      question.textContent = `${past.q[0]}${past.q[1]}`;
      const answer = document.createElement('p');
      answer.className = 'bt-bea-reply';
      answer.textContent = selected[1];
      pair.append(question, answer);
      transcript.appendChild(pair);
    }
    if (counter) counter.textContent = `Question ${step + 1} of 4`;
    bars.forEach((b, i) => setStyle(b, i <= step ? onBar : offBar));
    if (h1) { h1.textContent = st.q[0]; const e = document.createElement('em'); e.setAttribute('style', emStyle); e.textContent = st.q[1]; h1.appendChild(e); }
    if (optWrap && optTpl) {
      optWrap.replaceChildren(...st.opts.map(([value, label], i) => {
        const b = cloneEl(optTpl);
        const sp = $$(b, 'span'); sp[0].textContent = String(i + 1); sp[sp.length - 1].textContent = label;
        tid(b, `button-option-${value}`);
        b.setAttribute('aria-pressed', String(ans[st.key] === value));
        if (ans[st.key] === value) { b.style.outline = '3px solid #752F43'; b.style.outlineOffset = '-3px'; }
        b.addEventListener('click', () => {
          update(s => setFinderAnswer(s, st.key, value));
          if (step < 3) { step += 1; render(); }
          else { update(s => ({ ...s, finder: { ...s.finder, done: true, query: '' } })); ctx.navigate('/results'); }
        });
        return b;
      }));
    }
    back.style.display = step > 0 ? '' : 'none';
  };
  on(ctx, back, 'click', () => { step = Math.max(0, step - 1); render(); });
  render();
}

/* ------------------------------------------------------------------ Results */
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
export function hydrateResults(ctx: Ctx) {
  const { root } = ctx;
  const h1 = $(root, 'h1'); const em = h1 && $(h1, 'em'); const emStyle = styleOf(em);
  const summary = byText(root, 'p', /Change answers/);
  const finderEyebrow = byText(root, 'p', 'Your gift finder picks');
  if (finderEyebrow) finderEyebrow.textContent = 'Bea’s gift picks';
  const [budgetSel, needSel] = $$<HTMLSelectElement>(root, 'section select');
  const hiddenP = byText(root, 'p', /^Not shown:/);
  const articles = $$<HTMLElement>(root, 'article');
  const list = articles[0]?.parentElement;
  const tpl = articles[0] && cloneEl(articles[0]);
  const liTpl = tpl && cloneEl($<HTMLLIElement>(tpl, 'li')!);
  const saveAll = byText<HTMLButtonElement>(root, 'button', 'Save all to my wishlist');
  const share = byText<HTMLButtonElement>(root, 'button', 'Share the list on WhatsApp');
  tid(h1, 'text-results-heading'); tid(budgetSel, 'select-budget'); tid(needSel, 'select-needed'); tid(hiddenP, 'text-hidden-count'); tid(saveAll, 'button-save-all'); tid(share, 'button-share-whatsapp'); tid(summary, 'text-results-summary');
  if (budgetSel) budgetSel.innerHTML = FINDER_STEPS[3].opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  if (needSel) ['any', 'd10', 'd5'].forEach((v, i) => { if (needSel.options[i]) needSel.options[i].value = v; });

  const answers = (): FinderAnswers => {
    const s = getState();
    const a = s.finder.answers;
    if (s.finder.query) return { ...a, budget: (a.budget ?? 'b4') } as FinderAnswers;
    return a.budget || a.recipient || a.occasion || a.feel ? { ...DEFAULT_RESULTS_ANSWERS, ...a, budget: (a.budget ?? 'b4') } as FinderAnswers : DEFAULT_RESULTS_ANSWERS;
  };
  let ids: string[] = [];
  const render = () => {
    const s = getState(); const a = answers();
    if (budgetSel) budgetSel.value = a.budget;
    if (needSel) needSel.value = s.finder.needBy;
    const r = finderResult(s, a, s.finder.needBy);
    const recs = r.picks.length ? r.picks : r.nearMisses;
    const query = s.finder.query.trim().toLowerCase();
    if (query) {
      const words = query.split(/[^a-z0-9]+/).filter(word => word.length > 2 && !['under', 'with', 'for', 'and', 'the', 'gift', 'her', 'him'].includes(word));
      recs.sort((a, b) => {
        const score = (id: string) => {
          const p = productById(s, id)!;
          const maker = makerById(s, p.makerId)?.brand ?? '';
          const text = `${p.name} ${p.story ?? ''} ${p.material} ${p.technique} ${maker}`.toLowerCase();
          return words.reduce((sum, word) => sum + (text.includes(word) ? 1 : 0), 0);
        };
        return score(b.productId) - score(a.productId);
      });
    }
    ids = recs.map(x => x.productId);
    if (h1) {
      h1.textContent = r.picks.length ? `Bea found ${WORDS[r.picks.length].toLowerCase()} gift${r.picks.length === 1 ? ' ' : 's '}` : 'Bea’s closest ';
      const e = document.createElement('em'); e.setAttribute('style', emStyle); e.textContent = r.picks.length ? (r.picks.length === 1 ? 'that fits.' : 'that fit.') : 'options.'; h1.appendChild(e);
    }
    if (summary?.firstChild) summary.firstChild.textContent = s.finder.query ? `Bea read: “${s.finder.query}”. ` : `${finderSummary(a)} `;
    const h = r.hidden; const parts: string[] = [];
    if (h.notInTime) parts.push(`${h.notInTime} that can’t be dispatched in time`);
    if (h.outOfStock) parts.push(`${h.outOfStock} out of stock`);
    if (h.overBudget) parts.push(`${h.overBudget} over budget`);
    if (h.notDeliverable) parts.push(`${h.notDeliverable} that can’t be delivered to you`);
    if (hiddenP) { hiddenP.textContent = parts.length ? `Not shown: ${parts.join(', ')}.` : ''; hiddenP.style.display = parts.length ? '' : 'none'; }
    if (!list || !tpl || !liTpl) return;
    list.replaceChildren(...recs.map((rec, i) => {
      const p = productById(s, rec.productId)!; const art = cloneEl(tpl);
      tid(art, `card-result-${p.slug}`);
      const img = $<HTMLImageElement>(art, 'img')!; img.src = imgUrl(p.img); img.alt = p.name;
      const rank = img.nextElementSibling; if (rank) rank.textContent = String(i + 1);
      const maker = $(art, 'p'); if (maker) maker.textContent = makerById(s, p.makerId)?.brand ?? '';
      const h2 = $(art, 'h2'); if (h2) h2.textContent = p.name;
      const ul = $(art, 'ul')!;
      ul.replaceChildren(...rec.reasons.map(reason => {
        const li = cloneEl(liTpl); const [dot, txt] = $$(li, 'span');
        txt.textContent = reason.text;
        if (reason.kind === 'partial') { dot.style.background = '#B08A55'; dot.style.borderColor = '#B08A55'; }
        if (reason.kind === 'info') { dot.style.background = 'transparent'; dot.style.borderColor = '#34514B'; txt.style.color = '#71645E'; }
        return li;
      }));
      const [add, details] = $$<HTMLAnchorElement>(art, 'a');
      if (add) { add.textContent = `Add to bag, ${formatINR(p.pricePaise)}`; tid(add, `button-add-${p.slug}`); add.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); bagAndOpen(p.id); }); }
      if (details) { details.setAttribute('data-route', `/product/${p.slug}`); tid(details, `link-details-${p.slug}`); }
      return art;
    }));
    if (!recs.length) {
      const box = document.createElement('div'); tid(box, 'empty-results');
      box.setAttribute('style', 'background: #FFFDF9; border-radius: 28px; padding: 36px; font-size: 20px; color: #71645E');
      box.textContent = 'Nothing fits all of that yet. Try a wider budget or no rush, or browse the whole Edit.';
      list.appendChild(box);
    }
    if (saveAll) { const all = ids.length > 0 && ids.every(id => s.wishlist.includes(id)); saveAll.textContent = all ? 'Saved to your wishlist' : 'Save all to my wishlist'; saveAll.disabled = !ids.length; }
  };
  on(ctx, budgetSel, 'change', () => update(s => setFinderAnswer({ ...s, finder: { ...s.finder, answers: { ...answers() } } }, 'budget', budgetSel!.value)));
  on(ctx, needSel, 'change', () => update(s => ({ ...s, finder: { ...s.finder, answers: { ...answers() }, needBy: needSel!.value as NeedBy } })));
  on(ctx, saveAll, 'click', () => update(s => addAllToWishlist(s, ids)));
  on(ctx, share, 'click', () => {
    const s = getState();
    const text = ['My Baksa Tales gift list:', ...ids.map(id => { const p = productById(s, id)!; return `${p.name}, ${formatINR(p.pricePaise)}`; })].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });
  const quiz = byText<HTMLAnchorElement>(root, 'a', 'what kind of giver are you?'); tid(quiz, 'link-giver-quiz');
  render(); ctx.cleanups.push(subscribe(render));
}

/* ------------------------------------------------------------------ Corporate */
export function hydrateCorporate(ctx: Ctx) {
  const { root } = ctx;
  const form = $<HTMLFormElement>(root, 'section#brief form');
  if (!form) return;
  const get = (id: string) => $<HTMLInputElement>(form, `#${id}`)!;
  const ids = { purpose: 'b1', qty: 'b2', budget: 'b3', neededBy: 'b4', name: 'b5', company: 'b6', contact: 'b7' } as const;
  Object.entries(ids).forEach(([k, id]) => tid(get(id), `input-brief-${k}`));
  get('b4').min = TODAY;
  const submit = byText<HTMLButtonElement>(form, 'button', 'Send my brief');
  tid(submit, 'button-send-brief');
  const big = byText(root, 'p', /^Big order\?/)?.parentElement as HTMLElement | null;
  const paintBig = () => { if (big) big.style.display = Number(get('b2').value) >= 200 ? '' : 'none'; };
  on(ctx, get('b2'), 'input', paintBig);
  const send = async (e: Event) => {
    e.preventDefault();
    const input = { purpose: get('b1').value, qty: get('b2').value, budget: get('b3').value, neededBy: get('b4').value, name: get('b5').value, company: get('b6').value, contact: get('b7').value };
    const s = getState();
    const r = submitBrief(s, input);
    (Object.keys(ids) as (keyof typeof ids)[]).forEach(k => fieldError(get(ids[k]), r.errors[k], `error-brief-${k}`));
    if (!r.ok) { const first = (Object.keys(ids) as (keyof typeof ids)[]).find(k => r.errors[k]); if (first) get(ids[first]).focus(); return; }
    if (submit) submit.disabled = true;
    let ref = r.ref!;
    try {
      const saved = await submitSampleCorporateEnquiry({ purpose: input.purpose.trim(), qty: Number(input.qty), budgetPaise: Math.round(Number(input.budget) * 100), neededBy: input.neededBy, name: input.name.trim(), company: input.company.trim(), contact: input.contact.trim() });
      ref = saved.ref;
      const savedState = {
        ...r.state,
        briefs: r.state.briefs.map(brief => brief.ref === r.ref ? { ...brief, ref } : brief),
        enquiries: r.state.enquiries.map(enquiry => enquiry.ref === r.ref ? { ...enquiry, ref } : enquiry),
      };
      update(() => savedState);
      fieldError(submit, null, 'error-brief-save');
    } catch (error) {
      fieldError(submit, error instanceof Error ? error.message : 'Your brief was not saved. Please try again.', 'error-brief-save');
      if (submit) submit.disabled = false;
      return;
    }
    const box = document.createElement('div');
    tid(box, 'brief-confirmation');
    box.setAttribute('role', 'status');
    box.setAttribute('style', 'grid-column: 1 / -1; background: #D5E6DE; border-radius: 28px; padding: 32px; color: #2C4640');
    box.innerHTML = `<p style="margin: 0; font-family: Jost, Georgia, serif; font-size: 13px">Brief received, ${ref}</p><h3 style="margin: 8px 0 0; font-size: 34px; font-weight: 500; color: #352C2B">Thank you, ${input.name.trim().replace(/[<>&]/g, '')}.</h3><p style="margin: 8px 0 0; font-size: 19px">Our gifting team will call you to talk it through. ${input.qty} gifts at about ${formatINR(Math.round(Number(input.budget) * 100))} each.</p>`;
    const again = document.createElement('button'); again.type = 'button'; again.textContent = 'Send another brief'; again.setAttribute('style', BTN_OUTLINE + '; margin-top: 18px'); tid(again, 'button-brief-again');
    again.onclick = () => { box.remove(); Array.from(form.children).forEach(c => ((c as HTMLElement).style.display = '')); get('b5').value = ''; get('b6').value = ''; get('b7').value = ''; paintBig(); };
    box.appendChild(again);
    Array.from(form.children).forEach(c => ((c as HTMLElement).style.display = 'none'));
    form.appendChild(box);
    if (submit) submit.disabled = false;
  };
  on(ctx, submit, 'click', send);
  on(ctx, form, 'submit', send);
  paintBig();
}

/* ------------------------------------------------------------------ Academy */
export function hydrateAcademy(ctx: Ctx) {
  const { root } = ctx;
  const tabs = $$<HTMLButtonElement>(root, 'div[aria-label="Filter classes"] button');
  const active = styleOf(tabs[0]); const idle = styleOf(tabs[1]);
  const articles = $$<HTMLElement>(root, 'article');
  const kinds = ['all', 'Recorded class', 'Live workshop'];
  tabs.forEach((t, i) => {
    tid(t, `tab-${['all', 'recorded', 'live'][i]}`);
    on(ctx, t, 'click', () => {
      pillGroup(tabs, active, idle, i);
      articles.forEach(a => { const k = norm($(a, 'span')?.textContent); setVisible(a, i === 0 || k === kinds[i]); });
    });
  });
  const paint = () => {
    const s = getState();
    articles.forEach(a => {
      const title = norm($(a, 'h2')?.textContent); const c = COURSES_BY_TITLE(s, title); if (!c) return;
      tid(a, `card-course-${c.id}`);
      const link = $<HTMLAnchorElement>(a, 'a'); if (!link) return;
      tid(link, `button-course-${c.id}`);
      if (c.format === 'Live workshop') link.textContent = s.registrations.includes(c.id) ? 'Seat requested' : 'Book a seat';
      else link.textContent = s.bag.some(l => l.id === c.id) ? 'In your bag' : s.registrations.includes(c.id) ? 'Bought' : 'Buy class';
    });
  };
  articles.forEach(a => {
    const link = $<HTMLAnchorElement>(a, 'a');
    on(ctx, link, 'click', e => {
      e.preventDefault(); e.stopPropagation();
      const c = COURSES_BY_TITLE(getState(), norm($(a, 'h2')?.textContent)); if (!c) return;
      if (c.format === 'Live workshop') update(s => ({ ...s, registrations: s.registrations.includes(c.id) ? s.registrations.filter(x => x !== c.id) : [...s.registrations, c.id] }));
      else { update(s => addToBag(s, c.id, 1, 'course')); setBagOpen(true); }
    });
  });
  const propose = $<HTMLAnchorElement>(root, 'a[href="#propose"]'); tid(propose, 'link-propose-class');
  on(ctx, propose, 'click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate('/maker/courses'); });
  paint(); ctx.cleanups.push(subscribe(paint));
}

/* ------------------------------------------------------------------ Maker story page */
export function hydrateMakersDirectory(ctx: Ctx) {
  if (isLiveMode()) hydrateMakersDirectoryLive(ctx);
  hydrateMain(ctx);
}

export function hydrateMakerStory(ctx: Ctx) {
  const s = getState();
  // "Shop <maker>" / "See all": the shop filtered to this maker.
  const makerSlug = ctx.params.slug ?? (ctx.path.match(/^\/makers\/([^/]+)/)?.[1] ?? '');
  // Live mode: the page shows the real maker (P.17); an unknown maker goes back to the directory.
  if (isLiveMode()) {
    if (!fillMakerPageLive(ctx, decodeURIComponent(makerSlug))) { ctx.navigate('/makers'); return; }
    // Product tiles are already this maker's own; wire their hearts and links, then stop.
    const shopTo = `/shop?maker=${encodeURIComponent(makerSlug)}`;
    $$<HTMLAnchorElement>(ctx.root, 'a[href*="shop?maker="]').forEach(a => {
      a.setAttribute('href', `${import.meta.env.BASE_URL.replace(/\/$/, '')}${shopTo}`);
      a.setAttribute('data-route', shopTo);
    });
    hydrateMain(ctx);
    return;
  }
  const shopTo = makerSlug ? `/shop?maker=${encodeURIComponent(makerSlug)}` : '/shop';
  $$<HTMLAnchorElement>(ctx.root, 'a[href*="shop?maker="]').forEach(a => {
    a.setAttribute('href', `${import.meta.env.BASE_URL.replace(/\/$/, '')}${shopTo}`);
    a.setAttribute('data-route', shopTo);
  });
  $$<HTMLAnchorElement>(ctx.root, 'a[data-route^="/product/"]').forEach(a => {
    const name = $(a, 'img')?.getAttribute('alt') || norm(a.textContent);
    const p = productByName(s, name ?? '') ?? s.products.find(x => norm(a.textContent).includes(x.name));
    if (p) { a.setAttribute('data-route', `/product/${p.slug}`); tid(a, `card-product-${p.slug}`); }
  });
  hydrateMain(ctx);
}

/* ------------------------------------------------------------------ Search page */
export function hydrateSearch(ctx: Ctx) {
  const { root } = ctx;
  const initialQ = ctx.search.get('q') ?? '';
  // Find the search display area — the div with the search text + results
  const searchText = root.querySelector<HTMLElement>('[style*="Bodoni Moda"][style*="32px"]');
  const resultsArea = searchText?.closest('div')?.parentElement;
  if (!searchText || !resultsArea) { hydrateMain(ctx); return; }
  // One search bar on this page: the page's own (the header's search button hides here).
  const headerSearch = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="button-search"], [data-testid="bar-search"]'));
  headerSearch.forEach(el => { el.dataset.hiddenOnSearch = el.style.display; el.style.display = 'none'; });
  ctx.cleanups.push(() => headerSearch.forEach(el => { el.style.display = el.dataset.hiddenOnSearch ?? ''; if (el.getAttribute('data-testid') === 'bar-search') el.style.display = 'none'; }));
  // The design's "Nothing for 'umbrella'" example shows only when a search really finds nothing.
  const nothing = Array.from(root.querySelectorAll<HTMLElement>('h3')).find(h => /^Nothing for/.test((h.textContent ?? '').trim()));
  const nothingBox = (nothing?.closest('section') ?? nothing?.parentElement?.parentElement?.parentElement) as HTMLElement | null;
  if (nothingBox) nothingBox.style.display = 'none';

  const render = (q: string) => {
    if (!q) {
      // No search yet: drop the design's sample results and invite one.
      searchText.textContent = '';
      const bar = resultsArea.firstElementChild!;
      const hint = document.createElement('p'); tid(hint, 'text-search-hint');
      hint.style.cssText = 'margin:32px 0;color:#71645E;font-size:16px;font-weight:300';
      hint.textContent = 'Type a gift, a maker or a material, and press Enter.';
      resultsArea.replaceChildren(bar, hint);
      const box = document.createElement('input'); tid(box, 'input-search-page');
      box.type = 'search'; box.placeholder = 'Search gifts and makers'; box.setAttribute('aria-label', 'Search gifts and makers');
      box.style.cssText = searchText.style.cssText + ';border:0;background:transparent;outline:none;min-width:0;color:#352C2B';
      searchText.replaceWith(box);
      ctx.cleanups.push(attachSuggestions(box, box.parentElement ?? resultsArea, to => ctx.navigate(to)));
      box.focus();
      return;
    }
    const s = getState();
    // Same matching as the suggestions: name, maker, material, technique, story; every word must match.
    const matches = liveProducts(s)
      .map(p => ({ p, score: scoreProduct({ id: p.id, slug: p.slug, makerId: p.makerId, name: p.name, pricePaise: p.pricePaise, image: p.img, material: p.material, description: p.story ?? '', dispatchDays: p.dispatchDays, stock: p.stock, madeToOrder: p.madeToOrder, technique: p.technique, occasions: p.occasions, recipients: p.recipients },
        (() => { const m = makerById(s, p.makerId); return m ? { id: m.id, slug: m.slug, brand: m.brand, craft: m.craft, tagline: m.tagline, story: m.story, image: m.img } : undefined; })(), q) }))
      .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 24).map(x => x.p);
    searchText.textContent = q;
    // Clear existing results (keep the search bar row)
    const bar = resultsArea.firstElementChild!;
    resultsArea.replaceChildren(bar);
    if (nothingBox) nothingBox.style.display = matches.length ? 'none' : '';
    if (!matches.length) {
      const em = nothing?.querySelector('em'); if (em) em.textContent = q;
      if (!nothingBox) {
        const none = document.createElement('p');
        none.style.cssText = 'margin:32px 0;color:#71645E;font-size:16px';
        none.textContent = `No gifts found for "${q}". Try a different word.`;
        resultsArea.appendChild(none);
      }
      return;
    }
    const countP = document.createElement('p');
    countP.style.cssText = 'margin:32px 0 12px;font-size:10.5px;font-weight:500;letter-spacing:.24em;text-transform:uppercase;color:#B08A55';
    countP.textContent = `Gifts · ${matches.length}`;
    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column';
    matches.forEach(p => {
      const a = document.createElement('a');
      const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
      a.href = `${BASE}/product/${p.slug}`;
      a.setAttribute('data-route', `/product/${p.slug}`);
      tid(a, `search-result-${p.slug}`);
      a.style.cssText = 'display:grid;grid-template-columns:64px 1fr auto;gap:14px;align-items:center;padding:10px 0;text-decoration:none;color:#352C2B;border-bottom:1px solid #E8DDD1';
      const maker = makerById(s, p.makerId);
      const name = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const highlighted = p.name.replace(new RegExp(name, 'gi'), m => `<mark style="background:#FAF1D6;color:inherit">${m}</mark>`);
      a.innerHTML = `<span style="aspect-ratio:4/5;overflow:hidden;display:block"><img src="${imgUrl(p.img)}" alt="" style="width:100%;height:100%;object-fit:cover"></span><span><span style="display:block;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#71645E">${maker?.brand ?? ''}</span><span style="font-family:'Bodoni Moda',Didot,Georgia,serif;font-size:18px">${highlighted}</span></span><span style="font-size:14px">${formatINR(p.pricePaise)}</span>`;
      list.appendChild(a);
    });
    resultsArea.append(countP, list);
  };

  render(initialQ);
  hydrateMain(ctx);
}

export function hydrateSell(ctx: Ctx, supabaseUrl: string, anonKey: string) {
  const { root } = ctx;

  // The form has: name, brand, phone, city, craft/story, instagram, price range.
  // Find inputs by placeholder since the template has no name/id attributes on them.
  const inputs = $$<HTMLInputElement>(root, 'input[type="text"]');
  const nameInput   = inputs.find(i => i.placeholder === 'Your name');
  const brandInput  = inputs.find(i => i.placeholder === 'Your brand');
  const phoneInput  = inputs.find(i => i.placeholder === '98765 43210');
  const cityInput   = inputs.find(i => i.placeholder === 'Where you make');
  const craftInput  = inputs.find(i => i.placeholder === 'A few lines about your craft and story');
  const igInput     = inputs.find(i => i.placeholder === '@yourbrand');

  if (nameInput) tid(nameInput, 'input-sell-name');
  if (brandInput) tid(brandInput, 'input-sell-brand');
  if (phoneInput) tid(phoneInput, 'input-sell-phone');
  if (cityInput) tid(cityInput, 'input-sell-city');
  if (craftInput) tid(craftInput, 'input-sell-craft');
  if (igInput) tid(igInput, 'input-sell-instagram');

  // Find the submit button — the last button near the apply section
  const applySection = root.querySelector<HTMLElement>('#apply') ?? root.querySelector<HTMLElement>('[id="bzsva"]');
  const submitBtn = applySection
    ? $$<HTMLButtonElement>(applySection, 'button').at(-1)
    : $$<HTMLButtonElement>(root, 'button[type="button"]').at(-1);
  if (submitBtn) tid(submitBtn, 'button-sell-submit');

  if (!submitBtn) return;

  on(ctx, submitBtn, 'click', async () => {
    // Validate required fields
    const name = nameInput?.value.trim() ?? '';
    const brand = brandInput?.value.trim() ?? '';
    const phone = phoneInput?.value.trim().replace(/\s+/g, '') ?? '';
    const city = cityInput?.value.trim() ?? '';
    const craft = craftInput?.value.trim() ?? '';

    // Clear previous errors
    [nameInput, brandInput, phoneInput, cityInput, craftInput].forEach(el => {
      if (el) fieldError(el.parentElement as HTMLElement, null, `error-sell-${el.getAttribute('data-testid') ?? 'field'}`);
    });

    let valid = true;
    if (!name) { fieldError(nameInput?.parentElement as HTMLElement, 'Please enter your name.', 'error-sell-name'); valid = false; }
    if (!brand) { fieldError(brandInput?.parentElement as HTMLElement, 'Please enter your brand name.', 'error-sell-brand'); valid = false; }
    if (!/^\d{10}$/.test(phone)) { fieldError(phoneInput?.parentElement as HTMLElement, 'Enter a 10-digit phone number.', 'error-sell-phone'); valid = false; }
    if (!city) { fieldError(cityInput?.parentElement as HTMLElement, 'Please enter your city.', 'error-sell-city'); valid = false; }
    if (!craft) { fieldError(craftInput?.parentElement as HTMLElement, 'Tell us a bit about your craft.', 'error-sell-craft'); valid = false; }
    if (!valid) return;

    // Check for Supabase session
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    if (!sessionKey) {
      // No session — navigate to sign up with intent to return
      localStorage.setItem('baksa-sell-draft', JSON.stringify({ name, brand, phone, city, craft, instagram: igInput?.value.trim() ?? '' }));
      ctx.navigate('/sign-in?role=maker&next=/sell');
      return;
    }

    let sessionToken: string;
    try {
      sessionToken = JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token;
      if (!sessionToken) throw new Error('missing token');
    } catch {
      ctx.navigate('/sign-in?role=maker&next=/sell');
      return;
    }

    const userId = JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.user?.id as string | undefined;
    if (!userId) { ctx.navigate('/sign-in?role=maker&next=/sell'); return; }

    submitBtn.disabled = true;
    const originalText = submitBtn.textContent ?? '';
    submitBtn.textContent = 'Sending…';

    try {
      await submitVendorApplication(supabaseUrl, anonKey, sessionToken, {
        brand, contact_name: name, phone, craft, city, applicant_user_id: userId,
      });
      // Success — show confirmation
      submitBtn.textContent = 'Application sent ✓';
      submitBtn.style.background = '#34514B';
      localStorage.removeItem('baksa-sell-draft');
      // Clear fields
      [nameInput, brandInput, phoneInput, cityInput, craftInput, igInput].forEach(el => { if (el) el.value = ''; });
      // Scroll to button so the success state is visible
      submitBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
      fieldError(submitBtn.parentElement as HTMLElement, err instanceof Error ? err.message : 'Something went wrong. Please try again.', 'error-sell-submit');
    }
  });

  // Restore draft if returning from sign-in
  const draft = localStorage.getItem('baksa-sell-draft');
  if (draft) {
    try {
      const d = JSON.parse(draft) as Record<string, string>;
      if (nameInput && d.name) nameInput.value = d.name;
      if (brandInput && d.brand) brandInput.value = d.brand;
      if (phoneInput && d.phone) phoneInput.value = d.phone;
      if (cityInput && d.city) cityInput.value = d.city;
      if (craftInput && d.craft) craftInput.value = d.craft;
      if (igInput && d.instagram) igInput.value = d.instagram;
    } catch { /* ignore */ }
  }
}
