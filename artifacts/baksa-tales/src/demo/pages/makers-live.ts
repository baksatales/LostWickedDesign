/**
 * Live Makers directory (/makers, roadmap P.16) and maker pages (/makers/<slug>, P.17):
 * the approved designs filled with the real makers from Supabase. Sample mode keeps the design.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR, getState, imgUrl, liveProducts } from '../store';
import type { DemoMaker, DemoProduct } from '../catalog';
import { awayText } from './product-live';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const CATEGORY_LABEL: Record<string, string> = { home: 'Home', textiles: 'Textiles', food: 'Food', wellness: 'Wellness', jewellery: 'Jewellery' };
const TILE_COLOURS = ['#F4E7E5', '#FAF1D6', '#E9EDE2', '#EEEAF3'];
const ON = { background: '#752F43', color: '#FAF6EF', borderColor: '#752F43' };
const OFF = { background: '#FFFDF9', color: '#352C2B', borderColor: '#E8DDD1' };
const link = (a: Element, to: string) => { a.setAttribute('href', `${BASE}${to}`); a.setAttribute('data-route', to); };
const hasPhoto = (m: DemoMaker) => !!m.img && m.img !== 'logo-mark';
/** Show or hide an element whose design sets its own display (so the hidden attribute alone has no effect). */
const show = (el: HTMLElement | null | undefined, on: boolean) => {
  if (!el) return;
  if (el.dataset.display === undefined) el.dataset.display = el.style.display;
  el.style.display = on ? el.dataset.display : 'none';
};
const isShown = (el: HTMLElement) => el.style.display !== 'none';
const firstSentences = (text: string, max = 320) => {
  const t = text.trim(); if (t.length <= max) return t;
  const cut = t.slice(0, max); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`;
};
const founderLine = (m: DemoMaker) => [m.founder ? `Founded by ${m.founder}` : '', m.city ?? ''].filter(Boolean).join(' · ');
const piecesBy = (m: DemoMaker): DemoProduct[] => liveProducts(getState()).filter(p => p.makerId === m.id);

/** A maker's picture (or their initial on the design's coloured tile) inside `box`. */
function paintPortrait(box: HTMLElement, m: DemoMaker, colour?: string) {
  box.replaceChildren();
  if (colour) box.style.background = colour;
  if (hasPhoto(m)) {
    const img = document.createElement('img');
    img.src = imgUrl(m.img); img.alt = m.founder ? `${m.founder} of ${m.brand}` : m.brand; img.loading = 'lazy';
    img.style.cssText = 'width: 100%; height: 100%; object-fit: cover; display: block';
    box.appendChild(img);
  } else {
    const letter = document.createElement('span');
    letter.textContent = m.brand.trim().charAt(0).toUpperCase();
    letter.setAttribute('aria-hidden', 'true');
    letter.style.cssText = "font-family: 'Bodoni Moda', Didot, Georgia, serif; font-size: 64px; color: #752F43; opacity: .35";
    box.appendChild(letter);
  }
}

/* --------------------------------------------------------------- /makers */
export function hydrateMakersDirectoryLive(ctx: Ctx) {
  const { root } = ctx;
  const s = getState();
  const cards = $$<HTMLAnchorElement>(root, 'a.tale');
  const grid = cards[0]?.parentElement;
  if (!grid) return;
  const template = cards[0].cloneNode(true) as HTMLAnchorElement;
  const counts = new Map(s.makers.map(m => [m.id, piecesBy(m).length]));
  // Makers with pieces on sale first, then A–Z.
  const makers = [...s.makers].sort((a, b) => Number((counts.get(b.id) ?? 0) > 0) - Number((counts.get(a.id) ?? 0) > 0) || a.brand.localeCompare(b.brand));

  const card = (m: DemoMaker, i: number) => {
    const c = template.cloneNode(true) as HTMLAnchorElement;
    link(c, `/makers/${m.slug}`);
    tid(c, `card-maker-${m.slug}`);
    c.dataset.category = m.category ?? '';
    const [tile, cat, name, line, by] = $$<HTMLSpanElement>(c, ':scope > span');
    if (tile) paintPortrait(tile, m, TILE_COLOURS[i % TILE_COLOURS.length]);
    if (cat) cat.textContent = m.category ? CATEGORY_LABEL[m.category] : 'Maker';
    if (name) name.textContent = m.brand;
    if (line) line.textContent = m.tagline || m.craft;
    if (by) { by.textContent = founderLine(m); show(by, !!by.textContent); }
    return c;
  };
  // Every maker goes in the first grid; the design's second grid (after the spotlight) is not needed.
  const all = makers.map(card);
  grid.replaceChildren(...all);
  $$<HTMLElement>(root, 'section').forEach(sec => { if (sec !== grid.closest('section') && sec.querySelector('a.tale')) sec.remove(); });

  // Count line and category filters (only categories that have makers).
  const countLine = $$<HTMLSpanElement>(root, 'span').find(sp => /makers ·/.test(sp.textContent ?? ''));
  const chips = $$<HTMLButtonElement>(root, 'button.chip');
  const present = new Set(makers.map(m => m.category).filter(Boolean));
  let filter = 'all';
  const apply = () => {
    let shown = 0;
    all.forEach(c => { const on = filter === 'all' || c.dataset.category === filter; show(c, on); if (on) shown++; });
    if (countLine) countLine.textContent = `${shown} maker${shown === 1 ? '' : 's'}`;
    chips.forEach(ch => { const key = ch.dataset.filter; const on = key === filter; ch.setAttribute('aria-pressed', String(on)); Object.assign(ch.style, on ? ON : OFF); });
  };
  chips.forEach(ch => {
    const label = (ch.textContent ?? '').trim();
    const key = label === 'All' ? 'all' : Object.keys(CATEGORY_LABEL).find(k => CATEGORY_LABEL[k] === label);
    if (!key || (key !== 'all' && !present.has(key as DemoMaker['category']))) { show(ch, false); return; }
    ch.dataset.filter = key; tid(ch, `chip-makers-${key}`);
    const pick = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); filter = key; apply(); };
    ch.addEventListener('click', pick, true);
    ctx.cleanups.push(() => ch.removeEventListener('click', pick, true));
  });
  // With fewer than two categories in use, filters add nothing: hide the row.
  if (present.size < 2) chips.forEach(ch => show(ch, false));
  apply();

  // Spotlight: the one maker chosen in admin, or the section hides.
  const spotHeading = $$<HTMLParagraphElement>(root, 'p').find(p => (p.textContent ?? '').trim() === 'Maker spotlight');
  const spotSection = spotHeading?.closest('section');
  const spot = makers.find(m => m.spotlight);
  if (spotSection && !spot) spotSection.remove();
  if (spotSection && spot && spotHeading) {
    tid(spotSection, 'section-maker-spotlight');
    const body = spotHeading.parentElement!;
    const portrait = body.previousElementSibling as HTMLElement | null;
    if (portrait) { portrait.style.overflow = 'hidden'; paintPortrait(portrait, spot); }
    spotHeading.textContent = spot.sponsored ? 'Sponsored · Maker spotlight' : 'Maker spotlight';
    const h2 = $<HTMLHeadingElement>(body, 'h2');
    if (h2) h2.innerHTML = spot.craft ? `${esc(spot.brand)}, <em style="color: #752F43">${esc(spot.craft.charAt(0).toLowerCase() + spot.craft.slice(1))}.</em>` : esc(spot.brand);
    const [intro, quote] = $$<HTMLParagraphElement>(body, ':scope > p').slice(1);
    const story = spot.bio || spot.story;
    if (intro) { intro.textContent = firstSentences(story || [spot.tagline, founderLine(spot)].filter(Boolean).join('. ')); show(intro, !!intro.textContent); }
    if (quote) { quote.textContent = spot.tagline ? `“${spot.tagline}”` : ''; show(quote, !!spot.tagline); }
    const [shop, read] = $$<HTMLAnchorElement>(body, 'a');
    if (shop) { shop.textContent = `Shop ${spot.brand}`; link(shop, `/shop?maker=${encodeURIComponent(spot.slug)}`); tid(shop, 'link-spotlight-shop'); }
    if (read) { read.textContent = 'Read their story'; link(read, `/makers/${spot.slug}`); tid(read, 'link-spotlight-story'); }
  }
}

/* -------------------------------------------------------- /makers/<slug> */
/** Fills the maker page for a real maker. Returns false when there is no such maker (the caller goes back to /makers). */
export function fillMakerPageLive(ctx: Ctx, slug: string): boolean {
  const { root } = ctx;
  const s = getState();
  const m = s.makers.find(x => x.slug === slug || x.id === slug);
  if (!m) return false;
  const pieces = piecesBy(m);

  const crumb = $(root, 'nav[aria-label="Breadcrumb"] [aria-current="page"]'); if (crumb) crumb.textContent = m.brand;
  // The box itself: the span with the design's caption, then its parent (not the larger block around it).
  const portrait = $$<HTMLSpanElement>(root, 'span').find(sp => /^Portrait of the maker/.test((sp.textContent ?? '').trim()) && !sp.children.length)?.parentElement;
  if (portrait) { portrait.style.overflow = 'hidden'; paintPortrait(portrait, m); tid(portrait, 'img-maker-portrait'); }
  const h1 = $<HTMLHeadingElement>(root, 'h1');
  if (h1) { h1.textContent = m.brand; tid(h1, 'text-maker-name'); }
  const craftLine = h1?.nextElementSibling as HTMLElement | null;
  if (craftLine) { craftLine.textContent = [m.craft, m.city, m.startedYear ? `since ${m.startedYear}` : ''].filter(Boolean).join(' · '); tid(craftLine, 'text-maker-craft'); }
  const quote = craftLine?.nextElementSibling as HTMLElement | null;
  if (quote) { quote.textContent = m.tagline ? `“${m.tagline}”` : ''; show(quote, !!m.tagline); }
  if (m.away && h1 && !$(root, '[data-testid="text-maker-away"]')) {
    const n = document.createElement('p');
    n.textContent = awayText(m); n.setAttribute('data-testid', 'text-maker-away');
    n.style.cssText = 'margin:14px 0 4px;padding:10px 14px;border-radius:10px;background:#EEEAF3;font-size:14px;line-height:1.5;color:#3A1824;max-width:560px;letter-spacing:0;text-transform:none';
    craftLine?.after(n);
  }
  const intro = quote?.nextElementSibling as HTMLElement | null;
  // The intro uses the bio, or the opening of the story; "How it began" then carries on from there (never repeats it).
  const ownBio = !!m.bio && m.bio !== m.story;
  const opening = ownBio ? '' : firstSentences(m.story, 240).replace(/…$/, '');
  if (intro) {
    const who = m.founder ? `${m.brand} is ${m.founder}’s studio${m.city ? ` in ${m.city}` : ''}.` : '';
    intro.textContent = ownBio ? m.bio : [who, opening].filter(Boolean).join(' ');
    show(intro, !!intro.textContent); tid(intro, 'text-maker-intro');
  }
  const began = ownBio ? m.story : m.story.slice(opening.length).trim();
  const badges = intro?.nextElementSibling as HTMLElement | null;
  if (badges) {
    $$<HTMLSpanElement>(badges, 'span').forEach(b => {
      const t = b.textContent ?? '';
      show(b, /Verified/.test(t) ? !!m.trusted : /army families/.test(t) ? !!m.oliveGreen : false);
    });
    show(badges, $$<HTMLSpanElement>(badges, 'span').some(isShown));
  }
  const shopBtn = $$<HTMLAnchorElement>(root, 'a').find(a => /^Shop /.test((a.textContent ?? '').trim()));
  if (shopBtn) shopBtn.textContent = `Shop ${m.brand}`;

  // i. How it began · ii. How it's made · iii. Who it helps: only the parts with real words.
  const story: Record<string, string> = {
    'How it began': began,
    'How it’s made': [m.craft, m.techniques?.length ? `Techniques: ${m.techniques.join(', ')}.` : ''].filter(Boolean).join('. '),
    'Who it helps': m.oliveGreen ? `${m.brand} is an Olive Green business, run by a member of an Indian armed forces family.` : '',
  };
  const parts = $$<HTMLParagraphElement>(root, 'p').filter(p => (p.textContent ?? '').trim() in story);
  parts.forEach(title => {
    const block = title.parentElement!; const text = title.nextElementSibling as HTMLElement | null;
    const words = story[(title.textContent ?? '').trim()];
    if (text) text.textContent = words;
    show(block, !!words);
  });
  const storyRow = parts[0]?.parentElement?.parentElement;
  if (storyRow) {
    const shown = parts.filter(p => isShown(p.parentElement!));
    shown.forEach((p, i) => { const n = p.previousElementSibling; if (n) n.textContent = ['i.', 'ii.', 'iii.'][i]; });
    if (!shown.length) storyRow.closest('section')?.remove();
    else storyRow.style.gridTemplateColumns = `repeat(${shown.length}, minmax(0, 1fr))`;
  }

  // Workshop photos (script 025): a quiet strip after the story, only when there are some.
  $(root, '[data-testid="maker-workshop"]')?.remove();
  if (m.workshopImages?.length) {
    const storySection = parts[0]?.closest('section') ?? h1?.closest('section');
    const strip = document.createElement('section');
    tid(strip, 'maker-workshop');
    strip.style.cssText = 'max-width: 1200px; margin: 0 auto; padding: 8px 24px 56px';
    strip.innerHTML = `<p style="margin: 0 0 16px; font-size: 11px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; color: #752F43">In the workshop</p>
      <div style="display: grid; grid-template-columns: repeat(${Math.min(m.workshopImages.length, 3)}, minmax(0, 1fr)); gap: 14px">${m.workshopImages.map(u =>
        `<div style="aspect-ratio: 4 / 3; overflow: hidden; background: #F5EFE7"><img src="${esc(u)}" alt="${esc(m.brand)} at work" loading="lazy" style="width: 100%; height: 100%; object-fit: cover"></div>`).join('')}</div>`;
    storySection?.after(strip);
  }

  // "From <maker>": that maker's own pieces.
  const fromHeading = $$<HTMLHeadingElement>(root, 'h2').find(h => /^From /.test((h.textContent ?? '').trim()));
  const fromSection = fromHeading?.closest('section');
  if (fromSection && fromHeading) {
    fromHeading.innerHTML = `From <em style="color: #752F43">${esc(m.brand)}</em>`;
    const seeAll = $<HTMLAnchorElement>(fromSection, 'a[data-route^="/shop"], a[href*="shop?maker"]');
    if (seeAll) { seeAll.textContent = `See all ${pieces.length}`; show(seeAll, pieces.length > 4); }
    const tiles = $$<HTMLElement>(fromSection, 'div.lp');
    tiles.forEach((tile, i) => {
      const p = pieces[i];
      if (!p) { show(tile, false); return; }
      tid(tile, `card-product-${p.slug}`);
      const img = $<HTMLImageElement>(tile, 'img'); if (img) img.src = imgUrl(p.img);
      const nm = $(tile, '.pn'); if (nm) { nm.textContent = p.name; const mk = nm.previousElementSibling; if (mk) mk.textContent = m.brand; const pr = nm.nextElementSibling; if (pr) pr.textContent = formatINR(p.pricePaise); }
      $(tile, 'button[aria-label^="Save "]')?.setAttribute('aria-label', `Save ${p.name} to wishlist`);
      $$<HTMLAnchorElement>(tile, 'a').forEach(a => link(a, `/product/${p.slug}`));
    });
    if (!pieces.length) {
      const grid = tiles[0]?.parentElement;
      const empty = document.createElement('p');
      empty.textContent = `New pieces from ${m.brand} are on their way.`;
      empty.style.cssText = 'margin: 32px 0 0; font-size: 16px; font-weight: 300; color: #71645E';
      grid?.replaceWith(empty);
    }
  }
  return true;
}
