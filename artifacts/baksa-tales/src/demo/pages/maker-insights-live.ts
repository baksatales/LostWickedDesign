/**
 * Maker Insights on real data (roadmap M.10, script 031): views, bag adds,
 * sales and repeat customers for this month, 3 months or the financial year;
 * where shoppers come from; and which products really make money, from the
 * cost the maker entered and Baksa's real fees.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

type Period = 'month' | '3months' | 'year';
interface Prod { id: string; name: string; status: string; pricePaise: number; views: number; bagAdds: number; sold: number; costPaise: number | null; receivePaise: number; keepPaise: number | null }
export interface Insights {
  period: Period; from: string; to: string; trackingSince: string | null; views: number; viewsBefore: number; bagAdds: number;
  sources: Record<string, number>; sold: number; orders: number; giftOrders: number; repeatCustomers: number;
  weeks: { week: string; views: number; orders: number }[]; products: Prod[];
}
const SOURCES: Record<string, string> = { home: 'Gifting moods on the homepage', shop: 'The Baksa Edit (shop)', bea: 'Bea’s suggestions', maker: 'Your maker page', journal: 'Journal stories', gifting: 'Gifting Studio', search: 'Search', direct: 'Direct links (WhatsApp, Instagram…)', other: 'Elsewhere' };
const pct = (a: number, b: number) => b ? `${Math.round(a / b * 100)}%` : '—';
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** A product's money health, from what they keep per piece. Exported for tests. */
export function health(p: Pick<Prod, 'keepPaise' | 'pricePaise'>): { label: string; tone: 'ok' | 'wait' | 'hot' | 'off' } {
  if (p.keepPaise === null) return { label: 'Cost not entered', tone: 'off' };
  if (p.keepPaise < 0) return { label: 'Losing money', tone: 'hot' };
  if (p.keepPaise / p.pricePaise < 0.15) return { label: 'Thin margin', tone: 'wait' };
  return { label: 'Healthy', tone: 'ok' };
}
/** Up to three tips in plain words. Exported for tests. */
export function tips(d: Insights): { tone: 'b' | 's' | 'l'; title: string; text: string }[] {
  const out: { tone: 'b' | 's' | 'l'; title: string; text: string }[] = [];
  const losing = d.products.filter(p => p.keepPaise !== null && p.keepPaise < 0).sort((a, b) => a.keepPaise! - b.keepPaise!)[0];
  if (losing) {
    const fix = Math.ceil((losing.pricePaise + (-losing.keepPaise! * 1.35)) / 5000) * 50; // rough: fees take ~25% of a rise
    out.push({ tone: 'b', title: `${losing.name} loses ${formatINR(-losing.keepPaise!)} a sale.`, text: `Your cost is close to the price. Try around ₹${fix.toLocaleString('en-IN')}, or sell it as a set.` });
  }
  const looked = d.products.filter(p => p.views >= 20 && p.sold === 0).sort((a, b) => b.views - a.views)[0];
  if (looked) out.push({ tone: 'l', title: `${looked.views} people looked at ${looked.name}, none bought yet.`, text: 'Check the photos and price, and that the story says what makes it special.' });
  const best = [...d.products].sort((a, b) => b.sold - a.sold)[0];
  if (best && best.sold >= 2) out.push({ tone: 's', title: `${best.name} is your best seller.`, text: `${best.sold} sold in this period. A gift-ready version or a set could do well too.` });
  if (d.orders >= 3 && d.giftOrders / d.orders >= 0.3) out.push({ tone: 's', title: `Gift orders are ${pct(d.giftOrders, d.orders)} of your sales.`, text: 'Show gift wrapping or a note card in your photos.' });
  return out.slice(0, 3);
}

export function hydrateMakerInsightsLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  const chips = $$<HTMLElement>(head, '.chip');
  const periods: Period[] = ['month', '3months', 'year'];
  chips.forEach((c, i) => { c.style.cursor = 'pointer'; c.setAttribute('data-testid', `chip-period-${periods[i]}`); if (i === 2) c.textContent = 'This year (from April)'; });
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const body = document.createElement('div'); tid(body, 'maker-insights'); content.appendChild(body);
  let period: Period = 'month';

  const token = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };
  const stat = (cap: string, n: string, d: string, id: string) => `<div class="card stat"><div class="cap">${cap}</div><div class="n" data-testid="text-insights-${id}">${n}</div><div class="d">${d}</div></div>`;

  function chart(weeks: Insights['weeks']) {
    if (!weeks.length) return '<p class="sm muted">Nothing to show yet.</p>';
    const W = 560, H = 190, pad = 26, n = weeks.length, bw = Math.max(6, Math.min(28, (W - pad * 2) / n / 2.6));
    const maxV = Math.max(1, ...weeks.map(w => w.views)), maxO = Math.max(1, ...weeks.map(w => w.orders));
    const x = (i: number) => pad + (i + 0.5) * ((W - pad * 2) / n);
    const bars = weeks.map((w, i) => `<rect x="${x(i) - bw / 2}" y="${H - pad - (w.views / maxV) * (H - pad * 2)}" width="${bw}" height="${(w.views / maxV) * (H - pad * 2)}" rx="3" fill="#E8D5CC"><title>${esc(day(w.week))}: ${w.views} views</title></rect>`).join('');
    const pts = weeks.map((w, i) => `${x(i)},${H - pad - (w.orders / maxO) * (H - pad * 2)}`).join(' ');
    const dots = weeks.map((w, i) => `<circle cx="${x(i)}" cy="${H - pad - (w.orders / maxO) * (H - pad * 2)}" r="3.5" fill="#752F43"><title>${esc(day(w.week))}: ${w.orders} orders</title></circle>`).join('');
    const labels = weeks.map((w, i) => (n <= 8 || i % Math.ceil(n / 8) === 0) ? `<text x="${x(i)}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#8A7C75">${esc(day(w.week))}</text>` : '').join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Views and orders by week">${bars}<polyline points="${pts}" fill="none" stroke="#752F43" stroke-width="2"/>${dots}${labels}</svg>
      <div class="row xs muted" style="gap:16px;margin-top:6px"><span><i style="display:inline-block;width:10px;height:10px;background:#E8D5CC;border-radius:2px;margin-right:6px"></i>Views (up to ${maxV} a week)</span><span><i style="display:inline-block;width:10px;height:3px;background:#752F43;margin-right:6px;vertical-align:middle"></i>Orders (up to ${maxO} a week)</span></div>`;
  }

  function render(d: Insights) {
    chips.forEach((c, i) => c.classList.toggle('on', periods[i] === period));
    const counting = d.trackingSince ? `Counting views since ${day(d.trackingSince)}` : 'Views are counted from today';
    const change = d.viewsBefore ? Math.round((d.views - d.viewsBefore) / d.viewsBefore * 100) : null;
    const srcTotal = Object.values(d.sources).reduce((a, b) => a + b, 0);
    const srcRows = Object.entries(d.sources).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div style="margin-bottom:12px"><div class="row" style="justify-content:space-between;font-size:13.5px;margin-bottom:5px"><span>${esc(SOURCES[k] ?? k)}</span><span class="muted">${v}</span></div><div class="bar"><i style="width:${v / srcTotal * 100}%"></i></div></div>`).join('');
    const tone = { ok: 't-ok', wait: 't-wait', hot: 't-hot', off: '' };
    const rows = d.products.map(p => { const h = health(p);
      return `<tr data-testid="row-insights-${esc(p.id)}"><td>${esc(p.name)}${p.status !== 'live' ? ` <span class="xs muted">(${p.status === 'review' ? 'in review' : 'changes asked'})</span>` : ''}</td><td>${p.views}</td><td>${p.bagAdds}</td><td>${p.sold}</td><td>${formatINR(p.pricePaise)}</td>
        <td title="You receive ${esc(formatINR(p.receivePaise))} after Baksa's fees${p.costPaise !== null ? `, minus your cost of ${esc(formatINR(p.costPaise))}` : ''}">${p.keepPaise === null ? '—' : `${p.keepPaise < 0 ? '− ' : ''}${formatINR(Math.abs(p.keepPaise))}`}</td>
        <td><span class="pill ${tone[h.tone]}"${h.tone === 'off' ? ' style="background:#F0E8DE;color:#71645E"' : ''}>${h.label}</span></td></tr>`; }).join('');
    const t = tips(d);
    body.innerHTML = `
      <div class="grid g4">
        ${stat('Saw your products', String(d.views), change === null ? esc(counting) : `<span class="${change >= 0 ? 'up' : ''}">${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}%</span> vs the period before`, 'views')}
        ${stat('Added to bag', String(d.bagAdds), d.views ? `${pct(d.bagAdds, d.views)} of views` : 'from the product page', 'bag')}
        ${stat('Bought', String(d.sold), d.bagAdds ? `${pct(d.orders, d.bagAdds)} of bag adds` : `${d.orders} order${d.orders === 1 ? '' : 's'}`, 'sold')}
        ${stat('Came back to buy again', String(d.repeatCustomers), 'repeat customers', 'repeat')}</div>
      <div class="grid" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);align-items:start;margin:24px 0">
        <div class="card"><div class="ch"><h3>Views and orders</h3><span class="xs muted">by week</span></div>${chart(d.weeks)}</div>
        <div class="card" data-testid="card-insights-sources"><div class="ch"><h3>How people find you</h3></div>${srcRows || `<p class="sm muted">Shows once people look at your pieces. ${esc(counting)}.</p>`}</div></div>
      <div class="card tight"><div class="row" style="justify-content:space-between;padding:18px 20px 6px"><h3>Which products make you money</h3><span class="xs muted">From the cost you entered for each product, after Baksa’s fees</span></div>
        ${rows ? `<table><thead><tr><th>Product</th><th>Views</th><th>Bag adds</th><th>Sold</th><th>Price</th><th>You keep, each</th><th>Health</th></tr></thead><tbody>${rows}</tbody></table>`
          : '<p class="sm muted" style="padding:6px 20px 20px">Your products show here once they are live or in review.</p>'}</div>
      ${t.length ? `<div class="grid g3" style="margin-top:24px">${t.map(x => `<div class="note ${x.tone}"><div><b style="font-weight:500">${esc(x.title)}</b><br>${esc(x.text)}</div></div>`).join('')}</div>` : ''}
      <p class="xs muted" style="margin-top:18px">${esc(counting)}. A visitor counts once a day for each piece; your own visits don’t count. No names or contact details are recorded.</p>`;
  }

  async function load() {
    body.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
    try {
      const t = await token();
      if (!t) { body.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
      render(await liveApi<Insights>(t, `/maker/insights?period=${period}`));
    } catch (e) { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-insights-error">${esc(e instanceof Error ? e.message : 'Your insights could not be loaded.')}</p></div>`; }
  }
  chips.forEach((c, i) => c.addEventListener('click', () => { period = periods[i]!; void load(); }));
  void load();
}
