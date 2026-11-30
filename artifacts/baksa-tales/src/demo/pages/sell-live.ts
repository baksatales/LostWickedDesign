/**
 * "Sell with us" application on the live site (roadmap P.23). The approved Sell
 * form plus the two things approval needs (state, GST registration), saved to
 * /api/applications for the signed-in account. One open application per account:
 * if there is one, the page shows where it stands instead of the form.
 */
import { $, $$, type Ctx, esc, fieldError, tid } from '../dom';
import { liveApi, LiveApiError, supabaseClient } from '../live-api';

export const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];
const TYPES: Record<string, string> = { 'Artisan or craft family': 'artisan', 'Olive Green Entrepreneur': 'olive_green',
  'Women-led business': 'women_led', 'NGO or collective': 'ngo', 'Something else': 'other' };
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const DRAFT = 'baksa-sell-draft';

/** "@handle", "instagram.com/x" or a website → a full https link, or null if it can't be one. */
export function toLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return '';
  if (/^@?[A-Za-z0-9._]{1,30}$/.test(v) && !v.includes('..') && !/\.[a-z]{2,}$/i.test(v)) return `https://instagram.com/${v.replace(/^@/, '')}`;
  if (/^http:\/\//i.test(v)) return `https://${v.slice(7)}`;
  if (/^https:\/\/\S+$/i.test(v)) return v;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(v)) return `https://${v}`;
  return null;
}
/** Mobile number in any common form → 10 digits starting 6–9, or null. */
export function toMobile(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, '').replace(/^\+?91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
/** The short "craft" line for the shop card: the first sentence, at most 120 characters. */
export function craftLine(about: string): string {
  const first = about.trim().split(/(?<=[.!?])\s/)[0] ?? '';
  return first.length <= 120 ? first.replace(/[.!?]$/, '') : `${first.slice(0, 117).replace(/\s+\S*$/, '')}…`;
}

const STATUS: Record<string, [string, string]> = {
  pending: ['Your application is with us', 'Thank you for applying. The Baksa team is reading it and will contact you on WhatsApp or email.'],
  call: ['We’re talking', 'The Baksa team is in touch with you about your application.'],
  approved: ['You’re approved', 'Welcome to Baksa Tales. Your maker portal is ready: sign in to add your products.'],
};

export function hydrateSellLive(ctx: Ctx) {
  const { root } = ctx;
  const send = $$<HTMLAnchorElement>(root, 'a').find(a => /send my application/i.test(a.textContent ?? ''));
  const inputs = $$<HTMLInputElement>(root, 'input[type="text"]');
  const byPh = (ph: string) => inputs.find(i => i.placeholder === ph);
  const f = { name: byPh('Your name'), brand: byPh('Your brand'), phone: byPh('98765 43210'), city: byPh('Where you make'),
    about: byPh('A few lines about your craft and story'), link: byPh('@yourbrand'), price: byPh('₹500 – ₹5,000') };
  const grid = f.city?.closest('div[style*="grid-template-columns"]') as HTMLElement | null;
  const cityLabel = f.city?.closest('label') as HTMLElement | null;
  if (!send || !grid || !cityLabel || Object.values(f).some(x => !x)) return;
  const box = send.parentElement!.parentElement as HTMLElement; // chips + fields + send row
  for (const [k, el] of Object.entries(f)) tid(el!, `input-sell-${k}`);
  tid(send, 'button-sell-submit');
  f.about!.maxLength = 1000; f.price!.maxLength = 60; f.brand!.maxLength = 150; f.name!.maxLength = 150; f.city!.maxLength = 100;

  // "Who are you?" chips: one choice.
  const chips = $$<HTMLButtonElement>(box, 'button.chip').filter(b => TYPES[(b.textContent ?? '').trim()]);
  const onStyle = chips.find(c => c.getAttribute('aria-pressed') === 'true')?.getAttribute('style') ?? '';
  const offStyle = chips.find(c => c.getAttribute('aria-pressed') !== 'true')?.getAttribute('style') ?? '';
  let type = 'artisan';
  const paintChips = () => chips.forEach(c => { const on = TYPES[(c.textContent ?? '').trim()] === type; c.setAttribute('aria-pressed', String(on)); c.setAttribute('style', on ? onStyle : offStyle); });
  chips.forEach(c => { tid(c, `chip-sell-${TYPES[(c.textContent ?? '').trim()]}`); c.addEventListener('click', () => { type = TYPES[(c.textContent ?? '').trim()]!; paintChips(); }); });

  // State (select) and GST (Yes/No + GSTIN), styled like the other fields.
  const field = (title: string) => {
    const l = cityLabel.cloneNode(true) as HTMLElement;
    l.querySelector('span')!.textContent = title;
    const line = l.querySelector('span:nth-of-type(2)') as HTMLElement;
    line.innerHTML = '';
    return [l, line] as const;
  };
  const [stateLabel, stateLine] = field('State');
  const state = document.createElement('select');
  state.setAttribute('style', f.city!.getAttribute('style') ?? ''); state.style.appearance = 'auto';
  state.innerHTML = `<option value="">Choose your state</option>${STATES.map(s => `<option>${esc(s)}</option>`).join('')}`;
  tid(state, 'select-sell-state'); stateLine.appendChild(state);
  const [gstLabel, gstLine] = field('GST registered?');
  gstLine.style.borderBottom = '0'; gstLine.style.gap = '10px'; gstLine.style.flexWrap = 'wrap';
  const yes = document.createElement('button'), no = document.createElement('button');
  [yes, no].forEach((b, i) => { b.type = 'button'; b.className = 'chip'; b.textContent = i ? 'No' : 'Yes'; tid(b, `chip-sell-gst-${i ? 'no' : 'yes'}`); });
  const gstin = f.city!.cloneNode() as HTMLInputElement;
  gstin.value = ''; gstin.placeholder = 'GSTIN, e.g. 07ABCDE1234F1Z5'; gstin.maxLength = 15; gstin.style.textTransform = 'uppercase';
  gstin.style.borderBottom = '1px solid #352C2B'; gstin.style.flexBasis = '100%'; tid(gstin, 'input-sell-gstin');
  gstLine.append(yes, no, gstin);
  let gst: boolean | null = null;
  const paintGst = () => { yes.setAttribute('style', gst === true ? onStyle : offStyle); no.setAttribute('style', gst === false ? onStyle : offStyle); gstin.style.display = gst ? '' : 'none'; };
  yes.addEventListener('click', () => { gst = true; paintGst(); }); no.addEventListener('click', () => { gst = false; paintGst(); });
  cityLabel.after(stateLabel, gstLabel);

  // Bring back what they typed before signing in.
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) ?? 'null') as Record<string, string> | null;
    if (d) {
      for (const k of Object.keys(f) as (keyof typeof f)[]) if (typeof d[k] === 'string') f[k]!.value = d[k]!;
      if (d.state) state.value = d.state; if (d.type) type = d.type; if (d.gst) gst = d.gst === 'yes'; if (d.gstin) gstin.value = d.gstin;
    }
  } catch { /* ignore */ }
  paintChips(); paintGst();

  const note = (title: string, text: string, action?: [string, string]) => {
    box.innerHTML = `<div data-testid="sell-status" style="padding:26px 0"><h3 style="font-family:'Bodoni Moda',Georgia,serif;font-weight:500;font-size:28px;color:#3A1824;margin:0 0 10px">${esc(title)}</h3>
      <p style="font-size:16px;line-height:1.6;color:#71645E;margin:0 0 22px;max-width:560px">${esc(text)}</p>
      ${action ? `<a href="${action[1]}" data-go="${action[1]}" class="fb" style="display:inline-flex;align-items:center;height:50px;padding:0 30px;background:#752F43;color:#FAF6EF;text-decoration:none;font-size:11.5px;font-weight:500;letter-spacing:.24em;text-transform:uppercase">${esc(action[0])}</a>` : ''}</div>`;
    box.querySelector<HTMLAnchorElement>('[data-go]')?.addEventListener('click', e => { e.preventDefault(); ctx.navigate(action![1]); });
  };

  const token = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };
  void (async () => {
    const t = await token(); if (!t) return;
    try {
      const { application } = await liveApi<{ application: { status: string } | null }>(t, '/applications/mine');
      const s = application && STATUS[application.status];
      if (s) note(s[0], s[1], application!.status === 'approved' ? ['Open my maker portal', '/maker'] : undefined);
    } catch { /* show the form */ }
  })();

  // Errors go under the field's own line (inside its label), never as extra cells in the form grid.
  const lineOf = (el: Element) => (el === gstLine || el === send ? el : el.parentElement ?? el);
  const err = (el: Element, msg: string | null, id: string) => fieldError(lineOf(el), msg, id);
  const clearOn: [Element, string][] = [[f.name!, 'error-sell-name'], [f.brand!, 'error-sell-brand'], [f.phone!, 'error-sell-phone'],
    [f.city!, 'error-sell-city'], [state, 'error-sell-state'], [gstin, 'error-sell-gst'], [f.about!, 'error-sell-about'], [f.link!, 'error-sell-link']];
  clearOn.forEach(([el, id]) => el.addEventListener(el === state ? 'change' : 'input', () => err(el === gstin ? gstLine : el, null, id)));
  [yes, no].forEach(b => b.addEventListener('click', () => err(gstLine, null, 'error-sell-gst')));
  let busy = false;
  send.addEventListener('click', async e => {
    e.preventDefault(); e.stopPropagation();
    if (busy) return;
    const v = { name: f.name!.value.trim(), brand: f.brand!.value.trim(), city: f.city!.value.trim(), about: f.about!.value.trim(), price: f.price!.value.trim() };
    const phone = toMobile(f.phone!.value), link = toLink(f.link!.value), g = gstin.value.trim().toUpperCase();
    const checks: [Element, string | null, string][] = [
      [f.name!, v.name ? null : 'Please tell us your name.', 'error-sell-name'],
      [f.brand!, v.brand ? null : 'Please add your brand name.', 'error-sell-brand'],
      [f.phone!, phone ? null : 'Enter a 10-digit mobile number.', 'error-sell-phone'],
      [f.city!, v.city ? null : 'Where do you make your pieces?', 'error-sell-city'],
      [state, state.value ? null : 'Choose your state.', 'error-sell-state'],
      [gstLine, gst === null ? 'Tell us if you are GST-registered.' : gst && !GSTIN.test(g) ? 'Enter your 15-character GSTIN, like 07ABCDE1234F1Z5.' : null, 'error-sell-gst'],
      [f.about!, v.about.length >= 10 ? null : 'Tell us a few lines about what you make.', 'error-sell-about'],
      [f.link!, link === null ? 'Use your Instagram handle (like @yourbrand) or a website address.' : null, 'error-sell-link'],
    ];
    checks.forEach(([el, msg, id]) => err(el, msg, id));
    if (checks.some(([, msg]) => msg)) return;
    const draft = { ...v, phone: f.phone!.value, link: f.link!.value, state: state.value, type, gst: gst ? 'yes' : 'no', gstin: g };
    const t = await token();
    if (!t) {
      try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch { /* ignore */ }
      ctx.navigate('/sign-in?role=maker&next=/sell');
      return;
    }
    busy = true; const label = send.textContent; send.textContent = 'Sending…';
    try {
      await liveApi(t, '/applications', { method: 'POST', body: {
        brand: v.brand, contactName: v.name, phone, craft: craftLine(v.about), about: v.about, city: v.city, state: state.value,
        gstRegistered: gst, ...(gst ? { gstin: g } : {}), ...(link ? { link } : {}), applicantType: type, ...(v.price ? { priceRange: v.price } : {}),
      } });
      try { localStorage.removeItem(DRAFT); } catch { /* ignore */ }
      note('Thank you, your application is in', 'The Baksa team will read it and contact you on WhatsApp or email. Please make sure you have confirmed your email address: we can only approve verified accounts.');
    } catch (e2) {
      if (e2 instanceof LiveApiError && e2.status === 409) { note(STATUS.pending![0], e2.message); return; }
      send.textContent = label; err(send, e2 instanceof Error ? e2.message : 'Your application could not be sent. Please try again.', 'error-sell-submit');
    } finally { busy = false; }
  });
}
