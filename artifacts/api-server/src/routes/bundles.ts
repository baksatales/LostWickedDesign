/**
 * Bundles (bug #16, script 041): 2–6 pieces from one maker at one price.
 * Shoppers see live bundles; makers make bundles of their own pieces (reviewed
 * first); the Baksa team reviews, pauses and can make bundles for any maker.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { connection, identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";
import { makerShop } from "./maker-products";

const router: IRouter = Router();
const writes = rateLimit({ windowMs: 60_000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "Please wait a moment and try again." } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const MISSING = ["PGRST202", "42883", "42P01"];

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "bundles refused");
  if (MISSING.includes(error.code ?? "")) throw new HttpError(503, "Run script 041 (bundles) in Supabase first.");
  if (error.code === "42501") throw new HttpError(403, "You can only change bundles for your own shop.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  if (error.code === "P0002") throw new HttpError(404, "That bundle no longer exists.");
  throw new HttpError(502, fallback);
}
async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can do this.");
  return who;
}
/** The bundle form: name, description, price in paise, pieces [{productId, qty}]. */
function form(body: Record<string, unknown>) {
  const items = Array.isArray(body.items) ? body.items.slice(0, 6).map(x => {
    const r = (x ?? {}) as Record<string, unknown>;
    return { productId: uuid(r.productId), qty: Number.isInteger(r.qty) ? Math.min(10, Math.max(1, r.qty as number)) : 1 };
  }) : [];
  if (items.some(x => !x.productId)) throw new HttpError(400, "Choose the pieces for the bundle again.");
  const price = Number(body.pricePaise);
  if (!Number.isInteger(price) || price <= 0) throw new HttpError(400, "Enter the bundle price.");
  return { _name: text(body.name, 80), _blurb: text(body.blurb, 400), _price: price, _items: items, _submit: body.submit === true };
}

// Shoppers --------------------------------------------------------------------
router.get("/bundles", async (_req, res): Promise<void> => {
  res.set("Cache-Control", "public, max-age=60");
  const r = await connection().rpc("baksa_public_bundles");
  if (r.error) { if (!MISSING.includes(r.error.code ?? "")) logger.warn({ code: r.error.code }, "public bundles"); res.json({ bundles: [] }); return; }
  res.json({ bundles: r.data ?? [] });
});

// Makers ----------------------------------------------------------------------
router.get("/maker/bundles", async (req, res): Promise<void> => {
  const { db, shop } = await makerShop(req);
  const r = await db.rpc("baksa_maker_bundles", { _maker: shop.id }); dbError(r.error, "Your bundles could not be loaded.");
  res.set("Cache-Control", "private, no-store"); res.json({ makerId: shop.id, bundles: r.data ?? [] });
});
router.post("/maker/bundles", writes, async (req, res): Promise<void> => {
  const { db, shop } = await makerShop(req);
  const r = await db.rpc("baksa_bundle_save", { _id: null, _maker: shop.id, ...form(req.body ?? {}) }); dbError(r.error, "The bundle could not be saved.");
  res.json({ bundle: r.data });
});
router.put("/maker/bundles/:id", writes, async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "That bundle no longer exists.");
  const r = await db.rpc("baksa_bundle_save", { _id: id, _maker: null, ...form(req.body ?? {}) }); dbError(r.error, "The bundle could not be saved.");
  res.json({ bundle: r.data });
});
router.post("/maker/bundles/:id/pause", writes, async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const r = await db.rpc("baksa_bundle_pause", { _id: uuid(req.params.id), _paused: req.body?.paused === true }); dbError(r.error, "That didn’t work. Please try again.");
  res.json({ bundle: r.data });
});
router.delete("/maker/bundles/:id", writes, async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const r = await db.rpc("baksa_bundle_delete", { _id: uuid(req.params.id) }); dbError(r.error, "The bundle could not be removed.");
  res.json({ message: "Bundle removed." });
});

// Baksa team ------------------------------------------------------------------
router.get("/admin/content/bundles", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const [b, m] = await Promise.all([
    db.rpc("baksa_admin_bundles"),
    db.from("makers").select("id,brand").order("brand"),
  ]);
  dbError(b.error, "Bundles could not be loaded.");
  res.set("Cache-Control", "private, no-store"); res.json({ bundles: b.data ?? [], makers: m.data ?? [] });
});
// The pieces an admin can choose from for one maker (live ones only).
router.get("/admin/content/bundles/pieces/:maker", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const maker = uuid(req.params.maker); if (!maker) { res.json({ pieces: [] }); return; }
  const r = await db.from("products").select("id,name,price_paise,stock,product_images(url,sort)").eq("maker_id", maker).eq("status", "live").order("name");
  if (r.error) throw new HttpError(502, "The pieces could not be loaded.");
  type Row = { id: string; name: string; price_paise: number; stock: number; product_images?: { url: string; sort: number }[] };
  res.json({ pieces: (r.data as Row[] ?? []).map(p => ({ id: p.id, name: p.name, pricePaise: p.price_paise, stock: p.stock,
    image: [...(p.product_images ?? [])].sort((a, z) => a.sort - z.sort)[0]?.url ?? "" })) });
});
router.post("/admin/content/bundles", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const maker = uuid(req.body?.makerId); if (!maker) throw new HttpError(400, "Choose the maker first.");
  const r = await db.rpc("baksa_bundle_save", { _id: null, _maker: maker, ...form(req.body ?? {}) }); dbError(r.error, "The bundle could not be saved.");
  res.json({ bundle: r.data });
});
router.put("/admin/content/bundles/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_bundle_save", { _id: uuid(req.params.id), _maker: null, ...form(req.body ?? {}) }); dbError(r.error, "The bundle could not be saved.");
  res.json({ bundle: r.data });
});
router.post("/admin/content/bundles/:id/review", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_bundle_review", { _id: uuid(req.params.id), _approve: req.body?.approve === true, _note: text(req.body?.note, 500) });
  dbError(r.error, "The review could not be saved.");
  res.json({ bundle: r.data });
});
router.post("/admin/content/bundles/:id/pause", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_bundle_pause", { _id: uuid(req.params.id), _paused: req.body?.paused === true }); dbError(r.error, "That didn’t work. Please try again.");
  res.json({ bundle: r.data });
});
router.delete("/admin/content/bundles/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_bundle_delete", { _id: uuid(req.params.id) }); dbError(r.error, "The bundle could not be removed.");
  res.json({ message: "Bundle removed." });
});

export default router;
