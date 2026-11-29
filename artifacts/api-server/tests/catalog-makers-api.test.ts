import { beforeAll, afterAll, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { makerSlug } from "../src/lib/catalog";

// The live catalogue's maker details with a substituted public database connection.
const state = vi.hoisted(() => ({ migrated: true, page: true, selects: [] as string[] }));
const MAKERS = [
  { id: "m-1111-aaaa", brand: "Tathaastu", craft: "Soy wax florals", tagline: "Made slowly", story: "It began at home.", bio: "", hero_image_url: "",
    gst_registered: true, state: "Delhi", published: true, display_name: "Ritu", city: "Gurugram", techniques: ["Hand-poured"], instagram: "tathaastu",
    olive_green: true, trusted: true, category: "home", spotlight: true, spotlight_sponsored: true },
  { id: "m-2222-bbbb", brand: "The Mushhk Co.", craft: "Self-care", tagline: "", story: "", bio: "Boxes of calm.", hero_image_url: "",
    gst_registered: true, state: "Haryana", published: true, display_name: null, city: null, techniques: null, instagram: null,
    olive_green: false, trusted: false, category: "spa", spotlight: false, spotlight_sponsored: true },
];
vi.mock("../src/lib/supabase", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/lib/supabase")>();
  const table = (name: string) => ({
    select: (fields: string) => ({
      eq: async () => {
        if (name === "products") return { data: [], error: null };
        state.selects.push(fields);
        if (!state.page && fields.includes("started_year")) return { data: null, error: { code: "42703", message: "column makers.started_year does not exist" } };
        if (!state.migrated && fields.includes("spotlight")) return { data: null, error: { code: "42703", message: "column makers.category does not exist" } };
        const strip = (m: Record<string, unknown>) => state.migrated ? m : Object.fromEntries(Object.entries(m).filter(([k]) => !["category", "spotlight", "spotlight_sponsored"].includes(k)));
        return { data: MAKERS.map(strip), error: null };
      },
    }),
  });
  return { ...actual, securityReady: async () => true, connection: () => ({ from: table }) };
});
import app from "../src/app";

let server: Server, base: string;
beforeAll(async () => {
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/catalog`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => { state.migrated = true; state.page = true; state.selects = []; });

it("gives makers readable addresses", () => {
  expect(makerSlug("The Mushhk Co.")).toBe("the-mushhk-co");
  expect(makerSlug("Rangika Studio & Co")).toBe("rangika-studio-and-co");
  expect(makerSlug("Kalā Samāgam")).toBe("kala-samagam");
});

it("sends each maker's public profile, category and spotlight", async () => {
  const body = await (await fetch(base)).json();
  expect(body.sample).toBe(false);
  expect(body.makers[0]).toMatchObject({ slug: "tathaastu", founder: "Ritu", city: "Gurugram", techniques: ["Hand-poured"],
    oliveGreen: true, verified: true, category: "home", spotlight: true, sponsored: true });
  // Unknown categories are dropped; "sponsored" never shows without the spotlight; city falls back to state.
  expect(body.makers[1]).toMatchObject({ slug: "the-mushhk-co", founder: "", city: "Haryana", story: "Boxes of calm.", category: null, spotlight: false, sponsored: false });
});

it("keeps the shop working before migration 017 has been run", async () => {
  state.migrated = false;
  const res = await fetch(base);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.makers.map((m: { slug: string }) => m.slug)).toEqual(["tathaastu", "the-mushhk-co"]);
  expect(body.makers[0]).toMatchObject({ category: null, spotlight: false });
  expect(state.selects).toHaveLength(3); // with the page fields (025), with the directory fields (017), then the base fields
});

it("keeps categories and the spotlight when script 017 has run but 025 hasn't", async () => {
  state.page = false;
  const body = await (await fetch(base)).json();
  expect(body.makers[0]).toMatchObject({ category: "home", spotlight: true, startedYear: null, workshopImages: [] });
  expect(state.selects).toHaveLength(2);
});
