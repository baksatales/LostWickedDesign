/**
 * Messages between a maker and the Baksa team (roadmap M.9, script 029).
 * Makers: /maker/messages. The team: /admin/maker-messages.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(["/maker/messages", "/admin/maker-messages"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before sending more messages." } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "messages refused");
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 029 (messages) in Supabase first.");
  if (error.code === "42501") throw new HttpError(403, error.message === "Conversation not found" ? "This conversation isn't available." : "No maker shop is linked to this account.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  throw new HttpError(502, fallback);
}
async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can see all maker messages.");
  return who;
}
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Maker side.
router.get("/maker/messages", async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const r = await db.rpc("baksa_maker_threads"); dbError(r.error, "Your messages could not be loaded.");
  res.json({ threads: r.data ?? [] });
});
router.get("/maker/messages/:id", async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "This conversation isn't available.");
  const r = await db.rpc("baksa_thread_open", { _thread: id }); dbError(r.error, "This conversation could not be loaded.");
  res.json(r.data);
});
router.post("/maker/messages", writes, async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = await db.rpc("baksa_thread_post", { _thread: uuid(b.threadId), _maker: null, _subject: text(b.subject, 120), _body: text(b.body, 4000) });
  dbError(r.error, "Your message could not be sent. Please try again.");
  res.json({ threadId: r.data });
});

// Baksa team side.
router.get("/admin/maker-messages", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_threads"); dbError(r.error, "Maker messages could not be loaded.");
  res.json({ threads: r.data ?? [] });
});
router.get("/admin/maker-messages/:id", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "This conversation isn't available.");
  const r = await db.rpc("baksa_thread_open", { _thread: id }); dbError(r.error, "This conversation could not be loaded.");
  res.json(r.data);
});
router.post("/admin/maker-messages", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const thread = uuid(b.threadId), maker = uuid(b.makerId);
  if (!thread && !maker) throw new HttpError(400, "Choose a maker to write to.");
  const r = await db.rpc("baksa_thread_post", { _thread: thread, _maker: thread ? null : maker, _subject: text(b.subject, 120), _body: text(b.body, 4000) });
  dbError(r.error, "The message could not be sent. Please try again.");
  res.json({ threadId: r.data });
});
router.patch("/admin/maker-messages/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const id = uuid(req.params.id), status = (req.body ?? {}).status;
  if (!id || !["open", "closed"].includes(status)) throw new HttpError(400, "Choose open or closed.");
  const r = await db.rpc("baksa_thread_status", { _thread: id, _status: status }); dbError(r.error, "The conversation could not be updated.");
  res.json({ status });
});
export default router;
