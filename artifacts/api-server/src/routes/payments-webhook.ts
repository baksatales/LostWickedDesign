import type { Request, Response } from "express";
import { razorpayConfig, verifyWebhookSignature, PAYMENT_ID, RazorpayError } from "../lib/razorpay";
import { settlePayment } from "../lib/payments";
import { notifyRefund } from "../lib/order-emails";
import { serviceConfigured, serviceConnection, HttpError } from "../lib/supabase";
import { logger } from "../lib/logger";
import { reverseTransfersForPayment } from "../lib/route";

type WebhookBody = {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string | null } };
    refund?: { entity?: { id?: string; payment_id?: string; amount?: number; status?: string } };
  };
};

/**
 * POST /api/payments/razorpay/webhook (mounted with a raw body parser).
 * Razorpay calls this for every event on the account, including events from
 * other shops on the same account, which are acknowledged and ignored.
 * Returns 5xx only for temporary failures, so Razorpay retries those.
 */
export async function razorpayWebhook(req: Request, res: Response): Promise<void> {
  const cfg = razorpayConfig();
  if (!cfg || !serviceConfigured()) { res.status(503).json({ error: "Payments are not configured." }); return; }
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0) { res.status(400).json({ error: "Empty body." }); return; }
  if (!verifyWebhookSignature(cfg, raw, req.get("x-razorpay-signature"))) {
    logger.warn("Rejected Razorpay webhook with an invalid signature");
    res.status(401).json({ error: "Invalid signature." }); return;
  }
  const eventId = req.get("x-razorpay-event-id")?.trim() ?? "";
  let body: WebhookBody;
  try { body = JSON.parse(raw.toString("utf8")) as WebhookBody; } catch { res.status(400).json({ error: "Invalid JSON." }); return; }
  const type = String(body.event ?? "");
  if (!eventId || !type) { res.status(400).json({ error: "Missing event details." }); return; }

  const payment = body.payload?.payment?.entity;
  const refund = body.payload?.refund?.entity;
  const service = serviceConnection();
  try {
    const seen = await service.rpc("baksa_payment_event_seen", {
      _event_id: eventId.slice(0, 100), _event_type: type.slice(0, 60),
      _provider_order: payment?.order_id ?? null, _provider_payment: payment?.id ?? refund?.payment_id ?? null,
      // Store only identifiers, never card/UPI/contact details from the payload.
      _payload: { event: type, paymentId: payment?.id ?? null, orderId: payment?.order_id ?? null, refundId: refund?.id ?? null },
    });
    if (seen.error) throw new HttpError(502, "event log unavailable");
    if (seen.data === false) { res.json({ ok: true, duplicate: true }); return; }

    let outcome = "ignored";
    if ((type === "payment.captured" || type === "payment.authorized" || type === "order.paid") && payment?.id && PAYMENT_ID.test(payment.id)) {
      outcome = (await settlePayment(cfg, service, payment.id)).outcome;
    } else if (type === "payment.failed") {
      outcome = "payment_failed"; // the buyer may retry within the 15-minute hold
    } else if (type === "refund.processed" && refund?.id && refund.payment_id && typeof refund.amount === "number") {
      const result = await service.rpc("baksa_payment_refunded", {
        _provider_payment: refund.payment_id, _refund_id: refund.id, _amount: refund.amount,
      });
      if (result.error) throw new HttpError(502, "refund not recorded");
      outcome = String((result.data as { state?: string })?.state ?? "refund_recorded");
      if (outcome === "refunded") void notifyRefund({ paymentId: refund.payment_id }, refund.amount, false);
      if (outcome === "refunded" || outcome === "already_recorded") {
        const r = await reverseTransfersForPayment(cfg, service, refund.payment_id);
        if (r.failed) outcome += `; ${r.failed} payout reversal(s) need review`;
      }
    }
    await service.rpc("baksa_payment_event_done", { _event_id: eventId.slice(0, 100), _outcome: outcome });
    res.json({ ok: true, outcome });
  } catch (error) {
    const temporary = error instanceof RazorpayError || (error instanceof HttpError && error.status >= 500);
    logger.error({ eventType: type, temporary, status: (error as { status?: number }).status }, "Razorpay webhook processing failed");
    // Temporary problems: 503 so Razorpay retries. Bad data: 200 so it stops, already logged.
    if (temporary) { res.status(503).json({ error: "Temporarily unable to process; please retry." }); return; }
    await service.rpc("baksa_payment_event_done", { _event_id: eventId.slice(0, 100), _outcome: "rejected: needs review" });
    res.json({ ok: false });
  }
}
