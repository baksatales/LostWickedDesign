/**
 * Vendor applications on real data (roadmap A.5). Fills the approved
 * AdminVendorApplications board from /api/admin/applications: New, Talking,
 * Approved and Not now. The detail panel shows everything the applicant sent,
 * and Approve gives their account the maker portal with an unpublished shop
 * (baksa_review_application → approve_application).
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';

export interface Application {
  id: string; status: 'pending' | 'call' | 'approved' | 'declined'; createdAt: string;
  brand: string; contactName: string; phone: string; craft: string; about: string; city: string; state: string;
  link: string; priceRange: string; applicantType: string; gstRegistered: boolean; gstin: string;
  adminNote: string; makerId: string | null; email: string; verified: boolean;
}
const COLUMNS: [string, Application['status']][] = [['New', 'pending'], ['Talking', 'call'], ['Approved', 'approved'], ['Not now', 'declined']];
const TYPE: Record<string, string> = { artisan: 'Artisan or craft family', olive_green: 'Olive Green Entrepreneur', women_led: 'Women-led business', ngo: 'NGO or collective', other: 'Something else' };

export function ago(iso: string, now = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 14 ? `${days} days ago` : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function hydrateAdminApplicationsLive(ctx: Ctx) {
  const { root } = ctx;
  const board = $(root, '.grid.g5');
  const detail = board?.nextElementSibling as HTMLElement | null;
  if (!board || !detail) return;
  $$(root, '.sample').forEach(el => el.remove());
  const columns = $$<HTMLElement>(board, ':scope > .kb');
  // "Samples in" has no stored state yet: hide it rather than show a column that can't be used.
  columns.forEach(c => { if (/samples in/i.test($(c, '.row b')?.textContent ?? '')) c.style.display = 'none'; });
  board.style.gridTemplateColumns = 'repeat(4, 1fr)';
  const live = columns.filter(c => c.style.display !== 'none');
  $$<HTMLAnchorElement>(root, '.ph .btn').forEach(b => {
    if (/edit application form/i.test(b.textContent ?? '')) b.style.display = 'none';
    if (/share apply link/i.test(b.textContent ?? '')) {
      tid(b, 'button-share-apply-link');
      b.addEventListener('click', async e => {
        e.preventDefault();
        const url = `${window.location.origin}/sell`;
        try { await navigator.clipboard.writeText(url); b.lastChild!.textContent = 'Link copied'; } catch { window.prompt('Copy this link', url); }
      });
    }
  });
  tid(board, 'admin-applications-board'); tid(detail, 'admin-application-detail');

  let token = '';
  let apps: Application[] = [];
  let open: string | null = null;
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;
  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return (token = data.session?.access_token ?? '');
  };

  function renderBoard() {
    COLUMNS.forEach(([, status], i) => {
      const col = live[i]; if (!col) return;
      const list = apps.filter(a => a.status === status);
      const head = $(col, '.row'); const count = head ? $(head, '.xs') : null;
      if (count) count.textContent = String(list.length);
      tid(col, `column-applications-${status}`);
      $$(col, ':scope > .kc, :scope > .kc-none').forEach(k => k.remove());
      col.insertAdjacentHTML('beforeend', list.length ? list.map(a => `<div class="kc" data-app="${esc(a.id)}" data-testid="card-application-${esc(a.id)}"
          style="cursor:pointer;${a.id === open ? 'border-color:#C98EA0;box-shadow:0 0 0 3px #F8ECE7' : ''}">
          <div style="font-size:13.5px;font-weight:500">${esc(a.brand)}</div>
          <div class="xs muted" style="margin-top:3px">${esc(a.city)} · ${esc(a.craft)}</div>
          <div class="xs" style="margin-top:9px;color:#752F43">${a.status === 'approved' ? 'Approved' : a.status === 'declined' ? 'Not now' : `Applied ${ago(a.createdAt)}`}${a.verified ? '' : ' · email not confirmed'}</div></div>`).join('')
        : '<div class="xs muted kc-none" style="padding:6px 4px">None</div>');
    });
    $$<HTMLElement>(board!, '[data-app]').forEach(k => k.addEventListener('click', () => { open = k.getAttribute('data-app'); flash = null; render(); }));
  }

  function section(title: string, body: string) {
    return `<div style="margin-top:16px"><div class="cap" style="margin-bottom:6px">${title}</div><p style="font-size:14px;line-height:1.6">${body}</p></div>`;
  }
  function renderDetail() {
    const a = apps.find(x => x.id === open);
    if (!a) { detail!.innerHTML = `<p class="muted" data-testid="text-applications-empty" style="text-align:center;padding:12px">${apps.length ? 'Choose an application to read it.' : 'No applications yet. Share the apply link with makers you meet.'}</p>`; return; }
    const closed = a.status === 'approved' || a.status === 'declined';
    const link = a.link ? `<a class="lnk" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">${esc(a.link.replace(/^https:\/\/(www\.)?/, ''))}</a>` : 'Not given';
    const msg = flash ? `<div class="xs" data-testid="text-application-flash" style="margin-top:12px;padding:10px 12px;border-radius:10px;background:${flash.ok ? '#F1F7F4' : '#FBECEC'};color:${flash.ok ? '#2C4640' : '#8A2D2D'}">${esc(flash.text)}</div>` : '';
    const actions = closed
      ? `<p class="sm" style="margin-top:16px">${a.status === 'approved' ? 'Approved. Their shop is in <a class="lnk" href="/admin/makers" data-go="/admin/makers">Makers</a>; publish it there when their products are ready.' : 'Marked Not now.'}</p>`
      : `<div class="row wrap" style="gap:8px;margin-top:16px">
          <button type="button" class="btn g s" data-decide="declined" data-testid="button-application-decline">Not now</button>
          ${a.status === 'pending' ? '<button type="button" class="btn s" data-decide="call" data-testid="button-application-talking">Talking</button>' : ''}
          <button type="button" class="btn p s" data-decide="approved" data-testid="button-application-approve">Approve</button></div>
        <p class="xs muted" style="margin-top:10px">Approving opens the maker portal for their account (${esc(a.email || 'their sign-in email')}). Their shop stays hidden until you publish it in Makers.</p>
        ${a.verified ? '' : '<p class="xs" style="margin-top:6px;color:#9A2C4C">They haven’t confirmed their email address yet, so approval will wait until they do.</p>'}`;
    detail!.innerHTML = `<div class="grid" style="grid-template-columns:1.2fr 1fr;gap:28px"><div>
        <span class="eb">Application · applied ${esc(ago(a.createdAt))}</span><h2 style="margin-top:8px">${esc(a.brand)}</h2>
        <p class="sm muted" style="margin-top:4px">${esc(a.city)}, ${esc(a.state)}${a.applicantType ? ` · ${esc(TYPE[a.applicantType] ?? a.applicantType)}` : ''}</p>
        ${section('What do you make?', esc(a.about || a.craft))}
        ${section('Who is applying', `${esc(a.contactName)} · WhatsApp <a class="lnk" href="https://wa.me/91${esc(a.phone)}" target="_blank" rel="noopener noreferrer">+91 ${esc(a.phone)}</a><br>${esc(a.email || 'No sign-in email')}${a.verified ? ' · confirmed' : ' · not confirmed yet'}`)}
        ${section('Price range', esc(a.priceRange || 'Not given'))}
        ${section('Instagram or website', link)}
        ${section('GST registered?', a.gstRegistered ? `Yes · ${esc(a.gstin)} (to verify)` : 'No')}
      </div><div>
        <div class="cap" style="margin-bottom:8px">Internal note</div>
        <textarea data-field="note" data-testid="input-application-note" maxlength="1000" rows="4" ${closed ? 'disabled' : ''} placeholder="Only the Baksa team sees this."
          style="width:100%;box-sizing:border-box;border:1px solid #E3D6C9;border-radius:10px;background:#fff;padding:10px 14px;font:inherit;font-size:14px;resize:vertical">${esc(a.adminNote)}</textarea>
        ${msg}${actions}</div></div>`;
    $$<HTMLButtonElement>(detail!, '[data-decide]').forEach(b => b.addEventListener('click', () => void decide(a, b)));
    $$<HTMLAnchorElement>(detail!, '[data-go]').forEach(l => l.addEventListener('click', e => { e.preventDefault(); ctx.navigate(l.getAttribute('data-go')!); }));
  }

  async function decide(a: Application, b: HTMLButtonElement) {
    if (busy) return;
    const decision = b.getAttribute('data-decide')!;
    const note = $<HTMLTextAreaElement>(detail!, '[data-field="note"]')?.value.trim() ?? '';
    busy = true; b.disabled = true; b.textContent = 'Saving…';
    try {
      const r = await liveApi<{ message: string }>(await auth(), `/admin/applications/${a.id}`, { method: 'PATCH', body: { decision, note } });
      flash = { text: r.message, ok: true };
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'The application could not be updated.', ok: false }; }
    busy = false;
    await load();
  }

  function render() { renderBoard(); renderDetail(); }

  async function load() {
    try {
      if (!(await auth())) { detail!.innerHTML = '<p class="muted">Sign in with your Baksa operator account to see applications.</p>'; return; }
      apps = (await liveApi<{ applications: Application[] }>(token, '/admin/applications')).applications;
      if (!open || !apps.some(a => a.id === open)) open = (apps.find(a => a.status === 'pending') ?? apps[0])?.id ?? null;
      render();
    } catch (e) { detail!.innerHTML = `<p class="muted" data-testid="text-applications-error">${esc(e instanceof Error ? e.message : 'Applications could not be loaded.')}</p>`; }
  }
  live.forEach(c => $$(c, ':scope > .kc').forEach(k => k.remove()));
  detail.innerHTML = '<p class="muted" style="text-align:center;padding:12px">Loading applications…</p>';
  void load();
}
