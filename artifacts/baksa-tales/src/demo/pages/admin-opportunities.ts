/**
 * Admin Opportunities (/admin/opportunities, roadmap A.14, script 032): offer
 * makers a corporate brief, event stall, feature or anything else; see their
 * answers and quotes; record what happened, or withdraw an unanswered one.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';
import { KINDS, type Opportunity } from './maker-opportunities-live';

const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const box = 'width:100%;border:1px solid #E8DDD1;border-radius:10px;background:#FFFDF9;padding:9px 12px;font:inherit;font-size:13.5px';

/** Adds "Opportunities" under Makers in the admin sidebar, and highlights it here. */
export function opportunitiesNav(root: HTMLElement, navigate: (to: string) => void, active: boolean) {
  const links = $$<HTMLAnchorElement>(root, 'aside a.it');
  let mine = links.find(a => a.getAttribute('data-route') === '/admin/opportunities');
  if (!mine) {
    const makers = links.find(a => /^Makers/.test((a.textContent ?? '').trim()));
    if (!makers) return;
    mine = makers.cloneNode(true) as HTMLAnchorElement;
    mine.classList.remove('on'); mine.setAttribute('data-route', '/admin/opportunities'); mine.href = '/admin/opportunities';
    const label = $$<HTMLElement>(mine, 'span').find(s => /Makers/.test(s.textContent ?? '')); if (label) label.textContent = 'Opportunities';
    mine.querySelector('.ct')?.remove();
    mine.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); navigate('/admin/opportunities'); });
    makers.after(mine);
  }
  if (active) $$<HTMLAnchorElement>(root, 'aside a.it').forEach(a => a.classList.toggle('on', a === mine));
}

export function hydrateAdminOpportunities(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-opportunities');
  opportunitiesNav(ctx.root, ctx.navigate, true);
  let list: Opportunity[] = [];
  let makers: { id: string; brand: string; published: boolean }[] = [];
  let composing = false;
  let flash: { at: string; text: string; ok: boolean } | null = null;
  let busy = false;
  const token = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };
  const note = (at: string) => flash?.at === at ? `<div class="note ${flash.ok ? 's' : 'b'}" style="margin:12px 0" data-testid="text-opps-flash"><div>${esc(flash.text)}</div></div>` : '';

  function form() {
    const kinds = Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    return `<div class="card" style="margin-bottom:18px" data-testid="card-new-opportunity"><h3>Offer an opportunity</h3><p class="sm muted" style="margin:4px 0 14px">Each chosen maker sees it on their Opportunities page and Home, and answers yes or no. Never name a corporate client.</p>
      <div style="display:grid;grid-template-columns:minmax(0,220px) minmax(0,1fr);gap:12px 16px">
        <label style="font-size:12.5px;font-weight:500">Kind<select data-f="kind" data-testid="select-opp-kind" style="${box};margin-top:5px">${kinds}</select></label>
        <label style="font-size:12.5px;font-weight:500">Title<input data-f="title" maxlength="120" placeholder="120 Diwali gift boxes" data-testid="input-opp-title" style="${box};margin-top:5px"></label></div>
      <label style="display:block;font-size:12.5px;font-weight:500;margin-top:12px">What it is<textarea data-f="detail" rows="4" maxlength="2000" placeholder="A company in Gurugram. Baksa handles the client; you make and pack. Packing: keepsake box with logo sleeve. 50% deposit before you start." data-testid="input-opp-detail" style="${box};margin-top:5px;resize:vertical"></textarea></label>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 16px;margin-top:12px">
        <label style="font-size:12.5px;font-weight:500">How many (optional)<input data-f="quantity" inputmode="numeric" maxlength="6" data-testid="input-opp-qty" style="${box};margin-top:5px"></label>
        <label style="font-size:12.5px;font-weight:500">Ready by (optional)<input data-f="readyBy" type="date" style="${box};margin-top:5px"></label>
        <label style="font-size:12.5px;font-weight:500">Answer by (optional)<input data-f="answerBy" type="date" data-testid="input-opp-answerby" style="${box};margin-top:5px"></label></div>
      <div style="margin-top:14px"><div style="font-size:12.5px;font-weight:500;margin-bottom:6px">Send to</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px 18px;max-height:180px;overflow-y:auto">${makers.map(m => `<label style="display:flex;gap:6px;align-items:center;font-size:13.5px"><input type="checkbox" data-maker="${esc(m.id)}" data-testid="check-opp-maker-${esc(m.id)}">${esc(m.brand)}${m.published ? '' : ' <span class="xs muted">(not live)</span>'}</label>`).join('') || '<span class="sm muted">No makers yet.</span>'}</div></div>
      ${note('form')}<div class="row" style="gap:10px;margin-top:14px"><button type="button" class="btn p s" data-send data-testid="button-send-opportunity">Send</button><button type="button" class="btn g s" data-cancel>Cancel</button></div></div>`;
  }
  function render() {
    const rows = list.map(o => {
      const you = o.status === 'open' ? (o.expired ? '<span class="pill" style="background:#F0E8DE;color:#71645E">No answer</span>' : '<span class="pill" style="background:#FBF1D9;color:#7A5A12">Waiting</span>')
        : o.status === 'yes' ? `<span class="pill t-ok">Yes</span>${o.quotePaise ? ` ${formatINR(o.quotePaise)} each` : ''}` : '<span class="pill" style="background:#F6E1E1;color:#8A2F2F">No</span>';
      return `<tr data-opp="${esc(o.id)}" data-testid="row-opp-${esc(o.id)}"><td><b style="font-weight:500">${esc(o.title)}</b><span style="display:block;font-size:12px;color:#8A7C75">${esc(KINDS[o.kind] ?? '')} · sent ${esc(day(o.createdAt))}${o.answerBy ? ` · answer by ${esc(day(o.answerBy))}` : ''}</span></td>
        <td>${esc(o.brand)}</td><td>${you}${o.makerNote ? `<span style="display:block;font-size:12px;color:#71645E;margin-top:4px">“${esc(o.makerNote)}”</span>` : ''}</td>
        <td><div class="row" style="gap:6px"><input data-outcome value="${esc(o.outcome)}" maxlength="200" placeholder="What happened" style="${box};min-width:180px">
          <button type="button" class="btn g s" data-save-outcome>Save</button>${o.status === 'open' ? '<button type="button" class="btn g s" data-withdraw>Withdraw</button>' : ''}</div>${note(o.id)}</td></tr>`;
    }).join('');
    content!.innerHTML = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">People</span></div><h1>Opportunities</h1>
      <p class="sub">Corporate briefs, event stalls, features and more, offered to the makers who fit.</p></div>
      <div class="row"><button type="button" class="btn p" data-new data-testid="button-new-opportunity">Offer an opportunity</button></div></div>
      ${composing ? form() : note('top')}
      <div class="card tight"><table><thead><tr><th>Opportunity</th><th>Maker</th><th>Their answer</th><th>What happened</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-no-opps">Nothing offered yet.</td></tr>'}</tbody></table></div>`;
    wire();
  }
  function wire() {
    $<HTMLElement>(content!, '[data-new]')?.addEventListener('click', async () => {
      composing = true; flash = null;
      if (!makers.length) {
        try { makers = (await liveApi<{ makers: { id: string; brand: string; published: boolean }[] }>(await token(), '/admin/makers/directory')).makers.sort((a, b) => a.brand.localeCompare(b.brand)); } catch { /* shown empty */ }
      }
      render();
    });
    $<HTMLElement>(content!, '[data-cancel]')?.addEventListener('click', () => { composing = false; flash = null; render(); });
    $<HTMLElement>(content!, '[data-send]')?.addEventListener('click', () => void send());
    $$<HTMLElement>(content!, 'tr[data-opp]').forEach(tr => {
      const id = tr.getAttribute('data-opp')!;
      $<HTMLElement>(tr, '[data-save-outcome]')?.addEventListener('click', () => void update(id, { outcome: $<HTMLInputElement>(tr, '[data-outcome]')?.value ?? '' }));
      $<HTMLElement>(tr, '[data-withdraw]')?.addEventListener('click', () => void update(id, { withdraw: true }));
    });
  }
  async function send() {
    if (busy) return;
    const v = (f: string) => ($<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(content!, `[data-f="${f}"]`)?.value ?? '').trim();
    const chosen = $$<HTMLInputElement>(content!, '[data-maker]').filter(c => c.checked).map(c => c.getAttribute('data-maker')!);
    const qty = v('quantity');
    const problem = !chosen.length ? 'Choose at least one maker.' : v('title').length < 3 ? 'Give it a short title.' : v('detail').length < 10 ? 'Describe it in a few words.' : qty && !/^\d+$/.test(qty) ? 'How many: a whole number.' : '';
    if (problem) { flash = { at: 'form', text: problem, ok: false }; keep(render); return; }
    busy = true;
    try {
      const r = await liveApi<{ message: string }>(await token(), '/admin/opportunities', { method: 'POST', body: { makerIds: chosen, kind: v('kind'), title: v('title'), detail: v('detail'), quantity: qty ? Number(qty) : null, readyBy: v('readyBy') || null, answerBy: v('answerBy') || null } });
      composing = false; flash = { at: 'top', text: r.message, ok: true }; await load();
    } catch (e) { flash = { at: 'form', text: e instanceof Error ? e.message : 'It could not be sent.', ok: false }; keep(render); }
    finally { busy = false; }
  }
  // Re-render the form without losing what was typed.
  function keep(draw: () => void) {
    const vals = $$<HTMLInputElement>(content!, '[data-f]').map(el => [el.getAttribute('data-f')!, el.value] as const);
    const ticks = $$<HTMLInputElement>(content!, '[data-maker]').filter(c => c.checked).map(c => c.getAttribute('data-maker'));
    draw();
    vals.forEach(([f, val]) => { const el = $<HTMLInputElement>(content!, `[data-f="${f}"]`); if (el) el.value = val; });
    ticks.forEach(id => { const c = $<HTMLInputElement>(content!, `[data-maker="${id}"]`); if (c) c.checked = true; });
  }
  async function update(id: string, body: { outcome?: string; withdraw?: boolean }) {
    if (busy) return;
    busy = true;
    try { const r = await liveApi<{ message: string }>(await token(), `/admin/opportunities/${id}`, { method: 'PATCH', body }); flash = { at: id, text: r.message, ok: true }; await load(); }
    catch (e) { flash = { at: id, text: e instanceof Error ? e.message : 'It could not be updated.', ok: false }; render(); }
    finally { busy = false; }
  }
  async function load() {
    const t = await token();
    if (!t) { content!.innerHTML = '<div class="card"><p class="muted">Sign in with your Baksa operator account.</p></div>'; return; }
    list = (await liveApi<{ opportunities: Opportunity[] }>(t, '/admin/opportunities')).opportunities;
    render();
  }
  content.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  load().catch(e => { content!.innerHTML = `<div class="card"><p class="muted" data-testid="text-opps-error">${esc(e instanceof Error ? e.message : 'Opportunities could not be loaded.')}</p></div>`; });
}
