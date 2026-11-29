/**
 * Listing reviews on real data (roadmap A.3 / M.4). The approved AdminReviews
 * screen: a queue of listings makers have sent, each with its photos, facts and
 * story, and the five BT Verified checks. Approve publishes it (and, if ticked,
 * puts it on sale at once); Ask for changes sends the note to the maker's
 * Products page.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR } from '../store';
import { liveApi, supabaseClient } from '../live-api';
import { ago } from './admin-applications-live';

export interface Listing {
  id: string; slug: string; name: string; pricePaise: number; gstPct: number; stock: number; madeToOrder: boolean; dispatchDays: number;
  material: string; technique: string; size: string; story: string; status: 'review' | 'changes' | 'live'; reviewNote: string;
  makerVerified: boolean; submittedAt: string | null; publishedAt: string | null; maker: string; makerCity: string; makerState: string;
  makerGstRegistered: boolean; images: string[];
}
const TABS: [string, Listing['status']][] = [['Waiting', 'review'], ['Changes asked', 'changes'], ['Approved', 'live']];
const CHECKS: [string, string, string][] = [
  ['handmade', 'Handmade by this maker', 'Made by them or their team, not resold or mass-produced'],
  ['material', 'Materials and size are true', 'What it’s made of, size and dispatch time are clear and believable'],
  ['photos', 'Photos are real and clear', 'The actual piece, plain background, no watermarks or stock images'],
  ['price', 'Price makes sense', 'Includes GST, fair for the piece and the same as elsewhere'],
  ['story', 'Story is their own and honest', 'Who made it, how and where; no copied text or claims like “organic” that can’t be checked'],
];

export function hydrateAdminReviewsLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $(root, '.content');
  const grid = content ? $$<HTMLElement>(content, ':scope > .grid')[0] : null;
  const list = grid?.children[0] as HTMLElement | undefined, panel = grid?.children[1] as HTMLElement | undefined;
  if (!content || !grid || !list || !panel) return;
  $$(content, '.sample').forEach(el => el.remove());
  $$<HTMLElement>(content, '.ph .btn').forEach(b => { if (/review rules/i.test(b.textContent ?? '')) b.style.display = 'none'; });
  // The "trusted makers publish directly" rule isn't switched on: every listing is reviewed. Hide the note that says otherwise.
  $$<HTMLElement>(content, ':scope > .note').forEach(n => { if (/trusted makers/i.test(n.textContent ?? '')) n.style.display = 'none'; });
  const tabs = $$<HTMLAnchorElement>(content, '.tabs a');
  // Spot checks and Rejected have no stored state yet: show only Waiting, Changes asked and Approved.
  tabs.forEach(a => { if (/spot check|rejected/i.test(a.textContent ?? '')) a.style.display = 'none'; });
  const liveTabs = tabs.filter(a => a.style.display !== 'none');
  grid.style.gridTemplateColumns = '340px 1fr'; grid.style.alignItems = 'start';
  tid(list, 'reviews-list'); tid(panel, 'review-detail');

  let token = '';
  let listings: Listing[] = [];
  let tab = 0;
  let open: string | null = null;
  let checks: Record<string, boolean> = {};
  let onSale = true;
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;
  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return (token = data.session?.access_token ?? '');
  };
  const inTab = (i: number) => listings.filter(l => l.status === TABS[i]![1]);

  function renderList() {
    liveTabs.forEach((a, i) => { a.classList.toggle('on', i === tab); const n = a.querySelector('span'); if (n) n.textContent = String(inTab(i).length); tid(a, `tab-reviews-${i}`); });
    const shown = inTab(tab);
    list!.innerHTML = shown.length ? shown.map(l => `<div class="row" data-open="${esc(l.id)}" data-testid="item-review-${esc(l.id)}" style="gap:12px;padding:12px;margin:-4px -8px 6px;border-radius:12px;cursor:pointer;${l.id === open ? 'background:#F8ECE7' : ''}">
        <span class="thumb" style="width:46px;height:46px;background:#F5EFE7">${l.images[0] ? `<img src="${esc(l.images[0])}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
        <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(l.name)}</div>
        <div class="xs muted">${esc(l.maker)} · ${formatINR(l.pricePaise)}${l.submittedAt && l.status === 'review' ? ` · ${esc(ago(l.submittedAt))}` : ''}</div></div></div>`).join('')
      : `<p class="sm muted" data-testid="text-reviews-empty" style="padding:6px 2px">${tab === 0 ? 'Nothing waiting. New listings from makers appear here.' : 'Nothing here.'}</p>`;
    $$<HTMLElement>(list!, '[data-open]').forEach(el => el.addEventListener('click', () => { open = el.getAttribute('data-open'); checks = {}; onSale = true; flash = null; render(); }));
  }

  function renderPanel() {
    const l = listings.find(x => x.id === open);
    if (!l) { panel!.innerHTML = `<span class="eb">Select a listing to review</span><p class="sm muted" style="margin-top:10px">Choose one from the list.</p>`; return; }
    const facts = [formatINR(l.pricePaise) + (l.makerGstRegistered ? ` incl. ${l.gstPct}% GST` : ' · maker not GST-registered'),
      `${l.stock} in stock${l.madeToOrder ? ' · made to order' : ''}`, `dispatch in ${l.dispatchDays} day${l.dispatchDays === 1 ? '' : 's'}`].join(' · ');
    const msg = flash ? `<div class="note ${flash.ok ? 's' : 'b'}" data-testid="text-review-flash" style="margin:14px 0"><div>${esc(flash.text)}</div></div>` : '';
    const all = CHECKS.every(([k]) => checks[k]);
    const head = `<div class="row"><span class="eb" style="flex:1">From ${esc(l.maker)}${l.makerCity ? `, ${esc(l.makerCity)}` : ''}${l.submittedAt ? ` · sent ${esc(ago(l.submittedAt))}` : ''}</span>
        ${l.status === 'live' && l.slug ? `<a class="lnk xs" href="/product/${esc(l.slug)}" target="_blank" rel="noopener">View on shop</a>` : ''}</div>
      <h2 style="margin-top:8px">${esc(l.name)}</h2><p class="sm muted" style="margin-top:4px">${esc(facts)}</p>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0">${l.images.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener" style="aspect-ratio:1;border-radius:10px;overflow:hidden;background:#F5EFE7;display:block"><img src="${esc(u)}" alt="" style="width:100%;height:100%;object-fit:cover"></a>`).join('') || '<p class="sm muted">No photos.</p>'}</div>
      <div class="cap" style="margin-bottom:6px">Made of</div><p style="font-size:14px">${esc([l.material, l.technique, l.size].filter(Boolean).join(' · ') || 'Not given')}</p>
      <div class="cap" style="margin:16px 0 6px">Maker’s description</div><p style="font-size:14px;line-height:1.65;white-space:pre-line">${esc(l.story || 'Not given')}</p>`;
    if (l.status !== 'review') {
      panel!.innerHTML = head + msg + (l.status === 'changes'
        ? `<div class="note b" style="margin-top:16px"><div><b style="font-weight:500">Changes asked:</b> ${esc(l.reviewNote)}</div></div><p class="xs muted" style="margin-top:8px">It comes back to Waiting when the maker resubmits.</p>`
        : `<p class="sm" style="margin-top:16px">Approved and live${l.publishedAt ? ` since ${new Date(l.publishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}. To sell it, it must also be approved in <a class="lnk" href="/admin/sales" data-go="/admin/sales">Sales &amp; payments</a>.</p>`);
      $$<HTMLAnchorElement>(panel!, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
      return;
    }
    panel!.innerHTML = head + `<div class="grid g2" style="margin-top:20px;gap:28px;align-items:start"><div><div class="cap" style="margin-bottom:8px">BT Verified checks</div>
      ${CHECKS.map(([k, t, x]) => `<div class="row" data-check="${k}" data-testid="check-${k}" style="align-items:flex-start;gap:10px;padding:9px 0;border-bottom:1px solid #F0E8DE;cursor:pointer">
        <span class="ck${checks[k] ? ' on' : ''}" style="margin-top:2px"></span><div><div style="font-size:13.5px;font-weight:400">${t}</div><div class="xs muted">${x}</div></div></div>`).join('')}</div>
      <div><div class="cap" style="margin-bottom:8px">Note to maker</div>
        <textarea data-testid="input-review-note" maxlength="1000" rows="5" placeholder="What should they change? Be specific: they’ll see exactly this."
          style="width:100%;box-sizing:border-box;border:1px solid #E3D6C9;border-radius:10px;background:#fff;padding:10px 14px;font:inherit;font-size:14px;resize:vertical"></textarea>
        <div class="xs muted" style="margin-top:6px">Shown on their Products page with a Fix and resubmit button.</div>
        <div class="row" data-sale data-testid="toggle-review-sale" style="margin-top:16px;cursor:pointer;align-items:flex-start"><span class="ck${onSale ? ' on' : ''}" style="margin-top:2px"></span>
          <div><div style="font-size:13.5px">Also put it on sale</div><div class="xs muted">Approves it for checkout at this price, stock and photos.</div></div></div></div></div>
      ${msg}<div class="row" style="justify-content:flex-end;gap:10px;margin-top:20px"><span class="xs muted" style="flex:1">${all ? '' : 'Approve unlocks when all five checks are ticked.'}</span>
        <button type="button" class="btn" data-decide="changes" data-testid="button-review-changes">Ask for changes</button>
        <button type="button" class="btn p" data-decide="approved" data-testid="button-review-approve" ${all ? '' : 'disabled style="opacity:.45;cursor:not-allowed"'}>Approve and publish</button></div>`;
    $$<HTMLElement>(panel!, '[data-check]').forEach(el => el.addEventListener('click', () => { const k = el.getAttribute('data-check')!; const note = noteVal(); checks[k] = !checks[k]; flash = null; renderPanel(); setNote(note); }));
    $<HTMLElement>(panel!, '[data-sale]')?.addEventListener('click', () => { const note = noteVal(); onSale = !onSale; renderPanel(); setNote(note); });
    $$<HTMLButtonElement>(panel!, '[data-decide]').forEach(b => b.addEventListener('click', () => void decide(l, b.getAttribute('data-decide') as 'approved' | 'changes')));
  }
  const noteVal = () => $<HTMLTextAreaElement>(panel!, 'textarea')?.value ?? '';
  const setNote = (v: string) => { const t = $<HTMLTextAreaElement>(panel!, 'textarea'); if (t) t.value = v; };

  async function decide(l: Listing, decision: 'approved' | 'changes') {
    if (busy) return;
    const note = noteVal().trim();
    if (decision === 'changes' && !note) { flash = { text: 'Write a note telling the maker what to change.', ok: false }; renderPanel(); return; }
    busy = true;
    try {
      const gates = Object.fromEntries(CHECKS.map(([k]) => [k, !!checks[k]]));
      const r = await liveApi<{ message: string }>(await auth(), `/admin/sales/products/${l.id}/review`, { method: 'POST', body: { decision, gates, note } });
      let text = r.message;
      if (decision === 'approved' && onSale) {
        try { await liveApi(token, `/admin/sales/products/${l.id}/approve`, { method: 'POST', body: { factsPriceStockConfirmed: true } }); text = 'Approved, live and on sale.'; }
        catch (e) { text = `Approved and live, but not yet on sale: ${e instanceof Error ? e.message : 'approve it in Sales & payments.'}`; }
      }
      flash = { text: decision === 'approved' ? text : 'Sent back to the maker with your note.', ok: true };
      await load(l.id);
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'The review could not be saved.', ok: false }; renderPanel(); }
    finally { busy = false; }
  }

  function render() { renderList(); renderPanel(); }
  async function load(keep?: string) {
    try {
      if (!(await auth())) { list!.innerHTML = '<p class="muted">Sign in with your Baksa operator account.</p>'; return; }
      listings = (await liveApi<{ listings: Listing[] }>(token, '/admin/reviews')).listings;
      if (keep) { open = keep; const l = listings.find(x => x.id === keep); if (l) tab = Math.max(0, TABS.findIndex(([, s]) => s === l.status)); }
      if (!open || !inTab(tab).some(l => l.id === open)) { open = inTab(tab)[0]?.id ?? null; if (!keep) flash = null; }
      render();
    } catch (e) { list!.innerHTML = `<p class="muted" data-testid="text-reviews-error">${esc(e instanceof Error ? e.message : 'Listings could not be loaded.')}</p>`; }
  }
  liveTabs.forEach((a, i) => a.addEventListener('click', e => { e.preventDefault(); tab = i; open = null; checks = {}; flash = null; void load(); }));
  list.innerHTML = '<p class="muted">Loading…</p>'; panel.innerHTML = '';
  void load();
}
