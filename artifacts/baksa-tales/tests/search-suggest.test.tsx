import { describe, expect, it } from 'vitest';
import { suggest } from '../src/demo/search-suggest';

const c = { sample: false, makers: [{ id: 'm', slug: 'socksify', brand: 'Socksify', craft: 'Hand-knit socks', tagline: '', story: '', image: '' }],
  products: [
    { id: 'a', slug: 'puj', makerId: 'm', name: 'Puj Woollen Socks', pricePaise: 89900, image: '', material: 'Merino wool', description: '', dispatchDays: 3, stock: 2, status: 'live' },
    { id: 'b', slug: 'mug', makerId: 'm', name: 'Clay Mug', pricePaise: 49900, image: '', material: 'Terracotta', description: 'Hand-thrown', dispatchDays: 3, stock: 2, status: 'live' },
    { id: 'c', slug: 'draft', makerId: 'm', name: 'Woollen draft', pricePaise: 100, image: '', material: '', description: '', dispatchDays: 3, stock: 2, status: 'review' },
  ] };

describe('search suggestions', () => {
  it('matches names first, then makers and materials, and only live products', () => {
    const hits = suggest(c, 'wool');
    expect(hits.filter(h => h.kind === 'product').map(h => h.label)).toEqual(['Puj Woollen Socks']);
    expect(hits.at(-1)).toMatchObject({ kind: 'all', to: '/search?q=wool' });
    expect(suggest(c, 'terracotta').map(h => h.label)).toContain('Clay Mug');
    expect(suggest(c, 'sock').some(h => h.kind === 'maker')).toBe(true);
  });
  it('needs every word to match and ignores case and accents', () => {
    expect(suggest(c, 'CLAY wool').filter(h => h.kind === 'product')).toEqual([]);
    expect(suggest(c, 'Clây').filter(h => h.kind === 'product').map(h => h.label)).toEqual(['Clay Mug']);
    expect(suggest(c, '   ')).toEqual([]);
  });
});
