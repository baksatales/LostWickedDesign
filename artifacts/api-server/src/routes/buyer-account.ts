/**
 * The shopper's account (bugs #26, #27, #29, #31; script 039): their details and
 * preferences, gifting vibe, saved addresses and gift reminders. Orders come
 * from /account/orders (script 028). Every call acts only on the signed-in shopper.
 */
import { Router, type IRouter } from "express";
import { rateLimit } from "express-rate-limit";
import { identity, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const writes = rateLimit({ windowMs: 60_000, limit: 40, standardHeaders: "draft-8", legacyHeaders: false });
const VIBES = ["explorer", "heart", "showstopper", "soother", "thoughtful"];
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "buyer account refused");
  if (["PGRST202", "42883", "42703", "PGRST204"].includes(error.code ?? "")) throw new HttpError(503, "Run script 039 (buyer account) in Supabase first.");
  if (error.code === "P0002") throw new HttpError(404, "That no longer exists.");
  if (error.code === "P0001" && error.message) throw new HttpError(409, error.message);
  throw new HttpError(502, fallback);
}

router.get("/buyer/account", async (req, res): Promise<void> => {
  res.set("Cache-Control", "private, no-store");
  const { db, user, roles } = await identity(req);
  let p = await db.from("profiles").select("full_name,phone,occasion_prefs,style_prefs,budget_max_paise,gift_vibe,updates_whatsapp").eq("id", user.id).maybeSingle();
  let ready = true;
  if (p.error && ["42703", "PGRST204"].includes(p.error.code ?? "")) { // before script 039
    ready = false;
    p = await db.from("profiles").select("full_name,phone,occasion_prefs,style_prefs,budget_max_paise").eq("id", user.id).maybeSingle() as typeof p;
  }
  if (p.error) throw new HttpError(502, "Your account could not be loaded. Please try again.");
  const [a, r] = await Promise.all([
    db.from("addresses").select("id,full_name,phone,house,road,pincode,city,state,is_default").eq("user_id", user.id)
      .order("is_default", { ascending: false }).order("created_at", { ascending: false }).limit(20),
    ready ? db.rpc("baksa_my_reminders") : Promise.resolve({ data: [], error: null }),
  ]);
  const d = (p.data ?? {}) as Record<string, unknown>;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  res.json({
    ready, email: user.email ?? "", maker: roles.includes("maker"),
    profile: {
      fullName: String(d.full_name ?? meta.full_name ?? meta.name ?? ""), phone: String(d.phone ?? ""),
      occasionPrefs: Array.isArray(d.occasion_prefs) ? d.occasion_prefs : [], stylePrefs: Array.isArray(d.style_prefs) ? d.style_prefs : [],
      budgetMaxPaise: typeof d.budget_max_paise === "number" ? d.budget_max_paise : null,
      giftVibe: typeof d.gift_vibe === "string" ? d.gift_vibe : null, updatesWhatsapp: d.updates_whatsapp === true,
    },
    addresses: (a.data ?? []).map(x => ({ id: x.id, fullName: x.full_name, phone: x.phone, house: x.house, road: x.road, pincode: x.pincode, city: x.city ?? "", state: x.state, isDefault: !!x.is_default })),
    reminders: r.error ? [] : (r.data ?? []),
  });
});

router.put("/buyer/account/profile", writes, async (req, res): Promise<void> => {
  const { db, user } = await identity(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const update: Record<string, unknown> = { id: user.id };
  const name = str(b.fullName, 80); if (name !== undefined) update.full_name = name;
  const phone = str(b.phone, 20);
  if (phone !== undefined) {
    const digits = phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
    if (digits && !/^[6-9]\d{9}$/.test(digits)) throw new HttpError(400, "Enter a 10-digit mobile number.");
    update.phone = digits || null;
  }
  if (b.giftVibe !== undefined) {
    if (b.giftVibe !== null && !VIBES.includes(String(b.giftVibe))) throw new HttpError(400, "Pick one of the five gifting vibes.");
    update.gift_vibe = b.giftVibe;
  }
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 30)).slice(0, 12) : undefined);
  if (list(b.occasionPrefs)) update.occasion_prefs = list(b.occasionPrefs);
  if (list(b.stylePrefs)) update.style_prefs = list(b.stylePrefs);
  if (b.budgetMaxPaise === null) update.budget_max_paise = null;
  else if (typeof b.budgetMaxPaise === "number") {
    if (!Number.isInteger(b.budgetMaxPaise) || b.budgetMaxPaise < 10000 || b.budgetMaxPaise > 10_000_000) throw new HttpError(400, "Pick a budget between ₹100 and ₹1,00,000.");
    update.budget_max_paise = b.budgetMaxPaise;
  }
  if (typeof b.updatesWhatsapp === "boolean") update.updates_whatsapp = b.updatesWhatsapp;
  const { error } = await db.from("profiles").upsert(update, { onConflict: "id" });
  dbError(error, "Your details could not be saved. Please try again.");
  res.json({ message: "Saved." });
});

router.post("/buyer/account/reminders", writes, async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const day = typeof b.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.day) ? b.day : null;
  const r = await db.rpc("baksa_save_reminder", { _id: uuid(b.id), _title: str(b.title, 80) ?? "", _day: day, _yearly: b.yearly !== false, _remind_days: Number(b.remindDays) || 10 });
  dbError(r.error, "The reminder could not be saved.");
  res.json({ id: r.data, message: "Reminder saved." });
});
router.delete("/buyer/account/reminders/:id", writes, async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "That reminder no longer exists.");
  const r = await db.rpc("baksa_delete_reminder", { _id: id }); dbError(r.error, "The reminder could not be removed.");
  res.json({ message: "Removed." });
});
router.put("/buyer/account/addresses/:id/default", writes, async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "That address no longer exists.");
  const r = await db.rpc("baksa_address_set_default", { _id: id }); dbError(r.error, "The address could not be updated.");
  res.json({ message: "This is now your default address." });
});
router.delete("/buyer/account/addresses/:id", writes, async (req, res): Promise<void> => {
  const { db } = await identity(req);
  const id = uuid(req.params.id); if (!id) throw new HttpError(404, "That address no longer exists.");
  const r = await db.rpc("baksa_address_delete", { _id: id }); dbError(r.error, "The address could not be removed.");
  res.json({ message: "Address removed." });
});

export default router;
