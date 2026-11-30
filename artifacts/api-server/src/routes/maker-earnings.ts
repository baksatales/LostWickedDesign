/**
 * Maker Earnings (roadmap M.8, script 027): every paid order line with its
 * money split and where the money is (in progress, return window, due, paid,
 * refunded). Read-only; payouts themselves run through Razorpay Route.
 */
import { Router, type IRouter } from "express";
import { HttpError } from "../lib/supabase";
import { makerShop } from "./maker-products";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.get("/maker/earnings", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const { db } = await makerShop(req);
  const r = await db.rpc("baksa_maker_earnings");
  if (r.error) {
    logger.warn({ code: r.error.code, message: r.error.message }, "maker earnings refused");
    if (["PGRST202", "42883"].includes(r.error.code ?? "")) throw new HttpError(503, "Run script 027 (maker earnings) in Supabase first.");
    if (r.error.code === "42501") throw new HttpError(403, "No maker shop is linked to this account.");
    throw new HttpError(502, "Your earnings could not be loaded. Please try again.");
  }
  res.json(r.data);
});
export default router;
