import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

const state = vi.hoisted(() => ({ rpc: vi.fn(), role: "maker" }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return { ...actual, identity: async (req: Request) => {
    if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
    return { db: { rpc: state.rpc }, roles: [state.role], user: { id: "maker" } };
  } };
});
import app from "../src/app";

const ID = "30000000-0000-4000-8000-000000000030";
let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown) => fetch(base + path, { method,
  headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const step = (status: string, extra: Record<string, string> = {}) => ({ status, trackingNumber: "", carrier: "", note: "", ...extra });
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/maker/orders`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { state.role = "maker"; state.rpc.mockReset(); state.rpc.mockResolvedValue({ error: null, data: null }); });

it("lists the maker's orders and moves one along through the fixed steps", async () => {
  state.rpc.mockResolvedValueOnce({ error: null, data: [{ id: ID, ref: "BT-261129-05fc14", status: "new", productName: "Blue Lotus Pond" }] });
  const list = await call("");
  expect(list.headers.get("cache-control")).toBe("no-store");
  expect((await list.json()).orders[0]).toMatchObject({ ref: "BT-261129-05fc14" });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_maker_order_feed");
  expect(await (await call(`/${ID}`, "PATCH", step("packed"))).json()).toMatchObject({ message: /Marked packed/ });
  await call(`/${ID}`, "PATCH", step("dispatched", { carrier: " Delhivery ", trackingNumber: " DL123 " }));
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_fulfil_order", { _order: ID, _status: "dispatched", _tracking: "DL123", _carrier: "Delhivery", _note: "" });
});

it("refuses steps a maker cannot take, before touching the database", async () => {
  expect((await call(`/${ID}`, "PATCH", step("delivered"))).status).toBe(403);
  expect((await call(`/${ID}`, "PATCH", step("dispatched", { carrier: "Delhivery" }))).status).toBe(400);
  expect((await call(`/${ID}`, "PATCH", step("problem"))).status).toBe(400);
  expect((await call(`/${ID}`, "PATCH", { ...step("packed"), price: 1 })).status).toBe(400);
  expect(state.rpc).not.toHaveBeenCalled();
  state.role = "buyer";
  expect((await call("")).status).toBe(403);
});

it("explains database refusals in plain words", async () => {
  state.rpc.mockResolvedValue({ error: { code: "BK409", message: "Invalid order transition" }, data: null });
  const res = await call(`/${ID}`, "PATCH", step("packed"));
  expect(res.status).toBe(409);
  expect((await res.json()).error).toMatch(/not possible from the order's current state/);
  state.rpc.mockResolvedValue({ error: { code: "42501", message: "Order unavailable" }, data: null });
  expect((await call(`/${ID}`, "PATCH", step("packed"))).status).toBe(403);
  state.rpc.mockResolvedValue({ error: { code: "PGRST202" }, data: null });
  expect((await (await call("")).json()).error).toMatch(/script 022/);
});
