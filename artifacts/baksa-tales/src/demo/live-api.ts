/**
 * Live checkout API client: real sign-in (Supabase), saved addresses, server
 * quote, checkout start, Razorpay verification. Totals always come from the
 * server; the browser never sends or decides prices or payment status.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface LiveAddress { id: string; fullName: string; phone: string; house: string; road: string; pincode: string; city: string; state: string; isDefault: boolean }
export interface LiveQuote { itemsPaise: number; shippingPaise: number; totalPaise: number; lines: { productId: string; name: string; quantity: number; amountPaise: number }[] }
export interface LiveCheckoutStart { checkoutId: string; razorpayOrderId: string; amountPaise: number; currency: 'INR'; keyId: string; expiresAt: string }
export interface LivePaymentState { checkoutId: string; paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded' | 'refund_pending'; message: string; orderRefs?: string[] }

/**
 * Exactly one Supabase client per project for the whole site. Several clients share
 * the saved sign-in and race each other to renew it when it expires (about hourly),
 * which can leave a page waiting forever: every part of the site must use this.
 */
const shared = new Map<string, SupabaseClient>();
export function sharedSupabase(url: string, anonKey: string): SupabaseClient {
  const id = `${url}|${anonKey}`;
  let c = shared.get(id);
  if (!c) { c = createClient(url, anonKey); shared.set(id, c); }
  return c;
}
let client: Promise<SupabaseClient | null> | null = null;
/** The shared Supabase client, configured from the server's public runtime settings. */
export function supabaseClient(fetcher: typeof fetch = fetch): Promise<SupabaseClient | null> {
  client ??= fetcher('/api/runtime', { cache: 'no-store' })
    .then(r => r.ok ? r.json() as Promise<{ auth?: boolean; supabaseUrl?: string; supabaseAnonKey?: string }> : null)
    .then(rt => rt?.auth && rt.supabaseUrl && rt.supabaseAnonKey ? sharedSupabase(rt.supabaseUrl, rt.supabaseAnonKey) : null)
    .catch(() => null);
  return client;
}

export class LiveApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function liveApi<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}, fetcher: typeof fetch = fetch): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(`/api${path}`, {
      method: init.method ?? 'GET', cache: 'no-store',
      headers: { authorization: `Bearer ${token}`, ...(init.body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new LiveApiError(0, 'We could not reach Baksa Tales. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new LiveApiError(response.status, data.error || 'Something went wrong. Please try again.');
  return data;
}

/** One idempotency key per exact bag + address + note, reused on retry so a
 * double click or refresh never reserves stock twice. */
export function checkoutKey(digest: string, storage: Storage = sessionStorage): string {
  const KEY = 'baksa-live-checkout-key';
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null') as { digest?: string; key?: string } | null;
    if (saved?.digest === digest && saved.key) return saved.key;
  } catch { /* fall through to a new key */ }
  const key = crypto.randomUUID();
  try { storage.setItem(KEY, JSON.stringify({ digest, key })); } catch { /* still usable once */ }
  return key;
}
export function clearCheckoutKey(storage: Storage = sessionStorage) {
  try { storage.removeItem('baksa-live-checkout-key'); } catch { /* ignore */ }
}

type RazorpayInstance = { open(): void; on(event: 'payment.failed', cb: (response: { error?: { description?: string } }) => void): void };
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;
let razorpayScript: Promise<RazorpayCtor> | null = null;
/** Loads Razorpay Standard Checkout once, from Razorpay's own domain. */
export function loadRazorpay(): Promise<RazorpayCtor> {
  const existing = (window as unknown as { Razorpay?: RazorpayCtor }).Razorpay;
  if (existing) return Promise.resolve(existing);
  razorpayScript ??= new Promise<RazorpayCtor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      const ctor = (window as unknown as { Razorpay?: RazorpayCtor }).Razorpay;
      if (ctor) resolve(ctor); else reject(new Error('Razorpay did not load.'));
    };
    script.onerror = () => { razorpayScript = null; reject(new Error('The payment window could not be loaded. Check your connection and try again.')); };
    document.head.appendChild(script);
  });
  return razorpayScript;
}

export interface OpenPaymentOptions {
  start: LiveCheckoutStart; email: string; name: string; phone: string;
  /** The shopper's chosen way to pay: Razorpay opens on it (they can still switch). */
  method?: 'upi' | 'card' | 'netbanking' | 'wallet';
  onSuccess: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
  onDismiss: () => void; onFailed: (message: string) => void;
}
/** Opens the Razorpay popup for a server-created order. UPI, cards, netbanking
 * and wallets are offered; EMI and pay-later options are hidden. */
export async function openPayment(o: OpenPaymentOptions): Promise<void> {
  const Razorpay = await loadRazorpay();
  const rzp = new Razorpay({
    key: o.start.keyId, order_id: o.start.razorpayOrderId, amount: o.start.amountPaise, currency: o.start.currency,
    name: 'Baksa Tales', description: 'Handmade gifts from independent Indian makers',
    prefill: { email: o.email, contact: o.phone, name: o.name, ...(o.method ? { method: o.method } : {}) },
    notes: { checkout_id: o.start.checkoutId },
    theme: { color: '#752F43' },
    config: { display: { hide: [{ method: 'emi' }, { method: 'cardless_emi' }, { method: 'paylater' }], preferences: { show_default_blocks: true } } },
    retry: { enabled: true },
    modal: { ondismiss: o.onDismiss, confirm_close: true },
    handler: o.onSuccess,
  });
  rzp.on('payment.failed', r => o.onFailed(r.error?.description || 'The payment did not go through. You have not been charged.'));
  rzp.open();
}
