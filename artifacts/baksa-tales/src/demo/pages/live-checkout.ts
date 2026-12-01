/**
 * Live checkout (real accounts, real stock, Razorpay). Used only in live mode;
 * renders into the same approved checkout template as the sample checkout.
 * Steps: sign in -> delivery address -> pay (Razorpay) -> thank you.
 */
import { $, $$, type Ctx, esc, fieldError, setStyle, styleOf, tid } from '../dom';
import { bagLines, formatINR, getState, imgUrl, normalisePhone, setBagOpen, subscribe, update, validatePhone } from '../store';
import { stateFromPincode } from '../domain';
import {
  checkoutKey, clearCheckoutKey, liveApi, LiveApiError, openPayment, supabaseClient,
  type LiveAddress, type LiveCheckoutStart, type LivePaymentState, type LiveQuote,
} from '../live-api';

type Step = 'signin' | 'address' | 'payment' | 'done';
const LAST_CHECKOUT = 'baksa-live-last-checkout';

export function hydrateLiveCheckout(ctx: Ctx) {
  const { root } = ctx;
  const h1 = $(root, 'section h1'); const panel = h1?.parentElement as HTMLElement | null;
  const aside = $(root, 'aside[aria-label="Order summary"]');
  const steps = $$<HTMLLIElement>(root, 'ol[aria-label="Checkout steps"] li');
  if (!panel || !aside || !h1) return;
  const S = {
    h1: styleOf(h1), p: styleOf(h1.nextElementSibling), card: styleOf($(panel, 'div')),
    label: styleOf($(panel, 'label[for="c2"]')), input: styleOf($(panel, '#c2')), btn: styleOf($(panel, 'button')),
    liDone: styleOf(steps[0]), liNow: styleOf(steps[1]), liTodo: styleOf(steps[2]),
    spDone: styleOf(steps[0]?.firstElementChild), spNow: styleOf(steps[1]?.firstElementChild), spTodo: styleOf(steps[2]?.firstElementChild),
  };
  const rowTpl = aside.children[1]?.cloneNode(true) as HTMLElement;
  const totals = aside.lastElementChild as HTMLElement;
  const headP = aside.firstElementChild as HTMLElement;
  Array.from(aside.children).slice(1, -1).forEach(row => row.remove());
  tid(aside, 'checkout-summary');
  steps.forEach(li => li.setAttribute('data-live', ''));

  let step: Step = 'signin';
  let token = '', email = '';
  let addresses: LiveAddress[] = [];
  let addressId = '';
  let giftNote = '';
  let quote: LiveQuote | null = null;
  let paid: LivePaymentState | null = null;
  let paidSummary: { lines: ReturnType<typeof bagLines>; quote: LiveQuote } | null = null;
  let busy = false;

  const field = (id: string, label: string, value = '', extra = '') =>
    `<div style="grid-column: 1 / -1"><label for="${id}" style="${S.label}">${label}</label><input id="${id}" data-testid="input-${id}" ${extra} value="${esc(value)}" style="${S.input}"></div>`;
  const paintSteps = (idx: number) => steps.forEach((li, i) => {
    const sp = li.firstElementChild as HTMLElement;
    setStyle(li, i < idx ? S.liDone : i === idx ? S.liNow : S.liTodo);
    setStyle(sp, i < idx ? S.spDone : i === idx ? S.spNow : S.spTodo);
    sp.textContent = i < idx ? '✓' : String(i + 1);
    if (i === idx) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  const lines = () => bagLines(getState()).filter(l => l.kind === 'product' || l.kind === 'bundle');
  const payload = () => ({ lines: lines().map(l => l.kind === 'bundle' ? { bundleId: l.id, quantity: l.qty } : { productId: l.id, quantity: l.qty }), addressId });
  const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.';

  const renderSummary = () => {
    const show = paidSummary?.lines ?? lines();
    const q = paidSummary?.quote ?? quote;
    const count = show.reduce((a, l) => a + l.qty, 0);
    headP.textContent = `${paidSummary ? 'Your order' : 'Your bag'}, ${count} item${count === 1 ? '' : 's'}`;
    if (!paidSummary && show.length) {
      const edit = document.createElement('a');
      edit.href = '#bag'; edit.textContent = 'Edit bag'; tid(edit, 'link-edit-bag');
      edit.setAttribute('style', 'margin-left: 12px; font-size: 13px; letter-spacing: 0; text-transform: none; color: #752F43; text-decoration: underline; text-underline-offset: 3px');
      headP.appendChild(edit);
    }
    $$(aside, '[data-row]').forEach(r => r.remove());
    show.forEach(l => {
      const r = rowTpl.cloneNode(true) as HTMLElement; r.setAttribute('data-row', ''); tid(r, `row-summary-${l.id}`);
      const img = $<HTMLImageElement>(r, 'img'); if (img) img.src = imgUrl(l.img);
      const name = r.children[1] as HTMLElement; name.firstChild!.textContent = l.qty > 1 ? `${l.name} × ${l.qty}` : l.name;
      (name.lastElementChild as HTMLElement).textContent = l.maker;
      (r.children[2] as HTMLElement).textContent = formatINR(l.linePaise);
      totals.insertAdjacentElement('beforebegin', r);
    });
    if (!show.length) {
      const r = document.createElement('p'); r.setAttribute('data-row', ''); tid(r, 'empty-bag-summary');
      r.setAttribute('style', 'margin: 0; font-size: 18px; color: #71645E');
      r.innerHTML = 'Your bag is empty. <a href="#shop">Browse the Edit</a>';
      totals.insertAdjacentElement('beforebegin', r);
    }
    const vals = $$(totals, ':scope > div > span:last-child');
    const items = show.reduce((a, l) => a + l.linePaise, 0);
    vals[0]!.textContent = formatINR(q?.itemsPaise ?? items);
    vals[1]!.textContent = q ? (q.shippingPaise ? formatINR(q.shippingPaise) : 'Free') : 'Calculated at payment';
    vals[1]!.style.color = q && !q.shippingPaise ? '#2C4640' : '#352C2B';
    vals[2]!.textContent = q ? formatINR(q.totalPaise) : formatINR(items);
    tid(vals[0], 'text-items-total'); tid(vals[1], 'text-delivery-fee'); tid(vals[2], 'text-to-pay');
  };

  const go = (next: Step) => { step = next; render(); window.scrollTo({ top: 0 }); };

  async function currentToken(): Promise<string> {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    token = data.session?.access_token ?? ''; email = data.session?.user?.email ?? '';
    return token;
  }

  function renderSignIn() {
    panel!.innerHTML = `<h1 style="${S.h1}">Sign in to check out</h1><p style="${S.p}">Use your Baksa Tales account so you can follow your order. New here? Create an account with your email.</p>
      <div style="${S.card}">${field('live-email', 'Email', email, 'type="email" autocomplete="email"')}${field('live-password', 'Password', '', 'type="password" autocomplete="current-password" minlength="8"')}</div>
      <button type="button" data-testid="button-live-signin" style="${S.btn}">Sign in and continue</button>
      <p style="${S.p}; margin-top: 14px"><a href="#create" data-testid="link-live-create">Create an account</a></p>`;
    const emailIn = $<HTMLInputElement>(panel!, '#live-email')!, pass = $<HTMLInputElement>(panel!, '#live-password')!;
    const btn = $<HTMLButtonElement>(panel!, 'button')!;
    const submit = async (create: boolean) => {
      const e = emailIn.value.trim(), pw = pass.value;
      fieldError(emailIn, /^\S+@\S+\.\S+$/.test(e) ? null : 'Enter a valid email address.', 'error-live-email');
      fieldError(pass, pw.length >= 8 ? null : 'Use at least 8 characters.', 'error-live-password');
      if (!/^\S+@\S+\.\S+$/.test(e) || pw.length < 8) return;
      const supabase = await supabaseClient();
      if (!supabase) { fieldError(btn, 'Sign-in is not available right now. Please try again later.', 'error-live-signin'); return; }
      btn.disabled = true; btn.textContent = create ? 'Creating your account…' : 'Signing in…';
      const result = create ? await supabase.auth.signUp({ email: e, password: pw }) : await supabase.auth.signInWithPassword({ email: e, password: pw });
      btn.disabled = false; btn.textContent = 'Sign in and continue';
      if (result.error) { fieldError(btn, result.error.message, 'error-live-signin'); return; }
      if (create && !result.data.session) {
        fieldError(btn, 'Account created. Please confirm your email using the link we sent, then sign in here.', 'error-live-signin');
        return;
      }
      if (await currentToken()) await loadAddresses();
    };
    btn.addEventListener('click', () => void submit(false));
    $(panel!, 'a[href="#create"]')!.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); void submit(true); });
    [emailIn, pass].forEach(i => i.addEventListener('keydown', ev => { if (ev.key === 'Enter') void submit(false); }));
  }

  async function loadAddresses() {
    try {
      addresses = (await liveApi<{ addresses: LiveAddress[] }>(token, '/sales/addresses')).addresses;
      addressId = addresses.find(a => a.id === addressId)?.id ?? addresses[0]?.id ?? '';
      go('address');
    } catch (e) {
      if (e instanceof LiveApiError && e.status === 403) {
        panel!.innerHTML = `<h1 style="${S.h1}">Please confirm your email</h1><p style="${S.p}">${esc(message(e))}</p>`;
        return;
      }
      go('address');
    }
  }

  function renderAddress() {
    const saved = addresses.map(a => `<label style="grid-column: 1 / -1; display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border-radius: 16px; border: 1.5px solid ${a.id === addressId ? '#752F43' : '#E8DDD1'}; background: #FFFFFF; font-size: 18px; cursor: pointer"><input type="radio" name="live-address" value="${esc(a.id)}" data-testid="radio-address-${esc(a.id)}" ${a.id === addressId ? 'checked' : ''} style="width: 20px; height: 20px; margin-top: 4px; accent-color: #752F43"><span>${esc(a.fullName)}, ${esc(a.house)}, ${esc(a.road)}, ${esc(a.state)} ${esc(a.pincode)}<br><span style="color: #71645E; font-size: 16px">${esc(a.phone)}</span></span></label>`).join('');
    panel!.innerHTML = `<h1 style="${S.h1}">Where should it go?</h1><p style="${S.p}">Signed in as ${esc(email)}.</p>
      <div style="${S.card}">${saved}${addresses.length ? `<p style="grid-column: 1 / -1; margin: 8px 0 0; font-size: 17px; color: #71645E">Or add a new address</p>` : ''}
      ${field('live-pin', 'PIN code', '', 'inputmode="numeric" maxlength="6" autocomplete="postal-code"')}
      <p data-testid="text-live-state" style="grid-column: 1 / -1; margin: -6px 0 0; font-size: 16px; color: #71645E"></p>
      ${field('live-house', 'House / flat', '', 'autocomplete="address-line1"')}${field('live-road', 'Road / area', '', 'autocomplete="address-line2"')}
      ${field('live-city', 'City (optional)', '', 'autocomplete="address-level2"')}${field('live-name', 'Recipient name', '', 'autocomplete="name"')}
      ${field('live-phone', 'Recipient mobile', '', 'type="tel" inputmode="numeric" autocomplete="tel"')}
      <div style="grid-column: 1 / -1"><label for="live-gift" style="${S.label}">Gift note (optional)</label><textarea id="live-gift" data-testid="input-gift-note" rows="3" maxlength="1000" style="${S.input}; height: auto; padding: 10px 14px">${esc(giftNote)}</textarea></div></div>
      <button type="button" data-testid="button-deliver-here" style="${S.btn}">Continue to payment</button>`;
    $$<HTMLInputElement>(panel!, 'input[name="live-address"]').forEach(r => r.addEventListener('change', () => { addressId = r.value; renderAddress(); }));
    const pin = $<HTMLInputElement>(panel!, '#live-pin')!, stateP = $(panel!, '[data-testid="text-live-state"]')!;
    pin.addEventListener('input', () => { const st = stateFromPincode(pin.value.trim()); stateP.textContent = pin.value ? (st ? `State: ${st}` : 'State: enter a valid PIN code') : ''; });
    const gift = $<HTMLTextAreaElement>(panel!, '#live-gift')!; gift.addEventListener('input', () => { giftNote = gift.value; });
    const btn = $<HTMLButtonElement>(panel!, 'button')!;
    btn.addEventListener('click', async () => {
      if (busy) return;
      if (!lines().length) { fieldError(btn, 'Your bag is empty. Add something first.', 'error-empty-bag'); return; }
      const v = (id: string) => $<HTMLInputElement>(panel!, `#${id}`)!.value.trim();
      const typing = ['live-pin', 'live-house', 'live-road', 'live-name', 'live-phone'].some(id => v(id));
      if (typing || !addressId) {
        const errs: [string, string | null][] = [
          ['live-pin', stateFromPincode(v('live-pin')) ? null : 'Enter a valid 6-digit PIN code.'],
          ['live-house', v('live-house') ? null : 'Add the house or flat.'], ['live-road', v('live-road') ? null : 'Add the road or area.'],
          ['live-name', v('live-name').length >= 2 ? null : 'Add the recipient name.'], ['live-phone', validatePhone(v('live-phone')) ?? null],
        ];
        errs.forEach(([id, e]) => fieldError($(panel!, `#${id}`), e, `error-${id}`));
        if (errs.some(([, e]) => e)) return;
        busy = true; btn.disabled = true; btn.textContent = 'Saving address…';
        try {
          const saved = await liveApi<LiveAddress>(await currentToken(), '/sales/addresses', { method: 'POST', body: {
            fullName: v('live-name'), phone: normalisePhone(v('live-phone')), house: v('live-house'), road: v('live-road'),
            pincode: v('live-pin'), ...(v('live-city') ? { city: v('live-city') } : {}) } });
          addresses = [saved, ...addresses.filter(a => a.id !== saved.id)]; addressId = saved.id;
        } catch (e) { fieldError(btn, message(e), 'error-address'); busy = false; btn.disabled = false; btn.textContent = 'Continue to payment'; return; }
        busy = false;
      }
      go('payment');
    });
  }

  async function renderPayment() {
    const a = addresses.find(x => x.id === addressId);
    panel!.innerHTML = `<h1 style="${S.h1}">Review and pay</h1><p style="${S.p}">Delivering to ${esc(a?.fullName ?? '')}, ${esc(a?.house ?? '')}, ${esc(a?.road ?? '')}, ${esc(a?.state ?? '')} ${esc(a?.pincode ?? '')}. <a href="#address" data-testid="link-change-address">Change</a></p>
      <div style="${S.card}"><p data-testid="text-live-quote" style="grid-column: 1 / -1; margin: 0; font-size: 18px">Checking prices, stock and delivery…</p>
      <p style="grid-column: 1 / -1; margin: 0; font-size: 16px; color: #71645E">Pay securely with UPI, cards, netbanking or wallets through Razorpay. Your items are held for 15 minutes while you pay.</p></div>
      <button type="button" data-testid="button-pay" disabled style="${S.btn}">Pay securely</button>`;
    $(panel!, 'a[href="#address"]')!.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); quote = null; go('address'); });
    const btn = $<HTMLButtonElement>(panel!, 'button')!, info = $(panel!, '[data-testid="text-live-quote"]')!;
    try {
      quote = await liveApi<LiveQuote>(await currentToken(), '/sales/quote', { method: 'POST', body: payload() });
      renderSummary();
      info.textContent = `Total to pay ${formatINR(quote.totalPaise)}, including ${quote.shippingPaise ? `${formatINR(quote.shippingPaise)} delivery` : 'free delivery'}.`;
      btn.disabled = false; btn.textContent = `Pay ${formatINR(quote.totalPaise)} securely`;
    } catch (e) { info.textContent = message(e); return; }
    btn.addEventListener('click', () => void pay(btn));
  }

  async function pay(btn: HTMLButtonElement) {
    if (busy) return;
    busy = true; btn.disabled = true; btn.textContent = 'Opening secure payment…'; fieldError(btn, null, 'error-pay');
    const body = { ...payload(), ...(giftNote.trim() ? { giftNote: giftNote.trim() } : {}) };
    const a = addresses.find(x => x.id === addressId);
    const reset = (err?: string) => { busy = false; btn.disabled = false; btn.textContent = `Pay ${formatINR(quote?.totalPaise ?? 0)} securely`; if (err) fieldError(btn, err, 'error-pay'); };
    let start: LiveCheckoutStart;
    try {
      start = await liveApi<LiveCheckoutStart>(await currentToken(), '/sales/checkouts', { method: 'POST',
        body: { ...body, idempotencyKey: checkoutKey(JSON.stringify(body)) } });
      try { sessionStorage.setItem(LAST_CHECKOUT, start.checkoutId); } catch { /* ignore */ }
    } catch (e) {
      if (e instanceof LiveApiError && e.status === 409) {
        const previous = (() => { try { return sessionStorage.getItem(LAST_CHECKOUT); } catch { return null; } })();
        if (previous) {
          reset(`${message(e)} `);
          const cancel = document.createElement('a'); cancel.href = '#cancel'; cancel.textContent = 'Cancel the earlier unfinished checkout';
          tid(cancel, 'link-cancel-previous');
          cancel.addEventListener('click', async ev => {
            ev.preventDefault(); ev.stopPropagation();
            try { await liveApi(await currentToken(), `/sales/checkouts/${previous}/cancel`, { method: 'POST' }); } catch { /* shown below */ }
            try { sessionStorage.removeItem(LAST_CHECKOUT); } catch { /* ignore */ }
            clearCheckoutKey(); fieldError(btn, 'Done. You can pay now.', 'error-pay');
          });
          $(panel!, '[data-testid="error-pay"]')?.appendChild(cancel);
          return;
        }
      }
      reset(message(e)); return;
    }
    try {
      await openPayment({
        start, email, name: a?.fullName ?? '', phone: a?.phone ?? '',
        onSuccess: r => void verify(start, r, btn),
        onDismiss: () => reset('Payment not completed. Your items are held for a few minutes, so you can try again.'),
        onFailed: msg => fieldError(btn, msg, 'error-pay'),
      });
    } catch (e) { reset(message(e)); }
  }

  async function verify(start: LiveCheckoutStart, r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }, btn: HTMLButtonElement) {
    btn.disabled = true; btn.textContent = 'Confirming your payment…';
    let state: LivePaymentState | null = null;
    try {
      state = await liveApi<LivePaymentState>(await currentToken(), `/sales/checkouts/${start.checkoutId}/verify`, { method: 'POST',
        body: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature } });
    } catch { /* fall back to polling: the webhook confirms independently */ }
    for (let i = 0; i < 20 && state?.paymentStatus !== 'paid' && state?.paymentStatus !== 'refund_pending' && state?.paymentStatus !== 'refunded'; i++) {
      await new Promise(res => setTimeout(res, 3000));
      try { state = await liveApi<LivePaymentState>(await currentToken(), `/sales/checkouts/${start.checkoutId}`); } catch { /* keep trying */ }
    }
    paid = state ?? { checkoutId: start.checkoutId, paymentStatus: 'pending', message: 'We are confirming your payment. Please do not pay again; we will email you.' };
    if (paid.paymentStatus === 'paid') {
      paidSummary = { lines: lines(), quote: quote! };
      update(st => ({ ...st, bag: [] }));
      clearCheckoutKey();
      try { sessionStorage.removeItem(LAST_CHECKOUT); } catch { /* ignore */ }
    }
    busy = false;
    go('done');
  }

  function renderDone() {
    const p = paid!;
    const ref = p.checkoutId.slice(0, 8).toUpperCase();
    const heading = p.paymentStatus === 'paid' ? 'Thank you. <em style="color: #752F43">Your order is confirmed.</em>'
      : p.paymentStatus === 'refund_pending' ? 'We are sorry.' : 'Almost there.';
    panel!.innerHTML = `<h1 style="${S.h1}">${heading}</h1>
      <p style="${S.p}" data-testid="text-order-ref">${esc(p.message)} ${p.orderRefs?.length
        ? `Your order number${p.orderRefs.length > 1 ? 's' : ''}: <b style="font-weight: 500">${p.orderRefs.map(esc).join(', ')}</b>. <a href="/track?order=${encodeURIComponent(p.orderRefs[0])}" data-testid="link-track-order" style="color: #752F43">Track this order</a>`
        : `Reference ${esc(ref)}.`}</p>
      <div style="${S.card}"><p style="grid-column: 1 / -1; margin: 0; font-size: 18px">${p.paymentStatus === 'paid'
        ? `A confirmation goes to ${esc(email)}. You can follow your order under Account, Orders.`
        : 'If money left your account, it will be confirmed or refunded automatically. Write to hello@baksatales.com with the reference above if you need us.'}</p></div>
      <a href="#shop" data-testid="button-keep-shopping" style="${S.btn}; display: inline-flex; align-items: center; text-decoration: none">Keep browsing the Edit</a>`;
    $(panel!, 'a[href="#shop"]')!.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); ctx.navigate('/shop'); });
    const trackLink = $<HTMLAnchorElement>(panel!, 'a[data-testid="link-track-order"]');
    trackLink?.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); ctx.navigate(`/track?order=${encodeURIComponent(p.orderRefs![0])}`); });
  }

  function render() {
    renderSummary();
    paintSteps({ signin: 0, address: 1, payment: 2, done: 3 }[step]);
    panel!.setAttribute('data-step', step); tid(panel, `checkout-step-${step}`);
    if (step === 'signin') renderSignIn();
    else if (step === 'address') renderAddress();
    else if (step === 'payment') void renderPayment();
    else renderDone();
  }

  aside.addEventListener('click', e => {
    const t = e.target as Element;
    if (t.closest('a[href="#shop"]')) { e.preventDefault(); e.stopPropagation(); ctx.navigate('/shop'); }
    else if (t.closest('a[href="#bag"]')) { e.preventDefault(); e.stopPropagation(); setBagOpen(true); }
  });
  // A change to the bag makes the shown total out of date: re-quote from the address step.
  let bagKey = JSON.stringify(payload().lines);
  ctx.cleanups.push(subscribe(() => {
    if (step === 'done') return;
    const now = JSON.stringify(payload().lines);
    if (now !== bagKey) { bagKey = now; if (step === 'payment' && !busy) { quote = null; go('address'); return; } }
    renderSummary();
  }));
  render();
  void currentToken().then(t => { if (t) void loadAddresses(); });
}
