/**
 * Site Studio on the live site: every public page, previewed as it really is
 * right now (desktop or phone), with where each part of it is edited. The
 * design's sample editor screens (drafts, versions, AI writing…) aren't shown.
 */
import { $, type Ctx, esc, tid } from '../dom';
import { liveCatalog } from './public-live';

interface Source { what: string; where: string; route?: string }
interface StudioPage { key: string; name: string; url: string | (() => Promise<string>); sources: Source[]; variants?: [string, string][] }
const FIXED: Source = { what: 'Headings and design wording', where: 'Part of the page design. To change it, add a Dev request.', route: '/admin/dev-requests' };
const firstProduct = async () => { const c = await liveCatalog(); const p = c?.products[0]; return p ? `/product/${p.slug}` : '/shop'; };
const firstMaker = async () => { const c = await liveCatalog(); const m = c?.makers[0]; return m ? `/makers/${m.slug}` : '/makers'; };
const products: Source = { what: 'Products, prices and photos', where: 'Makers’ listings, approved in Listing reviews', route: '/admin/reviews' };
const makers: Source = { what: 'Makers', where: 'Published shops in Makers', route: '/admin/makers' };

export const STUDIO_PAGES: StudioPage[] = [
  { key: 'landing', name: 'Landing page', url: '/', sources: [products, FIXED] },
  { key: 'home', name: 'Homepage', url: '/home', sources: [products, { what: 'Today’s tales', where: 'Journal stories', route: '/admin/journal' }, makers, FIXED] },
  { key: 'shop', name: 'The Baksa Edit (shop)', url: '/shop', sources: [products, FIXED] },
  { key: 'product', name: 'Product page', url: firstProduct, sources: [products, { what: 'Maker details', where: 'The maker’s page, changes reviewed in Makers', route: '/admin/makers' }] },
  { key: 'maker', name: 'Maker pages', url: firstMaker, sources: [{ what: 'Story, photos and pieces', where: 'Each maker’s My maker page; you review changes', route: '/admin/makers' }] },
  { key: 'gifting-studio', name: 'Gifting Studio', url: '/gifting-studio', sources: [FIXED] },
  { key: 'gifting-edit', name: 'The Gifting Edit', url: '/the-gifting-edit', sources: [makers, { what: 'Briefs sent from this page', where: 'Corporate enquiries', route: '/admin/enquiries' }, FIXED] },
  { key: 'sell', name: 'Sell with Baksa', url: '/sell', sources: [{ what: 'Applications from this page', where: 'Vendor applications', route: '/admin/makers/applications' }, makers, FIXED] },
  { key: 'gifting-moods', name: 'Gifting mood pages', url: '/the-explorer', variants: [['/the-explorer', 'The Explorer'], ['/the-heart-giver', 'The Heart-Giver'], ['/the-showstopper', 'The Showstopper'], ['/the-soul-soother', 'The Soul Soother'], ['/the-thoughtful-planner', 'The Thoughtful Planner']],
    sources: [{ what: 'Pieces for each mood', where: 'The moods makers tick on each product', route: '/admin/products' }, FIXED] },
  { key: 'dsdt', name: 'Dil Se Duniya Tak', url: '/dil-se-duniya-tak', sources: [{ what: 'Trailer, episodes and DSDT Live', where: 'Dil Se Duniya Tak', route: '/admin/dsdt' }, FIXED] },
  { key: 'kala', name: 'Event Spaces', url: '/events', sources: [{ what: 'Every event', where: 'Event Spaces', route: '/admin/events' }] },
  { key: 'makers', name: 'Meet the makers', url: '/makers', sources: [makers] },
  { key: 'buzz-lab', name: 'The Buzz Lab', url: '/buzz-lab', sources: [{ what: 'Courses (shown to makers in their portal)', where: 'The Buzz Lab', route: '/admin/buzz-lab' }, FIXED] },
  { key: 'journal', name: 'The Journal', url: '/journal', sources: [{ what: 'Stories', where: 'Journal', route: '/admin/journal' }] },
  { key: 'about', name: 'About Us', url: '/about', sources: [FIXED] },
  { key: 'account', name: 'Your account', url: '/account', sources: [{ what: 'Each shopper’s orders and details', where: 'Their own account' }] },
  { key: 'checkout', name: 'Checkout', url: '/checkout', sources: [{ what: 'Shipping fee, commission and returns window', where: 'Sales & payments', route: '/admin/sales' }] },
  { key: 'faqs', name: 'FAQs', url: '/faqs', sources: [FIXED] },
  { key: 'contact', name: 'Contact and tracking', url: '/contact', sources: [{ what: 'Messages sent from this page', where: 'Messages', route: '/admin/messages' }, FIXED] },
  { key: 'policies', name: 'Policy pages', url: '/terms', variants: [['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/returns', 'Returns'], ['/shipping', 'Shipping'], ['/cookies', 'Cookies'], ['/disclaimer', 'Disclaimer']], sources: [FIXED] },
];
const EDIT: [string, string][] = [['/admin/journal', 'Journal'], ['/admin/events', 'Event Spaces'], ['/admin/dsdt', 'Dil Se Duniya Tak'], ['/admin/buzz-lab', 'Buzz Lab courses'], ['/admin/products', 'Products'], ['/admin/makers', 'Makers'], ['/admin/media', 'Media library']];
const link = (to: string, label: string, cls = '') => `<a href="${esc(to)}" data-route="${esc(to)}" class="${cls}">${esc(label)}</a>`;

/** Live Site Studio. Returns false when this path isn't a Studio page. */
export function hydrateStudioLive(ctx: Ctx): boolean {
  if (!ctx.path.startsWith('/studio')) return false;
  const key = ctx.path.match(/^\/studio\/page\/([a-z-]+)$/)?.[1];
  const current = key ? STUDIO_PAGES.find(p => p.key === key) : undefined;
  if (ctx.path !== '/studio' && !current) { ctx.navigate('/studio'); return true; } // sample editor screens
  const nav = $<HTMLElement>(ctx.root, 'aside.snav'); const sed = $<HTMLElement>(ctx.root, '.sed'); const top = $<HTMLElement>(ctx.root, 'header.stop');
  if (!nav || !sed) return false;
  tid(sed, 'studio-live');
  // The design's side panel is a sample "draft" preview: drop it and let the page use the room.
  Array.from(sed.parentElement?.children ?? []).forEach(el => { if (el !== nav && el !== sed) el.remove(); });
  sed.style.maxWidth = 'none'; sed.style.flex = '1';
  // Top bar: only the way back and where you are; there are no drafts to save or publish.
  if (top) {
    top.querySelectorAll('.ver, .dev, a.btn').forEach(el => el.remove());
    const back = $<HTMLAnchorElement>(top, 'a.bk'); if (back) { back.setAttribute('href', '/admin'); back.setAttribute('data-route', '/admin'); }
    const crumb = $<HTMLElement>(top, '.crumb'); if (crumb) crumb.textContent = `/ ${current?.name ?? 'Studio home'}`;
  }
  nav.innerHTML = `<div class="grp">Studio</div>${link('/studio', 'Studio home', ctx.path === '/studio' ? 'on' : '')}<div class="grp">Pages</div>`
    + STUDIO_PAGES.map(p => link(`/studio/page/${p.key}`, p.name, `pg${p === current ? ' on' : ''}`)).join('')
    + `<div class="grp">Edit content</div>` + EDIT.map(([to, l]) => link(to, l)).join('');
  if (!current) { hub(sed); return true; }
  void preview(ctx, sed, current);
  return true;
}

function hub(sed: HTMLElement) {
  sed.innerHTML = `<div class="ph"><div class="t"><span class="eb">Site Studio</span><h1>Every page, as shoppers see it.</h1>
    <p class="sub">Open a page to preview it live on a computer or a phone, and see where each part of it is edited.</p></div></div>
    <div class="card"><table style="width:100%"><thead><tr><th style="text-align:left">Page</th><th style="text-align:left">Content comes from</th><th></th></tr></thead><tbody>
    ${STUDIO_PAGES.map(p => `<tr data-testid="row-studio-${p.key}"><td style="padding:10px 0"><b style="font-weight:500">${esc(p.name)}</b></td>
      <td class="sm muted">${esc(p.sources.filter(s => s !== FIXED).map(s => s.where.split(',')[0]).join(' · ') || 'Page design')}</td>
      <td style="text-align:right">${link(`/studio/page/${p.key}`, 'Preview', 'btn g s')}</td></tr>`).join('')}</tbody></table></div>`;
}

async function preview(ctx: Ctx, sed: HTMLElement, page: StudioPage) {
  let url = typeof page.url === 'string' ? page.url : '/';
  let width: 'desktop' | 'phone' = 'desktop';
  const draw = () => {
    const W = width === 'desktop' ? 1280 : 390, H = width === 'desktop' ? 900 : 780;
    sed.innerHTML = `<div class="ph"><div class="t"><span class="eb">Pages</span><h1>${esc(page.name)}</h1><p class="sub">Live right now at <a href="${esc(url)}" target="_blank" rel="noopener" style="color:#752F43">${esc(url)}</a>.</p></div>
      <div class="row" style="gap:8px">${page.variants ? `<select data-variant style="border:1px solid #E8DDD1;border-radius:10px;background:#FFFDF9;padding:8px 10px;font:inherit;font-size:13px" data-testid="select-studio-variant">${page.variants.map(([u, l]) => `<option value="${esc(u)}"${u === url ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}
      <button type="button" class="btn ${width === 'desktop' ? 'p' : 'g'} s" data-w="desktop">Computer</button><button type="button" class="btn ${width === 'phone' ? 'p' : 'g'} s" data-w="phone" data-testid="button-studio-phone">Phone</button>
      <a class="btn g s" href="${esc(url)}" target="_blank" rel="noopener">Open in a new tab</a></div></div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:20px;align-items:start">
        <div class="card" style="padding:12px;overflow:hidden;background:#F0E8DE"><div data-frame style="margin:0 auto;overflow:hidden;border-radius:8px;background:#fff;box-shadow:0 2px 12px rgba(42,33,29,.12)"></div></div>
        <div class="card"><h3>Where this page’s content comes from</h3>${page.sources.map(s => `<div style="padding:12px 0;border-bottom:1px solid #F0E8DE"><div style="font-size:13.5px;font-weight:500">${esc(s.what)}</div><div class="xs muted" style="margin-top:3px">${esc(s.where)}</div>${s.route ? `<div style="margin-top:6px">${link(s.route, s === FIXED ? 'Add a Dev request →' : 'Open →', 'xs')}</div>` : ''}</div>`).join('')}</div></div>`;
    const box = $<HTMLElement>(sed, '[data-frame]')!;
    const scale = Math.min(1, (box.parentElement!.clientWidth - 24) / W) || 0.5;
    box.style.width = `${Math.round(W * scale)}px`; box.style.height = `${Math.round(H * scale)}px`;
    // The page itself, at its real width, shrunk to fit.
    box.innerHTML = `<iframe src="${esc(url)}" title="${esc(page.name)} preview" data-testid="frame-studio-preview" style="width:${W}px;height:${H}px;border:0;transform:scale(${scale});transform-origin:0 0;display:block"></iframe>`;
    sed.querySelectorAll<HTMLButtonElement>('[data-w]').forEach(b => b.addEventListener('click', () => { width = b.getAttribute('data-w') as typeof width; draw(); }));
    $<HTMLSelectElement>(sed, '[data-variant]')?.addEventListener('change', e => { url = (e.target as HTMLSelectElement).value; draw(); });
  };
  sed.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  if (typeof page.url !== 'string') url = await page.url();
  if (!sed.isConnected || !ctx.root.contains(sed)) return;
  draw();
}
