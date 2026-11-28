/**
 * Admin Orders on real data (roadmap A.1). Fills the approved AdminOrders
 * template from /api/admin/orders and runs fulfilment through
 * /api/admin/orders/:id (baksa_fulfil_order: paid orders only, fixed steps,
 * audit events). "Delivered" starts the return window before the maker payout.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR } from '../store';
import { liveApi, supabaseClient } from '../live-api';

interface AdminOrder {
  id: string; ref: string; status: string; createdAt: string; paymentStatus: string; checkoutRef: string;
  productName: string; productSlug: string; quantity: number; totalPaise: number; maker: string;
  deliveryName: string; deliveryCity: string; deliveryAddress: string; deliveryPhone: string; giftNote: string;
  trackingNumber: string; carrier: string; issueNote: string; deliveredOn: string | null;
  payout: string; payoutPaise: number | null; events: { status: string; note: string | null; at: string }[];
}
const STATUS: Record<string, [string, string]> = {
  new: ['New', 't-new'], packed: ['Packed', 't-wait'], dispatched: ['On the way', 't-wait'], delivered: ['Delivered', 't-ok'],
  delayed: ['Delayed', 't-hot'], problem: ['Problem', 't-hot'], refunded: ['Refunded', 't-off'],
};
const TABS: Record<string, (o: AdminOrder) => boolean> = {
  'all': () => true,
  'needs action': o => o.paymentStatus === 'paid' && ['new', 'delayed', 'problem'].includes(o.status),
  'new': o => o.status === 'new', 'packed': o => o.status === 'packed', 'on the way': o => o.status === 'dispatched',
  'delivered': o => o.status === 'delivered', 'returns': o => o.status === 'refunded' || o.paymentStatus === 'refunded',
  'corporate': () => false,
};
const PAYMENT: Record<string, string> = { paid: 'Paid', pending: 'Awaiting payment', failed: 'Not paid', refunded: 'Refunded', cod_pending: 'Cash on delivery' };
const PAYOUT: Record<string, string> = { none: '', pending: 'Payout waiting to send', held: 'Payout held until return window ends',
  released: 'Payout released', reversed: 'Payout pulled back', manual: 'Payout needs maker account', skipped: 'No payout' };
const day = (iso: string) => {
  const d = new Date(iso), today = new Date();
  return d.toDateString() === today.toDateString() ? 'Today' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
function nextStep(o: AdminOrder): string {
  if (o.paymentStatus !== 'paid') return o.paymentStatus === 'pending' ? 'Waiting for payment' : 'Not paid, nothing to do';
  return ({ new: 'Pack it', packed: 'Add courier and dispatch', dispatched: o.trackingNumber ? `${o.carrier} ${o.trackingNumber}` : 'On the way',
    delivered: PAYOUT[o.payout] || 'Delivered', delayed: 'Pack when ready', problem: o.issueNote || 'Sort the problem', refunded: 'Refunded' } as Record<string, string>)[o.status] ?? '';
}

export function hydrateAdminOrdersLive(ctx: Ctx) {
  const { root } = ctx;
  const tbody = $(root, 'main table tbody, .content table tbody');
  if (!tbody) return;
  $$(root, '.sample').forEach(el => el.remove());
  // Not built yet: hide rather than show buttons that do nothing.
  $$<HTMLAnchorElement>(root, '.ph .btn, .btn').filter(b => /create manual order|nudge selected/i.test(b.textContent ?? '')).forEach(b => { b.style.display = 'none'; });
  $$<HTMLElement>(root, '.xs.muted').filter(el => /^\s*Bulk:\s*$/.test(el.textContent ?? '')).forEach(el => { el.style.display = 'none'; });
  $$<HTMLElement>(root, '.chips .chip').forEach(c => { if (!/gift orders|payment: any/i.test(c.textContent ?? '')) c.style.display = 'none'; });
  const tabs = $$<HTMLAnchorElement>(root, '.tabs a');
  const exportBtn = $$<HTMLAnchorElement>(root, '.btn').find(b => /export csv/i.test(b.textContent ?? ''));
  const giftChip = $$<HTMLElement>(root, '.chips .chip').find(c => /gift orders/i.test(c.textContent ?? ''));
  const payChip = $$<HTMLElement>(root, '.chips .chip').find(c => /payment: any/i.test(c.textContent ?? ''));
  if (payChip) { payChip.textContent = 'Paid only'; payChip.classList.add('on'); }
  tid(tbody, 'admin-orders-body');

  let token = '';
  let orders: AdminOrder[] = [];
  let tab = 'needs action';
  let giftOnly = false, paidOnly = true;
  let open: string | null = null;
  let flash: { id: string; text: string } | null = null;
  // An order just acted on stays in view (with its message) until the tab changes.
  let keep: string | null = null;

  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    token = data.session?.access_token ?? '';
    return token;
  };
  const filtered = (o: AdminOrder) => (!giftOnly || !!o.giftNote) && (!paidOnly || o.paymentStatus !== 'pending' && o.paymentStatus !== 'failed');
  const visible = () => orders.filter(o => o.id === keep || (TABS[tab] ?? TABS.all)(o) && filtered(o));

  function message(text: string) {
    tbody!.innerHTML = `<tr><td colspan="7" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-orders-message">${esc(text)}</td></tr>`;
  }

  function actions(o: AdminOrder): string {
    if (o.paymentStatus !== 'paid') return '<p class="sm muted" style="margin:0">Only paid orders can be fulfilled.</p>';
    const btn = (status: string, label: string, primary = false) =>
      `<button type="button" class="btn ${primary ? 'p' : 'g'} s" data-step="${status}" data-id="${esc(o.id)}" data-testid="button-${status}-${esc(o.ref)}">${label}</button>`;
    const input = (name: string, ph: string) =>
      `<input data-field="${name}" data-testid="input-${name}-${esc(o.ref)}" placeholder="${ph}" style="height:34px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;font-size:13px;min-width:150px">`;
    const parts: string[] = [];
    if (o.status === 'new' || o.status === 'delayed') parts.push(btn('packed', 'Mark packed', true));
    if (o.status === 'packed') parts.push(input('carrier', 'Courier (e.g. Delhivery)'), input('tracking', 'Tracking number'), btn('dispatched', 'Mark dispatched', true));
    if (o.status === 'dispatched') parts.push(btn('delivered', 'Mark delivered', true));
    if (['new', 'packed'].includes(o.status)) parts.push(btn('delayed', 'Delayed'));
    if (['new', 'packed', 'dispatched', 'delayed'].includes(o.status)) parts.push(btn('problem', 'Problem'));
    const needsNote = ['new', 'packed', 'dispatched', 'delayed'].includes(o.status);
    return `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">${parts.join('')}</div>
      ${needsNote ? `<input data-field="note" data-testid="input-note-${esc(o.ref)}" placeholder="Note (needed for Delayed or Problem)" style="margin-top:8px;width:100%;box-sizing:border-box;height:34px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;font-size:13px">` : ''}`;
  }

  function render() {
    const list = visible();
    tabs.forEach(a => {
      const key = (a.childNodes[0]?.textContent ?? a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
      const count = a.querySelector('span'); if (count) count.textContent = String(orders.filter(o => filtered(o) && (TABS[key] ?? (() => false))(o)).length);
      a.classList.toggle('on', key === tab);
    });
    if (!list.length) { message(orders.length ? 'No orders in this view.' : 'No orders yet. Paid orders appear here as soon as a customer checks out.'); return; }
    tbody!.innerHTML = list.map(o => {
      const [label, cls] = STATUS[o.status] ?? [o.status, 't-off'];
      const row = `<tr data-order="${esc(o.id)}" data-testid="row-order-${esc(o.ref)}" style="cursor:pointer">
        <td><span class="ck"></span></td>
        <td><b style="font-weight:500;white-space:nowrap">#${esc(o.ref)}</b><span class="s2">${day(o.createdAt)}</span></td>
        <td>${esc(o.deliveryName || '—')}<span class="s2">${esc(o.deliveryCity)}</span></td>
        <td>${esc(o.productName)}${o.quantity > 1 ? ` ×${o.quantity}` : ''}<span class="s2">${esc(o.maker)}</span></td>
        <td><span style="white-space:nowrap">${formatINR(o.totalPaise)}</span><span class="s2">${esc(PAYMENT[o.paymentStatus] ?? o.paymentStatus)}</span></td>
        <td><span class="pill ${cls}"><i></i>${esc(label)}</span></td>
        <td><span class="sm">${esc(nextStep(o))}</span></td></tr>`;
      const msg = flash?.id === o.id ? `<tr><td></td><td colspan="6" style="padding:8px 0;color:#752F43;font-size:13.5px" data-testid="text-order-flash">${esc(flash.text)}</td></tr>` : '';
      const detail = open === o.id ? `<tr data-detail="${esc(o.id)}"><td></td><td colspan="6" style="padding:14px 0 18px;border-bottom:1px solid #F0E8DE">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;font-size:13.5px">
          <div><div class="xs muted">Deliver to</div><div>${esc(o.deliveryName)}<br>${esc(o.deliveryAddress)}<br>${esc(o.deliveryPhone)}</div>
            ${o.giftNote ? `<div class="xs muted" style="margin-top:10px">Gift note</div><div style="white-space:pre-wrap">${esc(o.giftNote)}</div>` : ''}</div>
          <div><div class="xs muted">Payment</div><div>${esc(PAYMENT[o.paymentStatus] ?? o.paymentStatus)} · checkout ${esc(o.checkoutRef)}</div>
            ${o.trackingNumber ? `<div class="xs muted" style="margin-top:10px">Courier</div><div>${esc(o.carrier)} · ${esc(o.trackingNumber)}</div>` : ''}
            ${PAYOUT[o.payout] ? `<div class="xs muted" style="margin-top:10px">Maker payout</div><div>${esc(PAYOUT[o.payout])}${o.payoutPaise != null ? ` · ${formatINR(o.payoutPaise)}` : ''}</div>` : ''}
            ${o.events.length ? `<div class="xs muted" style="margin-top:10px">History</div>${o.events.map(e => `<div>${esc(STATUS[e.status]?.[0] ?? e.status)} · ${new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}${e.note ? ` · ${esc(e.note)}` : ''}</div>`).join('')}` : ''}</div>
        </div><div style="margin-top:14px">${actions(o)}</div></td></tr>` : '';
      return row + msg + detail;
    }).join('');
    flash = null;
    wire();
  }

  function wire() {
    $$<HTMLTableRowElement>(tbody!, 'tr[data-order]').forEach(tr => tr.addEventListener('click', () => {
      const id = tr.getAttribute('data-order')!; open = open === id ? null : id; render();
    }));
    $$<HTMLButtonElement>(tbody!, 'button[data-step]').forEach(b => b.addEventListener('click', async e => {
      e.stopPropagation();
      const id = b.getAttribute('data-id')!, status = b.getAttribute('data-step')!;
      const detail = $(tbody!, `tr[data-detail="${id}"]`)!;
      const val = (f: string) => $<HTMLInputElement>(detail, `[data-field="${f}"]`)?.value.trim() ?? '';
      const local = status === 'dispatched' && (!val('carrier') || !val('tracking')) ? 'Add the courier and tracking number first.'
        : (status === 'delayed' || status === 'problem') && !val('note') ? 'Add a note explaining the delay or problem.' : '';
      if (local) { flash = { id, text: local }; render(); return; }
      b.disabled = true; keep = id;
      try {
        const r = await liveApi<{ message: string }>(await auth(), `/admin/orders/${id}`, { method: 'PATCH',
          body: { status, trackingNumber: val('tracking'), carrier: val('carrier'), note: val('note') } });
        flash = { id, text: r.message };
      } catch (err) { flash = { id, text: err instanceof Error ? err.message : 'The order could not be updated.' }; }
      await load();
    }));
  }

  async function load() {
    try {
      if (!(await auth())) { message('Sign in with your real Baksa operator account to see orders.'); return; }
      orders = (await liveApi<{ orders: AdminOrder[] }>(token, '/admin/orders')).orders;
      render();
    } catch (e) { message(e instanceof Error ? e.message : 'Orders could not be loaded.'); }
  }

  tabs.forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    tab = (a.childNodes[0]?.textContent ?? a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
    open = null; keep = null; render();
  }));
  giftChip?.addEventListener('click', () => { giftOnly = !giftOnly; giftChip.classList.toggle('on', giftOnly); render(); });
  payChip?.addEventListener('click', () => { paidOnly = !paidOnly; payChip.classList.toggle('on', paidOnly); payChip.textContent = paidOnly ? 'Paid only' : 'All payments'; render(); });
  exportBtn?.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Order', 'Date', 'Customer', 'City', 'Product', 'Qty', 'Maker', 'Total (₹)', 'Payment', 'Status', 'Courier', 'Tracking'];
    const rows = visible().map(o => [o.ref, o.createdAt.slice(0, 10), o.deliveryName, o.deliveryCity, o.productName, o.quantity, o.maker,
      (o.totalPaise / 100).toFixed(2), PAYMENT[o.paymentStatus] ?? o.paymentStatus, STATUS[o.status]?.[0] ?? o.status, o.carrier, o.trackingNumber].map(cell).join(','));
    const url = URL.createObjectURL(new Blob([[head.map(cell).join(','), ...rows].join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `baksa-orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  message('Loading orders…');
  void load();
}
