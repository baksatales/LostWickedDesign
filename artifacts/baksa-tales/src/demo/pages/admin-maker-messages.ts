/**
 * The Baksa team's inbox for maker conversations (/admin/messages/makers,
 * roadmap M.9, script 029): every maker's conversations, unread first; reply,
 * close or reopen, or start a conversation with any maker.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi } from '../live-api';
import { conversation, newForm, threadRow, token, type OpenThread, type Thread } from './maker-messages-live';

/** "Contact page | Makers" switch shown on both admin message pages. */
export const messageTabs = (on: 'contact' | 'makers', unread = 0) => `<div class="row" style="gap:6px;margin:-6px 0 18px">
  <a href="/admin/messages" data-go="/admin/messages" class="btn ${on === 'contact' ? 'p' : 'g'} s" data-testid="tab-messages-contact">Contact page</a>
  <a href="/admin/messages/makers" data-go="/admin/messages/makers" class="btn ${on === 'makers' ? 'p' : 'g'} s" data-testid="tab-messages-makers">Makers${unread ? ` · ${unread}` : ''}</a></div>`;

/** These pages borrow the Launch checks layout: highlight Messages in the sidebar instead. */
export function markMessagesNav(root: HTMLElement) {
  const links = $$<HTMLAnchorElement>(root, 'aside a.it');
  const mine = links.find(a => a.getAttribute('data-route') === '/admin/messages' || /^Messages/.test((a.textContent ?? '').trim()));
  if (!mine) return;
  links.forEach(a => a.classList.toggle('on', a === mine));
}

export function hydrateAdminMakerMessages(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-maker-messages');
  markMessagesNav(ctx.root);
  content.innerHTML = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">People</span></div>
    <h1>Messages</h1><p class="sub">Conversations with makers. They see your first name and “Baksa”.</p></div>
    <div class="row"><a class="btn p s" href="#" data-new data-testid="button-admin-new-message">Message a maker</a></div></div>
    <div data-tabs>${messageTabs('makers')}</div>
    <div class="row" style="gap:8px;margin-bottom:12px" data-filter>${(['open', 'unread', 'all'] as const).map(f => `<a href="#" class="btn g s" data-f="${f}">${f === 'open' ? 'Open' : f === 'unread' ? 'Unread' : 'All'}</a>`).join('')}</div>
    <div class="grid" style="grid-template-columns:minmax(0,340px) minmax(0,1fr);align-items:start"><div class="card" data-list style="padding:14px 24px"></div><div class="card" data-main></div></div>`;
  const list = $<HTMLElement>(content, '[data-list]')!, main = $<HTMLElement>(content, '[data-main]')!;
  const go = (root: HTMLElement) => $$<HTMLAnchorElement>(root, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
  go(content);

  let threads: Thread[] = [];
  let makers: { id: string; brand: string }[] = [];
  let open: OpenThread | null = null;
  let composing = false;
  let filter: 'open' | 'unread' | 'all' = 'open';
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;

  function renderList() {
    const shown = threads.filter(t => filter === 'all' || (filter === 'unread' ? t.unread > 0 : t.status === 'open'));
    list.innerHTML = shown.length ? shown.map(t => threadRow(t, t.id === open?.id && !composing, true)).join('')
      : `<p class="sm muted" data-testid="text-admin-no-threads" style="margin:8px 0">${filter === 'unread' ? 'Nothing unread.' : 'No conversations yet.'}</p>`;
    $$<HTMLElement>(list, '[data-thread]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); composing = false; flash = null; void openThread(a.getAttribute('data-thread')!); }));
    $$<HTMLElement>(content!, '[data-f]').forEach(a => { a.className = `btn ${a.getAttribute('data-f') === filter ? 'p' : 'g'} s`; });
    const unread = threads.reduce((s, t) => s + t.unread, 0);
    const tabs = $<HTMLElement>(content!, '[data-tabs]'); if (tabs) { tabs.innerHTML = messageTabs('makers', unread); go(tabs); }
  }
  function renderMain(draft = '') {
    if (composing) {
      const keep = { m: $<HTMLSelectElement>(main, '[data-maker]')?.value ?? '', s: $<HTMLInputElement>(main, '[data-subject]')?.value ?? '', b: $<HTMLTextAreaElement>(main, '[data-body]')?.value ?? '' };
      const pick = `<div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px"><label style="font-size:12.5px;font-weight:500">Maker</label>
        <select data-maker data-testid="input-new-maker" style="width:100%;border:1px solid #E3D6C9;border-radius:10px;background:#fff;padding:10px 14px;font:inherit;font-size:14px">
        <option value="">Choose a maker…</option>${makers.map(m => `<option value="${esc(m.id)}"${m.id === keep.m ? ' selected' : ''}>${esc(m.brand)}</option>`).join('')}</select></div>`;
      main.innerHTML = newForm(flash, keep.s, keep.b, pick).replace('New message to the Baksa team', 'New message to a maker').replace('Ask anything: a listing, an order, a payout, an idea. Everything stays here in one place.', 'They’ll see it in Messages and on their Home page.');
      $<HTMLElement>(main, '[data-create]')?.addEventListener('click', e => { e.preventDefault(); void create(); });
      $<HTMLElement>(main, '[data-cancel]')?.addEventListener('click', e => { e.preventDefault(); composing = false; flash = null; renderMain(); });
      return;
    }
    if (!open) { main.innerHTML = '<p class="muted" style="margin:40px 0;text-align:center">Choose a conversation.</p>'; return; }
    main.innerHTML = conversation(open, true, flash, draft);
    const scroll = $<HTMLElement>(main, '[data-scroll]'); if (scroll) scroll.scrollTop = scroll.scrollHeight;
    $<HTMLElement>(main, '[data-send]')?.addEventListener('click', e => { e.preventDefault(); void reply(); });
    $<HTMLElement>(main, '[data-status]')?.addEventListener('click', () => void setStatus($<HTMLElement>(main, '[data-status]')!.getAttribute('data-status') as 'open' | 'closed'));
  }
  async function loadList() { threads = (await liveApi<{ threads: Thread[] }>(await token(), '/admin/maker-messages')).threads; renderList(); }
  async function openThread(id: string, draft = '') {
    try { open = await liveApi<OpenThread>(await token(), `/admin/maker-messages/${id}`); threads = threads.map(t => t.id === id ? { ...t, unread: 0 } : t); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'This conversation could not be opened.', ok: false }; }
    renderList(); renderMain(draft);
  }
  async function reply() {
    const text = $<HTMLTextAreaElement>(main, '[data-reply]')?.value.trim() ?? '';
    if (!open || busy) return;
    if (!text) { flash = { text: 'Write a message first.', ok: false }; renderMain(); return; }
    busy = true;
    try { await liveApi(await token(), '/admin/maker-messages', { method: 'POST', body: { threadId: open.id, body: text } }); flash = null; await loadList(); await openThread(open.id); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'The message could not be sent.', ok: false }; renderMain(text); }
    finally { busy = false; }
  }
  async function setStatus(status: 'open' | 'closed') {
    if (!open || busy) return;
    busy = true;
    try { await liveApi(await token(), `/admin/maker-messages/${open.id}`, { method: 'PATCH', body: { status } }); flash = { text: status === 'closed' ? 'Closed. It reopens if either side writes.' : 'Reopened.', ok: true }; await loadList(); await openThread(open.id); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'The conversation could not be updated.', ok: false }; renderMain(); }
    finally { busy = false; }
  }
  async function create() {
    const maker = $<HTMLSelectElement>(main, '[data-maker]')?.value ?? '', subject = $<HTMLInputElement>(main, '[data-subject]')?.value.trim() ?? '', text = $<HTMLTextAreaElement>(main, '[data-body]')?.value.trim() ?? '';
    if (busy) return;
    const problem = !maker ? 'Choose a maker.' : subject.length < 2 ? 'Add a short subject.' : !text ? 'Write your message.' : '';
    if (problem) { flash = { text: problem, ok: false }; renderMain(); return; }
    busy = true;
    try {
      const r = await liveApi<{ threadId: string }>(await token(), '/admin/maker-messages', { method: 'POST', body: { makerId: maker, subject, body: text } });
      composing = false; flash = null; filter = 'open'; await loadList(); await openThread(r.threadId);
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'The message could not be sent.', ok: false }; renderMain(); }
    finally { busy = false; }
  }
  $<HTMLElement>(content, '[data-new]')?.addEventListener('click', async e => {
    e.preventDefault(); composing = true; flash = null;
    if (!makers.length) {
      try { makers = (await liveApi<{ makers: { id: string; brand: string }[] }>(await token(), '/admin/makers/directory')).makers.sort((a, b) => a.brand.localeCompare(b.brand)); }
      catch { /* the list stays empty; the form says so */ }
    }
    renderList(); renderMain();
  });
  $$<HTMLElement>(content, '[data-f]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); filter = a.getAttribute('data-f') as typeof filter; renderList(); }));

  const timer = window.setInterval(() => {
    if (document.hidden || busy || composing) return;
    const draft = $<HTMLTextAreaElement>(main, '[data-reply]')?.value ?? '';
    void loadList().then(() => { const t = threads.find(x => x.id === open?.id); if (open && t && t.unread) void openThread(open.id, draft); }).catch(() => {});
  }, 20_000);
  ctx.cleanups.push(() => window.clearInterval(timer));

  list.innerHTML = '<p class="muted">Loading…</p>';
  void (async () => {
    try {
      if (!(await token())) { main.innerHTML = '<p class="muted">Sign in with your Baksa operator account.</p>'; list.innerHTML = ''; return; }
      await loadList();
      const first = threads.find(t => t.unread) ?? threads.find(t => t.status === 'open');
      if (first) await openThread(first.id); else renderMain();
    } catch (e) { main.innerHTML = `<p class="muted" data-testid="text-admin-messages-error">${esc(e instanceof Error ? e.message : 'Maker messages could not be loaded.')}</p>`; list.innerHTML = ''; }
  })();
}
