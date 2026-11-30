/**
 * Maker Settings (roadmap M.7, script 026): business details (read-only),
 * pickup and delivery, holiday mode, and bank details for payouts. Bank details
 * are readable only by admins and are wiped once the admin records the maker's
 * Razorpay linked account; the maker only ever sees the last 4 digits.
 */
import { Router, type IRouter } from "express";
import { rateLimit } from "express-rate-limit";
import { identity, HttpError } from "../lib/supabase";
import { makerShop } from "./maker-products";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(["/maker/settings", "/admin/payout-details"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before saving again." } });
// Bank details: a few tries an hour is plenty, and slows down guessing.
const bank = rateLimit({ windowMs: 60 * 60_000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many attempts. Please try again in an hour, or message the Baksa team." } });

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code }, "maker settings refusal"); // never log the message: it may echo bank details
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 026 (maker settings) in Supabase first.");
  if (error.code === "42501") throw new HttpError(403, "No maker shop is linked to this account.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  throw new HttpError(502, fallback);
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;

router.get("/maker/settings", async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const r = await db.rpc("baksa_maker_settings");
  dbError(r.error, "Your settings could not be loaded.");
  res.json(r.data);
});

router.put("/maker/settings", writes, async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const text = (k: string, max: number) => (typeof b[k] === "string" ? (b[k] as string).trim().slice(0, max) : "");
  const date = (k: string) => (b[k] === null || b[k] === "" || b[k] === undefined ? null : DATE.test(String(b[k])) ? String(b[k]) : "bad");
  const from = date("holidayFrom"), until = date("holidayUntil");
  const days = b.dispatchDays === null || b.dispatchDays === "" || b.dispatchDays === undefined ? null : Number(b.dispatchDays);
  if (from === "bad" || until === "bad" || (days !== null && !Number.isInteger(days))) throw new HttpError(400, "Check the dates and the dispatch time.");
  const r = await db.rpc("baksa_maker_save_settings", {
    _pickup_address: text("pickupAddress", 500), _pickup_days: text("pickupDays", 60), _dispatch_days: days,
    _holiday_from: from, _holiday_until: until, _holiday_message: text("holidayMessage", 200), _holiday_orders: b.holidayTakeOrders === true,
  });
  dbError(r.error, "Your settings could not be saved.");
  res.json({ message: "Saved." });
});

router.post("/maker/settings/payout", bank, async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");
  if (str("accountNumber").replace(/\s/g, "") !== str("confirmAccountNumber").replace(/\s/g, "")) throw new HttpError(400, "The two account numbers don't match.");
  const r = await db.rpc("baksa_maker_submit_payout", { _holder: str("holder").slice(0, 120), _account: str("accountNumber").slice(0, 30),
    _ifsc: str("ifsc").slice(0, 11), _pan: str("pan").slice(0, 10) });
  dbError(r.error, "Your bank details could not be saved. Please try again.");
  res.json({ message: "Thank you. The Baksa team will set up your payouts with these details and let you know." });
});

router.get("/admin/payout-details", async (req, res): Promise<void> => {
  const { db, roles } = await identity(req);
  if (!roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can see payout details.");
  const r = await db.rpc("baksa_admin_payout_details");
  dbError(r.error, "Payout details could not be loaded.");
  res.json({ details: r.data ?? [] });
});
export default router;
