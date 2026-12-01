/**
 * Search with live suggestions (bug #3), like a big shop's search: a search
 * button in the site header opens a bar; as you type, matching products (with
 * photo and price), makers and gifting moods appear underneath. Arrow keys move
 * through them, Enter opens one, or searches everything for what you typed.
 */
import { esc } from './dom';
import type { LiveCatalog, LiveCatalogMaker, LiveCatalogProduct } from './live';
import { liveCatalog } from './pages/public-live';
import { formatINR } from './store';

type Nav = (to: string) => void;
interface Hit { kind: 'product' | 'maker' | 'mood' | 'all'; to: string; html: string; label: string }

const MOODS: [string, string, string][] = [['explorer', 'The Explorer', '/the-explorer'], ['heart', 'The Heart-Giver', '/the-heart-giver'],
  ['showstopper', 'The Showstopper', '/the-showstopper'], ['soother', 'The Soul Soother', '/the-soul-soother'], ['thoughtful', 'The Thoughtful Planner', '/the-thoughtful-planner']];
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (q: string) => fold(q).split(/[^a-z0-9₹]+/).filter(w => w.length > 0);

/** How well a product matches the search words (0 = not at all). Exported for tests. */
export function scoreProduct(p: LiveCatalogProduct, maker: LiveCatalogMaker | undefined, q: string): number {
  const ws = words(q); if (!ws.length) return 0;
  const name = fold(p.name), brand = fold(maker?.brand ?? ''), rest = fold([p.material, p.technique, p.description, maker?.craft, ...(p.occasions ?? []), ...(p.recipients ?? [])].filter(Boolean).join(' '));
  let score = 0;
  for (const w of ws) {
    const s = name.startsWith(w) ? 6 : new RegExp(`\\b${w}`).test(name) ? 5 : name.includes(w) ? 3 : new RegExp(`\\b${w}`).test(brand) ? 3 : rest.includes(w) ? 1 : 0;
    if (!s) return 0; // every word has to match somewhere
    score += s;
  }
  return score + ((p.stock ?? 1) > 0 || p.madeToOrder ? 1 : 0);
}

/** The suggestions for a search, best first. Exported for tests. */
export function suggest(c: LiveCatalog, q: string): Hit[] {
  const t = q.trim(); if (!t) return [];
  const byId = new Map(c.makers.map(m => [m.id, m]));
  const products = c.products.filter(p => (p.status ?? 'live') === 'live')
    .map(p => ({ p, s: scoreProduct(p, byId.get(p.makerId), t) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 6);
  const ws = words(t);
  const makers = c.makers.filter(m => ws.every(w => fold(`${m.brand} ${m.craft} ${m.city ?? ''}`).includes(w))).slice(0, 3);
  const moods = MOODS.filter(([, n]) => ws.every(w => fold(n).includes(w))).slice(0, 2);
  const img = (src: string) => `<span style="width:44px;height:44px;border-radius:8px;overflow:hidden;flex:none;background:#F3E9DF">${src ? `<img src="${esc(src)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</span>`;
  return [
    ...products.map(({ p }) => ({ kind: 'product' as const, to: `/product/${p.slug}`, label: p.name,
      html: `${img(p.images?.[0] || p.image)}<span style="flex:1;min-width:0"><span style="display:block;font-size:14px;color:#352C2B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</span><span style="display:block;font-size:12px;color:#8A7C75">${esc(byId.get(p.makerId)?.brand ?? '')}</span></span><span style="font-size:13.5px;color:#752F43">${formatINR(p.pricePaise)}</span>` })),
    ...makers.map(m => ({ kind: 'maker' as const, to: `/makers/${m.slug}`, label: m.brand,
      html: `${img(m.image)}<span style="flex:1"><span style="display:block;font-size:14px;color:#352C2B">${esc(m.brand)}</span><span style="display:block;font-size:12px;color:#8A7C75">Maker${m.craft ? ` · ${esc(m.craft)}` : ''}</span></span>` })),
    ...moods.map(([, n, to]) => ({ kind: 'mood' as const, to, label: n, html: `<span style="width:44px;text-align:center;color:#B08A55">✦</span><span style="flex:1;font-size:14px;color:#352C2B">${esc(n)}<span style="display:block;font-size:12px;color:#8A7C75">Gifting mood</span></span>` })),
    { kind: 'all', to: `/search?q=${encodeURIComponent(t)}`, label: t, html: `<span style="width:44px;text-align:center;color:#71645E">⌕</span><span style="flex:1;font-size:14px;color:#752F43">See everything for “${esc(t)}”</span>` },
  ];
}

const SEARCH_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';

/** Wires live suggestions to a text box; the list opens under `anchor`. */
export function attachSuggestions(input: HTMLInputElement, anchor: HTMLElement, navigate: Nav, onGo?: () => void): () => void {
  const list = document.createElement('div');
  list.setAttribute('role', 'listbox'); list.setAttribute('data-testid', 'list-search-suggestions'); list.id = `sugg-${Math.random().toString(36).slice(2, 8)}`;
  list.style.cssText = 'position:absolute;left:0;right:0;top:100%;margin-top:6px;background:#FFFDF9;border:1px solid #E8DDD1;border-radius:14px;box-shadow:0 18px 40px -20px rgba(42,33,29,.35);padding:6px;z-index:60;display:none;max-height:70vh;overflow:auto';
  if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';
  anchor.appendChild(list);
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', list.id); input.setAttribute('autocomplete', 'off');
  let hits: Hit[] = []; let active = -1; let seq = 0;
  const go = (to: string) => { list.style.display = 'none'; onGo?.(); navigate(to); };
  // Highlight in place: redrawing the list under the pointer would swallow the click (the bug she found).
  const mark = () => list.querySelectorAll<HTMLAnchorElement>('a[data-i]').forEach(a => {
    const on = Number(a.dataset.i) === active; a.style.background = on ? '#F3ECE3' : ''; a.setAttribute('aria-selected', String(on));
  });
  const draw = () => {
    list.innerHTML = hits.map((h, i) => `<a href="${esc(h.to)}" role="option" aria-selected="${i === active}" data-i="${i}" data-testid="suggestion-${h.kind}" style="display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:10px;text-decoration:none;${i === active ? 'background:#F3ECE3' : ''}">${h.html}</a>`).join('');
    list.style.display = hits.length ? 'block' : 'none';
    input.setAttribute('aria-expanded', String(!!hits.length));
  };
  const pick = (e: Event) => (e.target as Element | null)?.closest<HTMLAnchorElement>('a[data-i]') ?? null;
  list.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the box so the list stays open
  list.addEventListener('click', e => { const a = pick(e); if (!a) return; e.preventDefault(); e.stopPropagation(); go(hits[Number(a.dataset.i)]!.to); });
  list.addEventListener('mouseover', e => { const a = pick(e); if (a && Number(a.dataset.i) !== active) { active = Number(a.dataset.i); mark(); } });
  const update = async () => {
    const mine = ++seq; const q = input.value;
    const c = await liveCatalog();
    if (mine !== seq) return;
    hits = c ? suggest(c, q) : q.trim() ? [{ kind: 'all', to: `/search?q=${encodeURIComponent(q.trim())}`, label: q, html: `<span style="flex:1;font-size:14px;color:#752F43;padding:6px">Search for “${esc(q.trim())}”</span>` }] : [];
    active = -1; draw();
  };
  let timer = 0;
  const onInput = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void update(), 120); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); active = (active + 1) % hits.length; mark(); }
    else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); active = (active - 1 + hits.length) % hits.length; mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const q = input.value.trim(); if (active >= 0 && hits[active]) go(hits[active]!.to); else if (q) go(`/search?q=${encodeURIComponent(q)}`); }
    else if (e.key === 'Escape') { hits = []; draw(); }
  };
  const onBlur = () => window.setTimeout(() => { list.style.display = 'none'; }, 150);
  const onFocus = () => { if (input.value.trim()) void update(); };
  input.addEventListener('input', onInput); input.addEventListener('keydown', onKey, true); input.addEventListener('blur', onBlur); input.addEventListener('focus', onFocus);
  return () => { input.removeEventListener('input', onInput); input.removeEventListener('keydown', onKey, true); input.removeEventListener('blur', onBlur); input.removeEventListener('focus', onFocus); list.remove(); };
}

/** Adds the search button and its bar to the site header (before the wishlist heart). */
export function mountHeaderSearch(header: HTMLElement, before: HTMLElement | null, navigate: Nav): (() => void) | null {
  if (!before || header.querySelector('[data-testid="button-search"]')) return null;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'ib'; btn.setAttribute('aria-label', 'Search'); btn.setAttribute('data-testid', 'button-search');
  btn.style.cssText = 'width:44px;height:44px;display:flex;align-items:center;justify-content:center;border:0;background:none;color:inherit;cursor:pointer;border-radius:50%';
  btn.innerHTML = SEARCH_SVG;
  before.before(btn);
  const bar = document.createElement('div');
  bar.setAttribute('data-testid', 'bar-search');
  bar.style.cssText = 'display:none;position:absolute;left:0;right:0;top:100%;background:#FFFDF9;border-bottom:1px solid #E8DDD1;box-shadow:0 18px 30px -24px rgba(42,33,29,.4);padding:14px 0;z-index:55';
  bar.innerHTML = `<div data-wrap style="position:relative;max-width:760px;margin:0 auto;padding:0 20px"><div style="display:flex;align-items:center;gap:10px;border:1px solid #E3D6C9;border-radius:99px;background:#fff;padding:0 8px 0 16px;height:50px">${SEARCH_SVG}
    <input type="text" inputmode="search" enterkeyhint="search" data-testid="input-search" placeholder="Search gifts, makers, materials…" aria-label="Search gifts and makers" style="flex:1;border:0;outline:none;background:transparent;font:inherit;font-size:16px;color:#352C2B;min-width:0">
    <button type="button" data-close aria-label="Close search" style="border:0;background:none;font-size:22px;line-height:1;color:#8A7C75;cursor:pointer;padding:6px 8px">×</button></div></div>`;
  if (getComputedStyle(header).position === 'static') header.style.position = 'relative';
  header.appendChild(bar);
  const input = bar.querySelector<HTMLInputElement>('input')!;
  const close = () => { bar.style.display = 'none'; btn.setAttribute('aria-expanded', 'false'); };
  const detach = attachSuggestions(input, bar.querySelector<HTMLElement>('[data-wrap]')!, navigate, close);
  btn.addEventListener('click', () => {
    const open = bar.style.display === 'none';
    bar.style.display = open ? 'block' : 'none'; btn.setAttribute('aria-expanded', String(open));
    if (open) { input.value = ''; input.focus(); }
  });
  bar.querySelector('[data-close]')?.addEventListener('click', close);
  const onDoc = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) { e.preventDefault(); btn.click(); } };
  document.addEventListener('keydown', onDoc);
  return () => { detach(); document.removeEventListener('keydown', onDoc); };
}
