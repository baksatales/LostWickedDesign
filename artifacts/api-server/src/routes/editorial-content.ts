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
import { salesReadinessReport } from "./sales";
import { routeEnabled } from "../lib/razorpay";
import { layout, sendEmail, siteUrl } from "../lib/order-emails";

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
/** Settings → "Send test email": one email to the team address through Zoho CPaaS, with Zoho's reason if it fails. */
router.post("/admin/content/integrations/email-test", writes, async (req, res): Promise<void> => {
  const { user } = await admin(req);
  const to = (process.env["ORDER_EMAIL_COPY"] ?? "").trim().toLowerCase() === "off" ? (user.email ?? "") : ((process.env["ORDER_EMAIL_COPY"] ?? "").trim() || "hello@baksatales.com");
  try {
    await sendEmail({ to: [{ address: to }], subject: "Test email from your Baksa Tales site",
      html: layout("Email is working", `<p style="margin:0 0 14px;font-size:15px;line-height:1.65">This came from your website through Zoho CPaaS. Order confirmations, maker alerts, dispatch and delivery updates and refunds will look like this, sent from hello@baksatales.com.</p>`, { label: "Open admin", href: `${siteUrl()}/admin` }),
      text: "Email is working. This came from your website through Zoho CPaaS." });
    res.json({ ok: true, message: `Sent to ${to}. Check the inbox (and spam, the first time).` });
  } catch (err) {
    res.json({ ok: false, message: err instanceof Error ? err.message : "The email could not be sent." });
  }
});
/** Which outside services the server is set up to use (never the keys themselves). */
router.get("/admin/content/integrations", async (req, res): Promise<void> => {
  await admin(req);
  const set = (k: string) => (process.env[k] ?? "").trim().length > 0;
  res.json({
    bea: set("ANTHROPIC_API_KEY") ? `Claude (${(process.env["BEA_MODEL"] ?? "").trim() || "claude-haiku-5-5"})` : set("OLLAMA_BASE_URL") ? "Ollama" : "",
    email: set("ZOHO_CPAAS_EMAIL_KEY"),
    writingAssistant: set("AI_INTEGRATIONS_OPENAI_API_KEY"),
  });
});

// Payouts, customers, launch checks (script 037) -----------------------------------
const S37 = "037 (payouts, customers, launch checks)";
router.get("/admin/content/payouts", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_payouts"); dbError(r.error, "Payouts could not be loaded.", S37);
  res.json({ ...(r.data as object), routeEnabled: routeEnabled() });
});
router.post("/admin/content/payouts/:id/paid", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const t = uuid(req.params.id); if (!t) throw new HttpError(404, "Payout not found.");
  const r = await db.rpc("baksa_admin_mark_paid", { _transfer: t, _reference: text((req.body ?? {}).reference, 60) });
  dbError(r.error, "The payout could not be marked paid.", S37);
  res.json({ message: "Marked paid. The maker sees it as paid on their Earnings page." });
});
router.get("/admin/content/customers", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_customers"); dbError(r.error, "Customers could not be loaded.", S37);
  res.json(r.data ?? { accounts: 0, customers: [] });
});
type Facts = { publishedMakers: number; liveProducts: number; linkedMakers: number; paidOrders: number; deliveredOrders: number; paidPayouts: number; admins: number; stories: number; events: number; ticks: Record<string, { at: string; by: string }> };
/** The go-live checklist, worked out from the real setup; a few items only a person can confirm. */
router.get("/admin/content/launch", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const [r, ready] = await Promise.all([db.rpc("baksa_admin_launch"), salesReadinessReport()]);
  dbError(r.error, "Launch checks could not be loaded.", S37);
  const f = r.data as Facts;
  const set = (k: string) => (process.env[k] ?? "").trim().length > 0;
  const host = String(req.get("x-forwarded-host") ?? req.hostname ?? "").split(",")[0]!.trim().toLowerCase();
  const live = ready.provider === "razorpay_live";
  const auto = [
    { key: "makers", group: "Shop", title: "At least one maker is published", ok: f.publishedMakers > 0, detail: `${f.publishedMakers} published`, route: "/admin/makers" },
    { key: "products", group: "Shop", title: "Products are live", ok: f.liveProducts >= 5, detail: `${f.liveProducts} live (aim for 5 or more)`, route: "/admin/products" },
    { key: "content", group: "Shop", title: "A Journal story or an event is published", ok: f.stories + f.events > 0, detail: `${f.stories} stories, ${f.events} events`, route: "/admin/journal" },
    { key: "checkout", group: "Payments", title: "Checkout is open", ok: ready.checkoutEnabled, detail: ready.checkoutEnabled ? "Buyers can pay" : ready.blockers.join(" "), route: "/admin/sales" },
    { key: "test_order", group: "Payments", title: "A test order was paid, delivered and paid out", ok: f.paidOrders > 0 && f.deliveredOrders > 0 && f.paidPayouts > 0, detail: `${f.paidOrders} paid · ${f.deliveredOrders} delivered · ${f.paidPayouts} payouts made`, route: "/admin/orders" },
    { key: "razorpay_live", group: "Payments", title: "Razorpay uses live keys", ok: live, detail: live ? "Live" : ready.provider === "not_connected" ? "Not connected" : "Still in test mode: switch on launch day", route: "/admin/settings" },
    { key: "route", group: "Payments", title: "Makers are paid automatically (Razorpay Route)", ok: routeEnabled() && f.linkedMakers >= f.publishedMakers && f.publishedMakers > 0, detail: `${routeEnabled() ? "Route on" : "Route off"} · ${f.linkedMakers} of ${f.publishedMakers} makers linked; the rest are paid by bank transfer from Payouts`, route: "/admin/payouts" },
    { key: "bea", group: "Services", title: "Bea is connected", ok: set("ANTHROPIC_API_KEY") || set("OLLAMA_BASE_URL"), detail: set("ANTHROPIC_API_KEY") ? "Claude" : "Not connected", route: "/admin/settings" },
    { key: "emails", group: "Services", title: "Order emails are set up", ok: set("ZEPTOMAIL_TOKEN") || set("SMTP_HOST"), detail: "Buyers and makers get no order emails yet", route: "/admin/settings" },
    { key: "domain", group: "Services", title: "The site runs on baksatales.com", ok: /(^|\.)baksatales\.com$/.test(host), detail: host ? `Now on ${host}` : "Unknown", route: "" },
    { key: "team", group: "Services", title: "At least two people can sign in as admin", ok: f.admins >= 2, detail: `${f.admins} admin${f.admins === 1 ? "" : "s"}`, route: "/admin/team" },
  ];
  const manual = [
    { key: "ca_review", group: "Your checks", title: "Your CA has confirmed the 12% commission, GST on it and TCS" },
    { key: "legal_pages", group: "Your checks", title: "Terms, Privacy, Returns and Shipping pages read and approved" },
    { key: "phone_test", group: "Your checks", title: "Bought something on a phone, start to finish" },
    { key: "maker_briefing", group: "Your checks", title: "Makers know how to dispatch and mark orders shipped" },
  ].map(m => ({ ...m, ok: !!f.ticks[m.key], detail: f.ticks[m.key] ? `Ticked by ${f.ticks[m.key]!.by}` : "", route: "", manual: true }));
  res.json({ checks: [...auto, ...manual] });
});
router.put("/admin/content/launch/:key", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const key = String(req.params.key ?? "");
  if (!["ca_review", "legal_pages", "phone_test", "maker_briefing"].includes(key)) throw new HttpError(404, "Unknown check.");
  const r = await db.rpc("baksa_admin_tick_launch", { _key: key, _done: (req.body ?? {}).done === true });
  dbError(r.error, "The check could not be saved.", S37);
  res.json({ message: "Saved." });
});

// Sidebar counts (script 038) ------------------------------------------------------
router.get("/admin/content/counts", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_counts"); dbError(r.error, "Counts could not be loaded.", "038 (sidebar counts)");
  res.set("Cache-Control", "private, no-store"); res.json(r.data ?? {});
});
router.put("/admin/content/products/:id/feels", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const pid = uuid(req.params.id); if (!pid) throw new HttpError(404, "Product not found.");
  const feels = Array.isArray((req.body ?? {}).feels) ? ((req.body as { feels: unknown[] }).feels).map(String).slice(0, 5) : [];
  const r = await db.rpc("baksa_admin_set_feels", { _product: pid, _feels: feels }); dbError(r.error, "The moods could not be saved.", "038 (sidebar counts)");
  res.json({ feels: r.data ?? [] });
});
router.get("/maker/counts", async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const r = await db.rpc("baksa_maker_counts"); dbError(r.error, "Counts could not be loaded.", "038 (sidebar counts)");
  res.set("Cache-Control", "private, no-store"); res.json(r.data ?? {});
});
export default router;
