import { describe, expect, it } from 'vitest';
import { alsoLove, boughtTogether, pairsWith } from '../src/demo/recommend';
import type { DemoProduct } from '../src/demo/catalog';

const mk = (id: string, o: Partial<DemoProduct> = {}) => ({ id, slug: id, makerId: 'm1', name: id, pricePaise: 100000, stock: 3, madeToOrder: false, status: 'live',
  feels: [], occasions: [], recipients: [], gstPct: 0, dispatchDays: 3, img: '', material: '', technique: '', size: '', corp: false, ...o }) as DemoProduct;
const p = mk('p', { feels: ['heart'], occasions: ['birthday'], recipients: ['parent'] });

describe('product suggestions', () => {
  it('puts the closest match first and leaves out sold-out and unpublished pieces', () => {
    const all = [p, mk('far', { makerId: 'm2', pricePaise: 900000 }), mk('close', { makerId: 'm2', feels: ['heart'], occasions: ['birthday'] }),
      mk('sold', { feels: ['heart'], occasions: ['birthday'], stock: 0 }), mk('hidden', { makerId: 'gone', feels: ['heart'] }), mk('same', {})];
    expect(alsoLove(p, all, 4, id => id !== 'gone').map(x => x.id)).toEqual(['close', 'same', 'far']);
  });
  it('pairs only cheaper or equal pieces for the same occasion or person', () => {
    const all = [p, mk('pricey', { occasions: ['birthday'], pricePaise: 200000 }), mk('card', { occasions: ['birthday'], pricePaise: 20000 }), mk('unrelated', { pricePaise: 20000 })];
    expect(pairsWith(p, all).map(x => x.id)).toEqual(['card']);
  });
  it('keeps the server order for real purchases and drops pieces no longer on sale', () => {
    const all = [p, mk('a'), mk('b', { status: 'draft' as DemoProduct['status'] }), mk('c')];
    expect(boughtTogether(['c', 'b', 'a', 'zzz'], all).map(x => x.id)).toEqual(['c', 'a']);
  });
});
