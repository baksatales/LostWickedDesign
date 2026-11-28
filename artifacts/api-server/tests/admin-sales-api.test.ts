import { beforeAll, afterAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

// Admin sales routes with substituted account/database adapters.
const state = vi.hoisted(() => ({ role: "admin", rpc: vi.fn(), readiness: vi.fn() }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return { ...actual,
    salesDevelopmentAuthorized: () => true,
    safeConnection: async () => ({ rpc: state.readiness }),
    identity: async (req: Request) => {
      if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
      return { db: { rpc: state.rpc }, roles: [state.role], user: { id: "admin" } };
    } };
});
import app from "../src/app";

const PRODUCT = "20000000-0000-4000-8000-000000000030";
const headers = { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" };
const policy = { shippingFeePaise: 9900, freeShippingOverPaise: 250000, reservationsEnabled: true,
  commissionPct: 20, commissionGstPct: 18, tcsPct: 0.5, paymentFeePct: 2, returnWindowDays: 7 };
let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown, h: Record<string, string> = headers) =>
  fetch(base + path, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/sales`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  state.role = "admin"; state.rpc.mockReset(); state.readiness.mockReset();
  state.rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "baksa_admin_sales_overview"
    ? { policy: { reservationsEnabled: false }, rates: { commissionPct: 20 }, products: [], makers: [], payouts: {}, payoutIssues: [], payments: [] } : PRODUCT }));
  state.readiness.mockResolvedValue({ error: null, data: { schemaReady: true, approvedProducts: 0, reservationsEnabled: false, shippingConfigured: true } });
  vi.stubEnv("ROUTE_CRON_SECRET", "a-very-long-cron-secret-for-tests-123");
});
afterEach(() => vi.unstubAllEnvs());

it("lets only the operator see or change anything", async () => {
  for (const role of ["maker", "buyer"]) {
    state.role = role;
    expect((await call("")).status).toBe(403);
    expect((await call("/policy", "PUT", policy)).status).toBe(403);
    expect((await call(`/products/${PRODUCT}/approve`, "POST", { factsPriceStockConfirmed: true })).status).toBe(403);
  }
  expect((await call("", "GET", undefined, {})).status).toBe(401);
  expect(state.rpc).not.toHaveBeenCalled();
});

it("merges setup status and blockers into the overview", async () => {
  const body = await (await call("")).json();
  expect(body.setup).toEqual({ paymentsConfigured: false, provider: "not_connected", routeEnabled: false, schedulerConfigured: true,
    checkoutEnabled: false, blockers: expect.arrayContaining([expect.stringContaining("Enable stock reservations")]) });
  expect(body.rates).toEqual({ commissionPct: 20 });
});

it("saves policy and rates with the exact values, rejecting extras and out-of-range numbers", async () => {
  expect((await call("/policy", "PUT", policy)).status).toBe(200);
  expect(state.rpc).toHaveBeenCalledWith("baksa_admin_set_sales_policy", { _shipping_fee_paise: 9900, _free_over_paise: 250000,
    _reservations: true, _commission_pct: 20, _commission_gst_pct: 18, _tcs_pct: 0.5, _payment_fee_pct: 2, _return_window_days: 7 });
  for (const bad of [{ ...policy, commissionPct: 90 }, { ...policy, shippingFeePaise: -1 }, { ...policy, environment: "production" }]) {
    expect((await call("/policy", "PUT", bad)).status).toBe(400);
  }
  expect(state.rpc).toHaveBeenCalledTimes(1);
});

it("approves for sale only with an explicit confirmation, and explains database refusals", async () => {
  expect((await call(`/products/${PRODUCT}/approve`, "POST", {})).status).toBe(400);
  expect((await call(`/products/${PRODUCT}/approve`, "POST", { factsPriceStockConfirmed: false })).status).toBe(400);
  expect(state.rpc).not.toHaveBeenCalled();
  state.rpc.mockResolvedValueOnce({ error: { code: "P0001", message: "All five listing checks and photographs are required" }, data: null });
  const refused = await call(`/products/${PRODUCT}/approve`, "POST", { factsPriceStockConfirmed: true });
  expect(refused.status).toBe(409);
  expect((await refused.json()).error).toBe("All five listing checks and photographs are required");
  expect((await call(`/products/${PRODUCT}/approve`, "POST", { factsPriceStockConfirmed: true })).status).toBe(200);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_sales_approve_listing", { _product: PRODUCT, _facts_price_stock_confirmed: true });
  expect((await call(`/products/${PRODUCT}/withdraw`, "POST")).status).toBe(200);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_withdraw_sale", { _product: PRODUCT });
});

it("records the five-check review, refusing partial approvals and silent change requests", async () => {
  const gates = { handmade: true, material: true, photos: true, price: true, story: true };
  expect((await call(`/products/${PRODUCT}/review`, "POST", { decision: "approved", gates: { ...gates, story: false } })).status).toBe(400);
  expect((await call(`/products/${PRODUCT}/review`, "POST", { decision: "changes", gates })).status).toBe(400);
  expect(state.rpc).not.toHaveBeenCalled();
  expect((await call(`/products/${PRODUCT}/review`, "POST", { decision: "approved", gates })).status).toBe(200);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_review_listing", { _product: PRODUCT, _decision: "approved", _note: null,
    _gates: { gate1_handmade: true, gate1_material: true, gate2_photos: true, gate2_price: true, gate2_story: true } });
  expect((await call(`/products/${PRODUCT}/review`, "POST", { decision: "changes", gates, note: "Please add a plain-background photo." })).status).toBe(200);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_review_listing", expect.objectContaining({ _decision: "changes", _note: "Please add a plain-background photo." }));
});

const ORDER = "20000000-0000-4000-8000-000000000600";
const orders = (path = "", method = "GET", body?: unknown) =>
  fetch(base.replace("/admin/sales", "/admin/orders") + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
it("serves orders to the operator only and validates each fulfilment step", async () => {
  state.rpc.mockImplementation(async (name: string) => ({ error: null, data: name === "baksa_admin_order_feed" ? [{ id: ORDER, ref: "BT-1001" }] : ORDER }));
  expect(await (await orders()).json()).toEqual({ orders: [{ id: ORDER, ref: "BT-1001" }] });
  const step = { status: "dispatched", trackingNumber: "", carrier: "", note: "" };
  expect((await orders(`/${ORDER}`, "PATCH", step)).status).toBe(400);
  expect((await orders(`/${ORDER}`, "PATCH", { ...step, status: "problem" })).status).toBe(400);
  expect((await orders(`/${ORDER}`, "PATCH", { ...step, status: "refunded" })).status).toBe(400);
  expect(state.rpc).not.toHaveBeenCalledWith("baksa_fulfil_order", expect.anything());
  const ok = await orders(`/${ORDER}`, "PATCH", { ...step, trackingNumber: " TRK1 ", carrier: "Delhivery" });
  expect(ok.status).toBe(200);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_fulfil_order", { _order: ORDER, _status: "dispatched", _tracking: "TRK1", _carrier: "Delhivery", _note: "" });
  state.rpc.mockResolvedValueOnce({ error: { code: "40001", message: "Payment is not confirmed" }, data: null });
  const unpaid = await orders(`/${ORDER}`, "PATCH", { ...step, status: "packed" });
  expect(unpaid.status).toBe(409);
  expect((await unpaid.json()).error).toContain("not paid");
  state.role = "maker";
  expect((await orders()).status).toBe(403);
});
