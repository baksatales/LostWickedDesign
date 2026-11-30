import { expect, it } from 'vitest';
import { searchHits } from '../src/demo/maker-header';

it('finds orders by number or buyer, and products by name, ignoring case and accents', () => {
  const orders = [{ id: 'o1', ref: 'BT-261129-AA11BB', status: 'new', paymentStatus: 'paid', productName: 'Puj Socksify 001', deliveryName: 'Rithin T', giftNote: '' }];
  const products = [{ id: 'p1', name: 'Kalā wool socks', status: 'changes', material: 'Merino' }];
  expect(searchHits('aa11', orders, products)).toEqual([{ label: 'BT-261129-AA11BB · Rithin T', detail: 'Puj Socksify 001 · To pack', go: '/maker/orders?open=o1' }]);
  expect(searchHits('rithin', orders, products)).toHaveLength(1);
  expect(searchHits('kala', orders, products)).toEqual([{ label: 'Kalā wool socks', detail: 'Product · Changes asked', go: '/maker/products/new?id=p1' }]);
  expect(searchHits('s', orders, products)).toEqual([]); // too short
});
