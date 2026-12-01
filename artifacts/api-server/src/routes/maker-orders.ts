/**
 * Maker Orders (roadmap 2.9). A maker sees only their own paid orders
 * (baksa_maker_order_feed, script 022) and moves each one along through
 * baksa_fulfil_order: packed → dispatched (courier + tracking), or delayed /
 * problem with a note. Only the Baksa team can mark an order delivered.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { GetMakerOrdersResponse, UpdateMakerOrderBody, UpdateMakerOrderParams, UpdateMakerOrderResponse } from "@workspace/api-zod";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";
import { notifyStep } from "../lib/order-emails";

const router: IRouter = Router();
router.use("/maker/orders", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

async function maker(req: Request) {
  const who = await identity(req);
  if (!who.roles.some(r => r === "maker" || r === "admin")) throw new HttpError(403, "Only a Baksa maker account can see maker orders.");
  return who;
}
function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "maker orders database refusal");
  if (error.code === "42501") throw new HttpError(403, "This order is not one of yours.");
  if (["40001", "BK409"].includes(error.code ?? "")) {
    throw new HttpError(409, error.message === "Payment is not confirmed"
      ? "This order is not paid, so it cannot be packed or sent."
      : "That step is not possible from the order's current state. Refresh and try again.");
  }
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 022 (maker orders) in Supabase first.");
  throw new HttpError(502, `${fallback} (ref ${error.code || "none"})`);
}

router.get("/maker/orders", async (req, res): Promise<void> => {
  const { db } = await maker(req);
  const result = await db.rpc("baksa_maker_order_feed");
  dbError(result.error, "Your orders could not be loaded.");
  res.json(GetMakerOrdersResponse.parse({ orders: result.data ?? [] }));
});

router.patch("/maker/orders/:id", writes, async (req, res): Promise<void> => {
  const { db } = await maker(req);
  const params = UpdateMakerOrderParams.safeParse(req.params);
  const body = UpdateMakerOrderBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(k => !["status", "trackingNumber", "carrier", "note"].includes(k))) {
    throw new HttpError(400, "Check the order step, courier, tracking number and note.");
  }
  const v = body.data;
  if (v.status === "delivered") throw new HttpError(403, "The Baksa team marks orders delivered once the courier confirms it.");
  if (v.status === "dispatched" && (!v.carrier.trim() || !v.trackingNumber.trim())) throw new HttpError(400, "Add the courier and tracking number before marking it sent.");
  if ((v.status === "delayed" || v.status === "problem") && !v.note.trim()) throw new HttpError(400, "Add a short note so the Baksa team and the buyer know what's happening.");
  const result = await db.rpc("baksa_fulfil_order", {
    _order: params.data.id, _status: v.status, _tracking: v.trackingNumber.trim(), _carrier: v.carrier.trim(), _note: v.note.trim(),
  });
  dbError(result.error, "The order could not be updated. Nothing was changed.");
  void notifyStep(params.data.id, v.status); // the buyer's email (script 042)
  const label: Record<string, string> = { packed: "Marked packed. Next, book the courier and add the tracking number.",
    dispatched: "Marked sent. The buyer can now follow it on Track an order.", delayed: "Marked delayed. The Baksa team has your note.",
    problem: "Reported to the Baksa team with your note." };
  res.json(UpdateMakerOrderResponse.parse({ id: params.data.id, message: label[v.status] }));
});
export default router;
