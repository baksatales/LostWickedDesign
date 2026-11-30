/**
 * Maker Home on real data (roadmap M.6). Built from what the other maker pages
 * already load: orders (what to pack and send, late ones first), products (fix
 * and resubmit, running low), the maker page, Settings and Earnings. Every
 * number is the maker's own; nothing here is sample data.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';
import type { MakerOrder } from './maker-orders-live';
import type { MakerProductsPayload } from './maker-add-product-live';

interface Page { status: 'published' | 'draft' | 'review' | 'changes'; reviewNote: string; current: { portrait: string; story: string; displayName: string } }
interface Settings { pickup: { address: string; dispatchDays: number | null }; holiday: { from: string | null; until: string | null; takeOrders: boolean; pausedNow: boolean }; payout: { accountReady: boolean; details: unknown | null } }
interface EarningLine { createdAt: string; stage: string; payoutAfter: string | null; split: { sale: number; payout: number } }
interface Earnings { accountReady: boolean; orders: EarningLine[] }
interface Task { tone: 'hot' | 'do' | 'info'; title: string; detail: string; action: string; go: string; img?: string | null }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
const first = (name: string) => name.trim().split(/\s+/)[0] || 'the buyer';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What needs the maker, most urgent first. Exported for tests. */
export function homeTasks(orders: MakerOrder[], products: MakerProductsPayload['products'], page: Page | null, settings: Settings | null, today = todayIST(),
  threads: { id: string; subject: string; unread: number; last: { author: string } | null }[] = [],
  opps: { title: string; status: string; expired: boolean; answerBy: string | null }[] = []): Task[] {
  const t: Task[] = [];
  for (const m of threads.filter(x => x.unread)) t.push({ tone: 'hot', title: `${m.last?.author ?? 'The Baksa team'} replied`, detail: m.subject, action: 'Read it', go: `/maker/messages?thread=${m.id}` });
  for (const o of opps.filter(x => x.status === 'open' && !x.expired)) t.push({ tone: 'do', title: `New opportunity: ${o.title}`, detail: o.answerBy ? `Answer by ${day(o.answerBy)}` : 'From the Baksa team', action: 'See it', go: '/maker/opportunities' });
  const paid = orders.filter(o => o.paymentStatus === 'paid');
  for (const o of paid) {
    const late = o.dispatchBy < today;
    const gift = o.giftNote ? ' · it’s a gift, print the note' : '';
    const item = `${o.productName}${o.quantity > 1 ? ` ×${o.quantity}` : ''}`;
    if (o.status === 'new') t.push({ tone: late ? 'hot' : 'do', title: `Pack ${first(o.deliveryName)}’s order`, detail: `${item}${gift} · ${late ? `was due to go on ${day(o.dispatchBy)}` : `send by ${day(o.dispatchBy)}`}`, action: 'Pack it', go: `/maker/orders?open=${o.id}`, img: o.productImage });
    else if (o.status === 'packed') t.push({ tone: late ? 'hot' : 'do', title: `Hand ${first(o.deliveryName)}’s order to the courier`, detail: `${item} · ${late ? `was due to go on ${day(o.dispatchBy)}` : `send by ${day(o.dispatchBy)}`}`, action: 'Add tracking', go: `/maker/orders?open=${o.id}`, img: o.productImage });
    else if (o.status === 'problem' || o.status === 'delayed') t.push({ tone: 'hot', title: `${first(o.deliveryName)}’s order is ${o.status === 'problem' ? 'stuck' : 'delayed'}`, detail: `${item}${o.issueNote ? ` · “${o.issueNote}”` : ''}`, action: 'Open', go: `/maker/orders?open=${o.id}`, img: o.productImage });
  }
  for (const p of products.filter(x => x.status === 'changes')) t.push({ tone: 'hot', title: `Fix ${p.name}`, detail: p.reviewNote ? `The Baksa team asked: “${p.reviewNote}”` : 'The Baksa team asked for a change before it goes live.', action: 'Fix it', go: `/maker/products/new?id=${p.id}`, img: p.images[0] });
  if (page?.status === 'changes') t.push({ tone: 'hot', title: 'Update your maker page', detail: page.reviewNote ? `The Baksa team asked: “${page.reviewNote}”` : 'The Baksa team asked for a change.', action: 'Edit page', go: '/maker/page' });
  for (const p of products.filter(x => x.status === 'live' && !x.madeToOrder && x.stock <= 1)) t.push({ tone: 'do', title: p.stock ? `Only 1 ${p.name} left` : `${p.name} is sold out`, detail: 'Update the stock if you have more, so people can keep buying it.', action: 'Update stock', go: '/maker/products', img: p.images[0] });
  for (const p of products.filter(x => x.status === 'draft')) t.push({ tone: 'info', title: `Finish ${p.name || 'your new product'}`, detail: 'It’s saved as a draft. Send it for review when it’s ready.', action: 'Finish', go: `/maker/products/new?id=${p.id}`, img: p.images[0] });
  if (settings && !settings.payout.details && !settings.payout.accountReady) t.push({ tone: 'do', title: 'Add your bank details', detail: 'So we can send you the money from your sales.', action: 'Add them', go: '/maker/settings' });
  if (!products.length) t.push({ tone: 'do', title: 'Add your first product', detail: 'Six short steps. The Baksa team reviews it before it goes live.', action: 'Add a product', go: '/maker/products/new?fresh=1' });
  const rank = { hot: 0, do: 1, info: 2 };
  return t.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** The five things that make a shop complete. Exported for tests. */
export function shopStrength(products: MakerProductsPayload['products'], page: Page | null, settings: Settings | null) {
  const live = products.filter(p => p.status === 'live');
  return [
    { label: 'Maker page photo and story', ok: !!page?.current.portrait && (page.current.story ?? '').trim().length >= 80, go: '/maker/page' },
    { label: 'Bank details for payouts', ok: !!settings && (settings.payout.accountReady || !!settings.payout.details), go: '/maker/settings' },
    { label: 'Pickup address and usual dispatch time', ok: !!settings?.pickup.address && !!settings.pickup.dispatchDays, go: '/maker/settings' },
    { label: 'At least 3 products live', ok: live.length >= 3, go: '/maker/products/new?fresh=1' },
    { label: '3 photos on every live product', ok: live.length > 0 && live.every(p => p.images.length >= 3), go: '/maker/products' },
  ];
}

export function hydrateMakerHomeLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  const eb = $(head, '.eb'); const now = new Date();
  if (eb) eb.textContent = `${DAYS[now.getDay()]}, ${now.getDate()} ${now.toLocaleDateString('en-IN', { month: 'long' })}`;
  const h1 = $(head, 'h1'), sub = $(head, '.sub');
  if (h1) h1.innerHTML = 'Namaste.'; // the design's sample name never shows
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const body = document.createElement('div'); tid(body, 'maker-home'); content.appendChild(body);
  body.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  if (sub) sub.textContent = '';

  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };

  void (async () => {
    const t = await auth();
    if (!t) { body.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
    const opt = <T,>(p: Promise<T>) => p.catch(() => null);
    // Products is the one that must work; the rest fill in what they can (e.g. before a script is run).
    const [prod, ord, page, settings, earn, msgs, opps] = await Promise.all([
      liveApi<MakerProductsPayload>(t, '/maker/products/list').catch((e: unknown) => e instanceof Error ? e : new Error('')),
      opt(liveApi<{ orders: MakerOrder[] }>(t, '/maker/orders')), opt(liveApi<Page>(t, '/maker/page')),
      opt(liveApi<Settings>(t, '/maker/settings')), opt(liveApi<Earnings>(t, '/maker/earnings')),
      opt(liveApi<{ threads: { id: string; subject: string; unread: number; last: { author: string } | null }[] }>(t, '/maker/messages')),
      opt(liveApi<{ opportunities: { title: string; status: string; expired: boolean; answerBy: string | null }[] }>(t, '/maker/opportunities')),
    ]);
    if (prod instanceof Error) { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-home-error">${esc(prod.message || 'Your dashboard could not be loaded.')}</p></div>`; return; }
    const orders = ord?.orders ?? [];
    const name = page?.current.displayName?.trim() || prod.maker.brand;
    if (h1) h1.innerHTML = `Namaste, <em>${esc(name)}.</em>`;
    const tasks = homeTasks(orders, prod.products, page, settings, undefined, msgs?.threads ?? [], opps?.opportunities ?? []);
    if (sub) sub.textContent = !tasks.length ? 'Nothing needs you right now. Everything is buzzing along nicely.'
      : `${tasks.length === 1 ? 'One little thing needs' : `${plural(tasks.length, 'little thing')} need`} you today.${tasks.some(x => x.tone === 'hot') ? '' : ' Everything else is buzzing along nicely.'}`;

    const strength = shopStrength(prod.products, page, settings);
    const done = strength.filter(s => s.ok).length;
    // This month vs last month, from paid (not refunded) sales.
    const month = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const thisM = month(now), lastM = month(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    const sold = (earn?.orders ?? []).filter(o => o.stage !== 'refunded');
    const sales = (m: string) => sold.filter(o => month(new Date(o.createdAt)) === m).reduce((s, o) => s + o.split.sale, 0);
    const salesNow = sales(thisM), salesLast = sales(lastM);
    const change = salesLast ? Math.round((salesNow - salesLast) / salesLast * 100) : null;
    const monthOrders = orders.filter(o => o.paymentStatus === 'paid' && month(new Date(o.createdAt)) === thisM);
    const gifts = monthOrders.filter(o => o.giftNote).length;
    // On time: dispatched on or before the dispatch-by date.
    const sent = orders.map(o => ({ o, at: o.events.find(e => e.status === 'dispatched')?.at })).filter(x => x.at);
    const onTime = sent.filter(x => new Date(x.at!).toISOString().slice(0, 10) <= x.o.dispatchBy).length;
    const live = prod.products.filter(p => p.status === 'live').length;
    // Next money: delivered orders on their way, and when the earliest arrives.
    const coming = sold.filter(o => o.stage === 'window' || o.stage === 'due');
    const comingSum = coming.reduce((s, o) => s + o.split.payout, 0);
    const nextDate = coming.map(o => o.payoutAfter).filter((d): d is string => !!d).sort()[0];
    const ready = earn?.accountReady || settings?.payout.accountReady;
    const payoutLine = !earn ? 'Your earnings will show here.'
      : !coming.length ? 'Money arrives once your orders are delivered and the return window passes.'
      : `${coming.some(o => o.stage === 'due') ? 'Ready to send' : `From ${day(nextDate!)}`}${ready ? ' · to your bank' : settings?.payout.details ? ' · once your payouts are set up' : ' · add your bank details to get it'}`;
    const h = settings?.holiday;

    const tone = { hot: 'background:#F8ECE7;color:#9A2C4C', do: 'background:#FBF1D9;color:#7A5A12', info: 'background:#F0E8DE;color:#71645E' };
    const taskHtml = tasks.slice(0, 8).map((x, i) => `<div class="li" data-testid="home-task-${i}">
        <span class="thumb" style="${tone[x.tone]};${x.img ? '' : 'font-size:16px'}">${x.img ? `<img src="${esc(x.img)}" alt="" style="width:100%;height:100%;object-fit:cover">` : x.tone === 'hot' ? '!' : '•'}</span>
        <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:500">${esc(x.title)}</div><div class="sm muted" style="overflow-wrap:anywhere">${esc(x.detail)}</div></div>
        <a class="btn ${x.tone === 'info' ? 'g' : 'p'} s" href="${esc(x.go)}" data-go="${esc(x.go)}" style="white-space:nowrap">${esc(x.action)}</a></div>`).join('')
      + (tasks.length > 8 ? `<p class="xs muted" style="margin-top:10px">And ${tasks.length - 8} more in Orders and Products.</p>` : '');
    const stat = (cap: string, n: string, d: string, id: string) => `<div class="card stat"><div class="cap">${cap}</div><div class="n" data-testid="text-home-${id}">${n}</div><div class="d">${d}</div></div>`;

    body.innerHTML = `${h?.from && h.until ? `<div class="note ${h.pausedNow ? 'b' : 'l'}" data-testid="text-home-holiday" style="margin-bottom:18px"><div><b style="font-weight:500">Holiday mode${h.pausedNow ? ' is on' : ' is planned'}.</b> ${h.pausedNow ? `Customers can order again after ${day(h.until)}.` : `${day(h.from)} to ${day(h.until)}${h.takeOrders ? ', still taking orders' : ''}.`} <a class="lnk" href="/maker/settings" data-go="/maker/settings">Change</a></div></div>` : ''}
      <div class="grid" style="grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);align-items:start;margin-bottom:24px">
        <div class="card" data-testid="card-home-tasks"><div class="ch"><h3>${tasks.length ? 'Needs you today' : 'All done for today'}</h3>${tasks.length ? `<span class="pill t-hot">${tasks.length}</span>` : ''}</div>
          ${taskHtml || '<p class="sm muted" style="margin-top:8px">New orders and anything the Baksa team asks for will show up here.</p>'}</div>
        <div class="col" style="gap:18px">
          <div class="card"><div class="cap">On its way to you</div><div class="big" style="font-size:40px;margin:10px 0 4px" data-testid="text-home-payout">${formatINR(comingSum)}</div>
            <div class="sm muted">${esc(payoutLine)}</div><div class="row" style="justify-content:space-between;margin-top:14px;font-size:13.5px"><span>${plural(coming.length, 'order')}</span><a class="lnk" href="/maker/earnings" data-go="/maker/earnings">See how it adds up →</a></div></div>
          <div class="card" data-testid="card-home-strength"><div class="ch"><h3>Your shop strength</h3><span class="serif">${done} of ${strength.length}</span></div>
            <div class="bar" style="margin:12px 0 14px"><i style="width:${done / strength.length * 100}%"></i></div>
            ${strength.map(s => `<div class="row" style="gap:10px;padding:5px 0;font-size:13.5px"><span class="ck${s.ok ? ' on' : ''}"></span>${s.ok ? `<span>${esc(s.label)}</span>` : `<a href="${esc(s.go)}" data-go="${esc(s.go)}" style="color:inherit">${esc(s.label)}</a>`}</div>`).join('')}
            <p class="xs muted" style="margin-top:10px">Complete shops show up more in gifting moods and Bea’s suggestions.</p></div></div></div>
      <div class="grid g4">
        ${stat('Sales this month', formatINR(salesNow), change === null ? (salesNow ? 'your first month of sales' : 'no sales yet this month') : `<span class="${change >= 0 ? 'up' : ''}">${change >= 0 ? '↑' : '↓'} ${Math.abs(change)}%</span> vs last month`, 'sales')}
        ${stat('Orders this month', String(monthOrders.length), gifts ? `${plural(gifts, 'is a gift', 'are gifts')} with notes` : 'paid orders', 'orders')}
        ${stat('Live products', String(live), live ? 'in the Baksa shop' : 'add one to start selling', 'live')}
        ${stat('On-time dispatch', sent.length ? `${Math.round(onTime / sent.length * 100)}%` : '—', sent.length ? (onTime / sent.length >= 0.9 ? 'Lovely. Keep it above 90%' : 'Aim for above 90%') : 'shows after your first dispatch', 'ontime')}</div>`;
    $$<HTMLAnchorElement>(body, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
  })();
}
