import { describe, expect, it } from 'vitest';
import { itemProgress, type BuyerItem } from '../src/pages/BuyerOrders';

const item = (o: Partial<BuyerItem>): BuyerItem => ({ ref: 'BT-1', status: 'new', productName: 'Socks', productSlug: 's', productImage: null, maker: 'Socksify', quantity: 1, amountPaise: 89900,
  dispatchBy: '2026-12-03', carrier: '', trackingNumber: '', deliveredOn: null, events: [], ...o });

describe('buyer order progress', () => {
  it('describes each step in plain words', () => {
    expect(itemProgress(item({}), false)).toMatchObject({ step: 0, text: 'Being made ready · leaves by 3 Dec' });
    expect(itemProgress(item({ status: 'dispatched', events: [{ status: 'dispatched', at: '2026-12-01T09:00:00Z' }] }), false)).toMatchObject({ step: 2, text: 'On its way since 1 Dec' });
    expect(itemProgress(item({ status: 'delivered', deliveredOn: '2026-12-04' }), false)).toMatchObject({ step: 3, tone: 'ok' });
    expect(itemProgress(item({ status: 'problem' }), false).tone).toBe('hot');
  });
  it('shows a refunded purchase as refunded whatever the piece status', () => {
    expect(itemProgress(item({ status: 'dispatched' }), true)).toMatchObject({ step: -1, text: 'Refunded' });
  });
});
