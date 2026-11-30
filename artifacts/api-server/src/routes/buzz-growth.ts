/**
 * Buzz Lab courses (on TagMango) and Growth Studio access (roadmap M.10, script 033).
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(["/maker/courses", "/maker/growth", "/admin/courses", "/admin/makers"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "Please wait a moment and try again." } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "buzz/growth refused");
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 033 (Buzz Lab and Growth Studio) in Supabase first.");
  if (error.code === "42501") throw new HttpError(403, "No maker shop is linked to this account.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  throw new HttpError(502, fallback);
}
async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can do this.");
  return who;
}

router.get("/maker/courses", async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const r = await db.rpc("baksa_maker_courses"); dbError(r.error, "Courses could not be loaded.");
  res.json({ courses: r.data ?? [] });
});
router.get("/maker/growth", async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const r = await db.rpc("baksa_maker_growth"); dbError(r.error, "Growth Studio could not be loaded.");
  res.json(r.data);
});

router.get("/admin/courses", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_courses"); dbError(r.error, "Courses could not be loaded.");
  res.json({ courses: r.data ?? [] });
});
router.post("/admin/courses", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = await db.rpc("baksa_admin_save_course", {
    _id: typeof b.id === "string" && UUID.test(b.id) ? b.id : null, _title: text(b.title, 120), _format: text(b.format, 10),
    _price_paise: int(b.pricePaise), _schedule: text(b.scheduleText, 120), _duration: text(b.durationText, 80), _seats: int(b.seats),
    _description: text(b.description, 1500), _image: text(b.imageUrl, 500), _url: text(b.url, 500), _published: b.published === true, _sort: int(b.sort) ?? 0,
  });
  dbError(r.error, "The course could not be saved.");
  res.json({ id: r.data, message: b.published === true ? "Saved. Makers can see it in the Buzz Lab." : "Saved as a draft. Only the team can see it." });
});
router.put("/admin/makers/:id/growth", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const id = typeof req.params.id === "string" && UUID.test(req.params.id) ? req.params.id : null;
  const until = (req.body ?? {}).until;
  if (!id || !(until === null || (typeof until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(until)))) throw new HttpError(400, "Choose the date Growth Studio is active until, or switch it off.");
  const r = await db.rpc("baksa_admin_set_growth", { _maker: id, _until: until }); dbError(r.error, "Growth Studio could not be updated.");
  res.json({ message: until ? `Growth Studio is on until ${new Date(`${until}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.` : "Growth Studio is off." });
});
export default router;
