/**
 * Growth Studio (roadmap M.10, script 033): a yearly paid upgrade the Baksa
 * team switches on per maker. Three tiles:
 *  1. Business health calculator: six inputs, Baksa's real fees, a verdict.
 *  2. Product summary: every product's money, from the cost the maker entered.
 *  3. Courses: the Buzz Lab (paid per course on TagMango).
 * The money rules match Earnings: Baksa's fee and GST on it, the payment fee,
 * and for GST-registered makers the GST collected (paid to the government)
 * and TCS (claimed back).
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

export interface Rates { commissionPct: number; commissionGstPct: number; tcsPct: number; paymentFeePct: number }
interface Product { id: string; name: string; status: string; pricePaise: number; gstPct: number; costPaise: number | null }
interface Growth { active: boolean; until: string | null; gstRegistered: boolean; rates: Rates; products: Product[] }

/** One piece's money at a price (GST included), in paise. */
export function perPiece(pricePaise: number, gstPct: number, registered: boolean, r: Rates) {
  const g = registered ? gstPct : 0;
  const taxable = Math.round(pricePaise * 100 / (100 + g)), gst = pricePaise - taxable;
  const commission = Math.round(taxable * r.commissionPct / 100), commissionGst = Math.round(commission * r.commissionGstPct / 100);
  const tcs = registered ? Math.round(taxable * r.tcsPct / 100) : 0, fee = Math.round(pricePaise * r.paymentFeePct / 100);
  const receive = pricePaise - commission - commissionGst - tcs - fee;
  // What's really theirs: received, minus the GST they pay on, plus the TCS they claim back.
  return { gst, commission, commissionGst, tcs, fee, fees: commission + commissionGst + fee, receive, net: receive - gst + tcs };
}

export interface CalcInput { pricePaise: number; materialPaise: number; packagingPaise: number; shippingPaise: number; fixedPaise: number; units: number; gstPct: number }
export type Verdict = 'green' | 'amber' | 'red';
/** The business health calculator. Exported for tests. */
export function businessHealth(i: CalcInput, registered: boolean, r: Rates) {
  const p = perPiece(i.pricePaise, i.gstPct, registered, r);
  const costs = i.materialPaise + i.packagingPaise + i.shippingPaise;
  const keep = p.net - costs, margin = i.pricePaise ? keep / i.pricePaise : 0;
  const monthly = keep * i.units - i.fixedPaise;
  const breakEven = keep > 0 ? Math.ceil(i.fixedPaise / keep) : null;
  // Price for a 20% margin: what they keep grows by a fixed share of each rupee of price.
  const share = i.pricePaise ? (p.net) / i.pricePaise : 0;
  const for20 = share > 0.2 ? Math.ceil(costs / (share - 0.2) / 1000) * 1000 : null; // rounded up to ₹10
  let verdict: Verdict, headline: string, tip: string;
  if (keep <= 0) { verdict = 'red'; headline = `Each sale loses ${formatINR(-keep)}.`; tip = for20 ? `Your costs are higher than what you receive. A price of about ${formatINR(for20)} would give you a 20% margin, or bring your costs down.` : 'Your costs are higher than what you receive. Lower your costs or raise the price.'; }
  else if (monthly < 0) { verdict = 'red'; headline = `At ${i.units} sales a month you don’t cover your fixed costs yet.`; tip = `You need about ${breakEven} sales a month to break even, or lower fixed costs.`; }
  else if (margin < 0.15) { verdict = 'amber'; headline = `You keep ${Math.round(margin * 100)}% of the price. That’s thin.`; tip = for20 && for20 > i.pricePaise ? `Raising the price to about ${formatINR(for20)} would bring you to 20%.` : 'Trim packaging or material costs to keep more.'; }
  else if (breakEven !== null && i.units < breakEven * 1.25) { verdict = 'amber'; headline = 'You’re just above break-even.'; tip = `${breakEven} sales a month cover your fixed costs; a few more give you a cushion.`; }
  else { verdict = 'green'; headline = `Healthy: you keep ${Math.round(margin * 100)}% of the price.`; tip = `About ${formatINR(monthly)} a month after fixed costs at ${i.units} sales.`; }
  return { ...p, costs, keep, margin, monthly, breakEven, for20, verdict, headline, tip };
}
const TONE: Record<Verdict, string> = { green: 'background:#E6EEE3;color:#3F5B3A', amber: 'background:#FBF1D9;color:#7A5A12', red: 'background:#F6E1E1;color:#8A2F2F' };
const LABEL: Record<Verdict, string> = { green: 'Healthy', amber: 'Watch it', red: 'Needs attention' };

const KEY = 'baksa-growth-calc';
const rupees = (paise: number) => paise ? String(paise / 100) : '';
const paise = (v: string) => { const n = Number(v.replace(/[,\s₹]/g, '')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN; };

export function hydrateMakerGrowthLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  const eb = $<HTMLElement>(head, '.eb'); if (eb) eb.textContent = 'Grow';
  const h1 = $<HTMLElement>(head, 'h1'); if (h1) h1.textContent = 'Growth Studio';
  const sub = $<HTMLElement>(head, '.sub'); if (sub) sub.textContent = 'Tools to price well and see how healthy your business is. A yearly upgrade for Baksa makers.';
  // Sidebar: this page uses the Buzz Lab frame; highlight Growth Studio instead.
  $$<HTMLAnchorElement>(root, 'aside nav a').forEach(a => a.classList.toggle('on', a.getAttribute('data-route') === '/maker/growth'));
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const body = document.createElement('div'); tid(body, 'maker-growth'); content.appendChild(body);
  let g: Growth | null = null;
  let tab: 'calc' | 'table' = 'calc';
  let saved: Partial<Record<keyof CalcInput, string>> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* fresh */ }

  const field = (k: keyof CalcInput, label: string, help: string, ph: string) => `<label style="display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:500">${label}
    <div style="display:flex;align-items:center;gap:6px;border:1px solid #E3D6C9;border-radius:10px;background:#fff;padding:0 12px">${k === 'units' ? '' : '<span class="muted">₹</span>'}<input data-c="${k}" inputmode="decimal" value="${esc(saved[k] ?? '')}" placeholder="${ph}" data-testid="input-calc-${k}" style="flex:1;min-width:0;border:0;outline:0;font:inherit;font-size:14px;padding:10px 0;background:transparent">${k === 'units' ? '<span class="muted">a month</span>' : ''}</div>
    <span style="font-weight:400;font-size:11.5px;color:#8A7C75">${help}</span></label>`;

  function calcTile(d: Growth) {
    return `<div class="card" data-testid="tile-calculator"><h3>Business health calculator</h3><p class="sm muted" style="margin:4px 0 16px">Put in one product’s numbers. Baksa’s fees are worked out for you, the same way as in Earnings.</p>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 16px">
        ${field('pricePaise', 'Price, including GST', 'What the customer pays', '899')}${field('materialPaise', 'Material, per piece', 'Everything that goes into one', '250')}${field('packagingPaise', 'Packaging, per piece', 'Box, wrap, tags', '40')}
        ${field('shippingPaise', 'Shipping, per piece', 'What your courier charges you', '80')}${field('fixedPaise', 'Monthly fixed costs', 'Rent, tools, phone, help', '5000')}${field('units', 'Expected sales', 'Pieces you sell in a month', '20')}</div>
      ${d.gstRegistered ? `<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:12px">GST on this product <select data-c="gstPct" data-testid="input-calc-gst" style="border:1px solid #E3D6C9;border-radius:8px;padding:5px 8px">${[0, 5, 12, 18].map(x => `<option value="${x}"${String(x) === (saved.gstPct ?? '5') ? ' selected' : ''}>${x}%</option>`).join('')}</select></label>` : ''}
      <div data-result style="margin-top:18px"></div></div>`;
  }
  function result() {
    if (!g) return;
    const box = $<HTMLElement>(body, '[data-result]'); if (!box) return;
    const v = (k: keyof CalcInput) => ($<HTMLInputElement | HTMLSelectElement>(body, `[data-c="${k}"]`)?.value ?? '').trim();
    const raw = Object.fromEntries((['pricePaise', 'materialPaise', 'packagingPaise', 'shippingPaise', 'fixedPaise', 'units', 'gstPct'] as const).map(k => [k, v(k)]));
    try { localStorage.setItem(KEY, JSON.stringify(raw)); } catch { /* fine */ }
    saved = raw; // the product summary uses the same shipping and fixed costs
    const units = Number(v('units')), price = paise(v('pricePaise'));
    const nums = { pricePaise: price, materialPaise: paise(v('materialPaise') || '0'), packagingPaise: paise(v('packagingPaise') || '0'), shippingPaise: paise(v('shippingPaise') || '0'), fixedPaise: paise(v('fixedPaise') || '0'), units, gstPct: Number(v('gstPct') || 0) };
    if (!v('pricePaise') || !v('units') || Object.values(nums).some(n => !Number.isFinite(n)) || price <= 0 || !Number.isInteger(units) || units < 0) {
      box.innerHTML = '<p class="sm muted" data-testid="text-calc-empty">Fill in the price and expected sales (and your costs) to see your business health.</p>'; return;
    }
    const h = businessHealth(nums, g.gstRegistered, g.rates);
    const row = (k: string, val: number, minus = false, strong = false) => `<div class="row" style="justify-content:space-between;font-size:13.5px;padding:5px 0${strong ? ';font-weight:500;border-top:1px solid #E8DDD1;margin-top:4px;padding-top:9px' : ''}"><span>${k}</span><span>${minus && val ? '− ' : ''}${val < 0 && !minus ? '− ' : ''}${formatINR(Math.abs(val))}</span></div>`;
    box.innerHTML = `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px">
      <div style="background:#FBF7F1;border-radius:12px;padding:14px 16px"><div class="cap" style="margin-bottom:6px">One piece</div>
        ${row('Customer pays', nums.pricePaise)}${row(`Baksa fee and GST on it, payment fee`, h.fees, true)}${g.gstRegistered ? row('TCS (you claim it back)', h.tcs, true) : ''}
        ${row('You receive', h.receive, false, true)}${g.gstRegistered && h.gst ? row('GST you pay to the government', h.gst, true) + (h.tcs ? row('TCS you claim back', -h.tcs, true).replace('− ', '+ ') : '') : ''}
        ${row('Material, packaging, shipping', h.costs, true)}${row('You keep, each', h.keep, false, true)}</div>
      <div><div data-testid="text-calc-verdict" style="${TONE[h.verdict]};border-radius:12px;padding:14px 16px"><div class="cap" style="color:inherit;opacity:.8">${LABEL[h.verdict]}</div>
          <div style="font-size:16px;font-weight:500;margin:6px 0 4px">${esc(h.headline)}</div><div style="font-size:13.5px;line-height:1.5">${esc(h.tip)}</div></div>
        <div class="grid g2" style="margin-top:12px;gap:10px">
          <div style="background:#FBF7F1;border-radius:12px;padding:12px 14px"><div class="xs muted">Margin</div><div style="font-size:20px;font-weight:500" data-testid="text-calc-margin">${Math.round(h.margin * 100)}%</div></div>
          <div style="background:#FBF7F1;border-radius:12px;padding:12px 14px"><div class="xs muted">Break-even</div><div style="font-size:20px;font-weight:500">${h.breakEven === null ? '—' : `${h.breakEven} a month`}</div></div>
          <div style="background:#FBF7F1;border-radius:12px;padding:12px 14px;grid-column:1/-1"><div class="xs muted">Profit a month after fixed costs</div><div style="font-size:20px;font-weight:500" data-testid="text-calc-monthly">${h.monthly < 0 ? '− ' : ''}${formatINR(Math.abs(h.monthly))}</div></div></div></div></div>`;
  }

  function tableTile(d: Growth) {
    const ship = paise(saved.shippingPaise || '0') || 0;
    const rows = d.products.map(p => {
      const x = perPiece(p.pricePaise, p.gstPct, d.gstRegistered, d.rates);
      if (p.costPaise === null) return `<tr><td>${esc(p.name)}${p.status !== 'live' ? ` <span class="xs muted">(${esc(p.status)})</span>` : ''}</td><td>${formatINR(p.pricePaise)}</td><td>${formatINR(x.fees)}</td><td>${formatINR(x.receive)}</td><td colspan="3" class="muted" style="font-size:12.5px">Add your cost when you next edit this product</td></tr>`;
      const costs = p.costPaise + ship, keep = x.net - costs, margin = keep / p.pricePaise;
      const v: Verdict = keep <= 0 ? 'red' : margin < 0.15 ? 'amber' : 'green';
      return `<tr data-testid="row-growth-${esc(p.id)}"><td>${esc(p.name)}${p.status !== 'live' ? ` <span class="xs muted">(${esc(p.status)})</span>` : ''}</td><td>${formatINR(p.pricePaise)}</td><td>${formatINR(x.fees)}${d.gstRegistered && x.gst ? `<span style="display:block;font-size:11.5px;color:#8A7C75">+ GST ${formatINR(x.gst)}</span>` : ''}</td>
        <td>${formatINR(x.receive)}</td><td>${formatINR(costs)}</td><td style="font-weight:500">${keep < 0 ? '− ' : ''}${formatINR(Math.abs(keep))}</td><td>${Math.round(margin * 100)}% <span class="pill" style="${TONE[v]};margin-left:6px">${LABEL[v]}</span></td></tr>`;
    }).join('');
    const costed = d.products.filter(p => p.costPaise !== null);
    const keeps = costed.map(p => { const x = perPiece(p.pricePaise, p.gstPct, d.gstRegistered, d.rates); return { keep: x.net - p.costPaise! - ship, price: p.pricePaise }; });
    const avgMargin = keeps.length ? keeps.reduce((s, k) => s + k.keep, 0) / keeps.reduce((s, k) => s + k.price, 0) : null;
    const avgKeep = keeps.length ? keeps.reduce((s, k) => s + k.keep, 0) / keeps.length : 0;
    const fixed = paise(saved.fixedPaise || '0') || 0;
    const losing = keeps.filter(k => k.keep <= 0).length;
    const overall: Verdict = avgMargin === null ? 'amber' : losing || avgMargin < 0 ? 'red' : avgMargin < 0.15 ? 'amber' : 'green';
    return `<div class="card tight" data-testid="tile-summary"><div style="padding:18px 20px 8px"><h3>Your products at a glance</h3><p class="sm muted" style="margin:4px 0 0">From the cost you entered for each product${ship ? `, plus ${formatINR(ship)} shipping per piece from the calculator` : ''}.</p></div>
      ${avgMargin !== null ? `<div style="margin:6px 20px 14px;${TONE[overall]};border-radius:12px;padding:12px 16px;font-size:13.5px" data-testid="text-summary-verdict"><b style="font-weight:500">${LABEL[overall]}.</b> Across your costed products you keep ${Math.round(avgMargin * 100)}% of the price on average${losing ? `, and ${losing} product${losing === 1 ? ' loses' : 's lose'} money on each sale` : ''}.${fixed && avgKeep > 0 ? ` To cover ${formatINR(fixed)} of monthly fixed costs you need about ${Math.ceil(fixed / avgKeep)} sales a month.` : ''}</div>` : ''}
      ${rows ? `<table><thead><tr><th>Product</th><th>Customer pays</th><th>Baksa fees</th><th>You receive</th><th>Your costs</th><th>You keep</th><th>Health</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="sm muted" style="padding:0 20px 20px">Your products show here once you add them.</p>'}</div>`;
  }

  function locked() {
    return `<div class="note b" data-testid="text-growth-locked" style="margin-bottom:18px"><div><b style="font-weight:500">${g?.until ? `Your Growth Studio ended on ${new Date(`${g.until}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'Growth Studio is a yearly upgrade.'}</b> ${g?.until ? 'Renew to keep using the tools.' : 'Unlock the calculator and product summary for your shop.'}
      <a class="lnk" href="/maker/messages" data-go-msg data-testid="button-growth-upgrade">${g?.until ? 'Renew' : 'Ask the Baksa team to upgrade'}</a></div></div>`;
  }
  function render() {
    const d = g!;
    const tiles = (['calc', 'table'] as const).map(k => `<a href="#" data-tile="${k}" data-testid="tile-tab-${k}" class="card" style="text-decoration:none;color:inherit;padding:18px 20px;${tab === k && d.active ? 'border-color:#752F43;box-shadow:0 0 0 3px #F8ECE7' : ''}">
        <div class="cap">Tool</div><h3 style="margin:6px 0 4px">${k === 'calc' ? 'Business health calculator' : 'Product summary'}</h3><p class="sm muted" style="margin:0">${k === 'calc' ? 'Six numbers in, a clear verdict out.' : 'Every product: what the customer pays, what you receive and keep.'}</p></a>`).join('');
    body.innerHTML = `${d.active ? `<p class="xs muted" style="margin:-6px 0 14px" data-testid="text-growth-until">Active until ${esc(new Date(`${d.until}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }))}</p>` : locked()}
      <div class="grid g3" style="margin-bottom:22px;align-items:stretch">${tiles}
        <a href="/maker/buzz-lab" data-go-buzz data-testid="tile-courses" class="card" style="text-decoration:none;color:inherit;padding:18px 20px"><div class="cap">Learn</div><h3 style="margin:6px 0 4px">Courses from Baksa Tales</h3><p class="sm muted" style="margin:0">Mini courses for makers, live and recorded. Paid per course.</p></a></div>
      ${d.active ? (tab === 'calc' ? calcTile(d) : tableTile(d)) : `<div class="card" style="opacity:.55;pointer-events:none" aria-hidden="true">${calcTile(d)}</div>`}`;
    $$<HTMLElement>(body, '[data-tile]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); if (!d.active) return; tab = a.getAttribute('data-tile') as typeof tab; render(); }));
    $<HTMLElement>(body, '[data-go-buzz]')?.addEventListener('click', e => { e.preventDefault(); ctx.navigate('/maker/buzz-lab'); });
    $<HTMLElement>(body, '[data-go-msg]')?.addEventListener('click', e => { e.preventDefault(); ctx.navigate('/maker/messages?subject=' + encodeURIComponent(d.until ? 'Renewing Growth Studio' : 'Upgrading to Growth Studio')); });
    if (d.active && tab === 'calc') { $$<HTMLElement>(body, '[data-c]').forEach(el => el.addEventListener('input', result)); $<HTMLElement>(body, 'select[data-c]')?.addEventListener('change', result); result(); }
  }
  body.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  void (async () => {
    try {
      const supabase = await supabaseClient();
      const t = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
      if (!t) { body.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
      g = await liveApi<Growth>(t, '/maker/growth');
      render();
    } catch (e) { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-growth-error">${esc(e instanceof Error ? e.message : 'Growth Studio could not be loaded.')}</p></div>`; }
  })();
}
