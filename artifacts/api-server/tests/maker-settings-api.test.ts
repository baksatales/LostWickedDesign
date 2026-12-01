import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

const state = vi.hoisted(() => ({ rpc: vi.fn(), role: "maker", results: {} as Record<string, unknown> }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    const result = () => Promise.resolve(state.results[table] ?? { data: null, error: null });
    for (const m of ["select", "eq", "in", "order", "limit", "returns"]) q[m] = () => q;
    q.maybeSingle = result; q.single = result; q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => result().then(ok, bad);
    return q;
  };
  return { ...actual, connection: () => ({ rpc: state.rpc }), salesDevelopmentAuthorized: () => true, identity: async (req: Request) => {
    if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
    return { db: { rpc: state.rpc, from }, roles: [state.role], user: { id: "u1" } };
  } };
});
import app from "../src/app";

let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown) => fetch(base + path, { method,
  headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  state.role = "maker"; state.rpc.mockReset(); state.rpc.mockResolvedValue({ data: "saved", error: null });
  state.results = { makers: { data: { id: "20000000-0000-4000-8000-000000000020", brand: "Socksify", gst_registered: false, state: "Telangana", published: true }, error: null } };
});

it("checks the two account numbers match before sending bank details anywhere", async () => {
  const res = await call("/maker/settings/payout", "POST", { holder: "Puj", accountNumber: "123456789012", confirmAccountNumber: "123456789013", ifsc: "HDFC0001234", pan: "" });
  expect(res.status).toBe(400);
  expect(state.rpc).not.toHaveBeenCalled();
  await call("/maker/settings/payout", "POST", { holder: "Puj", accountNumber: "1234 5678 9012", confirmAccountNumber: "123456789012", ifsc: "HDFC0001234", pan: "" });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_maker_submit_payout", { _holder: "Puj", _account: "1234 5678 9012", _ifsc: "HDFC0001234", _pan: "" });
});

it("saves pickup and holiday settings, refusing malformed dates first", async () => {
  expect((await call("/maker/settings", "PUT", { holidayFrom: "30/11/2026" })).status).toBe(400);
  await call("/maker/settings", "PUT", { pickupAddress: "12 Lane 3", pickupDays: "Mon to Sat", dispatchDays: 4, holidayFrom: "2026-12-01", holidayUntil: "2026-12-08", holidayMessage: "", holidayTakeOrders: true });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_maker_save_settings", expect.objectContaining({ _dispatch_days: 4, _holiday_from: "2026-12-01", _holiday_orders: true }));
  state.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "Those dates are in the past" } });
  expect((await (await call("/maker/settings", "PUT", {})).json()).error).toBe("Those dates are in the past");
});

it("shows full bank details only to admins", async () => {
  expect((await call("/admin/payout-details")).status).toBe(403);
  state.role = "admin";
  state.rpc.mockResolvedValue({ data: [{ brand: "Socksify", accountNumber: "123456789012" }], error: null });
  expect((await (await call("/admin/payout-details")).json()).details[0]).toMatchObject({ brand: "Socksify" });
});

it("refuses a checkout total for a maker who has paused their shop", async () => {
  state.role = "buyer";
  state.results.products = { data: [{ maker_id: "m1", makers: { brand: "Socksify", holiday_until: "2026-12-08" } }], error: null };
  state.rpc.mockImplementation(async (fn: string) => fn === "baksa_maker_paused" ? { data: true, error: null } : { data: null, error: null });
  const res = await call("/sales/quote", "POST", { lines: [{ productId: "50000000-0000-4000-8000-000000000050", quantity: 1 }], addressId: "43000000-0000-4000-8000-000000000043" });
  expect(res.status).toBe(409);
  expect((await res.json()).error).toMatch(/Socksify is taking a short break until 8 December/);
  expect(state.rpc).not.toHaveBeenCalledWith("baksa_sales_quote", expect.anything());
});

it("gives a maker their earnings, and says which script to run if it's missing", async () => {
  state.rpc.mockResolvedValue({ data: { orders: [], accountReady: false }, error: null });
  expect(await (await call("/maker/earnings")).json()).toMatchObject({ orders: [] });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_maker_earnings");
  state.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } });
  const res = await call("/maker/earnings");
  expect(res.status).toBe(503);
  expect((await res.json()).error).toMatch(/script 027/);
});

it("gives a signed-in buyer their own orders", async () => {
  state.role = "buyer";
  state.rpc.mockResolvedValue({ data: [{ id: "c1", items: [] }], error: null });
  expect(await (await call("/account/orders")).json()).toEqual({ orders: [{ id: "c1", items: [] }] });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_buyer_orders");
  expect((await fetch(base + "/account/orders")).status).toBe(401); // not signed in
});

it("sends maker messages through the database, and keeps the team inbox for admins", async () => {
  state.rpc.mockResolvedValue({ data: "11111111-1111-4111-8111-111111111111", error: null });
  await call("/maker/messages", "POST", { subject: "  Price  ", body: " Can I change it? ", makerId: "22222222-2222-4222-8222-222222222222" });
  // A maker can't choose another shop: the maker id is never passed on.
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_thread_post", { _thread: null, _maker: null, _subject: "Price", _body: "Can I change it?" });
  expect((await call("/admin/maker-messages")).status).toBe(403);
  expect((await call("/maker/messages/not-a-uuid")).status).toBe(404);
  state.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "Write a message first" } });
  expect((await (await call("/maker/messages", "POST", { subject: "Hi", body: "" })).json()).error).toBe("Write a message first");
  state.role = "admin";
  expect((await call("/admin/maker-messages", "POST", { body: "Hello" })).status).toBe(400); // to whom?
  state.rpc.mockResolvedValue({ data: null, error: null });
  expect((await call("/admin/maker-messages/11111111-1111-4111-8111-111111111111", "PATCH", { status: "closed" })).status).toBe(200);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_thread_status", { _thread: "11111111-1111-4111-8111-111111111111", _status: "closed" });
});

it("counts product views quietly, ignoring bad input, and never fails a shopper", async () => {
  const send = (body: unknown) => fetch(base + "/track/product", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  expect((await send({ productId: "nope", kind: "view", visitor: "visitor-aaaa1111" })).status).toBe(204);
  expect(state.rpc).not.toHaveBeenCalled();
  state.rpc.mockRejectedValue(new Error("database down"));
  expect((await send({ productId: "50000000-0000-4000-8000-000000000050", kind: "view", source: "home", visitor: "visitor-aaaa1111" })).status).toBe(204);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_track_product", { _product: "50000000-0000-4000-8000-000000000050", _kind: "view", _source: "home", _visitor: "visitor-aaaa1111" });
});

it("gives a maker insights from the start of the month, quarter or financial year", async () => {
  state.rpc.mockResolvedValue({ data: { views: 3 }, error: null });
  const body = await (await call("/maker/insights?period=year")).json();
  expect(body).toMatchObject({ period: "year", views: 3 });
  expect(state.rpc.mock.lastCall![1]._from).toMatch(/^\d{4}-04-01$/);
  await call("/maker/insights");
  expect(state.rpc.mock.lastCall![1]._from).toMatch(/^\d{4}-\d{2}-01$/);
});

it("lets a maker answer an opportunity and only admins post them", async () => {
  state.rpc.mockResolvedValue({ data: null, error: null });
  const id = "33333333-3333-4333-8333-333333333333";
  expect((await call(`/maker/opportunities/${id}/answer`, "POST", { yes: "maybe" })).status).toBe(400);
  await call(`/maker/opportunities/${id}/answer`, "POST", { yes: true, quotePaise: 45000, note: " 3 weeks " });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_maker_answer_opportunity", { _opp: id, _yes: true, _quote_paise: 45000, _note: "3 weeks" });
  expect((await call("/admin/opportunities", "POST", { makerIds: [id] })).status).toBe(403);
  state.role = "admin"; state.rpc.mockResolvedValue({ data: 2, error: null });
  const r = await (await call("/admin/opportunities", "POST", { makerIds: [id, "bad"], kind: "event", title: "Stall", detail: "A stall at the fair", answerBy: "2026-12-05", readyBy: "5 Dec" })).json();
  expect(r.message).toBe("Sent to 2 makers.");
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_post_opportunity", expect.objectContaining({ _makers: [id], _answer_by: "2026-12-05", _ready_by: null }));
});

it("keeps course editing and Growth Studio switches for admins", async () => {
  state.rpc.mockResolvedValue({ data: null, error: null });
  expect((await call("/admin/courses", "POST", { title: "Photos" })).status).toBe(403);
  expect((await call("/admin/makers/33333333-3333-4333-8333-333333333333/growth", "PUT", { until: "2027-11-30" })).status).toBe(403);
  state.role = "admin";
  expect((await call("/admin/makers/33333333-3333-4333-8333-333333333333/growth", "PUT", { until: "next year" })).status).toBe(400);
  const r = await (await call("/admin/makers/33333333-3333-4333-8333-333333333333/growth", "PUT", { until: "2027-11-30" })).json();
  expect(r.message).toBe("Growth Studio is on until 30 November 2027.");
  await call("/admin/courses", "POST", { title: " Photos ", format: "live", pricePaise: 149900, url: "https://x.tagmango.com/c", published: true });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_save_course", expect.objectContaining({ _title: "Photos", _price_paise: 149900, _published: true, _id: null }));
});

it("keeps the overview and product list for admins", async () => {
  expect((await call("/admin/dashboard")).status).toBe(403);
  expect((await call("/admin/catalogue")).status).toBe(403);
  state.role = "admin"; state.rpc.mockResolvedValue({ data: [{ name: "Socks" }], error: null });
  expect(await (await call("/admin/catalogue")).json()).toEqual({ products: [{ name: "Socks" }] });
  state.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } });
  expect((await (await call("/admin/dashboard")).json()).error).toMatch(/script 034/);
});

it("serves only published Journal stories and events, and an empty page before script 035", async () => {
  state.rpc.mockResolvedValue({ data: null, error: null });
  expect((await fetch(base + "/journal/warm-feet")).status).toBe(404); // not published
  expect((await fetch(base + "/journal/Bad Slug!")).status).toBe(404);
  state.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } });
  expect(await (await fetch(base + "/events")).json()).toEqual([]);
  expect((await call("/admin/content/journal")).status).toBe(403); // makers can't write the Journal
});

it("quotes bundles alongside pieces, keeps the bundle on each line, and refuses mixed or extra fields", async () => {
  state.role = "buyer";
  const B = "60000000-0000-4000-8000-000000000060", P = "50000000-0000-4000-8000-000000000050", A = "43000000-0000-4000-8000-000000000043";
  state.rpc.mockImplementation(async (fn: string) => fn === "baksa_sales_quote"
    ? { data: { itemsPaise: 32000, shippingPaise: 0, totalPaise: 32000, lines: [{ productId: P, makerId: "m", name: "Mug", quantity: 1, unitPricePaise: 8000, amountPaise: 8000, bundleId: B, bundleName: "Desk set" }] }, error: null }
    : fn === "baksa_public_bundles" ? { data: [{ id: B, items: [{ productId: P }] }], error: null } : { data: null, error: null });
  const ok = await call("/sales/quote", "POST", { lines: [{ bundleId: B, quantity: 1 }], addressId: A });
  expect(ok.status).toBe(200);
  expect((await ok.json()).lines[0]).toMatchObject({ bundleId: B, bundleName: "Desk set", amountPaise: 8000 });
  expect(state.rpc).toHaveBeenCalledWith("baksa_sales_quote", { _lines: [{ bundleId: B, quantity: 1 }], _address: A });
  for (const bad of [[{ bundleId: B, productId: P, quantity: 1 }], [{ bundleId: B, quantity: 1, pricePaise: 1 }], [{ bundleId: "x", quantity: 1 }], []])
    expect((await call("/sales/quote", "POST", { lines: bad, addressId: A })).status).toBe(400);
});

it("lets a maker save a bundle of their own shop and reports the database's reason", async () => {
  state.rpc.mockResolvedValue({ data: { id: "b1", status: "review" }, error: null });
  await call("/maker/bundles", "POST", { name: "Desk set", blurb: "", pricePaise: 30000, items: [{ productId: "50000000-0000-4000-8000-000000000050", qty: 1 }, { productId: "50000000-0000-4000-8000-000000000051", qty: 2 }], submit: true });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_bundle_save", expect.objectContaining({ _id: null, _maker: "20000000-0000-4000-8000-000000000020", _price: 30000, _submit: true,
    _items: [{ productId: "50000000-0000-4000-8000-000000000050", qty: 1 }, { productId: "50000000-0000-4000-8000-000000000051", qty: 2 }] }));
  state.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "A bundle can be at most 50% off." } });
  const res = await call("/maker/bundles", "POST", { name: "x", pricePaise: 1, items: [] });
  expect((await res.json()).error).toBe("A bundle can be at most 50% off.");
  expect((await call("/admin/content/bundles")).status).toBe(403);
});
