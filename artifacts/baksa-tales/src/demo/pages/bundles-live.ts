/**
 * Bundles (bug #16, script 041), in the maker portal (/maker/bundles) and admin
 * (/admin/bundles). One maker per bundle; 2–6 live pieces; the bundle price is
 * below the pieces' full price and at most 50% off; the maker funds the discount.
 * A maker's bundle is reviewed by the Baksa team before it goes live.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

export interface Bundle {
  id: string; slug: string; makerId: string; brand: string; name: string; blurb: string; pricePaise: number; fullPaise: number;
  status: 'draft' | 'review' | 'changes' | 'live' | 'paused'; reviewNote: string; onSale: boolean; updatedAt: string;
  items: { productId: string; slug: string; name: string; qty: number; pricePaise: number; status: string; stock: number; image: string | null }[];
}
interface Piece { id: string; name: string; pricePaise: number; stock: number; image: string }
type Mode = 'maker' | 'admin';

const box = 'width:100%;border:1px solid #E8DDD1;border-radius:10px;background:#FFFDF9;padding:9px 12px;font:inherit;font-size:13.5px;box-sizing:border-box';
const lab = 'display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:500';
const STATUS: Record<Bundle['status'], [string, string]> = {
  draft: ['Draft', 'background:#F0E8DE;color:#71645E'], review: ['Waiting for review', 'background:#F3EBDD;color:#6B5432'],
  changes: ['Changes needed', 'background:#F6E1E1;color:#8A2F2F'], live: ['Live', 'background:#E4ECE5;color:#2C4640'], paused: ['Paused', 'background:#EEEAF3;color:#5E4A8C'],
};
/** What's wrong with a bundle form, in the maker's words, or null. Exported for tests. */
export function bundleProblem(pieces: { pricePaise: number; qty: number }[], pricePaise: number, name: string): string | null {
  if (name.trim().length < 3) return 'Give the bundle a name.';
  if (pieces.length < 2) return 'Choose at least 2 pieces.';
  if (pieces.length > 6) return 'A bundle can have up to 6 pieces.';
  const full = pieces.reduce((a, p) => a + p.pricePaise * p.qty, 0);
  if (!pricePaise) return 'Enter the bundle price.';
  if (pricePaise >= full) return `The bundle price must be less than ${formatINR(full)} (the pieces bought separately).`;
  if (pricePaise * 2 < full) return `A bundle can be at most 50% off: ${formatINR(Math.ceil(full / 2))} or more.`;
  return null;
}
async function token() {
  const sb = await supabaseClient();
  return sb ? (await sb.auth.getSession()).data.session?.access_token ?? '' : '';
}

function manager(ctx: Ctx, content: HTMLElement, mode: Mode) {
  const head = $<HTMLElement>(content, '.ph');
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const intro = mode === 'maker'
    ? 'Sell 2 to 6 of your pieces together at one price. The Baksa team checks each bundle before it goes live. The discount comes from your price: your earnings are worked out on the bundle price.'
    : 'Bundles of one maker’s pieces at one price. Approve makers’ bundles here, or make one for a maker (yours go live straight away). The maker funds the discount.';
  if (head) {
    head.innerHTML = `<div class="t"><div class="row" style="gap:14px"><span class="eb">${mode === 'maker' ? 'Your shop' : 'Catalogue'}</span></div><h1>Bundles</h1><p class="sub">${intro}</p></div>
      <div class="row"><button type="button" class="btn p" data-new data-testid="button-new-bundle">New bundle</button></div>`;
  }
  const body = document.createElement('div'); tid(body, `${mode}-bundles`); content.appendChild(body);
  let bundles: Bundle[] = []; let makers: { id: string; brand: string }[] = []; let makerId = '';
  let pieces: Piece[] = []; let editing: Bundle | 'new' | null = null; let flash: { text: string; ok: boolean } | null = null; let busy = false;
  let sendBack: string | null = null;
  // The editor's working copy.
  let form = { makerId: '', name: '', blurb: '', price: '', chosen: new Map<string, number>() };

  const api = (path: string) => (mode === 'maker' ? `/maker/bundles${path}` : `/admin/content/bundles${path}`);
  async function loadPieces(maker: string) {
    const t = await token();
    if (mode === 'maker') {
      const d = await liveApi<{ products: { id: string; name: string; pricePaise: number; stock: number; status: string; images: string[] }[] }>(t, '/maker/products/list');
      pieces = d.products.filter(p => p.status === 'live').map(p => ({ id: p.id, name: p.name, pricePaise: p.pricePaise, stock: p.stock, image: p.images[0] ?? '' }));
    } else pieces = maker ? (await liveApi<{ pieces: Piece[] }>(t, `/admin/content/bundles/pieces/${maker}`)).pieces : [];
  }
  async function load() {
    const t = await token();
    if (mode === 'maker') { const d = await liveApi<{ makerId: string; bundles: Bundle[] }>(t, api('')); bundles = d.bundles; makerId = d.makerId; }
    else { const d = await liveApi<{ bundles: Bundle[]; makers: { id: string; brand: string }[] }>(t, api('')); bundles = d.bundles; makers = d.makers; }
    draw();
  }
  const note = () => flash ? `<div class="card" data-testid="text-bundle-flash" style="padding:12px 16px;margin-bottom:14px;${flash.ok ? 'background:#E4ECE5;color:#2C4640' : 'background:#F6E1E1;color:#8A2F2F'}">${esc(flash.text)}</div>` : '';
  const pill = (b: Bundle) => `<span class="pill" style="${STATUS[b.status][1]}">${STATUS[b.status][0]}</span>`;

  function card(b: Bundle) {
    const off = Math.round(((b.fullPaise - b.pricePaise) / Math.max(1, b.fullPaise)) * 100);
    const notOnSale = b.status === 'live' && !b.onSale ? '<p class="sm" style="margin:8px 0 0;color:#8A2F2F">Not showing in the shop: one of its pieces is out of stock or no longer live.</p>' : '';
    const actions = [
      `<button type="button" class="btn" data-edit="${b.id}">Edit</button>`,
      b.status === 'live' ? `<button type="button" class="btn" data-pause="${b.id}">Pause</button>` : '',
      b.status === 'paused' ? `<button type="button" class="btn" data-restart="${b.id}">Restart</button>` : '',
      mode === 'admin' && b.status === 'review' ? `<button type="button" class="btn p" data-approve="${b.id}" data-testid="button-approve-${b.slug}">Approve</button><button type="button" class="btn" data-back="${b.id}">Send back</button>` : '',
      `<button type="button" class="btn" data-del="${b.id}" style="color:#8A2F2F">Remove</button>`,
    ].join('');
    return `<div class="card" data-testid="bundle-row-${esc(b.slug)}" style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap">
        <div style="min-width:0"><div class="row" style="gap:10px;align-items:center"><h3 style="margin:0">${esc(b.name)}</h3>${pill(b)}</div>
          ${mode === 'admin' ? `<p class="sm muted" style="margin:4px 0 0">${esc(b.brand)}</p>` : ''}
          <p class="sm" style="margin:8px 0 0">${b.items.map(i => `${i.qty > 1 ? `${i.qty} × ` : ''}${esc(i.name)} <span class="muted">(${formatINR(i.pricePaise)})</span>`).join(' · ')}</p>
          ${b.blurb ? `<p class="sm muted" style="margin:6px 0 0">${esc(b.blurb)}</p>` : ''}
          ${b.status === 'changes' && b.reviewNote ? `<p class="sm" style="margin:8px 0 0;color:#8A2F2F"><b style="font-weight:500">From the Baksa team:</b> ${esc(b.reviewNote)}</p>` : ''}${notOnSale}</div>
        <div style="text-align:right"><div style="font-family:'Bodoni Moda',Georgia,serif;font-size:24px;color:#752F43">${formatINR(b.pricePaise)}</div>
          <div class="sm muted"><s>${formatINR(b.fullPaise)}</s> · ${off}% off</div></div></div>
      ${sendBack === b.id ? `<div style="margin-top:14px;display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap"><label style="${lab};flex:1;min-width:240px">What should the maker change?<textarea data-back-note rows="2" style="${box}" data-testid="input-bundle-back-note"></textarea></label><button type="button" class="btn p" data-back-send="${b.id}">Send back</button><button type="button" class="btn" data-back-cancel>Cancel</button></div>` : ''}
      <div class="row" style="gap:8px;margin-top:14px;flex-wrap:wrap">${actions}</div></div>`;
  }

  function summary() {
    const chosen = pieces.filter(p => form.chosen.has(p.id)).map(p => ({ ...p, qty: form.chosen.get(p.id)! }));
    const full = chosen.reduce((a, p) => a + p.pricePaise * p.qty, 0);
    const price = Math.round(Number(String(form.price).replace(/[₹,\s]/g, '') || 0) * 100);
    const off = full && price ? Math.round(((full - price) / full) * 100) : 0;
    const problem = bundleProblem(chosen, price, form.name);
    const sum = `Separately <b style="font-weight:500">${formatINR(full)}</b>${price ? ` · Bundle <b style="font-weight:500">${formatINR(price)}</b> · shoppers save <b style="font-weight:500">${formatINR(Math.max(0, full - price))} (${off}%)</b>` : ''}${mode === 'maker' && price && !problem ? '<span class="muted" style="display:block;margin-top:4px">Your earnings for this sale are worked out on the bundle price, shared across the pieces by their prices.</span>' : ''}`;
    return { chosen, full, problem, sum, show: !!problem && !!(chosen.length || form.name || form.price) };
  }
  /** Update the totals, the message and the button as the maker types (without redrawing the form). */
  function refresh() {
    const x = summary();
    const sumEl = $<HTMLElement>(body, '[data-testid="text-bundle-sum"]'); if (sumEl) sumEl.innerHTML = x.sum;
    const pr = $<HTMLElement>(body, '[data-testid="text-bundle-problem"]'); if (pr) { pr.textContent = x.show ? x.problem : ''; pr.style.display = x.show ? '' : 'none'; }
    const btn = $<HTMLButtonElement>(body, '[data-testid="button-bundle-submit"]'); if (btn) { btn.disabled = !!x.problem; btn.style.opacity = x.problem ? '.55' : '1'; }
  }
  function editor() {
    const isNew = editing === 'new';
    const { full } = summary();
    const makerPick = mode === 'admin' && isNew
      ? `<label style="${lab};max-width:360px">Maker<select data-f="makerId" style="${box}" data-testid="select-bundle-maker"><option value="">Choose a maker</option>${makers.map(m => `<option value="${m.id}"${m.id === form.makerId ? ' selected' : ''}>${esc(m.brand)}</option>`).join('')}</select></label>` : '';
    const list = (mode === 'admin' && !form.makerId) ? '<p class="sm muted">Choose a maker to see their live pieces.</p>'
      : pieces.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px">${pieces.map(p => {
        const on = form.chosen.has(p.id);
        return `<div style="display:flex;gap:10px;align-items:center;padding:10px;border:1px solid ${on ? '#752F43' : '#E8DDD1'};border-radius:10px;background:${on ? '#FBF3F1' : '#FFFDF9'}">
          <input type="checkbox" data-pick="${p.id}"${on ? ' checked' : ''} aria-label="Include ${esc(p.name)}" data-testid="check-piece-${p.id}" style="accent-color:#752F43">
          <span style="width:40px;height:48px;flex:none;background:#F4E7E5;border-radius:4px;overflow:hidden">${p.image ? `<img src="${esc(p.image)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
          <span style="flex:1;min-width:0;font-size:13.5px">${esc(p.name)}<span class="muted" style="display:block;font-size:12px">${formatINR(p.pricePaise)} · ${p.stock} in stock</span></span>
          ${on ? `<label class="sm" style="display:flex;align-items:center;gap:4px">×<input type="number" min="1" max="10" value="${form.chosen.get(p.id)}" data-qty="${p.id}" style="${box};width:56px;padding:6px 8px"></label>` : ''}</div>`;
      }).join('')}</div>` : `<p class="sm muted">${mode === 'maker' ? 'You need at least 2 live pieces to make a bundle.' : 'This maker has no live pieces yet.'}</p>`;
    const saveLabel = mode === 'admin' ? 'Publish bundle' : 'Send for review';
    return `<div class="card" data-testid="bundle-editor" style="margin-bottom:18px">
      <h3 style="margin:0 0 14px">${isNew ? 'New bundle' : 'Edit bundle'}</h3>
      <div style="display:flex;flex-direction:column;gap:14px">${makerPick}
        <div><p style="margin:0 0 8px;font-size:12.5px;font-weight:500">Pieces (2 to 6, from one shop)</p>${list}</div>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:14px" class="bundle-grid">
          <label style="${lab}">Bundle name<input data-f="name" maxlength="80" value="${esc(form.name)}" placeholder="Cosy winter set" style="${box}" data-testid="input-bundle-name"></label>
          <label style="${lab}">Bundle price (₹, including GST)<input data-f="price" inputmode="numeric" value="${esc(form.price)}" placeholder="${full ? Math.round(full * 0.9 / 100) : ''}" style="${box}" data-testid="input-bundle-price"></label></div>
        <label style="${lab}">A line for shoppers (optional)<textarea data-f="blurb" maxlength="400" rows="2" style="${box}" placeholder="Why these go well together" data-testid="input-bundle-blurb">${esc(form.blurb)}</textarea></label>
        <div class="sm" data-testid="text-bundle-sum" style="padding:12px 14px;background:#F8F2EA;border-radius:10px"></div>
        <p class="sm" style="margin:0;color:#8A2F2F" data-testid="text-bundle-problem"></p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button type="button" class="btn p" data-save="submit" data-testid="button-bundle-submit">${saveLabel}</button>
          ${mode === 'maker' ? `<button type="button" class="btn" data-save="draft" data-testid="button-bundle-draft">Save as draft</button>` : ''}
          <button type="button" class="btn" data-cancel>Cancel</button></div></div></div>`;
  }

  function draw() {
    const waiting = bundles.filter(b => b.status === 'review').length;
    body.innerHTML = `<style>@media (max-width: 820px){[data-testid="${mode}-bundles"] .bundle-grid{grid-template-columns:1fr !important}}</style>` + note() + (editing ? editor() : '')
      + (mode === 'admin' && waiting ? `<p class="sm" style="margin:0 0 12px;color:#6B5432" data-testid="text-bundles-waiting">${waiting} bundle${waiting === 1 ? '' : 's'} waiting for review.</p>` : '')
      + (bundles.length ? bundles.map(card).join('') : `<div class="card"><p class="muted" data-testid="text-bundles-empty" style="margin:0">No bundles yet. ${mode === 'maker' ? 'Put two or more of your pieces together at a special price: shoppers see it on each piece’s page.' : ''}</p></div>`);
    wire(); if (editing) refresh();
  }
  async function act(path: string, method: string, bodyData: unknown, ok: string) {
    if (busy) return; busy = true;
    try { await liveApi(await token(), api(path), { method, ...(bodyData !== undefined ? { body: bodyData } : {}) }); flash = { text: ok, ok: true }; editing = null; sendBack = null; await load(); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'That didn’t work. Please try again.', ok: false }; draw(); }
    finally { busy = false; }
  }
  async function open(b: Bundle | 'new') {
    editing = b; flash = null;
    form = b === 'new' ? { makerId: mode === 'maker' ? makerId : '', name: '', blurb: '', price: '', chosen: new Map() }
      : { makerId: b.makerId, name: b.name, blurb: b.blurb, price: String(Math.round(b.pricePaise / 100)), chosen: new Map(b.items.map(i => [i.productId, i.qty])) };
    try { await loadPieces(form.makerId); } catch (e) { flash = { text: e instanceof Error ? e.message : 'Your pieces could not be loaded.', ok: false }; }
    draw(); body.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function keepTyping() {
    $$<HTMLInputElement | HTMLTextAreaElement>(body, '[data-f="name"],[data-f="price"],[data-f="blurb"]').forEach(el => { (form as unknown as Record<string, string>)[el.getAttribute('data-f')!] = el.value; });
  }
  function wire() {
    const byId = (id: string | null) => bundles.find(b => b.id === id)!;
    $$<HTMLButtonElement>(body, '[data-edit]').forEach(b => b.addEventListener('click', () => void open(byId(b.getAttribute('data-edit')))));
    $$<HTMLButtonElement>(body, '[data-pause]').forEach(b => b.addEventListener('click', () => void act(`/${b.getAttribute('data-pause')}/pause`, 'POST', { paused: true }, 'Bundle paused. It no longer shows in the shop.')));
    $$<HTMLButtonElement>(body, '[data-restart]').forEach(b => b.addEventListener('click', () => void act(`/${b.getAttribute('data-restart')}/pause`, 'POST', { paused: false }, 'Bundle is live again.')));
    $$<HTMLButtonElement>(body, '[data-del]').forEach(b => b.addEventListener('click', () => { if (window.confirm('Remove this bundle? Past orders are kept.')) void act(`/${b.getAttribute('data-del')}`, 'DELETE', undefined, 'Bundle removed.'); }));
    $$<HTMLButtonElement>(body, '[data-approve]').forEach(b => b.addEventListener('click', () => void act(`/${b.getAttribute('data-approve')}/review`, 'POST', { approve: true }, 'Approved. The bundle is live.')));
    $$<HTMLButtonElement>(body, '[data-back]').forEach(b => b.addEventListener('click', () => { sendBack = b.getAttribute('data-back'); draw(); }));
    $<HTMLButtonElement>(body, '[data-back-cancel]')?.addEventListener('click', () => { sendBack = null; draw(); });
    $<HTMLButtonElement>(body, '[data-back-send]')?.addEventListener('click', () => void act(`/${sendBack}/review`, 'POST', { approve: false, note: $<HTMLTextAreaElement>(body, '[data-back-note]')?.value ?? '' }, 'Sent back to the maker with your note.'));
    // Editor
    $<HTMLButtonElement>(body, '[data-cancel]')?.addEventListener('click', () => { editing = null; draw(); });
    $<HTMLSelectElement>(body, '[data-f="makerId"]')?.addEventListener('change', e => { keepTyping(); form.makerId = (e.target as HTMLSelectElement).value; form.chosen.clear();
      void loadPieces(form.makerId).then(draw, err => { flash = { text: err instanceof Error ? err.message : 'Pieces could not be loaded.', ok: false }; draw(); }); });
    $$<HTMLInputElement>(body, '[data-pick]').forEach(cb => cb.addEventListener('change', () => { keepTyping(); const id = cb.getAttribute('data-pick')!; if (cb.checked) form.chosen.set(id, 1); else form.chosen.delete(id); draw(); }));
    $$<HTMLInputElement>(body, '[data-qty]').forEach(i => i.addEventListener('change', () => { keepTyping(); form.chosen.set(i.getAttribute('data-qty')!, Math.min(10, Math.max(1, Math.round(Number(i.value) || 1)))); draw(); }));
    $$<HTMLInputElement | HTMLTextAreaElement>(body, '[data-f="name"],[data-f="price"],[data-f="blurb"]').forEach(el => el.addEventListener('input', () => { keepTyping(); refresh(); }));
    $$<HTMLButtonElement>(body, '[data-save]').forEach(b => b.addEventListener('click', () => {
      keepTyping();
      const items = [...form.chosen].map(([productId, qty]) => ({ productId, qty }));
      const payload = { name: form.name, blurb: form.blurb, pricePaise: Math.round(Number(String(form.price).replace(/[₹,\s]/g, '')) * 100), items, submit: b.getAttribute('data-save') === 'submit', ...(mode === 'admin' && editing === 'new' ? { makerId: form.makerId } : {}) };
      const isNew = editing === 'new';
      const ok = payload.submit ? (mode === 'admin' ? 'Bundle published.' : 'Sent to the Baksa team for review. We’ll let you know.') : 'Draft saved.';
      void act(isNew ? '' : `/${(editing as Bundle).id}`, isNew ? 'POST' : 'PUT', payload, ok);
    }));
  }
  head?.querySelector('[data-new]')?.addEventListener('click', () => void open('new'));
  body.innerHTML = '<p class="muted">Loading…</p>';
  load().catch(e => { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-bundles-error">${esc(e instanceof Error ? e.message : 'Bundles could not be loaded.')}</p></div>`; });
}

/** /maker/bundles: drawn in the Products page frame, with "Bundles" highlighted in the sidebar. */
export function hydrateMakerBundlesLive(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  $$<HTMLAnchorElement>(ctx.root, 'aside nav a').forEach(a => a.classList.toggle('on', a.getAttribute('data-route') === '/maker/bundles'));
  manager(ctx, content, 'maker');
}
/** /admin/bundles */
export function adminBundlesLive(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  manager(ctx, content, 'admin');
}
