import { describe, expect, it } from 'vitest';
import { homeTasks, shopStrength } from '../src/demo/pages/maker-home-live';
import type { MakerOrder } from '../src/demo/pages/maker-orders-live';

const order = (o: Partial<MakerOrder>): MakerOrder => ({ id: 'o', ref: 'BT-1', status: 'new', createdAt: '2026-11-28T10:00:00Z', paymentStatus: 'paid', maker: 'Socksify',
  productName: 'Socks', productSlug: 's', productImage: null, quantity: 1, unitPricePaise: 89900, linePaise: 89900, dispatchBy: '2026-12-02', giftNote: '', hidePrices: false,
  gstBusiness: '', gstin: '', deliveryName: 'Rithin T', deliveryPhone: '', deliveryCity: '', deliveryState: '', deliveryPincode: '', deliveryAddress: '',
  carrier: '', trackingNumber: '', issueNote: '', deliveredOn: null, events: [], ...o });
const product = (p: Record<string, unknown>) => ({ id: 'p', slug: 'p', name: 'Socks', pricePaise: 89900, gstPct: 0, stock: 5, madeToOrder: false, dispatchDays: 3, material: 'Wool',
  technique: '', size: '', story: '', corporateOk: false, status: 'live', reviewNote: '', makerVerified: true, images: ['a'], costPaise: null, updatedAt: '', ...p }) as never;
const settings = (bank: boolean) => ({ pickup: { address: '12 Lane', dispatchDays: 3 }, holiday: { from: null, until: null, takeOrders: false, pausedNow: false }, payout: { accountReady: false, details: bank ? {} : null } });

describe('maker home', () => {
  it('lists late orders and requested fixes first, and leaves out refunded or delivered orders', () => {
    const tasks = homeTasks([
      order({ id: 'a', dispatchBy: '2026-12-05', giftNote: 'Happy birthday' }),
      order({ id: 'b', status: 'packed', dispatchBy: '2026-11-29' }),
      order({ id: 'c', status: 'delivered' }),
      order({ id: 'd', paymentStatus: 'refunded' }),
    ], [product({ id: 'x', status: 'changes', name: 'Gift pair', reviewNote: 'Add a photo' }), product({ id: 'y', stock: 1, name: 'Ankle socks' })],
    null, settings(true), '2026-11-30');
    expect(tasks.map(t => [t.tone, t.title])).toEqual([
      ['hot', 'Hand Rithin’s order to the courier'], ['hot', 'Fix Gift pair'],
      ['do', 'Pack Rithin’s order'], ['do', 'Only 1 Ankle socks left'],
    ]);
    expect(tasks[2]!.detail).toContain('it’s a gift');
    expect(tasks[0]!.go).toBe('/maker/orders?open=b');
  });
  it('asks for bank details and a first product when they are missing', () => {
    expect(homeTasks([], [], null, settings(false), '2026-11-30').map(t => t.title)).toEqual(['Add your bank details', 'Add your first product']);
  });
  it('counts shop strength from the real shop', () => {
    const page = { status: 'published' as const, reviewNote: '', current: { portrait: 'https://x/p.webp', story: 'x'.repeat(90), displayName: 'Puj' } };
    const s = shopStrength([product({ images: ['a', 'b', 'c'] })], page, settings(true));
    expect(s.map(x => x.ok)).toEqual([true, true, true, false, true]);
  });
});

describe('maker home reminders', () => {
  it('lists unread replies first and open opportunities, but not closed ones', () => {
    const t = homeTasks([], [product({})], null, settings(true), '2026-11-30',
      [{ id: 't1', subject: 'Changing a price', unread: 1, last: { author: 'Preeti · Baksa' } }, { id: 't2', subject: 'Old', unread: 0, last: null }],
      [{ title: 'Diwali boxes', status: 'open', expired: false, answerBy: '2026-12-04' }, { title: 'Old stall', status: 'open', expired: true, answerBy: '2026-11-01' }]);
    expect(t.map(x => x.title)).toEqual(['Preeti · Baksa replied', 'New opportunity: Diwali boxes']);
    expect(t[0]!.go).toBe('/maker/messages?thread=t1');
  });
});
