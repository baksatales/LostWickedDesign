/**
 * "My maker page" (roadmap M.5). The maker edits a private draft and sends it
 * for review; the Baksa team approves it (it becomes the public page) or asks
 * for changes. Photos must come from the maker's own folder (script 024).
 * Database rules: script 025.
 */
import { Router, type IRouter } from "express";
import { rateLimit } from "express-rate-limit";
import { identity, HttpError } from "../lib/supabase";
import { makerSlug } from "../lib/catalog";
import { makerMediaBase, MEDIA_BUCKET, makerShop } from "./maker-products";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use(["/maker/page", "/admin/makers/page-reviews"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before saving again." } });

const PAGE = "id,brand,published,display_name,city,craft,tagline,story,instagram,hero_image_url,started_year,workshop_images,page_draft,page_submitted_at,page_review_note";
type Draft = { displayName?: string; city?: string; craft?: string; tagline?: string; story?: string; instagram?: string;
  portrait?: string; startedYear?: number | null; workshopImages?: string[] };

function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "maker page refusal");
  if (["PGRST202", "42883", "42703", "PGRST204"].includes(error.code ?? "")) throw new HttpError(503, "Run script 025 (maker page) in Supabase first.");
  if (error.code === "42501") throw new HttpError(403, "No maker shop is linked to this account.");
  if (error.code === "P0001" && error.message) throw new HttpError(400, error.message);
  throw new HttpError(502, fallback);
}

/** Only the allowed fields, trimmed; Instagram as a bare handle. */
export function cleanDraft(body: unknown): Draft | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const str = (k: string, max: number) => typeof b[k] === "string" ? (b[k] as string).trim().slice(0, max) : undefined;
  const year = b.startedYear === null || b.startedYear === "" ? null : Number(b.startedYear);
  if (year !== null && b.startedYear !== undefined && !(Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear())) return null;
  const images = Array.isArray(b.workshopImages) ? b.workshopImages.filter((x): x is string => typeof x === "string").slice(0, 6) : undefined;
  const ig = str("instagram", 80)?.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, "");
  if (ig && !/^[A-Za-z0-9._]{1,30}$/.test(ig)) return null;
  return Object.fromEntries(Object.entries({
    displayName: str("displayName", 120), city: str("city", 100), craft: str("craft", 120), tagline: str("tagline", 200),
    story: str("story", 5000), instagram: ig, portrait: str("portrait", 500),
    startedYear: b.startedYear === undefined ? undefined : year, workshopImages: images,
  }).filter(([, v]) => v !== undefined)) as Draft;
}

router.get("/maker/page", async (req, res): Promise<void> => {
  const { db, shop } = await makerShop(req);
  const r = await db.from("makers").select(PAGE).eq("id", shop.id).maybeSingle();
  dbError(r.error, "Your page could not be loaded.");
  const m = r.data as Record<string, unknown>;
  const current: Draft = { displayName: String(m.display_name ?? ""), city: String(m.city ?? ""), craft: String(m.craft ?? ""),
    tagline: String(m.tagline ?? ""), story: String(m.story ?? ""), instagram: String(m.instagram ?? ""), portrait: String(m.hero_image_url ?? ""),
    startedYear: (m.started_year as number | null) ?? null, workshopImages: (m.workshop_images as string[] | null) ?? [] };
  res.json({
    maker: { id: shop.id, brand: shop.brand, published: shop.published, slug: makerSlug(shop.brand) || shop.id },
    current, draft: (m.page_draft as Draft | null) ?? null,
    status: m.page_submitted_at ? "review" : m.page_review_note ? "changes" : m.page_draft ? "draft" : "published",
    reviewNote: String(m.page_review_note ?? ""),
    media: { bucket: MEDIA_BUCKET, folder: shop.id, publicBase: makerMediaBase(shop.id) },
  });
});

router.put("/maker/page", writes, async (req, res): Promise<void> => {
  const { db, shop } = await makerShop(req);
  const body = req.body as { draft?: unknown; submit?: unknown };
  const draft = cleanDraft(body?.draft);
  if (!draft) throw new HttpError(400, "Check the year you started (four digits) and your Instagram handle.");
  const base = makerMediaBase(shop.id);
  const photos = [draft.portrait, ...(draft.workshopImages ?? [])].filter((x): x is string => !!x);
  if (photos.some(u => !u.startsWith(base))) throw new HttpError(400, "Upload photos here in the portal; links to other websites can't be used.");
  const r = await db.rpc("baksa_maker_page_save", { _draft: draft, _submit: body.submit === true });
  dbError(r.error, "Your page could not be saved. Please try again.");
  res.json({ status: r.data, message: r.data === "submitted"
    ? "Sent to the Baksa team. Your public page updates as soon as they approve it."
    : "Draft saved. Only you can see it until you send it for review." });
});

// ---------- Admin ----------
async function admin(req: Parameters<typeof identity>[0]) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can review maker pages.");
  return who;
}
router.get("/admin/makers/page-reviews", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const r = await db.rpc("baksa_admin_page_reviews");
  dbError(r.error, "Page changes could not be loaded.");
  res.json({ pages: r.data ?? [] });
});
router.post("/admin/makers/:id/page-review", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const id = String(req.params.id);
  const { decision, note } = req.body as { decision?: string; note?: string };
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["approved", "changes"].includes(String(decision))) throw new HttpError(400, "Choose approve or ask for changes.");
  if (decision === "changes" && !String(note ?? "").trim()) throw new HttpError(400, "Tell the maker what to change.");
  const r = await db.rpc("baksa_admin_page_review", { _maker: id, _decision: decision, _note: String(note ?? "").slice(0, 1000) });
  dbError(r.error, "The review could not be saved.");
  res.json({ id, message: decision === "approved" ? "Approved. Their public page now shows these changes." : "Sent back to the maker with your note." });
});
export default router;
