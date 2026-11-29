import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

// Contact form and admin inbox with substituted database connections.
const state = vi.hoisted(() => ({ service: vi.fn(), admin: vi.fn(), role: "admin", configured: true }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  return { ...actual,
    serviceConfigured: () => state.configured,
    serviceConnection: () => ({ rpc: state.service }),
    identity: async (req: Request) => {
      if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
      return { db: { rpc: state.admin }, roles: [state.role], user: { id: "admin" } };
    } };
});
import app from "../src/app";

const ID = "30000000-0000-4000-8000-000000000001";
let server: Server, base: string;
const send = (body: unknown, ip = "10.1.0.1") => fetch(`${base}/contact`, { method: "POST",
  headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
const asAdmin = (path: string, method = "GET", body?: unknown) => fetch(`${base}${path}`, { method,
  headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const GOOD = { topic: "order", name: "Asha", reach: "98765 43210", orderRef: "BT-261128-abc123", message: "Where is my parcel?" };

beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  state.configured = true; state.role = "admin";
  state.service.mockReset(); state.service.mockResolvedValue({ error: null, data: "BT-MSG-A1B2C3" });
  state.admin.mockReset(); state.admin.mockResolvedValue({ error: null, data: [] });
});

it("saves a message without signing in and returns its reference", async () => {
  const res = await send(GOOD);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toMatchObject({ ref: "BT-MSG-A1B2C3", message: expect.stringMatching(/2–3 hours/) });
  expect(state.service).toHaveBeenCalledWith("baksa_contact_submit", { _topic: "order", _name: "Asha", _reach: "98765 43210",
    _order_ref: "BT-261128-abc123", _message: "Where is my parcel?" });
});

it("asks for a way to reply, rejects bad input, and quietly drops bots", async () => {
  expect((await send({ ...GOOD, reach: "call me" }, "10.1.0.2")).status).toBe(400);
  expect((await send({ ...GOOD, topic: "spam" }, "10.1.0.2")).status).toBe(400);
  expect((await send({ ...GOOD, message: "   " }, "10.1.0.2")).status).toBe(400);
  expect((await send({ ...GOOD, reach: "asha@example.in" }, "10.1.0.3")).status).toBe(200);
  const bot = await send({ ...GOOD, website: "http://spam.example" }, "10.1.0.4");
  expect(bot.status).toBe(200);
  expect(state.service).toHaveBeenCalledTimes(1); // only the real email message was saved
});

it("says so plainly when messages can't be saved", async () => {
  state.configured = false;
  expect((await send(GOOD, "10.1.0.5")).status).toBe(503);
  state.configured = true; state.service.mockResolvedValue({ error: { code: "42P01" }, data: null });
  const res = await send(GOOD, "10.1.0.5");
  expect(res.status).toBe(503);
  expect((await res.json()).error).toMatch(/WhatsApp or email/);
});

it("limits each visitor to 5 messages per 15 minutes", async () => {
  const codes: number[] = [];
  for (let i = 0; i < 6; i++) codes.push((await send(GOOD, "10.1.0.9")).status);
  expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
});

it("shows and updates the inbox only for the operator", async () => {
  state.admin.mockImplementation(async (name: string) => ({ error: null, data: name === "baksa_admin_contact_messages"
    ? [{ id: ID, ref: "BT-MSG-A1B2C3", topic: "order", name: "Asha", reach: "9876543210", orderRef: "", message: "Hi", status: "new", note: "", createdAt: "2026-11-29T05:00:00Z", updatedAt: "2026-11-29T05:00:00Z" }]
    : null }));
  let res = await asAdmin("/admin/messages");
  expect(res.status).toBe(200);
  expect((await res.json()).messages).toHaveLength(1);
  res = await asAdmin(`/admin/messages/${ID}`, "PATCH", { status: "replied", note: "Called back" });
  expect(await res.json()).toEqual({ id: ID, message: "Marked as replied." });
  expect(state.admin).toHaveBeenCalledWith("baksa_admin_contact_update", { _id: ID, _status: "replied", _note: "Called back" });
  expect((await asAdmin(`/admin/messages/${ID}`, "PATCH", { status: "deleted" })).status).toBe(400);
  expect((await fetch(`${base}/admin/messages`)).status).toBe(401);
  for (const role of ["maker", "buyer"]) { state.role = role; expect((await asAdmin("/admin/messages")).status).toBe(403); }
});
