import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

// A chainable stand-in for the Supabase query builder: every call is recorded,
// and the result for each table comes from state.results.
const state = vi.hoisted(() => ({ calls: [] as unknown[][], results: {} as Record<string, unknown>, rpc: vi.fn(), role: "maker" }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    const result = () => Promise.resolve(state.results[table] ?? { data: null, error: null });
    for (const m of ["select", "eq", "in", "order", "limit", "update", "insert", "upsert"]) q[m] = (...args: unknown[]) => { state.calls.push([table, m, ...args]); return q; };
    q.single = result; q.maybeSingle = result; q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => result().then(ok, bad);
    return q;
  };
  return { ...actual, publicConfig: () => ({ url: "https://abcd.supabase.co", anon: "x" }), identity: async (req: Request) => {
    if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
    return { db: { from, rpc: state.rpc }, roles: [state.role], user: { id: "u1" } };
  } };
});
import app from "../src/app";

const MAKER = "20000000-0000-4000-8000-000000000020", PRODUCT = "50000000-0000-4000-8000-000000000050";
let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown) => fetch(base + path, { method,
  headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/maker/products`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  state.role = "maker"; state.calls = []; state.rpc.mockReset(); state.rpc.mockResolvedValue({ data: null, error: null });
  state.results = { makers: { data: { id: MAKER, brand: "Kanjingya Crafts", gst_registered: false, state: "Telangana", published: false }, error: null } };
});

it("lists the maker's products with photos in order, private cost, fees and their photo folder", async () => {
  state.results.products = { data: [{ id: PRODUCT, slug: "brass-diya-abc123", name: "Brass Diya", price_paise: 150000, gst_pct: "0", stock: 4, made_to_order: false,
    dispatch_days: 3, material: "Brass", technique: null, size: null, story: "Hand painted.", corporate_ok: false, status: "changes", review_note: "Add a daylight photo",
    maker_verified: true, submitted_at: null, published_at: null, updated_at: "2026-11-29T10:00:00Z",
    product_images: [{ url: "b.webp", sort: 1 }, { url: "a.webp", sort: 0 }], product_costs: { cost_paise: 60000 } }], error: null };
  state.results.settings = { data: { commission_pct: "12", commission_gst_pct: "18", tcs_pct: "1" }, error: null };
  const body = await (await call("/list")).json();
  expect(body.products[0]).toMatchObject({ name: "Brass Diya", status: "changes", reviewNote: "Add a daylight photo", images: ["a.webp", "b.webp"], costPaise: 60000, gstPct: 0 });
  expect(body.fees).toEqual({ commissionPct: 12, commissionGstPct: 18, tcsPct: 1 });
  expect(body.media.publicBase).toBe(`https://abcd.supabase.co/storage/v1/object/public/maker-media/${MAKER}/`);
  state.role = "buyer";
  expect((await call("/list")).status).toBe(403);
});

it("saves a draft with GST at 0% for a maker who isn't GST-registered, and keeps the making cost private", async () => {
  state.results.products = { data: { id: PRODUCT }, error: null };
  state.results.product_costs = { data: null, error: null };
  const res = await call("", "POST", { name: "Brass Diya", pricePaise: 150000, stock: 4, dispatchDays: 3, factualConfirmation: false, gstPct: 12, costPaise: 60000 });
  expect(res.status).toBe(200);
  expect(state.calls).toContainEqual(["products", "insert", expect.objectContaining({ gst_pct: 0, status: "draft", material: null })]);
  expect(state.calls).toContainEqual(["product_costs", "upsert", { product_id: PRODUCT, cost_paise: 60000 }, { onConflict: "product_id" }]);
});

it("accepts photos only from the maker's own folder", async () => {
  state.rpc.mockResolvedValue({ data: PRODUCT, error: null });
  const own = `https://abcd.supabase.co/storage/v1/object/public/maker-media/${MAKER}/products/a.webp`;
  expect((await call(`/${PRODUCT}/images`, "PUT", { images: [own] })).status).toBe(200);
  const other = await call(`/${PRODUCT}/images`, "PUT", { images: ["https://example.com/a.jpg"] });
  expect(other.status).toBe(400);
  expect((await other.json()).error).toMatch(/Upload photos here/);
});

it("changes stock through the safe function and explains refusals", async () => {
  state.rpc.mockResolvedValue({ data: 0, error: null });
  expect((await (await call(`/${PRODUCT}/stock`, "PATCH", { stock: 0 })).json()).message).toMatch(/sold out/);
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_maker_set_stock", { _product: PRODUCT, _stock: 0 });
  expect((await call(`/${PRODUCT}/stock`, "PATCH", { stock: -2 })).status).toBe(400);
  state.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Not your product" } });
  expect((await call(`/${PRODUCT}/stock`, "PATCH", { stock: 3 })).status).toBe(403);
});

it("updates an existing draft without the shop reference, which makers may not change", async () => {
  state.results.products = { data: { id: PRODUCT }, error: null };
  const res = await call("", "POST", { id: PRODUCT, name: "Brass Diya", pricePaise: 150000, stock: 6, dispatchDays: 4, factualConfirmation: false });
  expect(res.status).toBe(200);
  const update = state.calls.find(c => c[0] === "products" && c[1] === "update")!;
  expect(update[2]).toMatchObject({ stock: 6, dispatch_days: 4 });
  expect(update[2]).not.toHaveProperty("maker_id");
});
