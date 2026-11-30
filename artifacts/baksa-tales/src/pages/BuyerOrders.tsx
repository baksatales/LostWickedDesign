/**
 * The buyer's "My orders" (roadmap 2.10, script 028). Each paid purchase with
 * its pieces: maker, a simple progress line (placed, packed, on its way,
 * delivered), courier and tracking number, and the gift note they wrote.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'wouter';
import type { SupabaseClient } from '@supabase/supabase-js';
import { liveApi } from '../demo/live-api';
import { whatsappUrl } from '../demo/contact';
import { money } from './storefront-shared';

export interface BuyerItem {
  ref: string; status: string; productName: string; productSlug: string; productImage: string | null; maker: string; quantity: number; amountPaise: number;
  dispatchBy: string; carrier: string; trackingNumber: string; deliveredOn: string | null; events: { status: string; at: string }[];
}
export interface BuyerPurchase {
  id: string; placedAt: string; paymentStatus: 'paid' | 'refunded'; itemsPaise: number; shippingPaise: number; totalPaise: number;
  giftNote: string; hidePrices: boolean; gstBusiness: string; deliveryName: string; deliveryCity: string; deliveryPincode: string; items: BuyerItem[];
}

const STEPS = ['Ordered', 'Packed', 'On its way', 'Delivered'];
const date = (d: string, year = false) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
/** Where a piece is, in the buyer's words. Exported for tests. */
export function itemProgress(i: BuyerItem, refunded: boolean): { step: number; text: string; tone: 'ok' | 'wait' | 'hot' | 'off' } {
  const when = (s: string) => i.events.find(e => e.status === s)?.at;
  if (refunded || i.status === 'refunded') return { step: -1, text: 'Refunded', tone: 'off' };
  switch (i.status) {
    case 'delivered': return { step: 3, text: `Delivered${i.deliveredOn ? ` on ${date(i.deliveredOn)}` : ''}`, tone: 'ok' };
    case 'dispatched': return { step: 2, text: `On its way${when('dispatched') ? ` since ${date(when('dispatched')!)}` : ''}`, tone: 'wait' };
    case 'delayed': return { step: 2, text: 'Running a little late', tone: 'hot' };
    case 'problem': return { step: 1, text: 'We’re looking into a problem with this one', tone: 'hot' };
    case 'packed': return { step: 1, text: `Packed · leaves by ${date(i.dispatchBy)}`, tone: 'wait' };
    default: return { step: 0, text: `Being made ready · leaves by ${date(i.dispatchBy)}`, tone: 'wait' };
  }
}
const TONE = { ok: { background: '#E4ECE5', color: '#2C4640' }, wait: { background: '#F3EBDD', color: '#6B5432' }, hot: { background: '#F6E1E1', color: '#8A2F2F' }, off: { background: '#EEE8E0', color: '#6F6660' } };

function Item({ i, refunded, hidePrices }: { i: BuyerItem; refunded: boolean; hidePrices: boolean }) {
  const p = itemProgress(i, refunded);
  return (
    <div data-testid={`buyer-item-${i.ref}`} style={{ display: 'grid', gridTemplateColumns: '64px 1fr', gap: 14, padding: '14px 0', borderTop: '1px solid var(--bk-line)' }}>
      <Link href={`/product/${i.productSlug}`} style={{ width: 64, height: 64, borderRadius: 10, overflow: 'hidden', background: '#EEE3D4', display: 'block' }}>
        {i.productImage && <img src={i.productImage} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
      </Link>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div><Link href={`/product/${i.productSlug}`} style={{ fontWeight: 500, textDecoration: 'none', color: 'inherit' }}>{i.productName}{i.quantity > 1 ? ` × ${i.quantity}` : ''}</Link>
            <div style={{ fontSize: 13, color: 'var(--bk-muted)' }}>by {i.maker} · {i.ref}</div></div>
          {!hidePrices && <div style={{ fontSize: 14 }}>{money(i.amountPaise)}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
          <span data-testid={`text-item-status-${i.ref}`} style={{ ...TONE[p.tone], fontSize: 12, padding: '4px 10px', borderRadius: 99 }}>{p.text}</span>
          {p.step >= 0 && <span aria-hidden style={{ display: 'flex', gap: 4 }}>{STEPS.map((s, k) => <i key={s} title={s} style={{ width: 22, height: 4, borderRadius: 2, background: k <= p.step ? '#2C4640' : '#DDD3C4' }} />)}</span>}
        </div>
        {i.trackingNumber && !refunded && (
          <div style={{ fontSize: 13, marginTop: 8 }}>
            {i.carrier || 'Courier'} · tracking <b style={{ fontWeight: 500, userSelect: 'all' }}>{i.trackingNumber}</b>{' · '}
            <a href={`https://www.google.com/search?q=${encodeURIComponent(`${i.carrier} tracking ${i.trackingNumber}`)}`} target="_blank" rel="noopener noreferrer">Track with the courier</a>
          </div>
        )}
      </div>
    </div>
  );
}

function Purchase({ o }: { o: BuyerPurchase }) {
  const refunded = o.paymentStatus === 'refunded';
  return (
    <article className="bk-panel" data-testid={`buyer-order-${o.id}`} style={{ margin: '0 0 16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 6 }}>
        <div><strong style={{ fontSize: 16 }}>Ordered {date(o.placedAt, true)}</strong>
          <div style={{ fontSize: 13, color: 'var(--bk-muted)' }}>To {o.deliveryName}{o.deliveryCity ? `, ${o.deliveryCity}` : ''}{o.deliveryPincode ? ` ${o.deliveryPincode}` : ''}</div></div>
        <div style={{ textAlign: 'right' }}><strong data-testid={`text-order-total-${o.id}`}>{money(o.totalPaise)}</strong>
          <div style={{ fontSize: 13, color: 'var(--bk-muted)' }}>{refunded ? 'Refunded to you' : o.shippingPaise ? `incl. ${money(o.shippingPaise)} delivery` : 'free delivery'}</div></div>
      </div>
      {o.giftNote && <p style={{ fontSize: 13.5, fontStyle: 'italic', margin: '6px 0 10px', padding: '10px 12px', background: 'rgba(255,255,255,.55)', borderRadius: 8 }}>Your gift note: “{o.giftNote}”{o.hidePrices ? ' · prices hidden on the packing slip' : ''}</p>}
      {o.items.map(i => <Item key={i.ref} i={i} refunded={refunded} hidePrices={false} />)}
      {o.items.length > 1 && !refunded && <p style={{ fontSize: 12.5, color: 'var(--bk-muted)', margin: '8px 0 0' }}>Each maker sends their own piece, so they may arrive on different days.</p>}
    </article>
  );
}

export default function BuyerOrders({ supabase, limit }: { supabase: SupabaseClient | null; limit?: number }) {
  const [orders, setOrders] = useState<BuyerPurchase[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError(''); setOrders(null);
    try {
      const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
      if (!token) { setError('Sign in to see your orders.'); return; }
      setOrders((await liveApi<{ orders: BuyerPurchase[] }>(token, '/account/orders')).orders);
    } catch (e) { setError(e instanceof Error ? e.message : 'Your orders could not be loaded.'); }
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);

  const shown = orders && limit ? orders.slice(0, limit) : orders;
  return (
    <section data-testid="buyer-orders" style={{ marginTop: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <h2 style={{ margin: '0 0 12px' }}>Your orders</h2>
        {limit && orders && orders.length > limit && <Link href="/account/orders">See all {orders.length}</Link>}
      </div>
      {error ? <><p className="bk-errorbox" data-testid="text-buyer-orders-error">{error}</p><button className="bk-btn secondary" onClick={() => void load()}>Try again</button></>
        : !shown ? <div className="bk-skeleton" />
        : !shown.length ? <div className="bk-panel" data-testid="text-buyer-orders-empty"><strong>No orders yet.</strong><p style={{ margin: '6px 0 12px' }}>When you buy something, you’ll see where it is here, piece by piece.</p><Link className="bk-btn secondary" href="/shop">Browse the shop</Link></div>
        : shown.map(o => <Purchase key={o.id} o={o} />)}
      {shown && shown.length > 0 && <p style={{ fontSize: 13, color: 'var(--bk-muted)' }}>Something not right? <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a> with the order number.</p>}
    </section>
  );
}
