/**
 * Track an order (roadmap P.14): order number + delivery phone → the real
 * progress from /api/orders/track, shown in the design's own result panel.
 */
import { $, $$, type Ctx, tid } from '../dom';
import { whatsappUrl } from '../contact';

interface Tracked {
  ref: string; status: string; orderedAt: string; productName: string; quantity: number; maker: string; city: string;
  carrier: string; trackingNumber: string; deliveredOn: string | null; events: { status: string; at: string }[];
}
const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const day = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

function headline(o: Tracked): string {
  const city = `<em style="color: #752F43">${esc(o.city || 'you')}.</em>`;
  switch (o.status) {
    case 'new': return `Being made ready for ${city}`;
    case 'packed': return `Packed and ready for ${city}`;
    case 'dispatched': return `On its way to ${city}`;
    case 'delivered': return `Delivered in ${city}`;
    case 'delayed': return `Running a little late for ${city}`;
    case 'problem': return `We’re sorting something out`;
    case 'refunded': return `This order was refunded`;
    default: return `Order received`;
  }
}

export function hydrateTrackOrder(ctx: Ctx) {
  const { root } = ctx;
  const [orderInput, phoneInput] = $$<HTMLInputElement>(root, 'input[type="text"]');
  const find = $<HTMLAnchorElement>(root, 'a[href="#found"]');
  const panel = find?.closest('section')?.children[1] as HTMLElement | undefined;
  if (!orderInput || !phoneInput || !find || !panel) return;
  tid(orderInput, 'input-track-order'); tid(phoneInput, 'input-track-phone'); tid(find, 'button-track-find'); tid(panel, 'panel-track-result');
  orderInput.placeholder = 'BT-261128-a1b2c3';
  orderInput.autocomplete = 'off';
  phoneInput.inputMode = 'numeric'; phoneInput.autocomplete = 'tel-national';

  const label = $<HTMLParagraphElement>(panel, 'p');
  const title = $<HTMLHeadingElement>(panel, 'h2');
  const sub = title?.nextElementSibling as HTMLParagraphElement | null;
  const steps = $$<HTMLDivElement>(panel, 'div[style*="flex: 1"]');
  const progress = $$<HTMLSpanElement>(panel, 'span[style*="position: absolute"]')[1];
  const courier = $<HTMLAnchorElement>(panel, 'a[href="#courier"]');
  const help = $$<HTMLAnchorElement>(panel, 'a').find(a => /need help/i.test(a.textContent ?? ''));
  if (help) { help.href = whatsappUrl(); help.target = '_blank'; help.rel = 'noopener noreferrer'; }

  const message = document.createElement('p');
  message.setAttribute('role', 'status'); tid(message, 'text-track-message');
  message.style.cssText = 'margin: 16px 0 0; font-size: 14px; line-height: 1.6; color: #752F43';
  message.hidden = true;
  find.parentElement!.after(message);
  panel.hidden = true; // nothing to show until a real order is found

  const say = (text: string) => { message.textContent = text; message.hidden = !text; };

  function render(o: Tracked) {
    if (label) label.textContent = `Order ${o.ref}`;
    if (title) title.innerHTML = headline(o);
    if (sub) {
      const bits = [`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''} by ${o.maker}`];
      if (o.trackingNumber) bits.push(`With ${o.carrier} · tracking ${o.trackingNumber}`);
      if (o.status === 'delayed' || o.status === 'problem') bits.push('We’ll be in touch, or message us any time');
      sub.textContent = bits.join(' · ');
    }
    const when = (s: string) => o.events.find(e => e.status === s)?.at;
    const delivered = o.deliveredOn ?? when('delivered') ?? null;
    const points = [
      { name: 'Ordered', at: o.orderedAt, done: true },
      { name: `Packed by ${o.maker}`, at: when('packed'), done: ['packed', 'dispatched', 'delivered'].includes(o.status) || !!when('packed') },
      { name: 'On its way', at: when('dispatched'), done: ['dispatched', 'delivered'].includes(o.status) || !!when('dispatched') },
      { name: 'Delivered', at: delivered, done: o.status === 'delivered' },
    ];
    const reached = points.reduce((n, p, i) => p.done ? i : n, 0);
    steps.slice(0, 4).forEach((step, i) => {
      const [dot, name, date] = $$<HTMLSpanElement>(step, ':scope > span');
      const p = points[i];
      if (dot) { dot.textContent = p.done ? '✓' : ''; dot.style.background = p.done ? '#752F43' : '#FFFDF9'; dot.style.borderColor = p.done ? '#752F43' : '#E8DDD1'; }
      if (name) { name.textContent = p.name; name.style.fontWeight = i === reached ? '500' : '300'; }
      if (date) date.textContent = p.done ? day(p.at) : '';
    });
    if (progress) progress.style.width = `${reached * 25}%`;
    if (courier) {
      courier.hidden = !o.trackingNumber;
      courier.href = `https://www.google.com/search?q=${encodeURIComponent(`${o.carrier} tracking ${o.trackingNumber}`)}`;
      courier.target = '_blank'; courier.rel = 'noopener noreferrer';
      courier.style.display = o.trackingNumber ? '' : 'none';
    }
    panel!.hidden = false;
  }

  let busy = false;
  async function lookup() {
    if (busy) return;
    const orderNumber = orderInput.value.trim();
    const phone = phoneInput.value.replace(/\D/g, '').slice(-10);
    if (orderNumber.length < 3) { say('Enter your order number. It starts with BT- and is in your confirmation.'); orderInput.focus(); return; }
    if (!/^[6-9]\d{9}$/.test(phone)) { say('Enter the 10-digit phone number you gave at checkout.'); phoneInput.focus(); return; }
    busy = true; say('Looking for your order…'); find!.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch('/api/orders/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderNumber, phone }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { panel!.hidden = true; say(body.error ?? 'We couldn’t look that up right now. Please try again.'); return; }
      say(''); render(body as Tracked);
      panel!.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      say('We couldn’t reach our servers. Check your connection and try again.');
    } finally { busy = false; find!.removeAttribute('aria-busy'); }
  }

  const onFind = (e: Event) => { e.preventDefault(); e.stopPropagation(); void lookup(); };
  find.addEventListener('click', onFind);
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') onFind(e); };
  orderInput.addEventListener('keydown', onKey); phoneInput.addEventListener('keydown', onKey);
  ctx.cleanups.push(() => { find.removeEventListener('click', onFind); orderInput.removeEventListener('keydown', onKey); phoneInput.removeEventListener('keydown', onKey); });

  // /track?order=BT-… (the confirmation page's link) fills the order number; the phone is never put in a link.
  const preset = ctx.search.get('order');
  if (preset) { orderInput.value = preset.slice(0, 40); phoneInput.focus(); }
}
