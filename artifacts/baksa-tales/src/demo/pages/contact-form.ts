/**
 * Contact page form (roadmap P.10): pick a topic, leave a note, and it reaches
 * the team's inbox (/admin/messages) through POST /api/contact.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';

const TOPICS: Record<string, string> = {
  'An order': 'order', 'Choosing a gift': 'gift', 'Corporate gifting': 'corporate',
  'Selling on Baksa': 'selling', 'Press or collaborations': 'press', 'Something else': 'other',
};
const ON = { background: '#752F43', color: '#FAF6EF', borderColor: '#752F43' };
const OFF = { background: '#FFFDF9', color: '#352C2B', borderColor: '#E8DDD1' };

export function hydrateContactForm(ctx: Ctx) {
  const { root } = ctx;
  const send = $<HTMLAnchorElement>(root, 'a[href="#sent"]');
  const form = send?.closest('div')?.parentElement as HTMLElement | undefined;
  if (!send || !form) return;
  const chips = $$<HTMLButtonElement>(form, 'button.chip');
  const inputs = $$<HTMLInputElement>(form, 'input[type="text"]');
  const [nameInput, reachInput, orderInput, messageInput] = inputs;
  if (!nameInput || !reachInput || !orderInput || !messageInput) return;

  // One topic at a time (the design's buttons could all be switched on together).
  let topic = 'order';
  const paint = () => chips.forEach(c => {
    const on = TOPICS[c.textContent?.trim() ?? ''] === topic;
    c.setAttribute('aria-pressed', String(on)); Object.assign(c.style, on ? ON : OFF);
  });
  chips.forEach(c => {
    const key = TOPICS[c.textContent?.trim() ?? '']; if (!key) return;
    tid(c, `chip-topic-${key}`);
    const pick = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); topic = key; paint(); };
    c.addEventListener('click', pick, true);
    ctx.cleanups.push(() => c.removeEventListener('click', pick, true));
  });
  paint();

  // A real text box for the message, styled like the design's line input.
  const message = document.createElement('textarea');
  message.placeholder = messageInput.placeholder; message.rows = 4; message.maxLength = 2000;
  message.setAttribute('style', `${messageInput.getAttribute('style') ?? ''}; height: auto; min-height: 96px; padding: 12px 0; resize: vertical; line-height: 1.6`);
  messageInput.replaceWith(message);
  nameInput.maxLength = 80; nameInput.autocomplete = 'name';
  reachInput.maxLength = 120; reachInput.autocomplete = 'email';
  orderInput.maxLength = 40;
  tid(nameInput, 'input-contact-name'); tid(reachInput, 'input-contact-reach'); tid(orderInput, 'input-contact-order');
  tid(message, 'input-contact-message'); tid(send, 'button-contact-send');
  const preset = ctx.search.get('order'); if (preset) orderInput.value = preset.slice(0, 40);

  // Hidden from people; bots that fill it in are quietly ignored by the server.
  const trap = document.createElement('input');
  trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.setAttribute('aria-hidden', 'true');
  trap.style.cssText = 'position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0';
  form.appendChild(trap);

  const note = document.createElement('p');
  note.setAttribute('role', 'status'); tid(note, 'text-contact-message');
  note.style.cssText = 'margin: 16px 0 0; font-size: 14px; line-height: 1.6; color: #752F43';
  note.hidden = true;
  send.parentElement!.after(note);
  const say = (t: string) => { note.textContent = t; note.hidden = !t; };

  let busy = false;
  async function submit() {
    if (busy) return;
    const body = { topic, name: nameInput.value.trim(), reach: reachInput.value.trim(), orderRef: orderInput.value.trim(), message: message.value.trim(), website: trap.value };
    if (!body.name) { say('Add your name.'); nameInput.focus(); return; }
    const phone = body.reach.replace(/[\s-]/g, '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.reach) && !/^(\+?91)?[6-9]\d{9}$/.test(phone)) {
      say('Add a 10-digit WhatsApp number or an email address so we can reply.'); reachInput.focus(); return;
    }
    if (!body.message) { say('Add your message.'); message.focus(); return; }
    busy = true; send!.setAttribute('aria-busy', 'true'); say('Sending…');
    try {
      const res = await fetch('/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { say(out.error ?? 'Your message couldn’t be sent. Please WhatsApp or email us instead.'); return; }
      form!.innerHTML = `<p style="margin: 0; font-family: 'Bodoni Moda', Didot, Georgia, serif; font-size: 30px; line-height: 1.25">Thank you, ${esc(body.name.split(' ')[0])}.</p>
        <p style="margin: 14px 0 0; font-size: 16px; font-weight: 300; line-height: 1.7; color: #352C2B" data-testid="text-contact-sent">${esc(out.message ?? '')}</p>
        <p style="margin: 10px 0 0; font-size: 13.5px; color: #71645E">Your reference: <b style="font-weight: 500" data-testid="text-contact-ref">${esc(out.ref ?? '')}</b></p>`;
    } catch {
      say('We couldn’t reach our servers. Check your connection, or WhatsApp us.');
    } finally { busy = false; send!.removeAttribute('aria-busy'); }
  }
  const onSend = (e: Event) => { e.preventDefault(); e.stopPropagation(); void submit(); };
  send.addEventListener('click', onSend);
  ctx.cleanups.push(() => send.removeEventListener('click', onSend));
}
