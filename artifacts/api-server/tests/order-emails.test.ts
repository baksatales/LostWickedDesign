import { afterEach, describe, expect, it, vi } from "vitest";
import { buyerConfirmation, makerNewOrder, notifyPaid, notifyRefund, notifyStep, refundEmail, sendEmail, stepEmail, teamCopy, type Mail, type OrderData } from "../src/lib/order-emails";

const D: OrderData = {
  checkoutId: "c1", placedAt: "2026-12-01T10:00:00Z", itemsPaise: 129800, shippingPaise: 0, totalPaise: 129800, giftNote: "Happy birthday Maa <3", hidePrices: true,
  buyerEmail: "rithin@example.com", buyerName: "Rithin K",
  delivery: { name: "Maa", phone: "9811111111", house: "4 Cantt", road: "Mall Road", city: "Delhi", state: "Delhi", pincode: "110010" },
  items: [{ orderId: "o1", ref: "BT-261201-aa", productName: "Puj Socks", quantity: 1, amountPaise: 89900, makerId: "m1", brand: "Socksify", bundleName: "", dispatchBy: "2026-12-04" },
    { orderId: "o2", ref: "BT-261201-bb", productName: "Cookie Box", quantity: 2, amountPaise: 39900, makerId: "m2", brand: "OG Bakes", bundleName: "Tea time", dispatchBy: "2026-12-03" }],
  makers: [{ id: "m1", brand: "Socksify", email: "puj@example.com" }, { id: "m2", brand: "OG Bakes", email: "" }],
};
afterEach(() => { vi.unstubAllEnvs(); });

describe("Zoho CPaaS sending", () => {
  it("posts to the India host from hello@ with the agent key, adding the key prefix if it was left off", async () => {
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "abc123");
    const f = vi.fn(async () => new Response("{}", { status: 201 }));
    await sendEmail({ to: [{ address: "a@b.co" }], subject: "Hi", html: "<p>x</p>", text: "x" }, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://cpaas.zoho.in/v1.1/email");
    expect((init.headers as Record<string, string>).Authorization).toBe("Zoho-enczapikey abc123");
    const body = JSON.parse(String(init.body));
    expect(body.from).toEqual({ address: "hello@baksatales.com", name: "Baksa Tales" });
    expect(body.to).toEqual([{ email_address: { address: "a@b.co" } }]);
  });
  it("says why Zoho refused, and refuses without a key", async () => {
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "Zoho-enczapikey abc");
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { details: [{ message: "Domain not verified" }] } }), { status: 422 }));
    await expect(sendEmail({ to: [{ address: "a@b.co" }], subject: "s", html: "h", text: "t" }, f as unknown as typeof fetch)).rejects.toThrow(/Domain not verified/);
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "");
    await expect(sendEmail({ to: [{ address: "a@b.co" }], subject: "s", html: "h", text: "t" })).rejects.toThrow(/ZOHO_CPAAS_EMAIL_KEY/);
  });
});

describe("templates", () => {
  it("buyer: pieces, totals, address, escaped gift note, link to orders", () => {
    const m = buyerConfirmation(D);
    expect(m.to[0]!.address).toBe("rithin@example.com");
    expect(m.subject).toContain("BT-261201-aa +1");
    expect(m.html).toContain("Thank you, Rithin.");
    expect(m.html).toContain("₹1,298"); expect(m.html).toContain("Happy birthday Maa &lt;3"); expect(m.html).toContain("/account/orders");
    expect(m.html).toContain("part of “Tea time”");
    expect(m.text).toContain("Puj Socks by Socksify");
  });
  it("maker: only their own pieces, where to send, gift rules, send-by date", () => {
    const m = makerNewOrder(D, D.makers[0]!);
    expect(m.to[0]!.address).toBe("puj@example.com");
    expect(m.html).toContain("Puj Socks"); expect(m.html).not.toContain("Cookie Box");
    expect(m.html).toContain("4 Cantt"); expect(m.html).toContain("don’t put prices"); expect(m.subject).toContain("send by 4 December");
  });
  it("team copy lists makers without an email", () => {
    expect(teamCopy(D, "hello@baksatales.com").html).toContain("OG Bakes (<b>no email on file</b>)");
  });
  it("dispatched shows courier and tracking; refunds explain the timing", () => {
    const s = stepEmail({ orderId: "o1", ref: "BT-1", status: "dispatched", productName: "Puj Socks", quantity: 1, brand: "Socksify", carrier: "Delhivery", trackingNumber: "DLV9", deliveredOn: null, note: "", buyerEmail: "r@x.co", buyerName: "R", paid: true }, "dispatched")!;
    expect(s.html).toContain("DLV9"); expect(s.subject).toBe("On its way: Puj Socks (BT-1)");
    expect(refundEmail(D, 129800, true).html).toContain("full refund of ₹1,298");
  });
});

describe("sending once", () => {
  const fakeDb = (rows: Record<string, unknown>) => {
    const claimed = new Set<string>();
    return { claimed, rpc: vi.fn(async (fn: string, args: Record<string, string>) => {
      if (fn === "baksa_email_claim") { const fresh = !claimed.has(args._key!); claimed.add(args._key!); return { data: fresh, error: null }; }
      if (fn === "baksa_email_release") { claimed.delete(args._key!); return { data: null, error: null }; }
      return { data: rows[fn] ?? null, error: null };
    }) };
  };
  it("paid: buyer, makers with an email, and the team copy, each only once", async () => {
    const db = fakeDb({ baksa_order_email_data: D }); const sent: Mail[] = [];
    const send = async (m: Mail) => { sent.push(m); };
    await notifyPaid("c1", send, db as never); await notifyPaid("c1", send, db as never);
    expect(sent.map(m => m.to[0]!.address)).toEqual(["rithin@example.com", "puj@example.com", "hello@baksatales.com"]);
  });
  it("a failed send is released so a retry sends it", async () => {
    const db = fakeDb({ baksa_order_email_item: { orderId: "o1", ref: "BT-1", status: "dispatched", productName: "P", quantity: 1, brand: "B", carrier: "C", trackingNumber: "T", deliveredOn: null, note: "", buyerEmail: "r@x.co", buyerName: "R", paid: true } });
    let fail = true; const sent: string[] = [];
    const send = async (m: Mail) => { if (fail) throw new Error("down"); sent.push(m.subject); };
    await notifyStep("o1", "dispatched", send, db as never); fail = false; await notifyStep("o1", "dispatched", send, db as never);
    expect(sent).toEqual(["On its way: P (BT-1)"]);
    await notifyStep("o1", "packed", send, db as never); expect(sent).toHaveLength(1); // packed: no email
  });
  it("no second refund email after an automatic (sold out) refund", async () => {
    const db = fakeDb({ baksa_order_email_data: D }); const sent: string[] = [];
    const send = async (m: Mail) => { sent.push(m.subject); };
    await notifyRefund({ checkoutId: "c1" }, 129800, true, send, db as never);
    await notifyRefund({ paymentId: "pay_1" }, 129800, false, send, db as never);
    expect(sent).toHaveLength(1); expect(sent[0]).toMatch(/full refund started/);
  });
});
