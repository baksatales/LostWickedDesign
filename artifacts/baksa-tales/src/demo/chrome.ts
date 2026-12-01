/**
 * Shared chrome: the site header, footer, maker sidebar and admin sidebar come from the approved
 * Header.html / Footer.html / MakerNav.html / AdminNav.html and are hydrated here once for every page.
 */
import { firstNameFrom, signedInFirstName } from './admin-name';
import { supabaseClient } from './live-api';
import { mountHeaderSearch } from './search-suggest';
import { $, $$, ARVO, type Ctx, fieldError, norm, on, setStyle, styleOf, tid } from './dom';
import { routeHref } from './templates';
import { bagCount, getState, normalisePhone, setBagOpen, subscribe, update } from './store';
import { clearAdminSampleData } from './pages/admin';

// Each approved screen embeds its own exact chrome, sometimes with small
// page-specific differences. Share the behavior below, never replace that

let _portalUser: string | null = null;
export function setPortalUser(email: string | null) { _portalUser = email; }
export function getPortalUser(): string | null { return _portalUser; }
// markup with the standalone Header/Footer/Nav examples.

/** Active link styling in the sidebars: the approved markup marks one link differently. */
function sidebarActive(root: HTMLElement, path: string) {
  const nav = $(root, 'aside nav');
  if (!nav) return;
  const links = $$<HTMLAnchorElement>(nav, 'a');
  const counts = new Map<string, number>();
  links.forEach(a => counts.set(styleOf(a), (counts.get(styleOf(a)) ?? 0) + 1));
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length < 2) return;
  const idle = sorted[0][0], active = sorted[sorted.length - 1][0];
  const activeLink = links.find(a => norm(a.textContent).startsWith('My courses') && path === '/maker/courses')
    ?? links.find(a => a.getAttribute('data-route') === path && !(path === '/maker/opportunities' && norm(a.textContent).startsWith('My courses')))
    ?? links.find(a => path.startsWith(a.getAttribute('data-route') ?? '###') && a.getAttribute('data-route') !== '/maker' && a.getAttribute('data-route') !== '/admin');
  if (!activeLink) return;
  links.forEach(a => { setStyle(a, a === activeLink ? active : idle); if (a === activeLink) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  // badge spans inside links keep their own styles
}

const MENU_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"></path></svg>';

export function hydrateChrome(ctx: Ctx, kind: 'store' | 'maker' | 'admin' | 'none') {
  const { root } = ctx;
  if (kind === 'maker' || kind === 'admin') {
    if (kind === 'maker') {
      const courses = $$<HTMLAnchorElement>(root, 'aside nav a').find(link => norm(link.textContent) === 'My courses');
      if (courses) { courses.setAttribute('href', '/maker/courses'); courses.setAttribute('data-route', '/maker/courses'); }
      const nav = $(root, 'aside nav');
      if (nav && !$$<HTMLAnchorElement>(nav, 'a').some(link => norm(link.textContent) === 'Settings')) {
        const templateLink = $$<HTMLAnchorElement>(nav, 'a').find(link => norm(link.textContent) === 'My brand')
          ?? $$<HTMLAnchorElement>(nav, 'a').at(-1);
        if (templateLink) {
          const settingsLink = templateLink.cloneNode(true) as HTMLAnchorElement;
          settingsLink.textContent = 'Settings';
          settingsLink.setAttribute('href', routeHref('/maker/settings'));
          settingsLink.setAttribute('data-route', '/maker/settings');
          nav.appendChild(settingsLink);
        }
      }
    }
    sidebarActive(root, ctx.path);
    // Replace hardcoded name in sidebar footer with the signed-in user's email,
    // or clear it to avoid showing the demo placeholder "Preeti" when no one is logged in.
    const meDiv = $(root, '.me');
    if (meDiv) {
      const nameEl = meDiv.querySelector<HTMLElement>('div > div:first-child');
      const roleEl = meDiv.querySelector<HTMLElement>('.xs');
      const avEl = meDiv.querySelector<HTMLElement>('.av');
      if (_portalUser) {
        const initial = _portalUser[0].toUpperCase();
        const display = _portalUser.includes('@') ? (firstNameFrom(undefined, _portalUser) || _portalUser.split('@')[0]) : _portalUser;
        if (nameEl) nameEl.textContent = display;
        if (roleEl && kind === 'admin') roleEl.textContent = 'Baksa team';
        void signedInFirstName().then(n => { if (n && nameEl) nameEl.textContent = n; });
        if (avEl) { avEl.textContent = initial; avEl.style.background = '#752F43'; }
      } else {
        if (nameEl) nameEl.textContent = '';
        if (roleEl) roleEl.textContent = '';
        if (avEl) avEl.textContent = '?';
      }
      // Wire sign-out link
      const signOutLink = meDiv.querySelector<HTMLAnchorElement>('a[href="#signout"]');
      if (signOutLink) {
        // Bug #18: this arrow looked like "refresh" and did nothing, because the signed-in
        // session stayed in memory and the sign-in page sent the person straight back.
        // It is now a clear Sign out that really signs out.
        signOutLink.title = 'Sign out'; signOutLink.setAttribute('aria-label', 'Sign out'); tid(signOutLink, 'button-admin-sign-out');
        signOutLink.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3M13 14l4-4-4-4M17 10H8"/></svg><span style="font-size:11px;margin-left:4px">Sign out</span>';
        signOutLink.style.display = 'inline-flex'; signOutLink.style.alignItems = 'center';
        on(ctx, signOutLink, 'click', e => {
          e.preventDefault();
          void (async () => {
            const sb = await supabaseClient();
            try { await sb?.auth.signOut(); } catch { /* server unreachable */ }
            try { await sb?.auth.signOut({ scope: 'local' }); } catch { /* already gone */ }
            const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
            if (sessionKey) localStorage.removeItem(sessionKey);
            setPortalUser(null);
            ctx.navigate(kind === 'admin' ? '/admin/sign-in' : '/maker/sign-in');
          })();
        });
      }
    }
    // Replace greeting text e.g. "Good afternoon, Preeti"
    const greeting = $(root, '.eb');
    if (greeting && greeting.textContent?.includes(',')) {
      const timeOfDay = greeting.textContent.split(',')[0];
      const display = _portalUser
        ? (_portalUser.includes('@') ? _portalUser.split('@')[0] : _portalUser)
        : '';
      greeting.textContent = display ? `${timeOfDay}, ${display}` : timeOfDay;
    }
    const aside = $(root, 'aside');
    const nav = aside && $(aside, 'nav');
    if (kind === 'admin' && nav) {      // Fix every hardcoded admin-*.html href in the sidebar to its SPA route.
      const ADMIN_HREF_MAP: Record<string, string> = {
        'admin.html': '/admin',
        'admin-orders.html': '/admin/orders',
        'admin-payouts.html': '/admin/payouts',
        'admin-products.html': '/admin/products',
        'admin-listing-reviews.html': '/admin/reviews',
        'admin-coupons.html': '/admin/coupons',
        'admin-makers.html': '/admin/makers',
        'admin-vendor-applications.html': '/admin/makers/applications',
        'admin-customers.html': '/admin/customers',
        'admin-corporate-enquiries.html': '/admin/enquiries',
        'admin-journal.html': '/admin/journal',
        'admin-media.html': '/admin/media',
        'admin-buzz-lab.html': '/admin/buzz-lab',
        'admin-kala-samagam.html': '/admin/kala-samagam',
        'admin-analytics.html': '/admin/analytics',
        'admin-bea.html': '/admin/bea',
        'admin-launch-checks.html': '/admin/launch',
        'admin-team.html': '/admin/team',
        'admin-settings.html': '/admin/settings',
        'admin-dev-requests.html': '/admin/dev',
      };
      $$<HTMLAnchorElement>(nav, 'a').forEach(a => {
        const rawHref = a.getAttribute('href') ?? '';
        const route = ADMIN_HREF_MAP[rawHref];
        if (route) {
          a.setAttribute('href', routeHref(route));
          a.setAttribute('data-route', route);
        }
      });
      // Inject extra links that don't exist in the template
      const ICONS: Record<string, string> = {
        '/admin/messages': '<rect x="2.5" y="4.5" width="15" height="11" rx="2"/><path d="m3 5.5 7 5.5 7-5.5"/>',
        '/admin/sales': '<path d="M6 4.5h8M6 8h8M6 4.5c3.5 0 5 1.5 5 3.5S9.5 11.5 6 11.5l6 4.5"/>',
      };
      const addLink = (text: string, route: string, after?: string) => {
        if ($$<HTMLAnchorElement>(nav, 'a').some(l => l.getAttribute('data-route') === route)) return;
        const tpl = nav.querySelector('a');
        if (!tpl) return;
        // Same shape as the design's links (class "it", icon + label), without its count badge or "on" state.
        const link = tpl.cloneNode(true) as HTMLAnchorElement;
        link.classList.remove('on'); link.removeAttribute('aria-current');
        link.querySelectorAll('.ct').forEach(c => c.remove());
        const label = link.querySelector('span');
        if (label) label.textContent = text; else link.textContent = text;
        const svg = link.querySelector('svg');
        if (svg && ICONS[route]) svg.innerHTML = ICONS[route];
        link.setAttribute('href', routeHref(route));
        link.setAttribute('data-route', route);
        tid(link, `link-admin-nav-${route.split('/').pop()}`);
        // Next to a related link when given (keeps the sidebar's sections), else at the end.
        const anchor = after ? $$<HTMLAnchorElement>(nav, 'a').find(l => l.getAttribute('data-route') === after) : undefined;
        if (anchor) anchor.after(link); else nav.appendChild(link);
      };
      addLink('Sales & payments', '/admin/sales');
      addLink('Messages', '/admin/messages', '/admin/enquiries');
      addLink('Coupons', '/admin/coupons');
      addLink('Blog', '/admin/blog');
      // Clear all sample data for real users on every admin page
      clearAdminSampleData(root);
      // The added pages borrow another page's layout: move the design's "on" mark to the right link.
      const current = $$<HTMLAnchorElement>(nav, 'a').find(l => l.getAttribute('data-route') === ctx.path);
      if (current) $$<HTMLAnchorElement>(nav, 'a').forEach(l => { l.classList.toggle('on', l === current); if (l === current) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); });
    }
    if (kind === 'maker' && nav) {
      const MAKER_HREF_MAP: Record<string, string> = {
        'vendor.html':               '/maker',
        'vendor-orders.html':        '/maker/orders',
        'vendor-products.html':      '/maker/products',
        'vendor-add-product.html':   '/maker/products/new',
        'vendor-maker-page.html':    '/maker/page',
        'vendor-earnings.html':      '/maker/earnings',
        'vendor-insights.html':      '/maker/insights',
        'vendor-opportunities.html': '/maker/opportunities',
        'vendor-buzz-lab.html':      '/maker/buzz-lab',
        'vendor-settings.html':      '/maker/settings',
      };
      // Fix sidebar links
      $$<HTMLAnchorElement>(nav, 'a').forEach(a => {
        const rawHref = a.getAttribute('href') ?? '';
        const route = MAKER_HREF_MAP[rawHref];
        if (route) { a.setAttribute('href', routeHref(route)); a.setAttribute('data-route', route); }
      });
      // Fix vendor-*.html hrefs anywhere else on the page (content buttons, cards, etc.)
      $$<HTMLAnchorElement>(root, 'a').forEach(a => {
        const rawHref = a.getAttribute('href') ?? '';
        const route = MAKER_HREF_MAP[rawHref];
        if (route) { a.setAttribute('href', routeHref(route)); a.setAttribute('data-route', route); }
      });
    }
    if (aside && nav) {
      aside.setAttribute('data-bt-sidebar', kind);
      tid(aside, `sidebar-${kind}`);
      $$<HTMLAnchorElement>(nav, 'a').forEach((a, i) => tid(a, `link-sidebar-${norm(a.firstElementChild?.textContent ?? a.textContent).toLowerCase().replace(/[^a-z]+/g, '-')}-${i}`));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-bt-menu-btn', '');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'Open menu');
      tid(btn, 'button-sidebar-menu');
      btn.setAttribute('style', `display: none; align-items: center; gap: 8px; height: 44px; padding: 0 16px; border-radius: 999px; border: 1.5px solid ${kind === 'admin' ? '#71645E' : '#E8DDD1'}; background: transparent; color: inherit; font-family: ${ARVO}; font-size: 13px; cursor: pointer`);
      btn.innerHTML = `${MENU_SVG}<span>Menu</span>`;
      nav.insertAdjacentElement('beforebegin', btn);
      on(ctx, btn, 'click', () => {
        const open = aside.toggleAttribute('data-menu-open');
        btn.setAttribute('aria-expanded', String(open));
        btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      });
    }
    const ask = $(root, 'aside a[href="#ask"]');
    if (ask) { tid(ask, 'link-ask-sahayak'); ask.setAttribute('href', routeHref('/maker/sahayak')); ask.setAttribute('data-route', '/maker/sahayak'); on(ctx, ask, 'click', e => { e.preventDefault(); ctx.navigate('/maker/sahayak'); }); }
  }

  // Fix studio-*.html hrefs on any page (Studio pages use kind='none' so they aren't caught by the admin block).
  const STUDIO_HREF_MAP: Record<string, string> = {
    'studio.html': '/studio',
    'studio-brand.html': '/studio/brand',
    'studio-look-and-feel.html': '/studio/look-and-feel',
    'studio-navigation.html': '/studio/navigation',
    'studio-announcements.html': '/studio/announcements',
    'studio-pages.html': '/studio/pages',
    'studio-page-landing.html': '/studio/page/landing',
    'studio-page-home.html': '/studio/page/home',
    'studio-page-shop.html': '/studio/page/shop',
    'studio-page-product.html': '/studio/page/product',
    'studio-page-maker.html': '/studio/page/maker',
    'studio-page-makers.html': '/studio/page/makers',
    'studio-page-gifting-studio.html': '/studio/page/gifting-studio',
    'studio-page-gifting-edit.html': '/studio/page/gifting-edit',
    'studio-page-gifting-moods.html': '/studio/page/gifting-moods',
    'studio-gifting-moods.html': '/studio/gifting-moods',
    'studio-page-journal.html': '/studio/page/journal',
    'studio-stories.html': '/studio/stories',
    'studio-edits.html': '/studio/edits',
    'studio-page-buzz-lab.html': '/studio/page/buzz-lab',
    'studio-page-dsdt.html': '/studio/page/dsdt',
    'studio-page-kala.html': '/studio/page/kala',
    'studio-page-about.html': '/studio/page/about',
    'studio-page-sell.html': '/studio/page/sell',
    'studio-page-account.html': '/studio/page/account',
    'studio-page-faqs.html': '/studio/page/faqs',
    'studio-page-contact.html': '/studio/page/contact',
    'studio-page-checkout.html': '/studio/page/checkout',
    'studio-page-policies.html': '/studio/page/policies',
    'studio-bea.html': '/studio/bea',
    'studio-seo.html': '/studio/seo',
    'studio-messages.html': '/studio/messages',
    'studio-ai-writing.html': '/studio/ai-writing',
    'studio-versions.html': '/studio/versions',
  };
  $$<HTMLAnchorElement>(root, 'a').forEach(a => {
    const rawHref = a.getAttribute('href') ?? '';
    const route = STUDIO_HREF_MAP[rawHref];
    if (route) {
      a.setAttribute('href', routeHref(route));
      a.setAttribute('data-route', route);
    }
  });

  if (kind === 'store') {
    $$<HTMLAnchorElement>(root, 'a').forEach(a => {
      if (norm(a.textContent).toLowerCase() !== 'gift finder') return;
      a.textContent = a.closest('nav[aria-label="Main"]') ? 'Ask Bea' : 'Meet Bea';
      a.setAttribute('href', '#ask-bea');
      a.removeAttribute('data-route');
      a.setAttribute('data-bea-open', '');
    });
    const header = $$(root, 'header').find(h => $(h, 'nav[aria-label="Main"]'));
    if (header) {
      header.setAttribute('data-bt-header', '');
      tid(header, 'site-header');
      const nav = $(header, 'nav[aria-label="Main"]')!;
      const NAV_ROUTES: Record<string, string> = { '#finder': '/bea', '#edit': '/shop', '#makers': '/makers', '#corporate': '/corporate', '#academy': '/academy' };
      $$<HTMLAnchorElement>(nav, 'a').forEach(a => {
        const r = NAV_ROUTES[a.getAttribute('href') ?? ''];
        if (r) {
          if (r === '/bea') {
            a.textContent = 'Ask Bea';
            a.setAttribute('href', '#ask-bea');
            a.removeAttribute('data-route');
            a.setAttribute('data-bea-open', '');
          } else {
            a.setAttribute('href', routeHref(r));
            a.setAttribute('data-route', r);
          }
        }
      });
      // Bea is opened from the floating launcher; keep the primary nav focused
      // on shopping and discovery destinations.
      $$<HTMLAnchorElement>(nav, 'a').filter(a => a.hasAttribute('data-bea-open') || norm(a.textContent) === 'Ask Bea').forEach(a => a.remove());
      if (!$$<HTMLAnchorElement>(nav, 'a').some(link => norm(link.textContent) === 'Journal')) {
        const templateLink = $$<HTMLAnchorElement>(nav, 'a').find(link => link.getAttribute('data-route') === '/academy')
          ?? $$<HTMLAnchorElement>(nav, 'a').at(-1);
        if (templateLink) {
          const journalLink = templateLink.cloneNode(true) as HTMLAnchorElement;
          journalLink.textContent = 'Journal';
          journalLink.setAttribute('href', routeHref('/blog'));
          journalLink.setAttribute('data-route', '/blog');
          nav.appendChild(journalLink);
        }
      }
      $$<HTMLAnchorElement>(nav, 'a').forEach(a => tid(a, `link-nav-${norm(a.textContent).toLowerCase().replace(/[^a-z]+/g, '-')}`));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-bt-menu-btn', '');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'Open menu');
      tid(btn, 'button-mobile-menu');
      btn.setAttribute('style', 'display: none; width: 44px; height: 44px; border-radius: 50%; border: 1.5px solid #E8DDD1; background: #FFFDF9; color: #352C2B; align-items: center; justify-content: center; cursor: pointer');
      btn.innerHTML = MENU_SVG;
      nav.insertAdjacentElement('beforebegin', btn);
      on(ctx, btn, 'click', () => {
        const open = header.toggleAttribute('data-menu-open');
        btn.setAttribute('aria-expanded', String(open));
        btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      });
      on(ctx, nav, 'click', () => { header.removeAttribute('data-menu-open'); btn.setAttribute('aria-expanded', 'false'); });

      const search = $<HTMLInputElement>(header, 'input[type="search"]');
      tid(search, 'input-search');
      on(ctx, search, 'keydown', e => {
        if ((e as KeyboardEvent).key === 'Enter' && search) { e.preventDefault(); ctx.navigate(`/shop?q=${encodeURIComponent(search.value.trim())}`); }
      });
      const signIn = $$<HTMLAnchorElement>(header, 'a').find(a => norm(a.textContent) === 'Sign in');
      tid(signIn, 'link-sign-in');
      on(ctx, signIn, 'click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate('/account'); });

      const wish = $<HTMLAnchorElement>(header, 'a[aria-label^="Wishlist"]');
      const bag = $<HTMLAnchorElement>(header, 'a[aria-label^="Bag"]');
      tid(wish, 'link-wishlist'); tid(bag, 'button-bag');
      // Search with live suggestions (bug #3), just before the wishlist heart.
      const stopSearch = mountHeaderSearch(header, wish ?? signIn ?? null, to => ctx.navigate(to));
      if (stopSearch) ctx.cleanups.push(stopSearch);
      const bagBadge = bag && $(bag, 'span');
      tid(bagBadge, 'text-bag-count');
      let wishBadge: HTMLElement | null = null;
      if (wish && bagBadge) {
        wish.style.position = 'relative';
        wishBadge = bagBadge.cloneNode(false) as HTMLElement;
        tid(wishBadge, 'text-wishlist-count');
        wish.appendChild(wishBadge);
      }
      on(ctx, wish, 'click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate('/shop?wishlist=1'); });
      on(ctx, bag, 'click', e => { e.preventDefault(); e.stopPropagation(); setBagOpen(true); });
      const paint = () => {
        const s = getState(); const n = bagCount(s); const w = s.wishlist.length;
        if (bag) bag.setAttribute('aria-label', `Bag, ${n} item${n === 1 ? '' : 's'}`);
        if (bagBadge) { bagBadge.textContent = String(n); bagBadge.style.display = n ? 'flex' : 'none'; }
        if (wish) wish.setAttribute('aria-label', `Wishlist, ${w} saved`);
        if (wishBadge) { wishBadge.textContent = String(w); wishBadge.style.display = w ? 'flex' : 'none'; }
      };
      paint();
      ctx.cleanups.push(subscribe(paint));
    }

    const footer = $(root, 'footer');
    if (footer) {
      tid(footer, 'site-footer');
      const input = $<HTMLInputElement>(footer, '#fwa');
      const btn = $$<HTMLButtonElement>(footer, 'button').find(b => norm(b.textContent) === 'Count me in');
      tid(input, 'input-footer-whatsapp'); tid(btn, 'button-footer-join');
      const done = () => {
        const n = input && normalisePhone(input.value);
        if (n && getState().newsletter.includes(n) && btn) { btn.textContent = 'You’re in'; btn.disabled = true; }
      };
      done();
      on(ctx, btn, 'click', () => {
        if (!input || !btn) return;
        const n = normalisePhone(input.value);
        const row = input.parentElement!;
        if (!/^\d{10}$/.test(n)) { fieldError(row, 'Enter a 10-digit WhatsApp number.', 'error-footer-whatsapp'); return; }
        fieldError(row, null, 'error-footer-whatsapp');
        update(s => ({ ...s, newsletter: [...new Set([...s.newsletter, n])] }));
        btn.textContent = 'You’re in'; btn.disabled = true;
      });
    }
  }
}
