/**
 * Messages between a maker and the Baksa team (roadmap M.9, script 029), and
 * the shared conversation view the team's inbox uses too. New replies show up
 * while the page is open (checked every 20 seconds while it's visible).
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { whatsappUrl } from '../contact';

export interface Thread { id: string; subject: string; status: 'open' | 'closed'; lastAt: string; createdAt: string; makerId: string; brand: string; unread: number; last: { body: string; fromTeam: boolean; author: string } | null }
export interface Message { id: string; body: string; fromTeam: boolean; author: string; at: string }
export type OpenThread = Thread & { messages: Message[] };

export const ago = (iso: string) => {
  const d = new Date(iso), now = new Date(), mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min`;
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (now.getTime() - d.getTime() < 6 * 864e5) return d.toLocaleDateString('en-IN', { weekday: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const time = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const initial = (s: string) => (s.trim()[0] ?? '·').toUpperCase();
export const token = async () => {
  const supabase = await supabaseClient();
  const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
  return data.session?.access_token ?? '';
};
const INPUT = 'width:100%;border:1px solid #E3D6C9;border-radius:10px;background:#fff;padding:10px 14px;font:inherit;font-size:14px;outline:0';

/** One thread row in a list. `team` = the team's inbox (shows the brand). */
export function threadRow(t: Thread, active: boolean, team: boolean) {
  const who = team ? t.brand : t.last?.fromTeam ? t.last.author : 'You';
  return `<a href="#" class="li" data-thread="${esc(t.id)}" data-testid="thread-${esc(t.id)}" style="text-decoration:none;color:inherit;padding:12px;margin:0 -12px;border-radius:10px;${active ? 'background:#F8ECE7' : ''}">
    <span class="av" style="background:${team ? '#F0E8DE;color:#5E4A3A' : '#F8ECE7;color:#752F43'}">${esc(initial(team ? t.brand : t.last?.author ?? 'B'))}</span>
    <div style="flex:1;min-width:0"><div class="row" style="justify-content:space-between;gap:8px"><span style="font-size:13.5px;font-weight:${t.unread ? 600 : 500};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.subject)}</span><span class="xs muted" style="flex:none">${esc(ago(t.lastAt))}</span></div>
      <div class="sm muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(who)}${t.last ? `: ${esc(t.last.body)}` : ''}</div></div>
    ${t.unread ? `<span class="pill" style="background:#752F43;color:#FFF;height:20px;padding:0 7px" data-testid="unread-${esc(t.id)}">${t.unread}</span>` : t.status === 'closed' ? '<span class="xs muted">Closed</span>' : ''}</a>`;
}
/** The open conversation: messages and the reply box. `team` = viewed by the Baksa team. */
export function conversation(t: OpenThread, team: boolean, flash: { text: string; ok: boolean } | null, draft = '') {
  const mine = (m: Message) => m.fromTeam === team;
  return `<div class="ch" style="margin-bottom:6px"><div><h3 data-testid="text-thread-subject">${esc(t.subject)}</h3><div class="xs muted">${team ? `${esc(t.brand)} · ` : ''}${t.status === 'closed' ? 'Closed · writing reopens it' : team ? 'Open' : 'The Baksa team usually replies within a working day'}</div></div>
      ${team ? `<button type="button" class="btn g s" data-status="${t.status === 'open' ? 'closed' : 'open'}" data-testid="button-thread-status">${t.status === 'open' ? 'Close' : 'Reopen'}</button>` : ''}</div>
    <div data-scroll style="max-height:440px;overflow-y:auto;padding:6px 2px;display:flex;flex-direction:column;gap:12px" data-testid="thread-messages">
      ${t.messages.map(m => `<div style="display:flex;justify-content:${mine(m) ? 'flex-end' : 'flex-start'}"><div style="max-width:78%">
        <div style="padding:10px 14px;border-radius:14px;font-size:14px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;${mine(m) ? 'background:#752F43;color:#FAF6EF;border-bottom-right-radius:4px' : 'background:#F5EFE7;color:#352C2B;border-bottom-left-radius:4px'}">${esc(m.body)}</div>
        <div class="xs muted" style="margin-top:4px;text-align:${mine(m) ? 'right' : 'left'}">${mine(m) ? 'You' : esc(m.author)} · ${esc(time(m.at))}</div></div></div>`).join('')}</div>
    ${flash ? `<div class="note ${flash.ok ? 's' : 'b'}" style="margin-top:10px" data-testid="text-thread-flash"><div>${esc(flash.text)}</div></div>` : ''}
    <div class="row" style="gap:10px;margin-top:14px;align-items:flex-end"><textarea data-reply rows="2" maxlength="4000" placeholder="Write a message…" data-testid="input-thread-reply" style="${INPUT};resize:vertical;flex:1">${esc(draft)}</textarea>
      <a class="btn p s" href="#" data-send data-testid="button-thread-send">Send</a></div>`;
}
export const newForm = (flash: { text: string; ok: boolean } | null, subject = '', body = '', extra = '') => `<h3>New message to the Baksa team</h3>
  <p class="sm muted" style="margin:4px 0 14px">Ask anything: a listing, an order, a payout, an idea. Everything stays here in one place.</p>
  ${extra}<div class="fl" style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px"><label style="font-size:12.5px;font-weight:500">Subject</label><input data-subject maxlength="120" value="${esc(subject)}" placeholder="e.g. Changing a price" data-testid="input-new-subject" style="${INPUT}"></div>
  <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px"><label style="font-size:12.5px;font-weight:500">Message</label><textarea data-body rows="6" maxlength="4000" data-testid="input-new-body" style="${INPUT};resize:vertical">${esc(body)}</textarea></div>
  ${flash ? `<div class="note ${flash.ok ? 's' : 'b'}" style="margin-bottom:12px" data-testid="text-new-flash"><div>${esc(flash.text)}</div></div>` : ''}
  <div class="row" style="gap:10px"><a class="btn p s" href="#" data-create data-testid="button-new-send">Send</a><a class="btn g s" href="#" data-cancel>Cancel</a></div>`;

const ANSWERS: [string, string][] = [
  ['When do I get paid?', 'Once an order is delivered and its return window has passed, your share is sent to your bank. Earnings shows what’s on its way and when.'],
  ['How do I send an order?', 'Pack it (print the packing slip from Orders), hand it to your courier, then add the courier name and tracking number in Orders.'],
  ['What is TCS?', 'If you’re GST-registered, a small tax (TCS) is deducted from each sale. You claim it back in your GST return; your Earnings statement lists it.'],
  ['Can I go on holiday?', 'Yes. Turn on Holiday mode in Settings with your dates. You can pause orders or keep taking them and ship when you’re back.'],
  ['How do I change a price?', 'Live pieces are checked before they change. Send us the new price here and we’ll update it.'],
  ['How do I change my shop name or GST details?', 'Send us a message here with the change. We update tax details ourselves so invoices stay right.'],
];

export function hydrateMakerMessagesLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  const actions = head.children[1] as HTMLElement | undefined;
  if (actions) actions.innerHTML = '<a class="btn p s" href="#" data-new data-testid="button-new-message">New message</a>';
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const body = document.createElement('div'); tid(body, 'maker-messages'); content.appendChild(body);
  body.innerHTML = `<div class="grid" style="grid-template-columns:minmax(0,300px) minmax(0,1fr) minmax(0,280px);align-items:start">
    <div class="card" data-list style="padding:14px 24px"></div><div class="card" data-main></div>
    <div class="card"><h3>Quick answers</h3><div style="margin-top:8px">${ANSWERS.map(([q, a]) => `<details style="border-bottom:1px solid #F0E8DE;padding:9px 0"><summary style="cursor:pointer;font-size:13.5px">${esc(q)}</summary><p class="sm muted" style="margin:6px 0 2px;line-height:1.5">${esc(a)}</p></details>`).join('')}</div>
      <a class="btn s" href="${esc(whatsappUrl())}" target="_blank" rel="noopener noreferrer" style="margin-top:14px">WhatsApp the team</a></div></div>`;
  const list = $<HTMLElement>(body, '[data-list]')!, main = $<HTMLElement>(body, '[data-main]')!;

  let threads: Thread[] = [];
  let open: OpenThread | null = null;
  let composing = false;
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;

  function renderList() {
    list.innerHTML = `<div class="cap" style="margin-bottom:6px">Conversations</div>${threads.length ? threads.map(t => threadRow(t, t.id === open?.id && !composing, false)).join('')
      : '<p class="sm muted" data-testid="text-no-threads" style="margin:8px 0">No messages yet. Questions about a listing, an order or a payout? Start one here.</p>'}`;
    $$<HTMLElement>(list, '[data-thread]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); composing = false; flash = null; void openThread(a.getAttribute('data-thread')!); }));
  }
  function renderMain(draft = '') {
    if (composing || !open) {
      const keep = { s: $<HTMLInputElement>(main, '[data-subject]')?.value ?? '', b: $<HTMLTextAreaElement>(main, '[data-body]')?.value ?? '' };
      main.innerHTML = composing || !threads.length ? newForm(flash, keep.s, keep.b) : '<p class="muted" style="margin:40px 0;text-align:center">Choose a conversation, or start a new one.</p>';
      $<HTMLElement>(main, '[data-create]')?.addEventListener('click', e => { e.preventDefault(); void create(); });
      $<HTMLElement>(main, '[data-cancel]')?.addEventListener('click', e => { e.preventDefault(); composing = false; flash = null; renderMain(); });
      return;
    }
    main.innerHTML = conversation(open, false, flash, draft);
    const scroll = $<HTMLElement>(main, '[data-scroll]'); if (scroll) scroll.scrollTop = scroll.scrollHeight;
    $<HTMLElement>(main, '[data-send]')?.addEventListener('click', e => { e.preventDefault(); void reply(); });
    $<HTMLTextAreaElement>(main, '[data-reply]')?.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void reply(); } });
  }
  async function loadList() { threads = (await liveApi<{ threads: Thread[] }>(await token(), '/maker/messages')).threads; renderList(); paintBadge(root, threads); }
  async function openThread(id: string, draft = '') {
    try { open = await liveApi<OpenThread>(await token(), `/maker/messages/${id}`); threads = threads.map(t => t.id === id ? { ...t, unread: 0 } : t); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'This conversation could not be opened.', ok: false }; }
    renderList(); renderMain(draft); paintBadge(root, threads);
  }
  async function reply() {
    const box = $<HTMLTextAreaElement>(main, '[data-reply]'); const text = box?.value.trim() ?? '';
    if (!open || busy) return;
    if (!text) { flash = { text: 'Write a message first.', ok: false }; renderMain(); return; }
    busy = true;
    try { await liveApi(await token(), '/maker/messages', { method: 'POST', body: { threadId: open.id, body: text } }); flash = null; await loadList(); await openThread(open.id); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'Your message could not be sent.', ok: false }; renderMain(text); }
    finally { busy = false; }
  }
  async function create() {
    const subject = $<HTMLInputElement>(main, '[data-subject]')?.value.trim() ?? '', text = $<HTMLTextAreaElement>(main, '[data-body]')?.value.trim() ?? '';
    if (busy) return;
    if (subject.length < 2 || !text) { flash = { text: subject.length < 2 ? 'Add a short subject.' : 'Write your message.', ok: false }; renderMain(); return; }
    busy = true;
    try {
      const r = await liveApi<{ threadId: string }>(await token(), '/maker/messages', { method: 'POST', body: { subject, body: text } });
      composing = false; flash = null; await loadList(); await openThread(r.threadId);
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'Your message could not be sent.', ok: false }; renderMain(); }
    finally { busy = false; }
  }
  $<HTMLElement>(head, '[data-new]')?.addEventListener('click', e => { e.preventDefault(); composing = true; flash = null; renderList(); renderMain(); });

  // New replies while the page is open.
  const timer = window.setInterval(() => {
    if (document.hidden || busy || composing) return;
    const draft = $<HTMLTextAreaElement>(main, '[data-reply]')?.value ?? '';
    void loadList().then(() => { const t = threads.find(x => x.id === open?.id); if (open && t && t.unread) void openThread(open.id, draft); }).catch(() => {});
  }, 20_000);
  ctx.cleanups.push(() => window.clearInterval(timer));

  list.innerHTML = '<p class="muted">Loading…</p>';
  void (async () => {
    try {
      if (!(await token())) { main.innerHTML = '<p class="muted">Sign in with your maker account.</p>'; list.innerHTML = ''; return; }
      await loadList();
      const subject = ctx.search.get('subject');
      if (subject) { composing = true; renderList(); renderMain(); const el = $<HTMLInputElement>(main, '[data-subject]'); if (el) el.value = subject.slice(0, 120); $<HTMLTextAreaElement>(main, '[data-body]')?.focus(); return; }
      const want = ctx.search.get('thread');
      const first = threads.find(t => t.id === want) ?? threads.find(t => t.unread) ?? threads[0];
      if (first) await openThread(first.id); else renderMain();
    } catch (e) { main.innerHTML = `<p class="muted" data-testid="text-messages-error">${esc(e instanceof Error ? e.message : 'Your messages could not be loaded.')}</p>`; list.innerHTML = ''; }
  })();
}

/** Unread count on the sidebar's Messages link, on every maker page. */
export function paintBadge(root: HTMLElement, threads: Thread[]) {
  const link = $$<HTMLAnchorElement>(root, 'aside nav a').find(a => /Messages/.test(a.textContent ?? ''));
  if (!link) return;
  let ct = link.querySelector<HTMLElement>('.ct');
  if (!ct) { ct = document.createElement('span'); ct.className = 'ct'; link.appendChild(ct); }
  const n = threads.reduce((s, t) => s + t.unread, 0);
  ct.setAttribute('data-live', ''); ct.textContent = String(n); ct.style.display = n ? '' : 'none';
  tid(ct, 'badge-messages');
}
export async function refreshBadge(root: HTMLElement) {
  try { const t = await token(); if (t) paintBadge(root, (await liveApi<{ threads: Thread[] }>(t, '/maker/messages')).threads); } catch { /* before script 029, or offline */ }
}
