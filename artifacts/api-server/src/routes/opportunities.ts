/**
 * Opportunities (roadmap M.10 / A.14, script 032): the Baksa team offers makers
 * corporate briefs, event stalls, features and more; makers answer.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(["/maker/opportunities", "/admin/opportunities"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "Please wait a moment and try again." } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: unknown) => (typeof v === "string" && DATE.test(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "opportunities refused");
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 032 (opportunities) in Supabase first.");
  if (error.code === "42501") throw new HttpError(403, error.message === "Opportunity not found" ? "This opportunity isn't available." : "No maker shop is linked to this account.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  throw new HttpError(502, fallback);
}
async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can manage opportunities.");
  return who;
}

router.get("/maker/opportunities", async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const r = await db.rpc("baksa_maker_opportunities"); dbError(r.error, "Your opportunities could not be loaded.");
  res.json({ opportunities: r.data ?? [] });
});
router.post("/maker/opportunities/:id/answer", writes, async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const id = typeof req.params.id === "string" && UUID.test(req.params.id) ? req.params.id : null;
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (!id || typeof b.yes !== "boolean") throw new HttpError(400, "Answer yes or no.");
  const quote = typeof b.quotePaise === "number" && Number.isInteger(b.quotePaise) ? b.quotePaise : null;
  const r = await db.rpc("baksa_maker_answer_opportunity", { _opp: id, _yes: b.yes, _quote_paise: quote, _note: text(b.note, 1000) });
  dbError(r.error, "Your answer could not be saved. Please try again.");
  res.json({ message: b.yes ? "Thank you! The Baksa team will be in touch with next steps." : "Thanks for letting us know." });
});

router.get("/admin/opportunities", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_opportunities"); dbError(r.error, "Opportunities could not be loaded.");
  res.json({ opportunities: r.data ?? [] });
});
router.post("/admin/opportunities", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const makers = Array.isArray(b.makerIds) ? b.makerIds.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 200) : [];
  const qty = typeof b.quantity === "number" && Number.isInteger(b.quantity) ? b.quantity : null;
  const r = await db.rpc("baksa_admin_post_opportunity", { _makers: makers, _kind: text(b.kind, 30), _title: text(b.title, 120), _detail: text(b.detail, 2000),
    _quantity: qty, _ready_by: date(b.readyBy), _answer_by: date(b.answerBy) });
  dbError(r.error, "The opportunity could not be sent.");
  res.json({ sent: r.data, message: `Sent to ${r.data} maker${r.data === 1 ? "" : "s"}.` });
});
router.patch("/admin/opportunities/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const id = typeof req.params.id === "string" && UUID.test(req.params.id) ? req.params.id : null;
  if (!id) throw new HttpError(404, "This opportunity isn't available.");
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = await db.rpc("baksa_admin_update_opportunity", { _opp: id, _outcome: text(b.outcome, 200), _withdraw: b.withdraw === true });
  dbError(r.error, "The opportunity could not be updated.");
  res.json({ message: b.withdraw === true ? "Withdrawn." : "Saved." });
});
export default router;
