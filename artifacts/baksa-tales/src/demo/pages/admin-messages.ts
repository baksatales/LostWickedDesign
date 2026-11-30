/**
 * Admin "Messages" (/admin/messages): contact-form messages from the website,
 * newest first. Reply on WhatsApp or email, then mark them replied or closed.
 * Rendered into the admin layout of the Launch checks template; real operator
 * session only, every action re-checked server-side.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { markMessagesNav, messageTabs } from './admin-maker-messages';
import { liveApi, supabaseClient } from '../live-api';

interface Msg {
  id: string; ref: string; topic: string; name: string; reach: string; orderRef: string;
  message: string; status: 'new' | 'replied' | 'closed'; note: string; createdAt: string;
}
const TOPIC: Record<string, string> = { order: 'An order', gift: 'Choosing a gift', corporate: 'Corporate gifting', selling: 'Selling on Baksa', press: 'Press or collaborations', other: 'Something else' };
const PILL: Record<Msg['status'], [string, string]> = {
  new: ['New', 'background:#F6E1E1;color:#8A2F2F'], replied: ['Replied', 'background:#E6EEE3;color:#3F5B3A'], closed: ['Closed', 'background:#F0E8DE;color:#71645E'],
};
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const isEmail = (s: string) => s.includes('@');
const waLink = (s: string) => { const d = s.replace(/\D/g, '').slice(-10); return d.length === 10 ? `https://wa.me/91${d}` : ''; };

export function hydrateAdminMessages(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-messages');
  markMessagesNav(ctx.root);
  let token = '';
  let messages: Msg[] = [];
  let view: 'open' | 'all' = 'open';
  let open: string | null = null;
  let flash: { id: string; text: string } | null = null;

  const head = (counts = '') => `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">People</span></div>
    <h1>Messages</h1><p class="sub">Notes from the Contact page. Reply on WhatsApp or email, then mark them replied.${counts}</p></div>
    <div class="row"><button type="button" class="btn g" data-act="reload" data-testid="button-messages-reload">Refresh</button></div></div>${messageTabs('contact')}`;
  const notice = (text: string) => `<div class="card"><p style="margin:0;font-size:14px" data-testid="text-messages-notice">${esc(text)}</p></div>`;

  async function auth() {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    token = data.session?.access_token ?? '';
    return token;
  }
  async function load() {
    try {
      if (!(await auth())) { content!.innerHTML = head() + notice('Sign in with your real Baksa operator account to see messages.'); wire(); return; }
      messages = (await liveApi<{ messages: Msg[] }>(token, '/admin/messages')).messages;
      render();
    } catch (e) { content!.innerHTML = head() + notice(e instanceof Error ? e.message : 'Messages could not be loaded.'); wire(); }
  }

  function render() {
    const fresh = messages.filter(m => m.status === 'new').length;
    const list = view === 'open' ? messages.filter(m => m.status !== 'closed') : messages;
    const tab = (key: typeof view, label: string, n: number) =>
      `<a href="#${key}" data-view="${key}" class="${view === key ? 'on' : ''}" data-testid="tab-messages-${key}">${label} <span>${n}</span></a>`;
    const rows = list.map(m => {
      const [label, style] = PILL[m.status];
      const reply = isEmail(m.reach) ? `mailto:${encodeURIComponent(m.reach)}?subject=${encodeURIComponent(`Re: your message to Baksa Tales (${m.ref})`)}` : waLink(m.reach);
      const detail = open === m.id ? `<tr data-detail="${esc(m.id)}"><td colspan="5" style="padding:14px 16px 18px;border-bottom:1px solid #F0E8DE">
        <p style="margin:0;white-space:pre-wrap;font-size:14.5px;line-height:1.6" data-testid="text-message-body">${esc(m.message)}</p>
        <p class="s2" style="margin:10px 0 0">Reply to ${esc(m.reach)}${m.orderRef ? ` · order ${esc(m.orderRef)}` : ''} · ${esc(m.ref)}</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center">
          ${reply ? `<a class="btn p s" href="${esc(reply)}" target="_blank" rel="noopener noreferrer" data-testid="link-reply-${esc(m.ref)}">${isEmail(m.reach) ? 'Reply by email' : 'Reply on WhatsApp'}</a>` : ''}
          ${m.status !== 'replied' ? `<button type="button" class="btn g s" data-status="replied" data-id="${esc(m.id)}" data-testid="button-replied-${esc(m.ref)}">Mark replied</button>` : ''}
          ${m.status !== 'closed' ? `<button type="button" class="btn g s" data-status="closed" data-id="${esc(m.id)}" data-testid="button-closed-${esc(m.ref)}">Close</button>` : ''}
          ${m.status !== 'new' ? `<button type="button" class="btn g s" data-status="new" data-id="${esc(m.id)}" data-testid="button-reopen-${esc(m.ref)}">Mark as new</button>` : ''}
        </div>
        <input data-note="${esc(m.id)}" value="${esc(m.note)}" maxlength="1000" placeholder="Team note (only you see this)" data-testid="input-note-${esc(m.ref)}"
          style="margin-top:10px;width:100%;box-sizing:border-box;height:34px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;font-size:13px"></td></tr>` : '';
      const msg = flash?.id === m.id ? `<tr><td colspan="5" style="padding:8px 16px;color:#752F43;font-size:13.5px" data-testid="text-message-flash">${esc(flash.text)}</td></tr>` : '';
      return `<tr data-msg="${esc(m.id)}" data-testid="row-message-${esc(m.ref)}" style="cursor:pointer">
        <td><b style="font-weight:${m.status === 'new' ? 600 : 500}">${esc(m.name)}</b><span class="s2">${esc(m.reach)}</span></td>
        <td>${esc(TOPIC[m.topic] ?? m.topic)}${m.orderRef ? `<span class="s2">${esc(m.orderRef)}</span>` : ''}</td>
        <td><span style="display:block;max-width:36em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.message)}</span></td>
        <td style="white-space:nowrap">${when(m.createdAt)}</td>
        <td><span class="pill" style="${style}">${label}</span></td></tr>${msg}${detail}`;
    }).join('');
    content!.innerHTML = head(fresh ? ` <b>${fresh} new.</b>` : '') + `
      <div class="tabs" style="margin-bottom:14px">${tab('open', 'Open', messages.filter(m => m.status !== 'closed').length)}${tab('all', 'All', messages.length)}</div>
      <div class="card tight"><table><thead><tr><th>From</th><th>About</th><th>Message</th><th>Received</th><th>Status</th></tr></thead>
      <tbody data-testid="admin-messages-body">${rows || `<tr><td colspan="5" style="padding:28px;text-align:center;color:#8A7C75">${messages.length ? 'Nothing open. Everything has been answered.' : 'No messages yet. Notes from the Contact page will appear here.'}</td></tr>`}</tbody></table></div>`;
    flash = null;
    wire();
  }

  async function setStatus(id: string, status: Msg['status']) {
    const note = $<HTMLInputElement>(content!, `input[data-note="${id}"]`)?.value ?? undefined;
    try {
      const r = await liveApi<{ message: string }>(await auth(), `/admin/messages/${id}`, { method: 'PATCH', body: { status, ...(note !== undefined ? { note } : {}) } });
      flash = { id, text: r.message };
    } catch (e) { flash = { id, text: e instanceof Error ? e.message : 'That did not work. Nothing was changed.' }; }
    await load();
  }

  function wire() {
    $(content!, '[data-act="reload"]')?.addEventListener('click', () => { void load(); });
    $$<HTMLAnchorElement>(content!, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
    $$<HTMLAnchorElement>(content!, 'a[data-view]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation(); view = a.getAttribute('data-view') as typeof view; open = null; render();
    }));
    $$<HTMLTableRowElement>(content!, 'tr[data-msg]').forEach(tr => tr.addEventListener('click', () => {
      const id = tr.getAttribute('data-msg')!; open = open === id ? null : id; render();
    }));
    $$<HTMLButtonElement>(content!, 'button[data-status]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation(); b.disabled = true; void setStatus(b.getAttribute('data-id')!, b.getAttribute('data-status') as Msg['status']);
    }));
    $$<HTMLElement>(content!, 'tr[data-detail] a, tr[data-detail] input').forEach(el => el.addEventListener('click', e => e.stopPropagation()));
  }

  content.innerHTML = head() + notice('Loading messages…');
  void load();
}
