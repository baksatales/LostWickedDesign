import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "express";

const state = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), select: vi.fn(), role: "buyer" }));
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  const from = () => ({
    insert: (row: unknown) => ({ select: () => ({ single: () => state.insert(row) }) }),
    select: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: () => state.select() }) }) }) }),
  });
  return { ...actual, identity: async (req: Request) => {
    if (!req.get("authorization")) throw new actual.HttpError(401, "Sign in");
    return { db: { rpc: state.rpc, from }, roles: [state.role], user: { id: "u1" } };
  } };
});
import app from "../src/app";

const ID = "40000000-0000-4000-8000-000000000040";
let server: Server, base: string;
const call = (path: string, method = "GET", body?: unknown) => fetch(base + path, { method,
  headers: { authorization: "Bearer signed.fixture.jwt", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const form = { brand: "Kanjingya Crafts", contactName: "Asha K", phone: "9123456789", craft: "Hand-painted brass", about: "We paint brass by hand.",
  city: "Hyderabad", state: "Telangana", gstRegistered: false, applicantType: "women_led", priceRange: "₹500 – ₹5,000", link: "https://instagram.com/kanjingya" };
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { state.role = "buyer"; state.rpc.mockReset(); state.insert.mockReset(); state.select.mockReset();
  state.insert.mockResolvedValue({ data: { id: ID }, error: null }); state.select.mockResolvedValue({ data: null, error: null }); });

it("saves an application with the new details, for the signed-in account", async () => {
  const res = await call("/applications", "POST", form);
  expect(res.status).toBe(201);
  expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ applicant_user_id: "u1", applicant_type: "women_led", about: "We paint brass by hand.",
    price_range: "₹500 – ₹5,000", gst_registered: false, gstin: null, status: "pending" }));
});

it("checks GSTIN and refuses a second open application in plain words", async () => {
  expect((await call("/applications", "POST", { ...form, gstRegistered: true, gstin: "07ABCDE1234" })).status).toBe(400);
  await call("/applications", "POST", { ...form, gstRegistered: true, gstin: "07abcde1234f1z5" });
  expect(state.insert).toHaveBeenLastCalledWith(expect.objectContaining({ gstin: "07ABCDE1234F1Z5" }));
  state.insert.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate" } });
  const dup = await call("/applications", "POST", form);
  expect(dup.status).toBe(409);
  expect((await dup.json()).error).toMatch(/already have an application/);
});

it("tells an applicant where their application stands", async () => {
  state.select.mockResolvedValue({ data: { id: ID, status: "call", brand: "Kanjingya Crafts", created_at: "2026-11-29T10:00:00Z" }, error: null });
  expect(await (await call("/applications/mine")).json()).toEqual({ application: { id: ID, status: "call", brand: "Kanjingya Crafts", createdAt: "2026-11-29T10:00:00Z" } });
});

it("lists applications for the Baksa team only, and explains approval refusals", async () => {
  expect((await call("/admin/applications")).status).toBe(403);
  state.role = "admin";
  state.rpc.mockResolvedValueOnce({ data: [{ id: ID, brand: "Kanjingya Crafts", email: "a@b.c" }], error: null });
  expect((await (await call("/admin/applications")).json()).applications[0]).toMatchObject({ brand: "Kanjingya Crafts" });
  state.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "The applicant must verify their email address before approval" } });
  const refused = await call(`/admin/applications/${ID}`, "PATCH", { decision: "approved", note: "" });
  expect(refused.status).toBe(409);
  expect((await refused.json()).error).toMatch(/verify their email/);
  state.rpc.mockResolvedValueOnce({ data: ID, error: null });
  expect((await (await call(`/admin/applications/${ID}`, "PATCH", { decision: "approved", note: "" })).json()).message).toMatch(/maker portal/);
});
