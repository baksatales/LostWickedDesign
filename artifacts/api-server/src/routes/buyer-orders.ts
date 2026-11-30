/**
 * The buyer's "My orders" (roadmap 2.10, script 028): their own paid or
 * refunded purchases, each piece with its maker, progress and tracking.
 */
import { Router, type IRouter } from "express";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.get("/account/orders", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const { db } = await identity(req);
  const r = await db.rpc("baksa_buyer_orders");
  if (r.error) {
    logger.warn({ code: r.error.code, message: r.error.message }, "buyer orders refused");
    if (["PGRST202", "42883"].includes(r.error.code ?? "")) throw new HttpError(503, "Run script 028 (buyer orders) in Supabase first.");
    if (r.error.code === "42501") throw new HttpError(401, "Sign in to see your orders.");
    throw new HttpError(502, "Your orders could not be loaded. Please try again.");
  }
  res.json({ orders: r.data ?? [] });
});
export default router;
