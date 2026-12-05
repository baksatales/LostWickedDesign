/**
 * Live mode: when the server says real checkout is enabled, the approved
 * storefront shows the real, approved catalogue from Supabase instead of the
 * sample catalogue, and checkout takes real Razorpay payments.
 * Until then nothing here changes the sample experience.
 */
import type { DemoMaker, DemoProduct } from './catalog';
import type { GiftFeel, Occasion, Recipient } from './domain';
import { getState, setLiveCatalog, setOrdersPaused, type DemoState, type LiveBundle } from './store';

export interface LiveCatalogProduct {
  id: string; slug: string; makerId: string; name: string; pricePaise: number; image: string;
  material: string; description: string; dispatchDays: number; stock: number; status?: string;
  madeToOrder?: boolean; feels?: string[]; occasions?: string[]; recipients?: string[];
  images?: string[]; technique?: string; size?: string;
}
export interface LiveCatalogMaker {
  id: string; slug: string; brand: string; craft: string; tagline: string; story: string; image: string;
  founder?: string; city?: string; bio?: string; techniques?: string[]; instagram?: string; oliveGreen?: boolean; verified?: boolean;
  category?: string | null; spotlight?: boolean; sponsored?: boolean; startedYear?: number | null; workshopImages?: string[];
  away?: { until: string; message: string; takeOrders: boolean } | null;
}
const CATEGORIES = new Set(['home', 'textiles', 'food', 'wellness', 'jewellery']);
export interface LiveCatalog { sample: boolean; products: LiveCatalogProduct[]; makers: LiveCatalogMaker[] }

let live = false;
/** True once the live-mode check has finished, whichever way it went. */
let settled = false;
/** True when the server didn't answer the live-mode check (down, restarting or too slow). */
let unreachable = false;
const listeners = new Set<() => void>();
export const isLiveMode = () => live;
let ordersOpen = false;
/** Checkout is open (live mode). False while the shop is live with orders paused. */
export const areOrdersOpen = () => live && ordersOpen;
export const isLiveSettled = () => settled;
export const isLiveUnreachable = () => unreachable;
export function subscribeLive(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

const FEELS = new Set(['heart', 'showstopper', 'soother', 'thoughtful', 'explorer']);
const OCCASIONS = new Set(['diwali', 'wedding', 'birthday', 'thanks', 'housewarming', 'justbecause']);
const RECIPIENTS = new Set(['parent', 'partner', 'friend', 'colleague', 'self']);
const only = <T extends string>(values: string[] | undefined, allowed: Set<string>) => (values ?? []).filter(v => allowed.has(v)) as T[];

export function toDemoMaker(m: LiveCatalogMaker): DemoMaker {
  return {
    id: m.id, slug: m.slug || m.id, brand: m.brand, img: m.image || 'logo-mark', craft: m.craft, tagline: m.tagline,
    bio: m.bio || m.story, story: m.story, gstRegistered: true, state: null, trusted: !!m.verified, approvedCount: 0, published: true,
    founder: m.founder ?? '', city: m.city ?? '', techniques: Array.isArray(m.techniques) ? m.techniques : [], instagram: m.instagram ?? '',
    oliveGreen: !!m.oliveGreen, category: m.category && CATEGORIES.has(m.category) ? m.category as DemoMaker['category'] : null,
    spotlight: !!m.spotlight, sponsored: !!m.spotlight && !!m.sponsored,
    startedYear: typeof m.startedYear === 'number' ? m.startedYear : null, workshopImages: Array.isArray(m.workshopImages) ? m.workshopImages : [],
    away: m.away && typeof m.away.until === 'string' ? { until: m.away.until, message: m.away.message ?? '', takeOrders: !!m.away.takeOrders } : null,
  };
}
export function toDemoProduct(p: LiveCatalogProduct): DemoProduct {
  return {
    id: p.id, slug: p.slug || p.id, makerId: p.makerId, name: p.name, pricePaise: p.pricePaise, gstPct: 0,
    stock: Math.max(0, p.stock), madeToOrder: !!p.madeToOrder, dispatchDays: p.dispatchDays, status: 'live',
    feels: only<GiftFeel>(p.feels, FEELS), occasions: only<Occasion>(p.occasions, OCCASIONS), recipients: only<Recipient>(p.recipients, RECIPIENTS),
    img: p.image || 'logo-mark', material: p.material, technique: p.technique ?? '', size: p.size ?? '', corp: false, story: p.description,
    images: Array.isArray(p.images) && p.images.length ? p.images : p.image ? [p.image] : [],
  };
}

/** Pure: the storefront state with the real catalogue in place of the sample one.
 * Bag and wishlist keep only items that exist in the real catalogue. */
export function liveState(s: DemoState, catalog: LiveCatalog, bundles: LiveBundle[] = []): DemoState {
  const makers = catalog.makers.map(toDemoMaker);
  const makerIds = new Set(makers.map(m => m.id));
  const products = catalog.products.filter(p => makerIds.has(p.makerId) && (p.status ?? 'live') === 'live').map(toDemoProduct);
  const ids = new Set(products.map(p => p.id));
  // A bundle shows only while every piece in it is in the live catalogue.
  const liveBundles = bundles.filter(b => makerIds.has(b.makerId) && b.items.length >= 2 && b.items.every(i => ids.has(i.productId)));
  const bundleIds = new Set(liveBundles.map(b => b.id));
  return {
    ...s, makers, products, bundles: liveBundles,
    bag: s.bag.filter(l => (l.kind === 'product' && ids.has(l.id)) || (l.kind === 'bundle' && bundleIds.has(l.id))),
    wishlist: s.wishlist.filter(id => ids.has(id)),
  };
}

/** Switch to live mode if, and only if, the server reports checkout enabled and
 * serves a real (non-sample) catalogue. Any failure leaves sample mode intact. */
export async function initLiveMode(fetcher: typeof fetch = fetch, timeoutMs = 10_000): Promise<boolean> {
  const done = (result: boolean) => { if (!settled) { settled = true; listeners.forEach(l => l()); } return result; };
  // A server that never answers must not leave pages waiting: give each request a time limit.
  const get = (url: string) => {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = setTimeout(() => ctl?.abort(), timeoutMs);
    return fetcher(url, { cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}) }).finally(() => clearTimeout(t));
  };
  try {
    const readiness = await get('/api/sales/readiness');
    if (readiness.status >= 500) { unreachable = true; return done(false); }
    if (!readiness.ok) return done(false);
    const ready = await readiness.json() as { checkoutEnabled?: boolean; catalogLive?: boolean };
    // Real shop when checkout is open, or when the database is ready and orders are paused (launch before payments).
    if (ready.checkoutEnabled !== true && ready.catalogLive !== true) return done(false);
    ordersOpen = ready.checkoutEnabled === true;
    setOrdersPaused(!ordersOpen);
    const response = await get('/api/catalog');
    if (response.status >= 500) { unreachable = true; return done(false); }
    if (!response.ok) return done(false);
    const catalog = await response.json() as LiveCatalog;
    if (catalog.sample !== false || !Array.isArray(catalog.products) || !Array.isArray(catalog.makers)) return done(false);
    // Bundles (script 041) are optional: the shop works without them.
    const bundles = await get('/api/bundles').then(r => r.ok ? r.json() as Promise<{ bundles?: LiveBundle[] }> : null).then(d => Array.isArray(d?.bundles) ? d!.bundles : [], () => []);
    live = true;
    setLiveCatalog(liveState(getState(), catalog, bundles));
    settled = true;
    listeners.forEach(l => l());
    return true;
  } catch {
    unreachable = true; // network error or time limit
    return done(false);
  }
}
