/**
 * Live checkout on the approved 4-step design (roadmap 2.11):
 *   /checkout               1. Where should it go?  (email + password sign-in, address, gift slip)
 *   /checkout/gift-touches  2. Gift touches         (free gift note; keepsake box and reminder later)
 *   /checkout/payment       3. Almost there         (Razorpay: UPI, cards, net banking, wallets; GST invoice)
 *   /checkout/thank-you     4. Your gift is on its way
 * The shopper's choices travel between pages in this browser tab. Prices, stock and
 * payment status always come from the server; the page never decides them.
 */
import { $, $$, type Ctx, esc, fieldError, tid } from '../dom';
import { bagLines, bundleById, formatINR, getState, imgUrl, makerById, normalisePhone, setBagOpen, subscribe, update, validatePhone } from '../store';
import { stateFromPincode } from '../domain';
import {
  checkoutKey, clearCheckoutKey, liveApi, LiveApiError, openPayment, supabaseClient,
  type LiveAddress, type LiveCheckoutStart, type LivePaymentState, type LiveQuote,
} from '../live-api';

type Method = 'upi' | 'card' | 'netbanking' | 'wallet';
interface Draft { addressId: string; hidePrices: boolean; noteOn: boolean; giftNote: string; method: Method; gstOn: boolean; business: string; gstin: string }
interface PaidLine { name: string; maker: string; makerId: string; img: string; qty: number; linePaise: number; dispatchDays: number }
interface Paid { state: LivePaymentState; lines: PaidLine[]; hidePrices: boolean }

const DRAFT = 'baksa-checkout-draft';
const PAID = 'baksa-checkout-paid';
const LAST_CHECKOUT = 'baksa-live-last-checkout';
const NOTE_MAX = 250;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const read = <T,>(key: string): T | null => { try { const v = sessionStorage.getItem(key); return v ? JSON.parse(v) as T : null; } catch { return null; } };
const write = (key: string, v: unknown) => { try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: lives for this page only */ } };
const draft = (): Draft => ({ addressId: '', hidePrices: true, noteOn: false, giftNote: '', method: 'upi', gstOn: false, business: '', gstin: '', ...read<Draft>(DRAFT) });
const saveDraft = (change: Partial<Draft>) => write(DRAFT, { ...draft(), ...change });
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.';
const productLines = () => bagLines(getState()).filter(l => l.kind === 'product' || l.kind === 'bundle');
/** What the server prices: pieces by productId, bundles by bundleId (script 041). */
const saleLine = (l: { kind: string; id: string; qty: number }) => l.kind === 'bundle' ? { bundleId: l.id, quantity: l.qty } : { productId: l.id, quantity: l.qty };
const show = (el: Element | null | undefined, on: boolean) => {
  const h = el as HTMLElement | null; if (!h) return;
  if (h.dataset.display === undefined) h.dataset.display = h.style.display;
  h.style.display = on ? h.dataset.display : 'none';
};

/** Never leave the shopper waiting on a silent promise. */
function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new LiveApiError(0, msg)), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}
async function session(): Promise<{ token: string; email: string }> {
  const supabase = await supabaseClient();
  const { data } = supabase
    ? await withTimeout(supabase.auth.getSession(), 12_000, 'Your sign-in needs refreshing. Reload the page, or sign in again on the first step.')
    : { data: { session: null } };
  return { token: data.session?.access_token ?? '', email: data.session?.user?.email ?? '' };
}
/** Route an in-page link through the app (and stop the template's own handler). */
function onLink(ctx: Ctx, a: Element | null | undefined, act: () => void) {
  if (!a) return;
  const h = (e: Event) => { e.preventDefault(); e.stopPropagation(); act(); };
  a.addEventListener('click', h);
  ctx.cleanups.push(() => a.removeEventListener('click', h));
}

/* ------------------------------------------------------------------ "Your baksa" summary */
function summary(ctx: Ctx, opts: { quote?: () => LiveQuote | null } = {}) {
  const aside = $<HTMLElement>(ctx.root, 'aside');
  if (!aside) return () => {};
  tid(aside, 'checkout-summary');
  const head = $$<HTMLParagraphElement>(aside, 'p').find(p => (p.textContent ?? '').trim() === 'Your baksa');
  const list = head?.nextElementSibling as HTMLElement | null;
  const rowTpl = list?.firstElementChild?.cloneNode(true) as HTMLElement | undefined;
  const noteCard = list?.nextElementSibling as HTMLElement | null;
  const totals = noteCard?.nextElementSibling as HTMLElement | null;
  // Step 1's "Payment, in step 3" preview lists cash on delivery, which isn't offered.
  const payHead = $$<HTMLParagraphElement>(aside, 'p').find(p => /^Payment, in step 3$/i.test((p.textContent ?? '').trim()));
  show(payHead, false); show(payHead?.nextElementSibling, false);
  if (head) {
    const edit = document.createElement('a');
    edit.href = '#bag'; edit.textContent = 'Edit bag'; tid(edit, 'link-edit-bag');
    edit.style.cssText = 'margin-left: 14px; font-family: Jost, Futura, system-ui, sans-serif; font-size: 12.5px; color: #752F43; text-decoration: underline; text-underline-offset: 3px';
    head.appendChild(edit);
    onLink(ctx, edit, () => setBagOpen(true));
  }
  const paint = () => {
    const d = draft(); const lines = productLines(); const q = opts.quote?.() ?? null;
    if (list && rowTpl) {
      list.replaceChildren(...lines.map(l => {
        const r = rowTpl.cloneNode(true) as HTMLElement; tid(r, `row-summary-${l.id}`);
        const img = $<HTMLImageElement>(r, 'img'); if (img) { img.src = imgUrl(l.img); img.alt = ''; }
        const [maker, name, qty] = $$<HTMLSpanElement>(r.children[1] as HTMLElement, ':scope > span');
        if (maker) maker.textContent = l.kind === 'bundle' ? `${l.maker} · Bundle` : l.maker; if (name) name.textContent = l.name; if (qty) qty.textContent = l.includes ? `Qty ${l.qty} · ${l.includes}` : `Qty ${l.qty}`;
        const price = r.children[2] as HTMLElement | undefined; if (price) price.textContent = formatINR(l.linePaise);
        return r;
      }));
      if (!lines.length) {
        const p = document.createElement('p'); tid(p, 'text-summary-empty');
        p.style.cssText = 'margin: 12px 0; font-size: 15px; color: #71645E'; p.textContent = 'Your bag is empty.';
        list.appendChild(p);
      }
    }
    const note = d.noteOn ? d.giftNote.trim() : '';
    if (noteCard) { show(noteCard, !!note); const t = noteCard.lastElementChild; if (t) t.textContent = note; }
    if (totals) {
      const rows = $$<HTMLElement>(totals, ':scope > div');
      const items = lines.reduce((a, l) => a + l.linePaise, 0);
      const val = (i: number) => rows[i]?.lastElementChild as HTMLElement | null;
      if (val(0)) { val(0)!.textContent = formatINR(q?.itemsPaise ?? items); tid(val(0), 'text-items-total'); }
      show(rows[1], !!note); if (val(1)) val(1)!.textContent = 'Free';
      if (val(2)) { val(2)!.textContent = q ? (q.shippingPaise ? formatINR(q.shippingPaise) : 'Free') : 'Worked out at payment'; tid(val(2), 'text-delivery-fee'); }
      if (val(3)) { val(3)!.textContent = q ? formatINR(q.totalPaise) : formatINR(items); tid(val(3), 'text-to-pay'); }
    }
    if (head?.firstChild) head.firstChild.textContent = 'Your baksa';
  };
  paint();
  ctx.cleanups.push(subscribe(paint));
  return paint;
}

/* ------------------------------------------------------------------ 1. Where should it go? */
export function hydrateCheckoutWhere(ctx: Ctx) {
  const { root } = ctx;
  const h1 = $<HTMLHeadingElement>(root, 'h1');
  const col = h1?.parentElement as HTMLElement | null;
  if (!h1 || !col) return;
  summary(ctx);
  const signCard = col.children[1] as HTMLElement;
  const form = col.children[2] as HTMLElement;
  const giftLabel = col.children[3] as HTMLElement;
  const actions = col.children[4] as HTMLElement;
  const [nameIn, phoneIn, addrIn, pinIn, cityIn] = $$<HTMLInputElement>(form, 'input');
  const cont = $<HTMLAnchorElement>(actions, 'a.fb');
  if (!nameIn || !phoneIn || !addrIn || !pinIn || !cityIn || !cont) return;
  tid(cont, 'button-continue-gift');
  const d0 = draft();

  // Address: the design's single line becomes "House / flat" plus a "Street and area" line (both required).
  addrIn.placeholder = 'House or flat, building';
  const addrWrap = addrIn.closest('div') as HTMLElement;
  const roadWrap = addrWrap.cloneNode(true) as HTMLElement;
  const roadIn = $<HTMLInputElement>(roadWrap, 'input')!; roadIn.placeholder = 'Street and area'; roadIn.value = '';
  const roadLabel = $$<HTMLSpanElement>(roadWrap, 'span').find(s => (s.textContent ?? '').trim() === 'Address'); if (roadLabel) roadLabel.textContent = 'Street and area';
  addrWrap.after(roadWrap);
  const cityLabel = $$<HTMLSpanElement>(form, 'span').find(s => (s.textContent ?? '').trim() === 'City and state'); if (cityLabel) cityLabel.textContent = 'City';
  cityIn.placeholder = 'City';
  const pinHint = $$<HTMLSpanElement>(form, 'span').find(s => /check delivery/.test(s.textContent ?? ''));
  const ids: [HTMLInputElement, string, string][] = [[nameIn, 'input-recipient-name', 'name'], [phoneIn, 'input-recipient-phone', 'tel-national'],
    [addrIn, 'input-house', 'address-line1'], [roadIn, 'input-road', 'address-line2'], [pinIn, 'input-pin', 'postal-code'], [cityIn, 'input-city', 'address-level2']];
  ids.forEach(([el, id, ac]) => { tid(el, id); el.setAttribute('autocomplete', ac); });
  pinIn.inputMode = 'numeric'; pinIn.maxLength = 6; phoneIn.inputMode = 'numeric';
  const paintPin = () => {
    const v = pinIn.value.trim(); const st = stateFromPincode(v);
    if (pinHint) pinHint.textContent = !v ? 'We’ll check delivery as you type' : st ? `Delivers to ${st}` : 'Enter a valid 6-digit PIN code';
  };
  pinIn.addEventListener('input', paintPin);
  // A field's message goes as soon as it's edited.
  ([[nameIn, 'error-recipient-name'], [phoneIn, 'error-recipient-phone'], [addrIn, 'error-house'], [roadIn, 'error-road'], [pinIn, 'error-pin']] as const)
    .forEach(([el, id]) => el.addEventListener('input', () => { fieldError(el.parentElement ?? el, null, id); fieldError(cont, null, 'error-continue'); }));

  // Gift packing slip.
  const giftBox = $<HTMLInputElement>(giftLabel, 'input')!;
  giftBox.checked = d0.hidePrices; tid(giftBox, 'checkbox-hide-prices');
  giftBox.addEventListener('change', () => saveDraft({ hidePrices: giftBox.checked }));

  onLink(ctx, $(actions, 'a[href="#bag"]'), () => setBagOpen(true));

  // Saved addresses (radio list) above the new-address form.
  const savedBox = document.createElement('div'); tid(savedBox, 'saved-addresses');
  savedBox.style.cssText = 'margin-top: 32px; display: grid; gap: 10px';
  form.before(savedBox);
  let addresses: LiveAddress[] = [];
  let addressId = d0.addressId;
  const paintSaved = () => {
    show(savedBox, addresses.length > 0);
    const opt = (id: string, html: string) => `<label data-testid="radio-address-${esc(id || 'new')}" style="display: flex; gap: 14px; align-items: flex-start; padding: 16px 18px; border: 1px solid ${addressId === id ? '#752F43' : '#E8DDD1'}; background: ${addressId === id ? '#F4E7E5' : '#FFFDF9'}; cursor: pointer; font-size: 15px; font-weight: 300; line-height: 1.5"><input type="radio" name="addr" value="${esc(id)}" ${addressId === id ? 'checked' : ''} style="margin-top: 4px; accent-color: #752F43">${html}</label>`;
    savedBox.innerHTML = `<p style="margin: 0 0 4px; font-size: 10.5px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; color: #71645E">Deliver to</p>`
      + addresses.map(a => opt(a.id, `<span><b style="font-weight: 500">${esc(a.fullName)}</b>, ${esc(a.house)}, ${esc(a.road)}${a.city ? `, ${esc(a.city)}` : ''}, ${esc(a.state)} ${esc(a.pincode)}<br><span style="color: #71645E">+91 ${esc(a.phone)}</span></span>`)).join('')
      + opt('', '<span>A new address</span>');
    $$<HTMLInputElement>(savedBox, 'input').forEach(r => r.addEventListener('change', () => { addressId = r.value; saveDraft({ addressId }); paintSaved(); }));
    show(form, !addressId);
  };

  // Sign-in card: email + password (in the design's mobile-code card).
  const [titleP, subP] = $$<HTMLParagraphElement>(signCard, ':scope > p');
  const row = signCard.children[2] as HTMLElement;
  const inputWrap = row?.firstElementChild?.cloneNode(true) as HTMLElement | undefined;
  const btnTpl = $<HTMLAnchorElement>(row, 'a.fb')?.cloneNode(true) as HTMLAnchorElement | undefined;
  const signedIn = (email: string) => {
    if (titleP) titleP.textContent = 'Signed in';
    if (subP) { subP.innerHTML = `${esc(email)} · <a href="#signout" data-testid="link-sign-out" style="color: #752F43">Not you? Sign out</a>`; onLink(ctx, $(subP, 'a'), async () => { await (await supabaseClient())?.auth.signOut(); ctx.navigate('/checkout'); }); }
    row.replaceChildren();
    show(row, false);
  };
  const signedOut = () => {
    if (titleP) titleP.textContent = 'Sign in to check out';
    if (subP) subP.textContent = 'Use your Baksa Tales account so you can follow your order. New here? Create one with your email.';
    row.replaceChildren(); show(row, true);
    row.style.flexWrap = 'wrap';
    const mk = (type: string, ph: string, id: string, ac: string) => {
      const w = inputWrap!.cloneNode(true) as HTMLElement; w.style.flex = '1 1 200px';
      $(w, 'span')?.remove(); // the "+91" prefix
      const i = $<HTMLInputElement>(w, 'input')!; i.type = type; i.placeholder = ph; i.value = ''; i.setAttribute('autocomplete', ac); tid(i, id);
      return [w, i] as const;
    };
    const [ew, emailIn] = mk('email', 'Email', 'input-signin-email', 'email');
    const [pw, passIn] = mk('password', 'Password (8 or more characters)', 'input-signin-password', 'current-password');
    const btn = btnTpl!.cloneNode(true) as HTMLAnchorElement; btn.textContent = 'Sign in'; btn.href = '#signin'; tid(btn, 'button-signin');
    const create = document.createElement('a'); create.href = '#create'; create.textContent = 'Create an account'; tid(create, 'link-create-account');
    create.style.cssText = 'flex-basis: 100%; margin-top: 10px; font-size: 13.5px; color: #752F43; text-decoration: underline; text-underline-offset: 3px';
    row.append(ew, pw, btn, create);
    const submit = async (isNew: boolean) => {
      const e = emailIn.value.trim(), p = passIn.value;
      fieldError(create, null, 'error-signin');
      if (!/^\S+@\S+\.\S+$/.test(e)) { fieldError(create, 'Enter a valid email address.', 'error-signin'); return; }
      if (p.length < 8) { fieldError(create, 'Use a password of at least 8 characters.', 'error-signin'); return; }
      const supabase = await supabaseClient();
      if (!supabase) { fieldError(create, 'Sign-in isn’t available right now. Please try again shortly.', 'error-signin'); return; }
      btn.textContent = isNew ? 'Creating…' : 'Signing in…';
      const r = isNew ? await supabase.auth.signUp({ email: e, password: p }) : await supabase.auth.signInWithPassword({ email: e, password: p });
      btn.textContent = 'Sign in';
      if (r.error) {
        const m = (r.error.message ?? '').trim();
        const plain = !m || m.startsWith('{') ? 'Sign-in didn’t work right now. Check your email and password, then try again.'
          : /invalid login credentials/i.test(m) ? 'That email and password don’t match. Try again, or create an account.' : m;
        fieldError(create, plain, 'error-signin'); return;
      }
      if (isNew && !r.data.session) { fieldError(create, 'Account created. Please confirm your email using the link we sent, then sign in here.', 'error-signin'); return; }
      await start();
    };
    onLink(ctx, btn, () => void submit(false));
    onLink(ctx, create, () => void submit(true));
    [emailIn, passIn].forEach(i => i.addEventListener('keydown', ev => { if (ev.key === 'Enter') void submit(false); }));
  };

  async function start() {
    const { token, email } = await session();
    if (!token) { signedOut(); addresses = []; paintSaved(); show(form, true); return; }
    signedIn(email);
    try {
      addresses = (await liveApi<{ addresses: LiveAddress[] }>(token, '/sales/addresses')).addresses;
      addressId = addresses.find(a => a.id === addressId)?.id ?? addresses[0]?.id ?? '';
      saveDraft({ addressId });
    } catch (e) {
      if (e instanceof LiveApiError && e.status === 403) { if (subP) subP.textContent = message(e); }
      addresses = [];
    }
    paintSaved();
  }

  let busy = false;
  onLink(ctx, cont, async () => {
    if (busy) return;
    fieldError(cont, null, 'error-continue');
    if (!productLines().length) { fieldError(cont, 'Your bag is empty. Add something first.', 'error-continue'); return; }
    let token = '';
    try { token = (await session()).token; } catch (e) { fieldError(cont, message(e), 'error-continue'); return; }
    if (!token) { fieldError(cont, 'Sign in above to continue.', 'error-continue'); return; }
    if (!addressId) {
      const v = (i: HTMLInputElement) => i.value.trim();
      const errs: [HTMLInputElement, string | null, string][] = [
        [nameIn, v(nameIn).length >= 2 ? null : 'Add the recipient’s name.', 'error-recipient-name'],
        [phoneIn, validatePhone(v(phoneIn)) ?? null, 'error-recipient-phone'],
        [addrIn, v(addrIn) ? null : 'Add the house or flat.', 'error-house'],
        [roadIn, v(roadIn) ? null : 'Add the street and area.', 'error-road'],
        [pinIn, stateFromPincode(v(pinIn)) ? null : 'Enter a valid 6-digit PIN code.', 'error-pin'],
      ];
      errs.forEach(([el, msg, id]) => fieldError(el.parentElement ?? el, msg, id));
      if (errs.some(([, msg]) => msg)) return;
      busy = true; cont.textContent = 'Saving the address…';
      try {
        const saved = await liveApi<LiveAddress>(token, '/sales/addresses', { method: 'POST', body: {
          fullName: v(nameIn), phone: normalisePhone(v(phoneIn)), house: v(addrIn), road: v(roadIn), pincode: v(pinIn), ...(v(cityIn) ? { city: v(cityIn) } : {}) } });
        addressId = saved.id;
      } catch (e) { fieldError(cont, message(e), 'error-continue'); busy = false; cont.textContent = 'Continue to gift touches'; return; }
      busy = false;
    }
    saveDraft({ addressId, hidePrices: giftBox.checked });
    ctx.navigate('/checkout/gift-touches'); window.scrollTo({ top: 0 });
  });

  void start().catch(e => { if (subP) subP.textContent = message(e); });
}

/** Steps 2 and 3 need a signed-in shopper, a delivery address and something in the bag. */
async function ready(ctx: Ctx): Promise<{ token: string; email: string } | null> {
  const s = await session();
  if (!s.token || !draft().addressId || !productLines().length) { ctx.navigate('/checkout'); return null; }
  return s;
}

/* ------------------------------------------------------------------ 2. Gift touches */
export function hydrateCheckoutGift(ctx: Ctx) {
  const { root } = ctx;
  const h1 = $<HTMLHeadingElement>(root, 'h1'); const col = h1?.parentElement as HTMLElement | null;
  if (!h1 || !col) return;
  void ready(ctx).catch(() => { /* step 3 reports sign-in trouble */ });
  const paint = summary(ctx);
  const d0 = draft();
  const [slipLabel, noteBlock, boxBlock, remindLabel, actions] = Array.from(col.children).slice(1) as HTMLElement[];
  const slip = $<HTMLInputElement>(slipLabel, 'input'); if (slip) { slip.checked = d0.hidePrices; tid(slip, 'checkbox-hide-prices'); slip.addEventListener('change', () => { saveDraft({ hidePrices: slip.checked }); }); }
  show(boxBlock, false);     // keepsake box: later, once priced
  show(remindLabel, false);  // yearly reminder: later
  if (noteBlock) {
    const noteToggle = $<HTMLInputElement>(noteBlock, 'input[type="checkbox"]')!;
    const price = $$<HTMLSpanElement>(noteBlock, 'span').find(sp => /\[price\]/.test(sp.textContent ?? '')); if (price) price.textContent = 'Free';
    const sample = $$<HTMLDivElement>(noteBlock, 'div')[0];
    const count = $$<HTMLParagraphElement>(noteBlock, 'p').find(p => /characters/.test(p.textContent ?? ''));
    const text = document.createElement('textarea');
    text.setAttribute('style', `${sample?.getAttribute('style') ?? ''}; display: block; width: calc(100% - 28px); box-sizing: border-box; min-height: 120px; resize: vertical`);
    text.placeholder = 'Write a few words for them. The maker copies them onto a card, by hand.';
    text.maxLength = NOTE_MAX; text.value = d0.giftNote; tid(text, 'input-gift-note');
    sample?.replaceWith(text);
    const sync = () => {
      saveDraft({ noteOn: noteToggle.checked, giftNote: text.value });
      if (count) count.textContent = `${text.value.length} of ${NOTE_MAX} characters`;
      show(text, noteToggle.checked); show(count, noteToggle.checked);
      paint();
    };
    noteToggle.checked = d0.noteOn; tid(noteToggle, 'checkbox-gift-note');
    noteToggle.addEventListener('change', () => { sync(); if (noteToggle.checked) text.focus(); });
    text.addEventListener('input', sync);
    sync();
  }
  if (actions) {
    onLink(ctx, $$<HTMLAnchorElement>(actions, 'a')[0], () => { ctx.navigate('/checkout'); window.scrollTo({ top: 0 }); });
    const next = $<HTMLAnchorElement>(actions, 'a.fb'); tid(next, 'button-continue-payment');
    onLink(ctx, next, () => {
      const d = draft();
      if (d.noteOn && !d.giftNote.trim()) { fieldError(next, 'Write your note, or untick “Add a handwritten-style note”.', 'error-gift'); return; }
      ctx.navigate('/checkout/payment'); window.scrollTo({ top: 0 });
    });
  }
}

/* ------------------------------------------------------------------ 3. Almost there (pay) */
export function hydrateCheckoutPay(ctx: Ctx) {
  const { root } = ctx;
  const h1 = $<HTMLHeadingElement>(root, 'h1'); const col = h1?.parentElement as HTMLElement | null;
  if (!h1 || !col) return;
  let quote: LiveQuote | null = null;
  const paint = summary(ctx, { quote: () => quote });
  const d0 = draft();
  const intro = col.children[1] as HTMLElement;
  if (intro) intro.textContent = 'Payments are handled securely by Razorpay. We never see your card or bank details.';
  // Ways to pay (Razorpay opens on the chosen one); no cash on delivery.
  const methods: Record<string, Method> = { 'UPI': 'upi', 'Cards': 'card', 'Net banking': 'netbanking', 'Wallets': 'wallet' };
  const labels = $$<HTMLLabelElement>(col.children[2] as HTMLElement, 'label');
  const onStyle = labels[0]?.getAttribute('style') ?? '', offStyle = labels[1]?.getAttribute('style') ?? '';
  let method: Method = d0.method;
  const paintMethods = () => labels.forEach(l => { const m = l.dataset.method as Method | undefined; if (!m) return; l.setAttribute('style', m === method ? onStyle : offStyle); $<HTMLInputElement>(l, 'input')!.checked = m === method; });
  labels.forEach(l => {
    const name = (l.querySelector('span')?.firstChild?.textContent ?? '').trim();
    const m = methods[name];
    if (!m) { show(l, false); return; } // cash on delivery
    l.dataset.method = m; tid(l, `radio-pay-${m}`);
    if (m === 'wallet') { const sub = $$<HTMLSpanElement>(l, 'span')[1]; if (sub && !sub.textContent?.trim()) sub.textContent = 'Paytm, Amazon Pay and more'; }
    l.addEventListener('click', () => { method = m; saveDraft({ method }); paintMethods(); });
  });
  paintMethods();
  // Billing address = delivery (not asked separately); coupon codes come later (admin Coupons, A.11).
  const extras = Array.from(col.children).slice(3) as HTMLElement[];
  const billing = extras.find(e => /Billing address/.test(e.textContent ?? '')); show(billing, false);
  const code = extras.find(e => /Have a code/.test(e.textContent ?? '')); show(code, false);
  // GST invoice: business name and GSTIN.
  const gstLabel = extras.find(e => /GST invoice/.test(e.textContent ?? ''));
  const gstBox = gstLabel ? $<HTMLInputElement>(gstLabel, 'input') : null;
  const gstFields = document.createElement('div'); tid(gstFields, 'gst-fields');
  gstFields.style.cssText = 'margin-top: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 18px; max-width: 560px';
  const codeLabel = code ? $<HTMLLabelElement>(code, 'label') : null;
  const field = (labelText: string, ph: string, value: string, id: string) => {
    const l = (codeLabel?.cloneNode(true) ?? document.createElement('label')) as HTMLElement;
    const cap = l.querySelector('span'); if (cap?.firstChild) cap.firstChild.textContent = labelText;
    const i = $<HTMLInputElement>(l, 'input') ?? document.createElement('input');
    i.placeholder = ph; i.value = value; tid(i, id);
    return [l, i] as const;
  };
  const [bizL, bizIn] = field('Business name', 'As on your GST registration', d0.business, 'input-gst-business');
  const [gstL, gstIn] = field('GSTIN', '07ABCDE1234F1Z5', d0.gstin, 'input-gstin');
  gstIn.maxLength = 15; gstIn.style.textTransform = 'uppercase';
  gstFields.append(bizL, gstL);
  gstLabel?.after(gstFields);
  const syncGst = () => { saveDraft({ gstOn: !!gstBox?.checked, business: bizIn.value, gstin: gstIn.value.toUpperCase() }); show(gstFields, !!gstBox?.checked); };
  if (gstBox) { gstBox.checked = d0.gstOn; tid(gstBox, 'checkbox-gst-invoice'); gstBox.addEventListener('change', syncGst); }
  [bizIn, gstIn].forEach(i => i.addEventListener('input', syncGst));
  syncGst();

  const actions = extras.find(e => !!$(e, 'a.fb'));
  const back = actions ? $$<HTMLAnchorElement>(actions, 'a')[0] : null;
  onLink(ctx, back, () => { ctx.navigate('/checkout/gift-touches'); window.scrollTo({ top: 0 }); });
  const pay = actions ? $<HTMLAnchorElement>(actions, 'a.fb') : null;
  if (!pay) return;
  tid(pay, 'button-pay');
  const payLabel = () => quote ? `Pay ${formatINR(quote.totalPaise)}` : 'Pay';
  pay.textContent = 'Checking your total…';

  let token = '', email = '', busy = false, bagKey = '';
  const body = () => {
    const d = draft();
    return { lines: productLines().map(saleLine), addressId: d.addressId };
  };
  // One total request at a time; a failed one is retried only by "Try again" or a real bag change.
  let quoting: Promise<void> | null = null;
  async function requote(): Promise<void> {
    if (quoting) return quoting;
    bagKey = JSON.stringify(body().lines); // remember what was asked, even if it fails
    quoting = (async () => { try { await quoteOnce(); } finally { quoting = null; } })();
    return quoting;
  }
  async function quoteOnce() {
    pay!.textContent = 'Checking your total…';
    try {
      quote = await withTimeout(liveApi<LiveQuote>(token, '/sales/quote', { method: 'POST', body: body() }), 25_000,
        'Your total is taking too long to load. Click “Try again”.');
      pay!.textContent = payLabel(); fieldError(pay, null, 'error-pay');
    } catch (e) { quote = null; pay!.textContent = 'Try again'; fieldError(pay, message(e), 'error-pay'); }
    paint();
  }
  // Load (or reload) the signed-in shopper and the total; any failure is shown, with "Try again".
  async function load() {
    try {
      const s = await ready(ctx); if (!s) return;
      token = s.token; email = s.email;
      await requote();
    } catch (e) { quote = null; pay!.textContent = 'Try again'; fieldError(pay, message(e), 'error-pay'); }
  }
  ctx.cleanups.push(subscribe(() => { if (!busy && JSON.stringify(body().lines) !== bagKey) { if (!productLines().length) ctx.navigate('/checkout'); else void requote(); } }));
  void load();

  onLink(ctx, pay, async () => {
    if (busy) return;
    if (!quote) { fieldError(pay, null, 'error-pay'); await load(); return; } // "Try again"
    // The sign-in may have been renewed since the total loaded.
    try { const s = await session(); if (s.token) { token = s.token; email = s.email || email; } } catch { /* use what we have */ }
    const d = draft();
    if (d.gstOn) {
      const g = d.gstin.trim().toUpperCase();
      if (d.business.trim().length < 2 || !GSTIN.test(g)) { fieldError(gstFields, 'Check the business name and the 15-character GSTIN (like 07ABCDE1234F1Z5).', 'error-gst'); return; }
    }
    fieldError(gstFields, null, 'error-gst');
    busy = true; pay.textContent = 'Opening secure payment…'; fieldError(pay, null, 'error-pay');
    const reset = (err?: string) => { busy = false; pay.textContent = payLabel(); if (err) fieldError(pay, err, 'error-pay'); };
    const note = d.noteOn ? d.giftNote.trim() : '';
    const req = { ...body(), ...(note ? { giftNote: note } : {}), hidePrices: d.hidePrices,
      ...(d.gstOn ? { gstInvoice: { businessName: d.business.trim(), gstin: d.gstin.trim().toUpperCase() } } : {}) };
    let started: LiveCheckoutStart;
    try {
      started = await liveApi<LiveCheckoutStart>((await session()).token, '/sales/checkouts', { method: 'POST',
        body: { ...req, idempotencyKey: checkoutKey(JSON.stringify(req)) } });
      write(LAST_CHECKOUT, started.checkoutId);
    } catch (e) {
      const previous = read<string>(LAST_CHECKOUT);
      if (e instanceof LiveApiError && e.status === 409 && previous) {
        reset(message(e));
        const cancel = document.createElement('a'); cancel.href = '#cancel'; cancel.textContent = ' Cancel the earlier unfinished checkout'; tid(cancel, 'link-cancel-previous');
        cancel.style.color = '#752F43';
        onLink(ctx, cancel, async () => {
          try { await liveApi((await session()).token, `/sales/checkouts/${previous}/cancel`, { method: 'POST' }); } catch { /* shown below */ }
          try { sessionStorage.removeItem(LAST_CHECKOUT); } catch { /* ignore */ }
          clearCheckoutKey(); fieldError(pay, 'Done. You can pay now.', 'error-pay');
        });
        $(root, '[data-testid="error-pay"]')?.appendChild(cancel);
        return;
      }
      reset(message(e)); return;
    }
    const a = await liveApi<{ addresses: LiveAddress[] }>(token, '/sales/addresses').then(r => r.addresses.find(x => x.id === d.addressId)).catch(() => undefined);
    try {
      await openPayment({
        start: started, email, name: a?.fullName ?? '', phone: a?.phone ?? '', method,
        onSuccess: r => void verify(started, r),
        onDismiss: () => reset('Payment not completed. Your pieces are held for a few minutes, so you can try again.'),
        onFailed: msg => fieldError(pay, msg, 'error-pay'),
      });
    } catch (e) { reset(message(e)); }
  });

  async function verify(started: LiveCheckoutStart, r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
    pay!.textContent = 'Confirming your payment…';
    let state: LivePaymentState | null = null;
    try {
      state = await liveApi<LivePaymentState>((await session()).token, `/sales/checkouts/${started.checkoutId}/verify`, { method: 'POST',
        body: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature } });
    } catch { /* the webhook confirms independently: keep checking */ }
    for (let i = 0; i < 20 && !['paid', 'refund_pending', 'refunded'].includes(state?.paymentStatus ?? ''); i++) {
      await new Promise(res => setTimeout(res, 3000));
      try { state = await liveApi<LivePaymentState>((await session()).token, `/sales/checkouts/${started.checkoutId}`); } catch { /* keep trying */ }
    }
    const final = state ?? { checkoutId: started.checkoutId, paymentStatus: 'pending' as const, message: 'We are confirming your payment. Please don’t pay again.' };
    const s = getState();
    const lines: PaidLine[] = productLines().map(l => {
      const b = l.kind === 'bundle' ? bundleById(s, l.id) : undefined;
      const pieces = b ? b.items.map(i => s.products.find(x => x.id === i.productId)) : [s.products.find(x => x.id === l.id)];
      return { name: l.name, maker: l.maker, makerId: b?.makerId ?? pieces[0]?.makerId ?? '', img: l.img, qty: l.qty, linePaise: l.linePaise,
        dispatchDays: Math.max(0, ...pieces.map(p => p?.dispatchDays ?? 0)) };
    });
    write(PAID, { state: final, lines, hidePrices: draft().hidePrices } satisfies Paid);
    if (final.paymentStatus === 'paid') {
      update(st => ({ ...st, bag: [] }));
      clearCheckoutKey();
      try { sessionStorage.removeItem(LAST_CHECKOUT); sessionStorage.removeItem(DRAFT); } catch { /* ignore */ }
    }
    busy = false;
    ctx.navigate('/checkout/thank-you'); window.scrollTo({ top: 0 });
  }
}

/* ------------------------------------------------------------------ 4. Thank you */
export function hydrateCheckoutThanks(ctx: Ctx) {
  const { root } = ctx;
  const paid = read<Paid>(PAID);
  if (!paid) { ctx.navigate('/shop'); return; }
  const ok = paid.state.paymentStatus === 'paid';
  const refs = paid.state.orderRefs ?? [];
  const h1 = $<HTMLHeadingElement>(root, 'h1');
  const label = h1?.previousElementSibling as HTMLElement | null;
  const lead = h1?.nextElementSibling as HTMLElement | null;
  if (label) { label.textContent = refs.length ? `Order ${refs[0]}${refs.length > 1 ? ` and ${refs.length - 1} more` : ''} · ${ok ? 'confirmed' : 'being confirmed'}` : (ok ? 'Order confirmed' : 'Payment being confirmed'); tid(label, 'text-order-ref'); }
  if (h1 && !ok) h1.innerHTML = paid.state.paymentStatus === 'refund_pending' ? 'We’re <em style="color: #752F43">sorry.</em>' : 'Almost <em style="color: #752F43">there.</em>';
  if (lead) {
    lead.textContent = ok
      ? `Thank you. Keep your order number${refs.length > 1 ? 's' : ''} (${refs.join(', ')}) to follow it on Track an order, or see every order in your account.`
      : paid.state.message;
    tid(lead, 'text-thanks');
  }
  const track = $$<HTMLAnchorElement>(root, 'a').find(a => /^Track this order$/.test((a.textContent ?? '').trim()));
  if (track) {
    const to = refs[0] ? `/track?order=${encodeURIComponent(refs[0])}` : '/track';
    track.href = to; tid(track, 'link-track-order');
    onLink(ctx, track, () => ctx.navigate(to));
    show(track, ok);
  }
  // What happens next: real makers and dispatch time; honest about tracking.
  const s = getState();
  const makers = [...new Set(paid.lines.map(l => l.maker).filter(Boolean))];
  const days = Math.max(0, ...paid.lines.map(l => l.dispatchDays || 0));
  const steps = $$<HTMLElement>(root, 'div').filter(d => d.children.length === 2 && /^(Today|In \[x\] days|\[x–y\] days later)$/.test((d.children[0].textContent ?? '').trim()));
  const set = (i: number, when: string, what: string) => { const r = steps[i]; if (!r) return; r.children[0].textContent = when; r.children[1].textContent = what; };
  const who = makers.length > 1 ? `${makers.slice(0, -1).join(', ')} and ${makers[makers.length - 1]}` : makers[0] ?? 'The maker';
  set(0, 'Today', `${who} ${makers.length > 1 ? 'start' : 'starts'} getting it ready, by hand.`);
  set(1, days ? `Within ${days} day${days === 1 ? '' : 's'}` : 'Soon', 'It leaves the studio with a courier. Follow it on Track an order with your order number and phone.');
  set(2, 'Then', `Delivery time depends on the courier and where it’s going.${paid.hidePrices ? ' It arrives with no prices on the slip.' : ''}`);
  if (!ok) steps.forEach(r => show(r.parentElement?.parentElement, false));
  // Gift reminders come later; "Meet the maker" shows the real maker.
  const remind = $$<HTMLElement>(root, 'p').find(p => (p.textContent ?? '').trim() === 'Remember the date')?.parentElement; show(remind, false);
  const makerCard = $$<HTMLElement>(root, 'p').find(p => (p.textContent ?? '').trim() === 'Meet the maker')?.parentElement;
  const firstMaker = paid.lines.find(l => l.makerId) ? makerById(s, paid.lines.find(l => l.makerId)!.makerId) : undefined;
  if (makerCard) {
    if (!firstMaker) show(makerCard, false);
    else {
      const h3 = $(makerCard, 'h3'); if (h3) h3.textContent = firstMaker.brand;
      const link = $<HTMLAnchorElement>(makerCard, 'a');
      if (link) { link.href = `/makers/${firstMaker.slug}`; onLink(ctx, link, () => ctx.navigate(`/makers/${firstMaker.slug}`)); }
    }
  }
  onLink(ctx, $$<HTMLAnchorElement>(root, 'a').find(a => /^Keep shopping$/.test((a.textContent ?? '').trim())), () => ctx.navigate('/shop'));
}
