// Migration 011 (Razorpay Route payouts) on real PostgreSQL semantics in isolated WASM.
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
    "008_sales_mvp", "009_profile_preferences", "010_razorpay_payments", "011_razorpay_route", "027_maker_earnings"]) {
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
    update settings set commission_pct=20;
  `);
  await as(1);
  await db.query("select baksa_sales_approve_listing($1,true)", [PRODUCT]);
  await db.exec("reset role");
}, 60_000);
beforeEach(async () => { await db.exec("reset role; begin;"); });
afterEach(async () => { await db.exec("rollback; reset role;"); });
afterAll(async () => { await db?.close(); });

const MAKER = id(20);
async function paid(quantity = 2, buyer = 3, n = 1) {
  const order = `order_Fixture000${n}`, payment = `pay_Fixture000${n}`;
  const b = await bound(quantity, buyer, order);
  await as("service");
  await confirm(order, payment, b.total);
  return { ...b, payment };
}
const transfers = async () => {
  await db.exec("reset role");
  return (await db.query<{ id: string; status: string; amount_paise: number; razorpay_account_id: string | null; breakdown: Record<string, number> }>(
    "select id,status,amount_paise,razorpay_account_id,breakdown from baksa_transfers order by created_at")).rows;
};
const setAccount = (account: string | null) => db.query("select baksa_set_maker_payout_account($1,$2)", [MAKER, account]);

it("lets only Baksa admins set a maker's payout account, and keeps it private", async () => {
  await as(1);
  await fails("select baksa_set_maker_payout_account($1,'not-an-account')", [MAKER], "22023");
  await setAccount("acc_Fixture0001");
  for (const who of [2, 3] as const) {
    await as(who);
    await fails("select baksa_set_maker_payout_account($1,'acc_Attacker001')", [MAKER], "42501");
    await fails("select * from baksa_maker_payout_accounts", [], "42501");
    await fails("select * from baksa_transfers", [], "42501");
    await fails("select baksa_route_plan($1)", [id(1)], "42501");
    await fails("select baksa_route_due()", [], "42501");
  }
  await as("anon");
  await fails("select baksa_set_maker_payout_account($1,'acc_Attacker001')", [MAKER], "42501");
});

it("plans one held-to-be transfer per paid line with the maker's share, keeping shipping and commission", async () => {
  await as(1); await setAccount("acc_Fixture0001");
  const { checkoutId } = await paid(2);
  await as("service");
  const pending = await one<{ account: string; amountPaise: number; paymentId: string }[]>("select baksa_route_plan($1) r", [checkoutId]);
  const rows = await transfers();
  expect(rows).toHaveLength(1);
  const split = rows[0]!.breakdown;
  expect(split.gross).toBe(20000);                        // 2 x ₹100; ₹99 shipping is not part of any transfer
  expect(split.payout).toBe(split.gross - split.deductions);
  expect(split.commission).toBe(Math.round(split.taxable * 0.2));
  expect(rows[0]).toMatchObject({ status: "pending", amount_paise: split.payout, razorpay_account_id: "acc_Fixture0001" });
  expect(pending).toEqual([expect.objectContaining({ account: "acc_Fixture0001", amountPaise: split.payout, paymentId: "pay_Fixture0001" })]);
  await as("service");
  await one("select baksa_route_plan($1) r", [checkoutId]);
  expect(await transfers()).toHaveLength(1);
});

it("refuses to route unpaid checkouts", async () => {
  const { checkoutId } = await bound(1);
  await as("service");
  await fails("select baksa_route_plan($1)", [checkoutId], "40001");
});

it("parks lines for makers without an account as manual until Baksa adds one", async () => {
  const { checkoutId } = await paid(1);
  await as("service");
  expect(await one("select baksa_route_plan($1) r", [checkoutId])).toEqual([]);
  expect((await transfers())[0]).toMatchObject({ status: "manual", razorpay_account_id: null });
  await as(1); await setAccount("acc_Fixture0002");
  expect((await transfers())[0]).toMatchObject({ status: "pending", razorpay_account_id: "acc_Fixture0002" });
  await as("service");
  expect(await one<unknown[]>("select baksa_route_pending() r")).toHaveLength(1);
});

it("releases a held transfer only after delivery and the return window", async () => {
  await as(1); await setAccount("acc_Fixture0001");
  const { checkoutId } = await paid(1);
  await as("service");
  const [p] = await one<{ id: string }[]>("select baksa_route_plan($1) r", [checkoutId]);
  await db.query("select baksa_route_failed($1,'Route not enabled')", [p!.id]);
  expect((await transfers())[0]).toMatchObject({ status: "pending" });
  await as("service");
  await db.query("select baksa_route_created($1,'trf_Fixture0001')", [p!.id]);
  expect((await transfers())[0]).toMatchObject({ status: "held" });
  const due = (day: string) => one<unknown[]>("select baksa_route_due($1::date) r", [day]);
  await as("service");
  expect(await due("2030-01-01")).toEqual([]);            // not delivered yet
  await db.exec("reset role");
  await db.query("update orders set status='delivered', delivered_on='2030-01-01' where checkout_id=$1", [checkoutId]);
  await as("service");
  expect(await due("2030-01-08")).toEqual([]);            // 7-day return window still open
  expect(await due("2030-01-09")).toEqual([expect.objectContaining({ transferId: "trf_Fixture0001" })]);
  await db.exec("reset role");
  await db.query("update orders set status='problem' where checkout_id=$1", [checkoutId]);
  await as("service");
  expect(await due("2030-01-09")).toEqual([]);            // a reported problem keeps the money held
  await db.query("select baksa_route_released($1)", [p!.id]);
  expect((await transfers())[0]).toMatchObject({ status: "released" });
});

it("pulls back created transfers and cancels unsent ones when a payment is refunded", async () => {
  await as(1); await setAccount("acc_Fixture0001");
  const { checkoutId, payment } = await paid(1);
  await as("service");
  const [p] = await one<{ id: string }[]>("select baksa_route_plan($1) r", [checkoutId]);
  await db.query("select baksa_route_created($1,'trf_Fixture0001')", [p!.id]);
  expect(await one("select baksa_route_reversible($1) r", [payment])).toEqual([expect.objectContaining({ transferId: "trf_Fixture0001" })]);
  await db.query("select baksa_route_reversed($1,'rvrsl_Fixture001')", [p!.id]);
  expect((await transfers())[0]).toMatchObject({ status: "reversed" });
  expect(await one("select baksa_route_reversible($1) r", [payment])).toEqual([]);
});

it("skips payouts that were never sent when the checkout is refunded first", async () => {
  const { checkoutId, payment } = await paid(1);
  await as("service");
  await one("select baksa_route_plan($1) r", [checkoutId]);
  expect(await one("select baksa_route_cancel_unsent($1) r", [payment])).toBe(1);
  expect((await transfers())[0]).toMatchObject({ status: "skipped" });
});

it("shows a maker where each order's money is, from sale to payout, and only to that maker", async () => {
  await as(1); await setAccount("acc_Fixture0001");
  const { checkoutId } = await paid(2);
  type E = { accountReady: boolean; rates: { commissionPct: number; returnWindowDays: number }; orders: { stage: string; releasedAt: string | null; payoutAfter: string | null; split: Record<string, number> }[] };
  const earnings = async () => { await as(2); return one<E>("select baksa_maker_earnings() r"); };
  let e = await earnings();
  expect(e).toMatchObject({ accountReady: true, rates: { commissionPct: 20, returnWindowDays: 7 } });
  expect(e.orders).toHaveLength(1);
  expect(e.orders[0]).toMatchObject({ stage: "progress", releasedAt: null, payoutAfter: null });
  const before = e.orders[0]!.split;
  expect(before.sale).toBe(20000);
  expect(before.sale - before.commission - before.commissionGst - before.tcs - before.paymentFee).toBe(before.payout);
  // Once planned, the frozen split is the same one the page showed.
  await as("service");
  const [p] = await one<{ id: string }[]>("select baksa_route_plan($1) r", [checkoutId]);
  await db.query("select baksa_route_created($1,'trf_Fixture0001')", [p!.id]);
  expect((await earnings()).orders[0]!.split).toEqual(before);
  expect((await transfers())[0]!.amount_paise).toBe(before.payout);
  const deliver = async (sql: string) => { await db.exec("reset role"); await db.query(`update orders set status='delivered', delivered_on=${sql} where checkout_id=$1`, [checkoutId]); };
  await deliver("(now() at time zone 'Asia/Kolkata')::date - 2");
  e = await earnings();
  expect(e.orders[0]!.stage).toBe("window");
  expect(e.orders[0]!.payoutAfter).toBe(await one<string>("select to_char((now() at time zone 'Asia/Kolkata')::date + 6,'YYYY-MM-DD') r"));
  await deliver("(now() at time zone 'Asia/Kolkata')::date - 10");
  expect((await earnings()).orders[0]!.stage).toBe("due");
  await as("service");
  await db.query("select baksa_route_released($1)", [p!.id]);
  e = await earnings();
  expect(e.orders[0]!.stage).toBe("paid");
  expect(e.orders[0]!.releasedAt).toBeTruthy();
  // Nobody else sees it.
  await as(4); await fails("select baksa_maker_earnings()", [], "42501");
  await as("anon"); await fails("select baksa_maker_earnings()", [], "42501");
  await as(2); await fails("select baksa_route_released($1)", [p!.id], "42501");
});

it("counts a refunded order as nothing to pay", async () => {
  const { checkoutId } = await paid(1);
  await db.exec("reset role");
  await db.query("update checkouts set payment_status='refunded' where id=$1", [checkoutId]);
  await as(2);
  const e = await one<{ orders: { stage: string }[] }>("select baksa_maker_earnings() r");
  expect(e.orders.map(o => o.stage)).toEqual(["refunded"]);
});
