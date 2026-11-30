/**
 * Live public pages (launch clean-up): the designs' sample makers and products
 * on Home, Sell, the five mood pages and The Gifting Edit become real ones from
 * the catalogue; a part with nothing real to show is hidden. Text the team still
 * has to supply ("[price]", "[teacher]") is removed rather than shown.
 */
import { $, $$, type Ctx, esc } from '../dom';
import type { LiveCatalog, LiveCatalogMaker, LiveCatalogProduct } from '../live';
import { formatINR } from '../store';

let cached: Promise<LiveCatalog | null> | null = null;
/** The live catalogue (published makers, live products), fetched once per page load. */
export function liveCatalog(): Promise<LiveCatalog | null> {
  cached ??= fetch('/api/catalog', { cache: 'no-store' }).then(r => r.ok ? r.json() as Promise<LiveCatalog> : null)
    .then(c => c && c.sample === false && Array.isArray(c.makers) && Array.isArray(c.products) ? c : null).catch(() => null);
  return cached;
}
/** Tests reset the cache between cases. */
export const resetLiveCatalog = () => { cached = null; };

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const route = (a: HTMLAnchorElement, to: string) => { a.href = `${BASE}${to}`; a.setAttribute('data-route', to); };
const onSale = (c: LiveCatalog) => c.products.filter(p => (p.status ?? 'live') === 'live');
const photo = (p: LiveCatalogProduct) => p.images?.[0] || p.image || '';
const makerPhoto = (c: LiveCatalog, m: LiveCatalogMaker) => m.image || m.workshopImages?.[0] || photo(c.products.find(p => p.makerId === m.id) ?? ({} as LiveCatalogProduct));
const textIs = (el: Element, re: RegExp) => re.test((el.textContent ?? '').replace(/\s+/g, ' ').trim());

// Home: "Meet the makers" shows a real maker (the spotlight one if set).
export function homeMakerLive(ctx: Ctx) {
  const label = $$<HTMLElement>(ctx.root, 'p').find(p => textIs(p, /^Meet the makers$/i) && p.nextElementSibling?.tagName === 'H2');
  const col = label?.parentElement; const sec = col?.closest('section') as HTMLElement | null;
  if (!col || !sec) return;
  sec.style.visibility = 'hidden';
  void liveCatalog().then(c => {
    const makers = (c?.makers ?? []).filter(m => m.brand);
    if (!c || !makers.length) { sec.style.display = 'none'; return; }
    const m = makers.find(x => x.spotlight) ?? makers.find(x => x.story) ?? makers[0]!;
    const ps = $$<HTMLElement>(col, ':scope > p');
    const [name, craft, story] = [ps[2], ps[3], ps[4]];
    if (name) name.textContent = m.brand;
    if (craft) { craft.textContent = m.craft || m.tagline || ''; if (!craft.textContent) craft.remove(); }
    if (story) { const t = (m.story || m.bio || m.tagline || '').trim(); story.textContent = t.length > 240 ? `${t.slice(0, 237).replace(/\s+\S*$/, '')}…` : t; if (!t) story.remove(); }
    const link = $$<HTMLAnchorElement>(col, 'a').find(a => /\[maker\]|%5Bmaker%5D/.test(a.getAttribute('href') ?? ''));
    if (link) route(link, `/makers/${m.slug}`);
    const fig = $<HTMLElement>(sec, 'figure');
    const portrait = fig?.firstElementChild as HTMLElement | null;
    const img = makerPhoto(c, m);
    if (portrait && img) portrait.innerHTML = `<img src="${esc(img)}" alt="${esc(m.brand)}" style="width:100%;height:100%;object-fit:cover;display:block;border-radius:4px">`;
    const small = $<HTMLElement>(fig ?? sec, '.ed'); const piece = onSale(c).find(p => p.makerId === m.id && photo(p) && photo(p) !== img);
    if (small) { if (piece) small.innerHTML = `<img src="${esc(photo(piece))}" alt="${esc(`${piece.name} by ${m.brand}`)}" style="width:100%;height:100%;object-fit:cover;display:block">`; else small.remove(); }
    sec.style.visibility = '';
  });
}

// Sell: the "In good company" strip lists makers who really sell here.
export function sellMakersLive(ctx: Ctx) {
  const label = $$<HTMLElement>(ctx.root, 'p').find(p => textIs(p, /^In good company$/i));
  const sec = label?.closest('section') as HTMLElement | null; if (!sec) return;
  const strip = $$<HTMLElement>(sec, 'div').find(d => $$<HTMLElement>(d, ':scope > span').length > 4);
  sec.style.display = 'none';
  void liveCatalog().then(c => {
    const brands = (c?.makers ?? []).map(m => m.brand).filter(Boolean);
    if (!strip || brands.length < 3) return; // a strip of one or two names looks empty
    const [nameSpan, starSpan] = $$<HTMLElement>(strip, ':scope > span');
    if (!nameSpan || !starSpan) return;
    strip.replaceChildren(...brands.flatMap(b => { const n = nameSpan.cloneNode() as HTMLElement; n.textContent = b; return [n, starSpan.cloneNode(true)]; }));
    sec.style.display = '';
  });
  // The cost answer carries a note for the team; shoppers shouldn't see it.
  $$<HTMLElement>(ctx.root, 'details p').forEach(p => { if (p.textContent?.includes('[Please confirm.]')) p.textContent = p.textContent.replace(/\s*\[Please confirm\.\]/, ''); });
}

const MOODS: Record<string, string> = { '/the-explorer': 'explorer', '/the-heart-giver': 'heart', '/the-showstopper': 'showstopper', '/the-soul-soother': 'soother', '/the-thoughtful-planner': 'thoughtful' };
// Mood pages: the edit shows real pieces for that mood, or none.
export function moodPicksLive(ctx: Ctx) {
  const feel = MOODS[ctx.path]; if (!feel) return;
  const cards = $$<HTMLAnchorElement>(ctx.root, 'a.tale').filter(a => /\[product\]|%5Bproduct%5D/.test(a.getAttribute('href') ?? ''));
  const grid = cards[0]?.parentElement; if (!grid) return;
  grid.style.visibility = 'hidden';
  void liveCatalog().then(c => {
    const picks = c ? onSale(c).filter(p => p.feels?.includes(feel)).slice(0, Math.max(cards.length, 3)) : [];
    if (!picks.length) {
      const note = document.createElement('p'); note.setAttribute('data-testid', 'text-mood-empty');
      note.style.cssText = 'margin:40px 0 0;font-size:16px;font-weight:300;color:#71645E';
      note.textContent = 'New pieces for this mood are on their way. In the meantime, the whole shop is open.';
      grid.replaceWith(note); return;
    }
    const tpl = cards[0]!;
    grid.replaceChildren(...picks.map(p => {
      const a = tpl.cloneNode(true) as HTMLAnchorElement; route(a, `/product/${p.slug}`); a.setAttribute('data-testid', `card-mood-${p.slug}`);
      const img = $<HTMLImageElement>(a, 'img'); if (img) { if (photo(p)) img.src = photo(p); else img.removeAttribute('src'); img.alt = p.name; }
      const parts = Array.from(a.children) as HTMLElement[];
      const maker = c!.makers.find(m => m.id === p.makerId)?.brand ?? '';
      if (parts[1]) parts[1].textContent = maker;
      const [nm, pr] = Array.from(parts[2]?.children ?? []) as HTMLElement[];
      if (nm) nm.textContent = p.name; if (pr) pr.textContent = formatINR(p.pricePaise);
      return a;
    }));
    grid.style.visibility = '';
  });
}

// The Gifting Edit: the maker cards are real makers; enquiries go through the form.
export function giftingEditLive(ctx: Ctx) {
  const cards = $$<HTMLElement>(ctx.root, 'div').filter(d => d.firstElementChild?.classList.contains('ed') && /Enquire/.test(d.textContent ?? '') && $$(d, 'a[href="#enquire"]').length === 1);
  const grid = cards[0]?.parentElement; if (!grid) return;
  // Occasion and mood chips filter the design's sample makers; makers don't set these yet.
  const filters = $$<HTMLElement>(grid.parentElement ?? ctx.root, ':scope > div').filter(d => d !== grid && /^(All occasions|Gifting mood|Any mood)/i.test((d.textContent ?? '').trim()));
  const count = $$<HTMLElement>(ctx.root, 'span, p').find(e => /^\d+ makers?$/.test((e.textContent ?? '').trim()));
  grid.style.visibility = 'hidden';
  void liveCatalog().then(c => {
    const makers = c?.makers.filter(m => m.brand) ?? [];
    filters.forEach(f => { f.style.display = 'none'; });
    if (count) count.textContent = makers.length ? `${makers.length} maker${makers.length === 1 ? '' : 's'}` : '';
    if (!c || !makers.length) {
      const note = document.createElement('p'); note.setAttribute('data-testid', 'text-gifting-edit-empty');
      note.style.cssText = 'margin:40px 0 0;font-size:16px;font-weight:300;color:#71645E';
      note.textContent = 'Tell us what you have in mind and we’ll put together a shortlist of makers for you.';
      grid.replaceWith(note); return;
    }
    const tpl = cards[0]!;
    grid.replaceChildren(...makers.slice(0, 12).map(m => {
      const card = tpl.cloneNode(true) as HTMLElement; card.setAttribute('data-testid', `card-edit-${m.slug}`);
      const img = $<HTMLImageElement>(card, 'img'); const src = makerPhoto(c, m);
      if (img) { if (src) { img.src = src; img.alt = m.brand; } else img.remove(); }
      const body = card.children[1] as HTMLElement | undefined;
      const spans = body ? (Array.from(body.children) as HTMLElement[]) : [];
      if (spans[0]) spans[0].textContent = m.craft || m.category || 'Handmade';
      if (spans[1]) spans[1].textContent = m.brand;
      if (spans[2]) { spans[2].textContent = m.tagline || m.craft || ''; if (!spans[2].textContent) spans[2].remove(); }
      spans.slice(3, -1).forEach(s => s.remove()); // "why this gift matters" and sample tags
      const view = document.createElement('a'); route(view, `/makers/${m.slug}`); view.textContent = 'See their work';
      view.style.cssText = 'font-size:12px;color:#71645E;text-decoration:underline;text-underline-offset:3px';
      const priceNote = spans.at(-1)?.firstElementChild; if (priceNote) priceNote.replaceWith(view);
      return card;
    }));
    grid.style.visibility = '';
  });
}

// The Buzz Lab (public): courses are for Baksa makers and sold on TagMango; point there instead of sample classes.
export function buzzLabPublicLive(ctx: Ctx) {
  const cards = $$<HTMLAnchorElement>(ctx.root, 'a.lp').filter(a => /\[class\]|%5Bclass%5D/.test(a.getAttribute('href') ?? ''));
  const grid = cards[0]?.parentElement; if (!grid) return;
  grid.previousElementSibling?.querySelector('.chip')?.parentElement?.remove(); // topic filters for the sample classes
  const box = document.createElement('div'); box.setAttribute('data-testid', 'card-buzzlab-makers');
  box.style.cssText = 'margin-top:32px;padding:32px 36px;background:#FFFDF9;border:1px solid #E8DDD1;max-width:720px';
  box.innerHTML = `<p style="margin:0;font-family:'Bodoni Moda',Didot,Georgia,serif;font-size:26px;line-height:1.25">Courses for Baksa makers</p>
    <p style="margin:12px 0 0;font-size:15.5px;font-weight:300;line-height:1.75;color:#71645E">Live and recorded sessions on pricing, photography, packaging and telling your story, taught by the Baksa Tales team. Makers find them, with dates and prices, in their maker portal.</p>
    <div style="margin-top:20px;display:flex;flex-wrap:wrap;gap:14px 28px"><a href="${BASE}/maker/buzz-lab" data-route="/maker/buzz-lab" class="ul" style="color:#752F43">Makers: see the courses →</a><a href="${BASE}/sell" data-route="/sell" class="ul" style="color:#352C2B">Not selling with us yet? Apply →</a></div>`;
  grid.replaceWith(box);
  // Leftover "[…]" notes in other parts of the page.
  scrubPlaceholders(ctx.root);
}

// Gifting Studio: keepsake boxes are customised, so the price depends on the design and quantity.
export function giftingStudioLive(ctx: Ctx) {
  $$<HTMLElement>(ctx.root, 'li').forEach(li => {
    const t = li.lastChild;
    if (t && /₹\[price\]/.test(t.textContent ?? '')) t.textContent = 'Customised for your gift: the price depends on the design and quantity';
  });
  scrubPlaceholders(ctx.root);
}

/** Removes design notes in square brackets from text (never inside inputs or scripts). */
export function scrubPlaceholders(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hits: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\[[^\]\n]{1,40}\]/.test(n.nodeValue ?? '') && !n.parentElement?.closest('script,style,textarea')) hits.push(n as Text);
  for (const t of hits) {
    t.nodeValue = (t.nodeValue ?? '').replace(/\s*·?\s*(with\s+)?\[[^\]\n]{1,40}\]/g, '').replace(/\s+·\s*$/, '');
    const el = t.parentElement; if (el && !el.textContent?.trim() && !el.querySelector('img,svg')) el.style.display = 'none';
  }
}
