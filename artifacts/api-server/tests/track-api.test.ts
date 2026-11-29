import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

// Public order tracking with a substituted server-side database connection.
const state = vi.hoisted(() => ({ rpc: vi.fn(), configured: true }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return { ...actual, serviceConfigured: () => state.configured, serviceConnection: () => ({ rpc: state.rpc }) };
});
import app from "../src/app";

const ORDER = { ref: "BT-261128-a1b2c3", status: "dispatched", orderedAt: "2026-11-28T10:00:00Z", productName: "Blue Lotus Pond",
  quantity: 1, maker: "Tathaastu", city: "Gurugram", carrier: "Delhivery", trackingNumber: "TRK777", deliveredOn: null,
  events: [{ status: "packed", at: "2026-11-28T12:00:00Z" }, { status: "dispatched", at: "2026-11-29T09:00:00Z" }] };
let server: Server, base: string;
const track = (body: unknown, ip = "10.0.0.1") => fetch(base, { method: "POST",
  headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });

beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/orders/track`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { state.configured = true; state.rpc.mockReset(); state.rpc.mockResolvedValue({ error: null, data: ORDER }); });

it("shows a matching order without signing in, passing a clean 10-digit phone", async () => {
  const res = await track({ orderNumber: "BT-261128-a1b2c3", phone: "+91 98765 43210" });
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toMatchObject({ ref: ORDER.ref, status: "dispatched", trackingNumber: "TRK777" });
  expect(state.rpc).toHaveBeenCalledWith("baksa_track_order", { _order_no: "BT-261128-a1b2c3", _phone: "9876543210" });
});

it("gives one plain answer for a wrong number or phone, and checks input first", async () => {
  state.rpc.mockResolvedValue({ error: null, data: null });
  let res = await track({ orderNumber: "BT-261128-zzzzzz", phone: "9876543210" }, "10.0.0.2");
  expect(res.status).toBe(404);
  expect((await res.json()).error).toMatch(/couldn't find an order/);
  res = await track({ orderNumber: "BT-1", phone: "12345" }, "10.0.0.2");
  expect(res.status).toBe(400);
  res = await track({ orderNumber: "BT-261128-a1b2c3", phone: "1234567890" }, "10.0.0.2"); // not an Indian mobile
  expect(res.status).toBe(400);
  expect(state.rpc).toHaveBeenCalledTimes(1);
});

it("says so plainly when tracking isn't set up or the database fails", async () => {
  state.configured = false;
  expect((await track({ orderNumber: "BT-261128-a1b2c3", phone: "9876543210" }, "10.0.0.3")).status).toBe(503);
  state.configured = true; state.rpc.mockResolvedValue({ error: { code: "PGRST202" }, data: null });
  expect((await track({ orderNumber: "BT-261128-a1b2c3", phone: "9876543210" }, "10.0.0.3")).status).toBe(503);
});

it("limits guessing to 10 lookups per 15 minutes", async () => {
  const codes: number[] = [];
  for (let i = 0; i < 11; i++) codes.push((await track({ orderNumber: "BT-261128-a1b2c3", phone: "9876543210" }, "10.0.0.9")).status);
  expect(codes.slice(0, 10).every(c => c === 200)).toBe(true);
  expect(codes[10]).toBe(429);
});
