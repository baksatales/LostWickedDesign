/**
 * Live mode: when the server says real checkout is enabled, the approved
 * storefront shows the real, approved catalogue from Supabase instead of the
 * sample catalogue, and checkout takes real Razorpay payments.
 * Until then nothing here changes the sample experience.
 */
import type { DemoMaker, DemoProduct } from './catalog';
import type { GiftFeel, Occasion, Recipient } from './domain';
import { getState, setLiveCatalog, type DemoState } from './store';

export interface LiveCatalogProduct {
  id: string; slug: string; makerId: string; name: string; pricePaise: number; image: string;
  material: string; description: string; dispatchDays: number; stock: number; status?: string;
  madeToOrder?: boolean; feels?: string[]; occasions?: string[]; recipients?: string[];
}
export interface LiveCatalogMaker {
  id: string; slug: string; brand: string; craft: string; tagline: string; story: string; image: string;
  founder?: string; city?: string; bio?: string; techniques?: string[]; instagram?: string; oliveGreen?: boolean; verified?: boolean;
  category?: string | null; spotlight?: boolean; sponsored?: boolean;
}
const CATEGORIES = new Set(['home', 'textiles', 'food', 'wellness', 'jewellery']);
export interface LiveCatalog { sample: boolean; products: LiveCatalogProduct[]; makers: LiveCatalogMaker[] }

let live = false;
/** True once the live-mode check has finished, whichever way it went. */
let settled = false;
const listeners = new Set<() => void>();
export const isLiveMode = () => live;
export const isLiveSettled = () => settled;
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
  };
}
export function toDemoProduct(p: LiveCatalogProduct): DemoProduct {
  return {
    id: p.id, slug: p.slug || p.id, makerId: p.makerId, name: p.name, pricePaise: p.pricePaise, gstPct: 0,
    stock: Math.max(0, p.stock), madeToOrder: !!p.madeToOrder, dispatchDays: p.dispatchDays, status: 'live',
    feels: only<GiftFeel>(p.feels, FEELS), occasions: only<Occasion>(p.occasions, OCCASIONS), recipients: only<Recipient>(p.recipients, RECIPIENTS),
    img: p.image || 'logo-mark', material: p.material, technique: '', size: '', corp: false, story: p.description,
  };
}

/** Pure: the storefront state with the real catalogue in place of the sample one.
 * Bag and wishlist keep only items that exist in the real catalogue. */
export function liveState(s: DemoState, catalog: LiveCatalog): DemoState {
  const makers = catalog.makers.map(toDemoMaker);
  const makerIds = new Set(makers.map(m => m.id));
  const products = catalog.products.filter(p => makerIds.has(p.makerId) && (p.status ?? 'live') === 'live').map(toDemoProduct);
  const ids = new Set(products.map(p => p.id));
  return {
    ...s, makers, products,
    bag: s.bag.filter(l => l.kind === 'product' && ids.has(l.id)),
    wishlist: s.wishlist.filter(id => ids.has(id)),
  };
}

/** Switch to live mode if, and only if, the server reports checkout enabled and
 * serves a real (non-sample) catalogue. Any failure leaves sample mode intact. */
export async function initLiveMode(fetcher: typeof fetch = fetch): Promise<boolean> {
  const done = (result: boolean) => { if (!settled) { settled = true; listeners.forEach(l => l()); } return result; };
  try {
    const readiness = await fetcher('/api/sales/readiness', { cache: 'no-store' });
    if (!readiness.ok || (await readiness.json() as { checkoutEnabled?: boolean }).checkoutEnabled !== true) return done(false);
    const response = await fetcher('/api/catalog', { cache: 'no-store' });
    if (!response.ok) return done(false);
    const catalog = await response.json() as LiveCatalog;
    if (catalog.sample !== false || !Array.isArray(catalog.products) || !Array.isArray(catalog.makers)) return done(false);
    live = true;
    setLiveCatalog(liveState(getState(), catalog));
    settled = true;
    listeners.forEach(l => l());
    return true;
  } catch {
    return done(false);
  }
}
