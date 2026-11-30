/**
 * Admin Overview and Products on real data (roadmap A.2, A.7, script 034).
 */
import { Router, type IRouter, type Request } from "express";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can see this.");
  return who;
}
function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "admin dashboard refused");
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 034 (admin overview and products) in Supabase first.");
  throw new HttpError(502, fallback);
}
router.get("/admin/dashboard", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_overview"); dbError(r.error, "The overview could not be loaded.");
  res.json(r.data);
});
router.get("/admin/catalogue", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_products"); dbError(r.error, "Products could not be loaded.");
  res.json({ products: r.data ?? [] });
});
export default router;
