import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

// Saved-address routes with a substituted database adapter. Real RLS is not
// established here; these tests pin the request validation and ownership scope.
const state = vi.hoisted(() => ({ inserted: [] as Record<string, unknown>[], filters: [] as [string, unknown][] }));
const BUYER = "20000000-0000-4000-8000-000000000003";
const row = { id: "20000000-0000-4000-8000-000000000043", full_name: "Asha Rao", phone: "9876543210", house: "12",
  road: "Lodhi Road", pincode: "110003", city: null, state: "Delhi", is_default: true };
function table() {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = (column: string, value: unknown) => { state.filters.push([column, value]); return chain; };
  chain.order = () => chain;
  chain.limit = async () => ({ data: [row], error: null });
  chain.insert = (values: Record<string, unknown>) => { state.inserted.push(values); return chain; };
  chain.single = async () => ({ data: { ...row, ...state.inserted.at(-1) }, error: null });
  return chain;
}
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return { ...actual, salesDevelopmentAuthorized: () => true,
    identity: async (req: Request) => {
      if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
      return { db: { from: () => table(), rpc: vi.fn() }, roles: ["buyer"], user: { id: BUYER } };
    } };
});
import app from "../src/app";
let server: Server, base: string;
const headers = { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" };
const valid = { fullName: "Asha Rao", phone: "9876543210", house: "12", road: "Lodhi Road", pincode: "110003" };
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sales/addresses`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { state.inserted = []; state.filters = []; });

it("lists only the signed-in buyer's addresses", async () => {
  const response = await fetch(base, { headers });
  expect(await response.json()).toEqual({ addresses: [expect.objectContaining({ fullName: "Asha Rao", state: "Delhi", city: "" })] });
  expect(state.filters).toContainEqual(["user_id", BUYER]);
});

it("saves an address for the buyer with the state derived from the PIN code", async () => {
  const response = await fetch(base, { method: "POST", headers, body: JSON.stringify({ ...valid, city: "New Delhi" }) });
  expect(response.status).toBe(200);
  expect(state.inserted[0]).toMatchObject({ user_id: BUYER, state: "Delhi", city: "New Delhi", is_default: true });
});

it("rejects bad details, client-chosen owners/states and sample sessions", async () => {
  for (const body of [{ ...valid, phone: "12345" }, { ...valid, pincode: "000000" }, { ...valid, fullName: "" },
    { ...valid, userId: "someone-else" }, { ...valid, state: "Goa" }]) {
    expect((await fetch(base, { method: "POST", headers, body: JSON.stringify(body) })).status).toBe(400);
  }
  const sample = { authorization: "Bearer sample-token", "content-type": "application/json" };
  expect((await fetch(base, { method: "POST", headers: sample, body: JSON.stringify(valid) })).status).toBe(401);
  expect(state.inserted).toHaveLength(0);
});
