// Migration 010 (Razorpay payments) on real PostgreSQL semantics in isolated WASM.
// Never reads remote credentials or data.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { beforeAll, afterAll, beforeEach, afterEach, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PRODUCT = id(30);
let db: PGlite;

const as = async (who: number | "service" | "anon") => {
  await db.exec("reset role");
  if (who === "service") { await db.exec("select set_config('request.jwt.claim.sub','',false); set role service_role"); return; }
  if (who === "anon") { await db.exec("select set_config('request.jwt.claim.sub','',false); set role anon"); return; }
  await db.exec(`select set_config('request.jwt.claim.sub','${id(who)}',false); set role authenticated`);
};
async function fails(sql: string, params: unknown[] = [], code?: string) {
  await db.exec("savepoint expected_failure");
  try {
    const check = expect(db.query(sql, params));
    if (code) await check.rejects.toMatchObject({ code }); else await check.rejects.toThrow();
  } finally { await db.exec("rollback to savepoint expected_failure"); }
}
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ r: T }>(sql, params)).rows[0]!.r;
async function reserve(quantity: number, buyer = 3, key = id(100 + buyer)) {
  await as(buyer);
  return one<{ checkoutId: string }>("select baksa_sales_reserve($1::jsonb,$2,$3,'') r",
    [JSON.stringify([{ productId: PRODUCT, quantity }]), id(buyer + 40), key]);
}
const stock = async () => {
  await db.exec("reset role");
  return (await db.query<{ stock: number }>("select stock from products where id=$1", [PRODUCT])).rows[0]!.stock;
};
const checkout = async (cid: string) => {
  await db.exec("reset role");
  return (await db.query<{ payment_status: string; provider_ref: string | null; payment_method: string }>(
    "select payment_status, provider_ref, payment_method from checkouts where id=$1", [cid])).rows[0]!;
};
async function bound(quantity = 2, buyer = 3, order = "order_Fixture0001") {
  const { checkoutId } = await reserve(quantity, buyer);
  await as("service");
  const prep = await one<{ totalPaise: number }>("select baksa_payment_prepare($1,$2) r", [checkoutId, id(buyer)]);
  await one("select baksa_payment_bind($1,$2,$3,$4) r", [checkoutId, id(buyer), order, prep.totalPaise]);
  return { checkoutId, total: prep.totalPaise, order };
}
const confirm = (order: string, payment: string, amount: number, currency = "INR", method: string | null = "upi") =>
  one<{ state: string; checkoutId: string }>("select baksa_payment_confirm($1,$2,$3,$4,$5) r", [order, payment, amount, currency, method]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,phone text,email text,email_confirmed_at timestamptz,
      phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth,public to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
  `);
  for (const name of ["001_schema", "002_security", "003_logic"]) {
    await db.exec((await readFile(`${root}/reference/baksa-kit/supabase/migrations/${name}.sql`, "utf8"))
      .replace("create extension if not exists pgcrypto;", ""));
  }
  await db.exec("grant all on all tables in schema public to anon,authenticated; grant usage,select on all sequences in schema public to anon,authenticated");
  for (const name of ["005_reviewed_first_build", "006_editorial_and_operations", "007_editorial_analytics_keys",
    "008_sales_mvp", "009_profile_preferences", "010_razorpay_payments"]) {
    await db.exec(await readFile(`${root}/supabase/migrations/${name}.sql`, "utf8"));
  }
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${id(1)}','operator@example.invalid',now()),('${id(2)}','maker@example.invalid',now()),
      ('${id(3)}','buyer@example.invalid',now()),('${id(4)}','other@example.invalid',now());
    insert into user_roles values('${id(1)}','admin'),('${id(2)}','maker');
    insert into settings(id) values(true);
    insert into makers(id,owner_user_id,brand,craft,published,gst_registered,state)
      values('${id(20)}','${id(2)}','Fixture maker','Craft',true,true,'Delhi');
    insert into products(id,maker_id,name,slug,price_paise,stock,status,material,story,maker_verified)
      values('${PRODUCT}','${id(20)}','Fixture object','fixture-object',10000,5,'live','Verified material','Verified story',true);
    insert into product_images(product_id,url) values('${PRODUCT}','https://example.invalid/fixture.jpg');
    insert into product_reviews(product_id,reviewer,decision,gate1_handmade,gate1_material,gate2_photos,gate2_price,gate2_story)
      values('${PRODUCT}','${id(1)}','approved',true,true,true,true,true);
    insert into addresses(id,user_id,full_name,phone,house,road,pincode,state) values
      ('${id(43)}','${id(3)}','Buyer fixture','9876543210','1','Test road','110001','Delhi'),
      ('${id(44)}','${id(4)}','Other fixture','9876543210','2','Other road','110001','Delhi');
    update baksa_sales_policy set reservations_enabled=true, shipping_fee_paise=9900, free_shipping_over_paise=250000;
  `);
  await as(1);
  await db.query("select baksa_sales_approve_listing($1,true)", [PRODUCT]);
  await db.exec("reset role");
}, 60_000);
beforeEach(async () => { await db.exec("reset role; begin;"); });
afterEach(async () => { await db.exec("rollback; reset role;"); });
afterAll(async () => { await db?.close(); });

it("keeps every payment function and table away from buyers and anonymous callers", async () => {
  const { checkoutId, total, order } = await bound();
  for (const who of [3, "anon"] as const) {
    await as(who);
    await fails("select baksa_payment_confirm($1,'pay_Fixture0001',$2,'INR','upi')", [order, total], "42501");
    await fails("select baksa_payment_bind($1,$2,'order_Other00001',$3)", [checkoutId, id(3), total], "42501");
    await fails("select baksa_payment_refunded('pay_Fixture0001','rfnd_Fixture0001',100)", [], "42501");
    await fails("select baksa_payment_event_seen('evt_1','payment.captured',null,null,'{}')", [], "42501");
    await fails("select * from baksa_payments", [], "42501");
    await fails("select * from baksa_payment_events", [], "42501");
  }
});

it("binds an order only to the buyer's own pending checkout for its exact total", async () => {
  const { checkoutId } = await reserve(2);
  await as("service");
  const prep = await one<{ totalPaise: number; providerOrderId: string | null }>("select baksa_payment_prepare($1,$2) r", [checkoutId, id(3)]);
  expect(prep).toMatchObject({ totalPaise: 29900, providerOrderId: null }); // 2 x ₹100 + ₹99 shipping
  await fails("select baksa_payment_prepare($1,$2)", [checkoutId, id(4)], "42501");
  await fails("select baksa_payment_bind($1,$2,'order_Fixture0001',$3)", [checkoutId, id(4), 29900], "42501");
  await fails("select baksa_payment_bind($1,$2,'order_Fixture0001',$3)", [checkoutId, id(3), 100], "22023");
  await fails("select baksa_payment_bind($1,$2,'not-an-order',$3)", [checkoutId, id(3), 29900]);
  expect(await one("select baksa_payment_bind($1,$2,'order_Fixture0001',29900) r", [checkoutId, id(3)])).toMatchObject({ bound: true });
  expect(await one("select baksa_payment_bind($1,$2,'order_Fixture0001',29900) r", [checkoutId, id(3)])).toMatchObject({ bound: false });
  await fails("select baksa_payment_bind($1,$2,'order_Fixture0002',29900)", [checkoutId, id(3)], "40001");
  expect(await one<{ providerOrderId: string }>("select baksa_payment_prepare($1,$2) r", [checkoutId, id(3)]))
    .toMatchObject({ providerOrderId: "order_Fixture0001" });
});

it("confirms a matching payment once, without taking reserved stock a second time", async () => {
  const { checkoutId, total, order } = await bound(2);
  expect(await stock()).toBe(3);
  await as("service");
  await fails("select baksa_payment_confirm($1,'pay_Fixture0001',$2,'INR','upi')", [order, total - 1], "22023");
  await fails("select baksa_payment_confirm($1,'pay_Fixture0001',$2,'USD','upi')", [order, total], "22023");
  await fails("select baksa_payment_confirm('order_Unknown0001','pay_Fixture0001',$1,'INR','upi')", [total], "P0002");
  expect(await confirm(order, "pay_Fixture0001", total)).toEqual({ state: "paid", checkoutId });
  expect(await checkout(checkoutId)).toMatchObject({ payment_status: "paid", provider_ref: "pay_Fixture0001", payment_method: "upi" });
  expect(await stock()).toBe(3);
  await as("service");
  expect(await confirm(order, "pay_Fixture0001", total)).toEqual({ state: "already_paid", checkoutId });
  expect(await confirm(order, "pay_Second00001", total)).toEqual({ state: "duplicate_payment", checkoutId });
  expect(await stock()).toBe(3);
  await db.exec("reset role");
  expect((await db.query("select 1 from notifications where maker_id=$1", [id(20)])).rows).toHaveLength(1);
});

it("lets a late payment re-take released stock when it is still available", async () => {
  const { checkoutId, total, order } = await bound(2);
  await as(3);
  await db.query("select baksa_sales_cancel($1)", [checkoutId]);
  expect(await stock()).toBe(5);
  expect(await checkout(checkoutId)).toMatchObject({ payment_status: "failed" });
  await as("service");
  expect(await confirm(order, "pay_Fixture0001", total, "INR", "card")).toMatchObject({ state: "paid" });
  expect(await stock()).toBe(3);
  expect(await checkout(checkoutId)).toMatchObject({ payment_status: "paid", payment_method: "card" });
});

it("marks a late payment refund_required when its stock has gone to someone else", async () => {
  const { checkoutId, total, order } = await bound(2);
  await as(3);
  await db.query("select baksa_sales_cancel($1)", [checkoutId]);
  await reserve(5, 4);
  expect(await stock()).toBe(0);
  await as("service");
  expect(await confirm(order, "pay_Fixture0001", total)).toEqual({ state: "refund_required", checkoutId });
  expect(await stock()).toBe(0);
  expect(await checkout(checkoutId)).toMatchObject({ payment_status: "failed" });
  await as("service");
  expect(await confirm(order, "pay_Fixture0001", total)).toEqual({ state: "already_refund_required", checkoutId });
});

it("records refunds once per refund id and never restocks", async () => {
  const { checkoutId, total, order } = await bound(2);
  await as("service");
  await confirm(order, "pay_Fixture0001", total);
  expect(await one("select baksa_payment_refunded('pay_Fixture0001','rfnd_Fixture0001',10000) r"))
    .toMatchObject({ state: "partially_refunded", refundedPaise: 10000 });
  expect(await one("select baksa_payment_refunded('pay_Fixture0001','rfnd_Fixture0001',10000) r"))
    .toMatchObject({ state: "already_recorded" });
  expect(await one("select baksa_payment_refunded('pay_Fixture0001','rfnd_Fixture0002',$1) r", [total - 10000]))
    .toMatchObject({ state: "refunded", refundedPaise: total });
  expect(await checkout(checkoutId)).toMatchObject({ payment_status: "refunded" });
  await db.exec("reset role");
  const lines = (await db.query<{ status: string }>("select status from orders where checkout_id=$1", [checkoutId])).rows;
  expect(lines.every(l => l.status === "refunded")).toBe(true);
  expect(await stock()).toBe(3);
  await as("service");
  expect(await one("select baksa_payment_refunded('pay_NeverBound01','rfnd_Fixture0003',100) r")).toMatchObject({ state: "not_bound" });
  await fails("select baksa_payment_refunded('pay_Fixture0001','bad-id',100)", [], "22023");
});

it("processes each webhook event once unless an earlier attempt did not finish", async () => {
  await as("service");
  const seen = (event: string) => one<boolean>("select baksa_payment_event_seen($1,'payment.captured','order_Fixture0001','pay_Fixture0001','{}') r", [event]);
  expect(await seen("evt_Fixture0001")).toBe(true);
  expect(await seen("evt_Fixture0001")).toBe(true);
  await db.query("select baksa_payment_event_done('evt_Fixture0001','paid')");
  expect(await seen("evt_Fixture0001")).toBe(false);
});

it("refuses to prepare or bind a checkout once its hold has expired", async () => {
  const { checkoutId } = await reserve(1);
  await db.exec("reset role");
  await db.query("update baksa_sales_reservations set expires_at=now()-interval '1 minute' where checkout_id=$1", [checkoutId]);
  await as("service");
  await fails("select baksa_payment_prepare($1,$2)", [checkoutId, id(3)], "40001");
  await fails("select baksa_payment_bind($1,$2,'order_Fixture0001',$3)", [checkoutId, id(3), 19900], "40001");
});

it("recognises only its own Razorpay orders so another shop's payments are left alone", async () => {
  const { checkoutId, total, order } = await bound(1);
  await as("service");
  expect(await one("select baksa_payment_lookup($1) r", [order])).toEqual({ checkoutId, amountPaise: total, status: "created" });
  expect(await one("select baksa_payment_lookup('order_WordPress001') r")).toBeNull();
  expect(await one("select baksa_payment_status($1,$2) r", [checkoutId, id(3)])).toMatchObject({ providerOrderId: order, paymentStatus: "pending" });
  await fails("select baksa_payment_status($1,$2)", [checkoutId, id(4)], "42501");
  await as(3);
  await fails("select baksa_payment_lookup($1)", [order], "42501");
});
