import { expect, it } from 'vitest';
import { health, tips, type Insights } from '../src/demo/pages/maker-insights-live';

const p = (o: Record<string, unknown>) => ({ id: 'p', name: 'Socks', status: 'live', pricePaise: 100000, views: 0, bagAdds: 0, sold: 0, costPaise: 50000, receivePaise: 80000, keepPaise: 30000, ...o });
it('rates each product by what the maker keeps', () => {
  expect(health(p({}))).toMatchObject({ label: 'Healthy' });
  expect(health(p({ keepPaise: 10000 }))).toMatchObject({ label: 'Thin margin' });
  expect(health(p({ keepPaise: -3800 }))).toMatchObject({ label: 'Losing money' });
  expect(health(p({ keepPaise: null }))).toMatchObject({ label: 'Cost not entered' });
});
it('gives plain tips only when the numbers support them', () => {
  const d = { products: [p({ name: 'Urli', keepPaise: -3800 }), p({ name: 'Mug', views: 40 }), p({ name: 'Socks', sold: 5 })], orders: 5, giftOrders: 2 } as unknown as Insights;
  expect(tips(d).map(t => t.title)).toEqual(['Urli loses ₹38 a sale.', '40 people looked at Mug, none bought yet.', 'Socks is your best seller.']);
  expect(tips({ products: [p({})], orders: 0, giftOrders: 0 } as unknown as Insights)).toEqual([]);
});
