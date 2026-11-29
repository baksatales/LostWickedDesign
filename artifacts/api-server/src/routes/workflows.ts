import { Router, type IRouter } from "express";
import { rateLimit } from "express-rate-limit";
import {
  ApplyToSellBody, ApplyToSellResponse, CreateBriefBody, CreateBriefResponse, GetMyApplicationResponse, GetAdminApplicationsResponse,
  GetWorkspaceResponse, SaveProductBody, SaveProductResponse, SubmitProductParams,
  SubmitProductResponse, ReviewProductBody, ReviewProductResponse,
} from "@workspace/api-zod";
import { identity, safeConnection, HttpError, checkDb } from "../lib/supabase";
import { mapMaker, mapProduct } from "../lib/catalog";
import { corporateContact } from "../lib/corporate-brief";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const submissions = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Too many submissions. Please wait a few minutes before trying again." } });
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const clean = (v: string) => v.trim();
router.post("/applications", submissions, async (req, res): Promise<void> => {
  const parsed = ApplyToSellBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Check the required application fields and 10-digit mobile number." }); return; }
  const p = parsed.data;
  if (![p.brand, p.contactName, p.craft, p.city, p.state].every(s => s.trim().length)) throw new HttpError(400, "Required fields cannot be blank.");
  const gstin = (p.gstin ?? "").trim().toUpperCase();
  if (p.gstRegistered && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) throw new HttpError(400, "Please enter your 15-character GSTIN, like 07ABCDE1234F1Z5.");
  if (p.link && !/^https:\/\/[^\s]+$/i.test(p.link)) throw new HttpError(400, "Please use a full https website or social-profile link.");
  const { db, user } = await identity(req);
  const { data, error } = await db.from("vendor_applications").insert({
    brand: clean(p.brand), contact_name: clean(p.contactName), phone: p.phone, craft: clean(p.craft), city: clean(p.city),
    state: clean(p.state), gst_registered: p.gstRegistered, gstin: p.gstRegistered ? gstin : null,
    link: p.link || null, status: "pending", applicant_user_id: user.id,
    applicant_type: p.applicantType ?? null, about: p.about?.trim() || null, price_range: p.priceRange?.trim() || null,
  }).select("id").single();
  if (error?.code === "23505") throw new HttpError(409, "You already have an application with the Baksa team. We'll be in touch about it.");
  if (error && ["42703", "PGRST204"].includes(error.code ?? "")) throw new HttpError(503, "Applications are being updated. Please try again shortly. (Run script 023.)");
  checkDb(error);
  if (!data) throw new HttpError(502, "The database did not confirm your application. Please try again.");
  res.status(201).json(ApplyToSellResponse.parse({ id: data.id, message: "Thank you. Your application is with the Baksa team, and we'll contact you on WhatsApp or email." }));
});
router.get("/applications/mine", async (req, res): Promise<void> => {
  const { db, user } = await identity(req);
  const { data, error } = await db.from("vendor_applications").select("id,status,brand,created_at")
    .eq("applicant_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  checkDb(error);
  res.json(GetMyApplicationResponse.parse({ application: data ? { id: data.id, status: data.status, brand: data.brand, createdAt: data.created_at } : null }));
});
router.get("/admin/applications", async (req, res): Promise<void> => {
  const { db, roles } = await identity(req);
  if (!roles.includes("admin")) throw new HttpError(403, "Only the Baksa team can see applications.");
  const { data, error } = await db.rpc("baksa_admin_applications");
  if (error && ["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 023 (maker applications) in Supabase first.");
  checkDb(error);
  res.json(GetAdminApplicationsResponse.parse({ applications: data ?? [] }));
});
router.post("/corporate", submissions, async (req, res): Promise<void> => {
  const parsed = CreateBriefBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Check your brief, quantity, budget, date and email address." }); return; }
  const p = parsed.data;
  if (![p.purpose, p.contactName, p.company].every(s => s.trim().length)) throw new HttpError(400, "Required fields cannot be blank.");
  const contact = corporateContact(p);
  const date = new Date(`${p.neededBy}T00:00:00Z`);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== p.neededBy || p.neededBy < today) throw new HttpError(400, "Choose a valid date that is not in the past.");
  const db = await safeConnection();
  // Private contact data never appears in the public catalogue; RLS allows insert but not select.
  const ref = `BT-CG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const id = crypto.randomUUID();
  const { error } = await db.from("corporate_enquiries").insert({
    id, ref, purpose: clean(p.purpose), quantity: p.quantity, budget_per_gift_paise: p.budgetPaise,
    needed_by: p.neededBy, contact_name: clean(p.contactName), company: clean(p.company), reach: contact.reach,
    customisation: p.customization?.trim() ? [p.customization.trim()] : [],
    delivery_cities: p.deliveryCities?.trim() || null, reference_link: contact.referenceUrl || null,
    message: p.message, stage: "new",
  });
  checkDb(error);
  res.status(201).json(CreateBriefResponse.parse({ id: ref, message: "Your brief is saved for the Baksa team. This is not yet a quote or an email confirmation." }));
});
router.get("/workspace", async (req, res): Promise<void> => {
  const { db, user, roles } = await identity(req);
  const admin = roles.includes("admin"), maker = roles.includes("maker");
  let shop = undefined;
  let makerProfile = undefined;
  let products: ReturnType<typeof mapProduct>[] = [];
  if (maker) {
    const result = await db.from("makers").select("id,brand,craft,tagline,story,bio,hero_image_url,display_name,city,state,instagram,techniques,gstin,published").eq("owner_user_id", user.id).maybeSingle();
    checkDb(result.error);
    if (result.data) {
      shop = mapMaker(result.data);
      makerProfile = {
        bio: String(result.data.bio ?? ""),
        displayName: String(result.data.display_name ?? ""),
        city: String(result.data.city ?? ""),
        state: String(result.data.state ?? ""),
        instagram: String(result.data.instagram ?? ""),
        techniques: Array.isArray(result.data.techniques) ? result.data.techniques as string[] : [],
        gstin: String(result.data.gstin ?? ""),
        published: Boolean(result.data.published),
      };
      const resultProducts = await db.from("products").select("id,slug,maker_id,name,price_paise,stock,dispatch_days,material,story,status,review_note,product_images(url,sort)").eq("maker_id", shop.id).order("created_at", { ascending: false });
      checkDb(resultProducts.error); products = (resultProducts.data ?? []).map(p => mapProduct(p));
    }
  }
  if (admin) {
    const result = await db.from("products").select("id,slug,maker_id,name,price_paise,stock,dispatch_days,material,story,status,review_note,product_images(url,sort)").in("status", ["review", "changes"]).order("submitted_at");
    checkDb(result.error); products = (result.data ?? []).map(p => mapProduct(p));
  }
  // Buyer profile — fetch for all roles
  const profileResult = await db.from("profiles").select("full_name,phone,avatar_url,occasion_prefs,style_prefs,budget_max_paise").eq("id", user.id).maybeSingle();
  checkDb(profileResult.error);
  const buyerProfile = {
    fullName: String(profileResult.data?.full_name ?? ""),
    phone: String(profileResult.data?.phone ?? ""),
    avatarUrl: String(profileResult.data?.avatar_url ?? ""),
    occasionPrefs: Array.isArray(profileResult.data?.occasion_prefs) ? profileResult.data.occasion_prefs as string[] : [],
    stylePrefs: Array.isArray(profileResult.data?.style_prefs) ? profileResult.data.style_prefs as string[] : [],
    budgetMaxPaise: typeof profileResult.data?.budget_max_paise === "number" ? profileResult.data.budget_max_paise : null,
  };
  let orderQuery = db.from("orders").select("id", { count: "exact", head: true });
  if (!admin) orderQuery = maker && shop ? orderQuery.eq("maker_id", shop.id) : orderQuery.eq("buyer_id", user.id);
  const orders = await orderQuery; checkDb(orders.error);
  const applications = admin ? await db.from("vendor_applications").select("id", { count: "exact", head: true }).eq("status", "pending") : null;
  const briefs = admin ? await db.from("corporate_enquiries").select("id", { count: "exact", head: true }).eq("stage", "new") : null;
  if (applications) checkDb(applications.error); if (briefs) checkDb(briefs.error);
  res.json(GetWorkspaceResponse.parse({
    userId: user.id, email: user.email ?? "", roles, maker: shop, makerProfile, buyerProfile, products,
    ordersCount: orders.count ?? 0, applicationsCount: applications?.count ?? 0, briefsCount: briefs?.count ?? 0,
  }));
});
router.post("/maker/products", submissions, async (req, res): Promise<void> => {
  const { db, user, roles } = await identity(req);
  if (!roles.includes("maker")) throw new HttpError(403, "This account is not an approved maker.");
  const parsed = SaveProductBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "Check the product name, price, stock and dispatch days.");
  const p = parsed.data;
  if (!p.name.trim()) throw new HttpError(400, "Give your product a name.");
  const maker = await db.from("makers").select("id,gst_registered").eq("owner_user_id", user.id).maybeSingle();
  checkDb(maker.error);
  if (!maker.data) throw new HttpError(403, "No maker shop is linked to your account.");
  // A maker who isn't GST-registered can't charge GST.
  const gstPct = maker.data.gst_registered ? (p.gstPct ?? 18) : 0;
  const row: Record<string, unknown> = {
    maker_id: maker.data.id, name: clean(p.name), price_paise: p.pricePaise, stock: p.stock, dispatch_days: p.dispatchDays,
    maker_verified: p.factualConfirmation, gst_pct: gstPct,
    material: p.material?.trim() || null, story: p.description?.trim() || null,
    technique: p.technique?.trim() || null, size: p.size?.trim() || null,
    made_to_order: p.madeToOrder ?? false, corporate_ok: p.corporateOk ?? false,
  };
  let productId: string;
  let message: string;
  if (p.id) {
    if (!uuid(p.id)) throw new HttpError(400, "Invalid product reference.");
    // maker_id is set once, on creation: makers may not move a product to another shop (005 column grants).
    const { maker_id: _shop, ...changes } = row;
    const saved = await db.from("products").update(changes).eq("id", p.id).eq("maker_id", maker.data.id).in("status", ["draft", "changes"]).select("id").maybeSingle();
    if (saved.error) logger.warn({ code: saved.error.code, message: saved.error.message }, "product draft update refused");
    checkDb(saved.error);
    if (!saved.data) throw new HttpError(409, "Only drafts and listings with requested changes can be edited. To change a live piece, ask the Baksa team.");
    productId = saved.data.id; message = "Draft saved.";
  } else {
    const saved = await db.from("products").insert({ ...row, status: "draft" }).select("id").single();
    if (saved.error) logger.warn({ code: saved.error.code, message: saved.error.message }, "product draft insert refused");
    checkDb(saved.error);
    if (!saved.data) throw new HttpError(502, "The database did not confirm your product draft. Please retry.");
    productId = saved.data.id; message = "Draft saved. Only you can see it until it's reviewed.";
  }
  // Making cost is private to the maker (product_costs is readable only by its owner).
  if (typeof p.costPaise === "number") {
    const cost = await db.from("product_costs").upsert({ product_id: productId, cost_paise: p.costPaise }, { onConflict: "product_id" });
    if (cost.error) logger.warn({ code: cost.error.code, message: cost.error.message }, "making cost refused");
    checkDb(cost.error);
  }
  res.json(SaveProductResponse.parse({ id: productId, message }));
});
router.post("/maker/products/:id/submit", submissions, async (req, res): Promise<void> => {
  const { db, roles } = await identity(req);
  if (!roles.includes("maker")) throw new HttpError(403, "Approved makers only.");
  const parsed = SubmitProductParams.safeParse(req.params);
  if (!parsed.success || !uuid(parsed.data.id)) throw new HttpError(400, "Invalid product reference.");
  const product = await db.from("products").select("id,maker_verified,name,material,story,product_images(id)").eq("id", parsed.data.id).maybeSingle();
  if (product.error || !product.data) throw new HttpError(404, "Product not found.");
  if (!product.data.product_images.length) throw new HttpError(400, "Add at least one photo before sending it for review.");
  if (!product.data.material?.trim() || !product.data.story?.trim()) throw new HttpError(400, "Add what it's made of and its story before sending it for review.");
  if (!product.data.maker_verified) throw new HttpError(400, "Tick the box confirming the details are true before sending it for review.");
  const result = await db.rpc("submit_product", { _product: parsed.data.id });
  if (result.error?.code === "P0001" && result.error.message) throw new HttpError(409, result.error.message);
  checkDb(result.error);
  res.json(SubmitProductResponse.parse({ id: parsed.data.id, message: "Sent to the Baksa team for review. We'll let you know here once it's approved, or if anything needs changing." }));
});
router.post("/admin/review", submissions, async (req, res): Promise<void> => {
  const { db, roles } = await identity(req);
  if (!roles.includes("admin")) throw new HttpError(403, "Baksa administrators only.");
  const parsed = ReviewProductBody.safeParse(req.body);
  if (!parsed.success || !uuid(parsed.data.productId)) throw new HttpError(400, "Check the listing review.");
  const p = parsed.data;
  if (p.decision === "approved" && ![p.handmade, p.material, p.photos, p.price, p.story].every(Boolean)) throw new HttpError(400, "All five checks must pass before approval.");
  if (p.decision === "changes" && !p.note.trim()) throw new HttpError(400, "Tell the maker what needs changing.");
  const result = await db.rpc("review_product", {
    _product: p.productId, _decision: p.decision, _note: p.note,
    _gates: { gate1_handmade: p.handmade, gate1_material: p.material, gate2_photos: p.photos, gate2_price: p.price, gate2_story: p.story },
  }); checkDb(result.error);
  res.json(ReviewProductResponse.parse({ id: p.productId, message: p.decision === "approved" ? "The product is published." : "Your change request is recorded for the maker." }));
});
export default router;
