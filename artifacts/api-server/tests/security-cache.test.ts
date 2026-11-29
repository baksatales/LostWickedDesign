import { afterEach, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

it("asks the database for the security revision once a minute, not on every request", async () => {
  vi.stubEnv("VITEST", "");
  vi.stubEnv("SUPABASE_URL", "https://abcdefghijklmnop.supabase.co");
  vi.stubEnv("SUPABASE_ANON_KEY", "sb_publishable_test");
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => { calls++; return new Response("1", { status: 200, headers: { "content-type": "application/json" } }); }));
  const { securityReady } = await import("../src/lib/supabase");
  const results = await Promise.all(Array.from({ length: 20 }, () => securityReady()));
  expect(results.every(Boolean)).toBe(true);
  expect(await securityReady()).toBe(true);
  expect(calls).toBe(1);
});

it("does not remember a failed check", async () => {
  vi.stubEnv("VITEST", "");
  vi.stubEnv("SUPABASE_URL", "https://abcdefghijklmnop.supabase.co");
  vi.stubEnv("SUPABASE_ANON_KEY", "sb_publishable_test");
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => { calls++; return new Response("0", { status: 200, headers: { "content-type": "application/json" } }); }));
  const { securityReady } = await import("../src/lib/supabase");
  expect(await securityReady()).toBe(false);
  expect(await securityReady()).toBe(false);
  expect(calls).toBe(2);
});
