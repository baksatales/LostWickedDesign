import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

const state = vi.hoisted(() => ({ rpc: vi.fn(), role: "admin" }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return { ...actual, identity: async (req: Request) => {
    if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
    return { db: { rpc: state.rpc }, roles: [state.role], user: { id: "admin" } };
  } };
});
import app from "../src/app";

const ID = "20000000-0000-4000-8000-000000000020";
let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown) => fetch(base + path, { method,
  headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/makers`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { state.role = "admin"; state.rpc.mockReset(); state.rpc.mockResolvedValue({ error: null, data: null }); });

it("lists makers and saves category and spotlight for the operator only", async () => {
  state.rpc.mockResolvedValueOnce({ error: null, data: [{ id: ID, brand: "Tathaastu", founder: "Ritu", craft: "Soy wax", city: "Gurugram",
    category: null, published: true, spotlight: false, sponsored: false, hasPhoto: false, hasStory: true, liveProducts: 12 }] });
  expect((await (await call("/directory")).json()).makers[0]).toMatchObject({ brand: "Tathaastu", liveProducts: 12 });
  const res = await call(`/${ID}/listing`, "PATCH", { category: "home", spotlight: true, sponsored: true });
  expect(await res.json()).toEqual({ id: ID, message: "Saved. In the spotlight, labelled Sponsored." });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_set_maker_listing", { _maker: ID, _category: "home", _spotlight: true, _sponsored: true });
  await call(`/${ID}/listing`, "PATCH", { category: null, spotlight: false, sponsored: true });
  expect(state.rpc).toHaveBeenLastCalledWith("baksa_admin_set_maker_listing", { _maker: ID, _category: null, _spotlight: false, _sponsored: false });
  expect((await call(`/${ID}/listing`, "PATCH", { category: "toys", spotlight: false, sponsored: false })).status).toBe(400);
  for (const role of ["maker", "buyer"]) { state.role = role; expect((await call("/directory")).status).toBe(403); }
});

it("explains database refusals in plain words", async () => {
  state.rpc.mockResolvedValue({ error: { code: "P0001", message: "Only a published maker can be in the spotlight." }, data: null });
  const res = await call(`/${ID}/listing`, "PATCH", { category: "home", spotlight: true, sponsored: false });
  expect(res.status).toBe(409);
  expect((await res.json()).error).toMatch(/published maker/);
  state.rpc.mockResolvedValue({ error: { code: "PGRST202" }, data: null });
  expect((await (await call("/directory")).json()).error).toMatch(/script 017/);
});
