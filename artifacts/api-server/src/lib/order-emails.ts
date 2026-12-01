/**
 * Order emails (bug #6) through Zoho CPaaS (formerly ZeptoMail), from
 * hello@baksatales.com as "Baksa Tales". Hostinger environment:
 *   ZOHO_CPAAS_EMAIL_KEY  the Agent's API key ("Zoho-enczapikey …"); never in code or chat
 *   ZOHO_CPAAS_HOST       optional, default cpaas.zoho.in (India data centre)
 *   ORDER_EMAIL_FROM      optional, default hello@baksatales.com
 *   ORDER_EMAIL_COPY      optional, default hello@baksatales.com (gets every new order); "off" to stop
 *   PUBLIC_SITE_URL       optional; links in emails (otherwise the address the site is served on)
 * Emails are sent after the work they describe is saved and never hold it up:
 * a failed email is logged and its claim released so a later retry can send it.
 * Each email is claimed once in the database (script 042), so retries and the
 * Razorpay webhook + browser both confirming a payment never send it twice.
 */
import type { Request } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceConfigured, serviceConnection } from "./supabase";
import { logger } from "./logger";

const BRAND = "Baksa Tales";
const HELP_PHONE = "+91 88007 25015";
const env = (k: string) => (process.env[k] ?? "").trim();
export const emailConfigured = () => !!env("ZOHO_CPAAS_EMAIL_KEY");
const fromAddress = () => env("ORDER_EMAIL_FROM") || "hello@baksatales.com";
const copyAddress = () => { const c = env("ORDER_EMAIL_COPY"); return c.toLowerCase() === "off" ? "" : c || "hello@baksatales.com"; };

let seenOrigin = "";
/** Remember the public address the site is served on (for links in emails sent from webhooks). */
export function rememberOrigin(req: Request): void {
  const host = req.get("x-forwarded-host") ?? req.get("host") ?? "";
  if (host && !/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host)) seenOrigin = `https://${host.split(",")[0]!.trim()}`;
}
export const siteUrl = () => (env("PUBLIC_SITE_URL") || seenOrigin || "https://baksatales.com").replace(/\/+$/, "");

export interface Mail { to: { address: string; name?: string }[]; subject: string; html: string; text: string; replyTo?: string }
type Fetcher = typeof fetch;

/** Send one email through Zoho CPaaS. Throws with Zoho's reason when it's refused. */
export async function sendEmail(mail: Mail, fetcher: Fetcher = fetch): Promise<void> {
  const key = env("ZOHO_CPAAS_EMAIL_KEY");
  if (!key) throw new Error("Email is not set up: add ZOHO_CPAAS_EMAIL_KEY in Hostinger.");
  const host = (env("ZOHO_CPAAS_HOST") || "cpaas.zoho.in").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetcher(`https://${host}/v1.1/email`, {
      method: "POST", signal: ctl.signal,
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: /^zoho-enczapikey\s/i.test(key) ? key : `Zoho-enczapikey ${key}` },
      body: JSON.stringify({
        from: { address: fromAddress(), name: BRAND },
        to: mail.to.map(r => ({ email_address: { address: r.address, ...(r.name ? { name: r.name } : {}) } })),
        reply_to: [{ address: mail.replyTo || fromAddress(), name: BRAND }],
        subject: mail.subject, htmlbody: mail.html, textbody: mail.text,
      }),
    });
    if (!res.ok) {
      let reason = `${res.status}`;
      try { const j = await res.json() as { error?: { message?: string; details?: { message?: string }[] }; message?: string }; reason += `: ${j.error?.details?.[0]?.message ?? j.error?.message ?? j.message ?? ""}`; } catch { /* no body */ }
      throw new Error(`Zoho CPaaS refused the email (${reason.trim()})`);
    }
  } finally { clearTimeout(t); }
}

// Templates ------------------------------------------------------------------
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
export const rupees = (paise: number) => `₹${(Math.round(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const day = (d: string | null | undefined) => d ? new Date(d.length === 10 ? `${d}T00:00:00+05:30` : d).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" }) : "";
const first = (name: string) => (name || "").trim().split(/\s+/)[0] || "there";
const SERIF = "font-family:'Bodoni Moda',Didot,Georgia,serif;font-weight:400";

/** The branded email frame (works in Gmail, Outlook and phones: tables and inline styles only). */
export function layout(title: string, inner: string, button?: { label: string; href: string }): string {
  const site = siteUrl();
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#FAF6EF;color:#352C2B;font-family:Jost,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF6EF"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td align="center" style="padding:0 0 20px"><a href="${esc(site)}" style="text-decoration:none"><img src="${esc(site)}/brand/logo-burgundy.png" width="170" alt="Baksa Tales" style="display:block;width:170px;height:auto;border:0"></a></td></tr>
<tr><td style="background:#FFFDF9;border:1px solid #E8DDD1;padding:32px 30px">
<h1 style="margin:0 0 18px;${SERIF};font-size:28px;line-height:1.25;color:#3A1824">${title}</h1>
${inner}
${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 4px"><tr><td style="background:#752F43"><a href="${esc(button.href)}" style="display:inline-block;padding:14px 26px;color:#FAF6EF;text-decoration:none;font-size:12px;letter-spacing:.2em;text-transform:uppercase">${esc(button.label)}</a></td></tr></table>` : ""}
</td></tr>
<tr><td style="padding:22px 10px;text-align:center;font-size:12.5px;line-height:1.7;color:#71645E">Questions? Just reply to this email, or WhatsApp us on ${HELP_PHONE}.<br>
<span style="${SERIF};font-style:italic;color:#752F43">Dil Se Duniya Tak</span> · <a href="${esc(site)}" style="color:#71645E">baksatales.com</a></td></tr>
</table></td></tr></table></body></html>`;
}
const p = (html: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65">${html}</p>`;
const small = (html: string) => `<p style="margin:0 0 10px;font-size:13px;line-height:1.6;color:#71645E">${html}</p>`;
const box = (html: string) => `<div style="margin:18px 0;padding:14px 16px;background:#FAF6EF;border-left:2px solid #B08A55;font-size:14px;line-height:1.6">${html}</div>`;

export interface OrderData {
  checkoutId: string; placedAt: string; itemsPaise: number; shippingPaise: number; totalPaise: number; giftNote: string; hidePrices: boolean;
  buyerEmail: string; buyerName: string;
  delivery: { name: string; phone: string; house: string; road: string; city: string; state: string; pincode: string };
  items: { orderId: string; ref: string; productName: string; quantity: number; amountPaise: number; makerId: string; brand: string; bundleName: string; dispatchBy: string }[];
  makers: { id: string; brand: string; email: string }[];
}
const address = (d: OrderData["delivery"]) => [d.name, `${d.house}${d.road ? `, ${d.road}` : ""}`, [d.city, d.state].filter(Boolean).join(", ") + (d.pincode ? ` ${d.pincode}` : ""), d.phone ? `Phone ${d.phone}` : ""].filter(Boolean).map(esc).join("<br>");
const itemRows = (items: OrderData["items"], prices = true) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;border-top:1px solid #E8DDD1">${items.map(i => `<tr>
  <td style="padding:12px 0;border-bottom:1px solid #E8DDD1;font-size:14.5px;line-height:1.5"><span style="${SERIF};font-size:17px">${esc(i.productName)}</span>${i.quantity > 1 ? ` × ${i.quantity}` : ""}<br>
  <span style="font-size:12.5px;color:#71645E">by ${esc(i.brand)} · ${esc(i.ref)}${i.bundleName ? ` · part of “${esc(i.bundleName)}”` : ""}</span></td>
  ${prices ? `<td align="right" valign="top" style="padding:12px 0;border-bottom:1px solid #E8DDD1;font-size:14.5px;white-space:nowrap">${rupees(i.amountPaise)}</td>` : ""}</tr>`).join("")}</table>`;
const totals = (d: OrderData) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.9">
  <tr><td>Items</td><td align="right">${rupees(d.itemsPaise)}</td></tr><tr><td>Delivery</td><td align="right">${d.shippingPaise ? rupees(d.shippingPaise) : "Free"}</td></tr>
  <tr><td style="font-weight:600">Paid</td><td align="right" style="font-weight:600">${rupees(d.totalPaise)}</td></tr></table>`;
const plain = (lines: (string | false | null | undefined)[]) => lines.filter(Boolean).join("\n");

export function buyerConfirmation(d: OrderData): Mail {
  const makers = [...new Set(d.items.map(i => i.brand))];
  const title = `Thank you, ${esc(first(d.buyerName))}. Your order is confirmed.`;
  const html = layout(title, p(`We’ve received your payment of <b>${rupees(d.totalPaise)}</b>, and your ${d.items.length === 1 ? "piece is" : "pieces are"} now with ${makers.length === 1 ? esc(makers[0]) : "the makers"}.`)
    + itemRows(d.items) + totals(d)
    + `<h2 style="margin:24px 0 8px;${SERIF};font-size:19px">Going to</h2>` + p(address(d.delivery))
    + (d.giftNote ? box(`<b style="font-weight:600">Your gift note</b><br><i>“${esc(d.giftNote)}”</i>`) : "")
    + small(makers.length > 1 ? "Each maker packs and sends their own pieces, so they may arrive separately. We’ll email you the tracking for each one as it leaves." : "We’ll email you the courier and tracking number as soon as it leaves the maker’s hands."),
    { label: "See your order", href: `${siteUrl()}/account/orders` });
  const text = plain([`Thank you, ${first(d.buyerName)}. Your Baksa Tales order is confirmed.`, `Paid: ${rupees(d.totalPaise)}`, "",
    ...d.items.map(i => `- ${i.productName}${i.quantity > 1 ? ` x${i.quantity}` : ""} by ${i.brand} (${i.ref}): ${rupees(i.amountPaise)}`), "",
    `Going to: ${[d.delivery.name, d.delivery.house, d.delivery.road, d.delivery.city, d.delivery.state, d.delivery.pincode].filter(Boolean).join(", ")}`,
    d.giftNote && `Gift note: "${d.giftNote}"`, "", `See your order: ${siteUrl()}/account/orders`]);
  return { to: [{ address: d.buyerEmail, name: d.buyerName }], subject: `Your Baksa Tales order is confirmed (${d.items[0]?.ref ?? ""}${d.items.length > 1 ? ` +${d.items.length - 1}` : ""})`, html, text };
}

export function makerNewOrder(d: OrderData, maker: OrderData["makers"][number]): Mail {
  const mine = d.items.filter(i => i.makerId === maker.id);
  const by = mine.map(i => i.dispatchBy).sort()[0];
  const title = `New order for ${esc(maker.brand)}`;
  const html = layout(title, p(`Good news: ${mine.length === 1 ? "a piece" : `${mine.length} pieces`} from your shop ${mine.length === 1 ? "has" : "have"} just been paid for.${by ? ` Please send ${mine.length === 1 ? "it" : "them"} by <b>${esc(day(by))}</b>.` : ""}`)
    + itemRows(mine)
    + `<h2 style="margin:24px 0 8px;${SERIF};font-size:19px">Send to</h2>` + p(address(d.delivery))
    + (d.hidePrices ? box("<b style=\"font-weight:600\">This is a gift.</b> Please don’t put prices or a bill inside the parcel.") : "")
    + (d.giftNote ? box(`<b style="font-weight:600">Gift note to include</b><br><i>“${esc(d.giftNote)}”</i>`) : "")
    + small("In your maker portal: mark it packed, then add the courier and tracking number when it leaves. The buyer is told at each step."),
    { label: "Open your orders", href: `${siteUrl()}/maker/orders` });
  const text = plain([`New order for ${maker.brand}.`, by && `Please send by ${day(by)}.`, "", ...mine.map(i => `- ${i.productName}${i.quantity > 1 ? ` x${i.quantity}` : ""} (${i.ref}): ${rupees(i.amountPaise)}`), "",
    `Send to: ${[d.delivery.name, d.delivery.house, d.delivery.road, d.delivery.city, d.delivery.state, d.delivery.pincode, d.delivery.phone].filter(Boolean).join(", ")}`,
    d.hidePrices && "This is a gift: no prices or bill inside the parcel.", d.giftNote && `Gift note to include: "${d.giftNote}"`, "", `Your orders: ${siteUrl()}/maker/orders`]);
  return { to: [{ address: maker.email, name: maker.brand }], subject: `New order: ${mine.map(i => i.productName).join(", ").slice(0, 80)}${by ? `, send by ${day(by)}` : ""}`, html, text };
}

export function teamCopy(d: OrderData, to: string): Mail {
  const title = `New order · ${rupees(d.totalPaise)}`;
  const html = layout(title, p(`Paid by <b>${esc(d.buyerName || d.buyerEmail)}</b> (${esc(d.buyerEmail)}) on ${esc(day(d.placedAt))}.`)
    + itemRows(d.items) + totals(d)
    + `<h2 style="margin:24px 0 8px;${SERIF};font-size:19px">Delivery</h2>` + p(address(d.delivery))
    + (d.giftNote ? box(`<b style="font-weight:600">Gift note</b><br><i>“${esc(d.giftNote)}”</i>`) : "")
    + small(`Makers told by email: ${d.makers.map(m => `${esc(m.brand)}${m.email ? "" : " (<b>no email on file</b>)"}`).join(", ")}.`),
    { label: "Open in admin", href: `${siteUrl()}/admin/orders` });
  const text = plain([`New order: ${rupees(d.totalPaise)} from ${d.buyerName || d.buyerEmail} (${d.buyerEmail})`, ...d.items.map(i => `- ${i.productName} x${i.quantity} by ${i.brand} (${i.ref}): ${rupees(i.amountPaise)}`), `Admin: ${siteUrl()}/admin/orders`]);
  return { to: [{ address: to, name: BRAND }], subject: `New order ${d.items[0]?.ref ?? ""} · ${rupees(d.totalPaise)} · ${[...new Set(d.items.map(i => i.brand))].join(", ")}`.slice(0, 150), html, text };
}

export interface ItemData { orderId: string; ref: string; status: string; productName: string; quantity: number; brand: string; carrier: string; trackingNumber: string; deliveredOn: string | null; note: string; buyerEmail: string; buyerName: string; paid: boolean }
export function stepEmail(i: ItemData, step: "dispatched" | "delivered" | "delayed"): Mail | null {
  const piece = `<span style="${SERIF}">${esc(i.productName)}</span>${i.quantity > 1 ? ` × ${i.quantity}` : ""} by ${esc(i.brand)}`;
  const track = { label: "Track your order", href: `${siteUrl()}/account/orders` };
  if (step === "dispatched") {
    const title = "Your gift is on its way";
    return { to: [{ address: i.buyerEmail, name: i.buyerName }], subject: `On its way: ${i.productName} (${i.ref})`,
      html: layout(title, p(`${piece} has left the maker’s hands.`) + box(`<b style="font-weight:600">Courier:</b> ${esc(i.carrier || "Courier")}<br><b style="font-weight:600">Tracking number:</b> ${esc(i.trackingNumber)}<br><b style="font-weight:600">Order:</b> ${esc(i.ref)}`)
        + small("Tracking usually starts showing on the courier’s website within a few hours."), track),
      text: plain([`On its way: ${i.productName} by ${i.brand} (${i.ref}).`, `Courier: ${i.carrier || "Courier"}`, `Tracking number: ${i.trackingNumber}`, `Your orders: ${track.href}`]) };
  }
  if (step === "delivered") {
    const title = "Delivered";
    return { to: [{ address: i.buyerEmail, name: i.buyerName }], subject: `Delivered: ${i.productName} (${i.ref})`,
      html: layout(title, p(`${piece} has been delivered${i.deliveredOn ? ` on ${esc(day(i.deliveredOn))}` : ""}. We hope it brings a smile.`)
        + small(`If anything isn’t right, reply to this email or see <a href="${esc(siteUrl())}/returns" style="color:#752F43">returns and refunds</a>.`), { label: "Find another gift", href: `${siteUrl()}/shop` }),
      text: plain([`Delivered: ${i.productName} by ${i.brand} (${i.ref}).`, "If anything isn't right, just reply to this email.", `Returns: ${siteUrl()}/returns`]) };
  }
  const title = "A short delay";
  return { to: [{ address: i.buyerEmail, name: i.buyerName }], subject: `A short delay: ${i.productName} (${i.ref})`,
    html: layout(title, p(`${piece} is running a little late. We’re sorry about that.`) + (i.note ? box(esc(i.note)) : "") + small("We’ll email you the tracking as soon as it leaves."), track),
    text: plain([`A short delay: ${i.productName} by ${i.brand} (${i.ref}).`, i.note, `Your orders: ${track.href}`]) };
}
export function refundEmail(d: OrderData, amountPaise: number, automatic: boolean): Mail {
  const title = automatic ? "We couldn’t complete your order" : "Your refund is on its way";
  const html = layout(title, (automatic
    ? p(`We’re sorry: a piece in your order sold out just as you paid, so we couldn’t complete it. A <b>full refund of ${rupees(amountPaise)}</b> has been started.`)
    : p(`We’ve refunded <b>${rupees(amountPaise)}</b> for your order.`))
    + itemRows(d.items, false) + small("Refunds usually reach your account in 5 to 7 working days, back to the way you paid."),
    { label: automatic ? "Browse the shop" : "See your orders", href: automatic ? `${siteUrl()}/shop` : `${siteUrl()}/account/orders` });
  return { to: [{ address: d.buyerEmail, name: d.buyerName }], subject: automatic ? "We couldn’t complete your Baksa Tales order: full refund started" : `Refund of ${rupees(amountPaise)} for your Baksa Tales order`,
    html, text: plain([title, `Refund: ${rupees(amountPaise)}`, ...d.items.map(i => `- ${i.productName} (${i.ref})`), "Refunds usually reach your account in 5 to 7 working days."]) };
}

// Sending, once each -------------------------------------------------------------
async function once(db: SupabaseClient, key: string, mail: Mail, send: (m: Mail) => Promise<void>): Promise<boolean> {
  if (!mail.to.every(r => /\S+@\S+\.\S+/.test(r.address))) { logger.warn({ key }, "order email skipped: no address"); return false; }
  const claim = await db.rpc("baksa_email_claim", { _key: key });
  if (claim.error) { logger.warn({ key, code: claim.error.code }, "order email not claimed (has script 042 run?)"); return false; }
  if (claim.data !== true) return false; // already sent
  try { await send(mail); logger.info({ key }, "order email sent"); return true; }
  catch (e) { await db.rpc("baksa_email_release", { _key: key }); logger.error({ key, reason: e instanceof Error ? e.message : String(e) }, "order email failed"); return false; }
}
const ready = () => emailConfigured() && serviceConfigured();

/** After a payment is confirmed: buyer confirmation, each maker's alert, and the team's copy. */
export async function notifyPaid(checkoutId: string, send: (m: Mail) => Promise<void> = m => sendEmail(m), db?: SupabaseClient): Promise<void> {
  if (!db && !ready()) return;
  const service = db ?? serviceConnection();
  try {
    const r = await service.rpc("baksa_order_email_data", { _checkout: checkoutId });
    if (r.error || !r.data) { logger.warn({ checkoutId, code: r.error?.code }, "order email data unavailable (has script 042 run?)"); return; }
    const d = r.data as OrderData;
    if (!d.items.length) return;
    await once(service, `paid:buyer:${checkoutId}`, buyerConfirmation(d), send);
    for (const m of d.makers) if (m.email) await once(service, `paid:maker:${checkoutId}:${m.id}`, makerNewOrder(d, m), send);
    const copy = copyAddress(); if (copy) await once(service, `paid:team:${checkoutId}`, teamCopy(d, copy), send);
  } catch (e) { logger.error({ checkoutId, reason: e instanceof Error ? e.message : String(e) }, "order emails failed"); }
}
/** A piece moved on: dispatched (with tracking), delivered, or delayed. */
export async function notifyStep(orderId: string, step: string, send: (m: Mail) => Promise<void> = m => sendEmail(m), db?: SupabaseClient): Promise<void> {
  if (step !== "dispatched" && step !== "delivered" && step !== "delayed") return;
  if (!db && !ready()) return;
  const service = db ?? serviceConnection();
  try {
    const r = await service.rpc("baksa_order_email_item", { _order: orderId });
    if (r.error || !r.data) return;
    const i = r.data as ItemData;
    if (!i.paid) return;
    const mail = stepEmail(i, step); if (mail) await once(service, `${step}:${orderId}`, mail, send);
  } catch (e) { logger.error({ orderId, reason: e instanceof Error ? e.message : String(e) }, "step email failed"); }
}
/** Money went back: a refund recorded from Razorpay, or an automatic refund when stock ran out. */
export async function notifyRefund(ref: { checkoutId?: string; paymentId?: string }, amountPaise: number | null, automatic: boolean, send: (m: Mail) => Promise<void> = m => sendEmail(m), db?: SupabaseClient): Promise<void> {
  if (!db && !ready()) return;
  const service = db ?? serviceConnection();
  try {
    const r = await service.rpc("baksa_order_email_data", { _checkout: ref.checkoutId ?? null, _payment: ref.paymentId ?? null });
    if (r.error || !r.data) return;
    const d = r.data as OrderData;
    if (!automatic) {
      // An automatic refund (sold out) already told the buyer: don't send a second email when Razorpay confirms it.
      const auto = await service.rpc("baksa_email_claim", { _key: `autorefund:${d.checkoutId}` });
      if (auto.data === false) return;
      await service.rpc("baksa_email_release", { _key: `autorefund:${d.checkoutId}` });
    }
    await once(service, `${automatic ? "autorefund" : "refund"}:${d.checkoutId}`, refundEmail(d, amountPaise ?? d.totalPaise, automatic), send);
  } catch (e) { logger.error({ reason: e instanceof Error ? e.message : String(e) }, "refund email failed"); }
}
