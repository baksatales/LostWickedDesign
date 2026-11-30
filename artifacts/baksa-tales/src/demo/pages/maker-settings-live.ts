/**
 * Maker Settings on real data (roadmap M.7, script 026). Business details are
 * read-only; pickup, dispatch time and holiday mode are saved to the shop; bank
 * details go to the Baksa team only. The maker never sees their full account
 * number again: only the last 4 digits, and the full number is wiped once the
 * team sets up the Razorpay payout account.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';

interface Settings {
  business: { brand: string; contactName: string; city: string; state: string; gstRegistered: boolean; gstin: string; published: boolean; email: string };
  pickup: { address: string; days: string; dispatchDays: number | null };
  holiday: { from: string | null; until: string | null; message: string; takeOrders: boolean; pausedNow: boolean };
  payout: { accountReady: boolean; details: { holder: string; last4: string; ifsc: string; panLast4: string; submittedAt: string } | null };
}
type Section = 'business' | 'paid' | 'gst' | 'pickup' | 'holiday';
const SECTIONS: [Section, string][] = [['holiday', 'Holiday mode'], ['business', 'Business details'], ['paid', 'Getting paid'], ['gst', 'GST and documents'], ['pickup', 'Pickup and delivery']];
const DAY_OPTIONS = ['Mon to Sat', 'Mon to Fri', 'Every day', 'Weekends only'];

const INPUT = 'flex:1;min-width:0;border:0;outline:0;font:inherit;background:transparent';
export const longDate = (d: string | null) => d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function hydrateMakerSettingsLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $(root, '.content');
  const grid = content ? $<HTMLElement>(content, '.grid') : null;
  const nav = grid?.children[0] as HTMLElement | undefined, main = grid?.children[1] as HTMLElement | undefined;
  if (!content || !grid || !nav || !main) return;
  $$(content, '.sample').forEach(el => el.remove());
  tid(main, 'maker-settings');

  let s: Settings | null = null;
  let flash: Partial<Record<Section, { text: string; ok: boolean }>> = {};
  let busy = false;
  let holidayOn = false;
  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };

  const row = (k: string, v: string, id = '') => `<div class="row" style="justify-content:space-between;font-size:13.5px;margin-bottom:9px;gap:12px"><span class="muted">${k}</span><span style="font-weight:400;text-align:right"${id ? ` data-testid="${id}"` : ''}>${v}</span></div>`;
  const note = (sec: Section) => { const f = flash[sec]; return f ? `<div class="note ${f.ok ? 's' : 'b'}" data-testid="text-settings-${sec}-flash" style="margin:12px 0"><div>${esc(f.text)}</div></div>` : ''; };
  const input = (f: string, label: string, value: string, opts: { ph?: string; help?: string; type?: string; max?: number; mode?: string; auto?: string } = {}) =>
    `<div class="fl"><label>${label}</label><div class="in"><input data-f="${f}" data-testid="input-settings-${f}" type="${opts.type ?? 'text'}" value="${esc(value)}" maxlength="${opts.max ?? 120}"${opts.mode ? ` inputmode="${opts.mode}"` : ''} autocomplete="${opts.auto ?? 'off'}" placeholder="${esc(opts.ph ?? '')}" style="${INPUT}"></div>${opts.help ? `<span class="help">${opts.help}</span>` : ''}</div>`;
  const toggle = (f: string, on: boolean) => `<button type="button" class="tg${on ? ' on' : ''}" data-toggle="${f}" data-testid="toggle-settings-${f}" role="switch" aria-checked="${on}" style="border:0;padding:0;cursor:pointer;min-width:0;min-height:0"></button>`;

  function business(b: Settings['business']) {
    return `<div class="card" id="set-business"><h3>Business details</h3><div style="height:14px"></div>
      ${row('Shop name', esc(b.brand), 'text-settings-brand')}${row('Contact', esc(b.contactName || '—'))}${row('Sign-in email', esc(b.email || '—'))}
      ${row('Based in', esc([b.city, b.state].filter(Boolean).join(', ') || '—'))}
      ${row('Shop', b.published ? '<span class="pill t-ok">Live</span>' : '<span class="pill">Not live yet</span>')}
      <p class="xs muted" style="margin-top:10px">To change these, <a class="lnk" data-route="/maker/messages" href="#">message the Baksa team</a>.</p></div>`;
  }

  function paid(p: Settings['payout']) {
    const d = p.details;
    const status = p.accountReady ? '<span class="pill t-ok">Ready</span>' : d ? '<span class="pill">Waiting for set-up</span>' : '<span class="pill">Not added</span>';
    const summary = d ? `${row('Paid to', `Bank account ending ${esc(d.last4)}`, 'text-settings-last4')}${row('Name on account', esc(d.holder))}${row('IFSC', esc(d.ifsc))}` : '';
    const intro = d
      ? (p.accountReady ? 'Your payouts are set up. Money from each delivered order is sent to this account.' : 'The Baksa team is setting up your payouts with these details. We’ll let you know when it’s done.')
      : 'Add the bank account your earnings should go to. Only the Baksa team can see these details, and we delete the full number once your payouts are set up.';
    return `<div class="card" id="set-paid"><div class="row" style="justify-content:space-between"><h3>Getting paid</h3>${status}</div>
      <p class="sm muted" style="margin:6px 0 14px">${intro}</p>${summary}
      <details data-testid="settings-bank-form"${d ? '' : ' open'} style="margin-top:${d ? 10 : 0}px"><summary class="lnk" style="cursor:pointer;font-size:13.5px;margin-bottom:12px">${d ? 'Change bank account' : 'Add bank details'}</summary>
        ${input('holder', 'Name on the account', '', { ph: 'As printed on your passbook or cheque', auto: 'name' })}
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 16px">
          ${input('account', 'Account number', '', { mode: 'numeric', max: 22, type: 'password' })}${input('confirm', 'Type it again', '', { mode: 'numeric', max: 22 })}</div>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 16px">
          ${input('ifsc', 'IFSC code', '', { ph: 'HDFC0001234', max: 11, help: 'On your cheque book or bank app.' })}${input('pan', 'PAN (optional)', '', { ph: 'ABCDE1234F', max: 10, help: 'Helps with TCS. We keep only the last 4.' })}</div>
        <p class="xs muted" style="margin:0 0 12px">${d ? 'Changing your account pauses payouts until the Baksa team sets up the new one.' : 'Check the numbers carefully: money sent to a wrong account is hard to get back.'}</p>
        ${flash.paid && !flash.paid.ok ? note('paid') : ''}<a class="btn p s" href="#" data-act="bank" data-testid="button-settings-bank">Send to the Baksa team</a></details>
      ${flash.paid?.ok ? note('paid') : ''}</div>`;
  }

  function gst(b: Settings['business'], p: Settings['payout']) {
    return `<div class="card" id="set-gst"><h3>GST and documents</h3><div style="height:14px"></div>
      ${row('GST', b.gstRegistered ? '<span class="pill t-ok">Registered</span>' : 'Not registered')}
      ${b.gstRegistered ? row('GSTIN', esc(b.gstin || '—'), 'text-settings-gstin') : ''}
      ${row('State', esc(b.state || '—'))}${row('PAN', p.details?.panLast4 ? `••••••${esc(p.details.panLast4)}` : '—')}
      <p class="xs muted" style="margin-top:10px">${b.gstRegistered ? 'GST is added to your prices on the invoice.' : 'You aren’t charged GST on your sales.'} To change your GST details, message the Baksa team.</p></div>`;
  }

  function pickup(p: Settings['pickup']) {
    const days = DAY_OPTIONS.includes(p.days) || !p.days ? DAY_OPTIONS : [p.days, ...DAY_OPTIONS];
    return `<div class="card" id="set-pickup"><h3>Pickup and delivery</h3><div style="height:14px"></div>
      <div class="fl"><label>Pickup address</label><div class="in ta"><textarea data-f="pickupAddress" data-testid="input-settings-pickupAddress" rows="3" maxlength="500" placeholder="Where the courier collects parcels: house, street, area, city, pincode" style="${INPUT};resize:vertical">${esc(p.address)}</textarea></div></div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 16px">
        <div class="fl"><label>Usual dispatch time</label><div class="in"><input data-f="dispatchDays" data-testid="input-settings-dispatchDays" inputmode="numeric" maxlength="2" value="${p.dispatchDays ?? ''}" placeholder="3" style="${INPUT}"><span class="muted">days</span></div><span class="help">Used as the starting point for new products.</span></div>
        <div class="fl"><label>Pickup days</label><div class="in"><select data-f="pickupDays" data-testid="input-settings-pickupDays" style="${INPUT};appearance:auto">
          ${days.map(d => `<option${d === (p.days || 'Mon to Sat') ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select></div></div></div>
      ${note('pickup')}<a class="btn p s" href="#" data-act="pickup" data-testid="button-settings-pickup">Save</a></div>`;
  }

  function holiday(h: Settings['holiday'], brand: string) {
    const back = h.until ? longDate(h.until) : '[date]';
    const status = h.pausedNow ? `<div class="note b" data-testid="text-settings-paused" style="margin-top:14px"><div><b style="font-weight:500">Your shop is paused.</b> Customers can order again after ${esc(longDate(h.until))}.</div></div>`
      : h.from && h.until ? `<div class="note l" style="margin-top:14px"><div>${h.takeOrders ? 'Your break is planned' : 'Your shop pauses'} from ${esc(longDate(h.from))} to ${esc(longDate(h.until))}.</div></div>` : '';
    return `<div class="card" id="set-holiday" style="background:#EEEAF3;border-color:#E2DCEB"><div class="row"><div style="flex:1"><h3>Holiday mode</h3><p class="sm muted" style="margin-top:4px">Going away, or busy with a big order? Pause your shop without losing anything.</p></div>${toggle('holiday', holidayOn)}</div>
      ${status}<div data-testid="settings-holiday-fields"${holidayOn ? '' : ' hidden'}>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 16px;margin-top:18px">
        ${input('holidayFrom', 'From', h.from ?? '', { type: 'date' }).replace('type="date"', `type="date" min="${today()}"`)}${input('holidayUntil', 'Last day away', h.until ?? '', { type: 'date' }).replace('type="date"', `type="date" min="${today()}"`)}</div>
      ${input('holidayMessage', 'What customers see', h.message, { max: 200, ph: `${brand} is taking a little break. Back after ${back}.`, help: 'Shown on your page and products. Leave it empty to use the line above.' })}
      <div class="row" style="justify-content:space-between;padding:11px 0;border-bottom:1px solid #E2DCEB;gap:12px"><div><div style="font-size:13.5px;font-weight:400">Let people order anyway, and ship when I’m back</div><div class="xs muted" style="margin-top:2px">Off means nobody can buy from you during these dates.</div></div>${toggle('takeOrders', h.takeOrders)}</div></div>
      ${note('holiday')}<a class="btn p s" href="#" data-act="holiday" data-testid="button-settings-holiday" style="margin-top:14px">Save</a></div>`;
  }

  function render() {
    if (!s) return;
    main!.innerHTML = `${holiday(s.holiday, s.business.brand)}${business(s.business)}<div class="grid g2" style="align-items:start">${paid(s.payout)}${gst(s.business, s.payout)}</div>${pickup(s.pickup)}`;
    wire();
  }

  function renderNav() {
    nav!.innerHTML = SECTIONS.map(([k, label], i) => `<a href="#set-${k}" data-nav="${k}" style="display:block;padding:10px 14px;border-radius:10px;font-size:13.5px;font-weight:${i ? 400 : 500};${i ? '' : 'background:#F8ECE7;color:#752F43'}">${label}</a>`).join('');
    $$<HTMLAnchorElement>(nav!, '[data-nav]').forEach(a => a.addEventListener('click', e => {
      e.preventDefault();
      $$<HTMLAnchorElement>(nav!, '[data-nav]').forEach(x => { x.style.background = ''; x.style.color = ''; x.style.fontWeight = '400'; });
      a.style.background = '#F8ECE7'; a.style.color = '#752F43'; a.style.fontWeight = '500';
      root.querySelector(`#set-${a.getAttribute('data-nav')}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }

  const val = (f: string) => ($<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(main!, `[data-f="${f}"]`)?.value ?? '').trim();
  const on = (f: string) => $<HTMLElement>(main!, `[data-toggle="${f}"]`)?.classList.contains('on') ?? false;

  async function send(sec: Section, path: string, method: string, body: unknown, after: (r: { message: string }) => void) {
    if (busy) return;
    busy = true;
    const btn = $<HTMLElement>(main!, `[data-act="${sec === 'paid' ? 'bank' : sec}"]`);
    if (btn) { btn.textContent = 'Saving…'; btn.style.pointerEvents = 'none'; }
    try { const r = await liveApi<{ message: string }>(await auth(), path, { method, body }); after(r); flash = { [sec]: { text: r.message, ok: true } }; }
    catch (e) { flash = { [sec]: { text: e instanceof Error ? e.message : 'That could not be saved. Please try again.', ok: false } }; keepForm(sec); }
    finally { busy = false; }
    await reload(sec);
  }
  // On a refused save, keep what the maker typed (except bank numbers, which we never keep around).
  let kept: Record<string, string> | null = null;
  function keepForm(sec: Section) {
    if (sec === 'paid') { kept = { holder: val('holder'), ifsc: val('ifsc') }; return; }
    kept = Object.fromEntries($$<HTMLInputElement>(main!, '[data-f]').map(el => [el.getAttribute('data-f')!, el.value]));
    kept.__takeOrders = String(on('takeOrders'));
  }

  function savePickup() {
    const days = val('dispatchDays');
    if (days && (!/^\d{1,2}$/.test(days) || Number(days) < 1 || Number(days) > 60)) { flash = { pickup: { text: 'Dispatch time: a number of days from 1 to 60.', ok: false } }; keepForm('pickup'); render(); restore(); return; }
    void send('pickup', '/maker/settings', 'PUT', { ...holidayBody(true), pickupAddress: val('pickupAddress'), pickupDays: val('pickupDays'), dispatchDays: days ? Number(days) : null }, () => {});
  }
  // The server saves every setting together, so each save sends the current holiday state too.
  function holidayBody(saved: boolean) {
    const h = s!.holiday;
    if (saved) return { holidayFrom: h.from, holidayUntil: h.until, holidayMessage: h.message, holidayTakeOrders: h.takeOrders };
    return holidayOn ? { holidayFrom: val('holidayFrom') || null, holidayUntil: val('holidayUntil') || null, holidayMessage: val('holidayMessage'), holidayTakeOrders: on('takeOrders') }
      : { holidayFrom: null, holidayUntil: null, holidayMessage: '', holidayTakeOrders: false };
  }
  function saveHoliday() {
    const b = holidayBody(false);
    if (holidayOn && (!b.holidayFrom || !b.holidayUntil)) { flash = { holiday: { text: 'Choose both dates: your first and last day away.', ok: false } }; keepForm('holiday'); render(); restore(); return; }
    if (holidayOn && b.holidayUntil! < b.holidayFrom!) { flash = { holiday: { text: '“Last day away” can’t be before “From”.', ok: false } }; keepForm('holiday'); render(); restore(); return; }
    const p = s!.pickup;
    void send('holiday', '/maker/settings', 'PUT', { ...b, pickupAddress: p.address, pickupDays: p.days, dispatchDays: p.dispatchDays }, r => { r.message = holidayOn ? (b.holidayTakeOrders ? 'Saved. Customers will see that you’re away, and can still order.' : 'Saved. Your shop pauses on these dates.') : 'Saved. Holiday mode is off.'; });
  }
  function saveBank() {
    const account = val('account').replace(/\s/g, ''), confirm = val('confirm').replace(/\s/g, '');
    const ifsc = val('ifsc').toUpperCase(), pan = val('pan').toUpperCase(), holder = val('holder');
    const problem = !holder ? 'Add the name on the account.'
      : !/^\d{9,18}$/.test(account) ? 'Account number: 9 to 18 digits.'
      : account !== confirm ? 'The two account numbers don’t match.'
      : !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) ? 'IFSC: 11 characters, like HDFC0001234.'
      : pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) ? 'PAN: 10 characters, like ABCDE1234F.' : '';
    if (problem) { flash = { paid: { text: problem, ok: false } }; keepForm('paid'); render(); restore(); openBank(); return; }
    void send('paid', '/maker/settings/payout', 'POST', { holder, accountNumber: account, confirmAccountNumber: confirm, ifsc, pan }, () => {});
  }
  const openBank = () => { const d = $<HTMLDetailsElement>(main!, '[data-testid="settings-bank-form"]'); if (d) d.open = true; };
  function restore() {
    if (!kept) return;
    for (const [f, v] of Object.entries(kept)) { const el = $<HTMLInputElement>(main!, `[data-f="${f}"]`); if (el) el.value = v; }
    if (kept.__takeOrders !== undefined) { const t = $<HTMLElement>(main!, '[data-toggle="takeOrders"]'); t?.classList.toggle('on', kept.__takeOrders === 'true'); }
    if ('holder' in kept && !('pickupAddress' in kept)) openBank();
    kept = null;
  }

  function wire() {
    $$<HTMLElement>(main!, '[data-toggle]').forEach(t => t.addEventListener('click', () => {
      t.classList.toggle('on'); t.setAttribute('aria-checked', String(t.classList.contains('on')));
      if (t.getAttribute('data-toggle') === 'holiday') { holidayOn = t.classList.contains('on'); const f = $<HTMLElement>(main!, '[data-testid="settings-holiday-fields"]'); if (f) f.hidden = !holidayOn; }
    }));
    const acts: Record<string, () => void> = { pickup: savePickup, holiday: saveHoliday, bank: saveBank };
    $$<HTMLElement>(main!, '[data-act]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); acts[a.getAttribute('data-act')!]?.(); }));
    $<HTMLInputElement>(main!, '[data-f="holidayFrom"]')?.addEventListener('change', e => { const u = $<HTMLInputElement>(main!, '[data-f="holidayUntil"]'); if (u) u.min = (e.target as HTMLInputElement).value || today(); });
  }

  async function reload(sec?: Section) {
    try {
      const t = await auth();
      if (!t) { main!.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
      s = await liveApi<Settings>(t, '/maker/settings');
      // A break that has ended is over: clear it so it doesn't block other saves.
      if (s.holiday.until && s.holiday.until < today()) s.holiday = { ...s.holiday, from: null, until: null, message: '', takeOrders: false, pausedNow: false };
      holidayOn = !!(s.holiday.from && s.holiday.until);
      render(); restore();
      if (sec === 'paid' && flash.paid && !flash.paid.ok) openBank();
      if (sec) root.querySelector(`#set-${sec}`)?.scrollIntoView({ block: 'nearest' });
    } catch (e) { main!.innerHTML = `<div class="card"><p class="muted" data-testid="text-settings-error">${esc(e instanceof Error ? e.message : 'Your settings could not be loaded.')}</p></div>`; }
  }
  renderNav();
  main.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  void reload();
}
