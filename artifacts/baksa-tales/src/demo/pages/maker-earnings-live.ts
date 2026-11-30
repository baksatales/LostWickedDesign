/**
 * Maker Earnings on real data (roadmap M.8, script 027). Each paid order with
 * its money split, what is on its way (and from when), what has been paid,
 * and a statement to download. Payouts are sent through Razorpay Route once an
 * order is delivered and its return window has passed.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

type Stage = 'progress' | 'window' | 'due' | 'paid' | 'refunded';
interface Split { sale: number; gst: number; commission: number; commissionGst: number; tcs: number; paymentFee: number; payout: number }
interface Line { id: string; ref: string; createdAt: string; productName: string; quantity: number; orderStatus: string; deliveredOn: string | null; payoutAfter: string | null; releasedAt: string | null; stage: Stage; split: Split }
interface Earnings { rates: { commissionPct: number; commissionGstPct: number; tcsPct: number; paymentFeePct: number; returnWindowDays: number }; gstRegistered: boolean; accountReady: boolean; orders: Line[] }

const day = (d: string | Date, year = false) => new Date(typeof d === 'string' && d.length === 10 ? `${d}T00:00:00` : d)
  .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const pct = (n: number) => `${Number(n)}%`;
const sum = (lines: Line[], k: keyof Split) => lines.reduce((t, l) => t + (l.split[k] ?? 0), 0);
/** Indian financial year start (1 April) for a date. */
export const fyStart = (d = new Date()) => new Date(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1, 3, 1);

const STAGE: Record<Stage, (l: Line) => [string, string]> = {
  progress: () => ['Not delivered yet', 'background:#F0E8DE;color:#71645E'],
  window: l => [`Return window · paid after ${l.payoutAfter ? day(l.payoutAfter) : '—'}`, 'background:#EEEAF3;color:#4A3B63'],
  due: () => ['Ready to send', 'background:#FBF1D9;color:#7A5A12'],
  paid: l => [`Paid${l.releasedAt ? ` on ${day(l.releasedAt)}` : ''}`, 'background:#E9EDE2;color:#3F5B3A'],
  refunded: () => ['Refunded to the buyer', 'background:#F6E1E1;color:#8A2F2F'],
};

export function hydrateMakerEarningsLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  const sub = $<HTMLElement>(head, '.sub');
  const download = $$<HTMLAnchorElement>(head, 'a').find(a => /statement/i.test(a.textContent ?? '')) ?? null;
  tid(download, 'button-earnings-statement');
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  // The design's HTML is malformed: the browser pushes its sample tip, tabs and table outside
  // the page area, where they squeeze the layout. This page draws its own, so drop those.
  const main = content.closest('.main');
  const app = main?.parentElement;
  [...(app ? Array.from(app.children) : []), ...(app?.parentElement ? Array.from(app.parentElement.children) : [])]
    .forEach(el => { if (el.matches('.note, .tabs, .card') && !el.contains(content)) el.remove(); });
  const body = document.createElement('div');
  tid(body, 'maker-earnings');
  content.appendChild(body);

  let data: Earnings | null = null;
  let tab: 'orders' | 'payouts' = 'orders';
  let open: string | null = null;
  let bankSent: { last4: string } | null = null; // bank details sent from Settings, waiting for the Baksa team

  const auth = async () => {
    const supabase = await supabaseClient();
    const { data: s } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return s.session?.access_token ?? '';
  };

  const moneyRow = (label: string, paise: number, minus = false, muted = false) => paise || !minus
    ? `<div class="row" style="justify-content:space-between;font-size:13.5px;padding:6px 0${muted ? ';color:#8A7C75' : ''}"><span>${label}</span><span>${minus ? '− ' : ''}${formatINR(paise)}</span></div>` : '';
  function splitRows(lines: Line[], d: Earnings) {
    const r = d.rates;
    return moneyRow(`Sales (${lines.length} order${lines.length === 1 ? '' : 's'})`, sum(lines, 'sale'))
      + moneyRow(`Baksa fee, ${pct(r.commissionPct)} of the price${d.gstRegistered ? ' before GST' : ''}`, sum(lines, 'commission'), true)
      + moneyRow(`GST on Baksa fee, ${pct(r.commissionGstPct)}`, sum(lines, 'commissionGst'), true)
      + moneyRow(`Payment fee, ${pct(r.paymentFeePct)}`, sum(lines, 'paymentFee'), true)
      + moneyRow(`TCS, ${pct(r.tcsPct)} (claim it back in your GST return)`, sum(lines, 'tcs'), true)
      + (d.gstRegistered && sum(lines, 'gst') ? moneyRow('Includes GST for you to pay in your return', sum(lines, 'gst'), false, true) : '');
  }

  function render() {
    const d = data!;
    const by = (s: Stage) => d.orders.filter(o => o.stage === s);
    const coming = [...by('due'), ...by('window')];
    const progress = by('progress');
    const fy = fyStart();
    const paidFy = by('paid').filter(o => new Date(o.releasedAt ?? o.createdAt) >= fy);
    if (sub) sub.textContent = `Sent to your bank once an order is delivered and its ${d.rates.returnWindowDays}-day return window has passed.`;

    if (!d.orders.length) {
      body.innerHTML = `${account(d)}<div class="card" data-testid="text-earnings-empty" style="text-align:center;padding:48px 24px"><h3>No sales yet</h3>
        <p class="sm muted" style="margin:8px auto 0;max-width:420px">When someone buys your work, each order shows here with what you earn from it and when it reaches your bank.</p></div>`;
      return;
    }
    // Upcoming payouts by date, earliest first.
    const dates = new Map<string, Line[]>();
    by('window').forEach(o => { const k = o.payoutAfter ?? ''; dates.set(k, [...(dates.get(k) ?? []), o]); });
    const calendar = [
      ...(by('due').length ? [`<div class="li"><span class="thumb" style="background:#FBF1D9;color:#7A5A12;font-size:18px">✓</span><div style="flex:1"><div style="font-size:13.5px">Ready to send</div><div class="xs muted">${by('due').length} order${by('due').length === 1 ? '' : 's'}${d.accountReady ? ' · on the next payout run' : bankSent ? ' · once your payouts are set up' : ' · after you add your bank details'}</div></div><span>${formatINR(sum(by('due'), 'payout'))}</span></div>`] : []),
      ...[...dates.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, ls]) => {
        const dt = new Date(`${k}T00:00:00`);
        return `<div class="li"><span class="thumb" style="background:#F8ECE7;color:#752F43;flex-direction:column;line-height:1.05"><b style="font-weight:500;font-size:15px">${dt.getDate()}</b><span style="font-size:10px">${dt.toLocaleDateString('en-IN', { month: 'short' })}</span></span><div style="flex:1"><div style="font-size:13.5px">From ${day(k)}</div><div class="xs muted">${ls.length} order${ls.length === 1 ? '' : 's'} · after the return window</div></div><span>${formatINR(sum(ls, 'payout'))}</span></div>`;
      }),
    ];
    body.innerHTML = `${account(d)}
      <div class="grid" style="grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:start;margin-bottom:24px">
        <div class="card" data-testid="card-earnings-coming"><div class="cap">On its way to you</div>
          <div class="big" style="font-size:44px;margin:10px 0 4px" data-testid="text-earnings-coming">${formatINR(sum(coming, 'payout'))}</div>
          <div class="sm muted" style="margin-bottom:14px">${coming.length ? `${coming.length} delivered order${coming.length === 1 ? '' : 's'}` : 'Nothing delivered and waiting yet.'}</div>
          ${coming.length ? `<div style="border-top:1px solid #F0E8DE;padding-top:8px">${splitRows(coming, d)}</div>` : ''}</div>
        <div class="col" style="gap:18px">
          <div class="grid g2">
            <div class="card stat"><div class="cap">Not delivered yet</div><div class="n" data-testid="text-earnings-progress">${formatINR(sum(progress, 'payout'))}</div><div class="d">${progress.length} order${progress.length === 1 ? '' : 's'} · you’ll get this once delivered</div></div>
            <div class="card stat"><div class="cap">Paid this year</div><div class="n" data-testid="text-earnings-paid">${formatINR(sum(paidFy, 'payout'))}</div><div class="d">since ${day(fy, true)}</div></div></div>
          <div class="card"><h3>Money calendar</h3><div style="height:6px"></div>${calendar.join('') || '<p class="sm muted">Payout dates appear here once your orders are delivered.</p>'}</div>
          ${d.gstRegistered ? '<div class="note"><div><b style="font-weight:500">GST tip.</b> Your statement lists the TCS Baksa deducted. Give it to your accountant so you get it back.</div></div>' : ''}</div></div>
      <div class="tabs">${(['orders', 'payouts'] as const).map(t => `<a href="#" data-tab="${t}" data-testid="tab-earnings-${t}" class="${tab === t ? 'on' : ''}">${t === 'orders' ? 'Every order' : 'Payouts'}<span class="muted" style="margin-left:6px">${t === 'orders' ? d.orders.length : payouts(d).length}</span></a>`).join('')}</div>
      <div class="card tight">${tab === 'orders' ? ordersTable(d) : payoutsTable(d)}</div>`;
    wire();
  }

  function account(d: Earnings) {
    if (d.accountReady) return '';
    if (bankSent) return `<div class="note l" data-testid="text-earnings-setting-up" style="margin-bottom:18px"><div><b style="font-weight:500">Your payouts are being set up.</b> The Baksa team has your bank details${bankSent.last4 ? ` (account ending ${esc(bankSent.last4)})` : ''}. Money for delivered orders waits safely until it’s done.</div></div>`;
    return `<div class="note b" data-testid="text-earnings-no-account" style="margin-bottom:18px"><div><b style="font-weight:500">Add your bank details to get paid.</b> Money for delivered orders waits safely until then. <a class="lnk" href="/maker/settings" data-go="/maker/settings">Go to Settings</a></div></div>`;
  }

  const th = (t: string, right = false) => `<th style="text-align:${right ? 'right' : 'left'};padding:12px 16px;font-size:11.5px;font-weight:500;color:#8A7C75;border-bottom:1px solid #F0E8DE">${t}</th>`;
  const td = (h: string, right = false, extra = '') => `<td style="padding:12px 16px;font-size:13.5px;border-bottom:1px solid #F0E8DE;vertical-align:top;text-align:${right ? 'right' : 'left'}${extra}">${h}</td>`;
  function ordersTable(d: Earnings) {
    const rows = d.orders.map(o => {
      const [label, tone] = STAGE[o.stage](o);
      const fees = o.split.commission + o.split.commissionGst + o.split.tcs + o.split.paymentFee;
      const refunded = o.stage === 'refunded';
      const detail = open === o.id ? `<tr data-testid="row-earnings-detail-${esc(o.ref)}"><td colspan="6" style="padding:4px 16px 14px;background:#FBF7F1;border-bottom:1px solid #F0E8DE"><div style="max-width:460px">${splitRows([o], d)}
        <div class="row" style="justify-content:space-between;font-size:13.5px;padding:8px 0 0;border-top:1px solid #E8DDD1;margin-top:4px;font-weight:500"><span>You get</span><span>${formatINR(o.split.payout)}</span></div></div></td></tr>` : '';
      return `<tr data-row="${esc(o.id)}" data-testid="row-earnings-${esc(o.ref)}" style="cursor:pointer">${td(day(o.createdAt))}
        ${td(`<div>${esc(o.productName)}${o.quantity > 1 ? ` × ${o.quantity}` : ''}</div><div class="xs muted">${esc(o.ref)}</div>`)}
        ${td(formatINR(o.split.sale), true, refunded ? ';text-decoration:line-through;color:#8A7C75' : '')}${td(fees && !refunded ? `− ${formatINR(fees)}` : '—', true, ';color:#71645E')}
        ${td(refunded ? '—' : formatINR(o.split.payout), true, ';font-weight:500')}${td(`<span class="pill" style="${tone}">${esc(label)}</span>`)}</tr>${detail}`;
    }).join('');
    return `<table><thead><tr>${th('Date')}${th('Order')}${th('Sale', true)}${th('Fees', true)}${th('You get', true)}${th('Where it is')}</tr></thead><tbody>${rows}</tbody></table>
      <p class="xs muted" style="padding:10px 16px">Click an order to see how it adds up.</p>`;
  }
  function payouts(d: Earnings) {
    const m = new Map<string, Line[]>();
    d.orders.filter(o => o.stage === 'paid').forEach(o => { const k = (o.releasedAt ?? o.createdAt).slice(0, 10); m.set(k, [...(m.get(k) ?? []), o]); });
    return [...m.entries()].sort(([a], [b]) => b.localeCompare(a));
  }
  function payoutsTable(d: Earnings) {
    const list = payouts(d);
    if (!list.length) return '<p class="sm muted" style="padding:20px 16px" data-testid="text-earnings-no-payouts">No payouts yet. Your first one is sent once a delivered order’s return window has passed.</p>';
    return `<table><thead><tr>${th('Paid on')}${th('Orders')}${th('Amount', true)}</tr></thead><tbody>${list.map(([k, ls]) =>
      `<tr>${td(day(k, true))}${td(ls.map(l => esc(l.ref)).join(', '))}${td(formatINR(sum(ls, 'payout')), true, ';font-weight:500')}</tr>`).join('')}</tbody></table>`;
  }

  function statement() {
    if (!data?.orders.length) return;
    const rp = (p: number) => (p / 100).toFixed(2);
    const head = ['Date', 'Order', 'Product', 'Quantity', 'Sale', 'GST in sale', 'Baksa fee', 'GST on fee', 'Payment fee', 'TCS', 'You get', 'Where it is'];
    const rows = data.orders.map(o => [day(o.createdAt, true), o.ref, o.productName, o.quantity, rp(o.split.sale), rp(o.split.gst), rp(o.split.commission), rp(o.split.commissionGst),
      rp(o.split.paymentFee), rp(o.split.tcs), o.stage === 'refunded' ? '0.00' : rp(o.split.payout), STAGE[o.stage](o)[0]]);
    const csv = [head, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `baksa-earnings-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function wire() {
    $$<HTMLElement>(body, '[data-tab]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); tab = a.getAttribute('data-tab') as typeof tab; render(); }));
    $$<HTMLElement>(body, '[data-row]').forEach(r => r.addEventListener('click', () => { const i = r.getAttribute('data-row'); open = open === i ? null : i; render(); }));
    $$<HTMLAnchorElement>(body, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
  }

  download?.addEventListener('click', e => { e.preventDefault(); statement(); });
  body.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  void (async () => {
    try {
      const t = await auth();
      if (!t) { body.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
      const [e, settings] = await Promise.all([liveApi<Earnings>(t, '/maker/earnings'),
        liveApi<{ payout?: { details?: { last4?: string } | null } }>(t, '/maker/settings').catch(() => null)]);
      data = e;
      bankSent = settings?.payout?.details ? { last4: settings.payout.details.last4 ?? '' } : null;
      if (download) download.style.display = data.orders.length ? '' : 'none';
      render();
    } catch (e) { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-earnings-error">${esc(e instanceof Error ? e.message : 'Your earnings could not be loaded.')}</p></div>`; }
  })();
}
