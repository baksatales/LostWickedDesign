/**
 * Journal, Event Spaces, Dil Se Duniya Tak, dev requests, Bea conversations and
 * the media library on real data (launch clean-up, script 035). Public routes
 * return only published content; everything else is for the Baksa team.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { connection, identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";
import { beaReply } from "./bea-chat";

const router: IRouter = Router();
const writes = rateLimit({ windowMs: 60_000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "Please wait a moment and try again." } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : 0);
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function dbError(error: { code?: string; message?: string } | null, fallback: string, script = "035 (journal, events and admin content)"): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "editorial refused");
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, `Run script ${script} in Supabase first.`);
  if (error.code === "42501") throw new HttpError(403, "Only the Baksa team can do this.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  if (error.code === "P0002") throw new HttpError(404, "That item no longer exists.");
  throw new HttpError(502, fallback);
}
async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can do this.");
  return who;
}

// Public ----------------------------------------------------------------------
const publicRead = (path: string, fn: string, empty: unknown, args?: (req: Request) => Record<string, unknown>) =>
  router.get(path, async (req, res): Promise<void> => {
    res.set("Cache-Control", "public, max-age=60");
    const r = await connection().rpc(fn, args?.(req));
    if (r.error && ["PGRST202", "42883"].includes(r.error.code ?? "")) { res.json(empty); return; } // before script 035: nothing to show
    dbError(r.error, "This could not be loaded.");
    res.json(r.data ?? empty);
  });
publicRead("/journal", "baksa_journal_list", []);
router.get("/journal/:slug", async (req, res): Promise<void> => {
  res.set("Cache-Control", "public, max-age=60");
  const slug = typeof req.params.slug === "string" && /^[a-z0-9-]{3,90}$/.test(req.params.slug) ? req.params.slug : null;
  if (!slug) throw new HttpError(404, "Story not found.");
  const r = await connection().rpc("baksa_journal_story", { _slug: slug });
  dbError(r.error, "This story could not be loaded.");
  if (!r.data) throw new HttpError(404, "Story not found.");
  res.json(r.data);
});
publicRead("/events", "baksa_events_list", []);
publicRead("/dsdt", "baksa_dsdt_list", []);

// Team --------------------------------------------------------------------------
router.use("/admin/content", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const adminList = (path: string, fn: string) => router.get(path, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc(fn); dbError(r.error, "This could not be loaded.");
  res.json(r.data ?? []);
});
const adminDelete = (path: string, fn: string) => router.delete(path, writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "That item no longer exists.");
  const r = await db.rpc(fn, { _id: id }); dbError(r.error, "It could not be deleted.");
  res.json({ message: "Deleted." });
});
adminList("/admin/content/journal", "baksa_admin_journal");
router.post("/admin/content/journal", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = await db.rpc("baksa_admin_save_story", { _id: uuid(b.id), _title: text(b.title, 140), _category: text(b.category, 40), _excerpt: text(b.excerpt, 300),
    _body: typeof b.body === "string" ? b.body.slice(0, 40000) : "", _cover: text(b.coverUrl, 500), _maker: uuid(b.makerId), _author: text(b.author, 80), _published: b.published === true });
  dbError(r.error, "The story could not be saved.");
  res.json({ story: r.data, message: b.published === true ? "Published. It's on the Journal now." : "Saved as a draft." });
});
adminDelete("/admin/content/journal/:id", "baksa_admin_delete_story");

adminList("/admin/content/events", "baksa_admin_events");
router.post("/admin/content/events", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const photos = Array.isArray(b.photos) ? b.photos.filter((x): x is string => typeof x === "string").slice(0, 12).map(x => x.slice(0, 500)) : [];
  const r = await db.rpc("baksa_admin_save_event", { _id: uuid(b.id), _name: text(b.name, 120), _tagline: text(b.tagline, 200), _dates: text(b.datesText, 120),
    _starts: date(b.startsOn), _venue: text(b.venue, 160), _city: text(b.city, 80), _description: text(b.description, 4000), _photos: photos,
    _link: text(b.linkUrl, 500), _link_label: text(b.linkLabel, 40), _makers: text(b.makersText, 80), _published: b.published === true });
  dbError(r.error, "The event could not be saved.");
  res.json({ id: r.data, message: b.published === true ? "Saved. It's on the Event Spaces page." : "Saved as a draft." });
});
adminDelete("/admin/content/events/:id", "baksa_admin_delete_event");

adminList("/admin/content/dsdt", "baksa_admin_dsdt");
router.post("/admin/content/dsdt", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = await db.rpc("baksa_admin_save_dsdt", { _id: uuid(b.id), _kind: text(b.kind, 10), _title: text(b.title, 140), _guest: text(b.guest, 80), _brand: text(b.brand, 80),
    _city: text(b.city, 80), _length: text(b.lengthText, 40), _summary: text(b.summary, 1000), _video: text(b.videoUrl, 500), _dates: text(b.datesText, 120),
    _venue: text(b.venue, 160), _partner: text(b.partner, 120), _link: text(b.linkUrl, 500), _sort: int(b.sort), _published: b.published === true });
  dbError(r.error, "It could not be saved.");
  res.json({ id: r.data, message: b.published === true ? "Saved. It's on the Dil Se Duniya Tak page." : "Saved as a draft." });
});
adminDelete("/admin/content/dsdt/:id", "baksa_admin_delete_dsdt");

adminList("/admin/content/dev-requests", "baksa_admin_dev_requests");
router.post("/admin/content/dev-requests", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const r = await db.rpc("baksa_admin_save_dev_request", { _id: uuid(b.id), _kind: text(b.kind, 10), _title: text(b.title, 140), _detail: text(b.detail, 4000),
    _jira: text(b.jiraUrl, 500), _status: text(b.status, 20) || "open" });
  dbError(r.error, "The request could not be saved.");
  res.json({ id: r.data, message: "Saved." });
});
adminList("/admin/content/bea", "baksa_admin_bea");
adminList("/admin/content/media", "baksa_admin_media");
router.get("/admin/content/analytics", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const days = req.query.days === "90" ? 90 : req.query.days === "365" ? 365 : req.query.days === "7" ? 7 : 30;
  const from = new Date(Date.now() + 5.5 * 3600_000 - (days - 1) * 864e5).toISOString().slice(0, 10);
  const r = await db.rpc("baksa_admin_analytics", { _from: from }); dbError(r.error, "Analytics could not be loaded.");
  res.json({ ...(r.data as object), period: days });
});

// Team and integrations (script 036) ------------------------------------------------
router.get("/admin/content/team", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_team"); dbError(r.error, "The team could not be loaded.", "036 (team)");
  res.json(r.data ?? []);
});
router.post("/admin/content/team", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_add_admin", { _email: text((req.body ?? {}).email, 200) }); dbError(r.error, "They could not be added.", "036 (team)");
  res.json({ message: "Added. They now open the admin portal when they sign in at /admin/sign-in." });
});
router.delete("/admin/content/team/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const who = uuid(req.params.id); if (!who) throw new HttpError(404, "That person is not on the team.");
  const r = await db.rpc("baksa_admin_remove_admin", { _user: who }); dbError(r.error, "They could not be removed.", "036 (team)");
  res.json({ message: "Removed from the team. Their account stays; it just no longer opens the admin portal." });
});
/** Settings → "Test Bea": one tiny request to the AI service, with its own reason if it fails. */
router.post("/admin/content/integrations/bea-test", writes, async (req, res): Promise<void> => {
  await admin(req);
  const started = Date.now();
  try {
    const reply = await beaReply("You are a test. Reply with the single word: ready", [{ role: "user", content: "Are you there?" }]);
    res.json({ ok: true, message: `Bea answered in ${((Date.now() - started) / 1000).toFixed(1)} s: “${reply.slice(0, 80)}”` });
  } catch (err) {
    res.json({ ok: false, message: err instanceof Error ? err.message : "No answer from the AI service." });
  }
});
/** Which outside services the server is set up to use (never the keys themselves). */
router.get("/admin/content/integrations", async (req, res): Promise<void> => {
  await admin(req);
  const set = (k: string) => (process.env[k] ?? "").trim().length > 0;
  res.json({
    bea: set("ANTHROPIC_API_KEY") ? `Claude (${(process.env["BEA_MODEL"] ?? "").trim() || "claude-haiku-5-5"})` : set("OLLAMA_BASE_URL") ? "Ollama" : "",
    email: set("ZEPTOMAIL_TOKEN") || set("SMTP_HOST"),
    writingAssistant: set("AI_INTEGRATIONS_OPENAI_API_KEY"),
  });
});
export default router;
