/**
 * Product page for a real (live catalogue) piece. Fills every part of the
 * approved Product design from that product and its own maker, and hides the
 * parts that have no real content yet, so no sample maker ever shows through.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import type { DemoMaker, DemoProduct } from '../catalog';
import { formatINR, imgUrl, type DemoState } from '../store';

const go = (a: HTMLAnchorElement | null | undefined, url: string) => { if (a) { a.setAttribute('href', url); a.setAttribute('data-route', url); } };
const hide = (el: Element | null | undefined) => { if (el) (el as HTMLElement).style.display = 'none'; };
/** The first sentences of a text, up to about `max` characters. */
export function opening(text: string, max = 220): string {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const cut = t.slice(0, max); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > 60 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`;
}

/** "Socksify is taking a short break until 8 December." plus what happens to orders. */
export function awayText(m: DemoMaker): string {
  if (!m.away) return '';
  const day = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
  const last = new Date(`${m.away.until}T00:00:00`), reopen = new Date(last.getTime() + 864e5);
  const line = m.away.message.trim() || `${m.brand} is taking a short break until ${day(last)}.`;
  return `${line}${/[.!?]$/.test(line) ? '' : '.'} ${m.away.takeOrders ? 'You can still order: it ships once they’re back.' : `You can order again from ${day(reopen)}.`}`;
}
export function fillProductLive(ctx: Ctx, p: DemoProduct, m: DemoMaker, s: DemoState) {
  const { root } = ctx;
  const makerUrl = `/makers/${m.slug}`;
  const photos = (p.images?.length ? p.images : [p.img]).filter(Boolean);

  // Breadcrumb: Home ✦ The Baksa Edit ✦ <piece> (the mood crumb only when the piece has one).
  const crumb = $(root, 'nav[aria-label="Breadcrumb"]');
  if (crumb) {
    const here = $(crumb, '[aria-current="page"]'); if (here) here.textContent = p.name;
    const mood = $$<HTMLAnchorElement>(crumb, 'a').find(a => /mood=/.test(a.getAttribute('href') ?? a.getAttribute('data-route') ?? ''));
    if (mood) { hide(mood.previousElementSibling); hide(mood); }
  }

  // Photos: this piece's own, in order. Unused thumbnails go.
  const thumbs = $$<HTMLButtonElement>(root, 'button[aria-label^="Photo "]');
  // The large photo is the first image that isn't inside a thumbnail button.
  const mainImg = $$<HTMLImageElement>(root, 'section img').find(i => !i.closest('button')) ?? null;
  tid(mainImg, 'img-product-main');
  thumbs.forEach((t, i) => {
    if (!photos[i]) { t.remove(); return; }
    t.innerHTML = `<img src="${esc(imgUrl(photos[i]!))}" alt="" style="width:100%;height:100%;object-fit:cover;display:block">`;
  });
  if (photos.length < 2) $$<HTMLButtonElement>(root, 'button[aria-label^="Photo "]').forEach(t => t.remove());
  if (mainImg) { mainImg.src = imgUrl(photos[0] ?? p.img); mainImg.alt = `${p.name} by ${m.brand}`; }
  // The mood badge over the photo is merchandising the maker didn't set: hide it.
  const badge = mainImg?.nextElementSibling; if (badge && badge.tagName === 'SPAN') hide(badge);

  // Name, maker, price, short description.
  const h1 = $(root, 'h1');
  if (h1) h1.textContent = p.name;
  const makerLink = h1?.previousElementSibling as HTMLAnchorElement | null;
  if (makerLink?.tagName === 'A') { makerLink.textContent = m.brand; go(makerLink, makerUrl); tid(makerLink, 'link-product-maker'); }
  const priceP = h1?.nextElementSibling as HTMLElement | null;
  const priceText = priceP?.firstChild; if (priceText) priceText.textContent = `${formatINR(p.pricePaise)} `;
  const lead = priceP?.nextElementSibling as HTMLElement | null;
  if (lead?.tagName === 'P') { lead.textContent = opening(p.story ?? '', 200); tid(lead, 'text-product-lead'); if (!lead.textContent) hide(lead); }

  // Gift touches on the page: the keepsake box isn't on sale yet (P.24).
  $$<HTMLLabelElement>(root, 'label').filter(l => /keepsake box/i.test(l.textContent ?? '')).forEach(hide);

  // Accordions.
  const details = $$<HTMLDetailsElement>(root, 'details');
  const body = (d: HTMLDetailsElement) => d.querySelector('summary')?.nextElementSibling as HTMLElement | null;
  const title = (d: HTMLDetailsElement, text: string) => { const sm = d.querySelector('summary'); if (sm?.firstChild) sm.firstChild.textContent = text; };
  for (const d of details) {
    const name = (d.querySelector('summary')?.textContent ?? '').replace('+', '').trim();
    const b = body(d); if (!b) continue;
    if (/^The details/i.test(name)) {
      const facts = [p.material && `Made of ${p.material}`, p.technique, p.size && `Size: ${p.size}`].filter(Boolean).join(' · ');
      b.innerHTML = `${facts ? `<p style="margin:0 0 10px">${esc(facts)}.</p>` : ''}<p style="margin:0;white-space:pre-line">${esc(p.story ?? '')}</p>`;
      tid(b, 'text-product-details');
    } else if (/^Made by/i.test(name)) {
      title(d, `Made by ${m.brand}`);
      b.innerHTML = `${esc(opening(m.bio || m.story || m.craft, 260))} <a href="${esc(makerUrl)}" data-route="${esc(makerUrl)}">Meet ${esc(m.brand)}</a>`;
      tid(d, 'details-product-maker');
    } else if (/^Care/i.test(name)) {
      hide(d); // makers don't enter care instructions yet
    } else if (/^Delivery/i.test(name)) {
      b.innerHTML = (m.away ? `<b style="font-weight:500">${esc(awayText(m))}</b> ` : '') + `${p.madeToOrder ? 'Made to order and dispatched' : 'Dispatched'} by ${esc(m.brand)} within ${p.dispatchDays} day${p.dispatchDays === 1 ? '' : 's'}. `
        + 'See <a href="/shipping" data-route="/shipping">Shipping</a> for delivery charges and <a href="/returns" data-route="/returns">Returns</a> if anything arrives damaged.';
    }
  }

  // "The tale behind it": the maker's own line, workshop photo and story link.
  const taleTitle = $$<HTMLParagraphElement>(root, 'p').find(x => /^The tale behind it$/i.test((x.textContent ?? '').trim()));
  const tale = taleTitle?.closest('section');
  if (tale && taleTitle) {
    const line = taleTitle.nextElementSibling as HTMLElement | null;
    const who = line?.nextElementSibling as HTMLElement | null;
    if (line) { line.textContent = m.tagline ? `“${m.tagline}”` : `“${opening(m.story || m.craft, 140)}”`; }
    if (who) who.textContent = m.founder ? `${m.founder}, ${m.brand}` : m.brand;
    go($<HTMLAnchorElement>(tale, 'a'), makerUrl);
    const photoBox = $$<HTMLSpanElement>(tale, 'span').find(x => /^Workshop photo/i.test((x.textContent ?? '').trim()))?.parentElement;
    const pic = m.workshopImages?.[0] || (m.img && m.img !== 'logo-mark' ? m.img : '');
    if (photoBox) {
      if (pic) { photoBox.style.overflow = 'hidden'; photoBox.innerHTML = `<img src="${esc(imgUrl(pic))}" alt="${esc(m.brand)} at work" style="width:100%;height:100%;object-fit:cover;display:block">`; }
      else hide(photoBox);
    }
    tid(tale, 'section-product-tale');
  }

  // "You may also love": more from this maker first, then other makers. Unused tiles go.
  const loveH = $$<HTMLHeadingElement>(root, 'h2').find(h => /You may also/i.test(h.textContent ?? ''));
  const love = loveH?.closest('section');
  if (love) {
    const live = s.products.filter(x => x.id !== p.id && x.status === 'live' && s.makers.some(mm => mm.id === x.makerId));
    const picks = [...live.filter(x => x.makerId === p.makerId), ...live.filter(x => x.makerId !== p.makerId)];
    const tiles = $$<HTMLElement>(love, 'a[aria-hidden="true"]').map(a => a.parentElement?.parentElement as HTMLElement).filter(Boolean);
    tiles.forEach((tile, i) => {
      const x = picks[i];
      if (!x) { hide(tile); return; }
      const url = `/product/${x.slug}`;
      $$<HTMLAnchorElement>(tile, 'a').forEach(a => go(a, url));
      const img = $<HTMLImageElement>(tile, 'img'); if (img) { img.src = imgUrl(x.img); img.alt = x.name; }
      const spans = $$<HTMLSpanElement>(tile, 'a:not([aria-hidden]) span');
      if (spans[0]) spans[0].textContent = s.makers.find(mm => mm.id === x.makerId)?.brand ?? '';
      if (spans[1]) spans[1].textContent = x.name;
      if (spans[2]) spans[2].textContent = formatINR(x.pricePaise);
      $(tile, 'button[aria-label^="Save "]')?.setAttribute('aria-label', `Save ${x.name} to wishlist`);
      tid(tile, `card-product-${x.slug}`);
    });
    if (!picks.length) hide(love);
  }
}
