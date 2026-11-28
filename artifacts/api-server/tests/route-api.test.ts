import { beforeAll, afterAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHmac } from "node:crypto";
import type { Request } from "express";

// Route payout logic with substituted database and Razorpay adapters.
const state = vi.hoisted(() => ({
  role: "admin", serviceRpc: vi.fn(), userRpc: vi.fn(),
  fetchPaymentTransfers: vi.fn(), createTransfers: vi.fn(), releaseTransferHold: vi.fn(), reverseTransfer: vi.fn(),
}));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return {
    ...actual,
    serviceConfigured: () => true,
    serviceConnection: () => ({ rpc: state.serviceRpc }),
    identity: async (req: Request) => {
      if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
      return { db: { rpc: state.userRpc }, roles: [state.role], user: { id: "fixture" } };
    },
  };
});
vi.mock("../src/lib/razorpay", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/razorpay")>();
  return { ...actual, fetchPaymentTransfers: state.fetchPaymentTransfers, createTransfers: state.createTransfers,
    releaseTransferHold: state.releaseTransferHold, reverseTransfer: state.reverseTransfer };
});
import app from "../src/app";
import { createPendingTransfers, routeAfterPayment, reverseTransfersForPayment } from "../src/lib/route";
import { razorpayConfig, RazorpayError } from "../src/lib/razorpay";

const MAKER = "20000000-0000-4000-8000-000000000020";
const T1 = "30000000-0000-4000-8000-000000000001", T2 = "30000000-0000-4000-8000-000000000002";
const CHECKOUT = "20000000-0000-4000-8000-000000000500";
const CRON = "a-very-long-cron-secret-for-tests-123";
const WEBHOOK = "fixture_webhook_secret_1234";
const service = { rpc: state.serviceRpc } as never;
let pending: unknown[] = [];
let server: Server, base: string;
const calls = (name: string) => state.serviceRpc.mock.calls.filter(c => c[0] === name).map(c => c[1]);

beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_Fixture12345678");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "fixture_key_secret_1234");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", WEBHOOK);
  vi.stubEnv("RAZORPAY_ROUTE_ENABLED", "true");
  vi.stubEnv("ROUTE_CRON_SECRET", CRON);
  state.role = "admin";
  pending = [
    { id: T1, orderNo: "BT-1", paymentId: "pay_Fixture0001", account: "acc_Maker00001", amountPaise: 14000 },
    { id: T2, orderNo: "BT-2", paymentId: "pay_Fixture0001", account: "acc_Maker00002", amountPaise: 6000 },
  ];
  for (const fn of [state.serviceRpc, state.userRpc, state.fetchPaymentTransfers, state.createTransfers, state.releaseTransferHold, state.reverseTransfer]) fn.mockReset();
  state.serviceRpc.mockImplementation(async (name: string) => ({ error: null, data:
    name === "baksa_route_pending" || name === "baksa_route_plan" ? pending
    : name === "baksa_route_due" ? [{ id: T1, transferId: "trf_Fixture0001" }]
    : name === "baksa_route_reversible" ? [{ id: T1, transferId: "trf_Fixture0001" }]
    : name === "baksa_route_cancel_unsent" ? 1
    : name === "baksa_payment_event_seen" ? true
    : name === "baksa_payment_refunded" ? { state: "refunded" } : null }));
  state.userRpc.mockResolvedValue({ error: null, data: MAKER });
  state.fetchPaymentTransfers.mockResolvedValue({ items: [] });
  state.createTransfers.mockImplementation(async (_cfg: unknown, _payment: string, list: { notes: Record<string, string> }[]) =>
    ({ items: list.map((t, i) => ({ id: `trf_Fixture000${i + 1}`, amount: 1, notes: t.notes })) }));
  state.releaseTransferHold.mockResolvedValue({ id: "trf_Fixture0001", on_hold: false });
  state.reverseTransfer.mockResolvedValue({ id: "rvrsl_Fixture001" });
});
afterEach(() => vi.unstubAllEnvs());

it("creates every planned transfer on hold, tagged so it can be matched later", async () => {
  await routeAfterPayment(razorpayConfig()!, service, CHECKOUT);
  expect(calls("baksa_route_plan")).toEqual([{ _checkout: CHECKOUT }]);
  expect(state.createTransfers).toHaveBeenCalledWith(expect.anything(), "pay_Fixture0001", [
    { account: "acc_Maker00001", amount: 14000, notes: { baksa_transfer: T1, order_no: "BT-1" } },
    { account: "acc_Maker00002", amount: 6000, notes: { baksa_transfer: T2, order_no: "BT-2" } },
  ]);
  expect(calls("baksa_route_created")).toEqual([
    { _transfer: T1, _provider_transfer: "trf_Fixture0001" }, { _transfer: T2, _provider_transfer: "trf_Fixture0002" }]);
});

it("never pays a maker twice: transfers already at Razorpay are matched, not recreated", async () => {
  state.fetchPaymentTransfers.mockResolvedValue({ items: [{ id: "trf_Existing001", amount: 14000, notes: { baksa_transfer: T1 } }] });
  await createPendingTransfers(razorpayConfig()!, service, CHECKOUT);
  expect(state.createTransfers.mock.calls[0]![2]).toEqual([{ account: "acc_Maker00002", amount: 6000, notes: { baksa_transfer: T2, order_no: "BT-2" } }]);
  expect(calls("baksa_route_created")).toContainEqual({ _transfer: T1, _provider_transfer: "trf_Existing001" });
});

it("only plans payouts while Route is switched off, and a Route failure never blocks the payment", async () => {
  vi.stubEnv("RAZORPAY_ROUTE_ENABLED", "");
  await routeAfterPayment(razorpayConfig()!, service, CHECKOUT);
  expect(calls("baksa_route_plan")).toHaveLength(1);
  expect(state.fetchPaymentTransfers).not.toHaveBeenCalled();
  expect(state.createTransfers).not.toHaveBeenCalled();
  vi.stubEnv("RAZORPAY_ROUTE_ENABLED", "true");
  state.createTransfers.mockRejectedValueOnce(new RazorpayError(400, "BAD_REQUEST_ERROR", "Route feature not enabled"));
  await expect(routeAfterPayment(razorpayConfig()!, service, CHECKOUT)).resolves.toBeUndefined();
  expect(calls("baksa_route_failed")).toEqual([
    { _transfer: T1, _error: "BAD_REQUEST_ERROR: Route feature not enabled" },
    { _transfer: T2, _error: "BAD_REQUEST_ERROR: Route feature not enabled" }]);
});

it("pulls back payouts and cancels unsent ones after a full refund", async () => {
  expect(await reverseTransfersForPayment(razorpayConfig()!, service, "pay_Fixture0001")).toEqual({ cancelled: 1, reversed: 1, failed: 0 });
  expect(state.reverseTransfer).toHaveBeenCalledWith(expect.anything(), "trf_Fixture0001", expect.objectContaining({ reason: "customer refund" }));
  expect(calls("baksa_route_reversed")).toEqual([{ _transfer: T1, _reversal: "rvrsl_Fixture001" }]);
});

it("reverses payouts when Razorpay reports a processed refund", async () => {
  const raw = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_Fixture0001", payment_id: "pay_Fixture0001", amount: 29900 } } } });
  const response = await fetch(`${base}/payments/razorpay/webhook`, { method: "POST", body: raw, headers: {
    "content-type": "application/json", "x-razorpay-event-id": "evt_Refund0001",
    "x-razorpay-signature": createHmac("sha256", WEBHOOK).update(raw).digest("hex") } });
  expect(await response.json()).toEqual({ ok: true, outcome: "refunded" });
  expect(state.reverseTransfer).toHaveBeenCalledTimes(1);
});

const run = (headers: Record<string, string>) => fetch(`${base}/payments/route/run`, { method: "POST", headers });

it("runs payouts for the scheduler secret or an admin, and nobody else", async () => {
  expect((await run({ "x-baksa-cron-secret": "wrong-secret-of-the-same-length-x1" })).status).toBe(401);
  expect((await run({})).status).toBe(401);
  state.role = "buyer";
  expect((await run({ authorization: "Bearer signed.fixture.jwt" })).status).toBe(403);
  expect(state.createTransfers).not.toHaveBeenCalled();
  const response = await run({ "x-baksa-cron-secret": CRON });
  expect(await response.json()).toEqual({ routeEnabled: true, created: 2, released: 1, failed: 0 });
  expect(state.releaseTransferHold).toHaveBeenCalledWith(expect.anything(), "trf_Fixture0001");
  state.role = "admin";
  expect((await run({ authorization: "Bearer signed.fixture.jwt" })).status).toBe(200);
});

const setAccount = (body: unknown) => fetch(`${base}/payments/route/makers/${MAKER}/account`, {
  method: "PUT", body: JSON.stringify(body), headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" } });

it("lets only admins record a valid linked account id", async () => {
  state.role = "maker";
  expect((await setAccount({ razorpayAccountId: "acc_Attacker001" })).status).toBe(403);
  state.role = "admin";
  expect((await setAccount({ razorpayAccountId: "1234567890" })).status).toBe(400);
  expect((await setAccount({ razorpayAccountId: "acc_Maker00001", bank: "x" })).status).toBe(400);
  expect(state.userRpc).not.toHaveBeenCalled();
  expect((await setAccount({ razorpayAccountId: "acc_Maker00001" })).status).toBe(200);
  expect(state.userRpc).toHaveBeenCalledWith("baksa_set_maker_payout_account", { _maker: MAKER, _account: "acc_Maker00001" });
});
