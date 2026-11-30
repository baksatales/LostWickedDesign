import { expect, it } from 'vitest';
import { attentionItems } from '../src/demo/pages/admin-overview-live';
import { filterProducts, type AdminProduct } from '../src/demo/pages/admin-products-live';

const a = { listings: 2, oldestListing: new Date(Date.now() - 2 * 864e5).toISOString(), lateOrders: [{ ref: 'BT-1', product: 'Socks', maker: 'Socksify' }], problemOrders: 0, toDeliver: 0,
  applications: 1, applicationCities: ['Jaipur'], pageReviews: 0, makerMessages: 0, contactMessages: 3, briefs: 0, opportunityAnswers: 0, payoutAccounts: 1 };
it('lists what needs the team, late orders first, and leaves out what is clear', () => {
  const items = attentionItems(a);
  expect(items.map(i => i.text)).toEqual(['1 order past its dispatch date', '2 listings waiting for review', '1 vendor application', '1 maker sent bank details for payouts', '3 new messages from the Contact page']);
  expect(items[1]!.detail).toBe('Oldest is 2 days old');
  expect(attentionItems({ ...a, listings: 0, lateOrders: [], applications: 0, contactMessages: 0, payoutAccounts: 0 })).toEqual([]);
});
it('filters products by status, sold out, maker, search and low stock', () => {
  const p = (o: Partial<AdminProduct>) => ({ id: 'x', slug: 'x', name: 'Socks', status: 'live', pricePaise: 1, stock: 5, madeToOrder: false, dispatchDays: 3, feels: [], makerId: 'm1', maker: 'Socksify', makerLive: true, image: null, photos: 3, sale: 'approved', submittedAt: null, reviewNote: '', views30: 0, sold30: 0, ...o }) as AdminProduct;
  const list = [p({ id: 'a' }), p({ id: 'b', stock: 0 }), p({ id: 'c', status: 'review', makerId: 'm2', maker: 'Tathaastu', name: 'Lotus' }), p({ id: 'd', stock: 0, madeToOrder: true })];
  expect(filterProducts(list, 'soldout', '', '', false).map(x => x.id)).toEqual(['b']);
  expect(filterProducts(list, 'all', 'm2', '', false).map(x => x.id)).toEqual(['c']);
  expect(filterProducts(list, 'all', '', 'tath', false).map(x => x.id)).toEqual(['c']);
  expect(filterProducts(list, 'live', '', '', true).map(x => x.id)).toEqual(['b']);
});
