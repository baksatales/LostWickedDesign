import { $, $$, BTN_OUTLINE, byText, cloneEl, type Ctx, esc, fieldError, norm, on, pillGroup, setStyle, setVisible, styleOf, tid } from '../dom';
import {
  HEALTH_LABEL, ORDER_STEP_LABEL, TODAY, emptyDraft, formatINR, getState, growthHealth, imgUrl, makerEarnings, makerOrders,
  productById, purgeDemo, respondOpp, salePreview, setStock, subscribe, update, validateProposal, type ProductDraft,
} from '../store';
import { sampleApi, SampleApiSkippedError } from '../sample-api';
import type { DemoOrder, DemoProduct } from '../catalog';
import type { ProductStatus } from '../domain';

/** Demo maker IDs — both short (store) and full UUID (Supabase seed). */
const DEMO_IDS = new Set([
  'm1', 'm2', 'm3', 'm4',
  '11111111-1111-4111-8111-000000000001',
  '11111111-1111-4111-8111-000000000002',
  '11111111-1111-4111-8111-000000000003',
  '11111111-1111-4111-8111-000000000004',
]);

/**
 * Unconditionally hides sample-data indicators and zeros placeholder numbers.
 * Mirrors clearAdminSampleData in admin.ts — no session gate, runs on every maker page.
 */
function clearMakerSampleData(root: HTMLElement) {
  $$(root, '.sample').forEach(el => { (el as HTMLElement).style.display = 'none'; });
  $$(root, 'aside nav a .ct').forEach(ct => { ct.textContent = '0'; });
  $$(root, '.card.stat').forEach(card => {
    const n = $(card as HTMLElement, '.n'); if (n) n.textContent = '—';
    const d = $(card as HTMLElement, '.d'); if (d) d.textContent = '';
  });
  $$(root, 'a.card').forEach(card => {
    const serif = $(card as HTMLElement, '.serif'); if (serif) serif.textContent = '—';
    const sub = $(card as HTMLElement, '.xs.muted'); if (sub) sub.textContent = '';
  });
  // Remove seeded demo store state so real-user data is not polluted
  try { localStorage.removeItem('baksa-approved-demo-v1'); } catch { /* ignore */ }
  purgeDemo();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const d = (iso: string) => new Date(iso + 'T00:00:00Z');
export const shortDate = (iso: string) => `${d(iso).getUTCDate()} ${MONTHS[d(iso).getUTCMonth()]}`;
export const longDate = (iso: string) => `${DAYS[d(iso).getUTCDay()]} ${shortDate(iso)}`;
const minus = (p: number) => `− ${formatINR(p)}`;


/* ------------------------------------------------------------------ Home */
export function hydrateMakerHome(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);
  // Sample-only cards (shop strength ticks, stall "Corner A2", class and edit placeholders):
  // hidden until each is built on real data (roadmap P.26).
  const sampleCard = (re: RegExp) => $$(root, '.card').filter(c => re.test(norm(c.textContent)));
  sampleCard(/^Your shop strength/).forEach(c => { c.style.display = 'none'; });
  const promos = $$(root, '.grid.g3')[0];
  if (promos && /Kala Sam|Buzz Lab|From the Baksa team/.test(norm(promos.textContent))) promos.style.display = 'none';

  // Fix date and greeting unconditionally (always show correct date for real user)
  const eb = $(root, '.eb');
  if (eb) {
    const now = new Date();
    eb.textContent = `${DAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  }

  const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  let email: string | null = null;
  try { if (sessionKey) email = JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.user?.email ?? null; } catch { /* */ }
  const displayName = email ? email.split('@')[0] : null;

  // Replace greeting name in <h1>Namaste, <em>Tathaastu.</em></h1>
  const em = $(root, 'h1 em');
  if (em) em.textContent = displayName ? `${displayName}.` : '';

  // Replace subtitle with neutral copy
  const sub = $(root, 'p.sub');
  if (sub) sub.textContent = 'Your dashboard is ready. Add your products and orders will appear here.';

  // Clear the "Needs you today" card — template HTML is malformed (not all items are wrapped in .li)
  // so wipe everything after the header row and rebuild dynamically
  const needsCard = $$(root, '.card').find(c => $(c, 'h3')?.textContent?.includes('Needs you'));
  const ch = needsCard && $(needsCard, '.ch');
  if (needsCard && ch) {
    // Remove everything in the card except the .ch header row
    Array.from(needsCard.children).forEach(el => { if (el !== ch) el.remove(); });
    const pill = $(ch, '.pill');
    if (pill) pill.textContent = '0';
    const h3 = $(ch, 'h3');
    if (h3) h3.textContent = 'Nothing needs you today';
  }

  // Zero the hardcoded payout card
  const payoutCap = $$(root, '.cap').find(el => norm(el.textContent) === 'Next payout');
  const payoutCard = payoutCap?.closest('.card') as HTMLElement | null;
  if (payoutCard) {
    const big = $(payoutCard, '.big');
    if (big) big.textContent = '₹0';
    const divs = Array.from(payoutCard.querySelectorAll<HTMLElement>(':scope > div'));
    const dateLine = divs.find(d => !d.classList.contains('cap') && !d.classList.contains('big') && !d.classList.contains('row') && d.style.height !== '1px');
    if (dateLine) dateLine.textContent = 'Nothing due yet';
    const ordersSpan = $(payoutCard, '.row span');
    if (ordersSpan) ordersSpan.textContent = '0 orders';
  }

  const main = $(root, 'main') ?? root;
  const serverNotice = document.createElement('p');
  serverNotice.setAttribute('role', 'status');
  serverNotice.style.cssText = 'margin: 0 0 16px; padding: 10px 14px; border-radius: 12px;';
  main.insertBefore(serverNotice, main.firstChild);
  type ServerOrder = { id: string; productId: string; makerId: string; qty: number; amountPaise: number; customer: string; city: string; date: string; status: DemoOrder['status']; courier: string; tracking: string; deliveredOn: string | null; settled: boolean; issue: string };
  let serverEarnings: { nextPayoutPaise: number; nextPayoutDate: string } | null = null;
  let alive = true;
  const paint = () => {
    const s = getState();
    const payout = byText(main, 'span', 'Next payout')?.nextElementSibling;
    if (payout) {
      const [amt, when] = $$(payout, 'span');
      amt.textContent = serverEarnings ? formatINR(serverEarnings.nextPayoutPaise) : '—';
      when.textContent = serverEarnings ? (serverEarnings.nextPayoutPaise ? `On ${longDate(serverEarnings.nextPayoutDate.slice(0, 10))}` : 'Nothing due yet') : '—';
      tid(amt, 'text-next-payout');
    }
    const prod = byText(main, 'span', 'Products')?.nextElementSibling;
    if (prod) {
      const mine = s.products.filter(p => !DEMO_IDS.has(p.makerId));
      const live = mine.filter(p => p.status === 'live').length, ch = mine.filter(p => p.status === 'changes').length, wait = mine.filter(p => p.status === 'review').length;
      const [a, b] = $$(prod, 'span'); a.textContent = `${live} live`; b.textContent = `${ch ? `${ch} needs changes` : 'none need changes'}, ${wait ? `${wait} waiting` : 'none waiting'}`;
    }
    const opp = byText(main, 'span', 'New opportunities')?.nextElementSibling;
    if (opp) { const open = s.opps.filter(o => !DEMO_IDS.has(o.makerId) && o.status === 'open'); $$(opp, 'span')[0].textContent = String(open.length); }
    // Rebuild attention items dynamically in the needsCard
    const card = $$(root, '.card').find(c => $(c, 'h3')?.textContent?.includes('Needs you') || $(c, 'h3')?.textContent?.includes('Nothing needs'));
    const cardH3 = card && $(card, 'h3');
    const cardPill = card && $(card, '.pill');
    if (card) {
      Array.from(card.children).forEach(el => { if (!el.classList.contains('ch')) el.remove(); });
      const attentionOrder = s.orders.find(o => ['problem', 'delayed'].includes(o.status));
      const newOrder = s.orders.find(o => o.status === 'new');
      const packedOrder = s.orders.find(o => o.status === 'packed');
      const items: Array<{ label: string; route: string; btnText: string }> = [];
      if (attentionOrder) items.push({ label: `Resolve order ${attentionOrder.id}`, route: '/maker/orders', btnText: 'Go to orders' });
      else if (newOrder) items.push({ label: `Pack order ${newOrder.id}`, route: '/maker/orders', btnText: 'Pack it' });
      if (packedOrder) items.push({ label: `Add tracking for ${packedOrder.id}`, route: '/maker/orders', btnText: 'Add tracking' });
      items.forEach(({ label, route, btnText }) => {
        const li = document.createElement('div');
        li.className = 'li';
        li.style.cssText = 'display:flex;align-items:center;gap:14px;padding:10px 0;border-top:1px solid #EDE8E1';
        li.innerHTML = `<span class="thumb" style="width:40px;height:40px;background:#F8ECE7;flex-shrink:0"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="#752F43" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h12l-1 10.5H5zM7.5 7V5.5a2.5 2.5 0 0 1 5 0V7"/></svg></span><div style="flex:1;font-size:14.5px;font-weight:500">${esc(label)}</div><a class="btn p s" href="#" data-route="${esc(route)}">${esc(btnText)}</a>`;
        card.appendChild(li);
      });
      if (cardH3) cardH3.textContent = items.length ? `Needs you today` : 'Nothing needs you today';
      if (cardPill) { cardPill.textContent = String(items.length); cardPill.style.display = items.length ? '' : 'none'; }
    }
  };
  paint();
  if (supabaseUrl && anonKey) {
    serverNotice.remove();
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
    const token: string = session?.access_token ?? anonKey;
    const uid: string = session?.user?.id ?? '';
    const base = supabaseUrl.replace(/\/$/, '');
    const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}` };
    fetch(`${base}/rest/v1/makers?owner_user_id=eq.${uid}&select=id&limit=1`, { headers })
      .then(r => r.json())
      .then(async (mkrs: Array<{ id: string }>) => {
        if (!alive || !mkrs?.length) return;
        const makerId = mkrs[0].id;
        const rows: Array<{ id: string; product_id: string; buyer_name: string; buyer_city: string; qty: number; amount_paise: number; status: string; courier: string | null; tracking: string | null; delivered_on: string | null; settled: boolean; created_at: string }> =
          await fetch(`${base}/rest/v1/orders?maker_id=eq.${makerId}&select=id,product_id,buyer_name,buyer_city,qty,amount_paise,status,courier,tracking,delivered_on,settled,created_at&order=created_at.desc&limit=50`, { headers }).then(r => r.json()).catch(() => []);
        if (!alive || !Array.isArray(rows)) return;
        update(state => ({
          ...state,
          orders: [...state.orders.filter(o => o.makerId !== makerId), ...rows.map(o => ({
            id: o.id, productId: o.product_id, makerId,
            qty: o.qty, amountPaise: o.amount_paise,
            customer: o.buyer_name, city: o.buyer_city,
            date: o.created_at.slice(0, 10),
            status: o.status as DemoOrder['status'],
            courier: o.courier ?? undefined, tracking: o.tracking ?? undefined,
            deliveredOn: o.delivered_on?.slice(0, 10) ?? null,
            settled: o.settled,
          }))],
        }));
        paint();
      })
      .catch(() => { /* network error — paint with empty orders */ });
    ctx.cleanups.push(subscribe(paint), () => { alive = false; });
    return;
  }
  const hasSupabaseSession = !!Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  if (hasSupabaseSession) { serverNotice.remove(); ctx.cleanups.push(subscribe(paint)); return; }
  Promise.all([
    sampleApi<{ sample: true; orders: ServerOrder[] }>('/sample/maker/orders'),
    sampleApi<{ sample: true; nextPayoutPaise: number; nextPayoutDate: string }>('/sample/maker/earnings'),
  ])
    .then(([ordersResult, earnings]) => {
      if (!alive) return;
      serverEarnings = earnings;
      update(state => ({
        ...state,
        orders: [...state.orders.filter(order => order.makerId !== 'm1'), ...ordersResult.orders.map(order => ({
          id: order.id, productId: order.productId, makerId: order.makerId === 'tathaastu' ? 'm1' : 'm2',
          qty: order.qty, amountPaise: order.amountPaise, customer: order.customer, city: order.city,
          date: order.date.slice(0, 10), status: order.status, courier: order.courier || undefined,
          tracking: order.tracking || undefined, deliveredOn: order.deliveredOn?.slice(0, 10) ?? null,
          settled: order.settled, issue: order.issue || undefined,
        }))],
      }));
      serverNotice.textContent = 'Needs-attention orders and payout totals are loaded from your secure sample workspace.';
      serverNotice.style.background = '#F1F7F4'; serverNotice.style.color = '#2C4640';
    })
    .catch(error => {
      if (!alive || error instanceof SampleApiSkippedError) return;
      serverNotice.setAttribute('role', 'alert');
      serverNotice.textContent = error instanceof Error ? error.message : 'The server dashboard data could not be loaded.';
      serverNotice.style.background = '#F7D9CF'; serverNotice.style.color = '#8E2A22';
    });
  ctx.cleanups.push(subscribe(paint), () => { alive = false; });
}

/* ------------------------------------------------------------------ Orders */
export function hydrateMakerOrders(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);
  // Template uses div.card in a grid's first column — no <article> elements exist
  const gridFirstCol = $$(root, '.grid')[0]?.firstElementChild as HTMLElement | undefined;
  const list: HTMLElement = gridFirstCol ?? ((): HTMLElement => { const d = document.createElement('div'); return d; })();
  // Remove all demo order cards from the list column
  Array.from(list.querySelectorAll<HTMLElement>(':scope > .card')).forEach(c => c.remove());
  // Clear the hardcoded detail panel (second column of .grid) — it shows BT-1047 demo content
  const detailPanel = $$(root, '.grid')[0]?.children[1] as HTMLElement | undefined;
  if (detailPanel) detailPanel.innerHTML = '';
  // Payout note — create if not present
  let note = list.querySelector<HTMLElement>('.note-payout');
  if (!note) {
    note = document.createElement('div');
    note.className = 'note-payout';
    note.style.cssText = 'padding:12px 16px;border-radius:12px;background:#F1F7F4;color:#2C4640;font-size:14px;margin-top:4px;display:none';
    list.appendChild(note);
  }
  const keys = ['all', 'new', 'packed', 'dispatched', 'delivered'] as const;
  let filter: (typeof keys)[number] = 'all';
  const errors: Record<string, string> = {};
  let serverReady = false;
  let alive = true;
  type ServerOrder = {
    id: string; productId: string; productName: string; makerId: string; qty: number; amountPaise: number;
    customer: string; city: string; date: string; status: DemoOrder['status']; courier: string; tracking: string;
    deliveredOn: string | null; settled: boolean; issue: string;
  };
  const mapServerOrder = (o: ServerOrder): DemoOrder => ({
    id: o.id, productId: o.productId, makerId: o.makerId === 'tathaastu' ? 'm1' : 'm2',
    qty: o.qty, amountPaise: o.amountPaise, customer: o.customer, city: o.city, date: o.date.slice(0, 10),
    status: o.status, courier: o.courier || undefined, tracking: o.tracking || undefined,
    deliveredOn: o.deliveredOn?.slice(0, 10) ?? null, settled: o.settled, issue: o.issue || undefined,
  });
  const replaceOrders = (state: ReturnType<typeof getState>, remote: ServerOrder[]) => ({
    ...state,
    orders: [...state.orders.filter(order => order.makerId !== 'm1'), ...remote.map(mapServerOrder)],
  });
  const saveFulfilment = async (id: string, payload: { status: 'packed' | 'dispatched' | 'delivered' | 'problem'; courier: string; tracking: string; note: string }, actions: HTMLElement) => {
    if (!serverReady) return;
    try {
      if (supabaseUrl && anonKey) {
        const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
        const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
        const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' };
        const body: Record<string, unknown> = { status: payload.status };
        if (payload.courier) body.courier = payload.courier;
        if (payload.tracking) body.tracking = payload.tracking;
        if (payload.status === 'delivered') body.delivered_on = new Date().toISOString().slice(0, 10);
        if (payload.note) body.issue = payload.note;
        const base = supabaseUrl.replace(/\/$/, '');
        const res = await fetch(`${base}/rest/v1/orders?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers, body: JSON.stringify(body) });
        if (!res.ok) { const err = await res.json().catch(() => ({})) as { message?: string }; throw new Error(err.message ?? 'Order update was not saved.'); }
        const [updated]: Array<{ id: string; product_id: string; buyer_name: string; buyer_city: string; qty: number; amount_paise: number; status: string; courier: string | null; tracking: string | null; delivered_on: string | null; settled: boolean; created_at: string; maker_id: string }> = await res.json();
        if (!alive || !updated) return;
        const makerId = updated.maker_id;
        update(state => ({ ...state, orders: [...state.orders.filter(o => o.id !== id), {
          id: updated.id, productId: updated.product_id, makerId,
          qty: updated.qty, amountPaise: updated.amount_paise,
          customer: updated.buyer_name, city: updated.buyer_city,
          date: updated.created_at.slice(0, 10),
          status: updated.status as DemoOrder['status'],
          courier: updated.courier ?? undefined, tracking: updated.tracking ?? undefined,
          deliveredOn: updated.delivered_on?.slice(0, 10) ?? null,
          settled: updated.settled,
        }] }));
      } else {
        const saved = await sampleApi<ServerOrder>(`/sample/orders/${encodeURIComponent(id)}/fulfilment`, {
          method: 'PATCH', body: JSON.stringify(payload),
        });
        if (!alive) return;
        update(state => ({ ...state, orders: [...state.orders.filter(order => order.id !== id), mapServerOrder(saved)] }));
      }
      delete errors[id];
    } catch (error) {
      errors[id] = error instanceof Error ? error.message : 'Order update was not saved.';
      fieldError(actions, errors[id], `error-order-${id}`);
    }
  };
  const reportProblem = (id: string, actions: HTMLElement) => {
    const note = window.prompt('Briefly describe the problem so the Baksa team can help.');
    if (note?.trim()) void saveFulfilment(id, { status: 'problem', courier: '', tracking: '', note: note.trim() }, actions);
  };
  const addProblemLink = (id: string, actions: HTMLElement, style: string) => {
    const link = document.createElement('a');
    link.href = '#problem';
    link.textContent = 'Report a problem';
    link.setAttribute('style', style);
    tid(link, `link-problem-${id}`);
    link.onclick = event => { event.preventDefault(); event.stopPropagation(); reportProblem(id, actions); };
    actions.appendChild(link);
  };

  // Build an order card matching the actual template div.card structure
  const makeOrderCard = (o: DemoOrder, p: DemoProduct | undefined): HTMLElement => {
    const card = document.createElement('div');
    card.className = 'card';
    card.style.cssText = 'padding:18px 22px;margin-bottom:12px;';
    card.setAttribute('data-order', o.id);
    tid(card, `card-order-${o.id}`);
    const stepIdx = { new: 0, packed: 1, dispatched: 2, delivered: 3, problem: 3 }[o.status as string] ?? 0;
    const stepColors = ['#3F5B3A', '#3F5B3A', '#3F5B3A', '#3F5B3A'].map((on, i) => i <= stepIdx ? on : '#E8DDD1');
    const statusChip = o.status === 'delivered'
      ? '<span class="pill" style="background:#D5E6DE;color:#2C4640"><i></i>Delivered</span>'
      : o.status === 'problem'
        ? '<span class="pill" style="background:#F7D9CF;color:#8E2A22"><i></i>Problem</span>'
        : o.status === 'dispatched'
          ? '<span class="pill t-on"><i></i>On the way</span>'
          : o.status === 'packed'
            ? '<span class="pill t-on"><i></i>Packed</span>'
            : '<span class="pill t-hot"><i></i>New</span>';
    const dispatchLine = o.status === 'dispatched' || o.status === 'delivered'
      ? `${o.customer}, ${o.city}.${o.courier ? ` ${o.courier} ${o.tracking}` : ` Ordered ${shortDate(o.date)}`}`
      : `${o.customer}, ${o.city}. Ordered ${shortDate(o.date)}`;
    card.innerHTML = `<div class="row" style="gap:18px">
      <span class="thumb" style="background:#F8ECE7;width:42px;height:42px"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="#9A7B6E" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5zM3 6.5 10 10l7-3.5M10 10v7"/></svg></span>
      <div style="flex:1">
        <div class="row" style="gap:10px"><b style="font-weight:500;font-size:15px" data-name></b>${statusChip}</div>
        <div class="sm muted" style="margin-top:3px" data-meta></div>
      </div>
      <div style="text-align:right">
        <div style="margin-bottom:6px"><div class="row" style="gap:4px;width:180px">
          ${stepColors.map(c => `<span style="flex:1;height:5px;border-radius:9px;background:${c}"></span>`).join('')}
        </div></div>
        <div class="xs muted" data-dispatch></div>
      </div>
      <div data-actions style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"></div>
    </div>`;
    const nameEl = card.querySelector<HTMLElement>('[data-name]')!;
    const metaEl = card.querySelector<HTMLElement>('[data-meta]')!;
    const dispatchEl = card.querySelector<HTMLElement>('[data-dispatch]')!;
    const actionsEl = card.querySelector<HTMLElement>('[data-actions]')!;
    nameEl.textContent = p ? `${p.name} × ${o.qty}` : `Order × ${o.qty}`;
    metaEl.textContent = `#${o.id.slice(0, 8)} · ${dispatchLine}`;
    dispatchEl.textContent = formatINR(o.amountPaise);
    if (o.status === 'new') {
      const b = document.createElement('a'); b.href = '#'; b.className = 'btn p s'; b.textContent = 'Pack it';
      tid(b, `button-pack-${o.id}`);
      b.onclick = e => { e.preventDefault(); void saveFulfilment(o.id, { status: 'packed', courier: '', tracking: '', note: '' }, actionsEl); };
      actionsEl.appendChild(b);
      const prob = document.createElement('a'); prob.href = '#problem'; prob.textContent = 'Report a problem';
      prob.style.cssText = 'font-size:13px;color:#8E2A22;text-decoration:underline';
      tid(prob, `link-problem-${o.id}`);
      prob.onclick = e => { e.preventDefault(); e.stopPropagation(); reportProblem(o.id, actionsEl); };
      actionsEl.appendChild(prob);
    } else if (o.status === 'packed') {
      const sel = document.createElement('select'); sel.style.cssText = 'border:1px solid #D8CABB;border-radius:8px;padding:6px 10px;font-size:13px';
      ['', 'Shiprocket', 'Delhivery', 'BlueDart', 'Ekart', 'Other'].forEach(c => { const opt = document.createElement('option'); opt.value = c; opt.textContent = c || 'Courier'; sel.appendChild(opt); });
      if (o.courier) sel.value = o.courier;
      tid(sel, `select-courier-${o.id}`);
      const tr = document.createElement('input'); tr.type = 'text'; tr.placeholder = 'Tracking number';
      tr.style.cssText = 'border:1px solid #D8CABB;border-radius:8px;padding:6px 10px;font-size:13px;width:140px';
      if (o.tracking) tr.value = o.tracking;
      tid(tr, `input-tracking-${o.id}`);
      const b = document.createElement('a'); b.href = '#'; b.className = 'btn p s'; b.textContent = 'Mark as dispatched';
      tid(b, `button-dispatch-${o.id}`);
      b.onclick = e => {
        e.preventDefault();
        if (!sel.value.trim() || !tr.value.trim()) { fieldError(actionsEl, 'Add both the courier and tracking number before dispatch.', `error-dispatch-${o.id}`); tr.focus(); return; }
        void saveFulfilment(o.id, { status: 'dispatched', courier: sel.value, tracking: tr.value, note: '' }, actionsEl);
      };
      actionsEl.append(sel, tr, b);
      if (errors[o.id]) fieldError(actionsEl, errors[o.id], `error-dispatch-${o.id}`);
    } else if (o.status === 'dispatched') {
      const b = document.createElement('a'); b.href = '#'; b.className = 'btn p s'; b.textContent = 'Mark as delivered';
      tid(b, `button-deliver-${o.id}`);
      b.onclick = e => { e.preventDefault(); void saveFulfilment(o.id, { status: 'delivered', courier: o.courier ?? '', tracking: o.tracking ?? '', note: '' }, actionsEl); };
      actionsEl.appendChild(b);
    } else if (o.status === 'problem') {
      actionsEl.innerHTML = `<span style="font-size:14px;color:#8E2A22">Problem reported${o.issue ? `: ${esc(o.issue)}` : ''}. The Baksa team will be in touch.</span>`;
    } else {
      actionsEl.innerHTML = `<span style="font-size:14px;color:#2C4640">Delivered${o.deliveredOn ? ` ${shortDate(o.deliveredOn)}` : ''}${o.settled ? '. Paid out.' : '. In your next payouts.'}</span>`;
    }
    return card;
  };

  const render = () => {
    const s = getState(); const mine = makerOrders(s);
    // Update tab counts
    const tabElsMO = $$<HTMLAnchorElement>(root, '.tabs a');
    const tabKeyMap: Record<string, string> = { 'to do': 'new', 'on the way': 'dispatched', 'delivered': 'delivered' };
    tabElsMO.forEach(tab => {
      const label = (tab.firstChild?.textContent ?? '').trim().toLowerCase();
      const key = tabKeyMap[label];
      const countSpan = tab.querySelector('span');
      if (countSpan && key) countSpan.textContent = String(mine.filter(o => o.status === key).length);
      else if (countSpan) countSpan.textContent = String(mine.length);
    });
    // Remove previously rendered order cards (keep note div)
    Array.from(list.querySelectorAll<HTMLElement>('[data-order]')).forEach(c => c.remove());
    const sortOrder = ['new', 'packed', 'dispatched', 'problem', 'delivered'];
    const shown = mine
      .filter(o => filter === 'all' || tabKeyMap[filter] === o.status || filter === o.status)
      .sort((a, b) => sortOrder.indexOf(a.status) - sortOrder.indexOf(b.status) || b.date.localeCompare(a.date));
    if (shown.length === 0) {
      const empty = document.createElement('p');
      empty.setAttribute('data-order', 'empty');
      empty.style.cssText = 'padding:16px;color:#9A8B82;font-size:15px';
      empty.textContent = filter === 'all' ? 'No orders yet.' : 'No orders in this category.';
      list.insertBefore(empty, note);
    } else {
      shown.forEach(o => {
        const p = productById(s, o.productId);
        list.insertBefore(makeOrderCard(o, p), note);
      });
    }
    const due = mine.filter(o => o.status === 'delivered' && !o.settled).length;
    if (note) {
      note.style.display = due > 0 ? '' : 'none';
      note.textContent = `${due} delivered order${due === 1 ? ' is' : 's are'} in your next payouts.`;
    }
  };
  const TAB_FILTER_MO: Record<string, (typeof keys)[number]> = {
    'to do': 'new',
    'on the way': 'dispatched',
    'delivered': 'delivered',
  };
  const tabElsMO = $$<HTMLAnchorElement>(root, '.tabs a');
  tabElsMO.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    const key = (a.firstChild?.textContent ?? '').trim().toLowerCase();
    filter = TAB_FILTER_MO[key] ?? 'all';
    tabElsMO.forEach(t => t.classList.toggle('on', t === a));
    render();
  }));
  render();
  if (supabaseUrl && anonKey) {
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
    const token: string = session?.access_token ?? anonKey;
    const uid: string = session?.user?.id ?? '';
    const base = supabaseUrl.replace(/\/$/, '');
    const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}` };
    fetch(`${base}/rest/v1/makers?owner_user_id=eq.${uid}&select=id&limit=1`, { headers })
      .then(r => r.json())
      .then(async (mkrs: Array<{ id: string }>) => {
        if (!alive || !mkrs?.length) { serverReady = true; render(); return; }
        const makerId = mkrs[0].id;
        const rows: Array<{ id: string; product_id: string; buyer_name: string; buyer_city: string; qty: number; amount_paise: number; status: string; courier: string | null; tracking: string | null; delivered_on: string | null; settled: boolean; created_at: string }> =
          await fetch(`${base}/rest/v1/orders?maker_id=eq.${makerId}&select=id,product_id,buyer_name,buyer_city,qty,amount_paise,status,courier,tracking,delivered_on,settled,created_at&order=created_at.desc`, { headers }).then(r => r.json()).catch(() => []);
        if (!alive) return;
        serverReady = true;
        update(state => ({
          ...state,
          orders: [...state.orders.filter(o => o.makerId !== makerId), ...(Array.isArray(rows) ? rows : []).map(o => ({
            id: o.id, productId: o.product_id, makerId,
            qty: o.qty, amountPaise: o.amount_paise,
            customer: o.buyer_name, city: o.buyer_city,
            date: o.created_at.slice(0, 10),
            status: o.status as DemoOrder['status'],
            courier: o.courier ?? undefined, tracking: o.tracking ?? undefined,
            deliveredOn: o.delivered_on?.slice(0, 10) ?? null,
            settled: o.settled,
          }))],
        }));
      })
      .catch(error => {
        if (!alive) return;
        serverReady = true;
        const message = error instanceof Error ? error.message : 'Could not load orders.';
        const p = document.createElement('p'); p.setAttribute('role', 'alert'); p.textContent = message;
        p.style.cssText = 'padding: 12px; color: #8E2A22; background: #F7D9CF; border-radius: 12px;';
        list.insertBefore(p, note);
      });
  } else {
    sampleApi<{ sample: true; orders: ServerOrder[] }>('/sample/maker/orders')
      .then(result => {
        if (!alive) return;
        serverReady = true;
        update(state => replaceOrders(state, result.orders));
      })
      .catch(error => {
        if (!alive || error instanceof SampleApiSkippedError) return;
        const message = error instanceof Error ? error.message : 'Could not load server orders. Changes are disabled.';
        const p = document.createElement('p'); p.setAttribute('role', 'alert'); p.textContent = message;
        p.style.cssText = 'padding: 12px; color: #8E2A22; background: #F7D9CF; border-radius: 12px;';
        list.insertBefore(p, note);
      });
  }
  ctx.cleanups.push(subscribe(render), () => { alive = false; });
}

/* ------------------------------------------------------------------ Products */
export function hydrateMakerProducts(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);
  // Template uses <table><tbody><tr style="display:none"> as the product row template
  // (no <img> tags — product thumbs are inline SVGs)
  const tplTr = $<HTMLTableRowElement>(root, 'tbody tr');
  const tbody = tplTr?.parentElement as HTMLElement | undefined;
  if (!tplTr || !tbody) return;
  const tplRow = cloneEl(tplTr);
  tplTr.remove(); // remove the hidden template row
  const list = tbody;
  const s0 = getState();
  const inputs = new Map<string, HTMLInputElement>();
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.setAttribute('data-testid', 'maker-stock-save-status');
  status.style.cssText = 'display:none; margin: 0 0 16px; padding: 10px 14px; border-radius: 12px; background: #F1F7F4; color: #2C4640; font: 14px/1.5 Arial, sans-serif;';
  const main = $(root, 'main');
  if (main) main.insertBefore(status, main.firstChild);
  // draftSection goes after the table card, not inside tbody
  const tableCard = $(root, '.card.tight');
  const draftSection = document.createElement('section');
  draftSection.setAttribute('data-testid', 'maker-saved-drafts');
  draftSection.style.cssText = 'margin: 26px 0; padding: 22px; border: 1px solid #D8CABB; border-radius: 18px; background: #FFFCF5;';
  const draftHeading = document.createElement('h2');
  draftHeading.textContent = 'Saved product drafts';
  draftHeading.style.cssText = 'margin: 0 0 12px; font: 24px/1.2 Georgia, serif; color: #402A1E;';
  const draftList = document.createElement('div');
  draftList.setAttribute('data-testid', 'maker-draft-list');
  draftList.style.cssText = 'display: grid; gap: 10px;';
  draftSection.append(draftHeading, draftList);
  if (tableCard?.parentElement) tableCard.insertAdjacentElement('afterend', draftSection);
  else main?.appendChild(draftSection);
  let serverReady = false;
  let alive = true;
  const report = (message: string, isError = false) => {
    status.textContent = message;
    status.style.display = 'block';
    status.style.background = isError ? '#F7D9CF' : '#F1F7F4';
    status.style.color = isError ? '#8E2A22' : '#2C4640';
  };
  const bindRow = (row: HTMLElement, id: string) => {
    tid(row, `row-product-${id}`);
    const input = $<HTMLInputElement>(row, 'input[type="number"]');
    if (!input) return;
    tid(input, `input-stock-${id}`);
    input.value = String(productById(getState(), id)?.stock ?? input.value);
    input.disabled = true;
    inputs.set(id, input);
    input.addEventListener('change', async () => {
      const n = Number(input.value);
      if (!serverReady || input.value === '' || !Number.isInteger(n) || n < 0) return;
      const oldStock = productById(getState(), id)?.stock ?? 0;
      input.disabled = true;
      try {
        const result = await sampleApi<{ id: string; stock: number }>(`/sample/maker/products/${encodeURIComponent(id)}/stock`, {
          method: 'PUT', body: JSON.stringify({ stock: n }),
        });
        if (!alive) return;
        update(state => setStock(state, id, result.stock));
        input.value = String(result.stock);
        report('Stock saved to your isolated sample workspace.');
      } catch (error) {
        if (!alive) return;
        input.value = String(oldStock);
        report(error instanceof Error ? error.message : 'Stock was not saved. Please try again.', true);
      } finally {
        if (alive) input.disabled = false;
      }
    });
  };
  const bindRowSupabase = (row: HTMLElement, id: string, base: string, headers: Record<string, string>, _token: string, _anonKey: string) => {
    tid(row, `row-product-${id}`);
    const input = $<HTMLInputElement>(row, 'input[type="number"]');
    if (!input) return;
    tid(input, `input-stock-${id}`);
    inputs.set(id, input);
    input.addEventListener('change', async () => {
      const n = Number(input.value);
      if (input.value === '' || !Number.isInteger(n) || n < 0) return;
      const oldStock = productById(getState(), id)?.stock ?? 0;
      input.disabled = true;
      try {
        const res = await fetch(`${base}/rest/v1/products?id=eq.${id}`, {
          method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ stock: n }),
        });
        if (!alive) return;
        if (!res.ok) { const e = await res.json().catch(() => ({})) as { message?: string }; throw new Error(e.message ?? 'Stock not saved.'); }
        update(state => setStock(state, id, n));
        input.value = String(n);
        report('Stock saved.');
      } catch (error) {
        if (!alive) return;
        input.value = String(oldStock);
        report(error instanceof Error ? error.message : 'Stock was not saved. Please try again.', true);
      } finally {
        if (alive) input.disabled = false;
      }
    });
  };
  // Fetch real products from Supabase if runtime is configured
  if (supabaseUrl && anonKey) {
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
    const token: string = session?.access_token ?? anonKey;
    const uid: string | undefined = session?.user?.id;
    if (uid) {
      const base = supabaseUrl.replace(/\/$/, '');
      const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
      fetch(`${base}/rest/v1/makers?owner_user_id=eq.${uid}&select=id,brand&limit=1`, { headers })
        .then(r => r.json())
        .then((mkrs: Array<{ id: string; brand: string }>) => {
          if (!alive || !mkrs.length) return;
          const makerId = mkrs[0].id;
          return fetch(`${base}/rest/v1/products?maker_id=eq.${makerId}&select=id,name,slug,price_paise,gst_pct,stock,made_to_order,dispatch_days,status&order=created_at.desc`, { headers })
            .then(r => r.json())
            .then(async (prods: Array<{ id: string; name: string; slug: string; price_paise: number; gst_pct: number; stock: number; made_to_order: boolean; dispatch_days: number; status: string }>) => {
              if (!alive || !Array.isArray(prods)) return;
              const imgMap = new Map<string, string>();
              if (prods.length) {
                const ids = prods.map(p => `"${p.id}"`).join(',');
                const imgs: Array<{ product_id: string; url: string }> = await fetch(`${base}/rest/v1/product_images?product_id=in.(${ids})&select=product_id,url&order=sort.asc`, { headers }).then(r => r.json()).catch(() => []);
                (imgs ?? []).forEach(img => { if (!imgMap.has(img.product_id)) imgMap.set(img.product_id, img.url); });
              }
              const realProducts: DemoProduct[] = prods.map(p => ({
                id: p.id, makerId, name: p.name, slug: p.slug ?? p.id,
                pricePaise: p.price_paise, gstPct: p.gst_pct,
                stock: p.stock, madeToOrder: p.made_to_order, dispatchDays: p.dispatch_days,
                status: p.status as ProductStatus,
                feels: [], occasions: [], recipients: [], corp: false,
                material: '', technique: '', size: '',
                img: imgMap.get(p.id) ?? '',
              }));
              update(state => ({ ...state, products: [...state.products.filter(x => x.makerId !== makerId), ...realProducts] }));
              realProducts.forEach(p => {
                if (inputs.has(p.id)) { const inp = inputs.get(p.id); if (inp) { inp.value = String(p.stock); inp.disabled = false; } return; }
                const r = cloneEl(tplRow);
                r.style.display = '';
                // <tr> structure: td[0]=thumb+name, td[1]=price, td[2]=stock input, td[3]=status pill, td[4]=mood
                const tds = $$(r, 'td');
                const nameEl = tds[0]?.querySelector<HTMLElement>('b');
                if (nameEl) nameEl.textContent = p.name;
                if (tds[1]) tds[1].textContent = formatINR(p.pricePaise);
                const inp = tds[2]?.querySelector<HTMLInputElement>('.in');
                if (inp) { inp.value = String(p.stock); inp.type = 'number'; inp.min = '0'; }
                const chip = tds[3]?.querySelector<HTMLElement>('span');
                if (chip) chip.textContent = p.status === 'live' ? 'Live' : p.status === 'review' ? 'In review' : p.status === 'changes' ? 'Changes asked' : p.status;
                list.appendChild(r);
                bindRowSupabase(r, p.id, base, headers, token, anonKey);
              });
              serverReady = true;
            });
        })
        .catch(() => { /* network error — demo rows remain */ });
    }
  } else {
    sampleApi<{ sample: true; drafts: { id: string; name: string; updatedAt: string; status: 'draft' | 'submitted' | 'live' | 'changes'; step: number }[] }>('/sample/maker/drafts')
    .then(result => {
      if (!alive) return;
      draftList.replaceChildren();
      if (!result.drafts.length) {
        const empty = document.createElement('p');
        empty.textContent = 'No saved drafts yet. Your product details will be saved securely as you work.';
        empty.style.margin = '0';
        draftList.appendChild(empty);
      }
      result.drafts.forEach(draft => {
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px; border-radius: 12px; background: #F7F0E5;';
        const label = document.createElement('span');
        label.textContent = `${draft.name.trim() || 'Untitled draft'} · Step ${draft.step} of 7${draft.status === 'draft' ? '' : ` · ${draft.status === 'live' ? 'Approved' : draft.status === 'changes' ? 'Changes requested' : 'Submitted for review'}`}`;
        const open = document.createElement('button');
        open.type = 'button'; open.textContent = draft.status === 'draft' ? 'Reopen draft' : 'View submission';
        open.setAttribute('data-testid', `button-reopen-draft-${draft.id}`);
        open.style.cssText = 'border: 0; border-radius: 999px; padding: 10px 16px; background: #6C1D16; color: #FFF9F1; cursor: pointer;';
        open.onclick = () => ctx.navigate(`/maker/products/new?draftId=${encodeURIComponent(draft.id)}`);
        row.append(label, open); draftList.appendChild(row);
      });
    })
    .catch(error => {
      if (!alive || error instanceof SampleApiSkippedError) return;
      const failed = document.createElement('p');
      failed.setAttribute('role', 'alert');
      failed.textContent = error instanceof Error ? error.message : 'Saved drafts could not be loaded.';
      failed.style.color = '#8E2A22';
      draftList.replaceChildren(failed);
    });
    // Wire existing demo <tr> rows in tbody to their demo product IDs
    Array.from(list.querySelectorAll<HTMLTableRowElement>('tr')).forEach(r => {
      const nameEl = r.querySelector<HTMLElement>('b');
      const name = norm(nameEl?.textContent);
      const p = s0.products.find(x => x.name === name && x.makerId === 'm1');
      if (p) bindRow(r as unknown as HTMLElement, p.id);
    });
    const fix = byText<HTMLAnchorElement>(root, 'a', 'Fix and send'); tid(fix, 'link-fix-and-send');
    s0.products.filter(p => p.makerId === 'm1' && p.id.startsWith('new-')).forEach(p => {
      const r = cloneEl(tplRow);
      r.style.display = '';
      const tds = $$(r, 'td');
      const nameEl = tds[0]?.querySelector<HTMLElement>('b');
      if (nameEl) nameEl.textContent = p.name;
      if (tds[1]) tds[1].textContent = formatINR(p.pricePaise);
      const inp = tds[2]?.querySelector<HTMLElement>('.in'); if (inp) inp.textContent = String(p.stock);
      const chip = tds[3]?.querySelector<HTMLElement>('span'); if (chip) chip.textContent = p.status === 'live' ? 'Live' : 'Waiting for review';
      list.appendChild(r); bindRow(r as unknown as HTMLElement, p.id);
    });
    sampleApi<{ sample: true; products: { id: string; stock: number }[] }>('/sample/maker/products')
      .then(result => {
        if (!alive) return;
        const serverProducts = new Map(result.products.map(product => [product.id, product.stock]));
        update(state => {
          let next = state;
          for (const [id, stock] of serverProducts) next = setStock(next, id, stock);
          return next;
        });
        for (const [id, input] of inputs) {
          const stock = serverProducts.get(id);
          if (stock === undefined) { input.disabled = true; continue; }
          input.value = String(stock);
          input.disabled = false;
        }
        serverReady = true;
      })
      .catch(error => {
        if (!alive || error instanceof SampleApiSkippedError) return;
        report(error instanceof Error ? error.message : 'Could not load server stock. Changes are disabled.', true);
      });
  }
  const TAB_STATUS_MP: Record<string, string[]> = {
    'live': ['live'],
    'in review': ['waiting for review', 'in review', 'review'],
    'changes asked': ['changes'],
    'sold out': ['out of stock', 'sold out'],
  };
  const tabElsMP = $$<HTMLAnchorElement>(root, '.tabs a');
  tabElsMP.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    const key = (a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
    const statuses = TAB_STATUS_MP[key] ?? null;
    tabElsMP.forEach(t => t.classList.toggle('on', t === a));
    $$<HTMLTableRowElement>(root, 'main table tbody tr').forEach(tr => {
      if (!statuses) { tr.style.display = ''; return; }
      const statusEl = $(tr, 'span[class*="pill"], td:nth-child(4) span');
      const statusText = (statusEl?.textContent ?? '').toLowerCase().trim();
      tr.style.display = statuses.some(s => statusText.includes(s)) ? '' : 'none';
    });
  }));
  const paintChips = () => {
    const s = getState();
    Array.from(list.querySelectorAll<HTMLTableRowElement>('tr')).forEach(r => {
      const nameEl = r.querySelector<HTMLElement>('b');
      const name = norm(nameEl?.textContent);
      const p = s.products.find(x => x.name === name && x.makerId === 'm1');
      if (!p || p.madeToOrder || p.status !== 'live') return;
      const tds = r.querySelectorAll('td');
      const infoCell = tds[0] as HTMLElement | undefined;
      if (!infoCell) return;
      let low = Array.from(infoCell.querySelectorAll('span')).find(x => /left$|^Out of stock$/.test(norm(x.textContent)));
      if (p.stock <= 3) {
        if (!low) { low = document.createElement('span'); low.setAttribute('style', 'margin-left: 6px; background: #F7D9CF; color: #8E2A22; border-radius: 999px; padding: 4px 10px; font-family: Jost, Georgia, serif; font-size: 11px'); infoCell.appendChild(low); }
        low.textContent = p.stock === 0 ? 'Out of stock' : `Only ${p.stock} left`; tid(low, `status-stock-${p.id}`);
      } else low?.remove();
    });
  };
  paintChips(); ctx.cleanups.push(subscribe(paintChips), () => { alive = false; });
}

/* ------------------------------------------------------------------ Add product */
const STEP_NAMES = ['Photos', 'What is it?', "How it's made", 'Size', 'Price and stock', 'Its story', 'Check and send'];
export function hydrateMakerAddProduct(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  const lis = $$<HTMLElement>(root, '.step');
  const sDone = styleOf(lis[0]), sNow = styleOf(lis[2]), sTodo = styleOf(lis[3]);
  const grid = $$(root, '.grid').find(el => el.children.length >= 2 && el.style.gridTemplateColumns?.includes('400px')) as HTMLElement;
  const form = grid?.children[0] as HTMLElement;
  const preview = grid?.children[1] as HTMLElement;
  const h2 = $(form, 'h2')!; const h2Style = styleOf(h2); const emStyle = styleOf($(h2, 'em'));
  const lab = $(form, 'label')!; const labStyle = styleOf(lab); const hintStyle = styleOf($(lab, 'span') ?? $(form, '.help') as HTMLElement);
  const inStyle = '';
  const backStyle = ''; const nextStyle = '';
  const saved = byText(root, 'span', 'Draft saved'); tid(saved, 'text-draft-saved');
  let draft: ProductDraft = emptyDraft();
  let step = Number(ctx.search.get('step') ?? 5) - 1; if (!(step >= 0 && step < 7)) step = 4;
  let draftId = ctx.search.get('draftId') ?? '';
  let serverReady = false;
  let alive = true;
  let factConfirmed = false;
  let saveTimer: number | undefined;
  const draftPayload = () => ({
    name: draft.name, kind: draft.kind, material: draft.material, technique: draft.technique, size: draft.size,
    pricePaise: Math.max(0, Math.round(Number(draft.price) * 100)), gstPct: Math.max(0, Number(draft.gst) || 0),
    stock: Math.max(0, Number(draft.stock) || 0), dispatchDays: Math.max(1, Number(draft.dispatch) || 1),
    madeToOrder: draft.madeToOrder, costPaise: Math.max(0, Math.round(Number(draft.cost || 0) * 100)),
    story: draft.story, photo: draft.photo ?? '', step: step + 1,
  });
  const saveNow = async () => {
    if (supabaseUrl && anonKey) return true;
    // Real user with no backend config — allow navigation without sampleApi saves
    if (serverReady && !draftId) return true;
    if (!serverReady || !draftId) return false;
    if (saveTimer !== undefined) window.clearTimeout(saveTimer);
    try {
      await sampleApi(`/sample/maker/drafts/${encodeURIComponent(draftId)}`, { method: 'PUT', body: JSON.stringify(draftPayload()) });
      if (saved) saved.textContent = 'Draft saved securely';
      return true;
    } catch (error) {
      if (saved) saved.textContent = 'Draft not saved';
      const message = error instanceof Error ? error.message : 'Draft could not be saved.';
      fieldError(form.parentElement, message, 'error-draft-save');
      return false;
    }
  };
  const save = () => {
    if (saved) saved.textContent = serverReady ? 'Saving securely…' : 'Connecting secure draft…';
    if (saveTimer !== undefined) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => { void saveNow(); }, 450);
  };

  const paintPreview = () => {
    const price = Math.round(Number(draft.price) * 100) || 0; const gst = Number(draft.gst) || 0; const cost = Math.round(Number(draft.cost || 0) * 100);
    // Each breakdown row is <div class="row"><span class="muted">label</span><span>value</span></div>
    // The value spans are the last-child span in each .row
    const rows = $$(preview, '.row span:last-child');
    const bigHeading = $(preview, ':scope > .big') as HTMLElement | null;
    const keepSpan = $$(preview, '.row .big').at(-1) as HTMLElement | null;
    if (price <= 0) {
      rows.forEach(r => { (r as HTMLElement).textContent = '—'; });
      if (bigHeading) bigHeading.textContent = '—';
      if (keepSpan) keepSpan.textContent = '—';
      $$(preview, 'p').forEach(p => { (p as HTMLElement).textContent = ''; });
      return;
    }
    const v = salePreview(price, gst, cost); const sp = v.split;
    // rows order matches template: Customer pays, GST, Baksa fee, GST on fee, TCS, Reaches you, Cost to make
    if (rows[0]) rows[0].textContent = formatINR(sp.grossPaise);
    if (rows[1]) rows[1].textContent = minus(sp.gstPaise);
    if (rows[2]) rows[2].textContent = minus(sp.commissionPaise);
    if (rows[3]) rows[3].textContent = minus(sp.commissionGstPaise);
    if (rows[4]) rows[4].textContent = minus(sp.tcsPaise);
    if (rows[5]) { rows[5].textContent = formatINR(sp.payoutPaise); tid(rows[5], 'text-preview-receive'); }
    if (rows[6]) rows[6].textContent = minus(cost);
    if (bigHeading) { bigHeading.textContent = formatINR(sp.payoutPaise); tid(bigHeading, 'text-preview-earn'); }
    if (keepSpan) { keepSpan.textContent = formatINR(v.keepPaise); tid(keepSpan, 'text-preview-keep'); }
    const gp = $$(preview, 'p');
    if (gp[0]) gp[0].textContent = `TCS isn't lost: you can claim it back when you file GST.`;
  };

  const L = (label: string, key: keyof ProductDraft, type = 'text', hint = '') =>
    `<label style="${labStyle}">${label}<input data-k="${key}" data-testid="input-draft-${key}" type="${type}" value="${esc(String(draft[key] ?? ''))}" style="${inStyle}">${hint ? `<span style="${hintStyle}">${hint}</span>` : ''}</label>`;
  const nav = () => `<button type="button" data-testid="button-step-back" style="${backStyle}">Back</button><button type="button" data-testid="button-step-next" style="${nextStyle}">${step === 6 ? 'Send for review' : `Next: ${STEP_NAMES[step + 1].toLowerCase()}`}</button>`;
  const title = (a: string, b: string) => `<h2 style="${h2Style}">${a}<em style="${emStyle}">${b}</em></h2>`;

  const render = () => {
    lis.forEach((li, i) => { setStyle(li, i < step ? sDone : i === step ? sNow : sTodo); if (i === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); (li as HTMLElement).style.cursor = 'pointer'; tid(li, `step-${i + 1}`); });
    {
      const body = [
        () => `${title('Add your ', 'photos')}<label style="${labStyle}">Photos of the piece<input type="file" accept="image/*" data-testid="input-draft-photo" style="${inStyle}"><span style="${hintStyle}">Window light and one close-up of the detail. In this sample the photo stays on this device.</span></label>${draft.photo ? `<img src="${draft.photo.startsWith('data:') ? draft.photo : imgUrl(draft.photo)}" alt="" data-testid="img-draft-photo" style="width: 140px; height: 170px; object-fit: cover; border-radius: 22px">` : ''}`,
        () => `${title('What ', 'is it?')}${L('Product name', 'name', 'text')}${L('What kind of piece is it?', 'kind', 'text', 'For example, a candle, a face oil, a tray.')}`,
        () => `${title("How it's ", 'made')}${L('Materials', 'material')}${L('Technique', 'technique', 'text', 'In your own words.')}`,
        () => `${title('Its ', 'size')}${L('Size or weight', 'size', 'text', 'For example, 18 cm across, or 100 ml.')}`,
        () => `${title('What will it ', 'cost?')}<p style="font-size:14px;margin:0 0 22px;color:#71645E">Type the price customers pay. We'll show exactly what reaches you.</p>${L('Price on Baksa, including GST (₹)', 'price', 'number', 'This is what customers see.')}<label style="${labStyle}">GST rate<select data-k="gst" data-testid="input-draft-gst" style="${inStyle}"><option value="0">0%</option><option value="5">5%</option><option value="12" selected>12%</option><option value="18">18%</option><option value="28">28%</option></select><span style="${hintStyle}">Not sure? Ask Bea or the Baksa team.</span></label>${L('What it costs you to make (₹)', 'cost', 'number', 'Materials, packing and your time. Only you see this.')}<label style="${labStyle}; display:flex; align-items:flex-start; gap:10px; margin-top:10px;"><input type="checkbox" data-testid="checkbox-made-to-order" style="margin-top:5px"><span>Made to order — I don't keep stock</span></label>${L('Units in stock', 'stock', 'number', '')}${L('Dispatch within (days)', 'dispatch', 'number', '')}`,
        () => `${title('Its ', 'story')}<label style="${labStyle}">A few lines in your voice<textarea data-k="story" data-testid="input-draft-story" rows="5" style="${inStyle}; height: auto; padding: 12px 14px">${esc(draft.story)}</textarea><span style="${hintStyle}">Who made it, how, and why it matters.</span></label>`,
        () => `${title('Check and ', 'send')}<div data-testid="draft-summary" style="font-size: 19px; display: flex; flex-direction: column; gap: 6px"><p style="margin: 0"><b>${esc(draft.name || 'No name yet')}</b></p><p style="margin: 0">${esc([draft.kind, draft.material, draft.technique, draft.size].filter(Boolean).join(', ') || 'No details yet')}</p><p style="margin: 0">${draft.price ? formatINR(Math.round(Number(draft.price) * 100)) : 'No price yet'} incl. GST, ${draft.madeToOrder ? 'made to order' : `${draft.stock || 0} ready`}, dispatched within ${draft.dispatch} days</p><p style="margin: 0; color: #71645E">${esc(draft.story || 'No story yet')}</p></div><label style="${labStyle}; display:flex; align-items:flex-start; gap:10px"><input type="checkbox" data-testid="checkbox-confirm-product-facts" style="margin-top:5px"><span>I confirm the product details, materials, price, stock and story are accurate.</span></label><div data-testid="draft-result"></div>`,
      ][step]();
      form.innerHTML = body + nav();
      if (step === 4) {
        const made = $<HTMLInputElement>(form, '[data-testid="checkbox-made-to-order"]');
        const stock = $<HTMLInputElement>(form, '[data-testid="input-draft-stock"]');
        const gstSel = $<HTMLSelectElement>(form, '[data-k="gst"]');
        if (gstSel) gstSel.value = draft.gst || '12';
        if (stock) stock.disabled = draft.madeToOrder;
        if (made) {
          made.checked = draft.madeToOrder;
          made.addEventListener('change', () => { draft.madeToOrder = made.checked; if (stock) stock.disabled = made.checked; save(); });
        }
        paintPreview();
      }
      const file = $<HTMLInputElement>(form, 'input[type="file"]');
      file?.addEventListener('change', async () => {
        const f = file.files?.[0];
        if (!f) return;
        if (f.size > 5_000_000 || !/^image\/(png|jpeg|webp)$/i.test(f.type)) {
          fieldError(form, 'Choose a PNG, JPEG or WebP image under 5 MB.', 'error-draft-photo');
          file.value = '';
          return;
        }
        if (supabaseUrl && anonKey) {
          const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
          const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
          const token: string = session?.access_token ?? anonKey;
          const uid: string = session?.user?.id ?? 'anon';
          const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
          const path = `${uid}/${Date.now()}.${ext}`;
          const base = supabaseUrl.replace(/\/$/, '');
          const uploadHeaders: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': f.type };
          if (saved) saved.textContent = 'Uploading photo…';
          file.disabled = true;
          try {
            const res = await fetch(`${base}/storage/v1/object/product-images/${path}`, { method: 'POST', headers: uploadHeaders, body: f });
            if (!res.ok) { const msg = await res.text().catch(() => res.statusText); throw new Error(msg); }
            const pub = `${base}/storage/v1/object/public/product-images/${path}`;
            draft.photo = pub;
            if (saved) saved.textContent = 'Photo uploaded';
            render();
          } catch (error) {
            fieldError(form, `Photo upload failed: ${error instanceof Error ? error.message : 'Unknown error'}`, 'error-draft-photo');
            if (saved) saved.textContent = 'Photo not uploaded';
          } finally { file.disabled = false; }
        } else {
          if (f.size > 220_000) {
            fieldError(form, 'For this sample, choose a PNG, JPEG or WebP image under 220 KB.', 'error-draft-photo');
            file.value = '';
            return;
          }
          const r = new FileReader();
          r.onload = () => { draft.photo = String(r.result); save(); render(); };
          r.readAsDataURL(f);
        }
      });
    }
    $$<HTMLInputElement>(form, '[data-k]').forEach(el => {
      const k = el.getAttribute('data-k') as keyof ProductDraft;
      const h = () => { (draft as unknown as Record<string, unknown>)[k] = el.value; save(); paintPreview(); };
      el.addEventListener('input', h); el.addEventListener('change', h);
    });
    const [back, next] = $$<HTMLButtonElement>(form, 'button');
    const factCheckbox = $<HTMLInputElement>(form, '[data-testid="checkbox-confirm-product-facts"]');
    if (factCheckbox) {
      factCheckbox.checked = factConfirmed;
      factCheckbox.addEventListener('change', () => { factConfirmed = factCheckbox.checked; });
    }
    if (!serverReady) { back.disabled = true; next.disabled = true; }
    back.onclick = async () => {
      if (step === 0) { ctx.navigate('/maker/products'); return; }
      const previous = step;
      step -= 1;
      if (!(await saveNow())) { step = previous; return; }
      writeQuery();
      render();
    };
    next.onclick = async () => {
      if (step < 6) {
        const previous = step;
        step += 1;
        if (!(await saveNow())) { step = previous; return; }
        writeQuery();
        render();
        return;
      }
      const out = $(form, '[data-testid="draft-result"]')!;
      if (!factConfirmed) {
        out.innerHTML = '<p role="alert" style="margin: 6px 0 0; font-size: 17px; color: #752F43">Confirm the product facts before submitting.</p>';
        return;
      }
      if (!(await saveNow())) return;
      next.disabled = true;
      try {
        if (supabaseUrl && anonKey) {
          const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
          const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
          const token: string = session?.access_token ?? anonKey;
          const uid: string = session?.user?.id ?? '';
          const base = supabaseUrl.replace(/\/$/, '');
          const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' };
          // 1. Resolve maker id
          const mkrRes = await fetch(`${base}/rest/v1/makers?owner_user_id=eq.${uid}&select=id&limit=1`, { headers });
          const mkrs: Array<{ id: string }> = await mkrRes.json();
          if (!mkrs?.length) throw new Error('Maker profile not found. Contact support.');
          const makerId = mkrs[0].id;
          // 2. Build slug from name
          const slug = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now();
          // 3. Insert product
          const prodBody = {
            maker_id: makerId, name: draft.name, slug, price_paise: Math.max(0, Math.round(Number(draft.price) * 100)),
            gst_pct: Math.max(0, Number(draft.gst) || 0), stock: Math.max(0, Number(draft.stock) || 0),
            made_to_order: draft.madeToOrder, dispatch_days: Math.max(1, Number(draft.dispatch) || 1),
            status: 'review',
          };
          const prodRes = await fetch(`${base}/rest/v1/products`, { method: 'POST', headers, body: JSON.stringify(prodBody) });
          if (!prodRes.ok) { const msg = await prodRes.text().catch(() => prodRes.statusText); throw new Error(msg); }
          const [inserted]: Array<{ id: string }> = await prodRes.json();
          // 4. Insert product_images if photo is a URL (not a data-URL)
          if (draft.photo && !draft.photo.startsWith('data:')) {
            const imgBody = { product_id: inserted.id, url: draft.photo, sort: 0 };
            await fetch(`${base}/rest/v1/product_images`, { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(imgBody) });
          }
          form.innerHTML = `${title('Sent for ', 'review.')}<p data-testid="text-submit-result" style="margin: 10px 0 0; font-size: 19px">Your product is waiting for admin review. We'll be in touch soon.</p><button type="button" data-testid="button-to-products" style="${nextStyle}; margin-top: 18px">See my products</button>`;
          $(form, 'button')!.addEventListener('click', () => ctx.navigate('/maker/products'));
        } else {
          const r = await sampleApi<{ id: string; status: 'live' | 'review'; reason: string | null; spotCheck: boolean; message: string }>(
            `/sample/maker/drafts/${encodeURIComponent(draftId)}/submit`,
            { method: 'POST', body: JSON.stringify({ confirmedFacts: true }) },
          );
          form.innerHTML = `${title('Sent for ', 'review.')}<p data-testid="text-submit-result" style="margin: 10px 0 0; font-size: 19px">${esc(r.message)} ${esc(r.reason ?? '')}</p><button type="button" data-testid="button-to-products" style="${nextStyle}; margin-top: 18px">See my products</button>`;
          $(form, 'button')!.addEventListener('click', () => ctx.navigate('/maker/products'));
        }
      } catch (error) {
        next.disabled = false;
        out.innerHTML = `<p role="alert" style="margin: 6px 0 0; font-size: 17px; color: #752F43">${esc(error instanceof Error ? error.message : 'The product was not submitted.')}</p>`;
      }
    };
    paintPreview();
  };
  const writeQuery = () => {
    const url = new URL(window.location.href);
    if (draftId) url.searchParams.set('draftId', draftId);
    url.searchParams.set('step', String(step + 1));
    window.history.replaceState(null, '', url);
  };
  lis.forEach((li, i) => on(ctx, li, 'click', async () => {
    if (!serverReady) return;
    const previous = step;
    step = i;
    if (!(await saveNow())) { step = previous; return; }
    writeQuery();
    render();
  }));
  if (saved) saved.textContent = supabaseUrl ? 'Ready' : 'Connecting secure sample draft…';
  render();
  type ServerDraft = {
    id: string; name: string; kind: string; material: string; technique: string; size: string;
    pricePaise: number; gstPct: number; stock: number; dispatchDays: number; madeToOrder: boolean;
    costPaise: number; story: string; photo: string; step: number; status: 'draft' | 'submitted' | 'live' | 'changes';
  };
  const useServerDraft = (serverDraft: ServerDraft) => {
    draftId = serverDraft.id;
    draft = {
      name: serverDraft.name, kind: serverDraft.kind, material: serverDraft.material, technique: serverDraft.technique,
      size: serverDraft.size, price: String(serverDraft.pricePaise / 100), gst: String(serverDraft.gstPct),
      stock: String(serverDraft.stock), dispatch: String(serverDraft.dispatchDays), madeToOrder: serverDraft.madeToOrder,
      cost: String(serverDraft.costPaise / 100), story: serverDraft.story, photo: serverDraft.photo || null,
    };
    step = Math.max(0, Math.min(6, serverDraft.step - 1));
    serverReady = serverDraft.status === 'draft';
    writeQuery();
    if (serverDraft.status !== 'draft') {
      const statusMessage = serverDraft.status === 'submitted' ? 'This sample draft has been submitted and is waiting for admin review.' :
        serverDraft.status === 'live' ? 'The sample listing was approved. It is visible in the sample catalogue only.' :
          'The admin requested changes. A revised submission requires a new sample draft.';
      form.innerHTML = `${title(serverDraft.status === 'live' ? 'Approved in the ' : 'Sent for ', serverDraft.status === 'live' ? 'sample shop.' : 'review.')}<p data-testid="text-submit-result" style="margin: 10px 0 0; font-size: 19px">${statusMessage}</p><button type="button" data-testid="button-to-products" style="${nextStyle}; margin-top: 18px">See my products</button>`;
      $(form, 'button')!.addEventListener('click', () => ctx.navigate('/maker/products'));
      if (saved) saved.textContent = 'Submission recorded';
      return;
    }
    if (saved) saved.textContent = 'Draft saved securely';
    render();
  };
  const requestedDraftId = draftId;
  const initialize = async () => {
    if (supabaseUrl && anonKey) {
      serverReady = true;
      render();
      return;
    }
    // Real Supabase session present but no URL/key config — start with a blank draft, skip sampleApi
    if (Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token'))) {
      serverReady = true;
      render();
      return;
    }
    // No session and no supabase config — start blank, do not load a demo-seeded sampleApi draft
    serverReady = true;
    render();
  };
  void initialize();
  ctx.cleanups.push(() => {
    alive = false;
    if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  });
}

/* ------------------------------------------------------------------ Earnings */
export function hydrateMakerEarnings(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);
  void supabaseUrl; void anonKey;
  const cards = $$(root, 'main > section:first-of-type > div');
  type Earnings = {
    sample: true; makerId: string; makerBrand: string; deliveredCount: number;
    split: { grossPaise: number; gstPaise: number; taxablePaise: number; commissionPaise: number; commissionGstPaise: number; tcsPaise: number; paymentFeePaise: number; deductionsPaise: number; payoutPaise: number; netAfterGstPaise: number };
    runs: { makerId: string; makerBrand: string; date: string; orderIds: string[]; split: Earnings['split'] }[];
    nextRunDate: string; nextPayoutPaise: number; nextPayoutDate: string; pendingCount: number; pendingPaise: number;
  };
  let earnings: Earnings | null = null;
  let alive = true;
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.style.cssText = 'margin: 0 0 18px; padding: 12px 16px; border-radius: 12px;';
  message.textContent = 'Loading server-calculated earnings…';
  const main = $(root, 'main');
  if (main) main.insertBefore(message, main.firstChild);
  const paint = () => {
    const e = earnings;
    if (!e) return;
    const sp = e.split;
    const v = (i: number) => $$(cards[i], 'p');
    v(0)[1].textContent = formatINR(sp.grossPaise); v(0)[2].textContent = `${e.deliveredCount} delivered order${e.deliveredCount === 1 ? '' : 's'}`;
    v(1)[1].textContent = formatINR(sp.taxablePaise);
    v(2)[1].textContent = minus(sp.deductionsPaise);
    v(3)[1].textContent = formatINR(e.nextPayoutPaise); v(3)[2].textContent = longDate(e.nextPayoutDate.slice(0, 10));
    ['text-customers-paid', 'text-sales-before-gst', 'text-deductions', 'text-next-payout'].forEach((id, i) => tid(v(i)[1], id));
    const sched = byText(root, 'h2', /When you'll be/)!.parentElement!;
    const runBox = sched.querySelector('div > div') as HTMLElement;
    const pend = $$(sched, 'div').find(x => /^Not delivered yet|^Nothing waiting/.test(norm(x.textContent))) as HTMLElement;
    $$(sched, '[data-run]').forEach(x => x.remove());
    if (runBox && !runBox.hasAttribute('data-tpl')) runBox.setAttribute('data-tpl', '');
    runBox.style.display = 'none';
    e.runs.forEach(r => {
      const date = r.date.slice(0, 10);
      const b = cloneEl(runBox); b.removeAttribute('data-tpl'); b.setAttribute('data-run', date); b.style.display = ''; tid(b, `row-payout-${date}`);
      const leaf = $$(b, 'span').filter(x => !x.children.length);
      leaf[0].textContent = String(d(date).getUTCDate()); leaf[1].textContent = MONTHS[d(date).getUTCMonth()].toUpperCase();
      leaf[2].textContent = longDate(date); leaf[3].textContent = `${r.orderIds.length} order${r.orderIds.length === 1 ? '' : 's'}: ${r.orderIds.join(', ')}`;
      leaf[4].textContent = formatINR(r.split.payoutPaise);
      runBox.parentElement!.insertBefore(b, pend);
    });
    if (pend) pend.textContent = e.pendingCount ? `Not delivered yet: ${e.pendingCount} order${e.pendingCount === 1 ? '' : 's'} worth ${formatINR(e.pendingPaise)}. They're scheduled once delivered.` : 'Nothing waiting for delivery.';
    const how = byText(root, 'h2', "How it's worked out")!.parentElement!;
    const vals = $$(how, 'div > div > span:last-child');
    [sp.grossPaise, -sp.commissionPaise, -sp.commissionGstPaise, -sp.tcsPaise, -sp.paymentFeePaise, sp.payoutPaise].forEach((x, i) => { if (vals[i]) vals[i].textContent = x < 0 ? minus(-x) : formatINR(x); });
    tid(vals[5], 'text-payout-total');
    const gstP = byText(how, 'p', /GST you collected/); if (gstP) gstP.textContent = `${formatINR(sp.gstPaise)} of this payout is GST you collected. It isn't your income: you pay it in your GST return.`;
  };
  sampleApi<Earnings>('/sample/maker/earnings')
    .then(result => {
      if (!alive) return;
      earnings = result;
      message.textContent = 'Calculated on the server from your delivered sample orders. Payout dates follow the weekly schedule; no bank transfer is made.';
      message.style.background = '#F1F7F4'; message.style.color = '#2C4640';
      paint();
    })
    .catch(error => {
      if (!alive || error instanceof SampleApiSkippedError) return;
      message.setAttribute('role', 'alert');
      message.textContent = error instanceof Error ? error.message : 'Earnings could not be loaded. No browser-only totals are shown.';
      message.style.background = '#F7D9CF'; message.style.color = '#8E2A22';
      cards.forEach(card => $$(card, 'p').forEach(value => { value.textContent = '—'; }));
    });
  ctx.cleanups.push(() => { alive = false; });
}

/* ------------------------------------------------------------------ Growth */
export function hydrateMakerGrowth(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);
  void supabaseUrl; void anonKey;
  const health = $(root, 'section#health')!;
  const inputs = $$<HTMLInputElement>(health, 'input');
  const keys = ['price', 'materials', 'packaging', 'shipping', 'fixed', 'demand'];
  inputs.forEach((i, n) => tid(i, `input-growth-${keys[n]}`));
  const boxes = $$(health, 'div').filter(x => $$(x, ':scope > p').length === 3);
  const healthyChipBox = styleOf($(boxes[0], 'span'));
  const lossBg = styleOf(boxes[3]);
  const profitBg = lossBg.replace('#F7D9CF', '#D5E6DE');
  const paint = () => {
    const v = inputs.map(i => Number(i.value));
    const g = growthHealth({ pricePaise: v[0] * 100, materialsPaise: v[1] * 100, packagingPaise: v[2] * 100, shippingPaise: v[3] * 100, monthlyFixedPaise: v[4] * 100, demand: v[5], hoursPerPiece: 5, hoursPerWeek: 40, people: 2 });
    let err = $(health, '[data-testid="error-growth"]');
    if (!g.ok) {
      if (!err) { err = document.createElement('p'); tid(err, 'error-growth'); err.setAttribute('role', 'alert'); err.setAttribute('style', 'margin: 0; font-size: 17px; color: #752F43; grid-column: 1 / -1'); boxes[0].insertAdjacentElement('beforebegin', err); }
      err.textContent = g.error; return;
    }
    err?.remove();
    const P = (i: number) => $$(boxes[i], ':scope > p');
    P(0)[1].textContent = formatINR(g.margin.leftPerSalePaise); tid(P(0)[1], 'text-left-per-sale');
    const chip = $(P(0)[2], 'span')!; chip.textContent = HEALTH_LABEL[g.margin.health];
    setStyle(chip, g.margin.health === 'healthy' ? healthyChipBox : g.margin.health === 'tight' ? healthyChipBox.replace('#34514B', '#FBE3B2').replace('#F1F7F4', '#7A5517') : healthyChipBox.replace('#34514B', '#F7D9CF').replace('#F1F7F4', '#8E2A22'));
    chip.nextSibling!.textContent = ` ${Math.round(g.margin.marginPct)}% of the price before GST`;
    P(1)[1].textContent = g.breakEven === null ? 'Not possible' : `${g.breakEven} a month`; tid(P(1)[1], 'text-break-even');
    P(1)[2].textContent = g.breakEven === null ? 'Each sale loses money at this price.' : `Sell ${g.breakEven} to cover ${formatINR(v[4] * 100)} of monthly costs.`;
    P(2)[1].textContent = `${g.capacity} a month`; tid(P(2)[1], 'text-capacity');
    const pr = g.potential.profitPaise;
    P(3)[0].textContent = `At ${v[5]} sales a month`;
    P(3)[1].textContent = pr < 0 ? minus(-pr) : formatINR(pr); tid(P(3)[1], 'text-monthly-result');
    const more = g.breakEven === null ? null : Math.max(0, g.breakEven - g.potential.units);
    P(3)[2].textContent = pr < 0 ? (more !== null && g.breakEven! <= g.capacity ? `A loss. ${more} more sales would get you to break-even.` : 'A loss. Raise the price or lower your costs.') : 'A profit after your monthly costs.';
    setStyle(boxes[3], pr < 0 ? lossBg : profitBg);
  };
  inputs.forEach(i => on(ctx, i, 'input', paint));
  paint();

  // Product profits table
  const table = $(root, 'section#profits table');
  if (table) {
    const wrap = document.createElement('div'); wrap.setAttribute('data-bt-scroll', ''); wrap.style.overflowX = 'auto'; table.replaceWith(wrap); wrap.appendChild(table);
    const chipTight = styleOf(byText(table, 'span', 'Tight')); const chipHealthy = styleOf(byText(table, 'span', 'Healthy'));
    type ServerProfit = { productId: string; name: string; pricePaise: number; costPaise: number | null; split: { netAfterGstPaise: number }; leftPerSalePaise: number; marginPct: number; health: 'too_thin' | 'tight' | 'healthy' };
    const profitById = new Map<string, ServerProfit>();
    const rowInputs = new Map<string, HTMLInputElement>();
    const paintRows = new Map<string, () => void>();
    const inputStyle = styleOf($<HTMLInputElement>(table, 'tbody input'));
    const profitNotice = document.createElement('p');
    profitNotice.setAttribute('role', 'status');
    profitNotice.style.cssText = 'margin: 10px 0; padding: 10px 14px; border-radius: 12px;';
    wrap.before(profitNotice);
    const profitProductIds = ['t-lotuspond', 't-marigold', 't-teapot'];
    $$<HTMLTableRowElement>(table, 'tbody tr').forEach((tr, rowIndex) => {
      const tds = $$<HTMLTableCellElement>(tr, 'td');
      const p = getState().products.find(x => x.name === norm(tds[0].textContent)) ??
        getState().products.find(x => x.id === profitProductIds[rowIndex]);
      if (!p) return;
      tid(tr, `row-profit-${p.id}`);
      tds[1].textContent = formatINR(p.pricePaise); tds[2].textContent = '—';
      let input = $<HTMLInputElement>(tds[3], 'input');
      if (!input) {
        input = document.createElement('input');
        input.type = 'number'; input.min = '0'; input.step = '1'; input.placeholder = 'Add ₹';
        input.setAttribute('aria-label', `Cost for ${p.name}`);
        setStyle(input, inputStyle);
        tds[3].replaceChildren(input);
      }
      const paintRow = () => {
        const result = profitById.get(p.id);
        if (!result) { tds[4].textContent = '—'; tds[5].textContent = 'Loading server total'; return; }
        tds[2].textContent = formatINR(result.split.netAfterGstPaise);
        if (result.costPaise === null) { tds[4].textContent = '—'; tds[5].textContent = 'Add a cost'; return; }
        tds[4].textContent = formatINR(result.leftPerSalePaise);
        tds[5].innerHTML = ''; const c = document.createElement('span');
        c.textContent = HEALTH_LABEL[result.health === 'too_thin' ? 'too_thin' : result.health];
        setStyle(c, result.health === 'healthy' ? chipHealthy : result.health === 'tight' ? chipTight : chipTight.replace('#FBE3B2', '#F7D9CF').replace('#7A5517', '#8E2A22'));
        tid(c, `status-profit-${p.id}`); tds[5].appendChild(c);
      };
      if (input) {
        tid(input, `input-cost-${p.id}`);
        input.disabled = true; rowInputs.set(p.id, input);
        input.addEventListener('change', async () => {
          if (input.value !== '' && (!Number.isFinite(Number(input.value)) || Number(input.value) < 0)) return;
          input.disabled = true;
          try {
            const saved = await sampleApi<ServerProfit>(`/sample/maker/products/${encodeURIComponent(p.id)}/cost`, {
              method: 'PUT', body: JSON.stringify({ costPaise: input.value === '' ? null : Math.round(Number(input.value) * 100) }),
            });
            profitById.set(p.id, saved);
            input.value = saved.costPaise === null ? '' : String(saved.costPaise / 100);
            profitNotice.textContent = 'Private costs and profit estimates are saved and calculated on the server.';
            profitNotice.style.background = '#F1F7F4'; profitNotice.style.color = '#2C4640';
            paintRow();
          } catch (error) {
            profitNotice.textContent = error instanceof Error ? error.message : 'The private cost was not saved.';
            profitNotice.style.background = '#F7D9CF'; profitNotice.style.color = '#8E2A22';
          } finally { input.disabled = false; }
        });
      }
      paintRows.set(p.id, paintRow);
      paintRow();
    });
    sampleApi<{ sample: true; products: ServerProfit[] }>('/sample/maker/profits')
      .then(result => {
        result.products.forEach(product => {
          profitById.set(product.productId, product);
          const input = rowInputs.get(product.productId);
          if (input) { input.value = product.costPaise === null ? '' : String(product.costPaise / 100); input.disabled = false; }
        });
        profitNotice.textContent = 'Private costs and profit estimates are calculated on the server and visible only to your shop.';
        profitNotice.style.background = '#F1F7F4'; profitNotice.style.color = '#2C4640';
        rowInputs.forEach((input, id) => { if (!profitById.has(id)) input.disabled = true; });
        paintRows.forEach(paint => paint());
      })
      .catch(error => {
        if (error instanceof SampleApiSkippedError) return;
        profitNotice.setAttribute('role', 'alert');
        profitNotice.textContent = error instanceof Error ? error.message : 'Server profit totals could not be loaded. Editing is disabled.';
        profitNotice.style.background = '#F7D9CF'; profitNotice.style.color = '#8E2A22';
      });
  }
  ['#health', '#profits'].forEach(h => { const a = $(root, `a[href="${h}"]`); tid(a, `link-tool-${h.slice(1)}`); });
  const ask = $(root, 'main a[href="#ask"]'); tid(ask, 'link-tool-ask');
  on(ctx, ask, 'click', e => { e.preventDefault(); e.stopPropagation(); window.open('https://wa.me/?text=' + encodeURIComponent('Sahayak, I have a question about my pricing.'), '_blank', 'noopener'); });
}

/* ------------------------------------------------------------------ Settings */
export function hydrateMakerSettings(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  const form = $<HTMLFormElement>(root, 'main form')!;
  const gst = $<HTMLSelectElement>(form, '[data-testid="select-maker-gst"]')!;
  const state = $<HTMLInputElement>(form, '[data-testid="input-maker-state"]')!;
  const trust = $(root, '[data-testid="status-maker-trust"]');
  const count = $(root, '[data-testid="text-approved-count"]');
  const payout = $(root, '[data-testid="text-payout-onboarding"]');
  const message = $(root, '[data-testid="text-maker-settings-status"]');
  const save = $<HTMLButtonElement>(form, 'button[type="submit"]')!;
  tid(gst, 'select-maker-gst'); tid(state, 'input-maker-state'); tid(save, 'button-save-maker-settings');
  let serverReady = false;
  let makerId = '';

  if (supabaseUrl && anonKey) {
    if (save) save.disabled = true;
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
    const token: string = session?.access_token ?? anonKey;
    const uid: string = session?.user?.id ?? '';
    const base = supabaseUrl.replace(/\/$/, '');
    const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}` };
    fetch(`${base}/rest/v1/makers?owner_user_id=eq.${uid}&select=id,brand,gst_registered,state,trusted,approved_count&limit=1`, { headers })
      .then(r => r.json())
      .then((rows: Array<{ id: string; brand: string; gst_registered: boolean; state: string | null; trusted: boolean; approved_count: number }>) => {
        if (!rows?.length) {
          if (message) { message.setAttribute('role', 'alert'); message.textContent = 'Maker profile not found. Contact support.'; }
          return;
        }
        const m = rows[0];
        makerId = m.id;
        gst.value = String(m.gst_registered);
        state.value = m.state ?? '';
        if (trust) trust.textContent = m.trusted ? 'Trusted maker' : 'Not yet trusted';
        if (count) count.textContent = `${m.approved_count} approved listing${m.approved_count === 1 ? '' : 's'}; Baksa controls trust status.`;
        if (payout) payout.textContent = 'Complete UPI/bank details with the Baksa team to receive payouts.';
        serverReady = true;
        if (save) save.disabled = false;
      })
      .catch(error => {
        if (message) { message.setAttribute('role', 'alert'); message.textContent = error instanceof Error ? error.message : 'Settings could not be loaded.'; }
        if (save) save.disabled = true;
      });
    on(ctx, form, 'submit', async event => {
      event.preventDefault();
      if (!serverReady || !makerId) return;
      const stateValue = state.value.trim();
      if (stateValue.length < 2 || stateValue.length > 80) {
        fieldError(state, 'Enter your state or union territory.', 'error-maker-settings');
        return;
      }
      if (save) save.disabled = true;
      try {
        const patchHeaders: Record<string, string> = { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' };
        const res = await fetch(`${base}/rest/v1/makers?id=eq.${encodeURIComponent(makerId)}`, {
          method: 'PATCH', headers: patchHeaders,
          body: JSON.stringify({ gst_registered: gst.value === 'true', state: stateValue }),
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})) as { message?: string }; throw new Error(err.message ?? 'Settings were not saved.'); }
        const [updated]: Array<{ gst_registered: boolean; state: string }> = await res.json();
        if (updated) { gst.value = String(updated.gst_registered); state.value = updated.state; }
        if (message) { message.removeAttribute('role'); message.textContent = 'Your GST status and state were saved.'; }
      } catch (error) {
        if (message) { message.setAttribute('role', 'alert'); message.textContent = error instanceof Error ? error.message : 'Settings were not saved.'; }
      } finally { if (save) save.disabled = false; }
    });
    return;
  }

  sampleApi<{ sample: true; makerId: string; brand: string; trusted: boolean; approvedCount: number; gstRegistered: boolean; state: string; payoutOnboarding: 'not_configured'; message: string }>('/sample/maker/settings')
    .then(result => {
      gst.value = String(result.gstRegistered);
      state.value = result.state;
      trust!.textContent = result.trusted ? 'Trusted maker' : 'Not yet trusted';
      count!.textContent = `${result.approvedCount} approved listing${result.approvedCount === 1 ? '' : 's'}; Baksa controls trust status.`;
      payout!.textContent = result.message;
      serverReady = true;
      save!.disabled = false;
    })
    .catch(error => {
      if (message) { message.setAttribute('role', 'alert'); message.textContent = error instanceof Error ? error.message : 'Settings could not be loaded.'; }
      save!.disabled = true;
    });
  if (save) save.disabled = true;
  on(ctx, form, 'submit', async event => {
    event.preventDefault();
    if (!serverReady) return;
    const stateValue = state.value.trim();
    if (stateValue.length < 2 || stateValue.length > 80) {
      fieldError(state, 'Enter your state or union territory.', 'error-maker-settings');
      return;
    }
    save!.disabled = true;
    try {
      const result = await sampleApi<{ gstRegistered: boolean; state: string }>('/sample/maker/settings', {
        method: 'PUT',
        body: JSON.stringify({ gstRegistered: gst.value === 'true', state: stateValue }),
      });
      gst.value = String(result.gstRegistered); state.value = result.state;
      if (message) { message.removeAttribute('role'); message.textContent = 'Your GST status and state were saved to your sample shop.'; }
    } catch (error) {
      if (message) { message.setAttribute('role', 'alert'); message.textContent = error instanceof Error ? error.message : 'Settings were not saved.'; }
    } finally { save!.disabled = false; }
  });
}

/* ------------------------------------------------------------------ Opportunities and courses */
export function hydrateMakerOpportunities(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);
  void supabaseUrl; void anonKey;
  const arts = $$<HTMLElement>(root, 'main section article');
  const ids = ['op1', 'op2'];
  const serverOpportunityStatus = new Map<string, 'open' | 'yes' | 'no'>();
  const respond = async (id: string, decision: 'yes' | 'no') => {
    try {
      if (ids.includes(id) || id.startsWith('brief-')) {
        const saved = await sampleApi<{ id: string; status: 'open' | 'yes' | 'no' }>(`/sample/maker/opportunities/${encodeURIComponent(id)}/response`, {
          method: 'PATCH', body: JSON.stringify({ decision }),
        });
        serverOpportunityStatus.set(id, saved.status);
      }
      update(s => respondOpp(s, id, decision === 'yes'));
    } catch (error) {
        const card = root.querySelector<HTMLElement>(`[data-testid="card-opp-${id}"]`);
      let notice = card?.querySelector<HTMLElement>('[data-testid="error-opportunity-response"]');
      if (card && !notice) { notice = document.createElement('p'); tid(notice, 'error-opportunity-response'); notice.setAttribute('role', 'alert'); card.appendChild(notice); }
      if (notice) notice.textContent = error instanceof Error ? error.message : 'Your response was not saved.';
    }
  };
  const paint = () => {
    const s = getState();
    arts.forEach((a, i) => {
      const o = s.opps.find(x => x.id === ids[i]); if (!o) return;
      tid(a, `card-opp-${o.id}`);
      const [yes, no] = $$<HTMLButtonElement>(a, 'button');
      tid(yes, `button-opp-yes-${o.id}`); tid(no, `button-opp-no-${o.id}`);
      let st = $(a, '[data-opp-status]');
      const status = serverOpportunityStatus.get(o.id) ?? o.status;
      if (status !== 'open') {
        yes.style.display = 'none'; no.style.display = 'none';
        if (!st) { st = document.createElement('p'); st.setAttribute('data-opp-status', ''); st.setAttribute('style', 'margin: 12px 0 0; font-family: Jost, Georgia, serif; font-size: 13px; color: #2C4640'); a.appendChild(st); }
        tid(st, `status-opp-${o.id}`);
        st.textContent = status === 'yes' ? 'You said yes. The Baksa team will call you with the details.' : 'Not this time. Thanks for letting us know.';
      } else { yes.style.display = ''; no.style.display = ''; st?.remove(); }
    });
    // extra briefs sent from admin
    const host = arts[0]?.parentElement;
    if (host) {
      $$(host, 'article[data-extra]').forEach(x => x.remove());
      s.opps.filter(o => !ids.includes(o.id) && serverOpportunityStatus.has(o.id)).forEach(o => {
        const a = cloneEl(arts[0]); a.setAttribute('data-extra', ''); tid(a, `card-opp-${o.id}`);
        $(a, 'h2')!.textContent = o.title; $(a, 'h2 + p')!.textContent = o.detail;
        const [yes, no] = $$<HTMLButtonElement>(a, 'button');
        $$(a, '[data-opp-status]').forEach(x => x.remove());
        if (o.status === 'open') { yes.style.display = ''; no.style.display = ''; yes.onclick = () => { void respond(o.id, 'yes'); }; no.onclick = () => { void respond(o.id, 'no'); }; }
        else { yes.remove(); no.remove(); const p = document.createElement('p'); p.setAttribute('style', 'margin: 12px 0 0; font-family: Jost, Georgia, serif; font-size: 13px; color: #2C4640'); p.textContent = o.status === 'yes' ? 'You said yes.' : 'Not this time.'; a.appendChild(p); }
        host.appendChild(a);
      });
    }
  };
  arts.forEach((a, i) => { const [yes, no] = $$<HTMLButtonElement>(a, 'button'); on(ctx, yes, 'click', () => { void respond(ids[i], 'yes'); }); on(ctx, no, 'click', () => { void respond(ids[i], 'no'); }); });
  paint(); ctx.cleanups.push(subscribe(paint));
  void sampleApi<{ sample: true; opportunities: Array<{ id: string; type: 'corporate' | 'event'; title: string; detail: string; status: 'open' | 'yes' | 'no' }> }>('/sample/maker/opportunities')
    .then(data => {
      data.opportunities.forEach(o => {
        serverOpportunityStatus.set(o.id, o.status);
        const card = root.querySelector<HTMLElement>(`[data-testid="card-opp-${o.id}"]`);
        if (card) { const heading = $(card, 'h2'); const detail = $(card, 'h2 + p'); if (heading) heading.textContent = o.title; if (detail) detail.textContent = o.detail; }
        update(s => {
          const existing = s.opps.find(old => old.id === o.id);
          const makerId = o.id.endsWith('-m2') ? 'm2' : 'm1';
          const updated = existing
            ? s.opps.map(old => old.id === o.id ? { ...old, title: o.title, detail: o.detail, status: o.status } : old)
            : [...s.opps, { id: o.id, makerId, from: o.id.startsWith('brief-') ? o.id.split('-').slice(1, -1).join('-') : undefined, type: o.type === 'event' ? 'Event' : 'Corporate brief', title: o.title, detail: o.detail, status: o.status }];
          return { ...s, opps: updated };
        });
      });
      paint();
    })
    .catch(error => { const note = document.createElement('p'); tid(note, 'error-opportunities-load'); note.setAttribute('role', 'alert'); note.textContent = error instanceof Error ? error.message : 'Opportunities could not be loaded.'; arts[0]?.parentElement?.insertAdjacentElement('beforebegin', note); });

  const form = $<HTMLFormElement>(root, 'main form');
  if (form) {
    const [title, length, price] = $$<HTMLInputElement>(form, 'input'); const type = $<HTMLSelectElement>(form, 'select')!; const about = $<HTMLTextAreaElement>(form, 'textarea')!;
    tid(title, 'input-proposal-title'); tid(type, 'select-proposal-type'); tid(length, 'input-proposal-length'); tid(price, 'input-proposal-price'); tid(about, 'input-proposal-about');
    const btn = byText<HTMLButtonElement>(form, 'button', 'Send my proposal'); tid(btn, 'button-send-proposal');
    const send = async (e: Event) => {
      e.preventDefault();
      const err = validateProposal({ title: title.value, length: length.value, price: price.value, about: about.value });
      fieldError(btn, err, 'error-proposal'); if (err) return;
      if (btn) btn.disabled = true;
      try {
        const proposal = await sampleApi<{ title: string }>('/sample/maker/masterclass-proposals', {
          method: 'POST',
          body: JSON.stringify({ title: title.value.trim(), type: type.value, duration: length.value.trim(), pricePaise: Math.round(Number(price.value) * 100), about: about.value.trim() }),
        });
        update(s => ({ ...s, proposals: [...s.proposals, { title: title.value.trim(), type: type.value, length: length.value.trim(), pricePaise: Math.round(Number(price.value) * 100), about: about.value.trim(), status: 'sent' }] }));
        const ok = document.createElement('p'); tid(ok, 'text-proposal-sent'); ok.setAttribute('role', 'status');
        ok.setAttribute('style', 'margin: 12px 0 0; background: #D5E6DE; border-radius: 16px; padding: 12px 14px; font-size: 18px; color: #22332F');
        ok.textContent = `Proposal sent: "${proposal.title}". The Baksa team can now review it.`;
        $$(form, '[data-testid="text-proposal-sent"]').forEach(x => x.remove());
        form.appendChild(ok); form.reset();
      } catch (error) {
        fieldError(btn, error instanceof Error ? error.message : 'Proposal could not be saved.', 'error-proposal-save');
      } finally { if (btn) btn.disabled = false; }
    };
    on(ctx, btn, 'click', send); on(ctx, form, 'submit', send);
  }
  if (ctx.path === '/maker/courses') {
    const h = byText(root, 'h1', 'My courses');
    if (h) requestAnimationFrame(() => h.scrollIntoView({ block: 'start' }));
  }
  void TODAY; void BTN_OUTLINE;
}

/* --------------------------------------------------------------- Insights */
export function hydrateMakerInsights(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);


  // Zero all chart/progress bars
  $$(root, '.bar').forEach(bar => { (bar as HTMLElement).style.width = '0'; });

  // Wire time-range chip filter (All time / This month / Last 3 months)
  const chips = $$<HTMLElement>(root, '.chip');
  chips.forEach(chip => {
    on(ctx, chip, 'click', e => {
      e.preventDefault();
      chips.forEach(c => c.classList.remove('on'));
      chip.classList.add('on');
    });
  });

  void supabaseUrl; void anonKey;
}

/* --------------------------------------------------------------- Buzz Lab */
export function hydrateMakerBuzzLab(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);

  // "Join the class" buttons — navigate to messages so maker can reach Baksa team
  $$<HTMLAnchorElement>(root, 'a.btn').forEach(a => {
    if (norm(a.textContent) !== 'Join the class') return;
    a.setAttribute('href', '#');
    on(ctx, a, 'click', e => {
      e.preventDefault();
      ctx.navigate('/maker/messages');
    });
  });

  // "message the Baksa team" link — already has data-route but href="#", wire it
  const msgLink = $<HTMLAnchorElement>(root, 'a[data-route="/maker/messages"]');
  if (msgLink) {
    on(ctx, msgLink, 'click', e => { e.preventDefault(); ctx.navigate('/maker/messages'); });
  }

  // "Continue" / "Certificate" buttons — navigate to opportunities/courses
  $$<HTMLAnchorElement>(root, 'a.btn').forEach(a => {
    const label = norm(a.textContent);
    if (label === 'Continue' || label === 'Certificate') {
      on(ctx, a, 'click', e => { e.preventDefault(); ctx.navigate('/maker/opportunities'); });
    }
  });

  // Wire tabs if present (live class / recorded / upcoming)
  const tabs = $$<HTMLElement>(root, '.tabs a, .chip');
  tabs.forEach(tab => {
    on(ctx, tab, 'click', e => {
      e.preventDefault();
      tabs.forEach(t => t.classList.remove('on'));
      tab.classList.add('on');
    });
  });

  void supabaseUrl; void anonKey;
}

/* --------------------------------------------------------------- Messages */
export function hydrateMakerMessages(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);

  // Always hide hardcoded demo thread items — real users load their own messages
  $$(root, '.it').forEach(item => { (item as HTMLElement).style.display = 'none'; });
  const list = $(root, '.vsb');
  if (list) {
    const empty = document.createElement('p');
    empty.textContent = 'No messages yet. Start a conversation with the Baksa team.';
    empty.setAttribute('style', 'padding: 20px 16px; color: #9B8880; font-size: 14px;');
    list.appendChild(empty);
  }

  // Wire the "Add product" top-bar CTA
  $$<HTMLAnchorElement>(root, '.top a[data-route="/maker/products/new"]').forEach(a => {
    on(ctx, a, 'click', e => { e.preventDefault(); ctx.navigate('/maker/products/new'); });
  });

  void supabaseUrl; void anonKey;
}

/* ------------------------------------------------------------ Page Editor */
export function hydrateMakerPageEditor(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearMakerSampleData(root);

  // Always clear Tathaastu-specific field values — no session gate
  const TATHAASTU_FIELDS: Record<string, true> = { 'Tathaastu': true, 'Delhi NCR': true, 'Florals · Home': true };
  $$(root, '.fl .in').forEach(el => {
    const text = el.textContent?.trim() ?? '';
    if (TATHAASTU_FIELDS[text]) (el as HTMLElement).textContent = '';
  });
  $$(root, '.fl .in .ph2').forEach(el => { (el as HTMLElement).textContent = ''; });

  // Wire "Save draft" button — show a simple saved confirmation
  const saveBtn = $<HTMLAnchorElement>(root, 'a.btn.g');
  if (saveBtn && norm(saveBtn.textContent) === 'Save draft') {
    on(ctx, saveBtn, 'click', e => {
      e.preventDefault();
      saveBtn.textContent = 'Saved';
      setTimeout(() => { saveBtn.textContent = 'Save draft'; }, 2000);
    });
  }

  // Wire "Send for review" button — navigate to messages (Baksa team reviews the page)
  const reviewBtn = $<HTMLAnchorElement>(root, 'a.btn.p:not(.s)');
  if (reviewBtn && norm(reviewBtn.textContent) === 'Send for review') {
    on(ctx, reviewBtn, 'click', e => {
      e.preventDefault();
      ctx.navigate('/maker/messages');
    });
  }

  // Wire "Open full page" link — navigate to the maker's public page
  const previewLink = $<HTMLAnchorElement>(root, 'a.lnk.xs[data-route="/maker"]');
  if (previewLink && norm(previewLink.textContent) === 'Open full page') {
    on(ctx, previewLink, 'click', async e => {
      e.preventDefault();
      // The signed-in maker's own public page (/makers/<brand>); the directory if it can't be found.
      let to = '/makers';
      try {
        const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
        const session = sessionKey ? JSON.parse(localStorage.getItem(sessionKey) ?? '{}') : {};
        const uid: string | undefined = session?.user?.id;
        if (uid && supabaseUrl && anonKey) {
          const rows = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/makers?owner_user_id=eq.${uid}&select=brand,published&limit=1`,
            { headers: { apikey: anonKey, Authorization: `Bearer ${session.access_token ?? anonKey}` } }).then(r => r.json()) as { brand: string; published: boolean }[];
          const brand = Array.isArray(rows) && rows[0]?.published ? rows[0].brand : '';
          const slug = brand.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
          if (slug) to = `/makers/${slug}`;
        }
      } catch { /* keep the directory */ }
      ctx.navigate(to);
    });
  }

  // Wire "message the Baksa team" link
  const msgLink = $<HTMLAnchorElement>(root, 'a[data-route="/maker/messages"]');
  if (msgLink) {
    on(ctx, msgLink, 'click', e => { e.preventDefault(); ctx.navigate('/maker/messages'); });
  }

  void supabaseUrl; void anonKey;
}
