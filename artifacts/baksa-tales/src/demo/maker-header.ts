/**
 * The maker portal's top bar on real data (roadmap M.12), on every maker page:
 * search across the maker's own orders and products, a bell for unread
 * messages and orders to pack, and "See my page" to their public page. The
 * English/Hindi switch is removed until the portal is translated.
 */
import { $, $$, esc, type Nav } from './dom';
import { liveApi, supabaseClient } from './live-api';

interface Hit { label: string; detail: string; go: string }
interface Order { id: string; ref: string; status: string; paymentStatus: string; productName: string; deliveryName: string; giftNote: string }
interface Product { id: string; name: string; status: string; material: string }

const token = async () => {
  const supabase = await supabaseClient();
  const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
  return data.session?.access_token ?? '';
};
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Matching orders and products for a search. Exported for tests. */
export function searchHits(q: string, orders: Order[], products: Product[]): Hit[] {
  const n = norm(q.trim());
  if (n.length < 2) return [];
  const has = (...v: string[]) => v.some(x => norm(x).includes(n));
  const STATUS: Record<string, string> = { new: 'To pack', packed: 'Packed', dispatched: 'On its way', delivered: 'Delivered', delayed: 'Delayed', problem: 'Problem', refunded: 'Refunded' };
  const P: Record<string, string> = { live: 'Live', review: 'With the Baksa team', changes: 'Changes asked', draft: 'Draft' };
  return [
    ...orders.filter(o => has(o.ref, o.productName, o.deliveryName)).slice(0, 6)
      .map(o => ({ label: `${o.ref} · ${o.deliveryName}`, detail: `${o.productName} · ${o.paymentStatus === 'refunded' ? 'Refunded' : STATUS[o.status] ?? o.status}`, go: `/maker/orders?open=${o.id}` })),
    ...products.filter(p => has(p.name, p.material)).slice(0, 6)
      .map(p => ({ label: p.name, detail: `Product · ${P[p.status] ?? p.status}`, go: p.status === 'live' ? '/maker/products' : `/maker/products/new?id=${p.id}` })),
  ];
}

export function wireMakerHeader(root: HTMLElement, navigate: Nav) {
  const top = $<HTMLElement>(root, 'header.top');
  if (!top || top.hasAttribute('data-live')) return;
  top.setAttribute('data-live', '');
  $<HTMLElement>(top, '.lang')?.remove();
  // Growth Studio under The Buzz Lab in the sidebar (the design has no item for it).
  const navLinks = $$<HTMLAnchorElement>(root, 'aside nav a');
  const buzz = navLinks.find(a => /Buzz Lab/.test(a.textContent ?? ''));
  if (buzz && !navLinks.some(a => a.getAttribute('data-route') === '/maker/growth')) {
    const g = buzz.cloneNode(true) as HTMLAnchorElement;
    g.setAttribute('data-route', '/maker/growth'); g.href = '/maker/growth'; g.setAttribute('data-testid', 'link-nav-growth');
    const label = $$<HTMLElement>(g, 'span').find(sp => /Buzz Lab/.test(sp.textContent ?? '')); if (label) label.textContent = 'Growth Studio';
    g.querySelector('.ct')?.remove();
    const here = location.pathname.replace(/\/+$/, '') === '/maker/growth';
    g.classList.toggle('on', here); if (here) buzz.classList.remove('on');
    g.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); navigate('/maker/growth'); }, true);
    buzz.after(g);
  }
  // Bundles (script 041) under Products.
  const prods = navLinks.find(a => a.getAttribute('data-route') === '/maker/products');
  if (prods && !navLinks.some(a => a.getAttribute('data-route') === '/maker/bundles')) {
    const b = prods.cloneNode(true) as HTMLAnchorElement;
    b.setAttribute('data-route', '/maker/bundles'); b.href = '/maker/bundles'; b.setAttribute('data-testid', 'link-nav-bundles');
    const label = $$<HTMLElement>(b, 'span').find(sp => /Products/.test(sp.textContent ?? '')); if (label) label.textContent = 'Bundles';
    b.querySelector('.ct')?.remove();
    const here = location.pathname.replace(/\/+$/, '') === '/maker/bundles';
    b.classList.toggle('on', here); if (here) prods.classList.remove('on');
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); navigate('/maker/bundles'); }, true);
    prods.after(b);
  }
  // Sidebar help: Bea isn't in the portal.
  const help = $<HTMLElement>(root, 'aside .help');
  const helpText = help ? $$<HTMLElement>(help, 'div').find(d => /Ask Bea/.test(d.textContent ?? '')) : null;
  if (helpText) helpText.innerHTML = '<b style="font-weight:500">Stuck?</b> <a class="lnk" style="font-size:12.5px" data-go="/maker/messages" href="/maker/messages">Message the Baksa team</a>';
  $$<HTMLAnchorElement>(help ?? root, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); navigate(a.getAttribute('data-go')!); }));
  // Sign out (bugs #15, #28): under the help card, at the foot of the sidebar.
  if (help && !$(root, '[data-testid="button-maker-sign-out"]')) {
    const out = document.createElement('button');
    out.type = 'button'; out.setAttribute('data-testid', 'button-maker-sign-out');
    out.innerHTML = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3M13 14l4-4-4-4M17 10H8"/></svg>Sign out';
    out.style.cssText = 'display:flex;align-items:center;gap:8px;margin:10px 4px 0;padding:8px 10px;border:0;background:none;font:inherit;font-size:13px;color:#71645E;cursor:pointer;border-radius:8px';
    out.addEventListener('mouseenter', () => { out.style.background = '#F3ECE3'; }); out.addEventListener('mouseleave', () => { out.style.background = 'none'; });
    out.addEventListener('click', () => void (async () => {
      out.disabled = true; out.textContent = 'Signing out…';
      const sb = await supabaseClient();
      try { await sb?.auth.signOut(); } catch { /* the server may be unreachable */ }
      try { await sb?.auth.signOut({ scope: 'local' }); } catch { /* already gone */ }
      navigate('/maker/sign-in');
    })());
    help.after(out);
  }

  let data: { orders: Order[]; products: Product[]; unread: number; slug: string; published: boolean } | null = null;
  let loading: Promise<void> | null = null;
  const load = () => loading ??= (async () => {
    const t = await token(); if (!t) return;
    const opt = <T,>(p: Promise<T>) => p.catch(() => null);
    const [o, p, m, page] = await Promise.all([
      opt(liveApi<{ orders: Order[] }>(t, '/maker/orders')), opt(liveApi<{ products: Product[] }>(t, '/maker/products/list')),
      opt(liveApi<{ threads: { unread: number }[] }>(t, '/maker/messages')), opt(liveApi<{ maker: { slug: string; published: boolean } }>(t, '/maker/page')),
    ]);
    data = { orders: o?.orders ?? [], products: p?.products ?? [], unread: (m?.threads ?? []).reduce((s, x) => s + x.unread, 0), slug: page?.maker.slug ?? '', published: !!page?.maker.published };
  })();

  // Search.
  const box = $<HTMLElement>(top, '.search');
  if (box) {
    const ph = $<HTMLElement>(box, 'span');
    const input = document.createElement('input');
    input.type = 'search'; input.placeholder = ph?.textContent?.trim() || 'Search orders and products…';
    input.setAttribute('data-testid', 'input-maker-search'); input.setAttribute('aria-label', 'Search your orders and products');
    input.style.cssText = 'flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:13.5px;color:#352C2B';
    ph?.replaceWith(input);
    box.style.position = 'relative';
    const drop = document.createElement('div');
    drop.setAttribute('data-testid', 'maker-search-results');
    drop.style.cssText = 'position:absolute;left:0;right:0;top:calc(100% + 6px);background:#FFFDF9;border:1px solid #E8DDD1;border-radius:12px;box-shadow:0 12px 32px rgba(58,24,36,.12);padding:6px;z-index:50;display:none;max-height:420px;overflow-y:auto';
    box.appendChild(drop);
    const show = async () => {
      const q = input.value;
      if (q.trim().length < 2) { drop.style.display = 'none'; return; }
      await load();
      const hits = data ? searchHits(q, data.orders, data.products) : [];
      drop.innerHTML = hits.length ? hits.map((h, i) => `<a href="${esc(h.go)}" data-hit="${i}" style="display:block;padding:9px 12px;border-radius:8px;text-decoration:none;color:inherit"><div style="font-size:13.5px">${esc(h.label)}</div><div class="xs muted">${esc(h.detail)}</div></a>`).join('')
        : `<div class="sm muted" style="padding:10px 12px">Nothing matches “${esc(q.trim())}”.</div>`;
      drop.style.display = 'block';
      $$<HTMLAnchorElement>(drop, '[data-hit]').forEach(a => {
        a.addEventListener('mouseenter', () => { a.style.background = '#F8ECE7'; }); a.addEventListener('mouseleave', () => { a.style.background = ''; });
        a.addEventListener('mousedown', e => { e.preventDefault(); drop.style.display = 'none'; input.value = ''; navigate(hits[Number(a.getAttribute('data-hit'))]!.go); });
      });
    };
    input.addEventListener('input', () => { void show(); });
    input.addEventListener('focus', () => { void load(); if (input.value) void show(); });
    input.addEventListener('blur', () => setTimeout(() => { drop.style.display = 'none'; }, 150));
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { input.value = ''; drop.style.display = 'none'; input.blur(); }
      if (e.key === 'Enter') { const first = $<HTMLAnchorElement>(drop, '[data-hit]'); if (first) { e.preventDefault(); first.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); } }
    });
  }

  // "See my page": their public page when live, the editor until then.
  const see = $$<HTMLAnchorElement>(top, 'a.tlink').find(a => /See my page/.test(a.textContent ?? ''));
  if (see) {
    see.setAttribute('data-testid', 'link-see-my-page');
    see.addEventListener('click', async e => {
      e.preventDefault(); e.stopImmediatePropagation();
      await load();
      navigate(data?.published && data.slug ? `/makers/${data.slug}` : '/maker/page');
    }, true);
  }

  // Bell: unread messages and orders to pack.
  const bell = $<HTMLElement>(top, '.ib');
  if (bell) {
    const dot = $<HTMLElement>(bell, '.dot');
    bell.setAttribute('role', 'button'); bell.setAttribute('tabindex', '0'); bell.setAttribute('aria-label', 'What needs you');
    bell.setAttribute('data-testid', 'button-maker-bell'); bell.style.cursor = 'pointer'; bell.style.position = 'relative';
    if (dot) dot.style.display = 'none';
    const pop = document.createElement('div');
    pop.setAttribute('data-testid', 'maker-bell-list');
    pop.style.cssText = 'position:absolute;right:0;top:calc(100% + 8px);width:300px;background:#FFFDF9;border:1px solid #E8DDD1;border-radius:12px;box-shadow:0 12px 32px rgba(58,24,36,.12);padding:8px;z-index:50;display:none;text-align:left;cursor:default';
    bell.appendChild(pop);
    const items = () => {
      if (!data) return [];
      const toPack = data.orders.filter(o => o.paymentStatus === 'paid' && (o.status === 'new' || o.status === 'packed')).length;
      const changes = data.products.filter(p => p.status === 'changes').length;
      return [
        ...(data.unread ? [{ t: `${data.unread} unread message${data.unread === 1 ? '' : 's'}`, go: '/maker/messages' }] : []),
        ...(toPack ? [{ t: `${toPack} order${toPack === 1 ? '' : 's'} to pack or send`, go: '/maker/orders' }] : []),
        ...(changes ? [{ t: `${changes} product${changes === 1 ? '' : 's'} to fix`, go: '/maker/products' }] : []),
      ];
    };
    void load().then(() => { if (dot) dot.style.display = items().length ? '' : 'none'; });
    const toggle = async () => {
      if (pop.style.display === 'block') { pop.style.display = 'none'; return; }
      await load();
      const list = items();
      pop.innerHTML = list.length ? list.map((x, i) => `<a href="${esc(x.go)}" data-bell="${i}" style="display:block;padding:10px 12px;border-radius:8px;text-decoration:none;color:inherit;font-size:13.5px">${esc(x.t)} →</a>`).join('')
        : '<div class="sm muted" style="padding:10px 12px">All caught up. Nothing needs you right now.</div>';
      pop.style.display = 'block';
      $$<HTMLAnchorElement>(pop, '[data-bell]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); pop.style.display = 'none'; navigate(list[Number(a.getAttribute('data-bell'))]!.go); }));
    };
    bell.addEventListener('click', e => { if (!pop.contains(e.target as Node)) void toggle(); });
    bell.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void toggle(); } });
    const outside = (e: MouseEvent) => { if (!bell.isConnected) { document.removeEventListener('click', outside); return; } if (!bell.contains(e.target as Node)) pop.style.display = 'none'; };
    document.addEventListener('click', outside);
  }
}
