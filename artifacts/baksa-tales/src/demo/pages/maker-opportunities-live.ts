/**
 * Maker Opportunities on real data (roadmap M.10, script 032): corporate
 * briefs, event stalls, features and more that the Baksa team offers. The
 * maker answers yes (with a price per piece for a brief) or no, by the
 * answer-by date; earlier ones show what happened.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

export interface Opportunity {
  id: string; kind: string; title: string; detail: string; status: 'open' | 'yes' | 'no'; quantity: number | null; readyBy: string | null; answerBy: string | null;
  quotePaise: number | null; makerNote: string; respondedAt: string | null; outcome: string; createdAt: string; makerId: string; brand: string; expired: boolean;
}
export const KINDS: Record<string, string> = { corporate_brief: 'Corporate brief', event: 'Event', edit: 'Feature in an edit', journal: 'Journal', coupon: 'Coupon', other: 'From the Baksa team' };
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const INPUT = 'width:100%;border:1px solid #E3D6C9;border-radius:10px;background:#fff;padding:10px 14px;font:inherit;font-size:14px;outline:0';

export function hydrateMakerOpportunitiesLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const body = document.createElement('div'); tid(body, 'maker-opportunities'); content.appendChild(body);
  let list: Opportunity[] = [];
  const flash: Record<string, { text: string; ok: boolean }> = {};
  let busy = false;
  const token = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };

  function card(o: Opportunity) {
    const facts = [o.quantity ? ['How many', String(o.quantity)] : null, o.readyBy ? ['Ready by', day(o.readyBy)] : null, o.answerBy ? ['Answer by', day(o.answerBy)] : null].filter(Boolean) as [string, string][];
    const brief = o.kind === 'corporate_brief';
    const f = flash[o.id];
    return `<div class="card" data-testid="opportunity-${esc(o.id)}" style="margin-bottom:18px">
      <div class="row" style="justify-content:space-between;gap:12px"><div class="cap">${esc(KINDS[o.kind] ?? 'Opportunity')}${o.answerBy ? ` · answer by ${esc(day(o.answerBy))}` : ''}</div>
        ${o.expired ? '<span class="pill" style="background:#F0E8DE;color:#71645E">Closed</span>' : '<span class="pill t-hot">New</span>'}</div>
      <h3 style="margin:8px 0 6px">${esc(o.title)}</h3><p class="sm" style="line-height:1.6;white-space:pre-wrap;margin:0 0 12px">${esc(o.detail)}</p>
      ${facts.length ? `<div style="display:grid;grid-template-columns:repeat(${facts.length},minmax(0,1fr));gap:10px;margin-bottom:14px">${facts.map(([k, v]) => `<div style="background:#FBF7F1;border-radius:10px;padding:10px 12px"><div class="xs muted">${k}</div><div style="font-size:14px;margin-top:2px">${esc(v)}</div></div>`).join('')}</div>` : ''}
      ${o.expired ? '<p class="sm muted">The answer-by date has passed. If you can still help, message the Baksa team.</p>' : `
      ${brief ? `<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px"><label style="font-size:12.5px;font-weight:500">Your price per piece${o.quantity ? ` for ${o.quantity}` : ''} (including GST)</label>
        <div style="display:flex;align-items:center;gap:8px;max-width:260px"><span class="muted">₹</span><input data-quote inputmode="numeric" maxlength="7" placeholder="450" data-testid="input-quote-${esc(o.id)}" style="${INPUT}"></div>
        <span class="xs muted">The Baksa team confirms the final terms with you before you start.</span></div>` : ''}
      <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px"><label style="font-size:12.5px;font-weight:500">A note (optional)</label><textarea data-note rows="2" maxlength="1000" placeholder="${brief ? 'e.g. I can do it in 3 weeks; I’d use the blue packaging' : 'Anything the team should know'}" style="${INPUT};resize:vertical"></textarea></div>
      ${f ? `<div class="note ${f.ok ? 's' : 'b'}" style="margin-bottom:12px" data-testid="text-opportunity-flash"><div>${esc(f.text)}</div></div>` : ''}
      <div class="row" style="gap:10px;flex-wrap:wrap"><a class="btn p s" href="#" data-answer="yes" data-testid="button-yes-${esc(o.id)}">${brief ? 'Yes, I can do it' : 'Yes, count me in'}</a>
        <a class="btn g s" href="#" data-answer="no" data-testid="button-no-${esc(o.id)}">Not this time</a>
        <a class="btn g s" href="/maker/messages" data-ask data-testid="button-ask-${esc(o.id)}">Ask a question</a></div>`}</div>`;
  }

  function render() {
    const open = list.filter(o => o.status === 'open');
    const earlier = list.filter(o => o.status !== 'open');
    const outcome = (o: Opportunity) => o.outcome || (o.status === 'yes' ? 'Waiting for the Baksa team' : '—');
    body.innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,1fr);max-width:860px">
      ${open.length ? open.map(card).join('') : `<div class="card" data-testid="text-no-opportunities" style="text-align:center;padding:40px 24px"><h3>Nothing open right now</h3><p class="sm muted" style="max-width:440px;margin:8px auto 0">When the Baksa team has a big order, an event stall, a feature or something else that fits your work, it appears here. Say yes only to what you can do well.</p></div>`}
      ${earlier.length ? `<div class="card tight" style="margin-top:6px"><div style="padding:18px 20px 6px"><h3>Earlier</h3></div><table><thead><tr><th>Opportunity</th><th>Type</th><th>You</th><th>What happened</th></tr></thead><tbody>
        ${earlier.map(o => `<tr data-testid="row-earlier-${esc(o.id)}"><td>${esc(o.title)}<span class="s2" style="display:block;font-size:12px;color:#8A7C75">${esc(day(o.createdAt))}</span></td><td>${esc(KINDS[o.kind] ?? '')}</td>
          <td>${o.status === 'yes' ? `Said yes${o.quotePaise ? ` · ${formatINR(o.quotePaise)} each` : ''}` : 'Said no'}${o.makerNote ? `<span style="display:block;font-size:12px;color:#8A7C75">${esc(o.makerNote)}</span>` : ''}</td><td>${esc(outcome(o))}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
    wire();
  }
  function wire() {
    $$<HTMLElement>(body, '[data-testid^="opportunity-"]').forEach(c => {
      const id = c.getAttribute('data-testid')!.slice('opportunity-'.length);
      const o = list.find(x => x.id === id); if (!o) return;
      $$<HTMLElement>(c, '[data-answer]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); void answer(o, c, b.getAttribute('data-answer') === 'yes'); }));
      $<HTMLElement>(c, '[data-ask]')?.addEventListener('click', e => { e.preventDefault(); ctx.navigate(`/maker/messages?subject=${encodeURIComponent(`Question: ${o.title}`.slice(0, 120))}`); });
    });
  }
  async function answer(o: Opportunity, c: HTMLElement, yes: boolean) {
    if (busy) return;
    const q = ($<HTMLInputElement>(c, '[data-quote]')?.value ?? '').replace(/[,\s₹]/g, '');
    const note = $<HTMLTextAreaElement>(c, '[data-note]')?.value ?? '';
    if (yes && o.kind === 'corporate_brief' && !/^\d+(\.\d{1,2})?$/.test(q)) { flash[o.id] = { text: 'Enter your price per piece in rupees.', ok: false }; render(); return; }
    busy = true;
    try {
      const r = await liveApi<{ message: string }>(await token(), `/maker/opportunities/${o.id}/answer`, { method: 'POST', body: { yes, quotePaise: yes && q ? Math.round(Number(q) * 100) : null, note } });
      delete flash[o.id]; await load(); const done = $<HTMLElement>(body, `[data-testid="row-earlier-${o.id}"]`);
      if (done) { const n = document.createElement('div'); n.className = 'note s'; n.style.margin = '0 0 18px'; n.setAttribute('data-testid', 'text-opportunity-done'); n.innerHTML = `<div>${esc(r.message)}</div>`; body.firstElementChild?.prepend(n); }
    } catch (e) { flash[o.id] = { text: e instanceof Error ? e.message : 'Your answer could not be saved.', ok: false }; render(); }
    finally { busy = false; }
  }
  async function load() {
    const t = await token();
    if (!t) { body.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
    list = (await liveApi<{ opportunities: Opportunity[] }>(t, '/maker/opportunities')).opportunities;
    render();
  }
  body.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  load().catch(e => { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-opportunities-error">${esc(e instanceof Error ? e.message : 'Your opportunities could not be loaded.')}</p></div>`; });
}
