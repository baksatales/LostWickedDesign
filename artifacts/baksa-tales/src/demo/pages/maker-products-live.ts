/**
 * Products on real data (roadmap M.3). The approved MakerProducts list: tabs by
 * status with real counts, stock changed right in the list (live pieces stay live
 * and on sale), and every "changes asked" piece shown with the Baksa team's note
 * and a Fix and resubmit button.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR } from '../store';
import { liveApi, supabaseClient } from '../live-api';
import type { MakerProduct, MakerProductsPayload } from './maker-add-product-live';

const TABS: [string, (p: MakerProduct) => boolean][] = [
  ['All', () => true], ['Live', p => p.status === 'live' && p.stock > 0], ['In review', p => p.status === 'review'],
  ['Changes asked', p => p.status === 'changes'], ['Sold out', p => p.status === 'live' && p.stock === 0],
];
const PILL: Record<string, [string, string]> = { draft: ['Draft', 't-off'], review: ['In review', 't-wait'], changes: ['Changes asked', 't-hot'], live: ['Live', 't-ok'] };
const BOX = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#752F43" stroke-width="1.5"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/></svg>';

export function hydrateMakerProductsLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $(root, '.content');
  const tbody = content ? $(content, 'table tbody') : null;
  const table = tbody?.closest('.card') as HTMLElement | null;
  const changesCard = table?.nextElementSibling as HTMLElement | null;
  if (!content || !tbody || !table) return;
  $$(content, '.sample').forEach(el => el.remove());
  const tabs = $$<HTMLAnchorElement>(content, '.tabs a');
  const heads = $$<HTMLTableCellElement>(table, 'thead th');
  if (heads[4]) heads[4].textContent = 'Dispatch';
  const changesWrap = document.createElement('div');
  changesCard?.replaceWith(changesWrap);
  tid(tbody, 'maker-products-body'); tid(changesWrap, 'maker-products-changes');
  const addBtn = $$<HTMLAnchorElement>(content, '.ph .btn').find(b => /add product/i.test(b.textContent ?? ''));
  addBtn?.addEventListener('click', e => { e.preventDefault(); ctx.navigate('/maker/products/new?fresh=1'); });

  let token = '';
  let products: MakerProduct[] = [];
  let tab = 0;
  let flash: { id: string; text: string; ok: boolean } | null = null;
  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return (token = data.session?.access_token ?? '');
  };
  const message = (text: string) => { tbody!.innerHTML = `<tr><td colspan="7" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-products-message">${text}</td></tr>`; };

  function row(p: MakerProduct, i: number): string {
    const [label, cls] = p.status === 'live' && p.stock === 0 ? ['Sold out', 't-off'] : PILL[p.status] ?? [p.status, 't-off'];
    const action = p.status === 'draft' ? ['Continue', `/maker/products/new?id=${p.id}`] : p.status === 'changes' ? ['Fix', `/maker/products/new?id=${p.id}`]
      : p.status === 'live' && p.slug ? ['View on shop', `/product/${p.slug}`] : null;
    const note = flash && flash.id === p.id ? `<div class="xs" data-testid="text-stock-flash" style="margin-top:4px;color:${flash.ok ? '#3F5B3A' : '#9A2C4C'}">${esc(flash.text)}</div>` : '';
    return `<tr data-testid="row-product-${i}">
      <td><div class="row"><span class="thumb" style="background:#F8ECE7;width:42px;height:42px">${p.images[0] ? `<img src="${esc(p.images[0])}" alt="" style="width:100%;height:100%;object-fit:cover">` : BOX}</span><b style="font-weight:500">${esc(p.name)}</b></div></td>
      <td>${formatINR(p.pricePaise)}</td>
      <td><div class="row" style="gap:6px"><input data-stock="${esc(p.id)}" data-testid="input-stock-${i}" inputmode="numeric" maxlength="5" value="${p.stock}" aria-label="Stock for ${esc(p.name)}"
        class="in" style="min-height:34px;width:64px;padding:4px 10px;text-align:center;font:inherit"></div>${note}</td>
      <td><span class="pill ${cls}"><i></i>${label}</span></td>
      <td><span class="sm">${p.dispatchDays} day${p.dispatchDays === 1 ? '' : 's'}${p.madeToOrder ? ' · made to order' : ''}</span></td>
      <td>${action ? `<a class="lnk xs" href="${esc(action[1])}" data-go="${esc(action[1])}" data-testid="link-product-${i}">${action[0]}</a>` : '<span class="xs muted">With the Baksa team</span>'}</td><td></td></tr>`;
  }

  function render() {
    const counts = TABS.map(([, f]) => products.filter(f).length);
    tabs.forEach((a, i) => { if (i >= TABS.length) return; a.classList.toggle('on', i === tab); const n = a.querySelector('span'); if (n) n.textContent = String(counts[i]); tid(a, `tab-products-${i}`); });
    const shown = products.filter(TABS[tab]![1]);
    if (!products.length) message('No products yet. <a class="lnk" href="/maker/products/new" data-go="/maker/products/new?fresh=1">Add your first piece</a>: it takes about ten minutes.');
    else if (!shown.length) message('Nothing here.');
    else tbody!.innerHTML = shown.map(row).join('');
    const changes = products.filter(p => p.status === 'changes');
    changesWrap.innerHTML = changes.map(p => `<div class="card" style="border-color:#C98EA0;margin-bottom:14px" data-testid="card-changes-${esc(p.id)}"><div class="row" style="gap:16px;align-items:flex-start">
      <span class="thumb" style="background:#EEEAF3;width:56px;height:56px">${p.images[0] ? `<img src="${esc(p.images[0])}" alt="" style="width:100%;height:100%;object-fit:cover">` : BOX}</span>
      <div style="flex:1"><div class="row" style="gap:10px"><h3>${esc(p.name)}</h3><span class="pill t-hot"><i></i>Changes asked</span></div>
      <div class="note b" style="margin:12px 0"><div><b style="font-weight:500">From the Baksa team:</b> ${esc(p.reviewNote || 'Please check the listing and send it back.')}</div></div>
      <div class="row" style="gap:8px"><a class="btn p s" href="/maker/products/new?id=${esc(p.id)}" data-go="/maker/products/new?id=${esc(p.id)}" data-testid="button-fix-${esc(p.id)}">Fix and resubmit</a></div></div></div></div>`).join('');
    $$<HTMLAnchorElement>(content!, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
    $$<HTMLInputElement>(tbody!, '[data-stock]').forEach(inp => {
      const save = () => void saveStock(inp);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
      inp.addEventListener('change', save);
    });
  }

  async function saveStock(inp: HTMLInputElement) {
    const id = inp.getAttribute('data-stock')!, p = products.find(x => x.id === id);
    if (!p) return;
    const v = inp.value.trim();
    if (!/^\d+$/.test(v) || Number(v) > 10000) { flash = { id, text: 'Use a whole number up to 10,000.', ok: false }; inp.value = String(p.stock); render(); return; }
    if (Number(v) === p.stock) return;
    inp.disabled = true;
    try {
      const r = await liveApi<{ message: string }>(await auth(), `/maker/products/${id}/stock`, { method: 'PATCH', body: { stock: Number(v) } });
      p.stock = Number(v); flash = { id, text: r.message, ok: true };
    } catch (e) { flash = { id, text: e instanceof Error ? e.message : 'Stock could not be saved.', ok: false }; }
    render();
  }

  tabs.forEach((a, i) => a.addEventListener('click', e => { e.preventDefault(); if (i < TABS.length) { tab = i; flash = null; render(); } }));
  async function load() {
    try {
      if (!(await auth())) { message('Sign in with your maker account to see your products.'); return; }
      products = (await liveApi<MakerProductsPayload>(token, '/maker/products/list')).products;
      render();
    } catch (e) { message(esc(e instanceof Error ? e.message : 'Your products could not be loaded.')); }
  }
  message('Loading your products…');
  void load();
}
