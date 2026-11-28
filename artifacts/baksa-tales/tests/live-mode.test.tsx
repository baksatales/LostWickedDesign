import { beforeEach, expect, it, vi } from 'vitest';
import { createSeedState, imgUrl, LIVE_KEY, STORAGE_KEY } from '../src/demo/store';
import { liveState, toDemoProduct, type LiveCatalog } from '../src/demo/live';

const MAKER = '20000000-0000-4000-8000-000000000020';
const PRODUCT = '20000000-0000-4000-8000-000000000030';
const catalog: LiveCatalog = {
  sample: false,
  makers: [{ id: MAKER, slug: MAKER, brand: 'Real Maker', craft: 'Block print', tagline: 'Made by hand', story: 'Our story', image: 'https://cdn.example/maker.jpg' }],
  products: [
    { id: PRODUCT, slug: 'real-stole', makerId: MAKER, name: 'Real Stole', pricePaise: 150000, image: 'https://cdn.example/stole.jpg',
      material: 'Cotton', description: 'Hand block printed', dispatchDays: 3, stock: 4, status: 'live',
      feels: ['heart', 'not-a-feel'], occasions: ['diwali'], recipients: ['parent'] },
    { id: 'orphan', slug: 'orphan', makerId: 'unknown-maker', name: 'Orphan', pricePaise: 1, image: '', material: '', description: '', dispatchDays: 1, stock: 1 },
  ],
};

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

it('replaces the sample catalogue with real products and drops sample bag lines', () => {
  const seed = createSeedState();
  const sampleId = seed.products[0]!.id;
  const s = liveState({ ...seed, bag: [{ kind: 'product', id: sampleId, qty: 1 }, { kind: 'product', id: PRODUCT, qty: 2 }], wishlist: [sampleId] }, catalog);
  expect(s.products.map(p => p.id)).toEqual([PRODUCT]);          // orphan product without a published maker is hidden
  expect(s.makers.map(m => m.brand)).toEqual(['Real Maker']);
  expect(s.bag).toEqual([{ kind: 'product', id: PRODUCT, qty: 2 }]);
  expect(s.wishlist).toEqual([]);
});

it('maps only known moods and keeps real image URLs intact', () => {
  const p = toDemoProduct(catalog.products[0]!);
  expect(p).toMatchObject({ status: 'live', feels: ['heart'], occasions: ['diwali'], recipients: ['parent'], img: 'https://cdn.example/stole.jpg' });
  expect(imgUrl(p.img)).toBe('https://cdn.example/stole.jpg');
  expect(imgUrl('t-lotuspond')).toMatch(/approved\/images\/t-lotuspond\.webp$/);
});

it('stays in sample mode unless the server reports checkout enabled and a real catalogue', async () => {
  const { initLiveMode, isLiveMode } = await import('../src/demo/live');
  const respond = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);
  expect(await initLiveMode(vi.fn(() => respond({ checkoutEnabled: false })) as unknown as typeof fetch)).toBe(false);
  expect(await initLiveMode(vi.fn((url: string) => url.includes('readiness') ? respond({ checkoutEnabled: true }) : respond({ ...catalog, sample: true })) as unknown as typeof fetch)).toBe(false);
  expect(await initLiveMode(vi.fn(() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toBe(false);
  expect(isLiveMode()).toBe(false);
});

it('switches to live mode, remembers only the live bag, and never overwrites sample data', async () => {
  const { initLiveMode, isLiveMode } = await import('../src/demo/live');
  const store = await import('../src/demo/store');
  localStorage.setItem(LIVE_KEY, JSON.stringify({ bag: [{ kind: 'product', id: PRODUCT, qty: 9 }, { kind: 'product', id: 'gone', qty: 1 }], wishlist: [PRODUCT] }));
  const fetcher = vi.fn((url: string) => Promise.resolve({ ok: true,
    json: () => Promise.resolve(url.includes('readiness') ? { checkoutEnabled: true } : catalog) } as Response));
  expect(await initLiveMode(fetcher as unknown as typeof fetch)).toBe(true);
  expect(isLiveMode()).toBe(true);
  const s = store.getState();
  expect(s.products.map(p => p.id)).toEqual([PRODUCT]);
  expect(s.bag).toEqual([{ kind: 'product', id: PRODUCT, qty: 4 }]); // capped at real stock
  expect(s.wishlist).toEqual([PRODUCT]);
  store.update(st => store.setBagQty(st, PRODUCT, 1));
  expect(JSON.parse(localStorage.getItem(LIVE_KEY)!).bag).toEqual([{ kind: 'product', id: PRODUCT, qty: 1 }]);
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
});
