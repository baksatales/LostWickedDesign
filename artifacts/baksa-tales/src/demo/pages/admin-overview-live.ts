/**
 * Admin Overview (/admin) on real data (roadmap A.2, script 034): what needs
 * the team today, then this month's numbers, weekly sales, best sellers,
 * where shoppers come from, and the latest activity.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { signedInFirstName } from '../admin-name';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

interface Overview {
  salesMonth: number; salesLastMonth: number; ordersMonth: number; ordersLastMonth: number; visitorsMonth: number; trackingSince: string | null;
  dueToMakers: number; dueManual: number;
  attention: { listings: number; oldestListing: string | null; lateOrders: { ref: string; product: string; maker: string }[]; problemOrders: number; toDeliver: number;
    applications: number; applicationCities: string[]; pageReviews: number; makerMessages: number; contactMessages: number; briefs: number; opportunityAnswers: number; payoutAccounts: number };
  weeks: { week: string; sales: number }[]; bestSellers: { product: string; slug: string; maker: string; revenue: number; sold: number }[];
  sources: Record<string, number>; activity: { kind: string; text: string; by: string; at: string }[]; counts: { liveProducts: number; liveMakers: number };
}
const SOURCES: Record<string, string> = { home: 'Homepage gifting moods', shop: 'The Baksa Edit (shop)', bea: 'Bea’s suggestions', maker: 'Maker pages', journal: 'Journal', gifting: 'Gifting Studio', search: 'Search', direct: 'Direct links', other: 'Elsewhere' };
const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : m < 2880 ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
const days = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5));
const short = (p: number) => p >= 1e7 ? `₹${(p / 1e7).toFixed(1)}L` : p >= 1e5 ? `₹${Math.round(p / 1e5)}k` : formatINR(p);

/** "Needs your attention" items, most urgent first. Exported for tests. */
export function attentionItems(a: Overview['attention']): { text: string; detail: string; action: string; go: string; hot: boolean }[] {
  const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
  const out: { text: string; detail: string; action: string; go: string; hot: boolean }[] = [];
  if (a.lateOrders.length) out.push({ text: `${n(a.lateOrders.length, 'order')} past ${a.lateOrders.length === 1 ? 'its' : 'their'} dispatch date`, detail: a.lateOrders.slice(0, 3).map(o => `${o.product} (${o.maker})`).join(' · '), action: 'Open orders', go: '/admin/orders', hot: true });
  if (a.problemOrders) out.push({ text: `${n(a.problemOrders, 'order')} delayed or with a problem`, detail: 'A maker flagged it', action: 'Open orders', go: '/admin/orders', hot: true });
  if (a.listings) out.push({ text: `${n(a.listings, 'listing')} waiting for review`, detail: a.oldestListing ? `Oldest is ${days(a.oldestListing)} day${days(a.oldestListing) === 1 ? '' : 's'} old` : '', action: 'Review now', go: '/admin/reviews', hot: false });
  if (a.makerMessages) out.push({ text: `${n(a.makerMessages, 'maker conversation')} with unread messages`, detail: '', action: 'Read', go: '/admin/messages/makers', hot: false });
  if (a.toDeliver) out.push({ text: `${n(a.toDeliver, 'order')} on the way`, detail: 'Mark them delivered when the courier confirms', action: 'Open orders', go: '/admin/orders', hot: false });
  if (a.applications) out.push({ text: `${n(a.applications, 'vendor application')}`, detail: a.applicationCities.slice(0, 3).join(', '), action: 'See applications', go: '/admin/makers/applications', hot: false });
  if (a.pageReviews) out.push({ text: `${n(a.pageReviews, 'maker page')} waiting for review`, detail: '', action: 'Review pages', go: '/admin/makers', hot: false });
  if (a.payoutAccounts) out.push({ text: `${n(a.payoutAccounts, 'maker')} sent bank details for payouts`, detail: 'Create their Razorpay linked account', action: 'Set up payouts', go: '/admin/payouts', hot: false });
  if (a.opportunityAnswers) out.push({ text: `${n(a.opportunityAnswers, 'maker')} said yes to an opportunity`, detail: 'Record what happens next', action: 'Opportunities', go: '/admin/opportunities', hot: false });
  if (a.briefs) out.push({ text: `${n(a.briefs, 'new corporate brief')}`, detail: '', action: 'Open briefs', go: '/admin/enquiries', hot: false });
  if (a.contactMessages) out.push({ text: `${n(a.contactMessages, 'new message')} from the Contact page`, detail: '', action: 'Read', go: '/admin/messages', hot: false });
  return out;
}

let nameCache = '';
export function hydrateAdminOverviewLive(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-overview');
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const head = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb" data-greet data-testid="text-greeting">${greet}${nameCache ? `, ${esc(nameCache)}` : ''}</span></div><h1>Here’s how the hive is doing.</h1>
    <p class="sub">Everything that needs you today, then this month’s numbers.</p></div>
    <div class="row"><button type="button" class="btn g" data-reload data-testid="button-overview-reload">Refresh</button></div></div>`;
  // "Good afternoon, Rithin": the signed-in team member's name (bug #17).
  void signedInFirstName().then(name => { if (name) content.querySelectorAll<HTMLElement>('[data-greet]').forEach(e => { e.textContent = `${greet}, ${name}`; }); nameCache = name; });
  const stat = (cap: string, n: string, d: string, id: string) => `<div class="card" style="padding:18px 20px"><div class="xs muted" style="text-transform:uppercase;letter-spacing:.16em;font-size:10px">${cap}</div>
    <div style="font-family:'Bodoni Moda',serif;font-size:30px;margin:8px 0 4px;color:#3A1824" data-testid="text-overview-${id}">${n}</div><div class="xs muted">${d}</div></div>`;

  function render(o: Overview) {
    const change = o.salesLastMonth ? Math.round((o.salesMonth - o.salesLastMonth) / o.salesLastMonth * 100) : null;
    const items = attentionItems(o.attention);
    const max = Math.max(1, ...o.weeks.map(w => w.sales)), total8 = o.weeks.reduce((s, w) => s + w.sales, 0);
    const bars = o.weeks.map(w => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px" title="${esc(formatINR(w.sales))}"><div style="width:70%;height:${Math.max(2, w.sales / max * 140)}px;background:#752F43;border-radius:4px 4px 0 0;opacity:${w.sales ? 1 : .25}"></div>
      <span style="font-size:10px;color:#8A7C75">${esc(new Date(`${w.week}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}</span></div>`).join('');
    const srcTotal = Object.values(o.sources).reduce((a, b) => a + b, 0);
    content!.innerHTML = `${head}
      <div class="grid g4" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px">
        ${stat('Sales this month', formatINR(o.salesMonth), change === null ? 'paid orders, incl. delivery' : `${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}% vs last month`, 'sales')}
        ${stat('Orders', String(o.ordersMonth), o.ordersMonth ? `avg ${formatINR(Math.round(o.salesMonth / o.ordersMonth))}` : `${o.ordersLastMonth} last month`, 'orders')}
        ${stat('Visitors', String(o.visitorsMonth), o.visitorsMonth ? `${Math.round(o.ordersMonth / o.visitorsMonth * 1000) / 10}% buy something` : o.trackingSince ? 'who looked at a product' : 'counted once script 031 runs', 'visitors')}
        ${stat('Due to makers', formatINR(o.dueToMakers), o.dueManual ? `${o.dueManual} maker${o.dueManual === 1 ? ' needs' : 's need'} a payout account` : 'sent after the return window', 'due')}</div>
      <div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:18px;margin-top:18px;align-items:start">
        <div class="card" data-testid="card-attention"><div class="row" style="justify-content:space-between"><h3>Needs your attention</h3>${items.length ? `<span class="pill" style="background:#F8ECE7;color:#9A2C4C">${items.length} thing${items.length === 1 ? '' : 's'}</span>` : ''}</div>
          ${items.length ? items.map(x => `<div class="row" style="justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid #F0E8DE"><div style="min-width:0"><div style="font-size:14px;${x.hot ? 'color:#9A2C4C;font-weight:500' : ''}">${esc(x.text)}</div>${x.detail ? `<div class="xs muted" style="overflow-wrap:anywhere">${esc(x.detail)}</div>` : ''}</div>
            <a class="btn g s" href="${esc(x.go)}" data-go="${esc(x.go)}" style="white-space:nowrap">${esc(x.action)}</a></div>`).join('') : '<p class="sm muted" style="margin-top:10px" data-testid="text-overview-clear">All clear. Nothing needs you right now.</p>'}</div>
        <div class="card"><div class="row" style="justify-content:space-between"><h3>Sales, last 8 weeks</h3><span class="xs muted">${esc(formatINR(total8))}</span></div>
          <div style="display:flex;align-items:flex-end;gap:6px;height:170px;margin-top:14px">${bars}</div></div></div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin-top:18px;align-items:start">
        <div class="card"><h3>Best sellers this month</h3>${o.bestSellers.length ? o.bestSellers.map(b => `<div class="row" style="justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid #F0E8DE"><div style="min-width:0"><div style="font-size:13.5px">${esc(b.product)}</div><div class="xs muted">${esc(b.maker)}</div></div><div style="text-align:right"><div style="font-size:13.5px">${esc(short(b.revenue))}</div><div class="xs muted">${b.sold} sold</div></div></div>`).join('') : '<p class="sm muted" style="margin-top:8px">No sales yet this month.</p>'}</div>
        <div class="card"><h3>Where shoppers come from</h3><p class="xs muted" style="margin:2px 0 10px">Product views this month</p>${srcTotal ? Object.entries(o.sources).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div style="margin-bottom:10px"><div class="row" style="justify-content:space-between;font-size:13px;margin-bottom:4px"><span>${esc(SOURCES[k] ?? k)}</span><span class="muted">${v}</span></div><div style="height:6px;background:#F0E8DE;border-radius:9px"><i style="display:block;height:100%;width:${v / srcTotal * 100}%;background:#752F43;border-radius:9px"></i></div></div>`).join('') : '<p class="sm muted">Shows once shoppers look at products.</p>'}</div>
        <div class="card"><h3>Latest activity</h3>${o.activity.length ? o.activity.map(a => `<div class="row" style="gap:10px;padding:9px 0;border-bottom:1px solid #F0E8DE;align-items:flex-start"><span style="width:26px;height:26px;border-radius:50%;background:#F8ECE7;color:#752F43;display:inline-flex;align-items:center;justify-content:center;font-size:11px;flex:none">${esc((a.by.trim()[0] ?? '·').toUpperCase())}</span><div style="min-width:0"><div style="font-size:13px;overflow-wrap:anywhere">${esc(a.text)}</div><div class="xs muted">${esc(ago(a.at))}</div></div></div>`).join('') : '<p class="sm muted">Nothing yet.</p>'}</div></div>
      <p class="xs muted" style="margin-top:16px">${o.counts.liveMakers} maker${o.counts.liveMakers === 1 ? '' : 's'} and ${o.counts.liveProducts} product${o.counts.liveProducts === 1 ? '' : 's'} live on Baksa Tales.</p>`;
    $$<HTMLAnchorElement>(content!, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
    $<HTMLElement>(content!, '[data-reload]')?.addEventListener('click', () => void load());
    // Sidebar badges with real counts (the design's numbers are samples).
    const badge = (re: RegExp, n: number) => { const l = $$<HTMLAnchorElement>(ctx.root, 'aside a.it').find(x => re.test(x.textContent ?? '')); const ct = l?.querySelector<HTMLElement>('.ct'); if (ct) { ct.setAttribute('data-live', ''); ct.textContent = String(n); ct.style.display = n ? '' : 'none'; } };
    badge(/^\s*Orders/, o.attention.lateOrders.length + o.attention.problemOrders); badge(/Listing reviews/, o.attention.listings);
    badge(/Vendor applications/, o.attention.applications); badge(/Corporate enquiries/, o.attention.briefs);
  }
  async function load() {
    try {
      const supabase = await supabaseClient();
      const t = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
      if (!t) { content!.innerHTML = head + '<div class="card"><p class="muted">Sign in with your Baksa operator account.</p></div>'; return; }
      render(await liveApi<Overview>(t, '/admin/dashboard'));
    } catch (e) { content!.innerHTML = head + `<div class="card"><p class="muted" data-testid="text-overview-error">${esc(e instanceof Error ? e.message : 'The overview could not be loaded.')}</p></div>`; $<HTMLElement>(content!, '[data-reload]')?.addEventListener('click', () => void load()); }
  }
  content.innerHTML = head + '<div class="card"><p class="muted">Loading…</p></div>';
  void load();
}
