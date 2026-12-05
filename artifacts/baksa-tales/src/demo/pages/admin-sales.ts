/**
 * Admin "Sales & payments" (/admin/sales): one place to review listings, approve
 * them for sale, set shipping and money rates, record maker payout accounts,
 * run payouts and see recent payments. Rendered into the admin layout of the
 * Launch checks template, using its own card, pill and button styles.
 * Works only with a real operator session; every action is re-checked server-side.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR } from '../store';
import { liveApi, supabaseClient } from '../live-api';

type Row = Record<string, unknown>;
interface Overview {
  setup: { paymentsConfigured: boolean; provider: string; routeEnabled: boolean; schedulerConfigured: boolean; checkoutEnabled: boolean; blockers: string[] };
  policy: { reservationsEnabled?: boolean; shippingFeePaise?: number | null; freeShippingOverPaise?: number };
  rates: { commissionPct?: number; commissionGstPct?: number; tcsPct?: number; paymentFeePct?: number; returnWindowDays?: number };
  products: Row[]; makers: Row[]; payouts: Record<string, { count: number; amountPaise: number }>; payoutIssues: Row[]; payments: Row[];
}
const GATES: [string, string][] = [
  ['handmade', 'Made by hand by this maker'], ['material', 'Material is as described'],
  ['photos', 'Photos are real and clear'], ['price', 'Price makes sense (GST included)'], ['story', 'Story is the maker’s own'],
];
const pill = (text: string, tone: 'ok' | 'wait' | 'hot' | 'off') => {
  const colors = { ok: 'background:#E6EEE3;color:#3F5B3A', wait: 'background:#FBF1D9;color:#7A5A12', hot: 'background:#F6E1E1;color:#8A2F2F', off: 'background:#F0E8DE;color:#71645E' }[tone];
  return `<span class="pill" style="${colors}">${esc(text)}</span>`;
};
const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => Number(v ?? 0);

export function hydrateAdminSales(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-sales');
  let token = '';
  let data: Overview | null = null;
  let flash = '';
  let flashAt = '';   // id of the product/maker row the last message belongs to
  let reviewing: string | null = null;
  let approving: string | null = null;

  const head = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">Shop</span></div>
    <h1>Sales &amp; payments</h1><p class="sub">Review listings, approve them for sale, set shipping and rates, and manage maker payouts.</p></div>
    <div class="row"><button type="button" class="btn g" data-act="reload" data-testid="button-sales-reload">Refresh</button></div></div>`;
  const notice = (text: string) => `<div class="card" style="margin-bottom:18px"><p style="margin:0;font-size:14px" data-testid="text-sales-flash">${esc(text)}</p></div>`;

  async function auth(): Promise<string> {
    const supabase = await supabaseClient();
    const { data: d } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    token = d.session?.access_token ?? '';
    return token;
  }
  interface BankDetail { makerId: string; holder: string; accountNumber: string | null; ifsc: string; pan: string | null; last4: string; panLast4: string | null; submittedAt: string; wipedAt: string | null; email: string | null }
  let bank: Record<string, BankDetail> = {};
  const bankLine = (id: string) => {
    const d = bank[id];
    if (!d) return '';
    const when = new Date(d.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    if (d.wipedAt || !d.accountNumber) return `<div class="xs muted" style="margin-top:4px" data-testid="text-bank-${esc(id)}">Bank account ending ${esc(d.last4)} · full number deleted after set-up</div>`;
    return `<div class="xs" style="margin-top:6px;padding:8px 10px;border-radius:8px;background:#FBF7F1;line-height:1.6" data-testid="text-bank-${esc(id)}">
      <b style="font-weight:500">Bank details from the maker</b> (sent ${esc(when)})<br>${esc(d.holder)} · A/c <span style="user-select:all">${esc(d.accountNumber)}</span> · IFSC <span style="user-select:all">${esc(d.ifsc)}</span>${d.pan ? ` · PAN <span style="user-select:all">${esc(d.pan)}</span>` : ''}${d.email ? ` · ${esc(d.email)}` : ''}<br>
      <span class="muted">Use these to create the Linked Account in Razorpay. Saving the acc_ id deletes the full numbers here.</span></div>`;
  };
  async function load() {
    try {
      if (!(await auth())) { content!.innerHTML = head + notice('Sign in with your real Baksa operator account to use this screen. It does not use sample data.'); return; }
      data = await liveApi<Overview>(token, '/admin/sales');
      // Bank details makers sent from Settings (script 026). Optional: the screen works without them.
      bank = await liveApi<{ details: BankDetail[] }>(token, '/admin/payout-details')
        .then(r => Object.fromEntries(r.details.map(d => [d.makerId, d])), () => ({}));
      render();
    } catch (e) {
      content!.innerHTML = head + notice(e instanceof Error ? e.message : 'This screen could not be loaded.');
      wire();
    }
  }
  async function act(path: string, method: string, body?: unknown, at = '') {
    flashAt = at;
    try {
      const r = await liveApi<{ message?: string }>(await auth(), path, { method, ...(body === undefined ? {} : { body }) });
      flash = r.message ?? 'Saved.';
    } catch (e) { flash = e instanceof Error ? e.message : 'That did not work. Nothing was changed.'; }
    reviewing = null; approving = null;
    await load();
  }

  function setupCard(o: Overview) {
    const st = o.setup;
    const item = (label: string, ok: boolean, okText: string, offText: string, tone: 'wait' | 'hot' = 'wait') =>
      `<div class="row" style="justify-content:space-between;padding:10px 0;border-bottom:1px solid #F0E8DE"><span style="font-size:13.5px">${label}</span>${ok ? pill(okText, 'ok') : pill(offText, tone)}</div>`;
    return `<div class="card" data-testid="card-sales-setup"><div class="ch"><h3>Setup</h3>${st.checkoutEnabled ? pill('Selling', 'ok') : pill('Not selling yet', 'wait')}</div>
      ${item('Razorpay payments', st.paymentsConfigured, st.provider === 'razorpay_live' ? 'Live keys' : 'Test keys', 'Not connected', 'hot')}
      ${item('Maker payouts (Route)', st.routeEnabled, 'On', 'Off, payouts recorded only')}
      ${item('Daily payout job secret', st.schedulerConfigured, 'Set', 'Not set')}
      ${item('Taking orders', !!o.policy.reservationsEnabled, 'Yes', 'Paused (shop shows “Orders open soon”)')}
      ${st.blockers.length ? `<p class="sm muted" style="margin-top:12px">Still needed:</p><ul style="margin:6px 0 0 18px;font-size:13px" data-testid="list-blockers">${st.blockers.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}</div>`;
  }
  function policyCard(o: Overview) {
    const p = o.policy, r = o.rates;
    const f = (id: string, label: string, value: unknown, step = '1') =>
      `<label style="display:flex;flex-direction:column;gap:6px;font-size:12px;color:#71645E">${label}<input id="${id}" data-testid="input-${id}" type="number" min="0" step="${step}" value="${esc(s(value))}" style="height:38px;width:100%;box-sizing:border-box;border:1px solid #E8DDD1;border-radius:10px;padding:0 12px;font-size:14px;background:#FFFFFF"></label>`;
    return `<div class="card" data-testid="card-sales-policy"><div class="ch"><h3>Shipping and rates</h3></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
        ${f('ship-fee', 'Shipping fee (₹)', p.shippingFeePaise == null ? '' : n(p.shippingFeePaise) / 100, '1')}
        ${f('ship-free', 'Free shipping above (₹)', n(p.freeShippingOverPaise) / 100, '1')}
        ${f('rate-commission', 'Commission (%)', r.commissionPct, '0.01')}${f('rate-commission-gst', 'GST on commission (%)', r.commissionGstPct, '0.01')}
        ${f('rate-tcs', 'TCS (%)', r.tcsPct, '0.01')}${f('rate-fee', 'Payment fee charged to maker (%)', r.paymentFeePct, '0.01')}
        ${f('rate-returns', 'Return window (days)', r.returnWindowDays, '1')}
        <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;margin-top:22px"><input id="reservations" data-testid="checkbox-reservations" type="checkbox" ${p.reservationsEnabled ? 'checked' : ''} style="width:18px;height:18px;accent-color:#752F43">Take orders: shoppers can add to bag and check out (untick to pause orders; the shop stays open)</label>
      </div>
      <p class="sm muted" style="margin-top:12px">Confirm GST and TCS rates with your CA. New rates apply to future sales only.</p>
      <button type="button" class="btn p" style="margin-top:12px" data-act="save-policy" data-testid="button-save-policy">Save</button></div>`;
  }
  function productsCard(o: Overview) {
    const rows = o.products.map(p => {
      const id = s(p.id);
      const unreviewed = p.status === 'live' && !p.reviewed && p.sale !== 'approved';
      const state = p.status === 'review' ? pill('Needs review', 'wait') : unreviewed ? pill('Live, review not recorded', 'wait')
        : p.sale === 'approved' ? pill('On sale', 'ok') : p.sale === 'changed' ? pill('Changed, re-approve', 'hot') : pill('Live, not on sale', 'off');
      const why = !p.makerReady ? 'Maker not published or missing GST/state' : n(p.stock) < 1 ? 'No stock' : n(p.photos) < 1 ? 'No photos' : !p.makerVerified ? 'Maker has not confirmed the facts' : '';
      const action = p.status === 'review' || unreviewed
        ? `<button type="button" class="btn g s" data-act="open-review" data-id="${esc(id)}" data-testid="button-review-${esc(id)}">Review</button>`
        : p.sale === 'approved'
          ? `<button type="button" class="btn g s" data-act="withdraw" data-id="${esc(id)}" data-testid="button-withdraw-${esc(id)}">Take off sale</button>`
          : `<button type="button" class="btn p s" data-act="open-approve" data-id="${esc(id)}" data-testid="button-approve-sale-${esc(id)}" ${why ? 'disabled style="opacity:.45"' : ''}>Approve for sale</button>`;
      const review = reviewing === id ? `<tr><td colspan="5" style="padding:14px 0;border-bottom:1px solid #F0E8DE">
          <div style="display:grid;grid-template-columns:120px 1fr;gap:16px">${p.image ? `<img src="${esc(s(p.image))}" alt="" style="width:120px;height:120px;object-fit:cover;border-radius:12px">` : '<div></div>'}
          <div><p style="margin:0 0 6px;font-size:13px"><b>Material:</b> ${esc(s(p.material))}</p><p style="margin:0 0 10px;font-size:13px;white-space:pre-wrap">${esc(s(p.story))}</p>
          ${GATES.map(([k, label]) => `<label style="display:flex;gap:8px;align-items:center;font-size:13.5px;padding:3px 0"><input type="checkbox" data-gate="${k}" data-testid="checkbox-gate-${k}" style="width:17px;height:17px;accent-color:#752F43">${label}</label>`).join('')}
          <textarea data-testid="input-review-note" rows="2" placeholder="Note for the maker (needed when asking for changes)" style="width:100%;box-sizing:border-box;margin-top:8px;border:1px solid #E8DDD1;border-radius:10px;padding:8px 12px;font-size:13.5px"></textarea>
          <div class="row" style="gap:10px;margin-top:10px"><button type="button" class="btn p s" data-act="review-approve" data-id="${esc(id)}" data-testid="button-review-approve">${p.status === 'review' ? 'Approve listing' : 'Record review'}</button>
          ${p.status === 'review' ? `<button type="button" class="btn g s" data-act="review-changes" data-id="${esc(id)}" data-testid="button-review-changes">Ask for changes</button>` : '<span class="xs muted">Already live: recording the checks keeps it live.</span>'}</div></div></div></td></tr>` : '';
      const approve = approving === id ? `<tr><td colspan="5" style="padding:12px 0;border-bottom:1px solid #F0E8DE"><label style="display:flex;gap:10px;align-items:center;font-size:13.5px">
          <input type="checkbox" data-testid="checkbox-confirm-sale" style="width:17px;height:17px;accent-color:#752F43">I confirm this product's facts, price (${formatINR(n(p.pricePaise))}) and stock (${n(p.stock)}) are real.</label>
          <button type="button" class="btn p s" style="margin-top:10px" data-act="approve-sale" data-id="${esc(id)}" data-testid="button-confirm-sale">Approve for sale</button></td></tr>` : '';
      return `<tr data-testid="row-sale-${esc(id)}"><td style="padding:10px 0;border-bottom:1px solid #F0E8DE"><div style="font-size:13.5px">${esc(s(p.name))}</div><div class="xs muted">${esc(s(p.maker))}${why && p.status !== 'review' && p.sale !== 'approved' ? ` · ${esc(why)}` : ''}</div></td>
        <td style="border-bottom:1px solid #F0E8DE;font-size:13.5px">${formatINR(n(p.pricePaise))}</td><td style="border-bottom:1px solid #F0E8DE;font-size:13.5px">${n(p.stock)}</td>
        <td style="border-bottom:1px solid #F0E8DE">${state}</td><td style="border-bottom:1px solid #F0E8DE;text-align:right">${action}</td></tr>${review}${approve}`;
    }).join('');
    return `<div class="card" style="grid-column:1/-1" data-testid="card-sales-products"><div class="ch"><h3>Products</h3><span class="xs muted">Waiting for review and live listings</span></div>
      ${o.products.length ? `<table><thead><tr><th style="text-align:left" class="xs muted">Product</th><th style="text-align:left" class="xs muted">Price</th><th style="text-align:left" class="xs muted">Stock</th><th style="text-align:left" class="xs muted">State</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="sm muted">No real products are waiting or live yet. Makers submit listings from their dashboard.</p>'}</div>`;
  }
  function makersCard(o: Overview) {
    const rows = o.makers.map(m => {
      const id = s(m.id);
      return `<div class="row" style="justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid #F0E8DE" data-testid="row-maker-${esc(id)}">
        <div><div style="font-size:13.5px">${esc(s(m.brand))}</div><div class="xs muted">${m.payoutAccount ? `Razorpay ${esc(s(m.payoutAccount))}` : 'No payout account yet'}${n(m.waitingManual) ? ` · ${n(m.waitingManual)} payout(s) waiting` : ''}</div>${bankLine(id)}</div>
        <div class="row" style="gap:8px"><input data-account="${esc(id)}" data-testid="input-account-${esc(id)}" placeholder="acc_…" style="height:34px;width:170px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;font-size:13px">
        <button type="button" class="btn g s" data-act="save-account" data-id="${esc(id)}" data-testid="button-save-account-${esc(id)}">Save</button></div></div>`;
    }).join('');
    return `<div class="card" data-testid="card-sales-makers"><div class="ch"><h3>Maker payout accounts</h3></div>
      <p class="sm muted">Create each maker as a Linked Account in Razorpay Route, then paste its id (starts with acc_). Leave empty and save to remove.</p>${rows || '<p class="sm muted">No makers yet.</p>'}</div>`;
  }
  function payoutsCard(o: Overview) {
    const label: Record<string, string> = { pending: 'Waiting to send', held: 'Held until return window ends', released: 'Released to makers', reversed: 'Pulled back (refund)', manual: 'Needs a payout account', skipped: 'Not due' };
    const rows = Object.entries(label).filter(([k]) => o.payouts[k]).map(([k, text]) =>
      `<div class="row" style="justify-content:space-between;padding:8px 0;border-bottom:1px solid #F0E8DE" data-testid="row-payout-${k}"><span style="font-size:13.5px">${text}</span><span style="font-size:13.5px">${o.payouts[k]!.count} · ${formatINR(o.payouts[k]!.amountPaise)}</span></div>`).join('');
    const issues = o.payoutIssues.map(i => `<li>${esc(s(i.orderNo))}, ${esc(s(i.maker))}, ${formatINR(n(i.amountPaise))}: ${esc(s(i.error))}</li>`).join('');
    return `<div class="card" data-testid="card-sales-payouts"><div class="ch"><h3>Payouts</h3></div>${rows || '<p class="sm muted">No payouts yet.</p>'}
      ${issues ? `<p class="sm" style="margin-top:12px;color:#8A2F2F">Needs attention:</p><ul style="margin:6px 0 0 18px;font-size:13px" data-testid="list-payout-issues">${issues}</ul>` : ''}
      <button type="button" class="btn p" style="margin-top:14px" data-act="run-payouts" data-testid="button-run-payouts">Run payouts now</button>
      <p class="xs muted" style="margin-top:8px">Sends waiting payouts (on hold) and releases those whose return window has closed.</p></div>`;
  }
  function paymentsCard(o: Overview) {
    const tone = (st: string) => st === 'paid' ? 'ok' : st === 'refunded' ? 'off' : st === 'failed' ? 'hot' : 'wait';
    const rows = o.payments.map(p => `<tr data-testid="row-payment-${esc(s(p.reference))}"><td style="padding:8px 0;border-bottom:1px solid #F0E8DE;font-size:13.5px">${esc(s(p.reference))}</td>
      <td style="border-bottom:1px solid #F0E8DE;font-size:13.5px">${new Date(s(p.createdAt)).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
      <td style="border-bottom:1px solid #F0E8DE;font-size:13.5px">${formatINR(n(p.totalPaise))}${n(p.refundedPaise) ? ` (refunded ${formatINR(n(p.refundedPaise))})` : ''}</td>
      <td style="border-bottom:1px solid #F0E8DE">${pill(p.provider === 'refund_required' ? 'refund started' : s(p.status), p.provider === 'refund_required' ? 'hot' : tone(s(p.status)))}</td></tr>`).join('');
    return `<div class="card" style="grid-column:1/-1" data-testid="card-sales-payments"><div class="ch"><h3>Recent payments</h3><span class="xs muted">Last 25 Razorpay checkouts</span></div>
      ${rows ? `<table><tbody>${rows}</tbody></table>` : '<p class="sm muted">No payments yet.</p>'}</div>`;
  }

  function render() {
    const o = data!;
    const inline = flash && flashAt;
    content!.innerHTML = head + (flash && !inline ? notice(flash) : '') +
      `<div class="grid g2" style="align-items:start;gap:18px">${setupCard(o)}${policyCard(o)}${productsCard(o)}${makersCard(o)}${payoutsCard(o)}${paymentsCard(o)}</div>`;
    if (inline) {
      // Show the result right under the row that was acted on.
      const row = $(content!, `[data-testid="row-sale-${flashAt}"], [data-testid="row-maker-${flashAt}"]`);
      const msg = document.createElement(row?.tagName === 'TR' ? 'tr' : 'div');
      msg.innerHTML = row?.tagName === 'TR'
        ? `<td colspan="5" style="padding:8px 0 12px;border-bottom:1px solid #F0E8DE;font-size:13.5px;color:#752F43" data-testid="text-sales-flash">${esc(flash)}</td>`
        : `<p style="margin:6px 0 0;font-size:13.5px;color:#752F43" data-testid="text-sales-flash">${esc(flash)}</p>`;
      if (row) row.after(msg); else content!.insertAdjacentHTML('afterbegin', notice(flash));
    }
    const shown = $<HTMLElement>(content!, '[data-testid="text-sales-flash"]');
    if (shown && typeof shown.scrollIntoView === 'function') shown.scrollIntoView({ block: 'center', behavior: 'smooth' });
    flash = ''; flashAt = '';
    wire();
  }

  function wire() {
    $$<HTMLButtonElement>(content!, 'button[data-act]').forEach(b => b.addEventListener('click', async e => {
      e.preventDefault(); e.stopPropagation();
      const id = b.getAttribute('data-id') ?? '';
      const kind = b.getAttribute('data-act');
      if (kind === 'reload') { flash = ''; await load(); return; }
      if (kind === 'open-review') { reviewing = reviewing === id ? null : id; approving = null; render(); return; }
      if (kind === 'open-approve') { approving = id; reviewing = null; render(); return; }
      b.disabled = true;
      if (kind === 'save-policy') {
        const v = (x: string) => Number(($<HTMLInputElement>(content!, `#${x}`)!).value);
        await act('/admin/sales/policy', 'PUT', {
          shippingFeePaise: Math.round(v('ship-fee') * 100), freeShippingOverPaise: Math.round(v('ship-free') * 100),
          reservationsEnabled: $<HTMLInputElement>(content!, '#reservations')!.checked,
          commissionPct: v('rate-commission'), commissionGstPct: v('rate-commission-gst'), tcsPct: v('rate-tcs'),
          paymentFeePct: v('rate-fee'), returnWindowDays: Math.round(v('rate-returns')),
        });
      } else if (kind === 'review-approve' || kind === 'review-changes') {
        const gates = Object.fromEntries(GATES.map(([k]) => [k, !!$<HTMLInputElement>(content!, `input[data-gate="${k}"]`)?.checked]));
        const note = $<HTMLTextAreaElement>(content!, '[data-testid="input-review-note"]')?.value.trim() ?? '';
        const problem = kind === 'review-approve' && !Object.values(gates).every(Boolean) ? 'Tick all five checks to approve the listing.'
          : kind === 'review-changes' && !note ? 'Write a note telling the maker what to change.' : '';
        if (problem) {
          b.disabled = false;
          let hint = $<HTMLElement>(content!, '[data-testid="text-review-hint"]');
          if (!hint) { hint = document.createElement('p'); tid(hint, 'text-review-hint'); hint.setAttribute('style', 'margin:8px 0 0;font-size:13px;color:#8A2F2F'); b.parentElement!.after(hint); }
          hint.textContent = problem;
          return;
        }
        await act(`/admin/sales/products/${id}/review`, 'POST', { decision: kind === 'review-approve' ? 'approved' : 'changes', gates, ...(note ? { note } : {}) }, id);
      } else if (kind === 'approve-sale') {
        if (!$<HTMLInputElement>(content!, '[data-testid="checkbox-confirm-sale"]')?.checked) { b.disabled = false; flash = 'Tick the confirmation box first, then click Approve for sale again.'; flashAt = id; render(); return; }
        await act(`/admin/sales/products/${id}/approve`, 'POST', { factsPriceStockConfirmed: true }, id);
      } else if (kind === 'withdraw') {
        await act(`/admin/sales/products/${id}/withdraw`, 'POST', undefined, id);
      } else if (kind === 'save-account') {
        const value = $<HTMLInputElement>(content!, `input[data-account="${id}"]`)?.value.trim() ?? '';
        await act(`/payments/route/makers/${id}/account`, 'PUT', { razorpayAccountId: value }, id);
      } else if (kind === 'run-payouts') {
        try {
          const r = await liveApi<{ routeEnabled: boolean; created: number; released: number; failed: number }>(await auth(), '/payments/route/run', { method: 'POST' });
          flash = r.routeEnabled ? `Payouts run: ${r.created} sent on hold, ${r.released} released, ${r.failed} need attention.`
            : 'Route is switched off (RAZORPAY_ROUTE_ENABLED), so nothing was sent. Payouts are recorded and will go once it is on.';
        } catch (err) { flash = err instanceof Error ? err.message : 'Payouts could not be run.'; }
        await load();
      }
    }));
  }

  content.innerHTML = head + notice('Loading…');
  void load();
}
