/**
 * The shopper's account on the approved design (bugs #26, #27, #29, #31; script 039).
 * One page with its own menu: Overview, Orders, Wishlist, Gift reminders,
 * Addresses, Gift notes and "Your details" (preferences, vibe, budget, updates).
 * The whole page takes on the colours of the gifting vibe the shopper picks.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR, getState, subscribe, toggleWishlist, update } from '../store';
import { liveCatalog } from './public-live';
import { itemProgress, type BuyerPurchase } from '../../pages/BuyerOrders';

type Tab = 'overview' | 'orders' | 'wishlist' | 'reminders' | 'addresses' | 'notes' | 'details';
const TABS: [Tab, string, string][] = [['overview', 'Overview', '/account'], ['orders', 'Orders', '/account/orders'], ['wishlist', 'Wishlist', '/account/wishlist'],
  ['reminders', 'Gift reminders', '/account/reminders'], ['addresses', 'Addresses', '/account/addresses'], ['notes', 'Gift notes', '/account/notes'], ['details', 'Your details and preferences', '/account/details']];
export const accountTab = (path: string): Tab => (TABS.find(t => t[2] === path)?.[0]) ?? (path === '/account/profile' || path === '/account/privacy' ? 'details' : 'overview');

/** The five gifting vibes and their colours (from the mood pages). */
export const VIBES: Record<string, { name: string; line: string; hero: string; tint: string; accent: string; edge: string }> = {
  explorer: { name: 'The Explorer', line: 'Curious, adventurous, never the obvious gift', hero: '#FAF1D6', tint: '#FDF8EC', accent: '#8C6A14', edge: '#EADBB0' },
  heart: { name: 'The Heart-Giver', line: 'Warm, personal, gifts that say “I remembered”', hero: '#F4E7E5', tint: '#FBF4F2', accent: '#B2365B', edge: '#EBCFD2' },
  showstopper: { name: 'The Showstopper', line: 'Bold, beautiful, made to be noticed', hero: '#EEEAF3', tint: '#F8F6FB', accent: '#5E4A8C', edge: '#DAD3E8' },
  soother: { name: 'The Soul Soother', line: 'Calm, gentle, gifts that slow the day down', hero: '#E9EDE2', tint: '#F5F7F1', accent: '#4F6B45', edge: '#D3DCC8' },
  thoughtful: { name: 'The Thoughtful Planner', line: 'Ahead of time, every detail considered', hero: '#F3E3D3', tint: '#FBF4EC', accent: '#9A5A2C', edge: '#E6CFB8' },
};
const PLAIN = { hero: '#F8ECE7', tint: '#FFFDF9', accent: '#752F43', edge: '#E8DDD1' };
/** Budget stops in rupees: the slider moves between these, so the label always matches (bug #26). */
export const BUDGETS = [500, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 15000, 25000, 50000, 75000, 100000];
const OCCASIONS = ['Birthday', 'Anniversary', 'Wedding', 'Housewarming', 'Baby shower', 'Diwali and festivals', 'Thank you', 'Just because', 'Corporate'];
const STYLES = ['Handcrafted', 'Sustainable', 'Minimal', 'Colourful', 'Traditional', 'Contemporary', 'Rustic', 'Luxe'];

interface Address { id: string; fullName: string; phone: string; house: string; road: string; pincode: string; city: string; state: string; isDefault: boolean }
interface Reminder { id: string; title: string; day: string; yearly: boolean; remindDays: number; next: string }
interface Account { ready: boolean; email: string; maker: boolean; addresses: Address[]; reminders: Reminder[];
  profile: { fullName: string; phone: string; occasionPrefs: string[]; stylePrefs: string[]; budgetMaxPaise: number | null; giftVibe: string | null; updatesWhatsapp: boolean } }

const SERIF = "font-family:'Bodoni Moda',Didot,Georgia,serif;font-weight:400";
const box = 'width:100%;border:1px solid var(--acc-edge);border-radius:10px;background:#fff;padding:11px 14px;font:inherit;font-size:15px;color:#352C2B;box-sizing:border-box';
const day = (d: string, year = false) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
const daysTo = (d: string) => Math.round((new Date(`${d}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 864e5);
const card = (inner: string, extra = '') => `<section style="padding:28px 30px;background:#FFFDF9;border:1px solid var(--acc-edge);${extra}">${inner}</section>`;
const h2 = (t: string, link = '') => `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:18px"><h2 style="margin:0;${SERIF};font-size:26px">${t}</h2>${link}</div>`;
const go = (to: string, label: string) => `<a href="${to}" data-go="${to}" class="ul" style="color:var(--acc);font-size:14px;text-decoration:none">${label} →</a>`;
const btn = (label: string, attrs: string, primary = true) => `<button type="button" ${attrs} style="height:44px;padding:0 22px;border:${primary ? '0' : '1px solid var(--acc-edge)'};background:${primary ? 'var(--acc)' : 'transparent'};color:${primary ? '#fff' : 'var(--acc)'};font:inherit;font-size:11px;font-weight:500;letter-spacing:.2em;text-transform:uppercase;cursor:pointer">${label}</button>`;

async function token() {
  const sb = await supabaseClient();
  return sb ? (await sb.auth.getSession()).data.session?.access_token ?? '' : '';
}

export function hydrateAccountLive(ctx: Ctx) {
  const tab = accountTab(ctx.path);
  // Keep the approved page's top (breadcrumb + greeting) and replace the two-column body.
  const sections = $$<HTMLElement>(ctx.root, 'section').filter(s => !s.parentElement?.closest('section'));
  const hero = sections[0]; const bodySec = sections[1];
  if (!hero || !bodySec) return;
  const page = document.createElement('div'); tid(page, 'account-live');
  hero.before(page); page.appendChild(hero); page.appendChild(bodySec);
  sections.slice(2).forEach(s => s.remove());
  const title = $<HTMLElement>(hero, 'h1');
  const sub = title?.nextElementSibling as HTMLElement | null;
  const nav = $<HTMLElement>(bodySec, 'nav'); const main = nav?.nextElementSibling as HTMLElement | null;
  if (!nav || !main) return;
  page.classList.add('acct'); hero.classList.add('acct-hero'); bodySec.classList.add('acct-body'); nav.classList.add('acct-nav');
  const css = document.createElement('style');
  css.textContent = `@media (max-width: 820px) {
    .acct .acct-hero > div { padding: 28px 20px 32px !important }
    .acct .acct-hero h1 { font-size: 38px !important }
    .acct .acct-hero h1 + p { font-size: 14.5px !important }
    .acct .acct-hero > div > div { margin-top: 20px !important }
    .acct .acct-hero .hover-bob { display: none !important }
    .acct .acct-body { display: block !important; padding: 0 16px 72px !important }
    .acct .acct-nav { position: static !important; flex-direction: row !important; overflow-x: auto; gap: 4px !important; margin: 0 -16px 22px; padding: 10px 16px; border-bottom: 1px solid var(--acc-edge); scrollbar-width: none }
    .acct .acct-nav a { flex: none; white-space: nowrap; margin-top: 0 !important; padding: 9px 14px !important; border-left: 0 !important; border-radius: 99px; font-size: 13.5px !important }
    .acct section section { padding: 20px 18px !important }
    .acct form[data-rem-form], .acct form[data-addr-form], .acct .acct-two { grid-template-columns: 1fr !important }
    .acct h2 { font-size: 22px !important }
    .acct .acct-nav a.acct-signout-phone { display: block !important }
  }`;
  page.appendChild(css);
  main.style.display = 'block'; main.innerHTML = '<p style="color:#71645E">Loading…</p>';

  let acc: Account | null = null; let orders: BuyerPurchase[] = []; let flash: { text: string; ok: boolean } | null = null; let busy = false;
  let draftVibe: string | null = null;

  const paint = (vibe: string | null) => {
    const v = (vibe && VIBES[vibe]) || PLAIN;
    page.style.setProperty('--acc', v.accent); page.style.setProperty('--acc-edge', v.edge); page.style.setProperty('--acc-tint', v.tint);
    hero.style.background = v.hero; hero.style.transition = 'background .4s';
    page.style.background = v.tint; bodySec.style.background = 'transparent';
    if (title) { const em = title.querySelector('em'); if (em) em.style.color = v.accent; }
  };
  const drawNav = () => {
    nav.innerHTML = TABS.map(([k, label, to]) => `<a href="${to}" data-go="${to}" data-testid="link-account-${k}" ${k === tab ? 'aria-current="page"' : ''} style="display:block;padding:12px 16px;text-decoration:none;font-size:14.5px;color:${k === tab ? 'var(--acc)' : '#352C2B'};background:${k === tab ? 'var(--acc-edge)' : 'transparent'};border-left:2px solid ${k === tab ? 'var(--acc)' : 'transparent'}">${label}</a>`).join('')
      + (acc?.maker ? `<a href="/maker" data-go="/maker" data-testid="link-account-maker" style="display:block;margin-top:18px;padding:12px 16px;font-size:13.5px;color:var(--acc);text-decoration:none;border:1px solid var(--acc-edge)">Go to your maker portal →</a>` : '')
      // Phones only: the header's Sign out is hidden there to make room, so it lives here instead.
      + `<a href="#signout" data-signout class="acct-signout-phone" data-testid="button-account-sign-out" style="display:none;padding:12px 16px;font-size:13px;color:#71645E;text-decoration:none">Sign out</a>`;
  };
  const note = () => flash ? `<div data-testid="text-account-flash" style="margin:0 0 18px;padding:12px 16px;background:${flash.ok ? '#E4ECE5' : '#F6E1E1'};color:${flash.ok ? '#2C4640' : '#8A2F2F'};font-size:14px">${esc(flash.text)}</div>` : '';

  // Sections --------------------------------------------------------------------
  const steps = (step: number) => `<div style="position:relative;margin-top:24px;display:flex"><span style="position:absolute;left:12.5%;right:12.5%;top:6px;height:1px;background:var(--acc-edge)"></span>${step > 0 ? `<span style="position:absolute;left:12.5%;width:${step * 25}%;top:6px;height:1px;background:var(--acc)"></span>` : ''}
    ${['Order placed', 'With the maker', 'On its way', 'Delivered'].map((t, i) => `<span style="display:flex;flex-direction:column;align-items:center;gap:8px;flex:1;position:relative"><span style="width:14px;height:14px;border-radius:50%;background:${i <= step ? 'var(--acc)' : '#FFFDF9'};border:1px solid ${i <= step ? 'var(--acc)' : 'var(--acc-edge)'};${i === step ? 'box-shadow:0 0 0 4px rgba(247,217,122,.6)' : ''}"></span><span style="font-size:12px;color:#352C2B;text-align:center">${t}</span></span>`).join('')}</div>`;
  const orderCard = (o: BuyerPurchase, full: boolean) => {
    const refunded = o.paymentStatus === 'refunded';
    const items = o.items.map(i => {
      const p = itemProgress(i, refunded);
      return `<div style="display:flex;gap:16px;align-items:center;padding:14px 0;border-top:1px solid var(--acc-edge)" data-testid="account-item-${esc(i.ref)}">
        <a href="/product/${esc(i.productSlug)}" data-go="/product/${esc(i.productSlug)}" style="flex:none;width:72px;height:88px;overflow:hidden;background:var(--acc-tint)">${i.productImage ? `<img src="${esc(i.productImage)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</a>
        <div style="flex:1;min-width:0"><p style="margin:0;${SERIF};font-size:20px">${esc(i.productName)}${i.quantity > 1 ? ` × ${i.quantity}` : ''}</p>
          <p style="margin:4px 0 0;font-size:13.5px;color:#71645E">by ${esc(i.maker)} · ${esc(i.ref)}${o.hidePrices ? '' : ` · ${formatINR(i.amountPaise)}`}</p>
          <p style="margin:6px 0 0;font-size:13.5px;color:var(--acc)">${esc(p.text)}${i.trackingNumber ? ` · ${esc(i.carrier || 'Courier')} ${esc(i.trackingNumber)}` : ''}</p></div></div>
        ${full || o.items.length === 1 ? (p.step >= 0 ? steps(p.step) : '') : ''}`;
    }).join('');
    return card(`<p style="margin:0;font-size:10.5px;letter-spacing:.24em;text-transform:uppercase;color:#71645E">Placed ${esc(day(o.placedAt, true))} · ${o.items.length} piece${o.items.length === 1 ? '' : 's'}${o.hidePrices ? '' : ` · ${formatINR(o.totalPaise)}`}${refunded ? ' · refunded' : ''}</p>
      <p style="margin:6px 0 10px;font-size:14px;font-weight:300;color:#71645E">To ${esc(o.deliveryName)}, ${esc(o.deliveryCity)}${o.giftNote ? ' · with your gift note' : ''}</p>${items}`, 'margin-bottom:20px');
  };

  async function wishlistCards(limit = 99) {
    const ids = getState().wishlist; const c = await liveCatalog();
    const ps = (c?.products ?? []).filter(p => ids.includes(p.id)).slice(0, limit);
    const makers = new Map((c?.makers ?? []).map(m => [m.id, m.brand]));
    return ps.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:20px">${ps.map(p => `<div data-testid="wish-${esc(p.slug)}" style="position:relative">
      <a href="/product/${esc(p.slug)}" data-go="/product/${esc(p.slug)}" style="display:block;text-decoration:none;color:inherit"><span style="display:block;aspect-ratio:4/5;overflow:hidden;background:var(--acc-tint)">${p.images?.[0] || p.image ? `<img src="${esc(p.images?.[0] || p.image)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
      <span style="display:block;margin-top:10px;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#71645E">${esc(makers.get(p.makerId) ?? '')}</span><span style="display:block;${SERIF};font-size:18px;margin-top:4px">${esc(p.name)}</span><span style="display:block;font-size:14px;color:var(--acc);margin-top:4px">${formatINR(p.pricePaise)}</span></a>
      <button type="button" data-unwish="${esc(p.id)}" aria-label="Remove ${esc(p.name)} from wishlist" style="position:absolute;top:8px;right:8px;width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,253,249,.92);color:var(--acc);cursor:pointer">♥</button></div>`).join('')}</div>`
      : `<p style="margin:0;font-size:15px;font-weight:300;color:#71645E" data-testid="text-wishlist-empty">Nothing saved yet. Tap the heart on any piece to keep it here.</p><div style="margin-top:16px">${go('/shop', 'Browse the shop')}</div>`;
  }

  const reminderRow = (r: Reminder) => {
    const n = daysTo(r.next); const soon = n <= r.remindDays;
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-top:1px solid var(--acc-edge)" data-testid="reminder-${esc(r.id)}">
      <div><p style="margin:0;font-size:15.5px">${esc(r.title)}</p><p style="margin:4px 0 0;font-size:13px;color:${soon ? 'var(--acc)' : '#71645E'}">${esc(day(r.next, true))}${r.yearly ? ' · every year' : ''} · ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}</p></div>
      <div style="display:flex;gap:14px;align-items:center">${soon ? go('/shop', 'Find a gift') : ''}${tab === 'reminders' ? `<button type="button" data-del-rem="${esc(r.id)}" style="border:0;background:none;color:#71645E;font:inherit;font-size:13px;cursor:pointer;text-decoration:underline">Remove</button>` : ''}</div></div>`;
  };
  const addressText = (a: Address) => `${esc(a.fullName)}<br>${esc(a.house)}, ${esc(a.road)}<br>${esc([a.city, a.state].filter(Boolean).join(', '))} ${esc(a.pincode)}<br><span style="color:#71645E">${esc(a.phone)}</span>`;

  async function render() {
    if (!acc) return;
    paint(draftVibe ?? acc.profile.giftVibe);
    drawNav();
    const cur = nav!.querySelector<HTMLElement>('[aria-current]'); if (cur && nav!.scrollWidth > nav!.clientWidth) nav!.scrollLeft = cur.offsetLeft - 16;
    const first = (acc.profile.fullName || acc.email.split('@')[0] || '').split(/\s+/)[0] ?? '';
    if (title) title.innerHTML = `Namaste, <em style="color:var(--acc)">${esc(first.charAt(0).toUpperCase() + first.slice(1))}.</em>`;
    if (sub) sub.textContent = acc.profile.giftVibe && VIBES[acc.profile.giftVibe] ? `${VIBES[acc.profile.giftVibe]!.name}: ${VIBES[acc.profile.giftVibe]!.line.toLowerCase()}.` : 'Your orders, the things you’ve saved and the people you like to remember.';
    let html = note();
    const upcoming = acc.reminders.filter(r => daysTo(r.next) >= 0).slice(0, 3);
    switch (tab) {
      case 'overview': {
        const latest = orders[0];
        html += latest ? `${h2('Your latest order', go('/account/orders', 'All orders'))}${orderCard(latest, false)}`
          : card(`${h2('Your orders')}<p style="margin:0;font-size:15px;font-weight:300;color:#71645E">No orders yet. When you buy something, you can follow it here, step by step.</p><div style="margin-top:16px">${go('/shop', 'Find a gift')}</div>`, 'margin-bottom:20px');
        html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;margin-bottom:20px">`
          + card(`${h2('Gift reminders', go('/account/reminders', upcoming.length ? 'All' : 'Add one'))}${upcoming.length ? upcoming.map(reminderRow).join('') : '<p style="margin:0;font-size:14.5px;font-weight:300;color:#71645E">Add the birthdays and anniversaries that matter. They’ll show here as the day comes closer.</p>'}`)
          + card(`${h2('Your gifting vibe', go('/account/details', 'Change'))}${acc.profile.giftVibe && VIBES[acc.profile.giftVibe] ? `<p style="margin:0;${SERIF};font-size:22px;color:var(--acc)">${VIBES[acc.profile.giftVibe]!.name}</p><p style="margin:6px 0 0;font-size:14.5px;font-weight:300;color:#71645E">${VIBES[acc.profile.giftVibe]!.line}.</p>` : '<p style="margin:0;font-size:14.5px;font-weight:300;color:#71645E">Pick the vibe that sounds most like you. Your account takes on its colours.</p>'}`)
          + `</div>`;
        html += card(`${h2('Saved for later', go('/account/wishlist', 'Wishlist'))}${await wishlistCards(4)}`, 'margin-bottom:20px');
        const def = acc.addresses.find(a => a.isDefault) ?? acc.addresses[0];
        html += card(`${h2('Delivery address', go('/account/addresses', 'Manage addresses'))}${def ? `<p style="margin:0;font-size:15px;line-height:1.7">${addressText(def)}</p>` : '<p style="margin:0;font-size:14.5px;font-weight:300;color:#71645E">No saved address yet. You can add one here or at checkout.</p>'}`);
        break;
      }
      case 'orders':
        html += h2('Your orders') + (orders.length ? orders.map(o => orderCard(o, true)).join('') : card('<p style="margin:0;font-size:15px;font-weight:300;color:#71645E" data-testid="text-orders-empty">No orders yet.</p>'));
        break;
      case 'wishlist':
        html += h2('Your wishlist') + card(await wishlistCards());
        break;
      case 'reminders':
        html += h2('Gift reminders') + card(`<p style="margin:0 0 6px;font-size:14.5px;font-weight:300;color:#71645E">The days you don’t want to miss. Each one shows on your account as it comes closer, with a nudge to find a gift.</p>
          ${acc.reminders.map(reminderRow).join('') || ''}
          <form data-rem-form style="display:grid;grid-template-columns:2fr 1.2fr 1fr auto;gap:12px;align-items:end;margin-top:22px;padding-top:20px;border-top:1px solid var(--acc-edge)">
            <label style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">What’s the day<input name="title" maxlength="80" placeholder="Maa’s birthday" style="${box}" data-testid="input-reminder-title"></label>
            <label style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">Date<input name="day" type="date" style="${box}" data-testid="input-reminder-day"></label>
            <label style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">Remind me<select name="remindDays" style="${box}">${[[3, '3 days before'], [7, 'A week before'], [10, '10 days before'], [14, '2 weeks before'], [21, '3 weeks before'], [30, 'A month before']].map(([d, l]) => `<option value="${d}"${d === 10 ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
            ${btn('Add', 'data-add-rem data-testid="button-add-reminder"')}
            <label style="grid-column:1/-1;font-size:13.5px;display:flex;gap:8px;align-items:center"><input type="checkbox" name="yearly" checked> Every year</label></form>`);
        break;
      case 'addresses':
        html += h2('Addresses') + `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:20px;margin-bottom:20px">${acc.addresses.map(a => card(`<p style="margin:0;font-size:15px;line-height:1.7">${addressText(a)}</p>
          <div style="margin-top:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">${a.isDefault ? '<span style="font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--acc)">Default</span>' : `<button type="button" data-default="${esc(a.id)}" style="border:0;background:none;color:var(--acc);font:inherit;font-size:13.5px;cursor:pointer;text-decoration:underline">Make default</button>`}
          <button type="button" data-del-addr="${esc(a.id)}" style="border:0;background:none;color:#71645E;font:inherit;font-size:13.5px;cursor:pointer;text-decoration:underline">Remove</button></div>`)).join('')}</div>`
          + card(`<h3 style="margin:0 0 16px;${SERIF};font-size:22px">Add an address</h3><form data-addr-form style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
            ${[['fullName', 'Full name', ''], ['phone', 'Mobile number', '10 digits'], ['house', 'House, flat, building', ''], ['road', 'Road, area', ''], ['pincode', 'PIN code', '6 digits'], ['city', 'City (optional)', '']].map(([n, l, ph]) => `<label style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">${l}<input name="${n}" placeholder="${ph}" style="${box}" data-testid="input-address-${n}"${n === 'phone' || n === 'pincode' ? ' inputmode="numeric"' : ''}></label>`).join('')}
            <div style="grid-column:1/-1">${btn('Save address', 'data-add-addr data-testid="button-add-address"')}</div></form>`);
        break;
      case 'notes': {
        const notes = orders.filter(o => o.giftNote.trim());
        html += h2('Gift notes') + card(notes.length ? notes.map(o => `<div style="padding:16px 0;border-top:1px solid var(--acc-edge)"><p style="margin:0;${SERIF};font-style:italic;font-size:20px;line-height:1.5;color:var(--acc)">“${esc(o.giftNote)}”</p>
          <p style="margin:8px 0 0;font-size:13px;color:#71645E">${esc(day(o.placedAt, true))} · to ${esc(o.deliveryName)} · ${esc(o.items.map(i => i.productName).join(', '))}</p></div>`).join('')
          : '<p style="margin:0;font-size:15px;font-weight:300;color:#71645E" data-testid="text-notes-empty">The notes you write with your gifts will be kept here, so you can look back on them.</p>');
        break;
      }
      case 'details': {
        const p = acc.profile; const vibe = draftVibe ?? p.giftVibe;
        const budgetIdx = p.budgetMaxPaise ? Math.max(0, BUDGETS.findIndex(b => b * 100 >= p.budgetMaxPaise!)) : 5;
        const chip = (name: string, value: string, on: boolean) => `<label style="display:inline-flex;align-items:center;padding:9px 16px;border:1px solid ${on ? 'var(--acc)' : 'var(--acc-edge)'};background:${on ? 'var(--acc)' : '#fff'};color:${on ? '#fff' : '#352C2B'};border-radius:99px;font-size:14px;cursor:pointer"><input type="checkbox" name="${name}" value="${esc(value)}"${on ? ' checked' : ''} style="display:none">${esc(value)}</label>`;
        html += h2('Your details and preferences') + `<form data-details style="display:flex;flex-direction:column;gap:20px">`
          + card(`<h3 style="margin:0 0 6px;${SERIF};font-size:22px">Your gifting vibe</h3><p style="margin:0 0 16px;font-size:14.5px;font-weight:300;color:#71645E">Pick the one that sounds most like you. Your account takes on its colours, and we lean your picks that way.</p>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px">${Object.entries(VIBES).map(([k, v]) => `<button type="button" data-vibe="${k}" aria-pressed="${vibe === k}" data-testid="vibe-${k}" style="text-align:left;padding:16px;border:${vibe === k ? `2px solid ${v.accent}` : '1px solid var(--acc-edge)'};background:${v.hero};cursor:pointer;font:inherit"><span style="display:block;${SERIF};font-size:18px;color:${v.accent}">${v.name}</span><span style="display:block;margin-top:6px;font-size:12.5px;color:#5A4E4A;line-height:1.45">${v.line}</span></button>`).join('')}</div>`)
          + card(`<div class="acct-two" style="display:grid;grid-template-columns:1fr 1fr;gap:14px"><label style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">What should we call you?<input name="fullName" value="${esc(p.fullName)}" maxlength="80" style="${box}" data-testid="input-account-name"></label>
            <label style="font-size:12.5px;display:flex;flex-direction:column;gap:6px">Mobile (for order updates)<input name="phone" value="${esc(p.phone)}" inputmode="numeric" placeholder="10-digit mobile" style="${box}" data-testid="input-account-phone"></label></div>
            <p style="margin:14px 0 0;font-size:13px;color:#71645E">Signed in as ${esc(acc.email)}</p>`)
          + card(`<h3 style="margin:0 0 6px;${SERIF};font-size:22px">What are you gifting for?</h3><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">${OCCASIONS.map(o => chip('occasion', o, p.occasionPrefs.includes(o))).join('')}</div>
            <h3 style="margin:26px 0 6px;${SERIF};font-size:22px">How do you like it?</h3><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">${STYLES.map(o => chip('style', o, p.stylePrefs.includes(o))).join('')}</div>`)
          + card(`<h3 style="margin:0 0 6px;${SERIF};font-size:22px">Your usual gift budget</h3><div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:8px"><span style="font-size:14px;color:#71645E">Up to</span><span data-budget-label data-testid="text-budget" style="${SERIF};font-size:28px;color:var(--acc)">${formatINR(BUDGETS[budgetIdx]! * 100)}${budgetIdx === BUDGETS.length - 1 ? '+' : ''}</span></div>
            <input type="range" name="budget" min="0" max="${BUDGETS.length - 1}" step="1" value="${budgetIdx}" data-testid="input-budget" style="width:100%;margin-top:14px;accent-color:var(--acc)">
            <div style="display:flex;justify-content:space-between;font-size:12px;color:#8A7C75;margin-top:4px"><span>₹500</span><span>₹5,000</span><span>₹25,000</span><span>₹1,00,000+</span></div>`)
          + card(`<h3 style="margin:0 0 14px;${SERIF};font-size:22px">Updates and privacy</h3>
            <label style="display:flex;gap:12px;align-items:flex-start;font-size:15px"><input type="checkbox" name="updatesWhatsapp"${p.updatesWhatsapp ? ' checked' : ''} style="margin-top:4px;accent-color:var(--acc)" data-testid="input-updates-whatsapp"><span>WhatsApp updates<span style="display:block;font-size:13px;color:#71645E">New finds, maker stories and Kala Samāgam news. Up to one a week. You can stop any time.</span></span></label>
            <p style="margin:16px 0 0;font-size:15px">Order emails<span style="display:block;font-size:13px;color:#71645E">Order confirmations and invoices always come by email, so you have a record.</span></p>
            <p style="margin:16px 0 0;font-size:13px"><a href="/privacy" data-go="/privacy" style="color:var(--acc)">How we use your details</a></p>`)
          + `<div>${btn('Save', 'data-save-details data-testid="button-save-details"')}</div></form>`;
        break;
      }
    }
    if (!acc.ready) html = `<div style="margin:0 0 18px;padding:12px 16px;background:#F3EBDD;color:#6B5432;font-size:14px">Some parts of your account are still being set up (Supabase script 039).</div>` + html;
    main!.innerHTML = html;
    wire();
  }

  async function call(path: string, method: string, body?: unknown, okText?: string) {
    if (busy) return; busy = true;
    try {
      const r = await liveApi<{ message?: string }>(await token(), path, { method, ...(body !== undefined ? { body } : {}) });
      flash = { text: okText ?? r.message ?? 'Saved.', ok: true }; await load(false);
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'That didn’t work. Please try again.', ok: false }; await render(); }
    finally { busy = false; }
  }

  function wire() {
    $$<HTMLAnchorElement>(page, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
    $<HTMLElement>(page, '[data-signout]')?.addEventListener('click', e => { e.preventDefault(); void (async () => {
      const sb = await supabaseClient();
      try { await sb?.auth.signOut(); } catch { /* offline */ }
      try { await sb?.auth.signOut({ scope: 'local' }); } catch { /* gone */ }
      ctx.navigate('/home');
    })(); });
    $$<HTMLButtonElement>(main!, '[data-unwish]').forEach(b => b.addEventListener('click', () => { update(s => toggleWishlist(s, b.getAttribute('data-unwish')!)); void render(); }));
    $<HTMLButtonElement>(main!, '[data-add-rem]')?.addEventListener('click', () => {
      const f = $<HTMLFormElement>(main!, '[data-rem-form]')!; const d = new FormData(f);
      void call('/buyer/account/reminders', 'POST', { title: d.get('title'), day: d.get('day'), remindDays: Number(d.get('remindDays')), yearly: d.get('yearly') === 'on' }, 'Reminder added.');
    });
    $$<HTMLButtonElement>(main!, '[data-del-rem]').forEach(b => b.addEventListener('click', () => void call(`/buyer/account/reminders/${b.getAttribute('data-del-rem')}`, 'DELETE', undefined, 'Reminder removed.')));
    $$<HTMLButtonElement>(main!, '[data-default]').forEach(b => b.addEventListener('click', () => void call(`/buyer/account/addresses/${b.getAttribute('data-default')}/default`, 'PUT', undefined, 'That’s your default address now.')));
    $$<HTMLButtonElement>(main!, '[data-del-addr]').forEach(b => b.addEventListener('click', () => { if (window.confirm('Remove this address?')) void call(`/buyer/account/addresses/${b.getAttribute('data-del-addr')}`, 'DELETE'); }));
    $<HTMLButtonElement>(main!, '[data-add-addr]')?.addEventListener('click', () => {
      const d = new FormData($<HTMLFormElement>(main!, '[data-addr-form]')!);
      const body = Object.fromEntries(['fullName', 'phone', 'house', 'road', 'pincode', 'city'].map(k => [k, String(d.get(k) ?? '').trim()]).filter(([k, v]) => k !== 'city' || v));
      void call('/sales/addresses', 'POST', body, 'Address saved.');
    });
    // Details: vibe repaints straight away; chips toggle; budget label follows the slider.
    $$<HTMLButtonElement>(main!, '[data-vibe]').forEach(b => b.addEventListener('click', () => { draftVibe = b.getAttribute('data-vibe'); keepForm(); void render().then(restoreForm); }));
    $$<HTMLInputElement>(main!, 'label > input[type="checkbox"][name="occasion"], label > input[type="checkbox"][name="style"]').forEach(cb => cb.addEventListener('change', () => {
      const l = cb.parentElement as HTMLElement; l.style.background = cb.checked ? 'var(--acc)' : '#fff'; l.style.color = cb.checked ? '#fff' : '#352C2B'; l.style.borderColor = cb.checked ? 'var(--acc)' : 'var(--acc-edge)';
    }));
    const range = $<HTMLInputElement>(main!, 'input[name="budget"]'); const label = $<HTMLElement>(main!, '[data-budget-label]');
    range?.addEventListener('input', () => { const i = Number(range.value); if (label) label.textContent = `${formatINR(BUDGETS[i]! * 100)}${i === BUDGETS.length - 1 ? '+' : ''}`; });
    $<HTMLButtonElement>(main!, '[data-save-details]')?.addEventListener('click', () => {
      const f = $<HTMLFormElement>(main!, '[data-details]')!; const d = new FormData(f);
      void call('/buyer/account/profile', 'PUT', {
        fullName: String(d.get('fullName') ?? ''), phone: String(d.get('phone') ?? ''), giftVibe: draftVibe ?? acc!.profile.giftVibe,
        occasionPrefs: d.getAll('occasion').map(String), stylePrefs: d.getAll('style').map(String),
        budgetMaxPaise: BUDGETS[Number(d.get('budget') ?? 5)]! * 100, updatesWhatsapp: d.get('updatesWhatsapp') === 'on',
      }, 'Your details are saved.');
    });
  }
  // Re-render on a vibe click without losing what was typed.
  let kept: Record<string, string> = {};
  const keepForm = () => { kept = {}; $$<HTMLInputElement>(main!, 'input[name="fullName"], input[name="phone"]').forEach(i => { kept[i.name] = i.value; }); };
  const restoreForm = () => { for (const [k, v] of Object.entries(kept)) { const i = $<HTMLInputElement>(main!, `input[name="${k}"]`); if (i) i.value = v; } };

  async function load(withOrders = true) {
    const t = await token();
    if (!t) { ctx.navigate(`/sign-in?next=${encodeURIComponent(ctx.path)}`); return; }
    const [a, o] = await Promise.all([
      liveApi<Account>(t, '/buyer/account'),
      withOrders ? liveApi<{ orders: BuyerPurchase[] }>(t, '/account/orders').then(r => r.orders).catch(() => [] as BuyerPurchase[]) : Promise.resolve(orders),
    ]);
    acc = a; orders = o; draftVibe = null;
    await render();
  }
  const unsub = subscribe(() => { if (tab === 'wishlist' || tab === 'overview') void render(); });
  ctx.cleanups.push(unsub);
  load().catch(e => { main.innerHTML = `<p style="color:#8A2F2F" data-testid="text-account-error">${esc(e instanceof Error ? e.message : 'Your account could not be loaded.')}</p>`; });
}
