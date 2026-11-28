import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createTransfers, fetchPaymentTransfers, releaseTransferHold, reverseTransfer, routeEnabled,
  RazorpayError, type RazorpayConfig, type RazorpayTransfer,
} from "./razorpay";
import { HttpError } from "./supabase";
import { logger } from "./logger";

type Pending = { id: string; orderNo: string; paymentId: string; account: string; amountPaise: number };

function must<T>(result: { data: T; error: { code?: string } | null }, context: string): T {
  if (result.error) {
    logger.error({ code: result.error.code, context }, "Route database call failed");
    throw new HttpError(502, "Payout records could not be updated.");
  }
  return result.data;
}
const noteOf = (t: RazorpayTransfer) =>
  t.notes && !Array.isArray(t.notes) ? (t.notes as Record<string, string>)["baksa_transfer"] : undefined;

/** Create (on hold) every planned transfer still pending, for one checkout or all.
 * Before creating, existing transfers on the payment are matched by our note,
 * so a retry after a timeout never pays a maker twice. */
export async function createPendingTransfers(cfg: RazorpayConfig, service: SupabaseClient, checkoutId: string | null = null) {
  const counts = { created: 0, failed: 0, skipped: !routeEnabled() };
  if (counts.skipped) return counts;
  const pending = must(await service.rpc("baksa_route_pending", { _checkout: checkoutId }), "pending") as Pending[];
  const byPayment = new Map<string, Pending[]>();
  for (const p of pending) byPayment.set(p.paymentId, [...(byPayment.get(p.paymentId) ?? []), p]);

  for (const [paymentId, rows] of byPayment) {
    try {
      const existing = new Map<string, string>();
      for (const t of (await fetchPaymentTransfers(cfg, paymentId)).items ?? []) {
        const ours = noteOf(t); if (ours) existing.set(ours, t.id);
      }
      const missing = rows.filter(r => !existing.has(r.id));
      if (missing.length) {
        const made = await createTransfers(cfg, paymentId, missing.map(r => ({
          account: r.account, amount: r.amountPaise, notes: { baksa_transfer: r.id, order_no: r.orderNo },
        })));
        for (const t of made.items ?? []) { const ours = noteOf(t); if (ours) existing.set(ours, t.id); }
      }
      for (const r of rows) {
        const transferId = existing.get(r.id);
        if (transferId) { must(await service.rpc("baksa_route_created", { _transfer: r.id, _provider_transfer: transferId }), "created"); counts.created++; }
        else { must(await service.rpc("baksa_route_failed", { _transfer: r.id, _error: "Razorpay did not return this transfer" }), "failed"); counts.failed++; }
      }
    } catch (error) {
      const message = error instanceof RazorpayError ? `${error.code}: ${error.message}` : "Unexpected error";
      logger.error({ paymentId, message }, "Route transfer creation failed");
      for (const r of rows) await service.rpc("baksa_route_failed", { _transfer: r.id, _error: message });
      counts.failed += rows.length;
    }
  }
  return counts;
}

/** Plan transfers for a newly paid checkout and create them. Never throws:
 * a payout problem must not undo or block a confirmed customer payment. */
export async function routeAfterPayment(cfg: RazorpayConfig, service: SupabaseClient, checkoutId: string): Promise<void> {
  try {
    must(await service.rpc("baksa_route_plan", { _checkout: checkoutId }), "plan");
    await createPendingTransfers(cfg, service, checkoutId);
  } catch (error) {
    logger.error({ checkoutId, status: (error as { status?: number }).status }, "Payout planning failed; the scheduled run will retry");
  }
}

/** Release held transfers whose line was delivered and whose return window closed. */
export async function releaseDueTransfers(cfg: RazorpayConfig, service: SupabaseClient) {
  const counts = { released: 0, failed: 0, skipped: !routeEnabled() };
  if (counts.skipped) return counts;
  const due = must(await service.rpc("baksa_route_due", {}), "due") as { id: string; transferId: string }[];
  for (const t of due) {
    try {
      await releaseTransferHold(cfg, t.transferId);
      must(await service.rpc("baksa_route_released", { _transfer: t.id }), "released");
      counts.released++;
    } catch (error) {
      logger.error({ transfer: t.id, code: (error as RazorpayError).code }, "Releasing a held payout failed");
      counts.failed++;
    }
  }
  return counts;
}

/** After a full refund: stop unsent payouts and pull back created ones. */
export async function reverseTransfersForPayment(cfg: RazorpayConfig, service: SupabaseClient, paymentId: string) {
  const counts = { cancelled: 0, reversed: 0, failed: 0 };
  counts.cancelled = Number(must(await service.rpc("baksa_route_cancel_unsent", { _payment: paymentId }), "cancel")) || 0;
  if (!routeEnabled()) return counts;
  const reversible = must(await service.rpc("baksa_route_reversible", { _payment: paymentId }), "reversible") as { id: string; transferId: string }[];
  for (const t of reversible) {
    try {
      const reversal = await reverseTransfer(cfg, t.transferId, { reason: "customer refund", baksa_transfer: t.id });
      must(await service.rpc("baksa_route_reversed", { _transfer: t.id, _reversal: reversal.id }), "reversed");
      counts.reversed++;
    } catch (error) {
      logger.error({ transfer: t.id, code: (error as RazorpayError).code }, "Reversing a payout failed; needs manual follow-up");
      counts.failed++;
    }
  }
  return counts;
}
