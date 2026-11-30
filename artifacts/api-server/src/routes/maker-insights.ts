/**
 * Maker Insights (roadmap M.10, script 031): a privacy-friendly counter for
 * product views and bag adds from the shop, and the maker's own insights.
 */
import { Router, type IRouter } from "express";
import { rateLimit } from "express-rate-limit";
import { connection, HttpError } from "../lib/supabase";
import { makerShop } from "./maker-products";
import { logger } from "../lib/logger";

const router: IRouter = Router();
// Generous: one shopper browsing quickly; the database counts each product once a day per visitor anyway.
const counts = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false, message: { ok: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post("/track/product", counts, async (req, res): Promise<void> => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const product = typeof b.productId === "string" && UUID.test(b.productId) ? b.productId : null;
  const kind = b.kind === "view" || b.kind === "bag" ? b.kind : null;
  const visitor = typeof b.visitor === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(b.visitor) ? b.visitor : null;
  if (!product || !kind || !visitor) { res.status(204).end(); return; }
  // With a sign-in, the database can leave out a maker's visits to their own pieces.
  const auth = req.get("authorization");
  const token = auth && /^Bearer [^.]+\.[^.]+\.[^.]+$/i.test(auth) ? auth.slice(7) : undefined;
  try {
    const r = await connection(token).rpc("baksa_track_product", { _product: product, _kind: kind, _source: typeof b.source === "string" ? b.source.slice(0, 20) : "other", _visitor: visitor });
    if (r.error && !["PGRST202", "42883"].includes(r.error.code ?? "")) logger.warn({ code: r.error.code }, "product count refused");
  } catch { /* counting must never get in a shopper's way */ }
  res.status(204).end();
});

router.get("/maker/insights", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const { db } = await makerShop(req);
  const now = new Date(Date.now() + 5.5 * 3600_000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const period = req.query.period === "3months" ? "3months" : req.query.period === "year" ? "year" : "month";
  const from = period === "month" ? `${iso(now).slice(0, 7)}-01`
    : period === "3months" ? iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)))
    : `${now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1}-04-01`; // Indian financial year
  const r = await db.rpc("baksa_maker_insights", { _from: from });
  if (r.error) {
    logger.warn({ code: r.error.code, message: r.error.message }, "maker insights refused");
    if (["PGRST202", "42883"].includes(r.error.code ?? "")) throw new HttpError(503, "Run script 031 (maker insights) in Supabase first.");
    throw new HttpError(502, "Your insights could not be loaded. Please try again.");
  }
  res.json({ period, ...(r.data as object) });
});
export default router;
