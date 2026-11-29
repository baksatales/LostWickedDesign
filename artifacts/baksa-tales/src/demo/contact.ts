/** Baksa Tales contact details, in one place (roadmap P.15: confirm the WhatsApp number). */
export const CONTACT = {
  email: 'hello@baksatales.com',
  whatsapp: '917869845102',
  instagram: 'https://www.instagram.com/baksatales/',
};
export const whatsappUrl = () => `https://wa.me/${CONTACT.whatsapp}`;

/**
 * Placeholder "#" links in the designed pages → real destinations:
 * email, WhatsApp and Instagram open for real; help links go to their pages.
 */
export function wireContactLinks(root: HTMLElement) {
  const ext: Record<string, string> = { email: `mailto:${CONTACT.email}`, whatsapp: whatsappUrl(), instagram: CONTACT.instagram };
  const internal: Record<string, string> = { contact: '/contact', orders: '/track', returns: '/returns', faq: '/faqs' };
  const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
  root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach(a => {
    const id = (a.getAttribute('href') ?? '').slice(1);
    if (document.getElementById(id)) return; // a real in-page anchor
    if (ext[id]) {
      a.setAttribute('href', ext[id]);
      if (id !== 'email') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    } else if (internal[id]) {
      a.setAttribute('href', `${BASE}${internal[id]}`);
      a.setAttribute('data-route', internal[id]);
    }
  });
}
