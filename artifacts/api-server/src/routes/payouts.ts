import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { timingSafeEqual } from "node:crypto";
import {
  RunRoutePayoutsResponse, SetMakerPayoutAccountBody, SetMakerPayoutAccountParams, SetMakerPayoutAccountResponse,
} from "@workspace/api-zod";
import { identity, serviceConfigured, serviceConnection, HttpError } from "../lib/supabase";
import { razorpayConfig, routeEnabled } from "../lib/razorpay";
import { createPendingTransfers, releaseDueTransfers } from "../lib/route";

const router: IRouter = Router();
router.use("/payments/route", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const limited = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

/** A scheduled job may call with X-Baksa-Cron-Secret (ROUTE_CRON_SECRET, 24+ chars);
 * otherwise a verified Baksa admin is required. */
async function adminOrCron(req: Request): Promise<void> {
  const secret = (process.env["ROUTE_CRON_SECRET"] ?? "").trim();
  const given = req.get("x-baksa-cron-secret") ?? "";
  if (secret.length >= 24 && given) {
    const a = Buffer.from(secret), b = Buffer.from(given);
    if (a.length === b.length && timingSafeEqual(a, b)) return;
    throw new HttpError(401, "Invalid scheduler secret.");
  }
  const { roles } = await identity(req);
  if (!roles.includes("admin")) throw new HttpError(403, "Only the verified Baksa operator can run payouts.");
}

// Create pending maker transfers (on hold) and release the ones now due.
router.post("/payments/route/run", limited, async (req, res): Promise<void> => {
  await adminOrCron(req);
  const cfg = razorpayConfig();
  if (!cfg || !serviceConfigured()) throw new HttpError(503, "Payments are not configured. No payout was made.");
  const service = serviceConnection();
  const created = await createPendingTransfers(cfg, service);
  const released = await releaseDueTransfers(cfg, service);
  res.json(RunRoutePayoutsResponse.parse({
    routeEnabled: routeEnabled(), created: created.created, released: released.released, failed: created.failed + released.failed,
  }));
});

// Admin records a maker's Razorpay linked account id (acc_...); empty clears it.
router.put("/payments/route/makers/:id/account", limited, async (req, res): Promise<void> => {
  const { db, roles } = await identity(req);
  if (!roles.includes("admin")) throw new HttpError(403, "Only the verified Baksa operator can change payout accounts.");
  const params = SetMakerPayoutAccountParams.safeParse(req.params);
  const body = SetMakerPayoutAccountBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(k => k !== "razorpayAccountId")) {
    throw new HttpError(400, "Enter the maker's Razorpay linked account id, which starts with acc_.");
  }
  const result = await db.rpc("baksa_set_maker_payout_account", { _maker: params.data.id, _account: body.data.razorpayAccountId });
  if (result.error) {
    if (result.error.code === "42501") throw new HttpError(403, "Only the verified Baksa operator can change payout accounts.");
    if (result.error.code === "P0002") throw new HttpError(404, "Maker not found.");
    if (result.error.code === "22023") throw new HttpError(400, "Enter the maker's Razorpay linked account id, which starts with acc_.");
    throw new HttpError(502, "The payout account could not be saved. Nothing was changed.");
  }
  res.json(SetMakerPayoutAccountResponse.parse({ id: params.data.id, message: body.data.razorpayAccountId
    ? "Payout account saved. Future and waiting payouts for this maker will go through Razorpay Route."
    : "Payout account removed. This maker's payouts will wait for manual payment." }));
});
export default router;
