import type { SupabaseClient } from "@supabase/supabase-js";
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import {
  GetSalesReadinessResponse, GetSalesOrdersResponse, QuoteSalesOrderBody,
  QuoteSalesOrderResponse, UpdateSalesOrderBody, UpdateSalesOrderParams,
  StartSalesCheckoutBody, StartSalesCheckoutResponse, GetSalesCheckoutParams, GetSalesCheckoutResponse,
  VerifySalesPaymentParams, VerifySalesPaymentBody, VerifySalesPaymentResponse,
  CancelSalesCheckoutParams, CancelSalesCheckoutResponse,
  GetSalesAddressesResponse, AddSalesAddressBody, AddSalesAddressResponse,
} from "@workspace/api-zod";
import { stateFromPincode } from "../lib/domain";
import {
  identity, safeConnection, salesDevelopmentAuthorized, serviceConfigured, serviceConnection, HttpError,
} from "../lib/supabase";
import { createOrder, razorpayConfig, verifyCheckoutSignature, RazorpayError, type RazorpayConfig } from "../lib/razorpay";
import { settlePayment } from "../lib/payments";
import { logger } from "../lib/logger";
import { notifyStep } from "../lib/order-emails";

const router: IRouter = Router();
router.use("/sales", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

function rpcError(error: { code?: string; message?: string; details?: string; hint?: string } | null) {
  if (!error) return;
  logger.warn({ code: error.code, message: error.message, details: error.details, hint: error.hint }, "sales database refusal");
  if (error.code === "42501") throw new HttpError(403, "This record is not available to your account.");
  if (["40001", "BK409"].includes(error.code ?? "") && /not approved for sales/i.test(error.message ?? "")) {
    throw new HttpError(409, "A piece in your bag is waiting for the Baksa team to re-approve its price or details. Please try again later.");
  }
  if (["40001", "BK409"].includes(error.code ?? "")) throw new HttpError(409, "Stock, approval or order status changed. Refresh before trying again.");
  if (["PGRST202", "42883", "42P01"].includes(error.code ?? "")) {
    throw new HttpError(503, "The reviewed sales migration has not been verified on the authorized development project. Nothing was saved.");
  }
  if (["55000", "P0001", "22P02"].includes(error.code ?? "")) throw new HttpError(400, "Check the saved address, approved products, quantities and required order details.");
  if (/abort|timeout/i.test(error.message ?? "")) throw new HttpError(504, "The database is taking too long to answer. Nothing was charged; please try again in a minute.");
  throw new HttpError(502, `The database could not confirm this action (ref ${error.code || "none"}). No success has been recorded.`);
}
async function salesIdentity(req: Request, adminOnly = false) {
  // Isolated sample tokens are not JWTs. Reject before any hosted Auth request.
  if (!/^Bearer [^.]+\.[^.]+\.[^.]+$/i.test(req.get("authorization") ?? "")) {
    throw new HttpError(401, "A verified real account is required. Sample sessions cannot use sales operations.");
  }
  if (!salesDevelopmentAuthorized()) throw new HttpError(503, "Sales access is disabled until the exact development Supabase project is authorized. No changes were saved.");
  const account = await identity(req);
  if (adminOnly && !account.roles.includes("admin")) throw new HttpError(403, "Only the verified Baksa operator can access sales operations.");
  return account;
}
/** Razorpay keys and the server-only Supabase key, or null. */
function paymentsConfig(): RazorpayConfig | null {
  const cfg = razorpayConfig();
  return cfg && serviceConfigured() ? cfg : null;
}
function paymentsRequired(): RazorpayConfig {
  const cfg = paymentsConfig();
  if (!cfg) throw new HttpError(503, "Payments are not configured yet. No reservation, order or charge was created.");
  return cfg;
}
function providerError(error: unknown): never {
  if (error instanceof HttpError) throw error;
  if (error instanceof RazorpayError) {
    logger.error({ status: error.status, code: error.code, description: error.message }, "Razorpay request failed");
    if (error.status === 401) throw new HttpError(503, "Payments are not set up correctly yet (Razorpay refused the shop's keys). You have not been charged.");
    if (error.status === 504) throw new HttpError(504, "Razorpay could not be reached. You have not been charged; please try again in a minute.");
    throw new HttpError(502, `The payment service did not respond as expected (ref ${error.status} ${error.code}). You have not been charged twice; please try again.`);
  }
  throw error;
}
/** Shared by the public readiness check and the admin Sales & payments screen. */
export async function salesReadinessReport() {
  const developmentAuthorized = salesDevelopmentAuthorized();
  const payments = paymentsConfig();
  let schemaReady = false, approvedProducts = 0, reservationsEnabled = false, shippingConfigured = false;
  const blockers: string[] = [];
  if (!developmentAuthorized) blockers.push("Confirm and authorize the exact development Supabase project. Connection settings alone are not authorization.");
  else {
    try {
      const db = await safeConnection();
      const result = await db.rpc("baksa_sales_readiness");
      if (result.error || !result.data?.schemaReady) blockers.push("Apply and verify the reviewed sales migration on the authorized development project.");
      else {
        schemaReady = true;
        approvedProducts = Number(result.data.approvedProducts) || 0;
        reservationsEnabled = result.data.reservationsEnabled === true;
        shippingConfigured = result.data.shippingConfigured === true;
        if (!shippingConfigured) blockers.push("Confirm shipping prices and the free-delivery threshold.");
        if (!reservationsEnabled) blockers.push("Enable stock reservations in the sales policy once testing is approved.");
        if (!approvedProducts) blockers.push("Approve real launch product facts, prices and inventory. Sample listings are not approved stock.");
      }
    } catch {
      blockers.push("The development database connection or security revision could not be verified.");
    }
  }
  if (!payments) blockers.push("Add the Razorpay key id, key secret, webhook secret and the server-only Supabase service key.");
  const checkoutEnabled = developmentAuthorized && schemaReady && approvedProducts > 0 && reservationsEnabled
    && shippingConfigured && !!payments;
  return {
    checkoutEnabled, developmentAuthorized, schemaReady, approvedProducts,
    provider: payments ? `razorpay_${payments.mode}` : "not_connected", blockers,
    // The shop shows real makers and products whenever the database is ready, even while orders are paused.
    catalogLive: developmentAuthorized && schemaReady,
  };
}
router.get("/sales/readiness", async (_req, res): Promise<void> => {
  const report = await salesReadinessReport();
  res.json({ ...GetSalesReadinessResponse.parse(report), catalogLive: report.catalogLive });
});
/** Holiday mode (script 026): refuse pieces from a maker who has paused their shop. */
async function refusePaused(db: SupabaseClient, productIds: string[]): Promise<void> {
  type Row = { maker_id: string; makers: { brand: string; holiday_until: string | null } | { brand: string; holiday_until: string | null }[] | null };
  let rows: { data: Row[] | null; error: unknown };
  try { rows = await db.from("products").select("maker_id,makers(brand,holiday_until)").in("id", productIds).returns<Row[]>(); }
  catch { return; } // never block a sale on this check failing
  if (rows.error || !Array.isArray(rows.data)) return;
  const list = rows.data;
  for (const makerId of new Set(list.map(r => r.maker_id))) {
    const paused = await db.rpc("baksa_maker_paused", { _maker: makerId }).then(r => r, () => null);
    if (!paused || paused.error || paused.data !== true) continue; // before script 026, or not paused
    const row = list.find(r => r.maker_id === makerId)!;
    const m = Array.isArray(row.makers) ? row.makers[0] : row.makers;
    const back = m?.holiday_until ? new Date(`${m.holiday_until}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long" }) : "";
    throw new HttpError(409, `${m?.brand ?? "One of the makers"} is taking a short break${back ? ` until ${back}` : ""}. Remove their pieces from your bag to continue.`);
  }
}

// A bag line is a piece ({productId}) or a bundle ({bundleId}, script 041), with a whole quantity.
type Line = { productId: string; quantity: number } | { bundleId: string; quantity: number };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function saleLines(v: unknown): Line[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 50) return null;
  const out: Line[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const l = raw as Record<string, unknown>; const keys = Object.keys(l).sort().join(",");
    if (!Number.isInteger(l.quantity) || (l.quantity as number) < 1 || (l.quantity as number) > 50) return null;
    if (keys === "productId,quantity" && typeof l.productId === "string" && UUID_RE.test(l.productId)) out.push({ productId: l.productId, quantity: l.quantity as number });
    else if (keys === "bundleId,quantity" && typeof l.bundleId === "string" && UUID_RE.test(l.bundleId)) out.push({ bundleId: l.bundleId, quantity: l.quantity as number });
    else return null;
  }
  return out;
}
/** The generated schemas know only product lines: check the other fields with a stand-in line. */
const withStandIn = (body: Record<string, unknown>) => ({ ...body, lines: [{ productId: "00000000-0000-4000-8000-000000000000", quantity: 1 }] });
/** Every piece a bag touches, including the pieces inside bundles (for the holiday check). */
async function piecesIn(db: SupabaseClient, lines: Line[]): Promise<string[]> {
  const ids = lines.flatMap(l => ("productId" in l ? [l.productId] : []));
  const bundleIds = lines.flatMap(l => ("bundleId" in l ? [l.bundleId] : []));
  if (bundleIds.length) {
    const r = await db.rpc("baksa_public_bundles").then(x => x, () => null);
    const list = (Array.isArray(r?.data) ? r!.data : []) as { id: string; items: { productId: string }[] }[];
    for (const b of list) if (bundleIds.includes(b.id)) ids.push(...b.items.map(i => i.productId));
  }
  return [...new Set(ids)];
}

router.post("/sales/quote", writes, async (req, res): Promise<void> => {
  const { db } = await salesIdentity(req);
  const parsed = QuoteSalesOrderBody.safeParse(withStandIn(req.body ?? {}));
  const lines = saleLines(req.body?.lines);
  // Explicitly reject browser totals/payment assertions instead of silently stripping them.
  if (!parsed.success || !lines || Object.keys(req.body).some(key => !["lines", "addressId"].includes(key))) {
    throw new HttpError(400, "Send only product references, whole quantities and your saved address reference.");
  }
  await refusePaused(db, await piecesIn(db, lines));
  const { data, error } = await db.rpc("baksa_sales_quote", { _lines: lines, _address: parsed.data.addressId });
  rpcError(error);
  const quote = QuoteSalesOrderResponse.parse(data);
  // Keep which bundle a line belongs to (the generated schema doesn't list it).
  const raw = (data as { lines?: { bundleId?: string; bundleName?: string }[] }).lines ?? [];
  res.json({ ...quote, lines: quote.lines.map((l, i) => (raw[i]?.bundleId ? { ...l, bundleId: raw[i]!.bundleId, bundleName: raw[i]!.bundleName ?? "" } : l)) });
});
const CHECKOUT_KEYS = ["lines", "addressId", "idempotencyKey", "giftNote", "hidePrices", "gstInvoice"];
// GSTIN: state code, PAN, entity number, "Z", check character.
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const paymentMessages: Record<string, string> = {
  paid: "Payment received. Your order is confirmed.",
  pending: "We are waiting for Razorpay to confirm your payment. Please do not pay again.",
  failed: "The payment did not go through. You have not been charged.",
  refunded: "This payment has been refunded.",
  refund_pending: "We could not complete this order, so a full refund has been started. It usually reaches you in 5-7 working days.",
};
function paymentState(checkoutId: string, status: string, providerStatus?: string, orderRefs?: unknown) {
  const paymentStatus = status === "paid" ? "paid"
    : status === "refunded" ? "refunded"
    : providerStatus === "refund_required" ? "refund_pending"
    : status === "failed" ? "failed" : "pending";
  // Order numbers only once paid: before that they are not trackable.
  const refs = paymentStatus === "paid" && Array.isArray(orderRefs) ? orderRefs.filter((r): r is string => typeof r === "string") : undefined;
  return { checkoutId, paymentStatus, message: paymentMessages[paymentStatus]!, ...(refs?.length ? { orderRefs: refs } : {}) };
}
// Reserve stock (15 minutes) and bind one Razorpay order for the server-priced total.
router.post("/sales/checkouts", writes, async (req, res): Promise<void> => {
  const { db, user } = await salesIdentity(req);
  const parsed = StartSalesCheckoutBody.safeParse(withStandIn(req.body ?? {}));
  const lines = saleLines(req.body?.lines);
  if (!parsed.success || !lines || Object.keys(req.body).some(key => !CHECKOUT_KEYS.includes(key))) {
    throw new HttpError(400, "Send only product references, whole quantities, your saved address and a request key.");
  }
  const gst = parsed.data.gstInvoice ? { businessName: parsed.data.gstInvoice.businessName.trim(), gstin: parsed.data.gstInvoice.gstin.trim().toUpperCase() } : null;
  if (gst && (!GSTIN.test(gst.gstin) || gst.businessName.length < 2)) {
    throw new HttpError(400, "Check the GSTIN (15 characters, like 07ABCDE1234F1Z5) and the business name.");
  }
  await refusePaused(db, await piecesIn(db, lines));
  const cfg = paymentsRequired(); // before reserving, so stock is never held without a way to pay
  const service = serviceConnection();
  const reserved = await db.rpc("baksa_sales_reserve", {
    _lines: lines, _address: parsed.data.addressId, _key: parsed.data.idempotencyKey, _gift_note: parsed.data.giftNote ?? "",
  });
  rpcError(reserved.error);
  const checkoutId = String(reserved.data?.checkoutId ?? "");
  if (reserved.data?.state !== "reserved" || reserved.data?.paymentStatus !== "pending") {
    throw new HttpError(409, "This checkout has expired or is already settled. Please start again.");
  }
  // Gift packing slip and GST invoice details (script 019). Before 019 is run they are
  // skipped (logged) rather than blocking the payment.
  if (parsed.data.hidePrices || gst) {
    const extras = await db.rpc("baksa_checkout_set_extras", {
      _checkout: checkoutId, _hide_prices: parsed.data.hidePrices ?? false, _business: gst?.businessName ?? "", _gstin: gst?.gstin ?? "",
    });
    if (extras.error) {
      if (["PGRST202", "42883", "42P01"].includes(extras.error.code ?? "")) logger.warn({ checkoutId }, "checkout extras not saved: run script 019");
      else if (["23514", "22P02"].includes(extras.error.code ?? "")) throw new HttpError(400, "Check the GSTIN and the business name.");
      else rpcError(extras.error);
    }
  }
  const prepare = async () => {
    const result = await service.rpc("baksa_payment_prepare", { _checkout: checkoutId, _user: user.id });
    rpcError(result.error);
    return result.data as { totalPaise: number; expiresAt: string; providerOrderId: string | null };
  };
  let prep = await prepare();
  let orderId = prep.providerOrderId;
  if (!orderId) {
    const order = await createOrder(cfg, prep.totalPaise, checkoutId, { checkout_id: checkoutId }).catch(providerError);
    if (order.amount !== prep.totalPaise || order.currency !== "INR") throw new HttpError(502, "The payment order did not match your total. Nothing was charged.");
    const bind = await service.rpc("baksa_payment_bind", { _checkout: checkoutId, _user: user.id, _provider_order: order.id, _amount: prep.totalPaise });
    if (["40001", "BK409"].includes(bind.error?.code ?? "")) { prep = await prepare(); orderId = prep.providerOrderId; } // a parallel request bound first
    else { rpcError(bind.error); orderId = order.id; }
  }
  if (!orderId) throw new HttpError(409, "This checkout changed. Please start again.");
  res.json(StartSalesCheckoutResponse.parse({
    checkoutId, razorpayOrderId: orderId, amountPaise: prep.totalPaise, currency: "INR", keyId: cfg.keyId, expiresAt: prep.expiresAt,
  }));
});
router.get("/sales/checkouts/:id", async (req, res): Promise<void> => {
  const { user } = await salesIdentity(req);
  const params = GetSalesCheckoutParams.safeParse(req.params);
  if (!params.success) throw new HttpError(400, "Check the checkout reference.");
  paymentsRequired();
  const result = await serviceConnection().rpc("baksa_payment_status", { _checkout: params.data.id, _user: user.id });
  rpcError(result.error);
  res.json(GetSalesCheckoutResponse.parse(paymentState(params.data.id, result.data.paymentStatus, result.data.providerStatus, result.data.orderRefs)));
});
// Razorpay Checkout's success handler posts here. The signature proves the
// order/payment pair; the payment itself is then re-read from Razorpay.
router.post("/sales/checkouts/:id/verify", writes, async (req, res): Promise<void> => {
  const { user } = await salesIdentity(req);
  const params = VerifySalesPaymentParams.safeParse(req.params);
  const body = VerifySalesPaymentBody.safeParse(req.body);
  if (!params.success || !body.success || Object.keys(req.body).some(key =>
    !["razorpayOrderId", "razorpayPaymentId", "razorpaySignature"].includes(key))) {
    throw new HttpError(400, "The payment confirmation was incomplete. You have not been charged twice; please contact us if money left your account.");
  }
  const cfg = paymentsRequired();
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = body.data;
  if (!verifyCheckoutSignature(cfg, razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
    logger.warn({ checkoutId: params.data.id }, "Rejected checkout callback with an invalid signature");
    throw new HttpError(400, "The payment could not be verified. If money left your account, it will be confirmed or refunded automatically.");
  }
  const service = serviceConnection();
  const owned = await service.rpc("baksa_payment_status", { _checkout: params.data.id, _user: user.id });
  rpcError(owned.error);
  if (owned.data?.providerOrderId !== razorpayOrderId) throw new HttpError(400, "This payment does not belong to this checkout.");
  await settlePayment(cfg, service, razorpayPaymentId).catch(providerError);
  const after = await service.rpc("baksa_payment_status", { _checkout: params.data.id, _user: user.id });
  rpcError(after.error);
  res.json(VerifySalesPaymentResponse.parse(paymentState(params.data.id, after.data.paymentStatus, after.data.providerStatus, after.data.orderRefs)));
});
router.post("/sales/checkouts/:id/cancel", writes, async (req, res): Promise<void> => {
  const { db } = await salesIdentity(req);
  const params = CancelSalesCheckoutParams.safeParse(req.params);
  if (!params.success) throw new HttpError(400, "Check the checkout reference.");
  const result = await db.rpc("baksa_sales_cancel", { _checkout: params.data.id });
  rpcError(result.error);
  res.json(CancelSalesCheckoutResponse.parse({ id: params.data.id, message: "Checkout cancelled and the items released. Nothing was charged." }));
});
router.get("/sales/operator/orders", async (req, res): Promise<void> => {
  const { db } = await salesIdentity(req, true);
  // Verify the feed with immutable shipping snapshots exists before exposing ops.
  const readiness = await db.rpc("baksa_sales_readiness"); rpcError(readiness.error);
  if (!readiness.data?.schemaReady) throw new HttpError(503, "The reviewed sales migration has not been verified.");
  const result = await db.rpc("baksa_order_feed"); rpcError(result.error);
  res.json(GetSalesOrdersResponse.parse({ environment: "development", orders: result.data ?? [] }));
});
router.patch("/sales/operator/orders/:id", writes, async (req, res): Promise<void> => {
  const { db } = await salesIdentity(req, true);
  const params = UpdateSalesOrderParams.safeParse(req.params);
  const parsed = UpdateSalesOrderBody.safeParse(req.body);
  if (!params.success || !parsed.success) throw new HttpError(400, "Check the order reference, status and tracking details.");
  const p = parsed.data;
  if (p.status === "dispatched" && (!p.carrier.trim() || !p.trackingNumber.trim())) throw new HttpError(400, "Add the courier and tracking number before dispatch.");
  if (["delayed", "problem"].includes(p.status) && !p.note.trim()) throw new HttpError(400, "Explain the delay or problem.");
  const readiness = await db.rpc("baksa_sales_readiness"); rpcError(readiness.error);
  if (!readiness.data?.schemaReady) throw new HttpError(503, "The reviewed sales migration has not been verified.");
  const result = await db.rpc("baksa_fulfil_order", {
    _order: params.data.id, _status: p.status, _tracking: p.trackingNumber.trim(), _carrier: p.carrier.trim(), _note: p.note.trim(),
  });
  rpcError(result.error);
  void notifyStep(params.data.id, p.status);
  res.json({ id: params.data.id, message: "Order fulfilment and its audit event were saved. No courier booking, payment, refund or payout was initiated." });
});
// ---------- saved delivery addresses (the buyer's own, via row-level security) ----------
/** Turns a refused address insert into a message that says what to fix, and logs the real cause. */
function addressError(error: { code?: string; message?: string; details?: string; hint?: string } | null): never {
  logger.warn({ code: error?.code, message: error?.message, details: error?.details, hint: error?.hint }, "address insert refused");
  const code = error?.code ?? "none";
  const text = `${error?.message ?? ""} ${error?.details ?? ""}`;
  if (code === "23514") {
    if (/phone/i.test(text)) throw new HttpError(400, "Check the mobile number: 10 digits, starting with 6, 7, 8 or 9.");
    if (/pincode/i.test(text)) throw new HttpError(400, "Check the PIN code: 6 digits, not starting with 0.");
    throw new HttpError(400, "One of the address fields is not in the expected format. Please check it.");
  }
  if (code === "23505" && /one_default_address/.test(text)) throw new HttpError(503, "Run script 020 (fix default address) in Supabase, then save the address again.");
  if (code === "23502") throw new HttpError(400, "Please fill in the name, mobile number, house, road and PIN code.");
  if (code === "42501") throw new HttpError(403, `Your account is not allowed to save addresses yet (ref ${code}). Please sign out and in again.`);
  if (/abort|timeout/i.test(text) || code === "57014") throw new HttpError(504, "Saving the address is taking too long. Please try again in a minute.");
  throw new HttpError(502, `The address could not be saved (ref ${code}). Please try again.`);
}
const ADDRESS_FIELDS = "id,full_name,phone,house,road,pincode,city,state,is_default";
const toAddress = (a: Record<string, unknown>) => ({
  id: String(a.id), fullName: String(a.full_name), phone: String(a.phone), house: String(a.house), road: String(a.road),
  pincode: String(a.pincode), city: String(a.city ?? ""), state: String(a.state), isDefault: Boolean(a.is_default),
});
router.get("/sales/addresses", async (req, res): Promise<void> => {
  const { db, user } = await salesIdentity(req);
  const result = await db.from("addresses").select(ADDRESS_FIELDS).eq("user_id", user.id)
    .order("is_default", { ascending: false }).order("created_at", { ascending: false }).limit(20);
  if (result.error) throw new HttpError(502, "Your saved addresses could not be loaded. Please try again.");
  res.json(GetSalesAddressesResponse.parse({ addresses: (result.data ?? []).map(toAddress) }));
});
router.post("/sales/addresses", writes, async (req, res): Promise<void> => {
  const { db, user } = await salesIdentity(req);
  const parsed = AddSalesAddressBody.safeParse(req.body);
  if (!parsed.success || Object.keys(req.body).some(k => !["fullName", "phone", "house", "road", "pincode", "city"].includes(k))) {
    throw new HttpError(400, "Check the name, 10-digit mobile number, house, road and 6-digit PIN code.");
  }
  const a = parsed.data;
  const state = stateFromPincode(a.pincode);
  if (!state) throw new HttpError(400, "We could not find the state for this PIN code. Please check it.");
  const result = await db.from("addresses").insert({
    user_id: user.id, full_name: a.fullName.trim(), phone: a.phone, house: a.house.trim(), road: a.road.trim(),
    pincode: a.pincode, city: a.city?.trim() || null, state, is_default: true,
  }).select(ADDRESS_FIELDS).single();
  if (result.error || !result.data) addressError(result.error);
  res.json(AddSalesAddressResponse.parse(toAddress(result.data)));
});
export default router;
