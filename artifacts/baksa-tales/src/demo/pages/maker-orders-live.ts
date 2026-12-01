/**
 * Maker Orders on real data (roadmap 2.9). Fills the approved MakerOrders
 * template from /api/maker/orders: only the maker's own paid orders. Each order
 * shows its one next step — pack it, then add the courier and tracking — plus
 * the packing slip (prices hidden when the buyer asked), the gift note, where
 * to send it and its history. Only the Baksa team marks an order delivered.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR } from '../store';
import { liveApi, supabaseClient } from '../live-api';

export interface MakerOrder {
  id: string; ref: string; status: string; createdAt: string; paymentStatus: string; maker: string;
  productName: string; productSlug: string; productImage: string | null; quantity: number; unitPricePaise: number; linePaise: number;
  dispatchBy: string; giftNote: string; hidePrices: boolean; gstBusiness: string; gstin: string;
  deliveryName: string; deliveryPhone: string; deliveryCity: string; deliveryState: string; deliveryPincode: string; deliveryAddress: string;
  carrier: string; trackingNumber: string; issueNote: string; deliveredOn: string | null;
  events: { status: string; note: string | null; at: string }[];
}

const TABS: [string, (o: MakerOrder) => boolean][] = [
  ['To do', o => o.paymentStatus === 'paid' && ['new', 'packed', 'delayed', 'problem'].includes(o.status)],
  ['On the way', o => o.paymentStatus === 'paid' && o.status === 'dispatched'],
  ['Delivered', o => o.status === 'delivered'],
  ['Returns', o => o.status === 'refunded' || o.paymentStatus === 'refunded'],
];
const LABEL: Record<string, string> = { new: 'New', packed: 'Packed', dispatched: 'On the way', delivered: 'Delivered',
  delayed: 'Delayed', problem: 'Problem reported', refunded: 'Refunded' };
const STAGE: Record<string, number> = { new: 1, delayed: 1, problem: 1, packed: 2, dispatched: 3, delivered: 4 };
const THUMBS = ['#F8ECE7', '#FAF1D6', '#E9EDE2', '#EEEAF3', '#F3E3D3'];
const BOX = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#752F43" stroke-width="1.5"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/></svg>';

const shortDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const today = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })).toISOString().slice(0, 10);
const firstName = (name: string) => { const [a, b] = name.trim().split(/\s+/); return b ? `${a} ${b[0]}.` : a ?? ''; };

export function nextStep(o: MakerOrder): string {
  if (o.paymentStatus === 'refunded' || o.status === 'refunded') return 'Refunded';
  return ({ new: 'Pack it', delayed: 'Pack it when ready', packed: 'Add the courier', problem: 'With the Baksa team',
    dispatched: 'On the way', delivered: 'Delivered' } as Record<string, string>)[o.status] ?? '';
}

/** The packing slip: prices left off when the buyer asked for a gift slip. */
export function packingSlip(o: MakerOrder): string {
  const price = o.hidePrices ? '' : `<td style="text-align:right">${formatINR(o.linePaise)}</td>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Packing slip ${esc(o.ref)}</title>
<style>body{font-family:Georgia,serif;color:#3A1824;margin:40px;max-width:640px}h1{font-size:26px;margin:0}small{color:#8A7C75}
table{width:100%;border-collapse:collapse;margin:22px 0}td,th{padding:10px 0;border-bottom:1px solid #E8DDD1;text-align:left}
.box{border:1px solid #E8DDD1;border-radius:10px;padding:14px 16px;margin-top:14px}.note{font-style:italic;font-size:17px;line-height:1.5}</style></head>
<body><h1><img src="${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/brand/logo-burgundy.png" alt="Baksa Tales" style="height:44px;width:auto"></h1><small>Packing slip</small>
<p><b>Order ${esc(o.ref)}</b> · ${esc(new Date(o.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' }))}</p>
<div class="box"><b>Deliver to</b><br>${esc(o.deliveryName)}<br>${esc(o.deliveryAddress)}<br>Phone ${esc(o.deliveryPhone)}</div>
<table><tr><th>Piece</th><th>Qty</th>${o.hidePrices ? '' : '<th style="text-align:right">Amount</th>'}</tr>
<tr><td>${esc(o.productName)}<br><small>by ${esc(o.maker)}</small></td><td>${o.quantity}</td>${price}</tr></table>
${o.giftNote ? `<div class="box"><b>Gift note</b><p class="note">“${esc(o.giftNote)}”</p></div>` : ''}
${o.gstin ? `<div class="box"><b>GST invoice requested</b><br>${esc(o.gstBusiness)} · GSTIN ${esc(o.gstin)}</div>` : ''}
<p><small>${o.hidePrices ? 'This is a gift: prices are not shown. ' : ''}Questions? hello@baksatales.com</small></p></body></html>`;
}

function printSlip(o: MakerOrder) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open(); doc.write(packingSlip(o)); doc.close();
  setTimeout(() => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { /* blocked */ } setTimeout(() => frame.remove(), 60_000); }, 150);
}

export function hydrateMakerOrdersLive(ctx: Ctx) {
  const { root } = ctx;
  const grid = $$(root, '.grid')[0];
  const list = grid?.children[0] as HTMLElement | undefined, panel = grid?.children[1] as HTMLElement | undefined;
  if (!grid || !list || !panel) return;
  $$(root, '.sample').forEach(el => el.remove());
  // Not built yet: Shiprocket pickup and a saved pickup address. Hide rather than show dead buttons.
  $$<HTMLElement>(root, '.ph .btn').filter(b => /pickup address/i.test(b.textContent ?? '')).forEach(b => { b.style.display = 'none'; });
  const tabs = $$<HTMLAnchorElement>(root, '.tabs a');
  tabs.forEach(a => { if (/corporate/i.test(a.textContent ?? '')) a.style.display = 'none'; });
  const navCount = $$<HTMLElement>(root, 'aside nav a').find(a => /orders/i.test(a.textContent ?? ''))?.querySelector<HTMLElement>('.ct') ?? null;
  // The design's other sidebar badges are sample numbers: hide them until those pages are real.
  $$<HTMLElement>(root, 'aside nav a .ct').forEach(ct => { if (ct !== navCount) ct.style.display = 'none'; });
  tid(list, 'maker-orders-list'); tid(panel, 'maker-order-detail');

  let token = '';
  let orders: MakerOrder[] = [];
  let tab = 0;
  let open: string | null = null;
  let flash: { id: string; text: string; ok: boolean } | null = null;
  let showIssue = false;
  let busy = false;

  const auth = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    token = data.session?.access_token ?? '';
    return token;
  };
  const inTab = (i: number) => orders.filter(TABS[i]![1]);

  function message(text: string) {
    list!.innerHTML = `<div class="card" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-maker-orders-message">${esc(text)}</div>`;
    panel!.style.display = 'none';
  }

  function cardHtml(o: MakerOrder, i: number): string {
    const stage = STAGE[o.status] ?? 0;
    const bars = [1, 2, 3, 4].map(n => `<span style="flex:1;height:5px;border-radius:9px;background:${n <= stage ? '#3F5B3A' : '#E8DDD1'}"></span>`).join('');
    const late = ['new', 'packed', 'delayed'].includes(o.status) && o.dispatchBy < today();
    const when = o.status === 'dispatched' ? `${esc(o.carrier)} · ${esc(o.trackingNumber)}`
      : o.status === 'delivered' ? (o.deliveredOn ? `Delivered ${shortDate(o.deliveredOn)}` : 'Delivered')
      : ['new', 'packed', 'delayed'].includes(o.status) ? (late ? `Was due ${shortDate(o.dispatchBy)}` : `Dispatch by ${shortDate(o.dispatchBy)}`) : '';
    const action = o.status === 'new' || o.status === 'delayed' ? `<span class="btn ${o.id === open ? 'p' : ''} s">Pack it</span>`
      : o.status === 'packed' ? `<span class="btn ${o.id === open ? 'p' : ''} s">Add courier</span>`
      : `<span class="pill ${o.status === 'problem' ? 't-hot' : o.status === 'refunded' ? 't-off' : 't-ok'}"><i></i>${esc(LABEL[o.status] ?? o.status)}</span>`;
    const selected = o.id === open ? 'border-color:#C98EA0;box-shadow:0 0 0 3px #F8ECE7;' : '';
    const amount = o.hidePrices ? '' : ` · ${formatINR(o.linePaise)}`;
    return `<div class="card" data-order="${esc(o.id)}" data-testid="card-maker-order-${esc(o.ref)}" style="padding:18px 22px;margin-bottom:12px;cursor:pointer;${selected}">
      <div class="row" style="gap:18px"><span class="thumb" style="background:${THUMBS[i % THUMBS.length]};width:42px;height:42px;overflow:hidden">${o.productImage ? `<img src="${esc(o.productImage)}" alt="" style="width:100%;height:100%;object-fit:cover">` : BOX}</span>
      <div style="flex:1"><div class="row" style="gap:10px"><b style="font-weight:500;font-size:15px">${esc(o.productName)}${o.quantity > 1 ? ` ×${o.quantity}` : ''}</b>${o.giftNote || o.hidePrices ? '<span class="pill t-hot" style="height:22px">Gift</span>' : ''}</div>
      <div class="sm muted" style="margin-top:3px">#${esc(o.ref)} · ${esc(firstName(o.deliveryName))} · ${esc(o.deliveryCity || o.deliveryState)}${amount}</div></div>
      <div style="text-align:right"><div style="margin-bottom:6px"><div class="row" style="gap:4px;width:180px">${bars}</div></div><div class="xs ${late ? 'dn' : 'muted'}">${when}</div></div>
      ${action}</div></div>`;
  }

  function stepRow(n: number, state: 'done' | 'on' | '', title: string, text: string) {
    return `<div class="row" style="align-items:flex-start;gap:12px;margin-bottom:14px"><span class="step ${state}"><i>${state === 'done' ? '✓' : n}</i></span>
      <div style="flex:1"><div style="font-size:14px;font-weight:500">${title}</div><div class="xs muted" style="margin-top:2px;line-height:1.5">${text}</div></div></div>`;
  }

  function panelHtml(o: MakerOrder): string {
    const stage = STAGE[o.status] ?? 0;
    const canPack = o.status === 'new' || o.status === 'delayed';
    const canSend = o.status === 'packed';
    const canReport = ['new', 'packed', 'delayed', 'dispatched'].includes(o.status) && o.paymentStatus === 'paid';
    const steps = stepRow(1, stage >= 2 ? 'done' : 'on', 'Print the packing slip',
        o.hidePrices ? 'Prices are hidden on the slip because the buyer asked for a gift slip.' : 'The slip lists the piece and its price.')
      + stepRow(2, stage >= 2 ? 'done' : o.giftNote ? 'on' : 'done', o.giftNote ? 'Write the note card' : 'No gift note',
        o.giftNote ? `“${esc(o.giftNote)}” Copy it neatly by hand.` : 'This order has no note to write.')
      + stepRow(3, stage >= 3 ? 'done' : canSend ? 'on' : '', 'Pack and add the courier',
        stage >= 3 ? `${esc(o.carrier)} · tracking ${esc(o.trackingNumber)}` : 'Book your courier, then add its name and the tracking number here.');
    const sendTo = `<div class="note l" style="margin:6px 0 16px;display:block" data-testid="text-ship-to"><b style="font-weight:500">Send to</b><br>${esc(o.deliveryName)}<br>${esc(o.deliveryAddress)}<br>Phone ${esc(o.deliveryPhone)}
      ${o.gstin ? `<br><br><b style="font-weight:500">GST invoice</b><br>${esc(o.gstBusiness)} · GSTIN ${esc(o.gstin)}` : ''}</div>`;
    const field = (name: string, ph: string) => `<input data-field="${name}" data-testid="input-${name}" placeholder="${ph}" maxlength="${name === 'carrier' ? 100 : 120}"
      style="flex:1;min-width:140px;height:38px;border:1px solid #E8DDD1;border-radius:10px;padding:0 12px;font:inherit;font-size:13.5px;background:#fff">`;
    const buttons = [`<button type="button" class="btn g s" data-act="slip" data-testid="button-print-slip">Print slip</button>`];
    if (canPack) buttons.push(`<button type="button" class="btn p s" data-act="packed" data-testid="button-mark-packed">Mark as packed</button>`);
    const courier = canSend ? `<div class="row wrap" style="gap:8px;margin-bottom:10px">${field('carrier', 'Courier, e.g. Delhivery')}${field('tracking', 'Tracking number')}</div>` : '';
    if (canSend) buttons.push(`<button type="button" class="btn p s" data-act="dispatched" data-testid="button-mark-sent">Mark as sent</button>`);
    const issue = canReport ? (showIssue
      ? `<div style="margin-top:12px"><textarea data-field="note" data-testid="input-issue-note" maxlength="1000" rows="3" placeholder="What's happening? The Baksa team will see this."
          style="width:calc(100% - 26px);border:1px solid #E8DDD1;border-radius:10px;padding:10px 12px;font:inherit;font-size:13.5px;resize:vertical"></textarea>
          <div class="row wrap" style="gap:8px;margin-top:8px">${o.status !== 'dispatched' ? '<button type="button" class="btn g s" data-act="delayed" data-testid="button-report-delay">It will be late</button>' : ''}
          <button type="button" class="btn g s" data-act="problem" data-testid="button-report-problem">Report a problem</button></div></div>`
      : `<p class="xs muted" style="margin-top:12px">Running late or a problem with this order? <a class="lnk xs" href="#" data-act="issue" data-testid="link-report-issue">Tell the Baksa team</a></p>`) : '';
    const msg = flash && flash.id === o.id ? `<div class="xs" data-testid="text-order-flash" style="margin:10px 0;padding:10px 12px;border-radius:10px;background:${flash.ok ? '#F1F7F4' : '#FBECEC'};color:${flash.ok ? '#2C4640' : '#8A2D2D'}">${esc(flash.text)}</div>` : '';
    const issueNote = o.issueNote && ['delayed', 'problem'].includes(o.status) ? `<div class="xs" style="margin-bottom:12px;color:#8A2D2D">Your note: ${esc(o.issueNote)}</div>` : '';
    const history = o.events.length ? `<div class="cap" style="margin:18px 0 8px">History</div>${o.events.map(e =>
      `<div class="xs muted" style="margin-bottom:4px">${esc(LABEL[e.status] ?? e.status)} · ${new Date(e.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}${e.note ? ` · ${esc(e.note)}` : ''}</div>`).join('')}` : '';
    return `<div class="row"><span class="eb" style="flex:1">#${esc(o.ref)} · ${esc(nextStep(o))}</span>${o.giftNote || o.hidePrices ? '<span class="pill t-hot"><i></i>Gift</span>' : ''}</div>
      <h3 style="margin-top:10px">${esc(o.productName)}${o.quantity > 1 ? ` ×${o.quantity}` : ''}</h3>
      <p class="xs muted" style="margin-top:4px">For ${esc(o.deliveryName)}, ${esc(o.deliveryCity || o.deliveryState)} ${esc(o.deliveryPincode)}${o.hidePrices ? '' : ` · ${formatINR(o.linePaise)}`}</p>
      <div class="cap" style="margin:18px 0 10px">Your three steps</div>${steps}${sendTo}${issueNote}${msg}${courier}
      <div class="row wrap" style="gap:8px">${buttons.join('')}</div>${issue}${history}`;
  }

  function render() {
    const counts = TABS.map((_, i) => inTab(i).length);
    tabs.forEach((a, i) => {
      if (i >= TABS.length) return;
      a.classList.toggle('on', i === tab);
      const n = a.querySelector('span'); if (n) n.textContent = String(counts[i]);
      tid(a, `tab-maker-orders-${i}`);
    });
    if (navCount) { navCount.setAttribute('data-live', ''); navCount.style.display = counts[0] ? '' : 'none'; navCount.textContent = String(counts[0]); }
    const shown = inTab(tab);
    if (open && !orders.some(o => o.id === open)) open = null;
    if (!open || !shown.some(o => o.id === open)) open = shown[0]?.id ?? null;
    list!.innerHTML = shown.length ? shown.map(cardHtml).join('')
      : `<div class="card" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-maker-orders-empty">${
        tab === 0 ? (orders.length ? 'Nothing to pack right now. New orders appear here as soon as they are paid.' : 'No orders yet. When someone buys one of your pieces, it appears here with what to do next.')
          : 'Nothing here yet.'}</div>`;
    const current = orders.find(o => o.id === open);
    panel!.style.display = current ? '' : 'none';
    panel!.innerHTML = current ? panelHtml(current) : '';
    wire();
  }

  function wire() {
    $$<HTMLElement>(list!, '[data-order]').forEach(card => card.addEventListener('click', () => {
      const id = card.getAttribute('data-order')!; if (id !== open) { open = id; showIssue = false; flash = null; render(); }
    }));
    const current = orders.find(o => o.id === open);
    if (!current) return;
    $$<HTMLElement>(panel!, '[data-act]').forEach(b => b.addEventListener('click', async e => {
      e.preventDefault(); e.stopPropagation();
      const act = b.getAttribute('data-act')!;
      if (act === 'slip') { printSlip(current); return; }
      if (act === 'issue') { showIssue = true; render(); $<HTMLTextAreaElement>(panel!, '[data-field="note"]')?.focus(); return; }
      if (busy) return;
      const val = (f: string) => $<HTMLInputElement>(panel!, `[data-field="${f}"]`)?.value.trim() ?? '';
      const local = act === 'dispatched' && (!val('carrier') || !val('tracking')) ? 'Add the courier and the tracking number first.'
        : (act === 'delayed' || act === 'problem') && !val('note') ? 'Write a short note first, so the Baksa team knows what is happening.' : '';
      if (local) { flash = { id: current.id, text: local, ok: false }; const keep = { carrier: val('carrier'), tracking: val('tracking'), note: val('note') }; render(); restore(keep); return; }
      busy = true; (b as HTMLButtonElement).disabled = true; b.textContent = 'Saving…';
      try {
        const r = await liveApi<{ message: string }>(await auth(), `/maker/orders/${current.id}`, { method: 'PATCH',
          body: { status: act, trackingNumber: val('tracking'), carrier: val('carrier'), note: val('note') } });
        flash = { id: current.id, text: r.message, ok: true }; showIssue = false;
      } catch (err) { flash = { id: current.id, text: err instanceof Error ? err.message : 'The order could not be updated.', ok: false }; }
      busy = false;
      await load(current.id);
    }));
  }
  function restore(v: { carrier: string; tracking: string; note: string }) {
    for (const [f, value] of Object.entries(v)) { const el = $<HTMLInputElement>(panel!, `[data-field="${f}"]`); if (el && value) el.value = value; }
  }

  async function load(keepOpen?: string) {
    try {
      if (!(await auth())) { message('Sign in with your maker account to see your orders.'); return; }
      orders = (await liveApi<{ orders: MakerOrder[] }>(token, '/maker/orders')).orders;
      if (keepOpen) { open = keepOpen; const o = orders.find(x => x.id === keepOpen); if (o) tab = Math.max(0, TABS.findIndex(([, f]) => f(o))); }
      const brand = orders[0]?.maker;
      const chip = $(root, '.shopchip');
      if (brand && chip) {
        const name = chip.querySelector<HTMLElement>('div[style*="font-size:14px"]'); if (name) name.textContent = brand;
        const av = chip.querySelector<HTMLElement>('.av'); if (av) av.textContent = brand.trim()[0]?.toUpperCase() ?? '';
      }
      render();
    } catch (e) { message(e instanceof Error ? e.message : 'Your orders could not be loaded.'); }
  }

  tabs.forEach((a, i) => a.addEventListener('click', e => {
    e.preventDefault();
    if (i >= TABS.length) return;
    tab = i; open = null; showIssue = false; flash = null; render();
  }));

  message('Loading your orders…');
  void load(ctx.search.get('open') ?? undefined); // Home links straight to an order
}
