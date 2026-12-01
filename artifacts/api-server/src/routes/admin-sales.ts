import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import {
  GetAdminSalesResponse, SetAdminSalesPolicyBody, SetAdminSalesPolicyResponse,
  ApproveProductForSaleBody, ApproveProductForSaleParams, ApproveProductForSaleResponse,
  WithdrawProductFromSaleParams, WithdrawProductFromSaleResponse,
  ReviewProductListingBody, ReviewProductListingParams, ReviewProductListingResponse,
  GetAdminOrdersResponse, UpdateAdminOrderBody, UpdateAdminOrderParams, UpdateAdminOrderResponse,
} from "@workspace/api-zod";
import { identity, HttpError } from "../lib/supabase";
import { routeEnabled } from "../lib/razorpay";
import { salesReadinessReport } from "./sales";
import { logger } from "../lib/logger";
import { notifyStep } from "../lib/order-emails";

/** Admin "Sales & payments" endpoints. The database functions check is_admin()
 * themselves; the role check here only gives a clearer message sooner. */
const router: IRouter = Router();
router.use(["/admin/sales", "/admin/orders"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the verified Baksa operator can use this screen.");
  return who;
}
function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message }, "admin sales database refusal");
  // Supabase's safe-update check (UPDATE without WHERE): fixed by script 018.
  if (error.code === "21000") throw new HttpError(503, "Run script 018 (fix sales policy save) in Supabase, then save again.");
  if (error.code === "42501") throw new HttpError(403, "Only the verified Baksa operator can do this.");
  if (error.code === "22023") throw new HttpError(400, "One of the values is outside the allowed range.");
  if (error.code === "P0001" && error.message) throw new HttpError(409, error.message); // a business rule explains itself
  throw new HttpError(502, fallback);
}

router.get("/admin/sales", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const [overview, readiness] = await Promise.all([db.rpc("baksa_admin_sales_overview"), salesReadinessReport()]);
  dbError(overview.error, "The sales overview could not be loaded. Has script 012 been run in Supabase?");
  const cron = (process.env["ROUTE_CRON_SECRET"] ?? "").trim().length >= 24;
  res.json(GetAdminSalesResponse.parse({
    ...overview.data,
    setup: {
      paymentsConfigured: readiness.provider !== "not_connected", provider: readiness.provider,
      routeEnabled: routeEnabled(), schedulerConfigured: cron, checkoutEnabled: readiness.checkoutEnabled,
      blockers: readiness.blockers,
    },
  }));
});

router.put("/admin/sales/policy", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const parsed = SetAdminSalesPolicyBody.safeParse(req.body);
  const keys = ["shippingFeePaise", "freeShippingOverPaise", "reservationsEnabled", "commissionPct", "commissionGstPct", "tcsPct", "paymentFeePct", "returnWindowDays"];
  if (!parsed.success || Object.keys(req.body).some(k => !keys.includes(k))) throw new HttpError(400, "Check the shipping amounts and rates.");
  const v = parsed.data;
  const result = await db.rpc("baksa_admin_set_sales_policy", {
    _shipping_fee_paise: v.shippingFeePaise, _free_over_paise: v.freeShippingOverPaise, _reservations: v.reservationsEnabled,
    _commission_pct: v.commissionPct, _commission_gst_pct: v.commissionGstPct, _tcs_pct: v.tcsPct,
    _payment_fee_pct: v.paymentFeePct, _return_window_days: v.returnWindowDays,
  });
  dbError(result.error, "The settings could not be saved. Nothing was changed.");
  res.json(SetAdminSalesPolicyResponse.parse({ id: "policy", message: "Saved. New rates apply to future sales; earlier orders keep their original split." }));
});

router.post("/admin/sales/products/:id/approve", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = ApproveProductForSaleParams.safeParse(req.params);
  const body = ApproveProductForSaleBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(k => k !== "factsPriceStockConfirmed")) {
    throw new HttpError(400, "Tick the confirmation that the facts, price and stock are real.");
  }
  const result = await db.rpc("baksa_sales_approve_listing", { _product: params.data.id, _facts_price_stock_confirmed: true });
  dbError(result.error, "The approval could not be saved. Nothing was changed.");
  res.json(ApproveProductForSaleResponse.parse({ id: params.data.id, message: "Approved for sale at its current facts, price and photos." }));
});

// Listing reviews (A.3 / M.4): waiting, changes asked and recently approved listings, with photos and facts.
router.get("/admin/reviews", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const result = await db.from("products")
    .select("id,slug,name,price_paise,gst_pct,stock,made_to_order,dispatch_days,material,technique,size,story,status,review_note,maker_verified,submitted_at,published_at,updated_at,maker_id,makers(brand,city,state,gst_registered,trusted),product_images(url,sort)")
    .in("status", ["review", "changes", "live"]).order("submitted_at", { ascending: true, nullsFirst: false }).limit(300);
  dbError(result.error, "Listings could not be loaded.");
  type Img = { url: string; sort: number };
  const rows = (result.data ?? []) as unknown as Record<string, unknown>[];
  res.set("Cache-Control", "no-store");
  res.json({ listings: rows.map(p => {
    const m = (Array.isArray(p.makers) ? p.makers[0] : p.makers) as Record<string, unknown> | null;
    return {
      id: p.id, slug: p.slug ?? "", name: p.name, pricePaise: p.price_paise, gstPct: Number(p.gst_pct), stock: p.stock, madeToOrder: p.made_to_order,
      dispatchDays: p.dispatch_days, material: p.material ?? "", technique: p.technique ?? "", size: p.size ?? "", story: p.story ?? "",
      status: p.status, reviewNote: p.review_note ?? "", makerVerified: p.maker_verified, submittedAt: p.submitted_at, publishedAt: p.published_at,
      makerId: p.maker_id, maker: m?.brand ?? "", makerCity: m?.city ?? "", makerState: m?.state ?? "", makerGstRegistered: !!m?.gst_registered,
      images: [...((p.product_images ?? []) as Img[])].sort((x, y) => x.sort - y.sort).map(i => i.url),
    };
  }) });
});
// The five BT Verified checks. Approval needs all five; changes need a note for the maker.
router.post("/admin/sales/products/:id/review", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = ReviewProductListingParams.safeParse(req.params);
  const body = ReviewProductListingBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(k => !["decision", "gates", "note"].includes(k))) {
    throw new HttpError(400, "Choose approve or ask for changes, with the five checks.");
  }
  const { decision, gates, note } = body.data;
  if (decision === "approved" && !Object.values(gates).every(Boolean)) throw new HttpError(400, "All five checks must pass before a listing goes live.");
  if (decision === "changes" && !note?.trim()) throw new HttpError(400, "Tell the maker what to change.");
  // Handles both: listings waiting in review, and already-live listings with no recorded review.
  const result = await db.rpc("baksa_admin_review_listing", {
    _product: params.data.id, _decision: decision, _note: note?.trim() || null,
    _gates: { gate1_handmade: gates.handmade, gate1_material: gates.material, gate2_photos: gates.photos, gate2_price: gates.price, gate2_story: gates.story },
  });
  dbError(result.error, "The review could not be saved. Nothing was changed.");
  res.json(ReviewProductListingResponse.parse({ id: params.data.id, message: decision !== "approved"
    ? "Sent back to the maker with your note."
    : result.data === "recorded" ? "Review recorded. Next, approve it for sale." : "Listing approved and live. Next, approve it for sale." }));
});
router.post("/admin/sales/products/:id/withdraw", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = WithdrawProductFromSaleParams.safeParse(req.params);
  if (!params.success) throw new HttpError(400, "Check the product reference.");
  const result = await db.rpc("baksa_admin_withdraw_sale", { _product: params.data.id });
  dbError(result.error, "The product could not be taken off sale. Nothing was changed.");
  res.json(WithdrawProductFromSaleResponse.parse({ id: params.data.id, message: "Taken off sale. The listing itself is unchanged." }));
});
// ---------- Orders (A.1) ----------
router.get("/admin/orders", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const result = await db.rpc("baksa_admin_order_feed");
  dbError(result.error, "Orders could not be loaded. Has script 014 been run in Supabase?");
  res.json(GetAdminOrdersResponse.parse({ orders: result.data ?? [] }));
});
router.patch("/admin/orders/:id", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = UpdateAdminOrderParams.safeParse(req.params);
  const body = UpdateAdminOrderBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(k => !["status", "trackingNumber", "carrier", "note"].includes(k))) {
    throw new HttpError(400, "Check the order step, courier, tracking number and note.");
  }
  const v = body.data;
  if (v.status === "dispatched" && (!v.carrier.trim() || !v.trackingNumber.trim())) throw new HttpError(400, "Add the courier and tracking number before marking it dispatched.");
  if ((v.status === "delayed" || v.status === "problem") && !v.note.trim()) throw new HttpError(400, "Add a note explaining the delay or problem.");
  const result = await db.rpc("baksa_fulfil_order", {
    _order: params.data.id, _status: v.status, _tracking: v.trackingNumber.trim(), _carrier: v.carrier.trim(), _note: v.note.trim(),
  });
  if (["40001", "BK409"].includes(result.error?.code ?? "")) throw new HttpError(409, result.error?.message === "Payment is not confirmed"
    ? "This order is not paid, so it cannot be fulfilled." : "That step is not possible from the order's current state. Refresh and try again.");
  dbError(result.error, "The order could not be updated. Nothing was changed.");
  void notifyStep(params.data.id, v.status); // the buyer's email (script 042)
  const label: Record<string, string> = { packed: "Marked packed.", dispatched: "Marked dispatched with courier and tracking.",
    delivered: "Marked delivered. The maker's payout releases after the return window.", delayed: "Marked delayed with your note.", problem: "Marked as a problem with your note." };
  res.json(UpdateAdminOrderResponse.parse({ id: params.data.id, message: label[v.status] }));
});
export default router;
