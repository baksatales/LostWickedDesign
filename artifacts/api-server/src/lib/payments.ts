import type { SupabaseClient } from "@supabase/supabase-js";
import { capturePayment, fetchPayment, refundPayment, type RazorpayConfig, type RazorpayPayment } from "./razorpay";
import { HttpError } from "./supabase";
import { logger } from "./logger";
import { routeAfterPayment } from "./route";
import { notifyPaid, notifyRefund } from "./order-emails";

export type SettleOutcome =
  | "paid" | "already_paid" | "pending" | "failed" | "not_ours"
  | "refund_started" | "duplicate_refund_started";

function dbError(error: { code?: string; message?: string } | null, context: string): void {
  if (!error) return;
  logger.error({ code: error.code, context }, "Payment database call failed");
  if (error.code === "22023") throw new HttpError(400, "The payment did not match this checkout. Nothing was confirmed.");
  if (error.code === "42501") throw new HttpError(403, "This checkout is not available to your account.");
  if (["40001", "BK409"].includes(error.code ?? "")) throw new HttpError(409, "This checkout has expired or changed. Please start again.");
  throw new HttpError(502, "The payment could not be recorded yet. It will be retried; please do not pay again.");
}

/**
 * Bring one Razorpay payment to its final state. Always re-reads the payment from
 * Razorpay (never trusts a browser or webhook body for amounts), ignores payments
 * that do not belong to this site, captures authorized payments of ours, confirms
 * them in the database, and refunds payments that cannot be honoured.
 * Safe to call repeatedly for the same payment.
 */
export async function settlePayment(cfg: RazorpayConfig, service: SupabaseClient, paymentId: string): Promise<{ outcome: SettleOutcome; checkoutId?: string }> {
  let payment: RazorpayPayment = await fetchPayment(cfg, paymentId);
  if (!payment.order_id) return { outcome: "not_ours" };

  const lookup = await service.rpc("baksa_payment_lookup", { _provider_order: payment.order_id });
  dbError(lookup.error, "lookup");
  const ours = lookup.data as { checkoutId: string; amountPaise: number } | null;
  if (!ours) return { outcome: "not_ours" }; // e.g. a WordPress/WooCommerce payment on the same account

  if (payment.status === "failed") return { outcome: "failed", checkoutId: ours.checkoutId };
  if (payment.status === "created") return { outcome: "pending", checkoutId: ours.checkoutId };
  if (payment.amount !== ours.amountPaise || payment.currency !== "INR") {
    logger.error({ checkoutId: ours.checkoutId }, "Razorpay payment amount differs from bound order");
    throw new HttpError(400, "The payment did not match this checkout. Nothing was confirmed.");
  }
  // Already refunded at Razorpay (e.g. from the dashboard): never mark it paid here;
  // the refund.processed webhook records the refund.
  if (payment.status === "refunded") return { outcome: "refund_started", checkoutId: ours.checkoutId };
  if (payment.status === "authorized") payment = await capturePayment(cfg, payment.id, payment.amount);
  if (payment.status !== "captured") return { outcome: "pending", checkoutId: ours.checkoutId };

  const result = await service.rpc("baksa_payment_confirm", {
    _provider_order: payment.order_id, _provider_payment: payment.id,
    _amount: payment.amount, _currency: payment.currency, _method: payment.method ?? null,
  });
  dbError(result.error, "confirm");
  const state = (result.data as { state: string }).state;
  if (state === "paid" || state === "already_paid") {
    // Maker payouts (Route). Idempotent, and never blocks the confirmed payment.
    await routeAfterPayment(cfg, service, ours.checkoutId);
    // Order emails (script 042): sent once each, never holding up the payment.
    void notifyPaid(ours.checkoutId);
    return { outcome: state, checkoutId: ours.checkoutId };
  }

  if (state === "refund_required" || state === "already_refund_required" || state === "duplicate_payment") {
    // Same idempotency key per payment: retries never create a second refund.
    await refundPayment(cfg, payment.id, `baksa-auto-${payment.id}`, {
      checkout_id: ours.checkoutId,
      reason: state === "duplicate_payment" ? "duplicate payment" : "stock no longer available",
    });
    logger.warn({ checkoutId: ours.checkoutId, state }, "Automatic full refund requested");
    if (state !== "duplicate_payment") void notifyRefund({ checkoutId: ours.checkoutId }, payment.amount, true);
    return { outcome: state === "duplicate_payment" ? "duplicate_refund_started" : "refund_started", checkoutId: ours.checkoutId };
  }
  if (state === "already_refunded") return { outcome: "refund_started", checkoutId: ours.checkoutId };
  throw new HttpError(502, "Unexpected payment state.");
}
