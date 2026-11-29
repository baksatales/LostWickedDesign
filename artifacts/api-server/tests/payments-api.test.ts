import { beforeAll, afterAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHmac } from "node:crypto";
import type { Request } from "express";

// Route tests with substituted account, database and Razorpay adapters. Real
// signature verification (HMAC) and request validation are exercised as-is.
const state = vi.hoisted(() => ({
  authorized: true, service: true, userRpc: vi.fn(), serviceRpc: vi.fn(),
  createOrder: vi.fn(), fetchPayment: vi.fn(), capturePayment: vi.fn(), refundPayment: vi.fn(),
}));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return {
    ...actual,
    salesDevelopmentAuthorized: () => state.authorized,
    serviceConfigured: () => state.service,
    serviceConnection: () => ({ rpc: state.serviceRpc }),
    safeConnection: async () => ({ rpc: state.userRpc }),
    identity: async (req: Request) => {
      if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
      return { db: { rpc: state.userRpc }, roles: ["buyer"], user: { id: BUYER } };
    },
  };
});
vi.mock("../src/lib/razorpay", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/razorpay")>();
  return { ...actual, createOrder: state.createOrder, fetchPayment: state.fetchPayment,
    capturePayment: state.capturePayment, refundPayment: state.refundPayment };
});
import app from "../src/app";

const BUYER = "20000000-0000-4000-8000-000000000003";
const CHECKOUT = "20000000-0000-4000-8000-000000000500";
const KEY = "20000000-0000-4000-8000-000000000900";
const PRODUCT = "20000000-0000-4000-8000-000000000030";
const ADDRESS = "20000000-0000-4000-8000-000000000043";
const SECRET = "fixture_key_secret_1234", WEBHOOK = "fixture_webhook_secret_1234";
const ORDER = "order_Fixture0001", PAYMENT = "pay_Fixture0001";
const start = { addressId: ADDRESS, lines: [{ productId: PRODUCT, quantity: 2 }], idempotencyKey: KEY };
const auth = { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" };
let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = auth) =>
  fetch(base + path, { method, headers, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) });
const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("hex");
const payment = (status: string, extra: Record<string, unknown> = {}) =>
  ({ id: PAYMENT, order_id: ORDER, amount: 29900, currency: "INR", status, method: "upi", ...extra });
let payRow: { paymentStatus: string; providerStatus: string; providerOrderId: string | null };
let confirmState = "paid";
let lookup: unknown = { checkoutId: CHECKOUT, amountPaise: 29900, status: "created" };
let eventSeen = true;

beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_Fixture12345678");
  vi.stubEnv("RAZORPAY_KEY_SECRET", SECRET);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK);
  vi.stubEnv("BAKSA_SALES_ENVIRONMENT", "development");
  state.authorized = true; state.service = true;
  payRow = { paymentStatus: "pending", providerStatus: "created", providerOrderId: ORDER };
  confirmState = "paid"; lookup = { checkoutId: CHECKOUT, amountPaise: 29900, status: "created" }; eventSeen = true;
  for (const fn of [state.userRpc, state.serviceRpc, state.createOrder, state.fetchPayment, state.capturePayment, state.refundPayment]) fn.mockReset();
  state.userRpc.mockImplementation(async (name: string) => ({ error: null, data: name === "baksa_sales_reserve"
    ? { checkoutId: CHECKOUT, state: "reserved", paymentStatus: "pending" } : CHECKOUT }));
  state.serviceRpc.mockImplementation(async (name: string) => {
    if (name === "baksa_payment_prepare") return { error: null, data: { totalPaise: 29900, expiresAt: "2026-11-28T10:00:00Z", providerOrderId: null } };
    if (name === "baksa_payment_bind") return { error: null, data: { bound: true } };
    if (name === "baksa_payment_status") return { error: null, data: { checkoutId: CHECKOUT, totalPaise: 29900, ...payRow } };
    if (name === "baksa_payment_lookup") return { error: null, data: lookup };
    if (name === "baksa_payment_confirm") { if (confirmState === "paid") payRow.paymentStatus = "paid"; if (confirmState === "refund_required") payRow.providerStatus = "refund_required"; return { error: null, data: { state: confirmState, checkoutId: CHECKOUT } }; }
    if (name === "baksa_payment_event_seen") return { error: null, data: eventSeen };
    if (name === "baksa_payment_refunded") return { error: null, data: { state: "refunded" } };
    return { error: null, data: null };
  });
  state.createOrder.mockResolvedValue({ id: ORDER, amount: 29900, currency: "INR", status: "created" });
  state.fetchPayment.mockResolvedValue(payment("captured"));
  state.capturePayment.mockResolvedValue(payment("captured"));
  state.refundPayment.mockResolvedValue({ id: "rfnd_Fixture0001", payment_id: PAYMENT, amount: 29900, status: "pending" });
});
afterEach(() => vi.unstubAllEnvs());
const serviceCalls = (name: string) => state.serviceRpc.mock.calls.filter(c => c[0] === name);

it("reserves stock and binds one Razorpay order for the server-priced total", async () => {
  const response = await call("/sales/checkouts", "POST", start);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ checkoutId: CHECKOUT, razorpayOrderId: ORDER, amountPaise: 29900,
    currency: "INR", keyId: "rzp_test_Fixture12345678", expiresAt: "2026-11-28T10:00:00Z" });
  expect(state.userRpc).toHaveBeenCalledWith("baksa_sales_reserve", { _lines: start.lines, _address: ADDRESS, _key: KEY, _gift_note: "" });
  expect(state.createOrder).toHaveBeenCalledWith(expect.anything(), 29900, CHECKOUT, { checkout_id: CHECKOUT });
  expect(serviceCalls("baksa_payment_bind")[0]![1]).toEqual({ _checkout: CHECKOUT, _user: BUYER, _provider_order: ORDER, _amount: 29900 });
});

it("reuses the already-bound order when the same checkout is retried", async () => {
  state.serviceRpc.mockImplementation(async (name: string) => ({ error: null, data: name === "baksa_payment_prepare"
    ? { totalPaise: 29900, expiresAt: "2026-11-28T10:00:00Z", providerOrderId: ORDER } : null }));
  const response = await call("/sales/checkouts", "POST", start);
  expect(response.status).toBe(200);
  expect(state.createOrder).not.toHaveBeenCalled();
});

it("never reserves stock when payments are not configured or the body carries prices", async () => {
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "");
  expect((await call("/sales/checkouts", "POST", start)).status).toBe(503);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK);
  state.service = false;
  expect((await call("/sales/checkouts", "POST", start)).status).toBe(503);
  state.service = true;
  for (const body of [{ ...start, totalPaise: 1 }, { ...start, lines: [{ productId: PRODUCT, quantity: 1, pricePaise: 1 }] }, { ...start, idempotencyKey: "x" }]) {
    expect((await call("/sales/checkouts", "POST", body)).status).toBe(400);
  }
  expect(state.userRpc).not.toHaveBeenCalled();
  expect(state.createOrder).not.toHaveBeenCalled();
});

it("refuses live keys outside production so staging cannot take real money", async () => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_Fixture12345678");
  expect((await call("/sales/checkouts", "POST", start)).status).toBe(503);
  expect(state.userRpc).not.toHaveBeenCalled();
  expect(state.createOrder).not.toHaveBeenCalled();
  expect(await (await call("/sales/readiness")).json()).toMatchObject({ provider: "not_connected", checkoutEnabled: false });
});

it("rejects a forged checkout callback before contacting Razorpay", async () => {
  const forged = { razorpayOrderId: ORDER, razorpayPaymentId: PAYMENT, razorpaySignature: sign(`${ORDER}|${PAYMENT}`, "wrong_secret_123") };
  expect((await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", forged)).status).toBe(400);
  expect((await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", { ...forged, paid: true })).status).toBe(400);
  expect(state.fetchPayment).not.toHaveBeenCalled();
  expect(serviceCalls("baksa_payment_confirm")).toHaveLength(0);
});

it("rejects a genuine signature for an order that is not this buyer's checkout", async () => {
  payRow.providerOrderId = "order_SomeoneElse1";
  const body = { razorpayOrderId: ORDER, razorpayPaymentId: PAYMENT, razorpaySignature: sign(`${ORDER}|${PAYMENT}`, SECRET) };
  expect((await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", body)).status).toBe(400);
  expect(state.fetchPayment).not.toHaveBeenCalled();
});

it("confirms a verified callback using the amount re-read from Razorpay", async () => {
  const body = { razorpayOrderId: ORDER, razorpayPaymentId: PAYMENT, razorpaySignature: sign(`${ORDER}|${PAYMENT}`, SECRET) };
  const response = await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", body);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ checkoutId: CHECKOUT, paymentStatus: "paid" });
  expect(serviceCalls("baksa_payment_confirm")[0]![1]).toEqual({
    _provider_order: ORDER, _provider_payment: PAYMENT, _amount: 29900, _currency: "INR", _method: "upi" });
  expect(state.capturePayment).not.toHaveBeenCalled();
});

it("captures an authorized payment of ours before confirming, and refuses amount mismatches", async () => {
  state.fetchPayment.mockResolvedValueOnce(payment("authorized"));
  const body = { razorpayOrderId: ORDER, razorpayPaymentId: PAYMENT, razorpaySignature: sign(`${ORDER}|${PAYMENT}`, SECRET) };
  expect((await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", body)).status).toBe(200);
  expect(state.capturePayment).toHaveBeenCalledWith(expect.anything(), PAYMENT, 29900);
  state.fetchPayment.mockResolvedValueOnce(payment("captured", { amount: 100 }));
  expect((await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", body)).status).toBe(400);
  expect(serviceCalls("baksa_payment_confirm")).toHaveLength(1);
});

it("starts one idempotent full refund when the stock went to someone else", async () => {
  confirmState = "refund_required";
  const body = { razorpayOrderId: ORDER, razorpayPaymentId: PAYMENT, razorpaySignature: sign(`${ORDER}|${PAYMENT}`, SECRET) };
  const response = await call(`/sales/checkouts/${CHECKOUT}/verify`, "POST", body);
  expect(await response.json()).toMatchObject({ paymentStatus: "refund_pending" });
  expect(state.refundPayment).toHaveBeenCalledWith(expect.anything(), PAYMENT, `baksa-auto-${PAYMENT}`, expect.objectContaining({ checkout_id: CHECKOUT }));
});

const hook = (event: Record<string, unknown>, secret = WEBHOOK, eventId = "evt_Fixture0001") => {
  const raw = JSON.stringify(event);
  return call("/payments/razorpay/webhook", "POST", raw, {
    "content-type": "application/json", "x-razorpay-signature": sign(raw, secret), "x-razorpay-event-id": eventId });
};
const captured = { event: "payment.captured", payload: { payment: { entity: { id: PAYMENT, order_id: ORDER, amount: 1, status: "captured" } } } };

it("rejects webhooks with a bad signature and touches nothing", async () => {
  expect((await hook(captured, "wrong_secret_123")).status).toBe(401);
  expect(state.serviceRpc).not.toHaveBeenCalled();
  expect(state.fetchPayment).not.toHaveBeenCalled();
});

it("confirms from a signed webhook using Razorpay's own record, not the webhook body", async () => {
  const response = await hook(captured);
  expect(await response.json()).toEqual({ ok: true, outcome: "paid" });
  expect(serviceCalls("baksa_payment_confirm")[0]![1]).toMatchObject({ _amount: 29900 }); // not the body's amount: 1
  expect(serviceCalls("baksa_payment_event_done")[0]![1]).toEqual({ _event_id: "evt_Fixture0001", _outcome: "paid" });
  const logged = serviceCalls("baksa_payment_event_seen")[0]![1] as { _payload: Record<string, unknown> };
  expect(Object.keys(logged._payload).sort()).toEqual(["event", "orderId", "paymentId", "refundId"]);
});

it("ignores another shop's payments on the same account without capturing them", async () => {
  lookup = null;
  state.fetchPayment.mockResolvedValueOnce(payment("authorized", { order_id: "order_WordPress001" }));
  expect(await (await hook({ ...captured, event: "payment.authorized" })).json()).toEqual({ ok: true, outcome: "not_ours" });
  expect(state.capturePayment).not.toHaveBeenCalled();
  expect(serviceCalls("baksa_payment_confirm")).toHaveLength(0);
});

it("skips redelivered events and records processed refunds", async () => {
  eventSeen = false;
  expect(await (await hook(captured)).json()).toEqual({ ok: true, duplicate: true });
  expect(state.fetchPayment).not.toHaveBeenCalled();
  eventSeen = true;
  const refund = { event: "refund.processed", payload: { refund: { entity: { id: "rfnd_Fixture0001", payment_id: PAYMENT, amount: 29900, status: "processed" } } } };
  expect(await (await hook(refund, WEBHOOK, "evt_Fixture0002")).json()).toEqual({ ok: true, outcome: "refunded" });
  expect(serviceCalls("baksa_payment_refunded")[0]![1]).toEqual({ _provider_payment: PAYMENT, _refund_id: "rfnd_Fixture0001", _amount: 29900 });
});

it("asks Razorpay to retry when the payment service is temporarily unavailable", async () => {
  const { RazorpayError } = await import("../src/lib/razorpay");
  state.fetchPayment.mockRejectedValueOnce(new RazorpayError(504, "NETWORK", "down"));
  expect((await hook(captured)).status).toBe(503);
  expect(serviceCalls("baksa_payment_event_done")).toHaveLength(0);
});

it("saves the gift packing slip and GST invoice details with a new checkout, and checks the GSTIN first", async () => {
  const withExtras = { ...start, hidePrices: true, gstInvoice: { businessName: " Asha Gifts ", gstin: "07abcde1234f1z5" } };
  expect((await call("/sales/checkouts", "POST", withExtras)).status).toBe(200);
  expect(state.userRpc).toHaveBeenCalledWith("baksa_checkout_set_extras", { _checkout: expect.any(String), _hide_prices: true, _business: "Asha Gifts", _gstin: "07ABCDE1234F1Z5" });
  state.userRpc.mockClear();
  const bad = await call("/sales/checkouts", "POST", { ...start, gstInvoice: { businessName: "Asha Gifts", gstin: "07ABCDE1234F1Z" } });
  expect(bad.status).toBe(400);
  expect((await bad.json()).error).toMatch(/GSTIN/);
  expect(state.userRpc).not.toHaveBeenCalledWith("baksa_sales_reserve", expect.anything()); // nothing reserved
  state.userRpc.mockClear();
  await call("/sales/checkouts", "POST", start); // no extras: nothing extra saved
  expect(state.userRpc).not.toHaveBeenCalledWith("baksa_checkout_set_extras", expect.anything());
});
