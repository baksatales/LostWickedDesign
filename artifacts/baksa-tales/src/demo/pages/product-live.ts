/**
 * Product page for a real (live catalogue) piece. Fills every part of the
 * approved Product design from that product and its own maker, and hides the
 * parts that have no real content yet, so no sample maker ever shows through.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import type { DemoMaker, DemoProduct } from '../catalog';
import { formatINR, imgUrl, type DemoState } from '../store';
import { alsoLove, boughtTogether, pairsWith } from '../recommend';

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
export function fillProductLive(ctx: Ctx, p: DemoProduct, m: DemoMaker, s: DemoState, addAll?: (ids: string[]) => void, addBundle?: (id: string) => void) {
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
    const tiles0 = $$<HTMLElement>(love, 'a[aria-hidden="true"]').length;
    const picks = alsoLove(p, s.products, tiles0, id => s.makers.some(mm => mm.id === id));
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
  if (addAll) mountTogether(ctx, p, s, love ?? null, addAll);
  if (addBundle) mountBundles(ctx, p, s, addBundle);
}

/** "Frequently bought together" (real purchases, script 040), or "Pairs well with" until there are some. */
function mountTogether(ctx: Ctx, p: DemoProduct, s: DemoState, before: Element | null, addAll: (ids: string[]) => void) {
  const anchor = before ?? $$<HTMLElement>(ctx.root, 'section').at(-1) ?? null;
  if (!anchor) return;
  const sec = document.createElement('section'); tid(sec, 'section-bought-together');
  sec.className = 'bt-together';
  sec.style.cssText = 'max-width:1280px;margin:0 auto;padding:96px 64px 0;box-sizing:border-box;display:none';
  anchor.parentElement?.insertBefore(sec, anchor);
  const published = (id: string) => s.makers.some(mm => mm.id === id);
  const brand = (x: DemoProduct) => s.makers.find(mm => mm.id === x.makerId)?.brand ?? '';
  const draw = (others: DemoProduct[], real: boolean) => {
    if (!others.length) { sec.style.display = 'none'; return; }
    const set = [p, ...others]; const on = new Set(set.map(x => x.id));
    sec.style.display = '';
    sec.innerHTML = `<style>.bt-together .row{display:flex;align-items:center;gap:18px;flex-wrap:wrap}.bt-together .tile{width:180px;text-align:center;position:relative}.bt-together .plus{font-family:'Bodoni Moda',Georgia,serif;font-size:30px;color:#B08A55}
      @media (max-width: 820px){.bt-together{padding:64px 20px 0 !important}.bt-together h2{font-size:32px !important}.bt-together .wrap{flex-direction:column;align-items:stretch !important}.bt-together .row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:start}.bt-together .tile{width:auto}.bt-together .plus{display:none}.bt-together .tile a{font-size:14px !important}}</style>
      <h2 style="margin:0;font-family:'Bodoni Moda',Didot,Georgia,serif;font-size:44px;font-weight:400">${real ? 'Frequently bought <em style="color:#752F43">together</em>' : 'Pairs well <em style="color:#752F43">with</em>'}</h2>
      <p style="margin:12px 0 0;font-size:15px;font-weight:300;color:#71645E">${real ? 'Pieces other shoppers chose with this one.' : 'Little extras that suit the same occasion, to make the gift feel complete.'}</p>
      <div class="wrap" style="margin-top:36px;display:flex;align-items:center;justify-content:space-between;gap:40px">
        <div class="row">${set.map((x, i) => `${i ? '<span class="plus" aria-hidden="true">+</span>' : ''}<label class="tile" data-testid="together-${esc(x.slug)}" style="cursor:pointer">
          <span style="display:block;aspect-ratio:4/5;overflow:hidden;background:#F4E7E5;border-radius:4px">${x.img ? `<img src="${esc(imgUrl(x.img))}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block">` : ''}</span>
          <span style="display:flex;gap:8px;align-items:flex-start;justify-content:center;margin-top:12px;text-align:left"><input type="checkbox" data-pick="${esc(x.id)}" checked style="margin-top:4px;accent-color:#752F43">
          <span><span style="display:block;font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:#71645E">${i === 0 ? 'This piece' : esc(brand(x))}</span>
          <a href="/product/${esc(x.slug)}" data-route="/product/${esc(x.slug)}" style="display:block;margin-top:4px;font-family:'Bodoni Moda',Georgia,serif;font-size:17px;line-height:1.3;color:#352C2B;text-decoration:none">${esc(x.name)}</a>
          <span style="display:block;margin-top:3px;font-size:14px;font-weight:300">${formatINR(x.pricePaise)}</span></span></span></label>`).join('')}</div>
        <div style="flex:none;min-width:240px"><p style="margin:0;font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:#71645E" data-together-count></p>
          <p style="margin:6px 0 18px;font-family:'Bodoni Moda',Georgia,serif;font-size:32px;color:#752F43" data-together-total data-testid="text-together-total"></p>
          <button type="button" data-together-add data-testid="button-together-add" style="height:52px;padding:0 28px;border:0;background:#752F43;color:#FAF6EF;font:inherit;font-size:11.5px;font-weight:500;letter-spacing:.22em;text-transform:uppercase;cursor:pointer;width:100%"></button></div></div>`;
    const paint = () => {
      const chosen = set.filter(x => on.has(x.id)); const total = chosen.reduce((a, x) => a + x.pricePaise, 0);
      $(sec, '[data-together-count]')!.textContent = `Total for ${chosen.length} piece${chosen.length === 1 ? '' : 's'}`;
      $(sec, '[data-together-total]')!.textContent = formatINR(total);
      const b = $<HTMLButtonElement>(sec, '[data-together-add]')!;
      b.textContent = chosen.length === set.length ? `Add all ${set.length} to bag` : chosen.length ? `Add ${chosen.length} to bag` : 'Choose a piece';
      b.disabled = !chosen.length; b.style.opacity = chosen.length ? '1' : '.5';
    };
    $$<HTMLInputElement>(sec, '[data-pick]').forEach(cb => cb.addEventListener('change', () => { const k = cb.getAttribute('data-pick')!; if (cb.checked) on.add(k); else on.delete(k); paint(); }));
    $$<HTMLAnchorElement>(sec, 'a[data-route]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate(a.getAttribute('data-route')!); }));
    $(sec, '[data-together-add]')?.addEventListener('click', () => { const ids = set.filter(x => on.has(x.id)).map(x => x.id); if (ids.length) addAll(ids); });
    paint();
  };
  draw(pairsWith(p, s.products, 2, [], published), false);
  let alive = true; ctx.cleanups.push(() => { alive = false; });
  fetch(`/api/catalog/bought-together/${encodeURIComponent(p.id)}`).then(r => r.ok ? r.json() : null).then((d: { products?: { productId: string }[] } | null) => {
    if (!alive || !d?.products?.length) return;
    const real = boughtTogether(d.products.map(x => x.productId), s.products, 2, published);
    if (real.length) draw(real, true);
  }).catch(() => { /* keep the pairs */ });
}

/** "Save with a bundle": the maker's live bundles that include this piece (script 041). */
function mountBundles(ctx: Ctx, p: DemoProduct, s: DemoState, addBundle: (id: string) => void) {
  const list = (s.bundles ?? []).filter(b => b.items.some(i => i.productId === p.id));
  if (!list.length) return;
  const anchor = ctx.root.querySelector('[data-testid="section-bought-together"]') ?? $$<HTMLHeadingElement>(ctx.root, 'h2').find(h => /You may also/i.test(h.textContent ?? ''))?.closest('section');
  if (!anchor?.parentElement) return;
  const sec = document.createElement('section'); tid(sec, 'section-bundles'); sec.className = 'bt-bundles';
  sec.style.cssText = 'max-width:1280px;margin:0 auto;padding:96px 64px 0;box-sizing:border-box';
  const pic = (productId: string, fallback: string | null) => { const x = s.products.find(q => q.id === productId); const src = x?.img && x.img !== 'logo-mark' ? imgUrl(x.img) : fallback ?? ''; return src; };
  sec.innerHTML = `<style>.bt-bundles .cards{margin-top:36px;display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:24px}
    @media (max-width: 820px){.bt-bundles{padding:64px 20px 0 !important}.bt-bundles h2{font-size:32px !important}.bt-bundles .cards{grid-template-columns:1fr}}</style>
    <h2 style="margin:0;font-family:'Bodoni Moda',Didot,Georgia,serif;font-size:44px;font-weight:400">Save with a <em style="color:#752F43">bundle</em></h2>
    <p style="margin:12px 0 0;font-size:15px;font-weight:300;color:#71645E">Put together by the maker, at one price for the set.</p>
    <div class="cards">${list.map(b => {
      const save = b.fullPaise - b.pricePaise; const pct = Math.round((save / b.fullPaise) * 100);
      return `<article data-testid="bundle-${esc(b.slug)}" style="padding:24px;background:#FFFDF9;border:1px solid #E8DDD1;display:flex;flex-direction:column;gap:16px">
        <div style="display:flex;gap:10px">${b.items.map(i => `<a href="/product/${esc(i.slug)}" data-route="/product/${esc(i.slug)}" title="${esc(i.name)}" style="flex:1;max-width:110px;aspect-ratio:4/5;overflow:hidden;background:#F4E7E5;border-radius:4px;display:block">${pic(i.productId, i.image) ? `<img src="${esc(pic(i.productId, i.image))}" alt="${esc(i.name)}" loading="lazy" style="width:100%;height:100%;object-fit:cover;display:block">` : ''}</a>`).join('')}</div>
        <div><p style="margin:0;font-size:10.5px;letter-spacing:.24em;text-transform:uppercase;color:#71645E">${esc(b.brand)} · ${b.items.reduce((a, i) => a + i.qty, 0)} pieces</p>
          <h3 style="margin:6px 0 0;font-family:'Bodoni Moda',Georgia,serif;font-weight:400;font-size:24px">${esc(b.name)}</h3>
          ${b.blurb ? `<p style="margin:8px 0 0;font-size:14.5px;font-weight:300;line-height:1.6;color:#5A4E4A">${esc(b.blurb)}</p>` : ''}
          <p style="margin:10px 0 0;font-size:13.5px;color:#71645E">${b.items.map(i => `${i.qty > 1 ? `${i.qty} × ` : ''}${esc(i.name)}`).join(' · ')}</p></div>
        <div style="margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
          <p style="margin:0"><span style="font-family:'Bodoni Moda',Georgia,serif;font-size:28px;color:#752F43" data-testid="text-bundle-price-${esc(b.slug)}">${formatINR(b.pricePaise)}</span>
            <s style="margin-left:10px;font-size:15px;color:#8A7C75">${formatINR(b.fullPaise)}</s>
            <span style="display:block;font-size:13px;color:#2C4640">You save ${formatINR(save)} (${pct}%)</span></p>
          <button type="button" data-add-bundle="${esc(b.id)}" data-testid="button-add-bundle-${esc(b.slug)}" style="height:50px;padding:0 24px;border:0;background:#752F43;color:#FAF6EF;font:inherit;font-size:11.5px;font-weight:500;letter-spacing:.22em;text-transform:uppercase;cursor:pointer">Add bundle to bag</button></div></article>`;
    }).join('')}</div>`;
  anchor.parentElement.insertBefore(sec, anchor);
  $$<HTMLAnchorElement>(sec, 'a[data-route]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate(a.getAttribute('data-route')!); }));
  $$<HTMLButtonElement>(sec, '[data-add-bundle]').forEach(b => b.addEventListener('click', () => addBundle(b.getAttribute('data-add-bundle')!)));
}
