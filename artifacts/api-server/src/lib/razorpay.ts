import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Minimal Razorpay client: orders, payments, capture, refunds and signature checks.
 * Secrets come only from server environment variables and are never sent to browsers;
 * only the public key id is returned to the checkout page.
 */
const API = "https://api.razorpay.com/v1";

export type RazorpayConfig = { keyId: string; keySecret: string; webhookSecret: string; mode: "test" | "live" };

export class RazorpayError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** Null unless all three values are present and valid. Live keys are refused
 * outside an explicit production environment, so staging can never take real money. */
export function razorpayConfig(): RazorpayConfig | null {
  const keyId = (process.env["RAZORPAY_KEY_ID"] ?? "").trim();
  const keySecret = (process.env["RAZORPAY_KEY_SECRET"] ?? "").trim();
  const webhookSecret = (process.env["RAZORPAY_WEBHOOK_SECRET"] ?? "").trim();
  const match = /^rzp_(test|live)_[A-Za-z0-9]{8,32}$/.exec(keyId);
  if (!match || keySecret.length < 8 || webhookSecret.length < 8) return null;
  const mode = match[1] as "test" | "live";
  if (mode === "live" && process.env["BAKSA_SALES_ENVIRONMENT"] !== "production") return null;
  return { keyId, keySecret, webhookSecret, mode };
}

function sameHex(expectedHex: string, given: unknown): boolean {
  if (typeof given !== "string" || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const a = Buffer.from(expectedHex, "hex"), b = Buffer.from(given.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checkout callback: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export function verifyCheckoutSignature(cfg: RazorpayConfig, orderId: string, paymentId: string, signature: unknown): boolean {
  return sameHex(createHmac("sha256", cfg.keySecret).update(`${orderId}|${paymentId}`).digest("hex"), signature);
}

/** Webhook: HMAC-SHA256 of the exact raw request body with the webhook secret. */
export function verifyWebhookSignature(cfg: RazorpayConfig, rawBody: Buffer, signature: unknown): boolean {
  return sameHex(createHmac("sha256", cfg.webhookSecret).update(rawBody).digest("hex"), signature);
}

async function call<T>(cfg: RazorpayConfig, method: "GET" | "POST" | "PATCH", path: string,
  body?: Record<string, unknown>, extraHeaders: Record<string, string> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers: {
        authorization: "Basic " + Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64"),
        "content-type": "application/json",
        ...extraHeaders,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new RazorpayError(504, "NETWORK", "Razorpay could not be reached.");
  }
  const data = await response.json().catch(() => null) as { error?: { code?: string; description?: string } } | null;
  if (!response.ok) {
    throw new RazorpayError(response.status, data?.error?.code ?? "UNKNOWN", data?.error?.description ?? "Razorpay rejected the request.");
  }
  return data as T;
}

export type RazorpayOrder = { id: string; amount: number; currency: string; status: string };
export type RazorpayPayment = {
  id: string; order_id: string | null; amount: number; currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed"; method?: string;
};
export type RazorpayRefund = { id: string; payment_id: string; amount: number; status: string };

export const createOrder = (cfg: RazorpayConfig, amountPaise: number, receipt: string, notes: Record<string, string>) =>
  call<RazorpayOrder>(cfg, "POST", "/orders", { amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), notes });

export const fetchPayment = (cfg: RazorpayConfig, paymentId: string) =>
  call<RazorpayPayment>(cfg, "GET", `/payments/${encodeURIComponent(paymentId)}`);

export const capturePayment = (cfg: RazorpayConfig, paymentId: string, amountPaise: number) =>
  call<RazorpayPayment>(cfg, "POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: "INR" });

/** Full refund, safe to retry: the same idempotency key never creates a second refund. */
export const refundPayment = (cfg: RazorpayConfig, paymentId: string, idempotencyKey: string, notes: Record<string, string>) =>
  call<RazorpayRefund>(cfg, "POST", `/payments/${encodeURIComponent(paymentId)}/refund`,
    { speed: "normal", notes }, { "X-Refund-Idempotency": idempotencyKey });

export const PAYMENT_ID = /^pay_[A-Za-z0-9]{6,40}$/;
export const ORDER_ID = /^order_[A-Za-z0-9]{6,40}$/;

// ---------- Route (split payouts to makers' linked accounts) ----------
/** Route calls are made only when Razorpay has activated Route on the account
 * and the owner has switched it on with RAZORPAY_ROUTE_ENABLED=true. */
export function routeEnabled(): boolean {
  return (process.env["RAZORPAY_ROUTE_ENABLED"] ?? "").trim().toLowerCase() === "true";
}
export type RazorpayTransfer = { id: string; recipient?: string; amount: number; notes?: Record<string, string> | unknown[]; on_hold?: boolean };
export type TransferRequest = { account: string; amount: number; notes: Record<string, string> };

export const fetchPaymentTransfers = (cfg: RazorpayConfig, paymentId: string) =>
  call<{ items?: RazorpayTransfer[] }>(cfg, "GET", `/payments/${encodeURIComponent(paymentId)}/transfers`);

/** Creates transfers ON HOLD (indefinitely); they are released after the return window. */
export const createTransfers = (cfg: RazorpayConfig, paymentId: string, transfers: TransferRequest[]) =>
  call<{ items?: RazorpayTransfer[] }>(cfg, "POST", `/payments/${encodeURIComponent(paymentId)}/transfers`, {
    transfers: transfers.map(t => ({ account: t.account, amount: t.amount, currency: "INR", notes: t.notes,
      linked_account_notes: ["order_no"], on_hold: true })),
  });

export const releaseTransferHold = (cfg: RazorpayConfig, transferId: string) =>
  call<RazorpayTransfer>(cfg, "PATCH", `/transfers/${encodeURIComponent(transferId)}`, { on_hold: false });

export const reverseTransfer = (cfg: RazorpayConfig, transferId: string, notes: Record<string, string>) =>
  call<{ id: string }>(cfg, "POST", `/transfers/${encodeURIComponent(transferId)}/reversals`, { notes });
