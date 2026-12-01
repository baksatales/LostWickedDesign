/**
 * Phone layout (bug #7). The approved page designs are drawn for a computer
 * screen with fixed inline sizes (64px side padding, 4-column grids, 58px
 * headings, 640px-wide boxes). On a narrow screen this layer adapts those inline
 * styles in place: columns stack or pair up, padding and gaps shrink, headings
 * scale down, fixed widths fit the screen, and rows that overflow wrap.
 * Each change remembers the design's own value, so widening the window back to
 * computer size restores the page exactly. Pages that draw more content later
 * are adapted as it arrives.
 */
export const PHONE = 820;
const ORIGINAL = 'data-fit-orig';
const px = (v: string) => { const m = /^(-?\d+(?:\.\d+)?)px$/.exec(v.trim()); return m ? Number(m[1]) : null; };

/** Top-level track list of a grid-template-columns value ("repeat(4, 1fr)" counts as 4). */
export function tracks(v: string): string[] {
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of v.trim()) {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ' ' && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.flatMap(t => { const r = /^repeat\((\d+),\s*(.+)\)$/.exec(t); return r ? Array<string>(Number(r[1])).fill(r[2]!) : [t]; });
}
/** The phone column layout for a design grid, or null to leave it as drawn. Exported for tests. */
export function phoneColumns(value: string, children: number, width: number): string | null {
  const t = tracks(value);
  if (t.length < 2 || /auto-(fill|fit)/.test(value)) return null;
  // A track's fixed width in px, or null when it stretches (fr, auto, minmax(…, 1fr)).
  const fixed = t.map(x => { const m = /^minmax\([^,]+,\s*([^)]+)\)$/.exec(x); return px(m ? m[1]! : x); });
  // A small fixed track beside a flexible one (icon + text, photo + caption, number + label) fits a phone as it is.
  if (t.length === 2 && fixed.some(f => f !== null && f <= 120) && fixed.some(f => f === null)) return null;
  if (t.length === 3 && fixed.filter(f => f !== null && f <= 64).length === 2) return null;
  // A picture column, then text, then a price or button ("72px 1fr auto"): a list row that fits as drawn.
  if (t.length === 3 && fixed[0] !== null && fixed[0]! <= 120 && t[2] === 'auto') return null;
  // Equal columns are a list of cards: two across. Columns of different widths are a page layout: stack them.
  const equal = t.every(x => x.replace(/\b0px\b/g, '0') === t[0]!.replace(/\b0px\b/g, '0'));
  if (equal && t.length >= 3 && children >= 3) return width < 340 ? '1fr' : 'repeat(2, minmax(0, 1fr))';
  return '1fr';
}
/** A design font size on a phone: big headings scale down, body text stays. Exported for tests. */
export function phoneFont(size: number): number | null {
  if (size < 30) return null;
  return Math.round(Math.max(26, Math.min(size, 22 + (size - 22) * 0.45)));
}
const sidePad = (n: number) => (n > 40 ? 20 : n > 24 ? 16 : null);
const bigGap = (n: number) => (n > 48 ? 24 : n > 28 ? 18 : null);

function setFit(el: HTMLElement, prop: string, value: string) {
  if (!el.hasAttribute(ORIGINAL)) el.setAttribute(ORIGINAL, el.getAttribute('style') ?? '');
  el.style.setProperty(prop, value, 'important');
}

/** The design's own inline style for an element (before any phone change). */
function designStyle(el: HTMLElement): CSSStyleDeclaration {
  if (!el.hasAttribute(ORIGINAL)) return el.style;
  const d = document.createElement('div'); d.setAttribute('style', el.getAttribute(ORIGINAL) ?? ''); return d.style;
}
/** Adapt one element's inline style for a phone (always worked out from the design's values, so it can run again). */
function fitOne(el: HTMLElement, vw: number) {
  const st = designStyle(el);
  if (!st.length) return;
  // Side padding
  for (const side of ['padding-left', 'padding-right'] as const) {
    const n = px(st.getPropertyValue(side)); const to = n === null ? null : sidePad(n);
    if (to !== null) setFit(el, side, `${to}px`);
  }
  // Very tall vertical padding (section spacing)
  for (const side of ['padding-top', 'padding-bottom'] as const) {
    const n = px(st.getPropertyValue(side)); if (n !== null && n > 72) setFit(el, side, `${Math.round(Math.max(40, n * 0.45))}px`);
  }
  // Gaps
  for (const g of ['column-gap', 'row-gap'] as const) {
    const n = px(st.getPropertyValue(g)); const to = n === null ? null : bigGap(n);
    if (to !== null) setFit(el, g, `${to}px`);
  }
  // Grids
  const cols = st.getPropertyValue('grid-template-columns');
  if (cols) {
    const to = phoneColumns(cols, el.children.length, vw);
    if (to) setFit(el, 'grid-template-columns', to);
  }
  const span = st.getPropertyValue('grid-column');
  if (span && /span\s*[2-9]|^\d+\s*\/\s*-?\d+/.test(span)) setFit(el, 'grid-column', 'auto');
  // Fixed widths wider than the screen
  for (const w of ['width', 'min-width', 'flex-basis'] as const) {
    const n = px(st.getPropertyValue(w)); if (n !== null && n > vw - 40) setFit(el, w, w === 'min-width' ? '0px' : '100%');
  }
  if (st.getPropertyValue('min-width') && /^\d+px$/.test(st.getPropertyValue('min-width')) && (px(st.getPropertyValue('min-width')) ?? 0) > 160) setFit(el, 'min-width', '0px');
  // Headings and display text
  const fs = px(st.getPropertyValue('font-size'));
  if (fs !== null) { const to = phoneFont(fs); if (to !== null) setFit(el, 'font-size', `${to}px`); }
  // Sidebars that follow the page on a computer just sit in place on a phone.
  if (st.getPropertyValue('position') === 'sticky') setFit(el, 'position', 'static');
  if (st.getPropertyValue('column-count')) setFit(el, 'column-count', '1');
  // Large negative margins (overlaps drawn for wide screens)
  for (const m of ['margin-left', 'margin-right'] as const) {
    const n = px(st.getPropertyValue(m)); if (n !== null && Math.abs(n) > 40) setFit(el, m, n < 0 ? '0px' : '20px');
  }
}
/** Second pass, after layout: rows still wider than their box wrap; big headings never cut a word off. */
function wrapOverflow(root: HTMLElement, vw: number) {
  root.querySelectorAll<HTMLElement>('[style]').forEach(el => {
    const st = el.style;
    if ((st.display === 'flex' || st.display === 'inline-flex') && st.flexDirection !== 'column' && !/wrap/.test(st.flexWrap) && !el.closest('[data-fit-skip]')) {
      if (el.scrollWidth > el.clientWidth + 2 || el.getBoundingClientRect().right > vw + 1) { setFit(el, 'flex-wrap', 'wrap'); el.querySelectorAll<HTMLElement>(':scope > *').forEach(c => { if (c.getBoundingClientRect().width > el.clientWidth) setFit(c, 'max-width', '100%'); }); }
    }
  });
  // Drawn scenes (pictures placed at fixed spots, like the team bees or the treasure chest) wider than the
  // screen are shrunk as a whole, so nothing in them is cut off at the edge.
  root.querySelectorAll<HTMLElement>('*').forEach(el => {
    if (el.closest('[data-fit-skip]') || el.closest('[data-fit-scene]')) return;
    const placed = (Array.from(el.children) as HTMLElement[]).filter(c => getComputedStyle(c).position === 'absolute');
    // How wide the scene really is: the design's own width, or as far as its pictures reach.
    const designW = px(designStyle(el).getPropertyValue('width') || '') ?? 0;
    // A scene is pictures placed at fixed spots: two or more, or one picture in a fixed-width stage (the landing hives).
    if (placed.length < 2 && !(placed.length >= 1 && designW > vw)) return;
    const r = el.getBoundingClientRect();
    const reach = Math.max(r.width, ...placed.map(c => c.getBoundingClientRect().right - r.left));
    const sceneW = Math.max(designW, reach);
    if (sceneW <= vw - 8 || sceneW > 2400) return;
    // Full-width scenes (drawn for a whole computer screen) fill the phone's width; smaller ones keep a little margin.
    const scale = Math.max(0.2, (sceneW >= 1200 ? vw : vw - 32) / sceneW);
    if (!el.hasAttribute(ORIGINAL)) el.setAttribute(ORIGINAL, el.getAttribute('style') ?? '');
    el.setAttribute('data-fit-scene', '');
    if (designW) { el.style.setProperty('width', `${designW}px`, 'important'); el.style.setProperty('max-width', 'none', 'important'); }
    el.style.setProperty('zoom', String(Math.round(scale * 1000) / 1000));
    el.style.setProperty('margin-left', '0px', 'important'); el.style.setProperty('margin-right', '0px', 'important');
  });
  // Rows whose text gets squeezed into a thin column stack instead.
  root.querySelectorAll<HTMLElement>('[style]').forEach(el => {
    const st = el.style;
    if (!(st.display === 'flex' || st.display === 'inline-flex') || st.flexDirection === 'column' || el.closest('[data-fit-skip]') || el.children.length < 2) return;
    const kids = Array.from(el.children) as HTMLElement[];
    const squeezed = kids.some(c => (c.textContent ?? '').trim().length > 24 && c.getBoundingClientRect().width < 150 && c.getBoundingClientRect().height > 60);
    if (squeezed) { setFit(el, 'flex-wrap', 'wrap'); kids.forEach(c => { if ((c.textContent ?? '').trim().length > 24) setFit(c, 'flex', '1 1 100%'); }); }
  });
  // Decorative pictures (bees, sparkles) that land on a heading on a narrow screen are hidden.
  const heads = Array.from(root.querySelectorAll<HTMLElement>('h1, h2')).map(h => h.getBoundingClientRect());
  root.querySelectorAll<HTMLElement>('[aria-hidden="true"]').forEach(d => {
    const floating = (x: Element | null) => !!x && getComputedStyle(x).position === 'absolute';
    if (d.closest('h1, h2') === null && !floating(d) && !floating(d.parentElement)) return;
    if (d.matches('svg *')) return;
    const r = d.getBoundingClientRect(); if (!r.width || r.width > 160) return;
    if (heads.some(h => r.left < h.right && r.right > h.left && r.top < h.bottom - 4 && r.bottom > h.top + 4)) setFit(d, 'display', 'none');
  });
  root.querySelectorAll<HTMLElement>('h1, h2, h3').forEach(h => { if (h.scrollWidth > h.clientWidth + 2) { if (!h.hasAttribute(ORIGINAL)) h.setAttribute(ORIGINAL, h.getAttribute('style') ?? ''); h.style.setProperty('overflow-wrap', 'anywhere'); } });
}
export function restore(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>(`[${ORIGINAL}]`).forEach(el => { el.setAttribute('style', el.getAttribute(ORIGINAL) ?? ''); el.removeAttribute(ORIGINAL); el.removeAttribute('data-fit-scene'); });
}
export function fitPhone(root: HTMLElement, vw = window.innerWidth) {
  if (vw > PHONE) return;
  if (root.hasAttribute('style')) fitOne(root, vw);
  root.querySelectorAll<HTMLElement>('[style]').forEach(el => { if (!el.closest('[data-fit-skip]')) fitOne(el, vw); });
  wrapOverflow(root, vw);
}

/** Keep a page fitted while it's on screen: as content arrives and when the window crosses the phone size. */
export function keepPhoneFit(root: HTMLElement): () => void {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return () => undefined;
  let phone = window.innerWidth <= PHONE; let queued = 0;
  const run = () => { queued = 0; if (phone) { obs.disconnect(); fitPhone(root); obs.observe(root, { childList: true, subtree: true }); } };
  const later = () => { if (!queued) queued = window.requestAnimationFrame(run); };
  const obs = new MutationObserver(later);
  const onResize = () => { const now = window.innerWidth <= PHONE; if (now !== phone) { phone = now; if (!phone) restore(root); else later(); } };
  window.addEventListener('resize', onResize);
  run(); obs.observe(root, { childList: true, subtree: true });
  return () => { obs.disconnect(); window.removeEventListener('resize', onResize); if (queued) window.cancelAnimationFrame(queued); };
}
