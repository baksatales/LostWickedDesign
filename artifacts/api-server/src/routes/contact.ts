/**
 * Contact form (roadmap P.10): visitors send a message without signing in;
 * the operator reads and answers them at /admin/messages.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import {
  SendContactMessageBody, SendContactMessageResponse, GetAdminMessagesResponse,
  UpdateAdminMessageBody, UpdateAdminMessageParams, UpdateAdminMessageResponse,
} from "@workspace/api-zod";
import { identity, serviceConfigured, serviceConnection, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(["/contact", "/admin/messages"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

const sends = rateLimit({ windowMs: 15 * 60_000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "You've sent a few messages already. Please wait a little, or WhatsApp us." } });
const writes = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const reachable = (reach: string) => EMAIL.test(reach) || /^(\+?91)?[6-9]\d{9}$/.test(reach.replace(/[\s-]/g, ""));

router.post("/contact", sends, async (req, res) => {
  try {
    const parsed = SendContactMessageBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Add your name, a WhatsApp number or email, and your message.");
    const v = parsed.data;
    // Bots fill every field, including the hidden one people never see: accept quietly, save nothing.
    if (v.website?.trim()) { res.json(SendContactMessageResponse.parse({ ref: "BT-MSG-000000", message: "Thank you. We'll be in touch." })); return; }
    if (!v.name.trim() || !v.message.trim()) throw new HttpError(400, "Add your name and your message.");
    if (!reachable(v.reach.trim())) throw new HttpError(400, "Add a 10-digit WhatsApp number or an email address so we can reply.");
    if (!serviceConfigured()) throw new HttpError(503, "Messages can't be sent right now. Please WhatsApp or email us instead.");
    const { data, error } = await serviceConnection().rpc("baksa_contact_submit", {
      _topic: v.topic, _name: v.name, _reach: v.reach, _order_ref: v.orderRef ?? "", _message: v.message,
    });
    if (error || typeof data !== "string") {
      logger.error({ code: error?.code }, "contact message not saved");
      throw new HttpError(503, "Your message couldn't be sent right now. Please WhatsApp or email us instead.");
    }
    res.json(SendContactMessageResponse.parse({ ref: data, message: "Thank you. Your message is with us, and we usually reply within 2–3 hours (Mon–Sat, 8 am – 11 pm IST)." }));
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    res.status(status).json({ error: error instanceof HttpError ? error.message : "Something went wrong. Please try again." });
  }
});

async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the verified Baksa operator can use this screen.");
  return who;
}
function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  if (error.code === "42501") throw new HttpError(403, "Only the verified Baksa operator can do this.");
  if (error.code === "22023") throw new HttpError(400, "That status isn't allowed.");
  if (error.code === "P0001" && error.message) throw new HttpError(409, error.message);
  throw new HttpError(502, fallback);
}

router.get("/admin/messages", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const result = await db.rpc("baksa_admin_contact_messages");
  dbError(result.error, "Messages could not be loaded. Has script 016 been run in Supabase?");
  res.json(GetAdminMessagesResponse.parse({ messages: result.data ?? [] }));
});

router.patch("/admin/messages/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = UpdateAdminMessageParams.safeParse(req.params);
  const body = UpdateAdminMessageBody.safeParse(req.body);
  if (!params.success || !body.success) throw new HttpError(400, "Choose New, Replied or Closed.");
  const result = await db.rpc("baksa_admin_contact_update", { _id: params.data.id, _status: body.data.status, _note: body.data.note ?? null });
  dbError(result.error, "The message could not be updated. Nothing was changed.");
  const words = { new: "Marked as new.", replied: "Marked as replied.", closed: "Closed." } as const;
  res.json(UpdateAdminMessageResponse.parse({ id: params.data.id, message: words[body.data.status] }));
});

export default router;
