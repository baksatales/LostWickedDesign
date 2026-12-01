/**
 * Admin Products (/admin/products) on real data (roadmap A.7, script 034):
 * every product with its maker, status, stock, price, whether it's approved
 * for sale, and views and sales in the last 30 days. Filters by status, maker
 * and low stock; links to the review and sale-approval screens.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

export interface AdminProduct {
  id: string; slug: string; name: string; status: 'draft' | 'review' | 'changes' | 'live'; pricePaise: number; stock: number; madeToOrder: boolean; dispatchDays: number;
  feels: string[]; makerId: string; maker: string; makerLive: boolean; image: string | null; photos: number; sale: 'none' | 'approved' | 'changed';
  submittedAt: string | null; reviewNote: string; views30: number; sold30: number;
}
/** The five gifting moods (bug #22): set here by the team; they decide which mood pages show a product. */
export const MOODS: [string, string][] = [['explorer', 'Explorer'], ['heart', 'Heart-Giver'], ['showstopper', 'Showstopper'], ['soother', 'Soul Soother'], ['thoughtful', 'Thoughtful Planner']];
type Tab = 'all' | 'live' | 'review' | 'changes' | 'soldout' | 'draft';
const TABS: [Tab, string][] = [['all', 'All'], ['live', 'Live'], ['review', 'In review'], ['changes', 'Changes asked'], ['soldout', 'Sold out'], ['draft', 'Drafts']];
const STATUS: Record<AdminProduct['status'], [string, string]> = { live: ['Live', 'background:#E6EEE3;color:#3F5B3A'], review: ['In review', 'background:#FBF1D9;color:#7A5A12'], changes: ['Changes asked', 'background:#F6E1E1;color:#8A2F2F'], draft: ['Draft', 'background:#F0E8DE;color:#71645E'] };
export const soldOut = (p: AdminProduct) => p.status === 'live' && !p.madeToOrder && p.stock <= 0;
/** Filter the list. Exported for tests. */
export function filterProducts(list: AdminProduct[], tab: Tab, maker: string, q: string, low: boolean) {
  const n = q.trim().toLowerCase();
  return list.filter(p => (tab === 'all' || (tab === 'soldout' ? soldOut(p) : p.status === tab))
    && (!maker || p.makerId === maker) && (!low || (!p.madeToOrder && p.stock <= 2))
    && (!n || p.name.toLowerCase().includes(n) || p.maker.toLowerCase().includes(n)));
}

export function hydrateAdminProductsLive(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-products');
  let list: AdminProduct[] = [];
  let tab: Tab = 'all', maker = '', q = '', low = false;
  let moodError = '';
  const head = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">Sell</span></div><h1>Products</h1>
    <p class="sub">Every product on Baksa Tales: where it is, whether it can be bought, and how it’s doing.</p></div>
    <div class="row"><button type="button" class="btn g" data-reload>Refresh</button></div></div>`;

  function render() {
    const shown = filterProducts(list, tab, maker, q, low);
    const makers = [...new Map(list.map(p => [p.makerId, p.maker])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const count = (t: Tab) => filterProducts(list, t, '', '', false).length;
    const sale = (p: AdminProduct) => p.status !== 'live' ? '<span class="xs muted">—</span>'
      : p.sale === 'approved' ? '<span class="pill" style="background:#E6EEE3;color:#3F5B3A">On sale</span>'
      : `<a href="/admin/sales" data-go="/admin/sales" class="pill" style="background:#FBF1D9;color:#7A5A12;text-decoration:none">${p.sale === 'changed' ? 'Changed: approve again' : 'Approve for sale'}</a>`;
    const action = (p: AdminProduct) => p.status === 'review' ? '<a class="btn p s" href="/admin/reviews" data-go="/admin/reviews">Review</a>'
      : p.status === 'live' ? `<a class="btn g s" href="/product/${esc(p.slug)}" target="_blank" rel="noopener noreferrer">View</a>` : '';
    const rows = shown.map(p => {
      const [label, tone] = STATUS[p.status];
      const flags = [!p.makerLive ? 'shop hidden' : '', p.status === 'live' && p.photos < 3 ? `${p.photos} photo${p.photos === 1 ? '' : 's'}` : '', p.status === 'live' && !p.feels.length ? 'no gifting mood' : ''].filter(Boolean);
      return `<tr data-testid="row-product-${esc(p.id)}"><td><div class="row" style="gap:10px;align-items:center"><span style="width:40px;height:40px;border-radius:8px;overflow:hidden;background:#F3E9DF;flex:none">${p.image ? `<img src="${esc(p.image)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
          <div style="min-width:0"><div style="font-size:13.5px;font-weight:500">${esc(p.name)}</div><div class="xs muted">${esc(p.maker)}${flags.length ? ` · <span style="color:#9A2C4C">${esc(flags.join(', '))}</span>` : ''}</div></div></div></td>
        <td>${formatINR(p.pricePaise)}</td><td>${p.madeToOrder ? '<span class="xs muted">Made to order</span>' : `<span style="${p.stock <= 0 ? 'color:#9A2C4C;font-weight:500' : p.stock <= 2 ? 'color:#7A5A12' : ''}">${p.stock}</span>`}</td>
        <td><span class="pill" style="${tone}">${label}</span>${p.status === 'changes' && p.reviewNote ? `<div class="xs muted" style="margin-top:4px;max-width:220px">“${esc(p.reviewNote)}”</div>` : ''}</td>
        <td><div class="row" style="gap:4px;flex-wrap:wrap;max-width:230px">${MOODS.map(([k, l]) => `<button type="button" data-mood="${k}" data-id="${esc(p.id)}" aria-pressed="${p.feels.includes(k)}" data-testid="mood-${k}-${esc(p.id)}" style="border:1px solid ${p.feels.includes(k) ? '#752F43' : '#E8DDD1'};background:${p.feels.includes(k) ? '#752F43' : '#FFFDF9'};color:${p.feels.includes(k) ? '#fff' : '#71645E'};border-radius:99px;padding:3px 8px;font:inherit;font-size:11px;cursor:pointer">${l}</button>`).join('')}</div></td>
        <td>${sale(p)}</td><td>${p.views30}</td><td>${p.sold30}</td><td>${action(p)}</td></tr>`;
    }).join('');
    const sold = list.filter(soldOut).length, thin = list.filter(p => p.status === 'live' && p.photos < 3).length, unapproved = list.filter(p => p.status === 'live' && p.sale !== 'approved').length;
    const box = 'border:1px solid #E8DDD1;border-radius:10px;padding:8px 12px;font:inherit;font-size:13.5px;background:#FFFDF9';
    content!.innerHTML = `${head}${moodError ? `<div class="note b" style="margin-bottom:12px" data-testid="text-mood-error"><div>${esc(moodError)}</div></div>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:14px">${TABS.map(([t, l]) => `<a href="#" data-tab="${t}" class="btn ${tab === t ? 'p' : 'g'} s" data-testid="tab-products-${t}">${l} · ${count(t)}</a>`).join('')}</div>
      <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:14px"><input data-q value="${esc(q)}" placeholder="Search products or makers" data-testid="input-products-search" style="${box};min-width:240px">
        <select data-maker style="${box}"><option value="">Any maker</option>${makers.map(([id, b]) => `<option value="${esc(id)}"${id === maker ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>
        <label style="display:flex;gap:6px;align-items:center;font-size:13.5px"><input type="checkbox" data-low ${low ? 'checked' : ''}>Low stock (2 or fewer)</label></div>
      ${unapproved || sold || thin ? `<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:16px">
        ${unapproved ? `<div class="note b"><div><b style="font-weight:500">${unapproved} live product${unapproved === 1 ? ' isn’t' : 's aren’t'} approved for sale.</b> Shoppers can see but not buy ${unapproved === 1 ? 'it' : 'them'}. <a class="lnk" href="/admin/sales" data-go="/admin/sales">Sales &amp; payments</a></div></div>` : ''}
        ${sold ? `<div class="note"><div><b style="font-weight:500">${sold} product${sold === 1 ? ' is' : 's are'} sold out.</b> The maker can restock from their Products page.</div></div>` : ''}
        ${thin ? `<div class="note l"><div><b style="font-weight:500">${thin} live product${thin === 1 ? ' has' : 's have'} fewer than 3 photos.</b> More photos sell better.</div></div>` : ''}</div>` : ''}
      <div class="card tight"><table><thead><tr><th>Product</th><th>Price</th><th>Stock</th><th>Status</th><th>Gifting moods</th><th>Sale</th><th>Views 30d</th><th>Sold 30d</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-no-products">${list.length ? 'No products match.' : 'No products yet. Makers add them from their portal.'}</td></tr>`}</tbody></table></div>`;
    wire();
  }
  function wire() {
    $$<HTMLElement>(content!, '[data-tab]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); tab = a.getAttribute('data-tab') as Tab; render(); }));
    const qi = $<HTMLInputElement>(content!, '[data-q]');
    qi?.addEventListener('input', () => { q = qi.value; const pos = qi.selectionStart; render(); const again = $<HTMLInputElement>(content!, '[data-q]'); again?.focus(); again?.setSelectionRange(pos, pos); });
    $<HTMLSelectElement>(content!, '[data-maker]')?.addEventListener('change', e => { maker = (e.target as HTMLSelectElement).value; render(); });
    $<HTMLInputElement>(content!, '[data-low]')?.addEventListener('change', e => { low = (e.target as HTMLInputElement).checked; render(); });
    $$<HTMLAnchorElement>(content!, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
    $<HTMLElement>(content!, '[data-reload]')?.addEventListener('click', () => void load());
    $$<HTMLButtonElement>(content!, '[data-mood]').forEach(b => b.addEventListener('click', () => void (async () => {
      const p = list.find(x => x.id === b.getAttribute('data-id')); const k = b.getAttribute('data-mood')!;
      if (!p || b.disabled) return;
      const before = p.feels; p.feels = p.feels.includes(k) ? p.feels.filter(f => f !== k) : [...p.feels, k];
      b.disabled = true; moodError = ''; render();
      try {
        const supabase = await supabaseClient();
        const t = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
        p.feels = (await liveApi<{ feels: string[] }>(t, `/admin/content/products/${p.id}/feels`, { method: 'PUT', body: { feels: p.feels } })).feels;
      } catch (e) { p.feels = before; moodError = e instanceof Error ? e.message : 'The moods could not be saved.'; }
      render();
    })()));
  }
  async function load() {
    try {
      const supabase = await supabaseClient();
      const t = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
      if (!t) { content!.innerHTML = head + '<div class="card"><p class="muted">Sign in with your Baksa operator account.</p></div>'; return; }
      list = (await liveApi<{ products: AdminProduct[] }>(t, '/admin/catalogue')).products;
      render();
    } catch (e) { content!.innerHTML = head + `<div class="card"><p class="muted" data-testid="text-products-error">${esc(e instanceof Error ? e.message : 'Products could not be loaded.')}</p></div>`; }
  }
  content.innerHTML = head + '<div class="card"><p class="muted">Loading…</p></div>';
  void load();
}
