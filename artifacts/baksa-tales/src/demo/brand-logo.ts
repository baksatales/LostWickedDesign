/**
 * The Baksa Tales logo (bug #4): wherever the designs spell the name out as a
 * wordmark ("BAKSA TALES" with "Dil Se Duniya Tak" under it), the logo image
 * is shown instead: burgundy on light backgrounds, cream on dark ones.
 * Runs on a page before it is shown, so the old wordmark never flashes.
 */
const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const LOGO = { burgundy: `${BASE}/brand/logo-burgundy.png`, cream: `${BASE}/brand/logo-cream.png` };
const RATIO = 350 / 103;

/** True when the text colour that applies to el is light (so the logo should be cream). */
function onDark(el: HTMLElement): boolean {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const c = n.style?.color?.replace(/\s+/g, '').toLowerCase();
    if (!c) continue;
    const hex = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/)?.[1];
    let rgb: number[] | null = null;
    if (hex) rgb = (hex.length === 3 ? hex.split('').map(x => x + x) : hex.match(/../g)!).map(x => parseInt(x, 16));
    else { const m = c.match(/^rgba?\((\d+),(\d+),(\d+)/); if (m) rgb = [+m[1]!, +m[2]!, +m[3]!]; }
    if (rgb) return (0.299 * rgb[0]! + 0.587 * rgb[1]! + 0.114 * rgb[2]!) > 160;
  }
  return false;
}

export function logoImg(tone: 'burgundy' | 'cream', height: number, extra = ''): string {
  return `<img src="${LOGO[tone]}" alt="Baksa Tales" width="${Math.round(height * RATIO)}" height="${height}" style="height:${height}px;width:auto;display:block${extra ? `;${extra}` : ''}" data-testid="img-logo">`;
}

/** Replaces every spelled-out wordmark under root with the logo. The portals' sidebar
 *  name ("Baksa Tales" beside the bee) uses cream on the admin's dark sidebar. */
export function swapLogo(root: ParentNode, portal: 'admin' | 'maker' | null = null): void {
  if (portal) root.querySelectorAll<HTMLElement>('.brand b').forEach(b => {
    if ((b.textContent ?? '').trim() !== 'Baksa Tales') return;
    b.innerHTML = logoImg(portal === 'admin' ? 'cream' : 'burgundy', 30);
    b.style.lineHeight = '0';
  });
  const leaves = Array.from(root.querySelectorAll<HTMLElement>('span, p, h1, b, strong, div'))
    .filter(el => el.children.length === 0 && /^BAKSA\s*TALES$/i.test((el.textContent ?? '').trim()) && el.textContent!.trim() === el.textContent!.trim().toUpperCase());
  for (const el of leaves) {
    if (el.closest('[data-no-logo]')) continue;
    const size = parseFloat(el.style.fontSize) || 28;
    const height = Math.round(Math.min(96, Math.max(30, size * 1.7)));
    // The logo carries "Dil Se Duniya Tak": drop the separate line that followed the name.
    for (let sib = el.nextElementSibling, i = 0; sib && i < 2; sib = sib.nextElementSibling, i++) {
      if (/^Dil Se Duniya Tak\.?$/.test((sib.textContent ?? '').trim())) { sib.remove(); break; }
    }
    const holder = el.parentElement;
    const centred = holder?.style.alignItems === 'center' || holder?.style.textAlign === 'center';
    el.innerHTML = logoImg(onDark(el) ? 'cream' : 'burgundy', height, centred ? 'margin:0 auto' : '');
    el.style.letterSpacing = '0'; el.style.paddingLeft = '0'; el.style.lineHeight = '0'; el.style.fontSize = '0';
  }
}
