/**
 * Public order tracking (roadmap P.14). A shopper sees one order's progress
 * only when the order number and the delivery phone number both match.
 * Lookups are rate-limited so numbers cannot be guessed.
 */
import { Router, type IRouter } from "express";
import { rateLimit } from "express-rate-limit";
import { TrackOrderBody, TrackOrderResponse } from "@workspace/api-zod";
import { serviceConfigured, serviceConnection, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const NOT_FOUND = "We couldn't find an order with that number and phone number. Check both and try again.";

const lookups = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many tries. Please wait 15 minutes, or contact us and we'll find your order." } });

router.post("/orders/track", lookups, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const parsed = TrackOrderBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Enter your order number and the phone number you gave at checkout.");
    const phone = parsed.data.phone.replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(phone)) throw new HttpError(400, "Enter the 10-digit phone number you gave at checkout.");
    if (!serviceConfigured()) throw new HttpError(503, "Order tracking isn't available right now. Please contact us and we'll help.");
    const { data, error } = await serviceConnection().rpc("baksa_track_order", { _order_no: parsed.data.orderNumber, _phone: phone });
    if (error) {
      logger.error({ code: error.code }, "track order lookup failed");
      throw new HttpError(503, "Order tracking isn't available right now. Please contact us and we'll help.");
    }
    if (!data) throw new HttpError(404, NOT_FOUND);
    res.json(TrackOrderResponse.parse(data));
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    res.status(status).json({ error: error instanceof HttpError ? error.message : "Something went wrong. Please try again." });
  }
});

export default router;
