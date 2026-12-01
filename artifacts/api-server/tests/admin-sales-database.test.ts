// Migration 012 (admin sales tools) on real PostgreSQL semantics in isolated WASM.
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
    -- Minimal stand-in for Supabase Storage (buckets, objects, foldername) so the media rules are tested.
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid(), created_at timestamptz default now(), metadata jsonb);
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated,service_role;
    grant select,insert,update,delete on storage.objects to anon,authenticated;
    grant execute on function storage.foldername(text) to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated,service_role;
  `);
  for (const name of ["001_schema", "002_security", "003_logic"]) {
    await db.exec((await readFile(`${root}/reference/baksa-kit/supabase/migrations/${name}.sql`, "utf8"))
      .replace("create extension if not exists pgcrypto;", ""));
  }
  await db.exec("grant all on all tables in schema public to anon,authenticated; grant usage,select on all sequences in schema public to anon,authenticated");
  for (const name of ["005_reviewed_first_build", "006_editorial_and_operations", "007_editorial_analytics_keys",
    "008_sales_mvp", "009_profile_preferences", "010_razorpay_payments", "011_razorpay_route", "012_admin_sales", "013_review_live_listings", "014_admin_orders", "015_track_order", "016_contact_messages", "017_maker_directory", "018_fix_sales_policy_save", "019_checkout_extras", "020_fix_default_address", "021_business_refusal_code", "022_maker_orders", "023_maker_applications", "024_maker_products", "025_maker_page", "026_maker_settings", "027_maker_earnings", "028_buyer_orders", "029_maker_messages", "030_admin_maker_controls", "031_maker_insights", "032_opportunities", "033_buzz_lab_growth", "034_admin_overview_products", "035_editorial_admin", "036_admin_team", "037_admin_payouts_customers_launch", "038_sidebar_counts", "039_buyer_account", "040_bought_together", "041_bundles", "042_order_emails"]) {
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

const overview = () => one<{
  policy: Record<string, unknown>; rates: Record<string, number>; products: Record<string, unknown>[];
  makers: Record<string, unknown>[]; payouts: Record<string, { count: number; amountPaise: number }>; payments: Record<string, unknown>[];
}>("select baksa_admin_sales_overview() r");
const setPolicy = (args: unknown[]) => db.query("select baksa_admin_set_sales_policy($1,$2,$3,$4,$5,$6,$7,$8)", args);
const OK_POLICY = [9900, 250000, true, 20, 18, 0.5, 2, 7];

it("keeps every admin sales tool away from makers, buyers and anonymous visitors", async () => {
  for (const who of [2, 3, "anon"] as const) {
    await as(who);
    await fails("select baksa_admin_sales_overview()", [], "42501");
    await fails("select baksa_admin_set_sales_policy(0,0,true,1,1,0,0,1)", [], "42501");
    await fails("select baksa_admin_withdraw_sale($1)", [PRODUCT], "42501");
  }
});

it("shows the operator what is on sale, payout accounts masked, and payments without buyer details", async () => {
  await as(1);
  await db.query("select baksa_set_maker_payout_account($1,'acc_Fixture1234')", [id(20)]);
  let o = await overview();
  expect(o.policy).toEqual({ reservationsEnabled: true, shippingFeePaise: 9900, freeShippingOverPaise: 250000 });
  expect(o.products).toEqual([expect.objectContaining({ id: PRODUCT, sale: "approved", reviewed: true, photos: 1, makerReady: true, stock: 5 })]);
  expect(o.makers).toEqual([expect.objectContaining({ brand: "Fixture maker", payoutAccount: "acc_…1234", waitingManual: 0 })]);
  const { total, order } = await bound(1);
  await as("service"); await confirm(order, "pay_Fixture0001", total);
  await as(1);
  o = await overview();
  expect(o.payments).toEqual([expect.objectContaining({ totalPaise: total, status: "paid", provider: "paid", refundedPaise: 0 })]);
  expect(JSON.stringify(o.payments)).not.toMatch(/buyer@|Buyer fixture|9876543210/);
  expect(o.products[0]).toMatchObject({ sale: "approved" }); // selling stock does not need re-approval
  await db.exec("reset role");
  await db.query("update products set price_paise = 12000 where id = $1", [PRODUCT]);
  await as(1);
  expect((await overview()).products[0]).toMatchObject({ sale: "changed" }); // a price change must be re-confirmed
});

it("updates shipping, reservations and money rates only within safe ranges", async () => {
  await as(1);
  await setPolicy([14900, 300000, false, 18, 18, 1, 0, 10]);
  const o = await overview();
  expect(o.policy).toEqual({ reservationsEnabled: false, shippingFeePaise: 14900, freeShippingOverPaise: 300000 });
  expect(o.rates).toEqual({ commissionPct: 18, commissionGstPct: 18, tcsPct: 1, paymentFeePct: 0, returnWindowDays: 10 });
  for (const bad of [[-1, 0, true, 20, 18, 0.5, 2, 7], [9900, 250000, true, 90, 18, 0.5, 2, 7], [9900, 250000, null, 20, 18, 0.5, 2, 7], [9900, 250000, true, 20, 18, 0.5, 2, 99]]) {
    await fails("select baksa_admin_set_sales_policy($1,$2,$3,$4,$5,$6,$7,$8)", bad, "22023");
  }
  await setPolicy(OK_POLICY);
});

it("takes a product off sale without touching the listing", async () => {
  await as(1);
  await db.query("select baksa_admin_withdraw_sale($1)", [PRODUCT]);
  expect((await overview()).products[0]).toMatchObject({ sale: "none", status: "live" });
  expect(await one<{ approvedProducts: number }>("select baksa_sales_readiness() r")).toMatchObject({ approvedProducts: 0 });
});

it("supports the two-step path: review with five checks, then approve for sale", async () => {
  const fresh = id(31);
  await db.exec("reset role");
  await db.exec(`insert into products(id,maker_id,name,slug,price_paise,stock,status,material,story,maker_verified)
      values('${fresh}','${id(20)}','Fresh object','fresh-object',20000,3,'review','Verified','Verified story',true);
    insert into product_images(product_id,url) values('${fresh}','https://example.invalid/fresh.jpg');`);
  await as(1);
  await fails("select baksa_sales_approve_listing($1,true)", [fresh]);       // not reviewed yet
  await db.query(`select review_product($1,'approved','{"gate1_handmade":true,"gate1_material":true,"gate2_photos":true,"gate2_price":true,"gate2_story":true}')`, [fresh]);
  await db.query("select baksa_sales_approve_listing($1,true)", [fresh]);
  expect((await overview()).products.find(p => p.id === fresh)).toMatchObject({ status: "live", reviewed: true, sale: "approved" });
});

const ALL = '{"gate1_handmade":true,"gate1_material":true,"gate2_photos":true,"gate2_price":true,"gate2_story":true}';
it("records a review for an already-live listing so it can be approved for sale", async () => {
  const live = id(32);
  await db.exec("reset role");
  await db.exec(`insert into products(id,maker_id,name,slug,price_paise,stock,status,material,story,maker_verified)
      values('${live}','${id(20)}','Seeded object','seeded-object',30000,2,'live','Verified','Verified story',true);
    insert into product_images(product_id,url) values('${live}','https://example.invalid/seeded.jpg');`);
  await as(1);
  await fails("select baksa_sales_approve_listing($1,true)", [live]);           // the reported problem
  await fails(`select baksa_admin_review_listing($1,'approved','{"gate1_handmade":true}')`, [live]);
  await fails(`select baksa_admin_review_listing($1,'changes',$2::jsonb,'fix it')`, [live, ALL]);
  expect(await one("select baksa_admin_review_listing($1,'approved',$2::jsonb) r", [live, ALL])).toBe("recorded");
  expect((await overview()).products.find(p => p.id === live)).toMatchObject({ status: "live", reviewed: true, sale: "none" });
  await db.query("select baksa_sales_approve_listing($1,true)", [live]);
  expect((await overview()).products.find(p => p.id === live)).toMatchObject({ sale: "approved" });
  for (const who of [2, 3, "anon"] as const) {
    await as(who);
    await fails("select baksa_admin_review_listing($1,'approved',$2::jsonb)", [live, ALL], "42501");
  }
});

it("still sends listings waiting in review through the original review function", async () => {
  const waiting = id(33);
  await db.exec("reset role");
  await db.exec(`insert into products(id,maker_id,name,slug,price_paise,stock,status,material,story,maker_verified)
      values('${waiting}','${id(20)}','Waiting object','waiting-object',30000,2,'review','Verified','Verified story',true);
    insert into product_images(product_id,url) values('${waiting}','https://example.invalid/waiting.jpg');`);
  await as(1);
  expect(await one("select baksa_admin_review_listing($1,'changes',$2::jsonb,'Add a plain-background photo') r", [waiting, ALL])).toBe("changes");
  await db.exec("reset role");
  expect((await db.query<{ status: string }>("select status from products where id=$1", [waiting])).rows[0]!.status).toBe("changes");
});

it("gives the operator every order with maker, payment, payout and fulfilment history", async () => {
  await as(1);
  for (const who of [2, 3, "anon"] as const) { await as(who); await fails("select baksa_admin_order_feed()", [], "42501"); }
  const unpaid = await bound(1, 3, "order_Unpaid00001");
  await as(1);
  let feed = await one<Record<string, unknown>[]>("select baksa_admin_order_feed() r");
  expect(feed).toEqual([expect.objectContaining({ paymentStatus: "pending", maker: "Fixture maker", deliveryName: "Buyer fixture",
    deliveryCity: "Delhi", quantity: 1, payout: "none", status: "new" })]);
  await as("service"); await confirm(unpaid.order, "pay_Fixture0001", unpaid.total);
  await as(1);
  const orderId = (feed[0] as { id: string }).id;
  await db.query("select baksa_fulfil_order($1,'packed','','','')", [orderId]);
  await db.query("select baksa_fulfil_order($1,'dispatched','TRK123','Delhivery','')", [orderId]);
  feed = await one<Record<string, unknown>[]>("select baksa_admin_order_feed() r");
  expect(feed[0]).toMatchObject({ paymentStatus: "paid", status: "dispatched", trackingNumber: "TRK123", carrier: "Delhivery",
    events: [expect.objectContaining({ status: "dispatched" }), expect.objectContaining({ status: "packed" })] });
  expect(JSON.stringify(feed)).not.toMatch(/buyer@example/);
});

it("lets a shopper track a paid order only with its number and delivery phone, never its notes", async () => {
  for (const who of [2, 3, "anon"] as const) { await as(who); await fails("select baksa_track_order('BT-1','9876543210')", [], "42501"); }
  const sale = await bound(1, 3, "order_Track00001");
  await db.exec("reset role");
  const ref = await one<string>("select order_no r from orders where checkout_id = $1", [sale.checkoutId]);
  await as("service");
  const track = (no: string, phone: string) => one<Record<string, unknown> | null>("select baksa_track_order($1,$2) r", [no, phone]);
  expect(await track(ref, "9876543210")).toBeNull(); // unpaid orders are not tracked
  await confirm(sale.order, "pay_Track00001", sale.total);
  expect(await one("select baksa_payment_status($1,$2) r", [sale.checkoutId, id(3)])).toMatchObject({ paymentStatus: "paid", orderRefs: [ref] });
  await db.exec("reset role");
  const orderId = await one<string>("select id r from orders where order_no = $1", [ref]);
  await as(1);
  await db.query("select baksa_fulfil_order($1,'packed','','','')", [orderId]);
  await db.query("select baksa_fulfil_order($1,'dispatched','TRK777','Delhivery','')", [orderId]);
  await db.query("select baksa_fulfil_order($1,'problem','','','Courier lost the parcel at the hub')", [orderId]);
  await as("service");
  const found = await track(ref.toLowerCase(), "+91 98765-43210"); // case and phone formatting don't matter
  expect(found).toMatchObject({ ref, status: "problem", productName: "Fixture object", maker: "Fixture maker", city: "Delhi",
    carrier: "Delhivery", trackingNumber: "TRK777", quantity: 1 });
  expect((found!.events as { status: string }[]).map(e => e.status)).toEqual(expect.arrayContaining(["packed", "dispatched", "problem"]));
  expect(JSON.stringify(found)).not.toMatch(/Courier lost|buyer@|Buyer fixture|9876543210|1 Test road/);
  expect(await track(ref, "9876543211")).toBeNull(); // wrong phone
  expect(await track("BT-000000-nope00", "9876543210")).toBeNull(); // wrong number
  expect(await track(ref, "123")).toBeNull();
});

it("saves contact messages only through the server and shows them only to the operator", async () => {
  for (const who of [2, 3, "anon"] as const) {
    await as(who);
    await fails("select baksa_contact_submit('other','X','x@example.in','','Hi')", [], "42501");
    await fails("select baksa_admin_contact_messages()", [], "42501");
    await fails("select * from baksa_contact_messages", [], "42501");
  }
  await as("service");
  const ref = await one<string>("select baksa_contact_submit('order','  Asha ','9876543210',' bt-261128-abc123 ','Where is my parcel?') r");
  expect(ref).toMatch(/^BT-MSG-[0-9A-F]{6}$/);
  await fails("select baksa_contact_submit('spam','A','x@example.in','','Hi')", [], "23514"); // unknown topic
  await fails("select baksa_contact_submit('other','A','x@example.in','',repeat('a',2001))", [], "23514");
  await as(1);
  let inbox = await one<Record<string, unknown>[]>("select baksa_admin_contact_messages() r");
  expect(inbox).toEqual([expect.objectContaining({ ref, topic: "order", name: "Asha", orderRef: "BT-261128-ABC123", status: "new", note: "" })]);
  await db.query("select baksa_admin_contact_update($1,'replied','Called her back')", [inbox[0]!.id]);
  inbox = await one<Record<string, unknown>[]>("select baksa_admin_contact_messages() r");
  expect(inbox[0]).toMatchObject({ status: "replied", note: "Called her back" });
  await fails("select baksa_admin_contact_update($1,'deleted','')", [inbox[0]!.id], "22023");
  for (const who of [2, 3] as const) { await as(who); await fails("select baksa_admin_contact_update($1,'closed','')", [inbox[0]!.id], "42501"); }
});

it("lets only the operator set a maker's category and the one spotlight", async () => {
  for (const who of [2, 3, "anon"] as const) {
    await as(who);
    await fails("select baksa_admin_maker_directory()", [], "42501");
    await fails("select baksa_admin_set_maker_listing($1,'home',true,false)", [id(20)], "42501");
  }
  await as(2); // the maker changes their page only through a reviewed draft (script 025), and never their placement
  await fails("update makers set tagline = 'Made slowly' where id = $1", [id(20)], "42501");
  await fails("update makers set spotlight = true where id = $1", [id(20)], "42501");
  await fails("update makers set category = 'food' where id = $1", [id(20)], "42501");
  await db.exec("reset role");
  await db.query(`insert into makers(id,brand,craft,published,gst_registered,state,city,display_name)
    values ($1,'Second maker','Pottery',true,true,'Delhi','Gurugram','Asha')`, [id(21)]);
  await as(1);
  await db.query("select baksa_admin_set_maker_listing($1,'home',true,true)", [id(20)]);
  await db.query("select baksa_admin_set_maker_listing($1,'wellness',true,false)", [id(21)]); // moves the spotlight
  const dir = await one<Record<string, unknown>[]>("select baksa_admin_maker_directory() r");
  expect(dir.map(m => [m.brand, m.category, m.spotlight, m.sponsored])).toEqual([
    ["Fixture maker", "home", false, false], ["Second maker", "wellness", true, false]]);
  expect(dir[1]).toMatchObject({ founder: "Asha", city: "Gurugram", liveProducts: 0 });
  expect(dir[0]).toMatchObject({ liveProducts: 1 });
  await fails("select baksa_admin_set_maker_listing($1,'toys',false,false)", [id(20)], "22023");
  await db.exec("reset role");
  await db.query("update makers set published = false where id = $1", [id(20)]);
  await as(1);
  await fails("select baksa_admin_set_maker_listing($1,'home',true,false)", [id(20)], "P0001");
});

it("names its row in every settings update, so Supabase's safe-update check accepts the save", async () => {
  const body = await one<string>("select prosrc r from pg_proc where proname = 'baksa_admin_set_sales_policy'");
  for (const stmt of body.split(";").filter(x => /\bupdate\b/i.test(x))) expect(stmt).toMatch(/\bwhere\b/i);
  await as(1);
  await setPolicy([9900, 250000, true, 20, 18, 0.5, 2, 7]);
  expect((await overview()).policy).toMatchObject({ reservationsEnabled: true });
});

it("saves gift-slip and GST invoice choices only for the buyer's own unpaid checkout", async () => {
  const sale = await bound(1, 3, "order_Extras0001");
  await as(4); // another shopper
  await fails("select baksa_checkout_set_extras($1,true,'','')", [sale.checkoutId], "42501");
  await as(3);
  await fails("select baksa_checkout_set_extras($1,false,'Asha Gifts','07ABCDE1234F1Z')", [sale.checkoutId], "23514"); // GSTIN too short
  await fails("select baksa_checkout_set_extras($1,false,'Asha Gifts','')", [sale.checkoutId], "23514");        // name without GSTIN
  await db.query("select baksa_checkout_set_extras($1,true,' Asha Gifts ','07abcde1234f1z5')", [sale.checkoutId]);
  await as("service"); await confirm(sale.order, "pay_Extras0001", sale.total);
  await as(3);
  await fails("select baksa_checkout_set_extras($1,false,'','')", [sale.checkoutId], "BK409"); // paid: no more changes
  await as(1);
  const feed = await one<Record<string, unknown>[]>("select baksa_admin_order_feed() r");
  expect(feed[0]).toMatchObject({ hidePrices: true, gstBusiness: "Asha Gifts", gstin: "07ABCDE1234F1Z5" });
});

it("lets a buyer save a new default address over an existing one, as the checkout does", async () => {
  await as(3);
  const row = (await db.query<{ id: string; is_default: boolean }>(
    `insert into addresses(user_id,full_name,phone,house,road,pincode,city,state,is_default)
     values('${id(3)}','Buyer','9123456789','5','New road','500087','Hyderabad','Telangana',true) returning id,is_default`)).rows[0]!;
  expect(row.is_default).toBe(true);
  const defaults = await db.query<{ n: number }>(`select count(*)::int n from addresses where user_id='${id(3)}' and is_default`);
  expect(defaults.rows[0]!.n).toBe(1);
  await fails(`insert into addresses(user_id,full_name,phone,house,road,pincode,state) values('${id(4)}','X','9123456789','1','r','500087','Telangana')`, [], "42501");
});

it("never refuses a business request with the retryable code 40001", async () => {
  const left = await db.query<{ n: number }>(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
    where s.nspname='public' and p.prosrc ~* $re$errcode\\s*=\\s*'40001'$re$`);
  expect(left.rows[0]!.n).toBe(0);
  const changed = await db.query<{ n: number }>(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
    where s.nspname='public' and p.prosrc like '%BK409%'`);
  expect(changed.rows[0]!.n).toBeGreaterThan(5);
});

it("shows a maker only their own paid orders, with what they need to pack and ship", async () => {
  const unpaid = await bound(1, 3, "order_MakerFeed01");
  await as(2); // the maker
  expect(await one<unknown[]>("select baksa_maker_order_feed() r")).toEqual([]); // not paid yet: hidden
  await as(3);
  await db.query("select baksa_checkout_set_extras($1,true,'','')", [unpaid.checkoutId]);
  await as("service"); await confirm(unpaid.order, "pay_MakerFeed01", unpaid.total);
  await as(2);
  const feed = await one<Record<string, unknown>[]>("select baksa_maker_order_feed() r");
  expect(feed).toHaveLength(1);
  expect(feed[0]).toMatchObject({ status: "new", paymentStatus: "paid", productName: "Fixture object", quantity: 1,
    hidePrices: true, deliveryName: "Buyer fixture", deliveryPhone: "9876543210", deliveryPincode: "110001", maker: "Fixture maker" });
  expect(feed[0]!.dispatchBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // Fixed steps: pack, then send with courier + tracking; the maker cannot mark it delivered.
  const orderId = feed[0]!.id as string;
  await db.query("select baksa_fulfil_order($1,'packed','','','')", [orderId]);
  await fails("select baksa_fulfil_order($1,'dispatched','','','')", [orderId], "P0001");
  await db.query("select baksa_fulfil_order($1,'dispatched','DL123','Delhivery','')", [orderId]);
  await fails("select baksa_fulfil_order($1,'delivered','','','')", [orderId], "BK409");
  const after = await one<Record<string, unknown>[]>("select baksa_maker_order_feed() r");
  expect(after[0]).toMatchObject({ status: "dispatched", carrier: "Delhivery", trackingNumber: "DL123" });
  expect((after[0]!.events as unknown[]).length).toBe(2);
  for (const who of [3, 4, "anon"] as const) { // the buyer and others never see the maker feed rows
    await as(who);
    if (who === "anon") await fails("select baksa_maker_order_feed()", [], "42501");
    else expect(await one<unknown[]>("select baksa_maker_order_feed() r")).toEqual([]);
  }
});

it("takes one application per account and turns an approved one into an unpublished maker shop", async () => {
  const apply = (who: string, extra = "") => db.query(`insert into vendor_applications(applicant_user_id,brand,contact_name,phone,craft,city,state,gst_registered,status,applicant_type,about,price_range${extra ? ",link" : ""})
    values('${who}','Kanjingya Crafts','Asha K','9123456789','Hand-painted brass','Hyderabad','Telangana',false,'pending','women_led','We paint brass by hand in a family studio.','₹500 – ₹5,000'${extra ? `,'${extra}'` : ""}) returning id`);
  await as(4);
  const appId = (await apply(id(4))).rows[0] as { id: string };
  await fails(`insert into vendor_applications(applicant_user_id,brand,contact_name,phone,craft,city,state,gst_registered,status)
    values('${id(4)}','Again','A','9123456789','x','y','Delhi',false,'pending')`, [], "23505"); // one open application
  await fails(`insert into vendor_applications(applicant_user_id,brand,contact_name,phone,craft,city,state,gst_registered,status)
    values('${id(3)}','Someone else','A','9123456789','x','y','Delhi',false,'pending')`, [], "42501"); // only for yourself
  await fails("select baksa_admin_applications()", [], "42501");
  await as(1);
  const list = await one<Record<string, unknown>[]>("select baksa_admin_applications() r");
  expect(list[0]).toMatchObject({ brand: "Kanjingya Crafts", applicantType: "women_led", priceRange: "₹500 – ₹5,000", email: "other@example.invalid", verified: true, status: "pending" });
  await db.query("select baksa_review_application($1,'call','Asked for photos')", [appId.id]);
  await db.query("select baksa_review_application($1,'approved','Lovely work')", [appId.id]);
  await db.exec("reset role");
  const shop = (await db.query<Record<string, unknown>>(`select brand, story, published, state from makers where owner_user_id='${id(4)}'`)).rows[0];
  expect(shop).toMatchObject({ brand: "Kanjingya Crafts", story: "We paint brass by hand in a family studio.", published: false, state: "Telangana" });
  expect((await db.query(`select 1 from user_roles where user_id='${id(4)}' and role='maker'`)).rowCount).toBe(1);
  await as(1);
  await fails("select baksa_review_application($1,'declined','')", [appId.id], "BK409"); // already closed
  // An applicant who hasn't verified their email cannot be approved yet.
  await db.exec("reset role");
  await db.exec(`insert into auth.users(id,email) values('${id(6)}','unverified@example.invalid')`);
  await as(6); const pending = (await apply(id(6))).rows[0] as { id: string };
  await as(1);
  await expect(db.query("select baksa_review_application($1,'approved','')", [pending.id])).rejects.toThrow(/verify their email/);
});

it("lets a maker upload photos only into their own shop's folder, and change live stock safely", async () => {
  const upload = (path: string) => db.query(`insert into storage.objects(bucket_id,name) values('maker-media','${path}')`);
  await as(2); // owner of Fixture maker id(20)
  await upload(`${id(20)}/products/a.webp`);
  await fails(`insert into storage.objects(bucket_id,name) values('maker-media','${id(21)}/products/b.webp')`, [], "42501"); // someone else's shop
  await as(3); // a shopper
  await fails(`insert into storage.objects(bucket_id,name) values('maker-media','${id(20)}/products/c.webp')`, [], "42501");
  await as("anon");
  expect((await db.query("select name from storage.objects where bucket_id='maker-media'")).rowCount).toBe(1); // public read
  // New products get a web address from their name.
  await as(2);
  const draft = await one<string>(`insert into products(maker_id,name,price_paise,status) values('${id(20)}','Brass Diya — Set of 2',150000,'draft') returning slug r`);
  expect(draft).toMatch(/^brass-diya-set-of-2-[0-9a-f]{6}$/);
  // Live stock: the maker can change it without touching the approval; others can't.
  await db.query("select baksa_maker_set_stock($1,9)", [PRODUCT]);
  await fails("select baksa_maker_set_stock($1,-1)", [PRODUCT], "P0001");
  await as(3);
  await fails("select baksa_maker_set_stock($1,1)", [PRODUCT], "42501");
  await db.exec("reset role");
  const approvalStillValid = await one<boolean>(`select a.snapshot = baksa_sales_snapshot(a.product_id) r from baksa_sales_approvals a where a.product_id='${PRODUCT}'`);
  expect(approvalStillValid).toBe(true);
});

it("takes a maker's new product from draft to review to live and on sale, ready for a buyer's total", async () => {
  await as(2); // the maker
  const productId = await one<string>(`insert into products(maker_id,name,price_paise,stock,dispatch_days,material,story,maker_verified,status)
    values('${id(20)}','Brass Lotus Diya',240000,6,4,'Brass','Each diya is cast in brass and painted by hand in our family studio.',true,'draft') returning id r`);
  await fails("select submit_product($1)", [productId], "P0001"); // no photo yet
  await db.query("select baksa_replace_product_images($1,$2)", [productId, [`https://abcd.supabase.co/storage/v1/object/public/maker-media/${id(20)}/products/a.webp`]]);
  expect(await one<string>("select submit_product($1) r", [productId])).toBe("review");
  await db.query("select set_config('baksa.trusted_call','off',true)"); // a separate request on the live site
  await fails(`update products set price_paise=1000 where id='${productId}'`, [], "P0001"); // locked while in review
  await as(1); // admin reviews it
  await db.query("select baksa_admin_review_listing($1,'approved',$2,null)", [productId,
    JSON.stringify({ gate1_handmade: true, gate1_material: true, gate2_photos: true, gate2_price: true, gate2_story: true })]);
  await db.query("select baksa_sales_approve_listing($1,true)", [productId]);
  await as(3); // a buyer
  const quote = await one<{ totalPaise: number; lines: unknown[] }>("select baksa_sales_quote($1,$2) r",
    [JSON.stringify([{ productId, quantity: 1 }]), id(43)]);
  expect(quote.lines).toHaveLength(1);
  expect(quote.totalPaise).toBe(249900); // ₹2,400 + ₹99 delivery (free only above ₹2,500)
});

it("changes a maker's public page only after the Baksa team approves the draft", async () => {
  const story = "We pour every lotus by hand in our Gurugram studio, petal by petal, and set it in brass urlis made nearby.";
  const draft = { displayName: "Ritu", city: "Gurugram", tagline: "Small details, lasting impressions.", story, startedYear: 2019,
    portrait: `https://abcd.supabase.co/storage/v1/object/public/maker-media/${id(20)}/page/p.webp` };
  await as(2); // the maker
  await fails(`update makers set tagline='Unreviewed' where id='${id(20)}'`, [], "42501"); // no direct edits any more
  await fails("select baksa_maker_page_save($1,true)", [JSON.stringify({ tagline: "Hi", story: "Short" })], "P0001"); // too thin to send
  await fails("select baksa_maker_page_save($1,false)", [JSON.stringify({ price: 1 })], "P0001"); // unknown field
  expect(await one<string>("select baksa_maker_page_save($1,true) r", [JSON.stringify(draft)])).toBe("submitted");
  await db.exec("reset role");
  expect((await db.query(`select tagline from makers where id='${id(20)}'`)).rows[0]).toMatchObject({ tagline: null }); // public page unchanged so far
  await as(3);
  await fails("select baksa_admin_page_reviews()", [], "42501");
  await as(1);
  const waiting = await one<Record<string, unknown>[]>("select baksa_admin_page_reviews() r");
  expect(waiting[0]).toMatchObject({ brand: "Fixture maker", draft: { tagline: "Small details, lasting impressions." } });
  await fails("select baksa_admin_page_review($1,'changes','')", [id(20)], "P0001"); // needs a note
  expect(await one<string>("select baksa_admin_page_review($1,'approved','') r", [id(20)])).toBe("approved");
  await db.exec("reset role");
  expect((await db.query(`select tagline, story, display_name, city, started_year, hero_image_url, page_draft from makers where id='${id(20)}'`)).rows[0])
    .toMatchObject({ tagline: "Small details, lasting impressions.", story, display_name: "Ritu", city: "Gurugram", started_year: 2019, page_draft: null });
});

it("lets a maker keep editing their draft (without moving it to another shop) and save its private making cost", async () => {
  await as(2);
  const pid = await one<string>(`insert into products(maker_id,name,price_paise,stock,dispatch_days,status) values('${id(20)}','Wool Socks',90000,1,3,'draft') returning id r`);
  await fails(`update products set maker_id='${id(20)}', stock=5 where id='${pid}'`, [], "42501"); // what the save used to send
  await db.query(`update products set stock=5, dispatch_days=4, made_to_order=true where id='${pid}'`);  // what it sends now
  await db.query(`insert into product_costs(product_id,cost_paise) values('${pid}',30000) on conflict (product_id) do update set cost_paise=excluded.cost_paise`);
  await db.query(`insert into product_costs(product_id,cost_paise) values('${pid}',35000) on conflict (product_id) do update set cost_paise=excluded.cost_paise`);
  expect((await db.query<{ stock: number }>(`select stock from products where id='${pid}'`)).rows[0]!.stock).toBe(5);
  expect((await db.query<{ cost_paise: number }>(`select cost_paise from product_costs where product_id='${pid}'`)).rows[0]!.cost_paise).toBe(35000);
  await as(3); // nobody else sees the making cost
  expect((await db.query(`select 1 from product_costs where product_id='${pid}'`)).rowCount).toBe(0);
});

it("keeps a maker's bank details from everyone but admins, and wipes them once Razorpay holds them", async () => {
  await as(2); // the maker
  await fails("select baksa_maker_submit_payout('A','12','HDFC0001234','')", [], "P0001"); // account too short
  await fails("select baksa_maker_submit_payout('Asha K','123456789012','HDFC1234','')", [], "P0001"); // bad IFSC
  expect(await one<string>("select baksa_maker_submit_payout('Asha K','1234 5678 9012','hdfc0001234','abcde1234f') r")).toBe("submitted");
  const mine = await one<Record<string, unknown>>("select baksa_maker_settings() r");
  expect(mine.payout).toEqual({ accountReady: false, details: { holder: "Asha K", last4: "9012", ifsc: "HDFC0001234", panLast4: "234F", submittedAt: expect.any(String) } });
  await fails("select * from baksa_maker_payout_details", [], "42501"); // not even the maker reads the table
  for (const who of [3, "anon"] as const) { await as(who); await fails("select baksa_admin_payout_details()", [], "42501"); }
  await as(1);
  const full = await one<Record<string, unknown>[]>("select baksa_admin_payout_details() r");
  expect(full[0]).toMatchObject({ brand: "Fixture maker", accountNumber: "123456789012", pan: "ABCDE1234F", wipedAt: null });
  await db.query("select baksa_set_maker_payout_account($1,'acc_TestAccount01')", [id(20)]);
  const after = await one<Record<string, unknown>[]>("select baksa_admin_payout_details() r");
  expect(after[0]).toMatchObject({ accountNumber: null, pan: null, last4: "9012", wipedAt: expect.any(String) });
  await as(2);
  expect((await one<Record<string, { accountReady: boolean }>>("select baksa_maker_settings() r")).payout!.accountReady).toBe(true);
});

it("saves pickup and holiday settings with sensible dates, and pauses the shop only when asked", async () => {
  await as(2);
  const today = (await one<string>("select to_char((now() at time zone 'Asia/Kolkata')::date,'YYYY-MM-DD') r"));
  await fails("select baksa_maker_save_settings('','',3,$1::date,null,'',false)", [today], "P0001"); // both dates needed
  await fails("select baksa_maker_save_settings('','',3,$1::date,$1::date - 1,'',false)", [today], "P0001"); // ends before it starts
  await fails("select baksa_maker_save_settings('','',0,null,null,'',false)", [], "P0001"); // dispatch 1–60
  await db.query("select baksa_maker_save_settings('12 Lane 3, Hyderabad','Mon to Sat',4,$1::date,$1::date + 7,'Back on the 8th',false)", [today]);
  expect(await one<boolean>("select baksa_maker_paused($1) r", [id(20)])).toBe(true);
  const s = await one<Record<string, Record<string, unknown>>>("select baksa_maker_settings() r");
  expect(s.pickup).toEqual({ address: "12 Lane 3, Hyderabad", days: "Mon to Sat", dispatchDays: 4 });
  expect(s.holiday).toMatchObject({ message: "Back on the 8th", takeOrders: false, pausedNow: true });
  await db.query("select baksa_maker_save_settings('12 Lane 3, Hyderabad','Mon to Sat',4,$1::date,$1::date + 7,'',true)", [today]);
  expect(await one<boolean>("select baksa_maker_paused($1) r", [id(20)])).toBe(false); // still taking orders
  // The pickup address is private: not on the public makers row, and its table is closed to everyone.
  for (const who of ["anon", 3] as const) {
    await as(who);
    await fails("select pickup_address from baksa_maker_private", [], "42501");
  }
  await as("anon");
  expect(await one<unknown>("select holiday_until is not null r from makers where id=$1", [id(20)])).toBe(true); // the break itself is public
  await as(3);
  await fails("select baksa_maker_save_settings('x','',3,null,null,'',false)", [], "42501"); // not a maker
});

it("shows a buyer only their own paid purchases, with each piece's progress and none of the team's notes", async () => {
  const unpaid = await bound(1, 3, "order_Buyer0001");
  await as(3);
  expect(await one<unknown[]>("select baksa_buyer_orders() r")).toEqual([]); // not paid: not an order yet
  await db.query("select baksa_checkout_set_extras($1,false,'','')", [unpaid.checkoutId]);
  await as("service"); await confirm(unpaid.order, "pay_Buyer0001", unpaid.total);
  await as(2); // the maker sends it, and notes a problem
  const [mo] = await one<{ id: string }[]>("select baksa_maker_order_feed() r");
  await db.query("select baksa_fulfil_order($1,'packed','','','')", [mo!.id]);
  await db.query("select baksa_fulfil_order($1,'dispatched','DL123','Delhivery','')", [mo!.id]);
  await db.exec("reset role");
  await db.query("update orders set issue_note='Internal: courier was rude' where id=$1", [mo!.id]);
  await as(3);
  const list = await one<Record<string, unknown>[]>("select baksa_buyer_orders() r");
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ id: unpaid.checkoutId, paymentStatus: "paid", totalPaise: unpaid.total, deliveryName: "Buyer fixture", deliveryPincode: "110001" });
  const items = list[0]!.items as Record<string, unknown>[];
  expect(items).toEqual([expect.objectContaining({ status: "dispatched", productName: "Fixture object", maker: "Fixture maker", quantity: 1, carrier: "Delhivery", trackingNumber: "DL123" })]);
  expect((items[0]!.events as unknown[]).length).toBe(2);
  expect(JSON.stringify(list)).not.toContain("rude");
  // The maker (who could also shop) and anyone else see none of it.
  for (const who of [2, 4] as const) { await as(who); expect(await one<unknown[]>("select baksa_buyer_orders() r")).toEqual([]); }
  await as("anon"); await fails("select baksa_buyer_orders()", [], "42501");
});

it("keeps a maker's conversation with the Baksa team between them, with unread counts on each side", async () => {
  type T = { id: string; subject: string; unread: number; status: string; brand: string; last: { body: string; fromTeam: boolean; author: string } };
  await as(2);
  await fails("select baksa_thread_post(null,null,'','Hello')", [], "P0001"); // a new conversation needs a subject
  await fails("select baksa_thread_post(null,null,'Help','   ')", [], "P0001"); // and a message
  const tid = await one<string>("select baksa_thread_post(null,null,'Changing a price','Can I change the price of my socks?') r");
  expect(await one<T[]>("select baksa_maker_threads() r")).toEqual([expect.objectContaining({ id: tid, subject: "Changing a price", unread: 0, status: "open" })]);
  await as(1); // the team sees it as unread, opens it, replies
  const [a] = await one<T[]>("select baksa_admin_threads() r");
  expect(a).toMatchObject({ id: tid, brand: "Fixture maker", unread: 1, last: { fromTeam: false } });
  await db.query("select baksa_thread_open($1)", [tid]);
  expect((await one<T[]>("select baksa_admin_threads() r"))[0]!.unread).toBe(0);
  await db.query("select baksa_thread_post($1,null,null,'Yes: send us the new price here.')", [tid]);
  await db.query("select baksa_thread_status($1,'closed')", [tid]);
  await as(2);
  const [m] = await one<T[]>("select baksa_maker_threads() r");
  expect(m).toMatchObject({ unread: 1, status: "closed", last: { fromTeam: true, body: "Yes: send us the new price here." } });
  expect(m!.last.author).toMatch(/ · Baksa$/);
  const opened = await one<{ messages: { fromTeam: boolean }[] }>("select baksa_thread_open($1) r", [tid]);
  expect(opened.messages.map(x => x.fromTeam)).toEqual([false, true]);
  await db.query("select baksa_thread_post($1,null,null,'₹999 please')", [tid]); // replying reopens it
  expect((await one<T[]>("select baksa_maker_threads() r"))[0]).toMatchObject({ unread: 0, status: "open" });
  await fails("select baksa_thread_status($1,'closed')", [tid], "42501"); // only the team closes
  // The team can start a conversation with a maker.
  await as(1);
  await db.query("select baksa_thread_post(null,$1,'Your December edit','Would you like to be in it?')", [id(20)]);
  await as(2);
  expect((await one<T[]>("select baksa_maker_threads() r")).map(t => [t.subject, t.unread])).toEqual([["Your December edit", 1], ["Changing a price", 0]]);
  // Nobody else can read or write in it.
  for (const who of [3, 4] as const) {
    await as(who);
    await fails("select baksa_thread_open($1)", [tid], "42501");
    await fails("select baksa_thread_post($1,null,null,'hi')", [tid], "42501");
    await fails("select baksa_maker_threads()", [], "42501");
    await fails("select baksa_admin_threads()", [], "42501");
  }
  await as("anon"); await fails("select baksa_thread_open($1)", [tid]);
  await as(3); await fails("select * from baksa_thread_messages", [], "42501");
});

it("lets only the Baksa team hide or show a shop, mark it verified and set its GST details", async () => {
  const sale = () => one<number>("select count(*)::int r from products p join makers m on m.id=p.maker_id where m.published and p.id=$1", [PRODUCT]);
  await as(2); // the maker can't
  await fails("select baksa_admin_update_maker($1,false,true,false,'','Delhi','')", [id(20)], "42501");
  await as(1);
  await fails("select baksa_admin_update_maker($1,true,false,true,'BAD','Delhi','')", [id(20)], "P0001"); // GSTIN checked
  await fails("select baksa_admin_update_maker($1,true,false,false,'','','')", [id(20)], "P0001"); // state needed
  await fails("select baksa_admin_update_maker($1,true,false,false,'','Delhi','x')", [id(20)], "P0001"); // name too short
  await db.query("select baksa_admin_update_maker($1,false,true,true,'07abcde1234f1z5','Delhi','  Fixture   Studio ')", [id(20)]);
  const [m] = (await one<Record<string, unknown>[]>("select baksa_admin_maker_directory() r")).filter(x => x.id === id(20));
  expect(m).toMatchObject({ brand: "Fixture Studio", published: false, trusted: true, gstRegistered: true, gstin: "07ABCDE1234F1Z5", state: "Delhi", email: "maker@example.invalid" });
  await as("anon");
  expect(await sale()).toBe(0); // hidden from the shop
  await as(3); // and checkout refuses it
  await fails("select baksa_sales_quote($1::jsonb,$2)", [JSON.stringify([{ productId: PRODUCT, quantity: 1 }]), id(43)]);
  await as(1);
  await db.query("select baksa_admin_update_maker($1,true,true,false,'07ABCDE1234F1Z5','Delhi','')", [id(20)]); // empty name keeps it
  const [after] = (await one<Record<string, unknown>[]>("select baksa_admin_maker_directory() r")).filter(x => x.id === id(20));
  expect(after).toMatchObject({ brand: "Fixture Studio", published: true, gstRegistered: false, gstin: "" }); // not registered: GSTIN cleared
});

it("counts product views and bag adds privately, once a day per visitor, and gives the maker their insights", async () => {
  const track = (kind: string, source: string, visitor: string) => db.query("select baksa_track_product($1,$2,$3,$4)", [PRODUCT, kind, source, visitor]);
  await as("anon");
  await track("view", "home", "visitor-aaaa1111"); await track("view", "home", "visitor-aaaa1111"); // same visitor, same day: once
  await track("view", "shop", "visitor-bbbb2222"); await track("bag", "shop", "visitor-bbbb2222");
  await track("view", "evil'); drop table x;--", "visitor-cccc3333"); // unknown source: "other"
  await track("view", "home", "bad id"); // invalid visitor id: ignored
  await fails("select * from baksa_product_events", [], "42501"); // nobody reads the raw counter
  await as(2); await track("view", "home", "maker-own-9999"); // the maker's own visits don't count
  const { checkoutId: _c, order, total } = await bound(1, 3, "order_Insight01");
  await as("service"); await confirm(order, "pay_Insight01", total);
  await db.exec("reset role"); await db.query("insert into product_costs(product_id,cost_paise) values($1,4000) on conflict (product_id) do update set cost_paise=4000", [PRODUCT]);
  await as(2);
  const i = await one<Record<string, any>>("select baksa_maker_insights((now() at time zone 'Asia/Kolkata')::date - 30) r");
  expect(i).toMatchObject({ views: 3, bagAdds: 1, sold: 1, orders: 1, sources: { home: 1, shop: 1, other: 1 } });
  const [p] = i.products as Record<string, number>[];
  expect(p).toMatchObject({ views: 3, bagAdds: 1, sold: 1, costPaise: 4000, pricePaise: 10000 });
  expect(p!.keepPaise).toBe(p!.receivePaise - 4000);
  expect((i.weeks as unknown[]).length).toBeGreaterThan(3);
  for (const who of [3, "anon"] as const) { await as(who); await fails("select baksa_maker_insights(null)", [], "42501"); }
});

it("lets the Baksa team offer opportunities, and only the chosen maker answer them, once, by the date", async () => {
  type O = { id: string; status: string; quotePaise: number | null; outcome: string; expired: boolean; brand: string };
  const today = await one<string>("select to_char((now() at time zone 'Asia/Kolkata')::date,'YYYY-MM-DD') r");
  await as(2);
  await fails("select baksa_admin_post_opportunity(array[$1]::uuid[],'event','Stall','A stall at the fair',null,null,null)", [id(20)], "42501");
  await as(1);
  await fails("select baksa_admin_post_opportunity(array[]::uuid[],'event','Stall','A stall at the fair',null,null,null)", [], "P0001");
  await fails("select baksa_admin_post_opportunity(array[$1]::uuid[],'event','Stall','A stall at the fair',null,null,$2::date - 1)", [id(20), today], "P0001");
  expect(await one<number>("select baksa_admin_post_opportunity(array[$1]::uuid[],'corporate_brief','120 Diwali gift boxes','A company in Gurugram. Baksa handles the client.',120,$2::date + 20,$2::date + 3) r", [id(20), today])).toBe(1);
  await db.query("select baksa_admin_post_opportunity(array[$1]::uuid[],'journal','Be in the Journal','A 30-minute call for your story.',null,null,null)", [id(20)]);
  await as(2);
  const list = await one<(O & { title: string })[]>("select baksa_maker_opportunities() r");
  const brief = list.find(o => o.title === "120 Diwali gift boxes")!, journal = list.find(o => o.title === "Be in the Journal")!;
  await fails("select baksa_maker_answer_opportunity($1,true,null,'')", [brief.id], "P0001"); // a yes to a brief needs a price
  await db.query("select baksa_maker_answer_opportunity($1,true,45000,'Can do in 3 weeks')", [brief.id]);
  await fails("select baksa_maker_answer_opportunity($1,false,null,'')", [brief.id], "P0001"); // answered once
  await db.query("select baksa_maker_answer_opportunity($1,false,null,'Busy this month')", [journal.id]);
  for (const who of [3, 4] as const) { await as(who); await fails("select baksa_maker_answer_opportunity($1,true,1000,'')", [brief.id], "42501"); await fails("select * from opportunities", [], "42501"); }
  await as(1);
  await db.query("select baksa_admin_update_opportunity($1,'In production · due 4 Dec',false)", [brief.id]);
  await fails("select baksa_admin_update_opportunity($1,null,true)", [brief.id], "P0001"); // answered: can't withdraw
  const all = await one<O[]>("select baksa_admin_opportunities() r");
  expect(all.find(o => o.id === brief.id)).toMatchObject({ status: "yes", quotePaise: 45000, outcome: "In production · due 4 Dec", brand: "Fixture maker" });
  // A passed answer-by date closes the door.
  await db.exec("reset role"); await db.query("update opportunities set status='open', answer_by=(now() at time zone 'Asia/Kolkata')::date - 1 where id=$1", [journal.id]);
  await as(2);
  expect((await one<O[]>("select baksa_maker_opportunities() r")).find(o => o.id === journal.id)!.expired).toBe(true);
  await fails("select baksa_maker_answer_opportunity($1,true,null,'')", [journal.id], "P0001");
});

it("lists TagMango courses for makers, and serves Growth Studio data only while a maker's upgrade is active", async () => {
  type G = { active: boolean; products: { name: string; costPaise: number | null }[]; rates: { commissionPct: number } };
  const save = (published: boolean, url = "https://baksatales.tagmango.com/course/photos") =>
    db.query("select baksa_admin_save_course(null,'Product photos on a phone','live',149900,'Sat 7 Dec, 11 am','90 min',30,'Learn to shoot.',null,$1,$2,0)", [url, published]);
  await as(2); await fails("select baksa_admin_save_course(null,'x','live',0,'','',null,'',null,'https://a',true,0)", [], "42501");
  await as(1);
  await fails("select baksa_admin_save_course(null,'Photos','live',100,'','',null,'',null,'not-a-link',true,0)", [], "P0001");
  await save(true); await save(false); // a draft stays hidden
  await as(2);
  const courses = await one<{ title: string; url: string; pricePaise: number }[]>("select baksa_maker_courses() r");
  expect(courses).toEqual([expect.objectContaining({ title: "Product photos on a phone", url: "https://baksatales.tagmango.com/course/photos", pricePaise: 149900 })]);
  await as(3); await fails("select baksa_maker_courses()", [], "42501");
  // Growth Studio: off until the team switches it on, and off again after the date.
  await as(2);
  expect(await one<G>("select baksa_maker_growth() r")).toMatchObject({ active: false, products: [] });
  await fails("select baksa_admin_set_growth($1,(now()+interval '1 year')::date)", [id(20)], "42501");
  await as(1); await db.query("select baksa_admin_set_growth($1,(now()+interval '1 year')::date)", [id(20)]);
  await as(2);
  const g = await one<G>("select baksa_maker_growth() r");
  expect(g.active).toBe(true);
  expect(g.products.map(p => p.name)).toContain("Fixture object");
  expect(g.rates.commissionPct).toBe(12);
  await as(1); await db.query("select baksa_admin_set_growth($1,(now()-interval '1 day')::date)", [id(20)]);
  await as(2); expect(await one<G>("select baksa_maker_growth() r")).toMatchObject({ active: false, products: [] });
});

it("gives the Baksa team a real overview and product list, and nobody else", async () => {
  const { order, total } = await bound(2, 3, "order_Overview01");
  await as("service"); await confirm(order, "pay_Overview01", total);
  await db.exec("reset role"); await db.query("update orders set created_at = now() - interval '20 days' where checkout_id in (select id from checkouts where provider_ref = 'pay_Overview01')"); // past its dispatch date
  await as("anon"); await db.query("select baksa_track_product($1,'view','home','visitor-over0001')", [PRODUCT]);
  await as(1);
  const o = await one<Record<string, any>>("select baksa_admin_overview() r");
  expect(o.salesMonth).toBeGreaterThanOrEqual(total);
  expect(o.ordersMonth).toBeGreaterThanOrEqual(1);
  expect(o.visitorsMonth).toBeGreaterThanOrEqual(1);
  expect(o.attention.lateOrders).toEqual(expect.arrayContaining([expect.objectContaining({ product: "Fixture object", maker: "Fixture maker" })]));
  // Best sellers count this month only; the order above was moved 20 days back, so bring it to today first.
  await db.exec("reset role"); await db.query("update orders set created_at = now() where checkout_id in (select id from checkouts where provider_ref = 'pay_Overview01')"); await as(1);
  expect((await one<Record<string, any>>("select baksa_admin_overview() r")).bestSellers[0]).toMatchObject({ product: "Fixture object" });
  expect((o.weeks as unknown[]).length).toBeGreaterThanOrEqual(7);
  expect(o.activity.some((a: { kind: string }) => a.kind === "order")).toBe(true);
  const [p] = await one<Record<string, any>[]>("select baksa_admin_products() r");
  expect(p).toMatchObject({ name: "Fixture object", maker: "Fixture maker", status: "live", sale: "approved" });
  expect(p.sold30).toBeGreaterThanOrEqual(2);
  await db.exec("reset role"); await db.query("update products set price_paise = price_paise + 100 where id=$1", [PRODUCT]);
  await as(1);
  expect((await one<Record<string, any>[]>("select baksa_admin_products() r"))[0].sale).toBe("changed"); // price changed since approval
  for (const who of [2, 3, "anon"] as const) { await as(who); await fails("select baksa_admin_overview()"); await fails("select baksa_admin_products()"); }
});

it("lets only the Baksa team write the Journal, events, DSDT and dev requests, and shows the public only what's published", async () => {
  const body = "Puj knits every pair by hand in Hyderabad. ".repeat(10);
  await as(2); await fails("select baksa_admin_save_story(null,'A story','Maker stories','',$1,null,null,'',true)", [body], "42501");
  await as(1);
  await fails("select baksa_admin_save_story(null,'A story','Maker stories','','Too short',null,null,'',true)", [], "P0001"); // too short to publish
  const draft = await one<{ slug: string; id: string }>("select baksa_admin_save_story(null,'Warm feet, happy hearts','Maker stories','Socks with a story',$1,null,$2,'Preeti',false) r", [body, id(20)]);
  expect(draft.slug).toBe("warm-feet-happy-hearts");
  const twin = await one<{ slug: string }>("select baksa_admin_save_story(null,'Warm feet, happy hearts','Maker stories','',$1,null,null,'',false) r", [body]);
  expect(twin.slug).toBe("warm-feet-happy-hearts-2");
  await as("anon");
  expect(await one<unknown[]>("select baksa_journal_list() r")).toEqual([]); // drafts are private
  expect(await one<unknown>("select baksa_journal_story('warm-feet-happy-hearts') r")).toBeNull();
  await as(1); await db.query("select baksa_admin_save_story($1,'Warm feet, happy hearts','Maker stories','Socks with a story',$2,null,$3,'Preeti',true)", [draft.id, body, id(20)]);
  await as("anon");
  expect(await one<Record<string, unknown>[]>("select baksa_journal_list() r")).toEqual([expect.objectContaining({ title: "Warm feet, happy hearts", maker: { id: id(20), brand: "Fixture maker" }, readMinutes: 1 })]);
  expect(await one<Record<string, unknown>>("select baksa_journal_story('warm-feet-happy-hearts') r")).toMatchObject({ body });
  await fails("select * from baksa_journal", [], "42501");
  // Events and DSDT: published only, links checked.
  await as(1);
  await fails("select baksa_admin_save_event(null,'Kala Samāgam','','','2026-12-20','','','',array['http://insecure'],'','','',true)", [], "P0001");
  await db.query("select baksa_admin_save_event(null,'Kala Samāgam','A craft carnival','20–22 Dec','2026-12-20','Select Citywalk','New Delhi','Three days.',array['https://x/a.webp'],'https://tickets.example','Get passes','40 makers',true)");
  await db.query("select baksa_admin_save_event(null,'Draft fair','','','2027-01-10','','','',array[]::text[],'','','',false)");
  await fails("select baksa_admin_save_dsdt(null,'episode','Episode 1','Puj','Socksify','Hyderabad','12 min','','https://vimeo.com/1','','','','',0,true)", [], "P0001");
  await db.query("select baksa_admin_save_dsdt(null,'trailer','Season 1 trailer','','','','2 min','','https://www.youtube.com/watch?v=abc','','','','',0,true)");
  await as("anon");
  expect((await one<{ name: string }[]>("select baksa_events_list() r")).map(e => e.name)).toEqual(["Kala Samāgam"]);
  expect(await one<Record<string, unknown>[]>("select baksa_dsdt_list() r")).toEqual([expect.objectContaining({ kind: "trailer", videoUrl: "https://www.youtube.com/watch?v=abc" })]);
  // Dev requests: admins only, Jira link checked.
  await as(2); await fails("select baksa_admin_dev_requests()", [], "42501");
  await as(1);
  await fails("select baksa_admin_save_dev_request(null,'bug','Bag button','','jira.example/1','open')", [], "P0001");
  await db.query("select baksa_admin_save_dev_request(null,'bug','Bag button misaligned on mobile','','https://baksa.atlassian.net/browse/BT-1','open')");
  expect(await one<Record<string, unknown>[]>("select baksa_admin_dev_requests() r")).toEqual([expect.objectContaining({ kind: "bug", jiraUrl: "https://baksa.atlassian.net/browse/BT-1", by: "operator@example.invalid" })]);
  // Bea log: written by the site, read only by admins.
  await as("anon");
  await db.query("select baksa_bea_log('session-aaaa1111', $1::jsonb)", [JSON.stringify([{ role: "user", content: "Gift for my mum?" }, { role: "assistant", content: "Socks!" }])]);
  await fails("select baksa_admin_bea()", [], "42501");
  await as(1);
  expect(await one<Record<string, unknown>[]>("select baksa_admin_bea() r")).toEqual([expect.objectContaining({ session: "session-aaaa1111", turns: 1 })]);
  // Media library: makers' and the team's uploads, admins only.
  await db.exec("reset role");
  await db.query("insert into storage.objects(bucket_id,name,metadata) values('maker-media',$1,'{\"size\":1200}'),('site-media','journal/cover.webp','{\"size\":900}')", [`${id(20)}/products/a.webp`]);
  await as(1);
  const media = await one<{ by: string; area: string; bucket: string }[]>("select baksa_admin_media() r");
  expect(media.map(x => [x.bucket, x.by, x.area]).sort()).toEqual([["maker-media", "Fixture maker", "products"], ["site-media", "Baksa team", "journal"]]);
  await as(2); await fails("select baksa_admin_media()", [], "42501");
  await as(1);
  const an = await one<Record<string, any>>("select baksa_admin_analytics((now() at time zone 'Asia/Kolkata')::date - 6) r");
  expect(an.days).toHaveLength(7);
  expect(an).toMatchObject({ beaChats: 1 });
  await as(3); await fails("select baksa_admin_analytics(null)", [], "42501");
});

it("team: admins see the team, add a confirmed account, and can't remove themselves or the last admin", async () => {
  await as(2); await fails("select baksa_admin_team()", [], "42501"); await fails("select baksa_admin_add_admin('buyer@example.invalid')", [], "42501");
  await as(1);
  expect((await one<{ email: string; me: boolean }[]>("select baksa_admin_team() r")).map(x => [x.email, x.me])).toEqual([["operator@example.invalid", true]]);
  await fails("select baksa_admin_add_admin('nobody@example.invalid')", [], "P0001");
  await fails("select baksa_admin_remove_admin($1)", [id(1)], "P0001");
  await db.query("select baksa_admin_add_admin(' Buyer@Example.invalid ')");
  await fails("select baksa_admin_add_admin('buyer@example.invalid')", [], "P0001");
  expect((await one<{ email: string }[]>("select baksa_admin_team() r")).map(x => x.email)).toEqual(["operator@example.invalid", "buyer@example.invalid"]);
  await as(3); await fails("select baksa_admin_remove_admin($1)", [id(3)], "P0001"); // not themselves
  await db.query("select baksa_admin_remove_admin($1)", [id(1)]);
  await fails("select baksa_admin_remove_admin($1)", [id(1)], "P0002");
  await db.exec("reset role"); await db.query("insert into user_roles values($1,'admin')", [id(1)]); await db.query("delete from user_roles where user_id=$1 and role='admin'", [id(3)]);
});

it("payouts, customers and launch checks: real figures for the team only; manual payouts marked paid once", async () => {
  const { checkoutId, order, total } = await bound(1, 3, "order_Payout0001");
  await as("service"); await confirm(order, "pay_Payout0001", total);
  await db.exec("reset role"); await db.query("delete from baksa_maker_payout_accounts where maker_id=$1", [id(20)]);
  await as("service"); await one("select baksa_route_plan($1) r", [checkoutId]);
  for (const sql of ["select baksa_admin_payouts()", "select baksa_admin_customers()", "select baksa_admin_launch()", "select baksa_admin_tick_launch('ca_review', true)"]) {
    await as(2); await fails(sql, [], "42501"); await as(3); await fails(sql, [], "42501");
  }
  await as(1);
  type P = { totals: Record<string, { count: number }>; makers: { brand: string; linkedAccount: boolean; manual: number; owedPaise: number }[]; payouts: { id: string; status: string; orderNo: string; reference: string | null }[] };
  const p = await one<P>("select baksa_admin_payouts() r");
  const mine = p.payouts.find(x => x.status === "manual")!;
  expect(mine).toBeTruthy();
  expect(p.makers.find(m => m.brand === "Fixture maker")).toMatchObject({ linkedAccount: false });
  expect(p.makers.find(m => m.brand === "Fixture maker")!.manual).toBeGreaterThanOrEqual(1);
  await fails("select baksa_admin_mark_paid($1,'x')", [mine.id], "P0001");
  await db.query("select baksa_admin_mark_paid($1,' UTR123456 ')", [mine.id]);
  await fails("select baksa_admin_mark_paid($1,'UTR123456')", [mine.id], "P0001"); // only once
  const after = (await one<P>("select baksa_admin_payouts() r")).payouts.find(x => x.id === mine.id)!;
  expect(after).toMatchObject({ status: "released", reference: "UTR123456" });
  type C = { accounts: number; customers: { email: string; name: string; city: string; orders: number; spentPaise: number }[] };
  const c = await one<C>("select baksa_admin_customers() r");
  const buyer = c.customers.find(x => x.email === "buyer@example.invalid")!;
  expect(buyer).toMatchObject({ name: "Buyer fixture", city: "Delhi" });
  expect(buyer.orders).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(c)).not.toContain("Test road"); // no street addresses
  expect(JSON.stringify(c)).not.toContain("9876543210"); // no phone numbers
  await db.query("select baksa_admin_tick_launch('ca_review', true)");
  const l = await one<{ publishedMakers: number; liveProducts: number; paidOrders: number; paidPayouts: number; ticks: Record<string, unknown> }>("select baksa_admin_launch() r");
  expect(l.publishedMakers).toBeGreaterThanOrEqual(1); expect(l.paidOrders).toBeGreaterThanOrEqual(1); expect(l.paidPayouts).toBeGreaterThanOrEqual(1);
  expect(Object.keys(l.ticks)).toEqual(["ca_review"]);
  await db.query("select baksa_admin_tick_launch('ca_review', false)");
  expect((await one<{ ticks: Record<string, unknown> }>("select baksa_admin_launch() r")).ticks).toEqual({});
  await fails("select baksa_admin_tick_launch('Bad Key!', true)", [], "22023");
});

it("sidebar counts: real to-dos for the team and for each maker", async () => {
  await as(3); await fails("select baksa_admin_counts()", [], "42501");
  expect(await one("select baksa_maker_counts() r")).toEqual({}); // not a maker: nothing to count
  await as(1);
  const a = await one<Record<string, number>>("select baksa_admin_counts() r");
  expect(Object.keys(a).sort()).toEqual(["applications", "bea", "enquiries", "makers", "messages", "orders", "payouts", "products", "reviews"]);
  expect(a.products).toBeGreaterThanOrEqual(1);
  await as(2);
  const m = await one<Record<string, number>>("select baksa_maker_counts() r");
  expect(m.products).toBeGreaterThanOrEqual(1);
  expect(Object.keys(m).sort()).toEqual(["messages", "opportunities", "orders", "products"]);
  await fails("select baksa_admin_set_feels($1, array['heart'])", [PRODUCT], "42501");
  await as(1);
  expect(await one("select baksa_admin_set_feels($1, array['heart','explorer','heart']) r", [PRODUCT])).toEqual(expect.arrayContaining(["heart", "explorer"]));
  await fails("select baksa_admin_set_feels($1, array['nonsense'])", [PRODUCT], "22023");
  await fails("select baksa_admin_set_feels($1, array['heart'])", [id(99)], "P0002");
  expect(await one("select baksa_admin_set_feels($1, '{}') r", [PRODUCT])).toEqual([]);
});

it("buyer account: own reminders only, next date comes round each year, addresses default and delete", async () => {
  await as("anon"); await fails("select baksa_my_reminders()", [], "42501");
  await as(3);
  await fails("select baksa_save_reminder(null, 'x', current_date, true, 10)", [], "P0001");
  const past = await one<string>("select baksa_save_reminder(null, 'Maa’s birthday', (current_date - interval '30 days')::date, true, 10) r");
  await one("select baksa_save_reminder(null, 'Anniversary', (current_date + interval '5 days')::date, false, 7) r");
  const mine = await one<{ id: string; title: string; next: string }[]>("select baksa_my_reminders() r");
  expect(mine.map(r => r.title)).toEqual(["Anniversary", "Maa’s birthday"]); // soonest first
  expect(new Date(mine[1]!.next).getTime()).toBeGreaterThan(Date.now()); // a yearly date already past this year comes next year
  await as(4); expect(await one("select baksa_my_reminders() r")).toEqual([]);
  await fails("select baksa_delete_reminder($1)", [past], "P0002");
  await as(3); await db.query("select baksa_delete_reminder($1)", [past]);
  expect((await one<unknown[]>("select baksa_my_reminders() r")).length).toBe(1);
  // addresses: id(43) belongs to buyer 3 and is on one of their orders, so it can't be deleted
  await db.exec("reset role");
  await db.query("insert into checkouts(user_id,address_id,items_paise,total_paise,payment_method) values($2,$1,100,100,'upi')", [id(43), id(3)]);
  await as(3); await fails("select baksa_address_delete($1)", [id(43)], "P0001");
  await db.exec("reset role");
  await db.query("insert into addresses(id,user_id,full_name,phone,house,road,pincode,state) values($1,$2,'Second','9876543210','3','Lane','110001','Delhi')", [id(45), id(3)]);
  await as(3); await db.query("select baksa_address_set_default($1)", [id(45)]);
  await db.exec("reset role");
  expect((await db.query<{ id: string }>("select id from addresses where user_id=$1 and is_default", [id(3)])).rows.map(r => r.id)).toEqual([id(45)]);
  await as(4); await fails("select baksa_address_delete($1)", [id(45)], "P0002");
  await as(3); await db.query("select baksa_address_delete($1)", [id(45)]);
});


it("frequently bought together: only paid checkouts, only pieces on sale, no buyer details", async () => {
  await db.exec("reset role");
  const [a, b, c] = [id(60), id(61), id(62)];
  for (const [pid, slug, status] of [[a, "pair-a", "live"], [b, "pair-b", "live"], [c, "pair-c", "draft"]] as const)
    await db.query("insert into products(id,maker_id,name,slug,price_paise,stock,status,material,story,maker_verified) values($1,$2,$3,$3,10000,5,$4,'m','s',true)", [pid, id(20), slug, status]);
  const buy = async (status: string, items: string[]) => {
    const cid = await one<string>("insert into checkouts(user_id,address_id,items_paise,total_paise,payment_method,payment_status) values($1,$2,100,100,'upi',$3) returning id r", [id(3), id(43), status]);
    for (const pid of items) await db.query("insert into orders(checkout_id,buyer_id,maker_id,product_id,qty,unit_price_paise,amount_paise,gst_pct,maker_gst_registered,ship_state) values($1,$2,$3,$4,1,10000,10000,0,true,'Delhi')", [cid, id(3), id(20), pid]);
  };
  await buy("paid", [PRODUCT, a, c]); await buy("paid", [PRODUCT, a]); await buy("paid", [PRODUCT, b]); await buy("pending", [PRODUCT, b]); await buy("pending", [PRODUCT, b]);
  await as("anon");
  expect(await one("select baksa_bought_together($1) r", [PRODUCT])).toEqual([{ productId: a, together: 2 }, { productId: b, together: 1 }]); // c is a draft; pending ones don't count
  expect(await one("select baksa_bought_together($1) r", [id(99)])).toEqual([]);
});

it("bundles: one maker's live pieces, reviewed first, max 50% off, and checkout shares the price across the pieces", async () => {
  const second = id(70);
  await db.exec("reset role");
  await db.exec(`insert into products(id,maker_id,name,slug,price_paise,stock,status,material,story,maker_verified)
      values('${second}','${id(20)}','Second object','second-object',30000,4,'live','Verified','Verified story',true);
    insert into product_images(product_id,url) values('${second}','https://example.invalid/second.jpg');`);
  await as(1);
  await db.query(`select baksa_admin_review_listing($1,'approved',$2::jsonb)`, [second, ALL]);
  await db.query("select baksa_sales_approve_listing($1,true)", [second]);
  const items = JSON.stringify([{ productId: PRODUCT, qty: 1 }, { productId: second, qty: 1 }]); // full price 40000
  const save = (who: number, price: number, extra: unknown[] = [null, id(20)], submit = true) =>
    one<{ id: string; status: string; fullPaise: number }>("select baksa_bundle_save($1,$2,'Desk set','Two pieces',$3,$4::jsonb,$5) r", [...extra, price, items, submit]);
  // Who can make one
  for (const who of [3, 4] as const) { await as(who); await fails("select baksa_bundle_save(null,$1,'Desk set','',30000,$2::jsonb,true)", [id(20), items], "42501"); }
  await as("anon"); await fails("select baksa_bundle_save(null,$1,'Desk set','',30000,$2::jsonb,true)", [id(20), items], "42501");
  // Price and pieces rules (maker)
  await as(2);
  await fails("select baksa_bundle_save(null,$1,'Desk set','',40000,$2::jsonb,true)", [id(20), items], "P0001"); // not cheaper
  await fails("select baksa_bundle_save(null,$1,'Desk set','',19999,$2::jsonb,true)", [id(20), items], "P0001"); // over 50% off
  await fails("select baksa_bundle_save(null,$1,'Desk set','',9000,$2::jsonb,true)", [id(20), JSON.stringify([{ productId: PRODUCT }])], "P0001"); // one piece
  const b = await save(2, 30000);
  expect(b).toMatchObject({ status: "review", fullPaise: 40000 });
  await as("anon"); expect(await one("select baksa_public_bundles() r")).toEqual([]); // not live until reviewed
  await as(2); await fails("select baksa_bundle_review($1,true,'')", [b.id], "42501");
  await as(1); await fails("select baksa_bundle_review($1,false,'')", [b.id], "P0001"); // a note is needed to send back
  await db.query("select baksa_bundle_review($1,true,'')", [b.id]);
  await as("anon");
  const pub = await one<{ id: string; items: unknown[]; pricePaise: number }[]>("select baksa_public_bundles() r");
  expect(pub).toHaveLength(1); expect(pub[0]).toMatchObject({ pricePaise: 30000 }); expect(pub[0]!.items).toHaveLength(2);
  // A maker's edit to a live bundle goes back for review
  await as(2); expect((await save(2, 32000, [b.id, null], false)).status).toBe("review");
  await as(1); await db.query("select baksa_bundle_review($1,true,'')", [b.id]);
  // Checkout: 32000 shared 10000:30000 -> 8000 + 24000; one piece bought on its own as well
  await as(3);
  const q = await one<{ itemsPaise: number; lines: { productId: string; amountPaise: number; bundleId?: string; quantity: number }[] }>(
    "select baksa_sales_quote($1::jsonb,$2) r", [JSON.stringify([{ bundleId: b.id, quantity: 1 }, { productId: PRODUCT, quantity: 1 }]), id(43)]);
  expect(q.itemsPaise).toBe(32000 + 10000);
  expect(q.lines.filter(l => l.bundleId).map(l => [l.productId, l.amountPaise])).toEqual(expect.arrayContaining([[PRODUCT, 8000], [second, 24000]]));
  await fails("select baksa_sales_quote($1::jsonb,$2)", [JSON.stringify([{ bundleId: b.id, productId: PRODUCT, quantity: 1 }]), id(43)]);
  await fails("select baksa_sales_quote($1::jsonb,$2)", [JSON.stringify([{ bundleId: b.id, quantity: 5 }]), id(43)], "BK409"); // only 5 of PRODUCT, 4 of second
  const r = await one<{ checkoutId: string }>("select baksa_sales_reserve($1::jsonb,$2,$3,'') r", [JSON.stringify([{ bundleId: b.id, quantity: 1 }, { productId: PRODUCT, quantity: 1 }]), id(43), id(170)]);
  await db.exec("reset role");
  const rows = (await db.query<{ product_id: string; amount_paise: number; bundle_id: string | null }>("select product_id, amount_paise, bundle_id from orders where checkout_id=$1 order by amount_paise", [r.checkoutId])).rows;
  expect(rows.map(x => [x.amount_paise, x.bundle_id === b.id])).toEqual([[8000, true], [10000, false], [24000, true]]);
  expect(await one<number>("select total_paise r from checkouts where id=$1", [r.checkoutId])).toBe(42000 + 9900); // under the free-shipping line
  expect(await stock()).toBe(3);
  // Pause, and paused bundles can't be bought
  await as(2); await db.query("select baksa_bundle_pause($1,true)", [b.id]);
  await as(3); await fails("select baksa_sales_quote($1::jsonb,$2)", [JSON.stringify([{ bundleId: b.id, quantity: 1 }]), id(43)], "BK409");
  // Admin-made bundles go live straight away; another shop's pieces are refused
  await as(1);
  expect((await save(1, 36000)).status).toBe("live");
  await db.exec("reset role");
  await db.exec(`insert into makers(id,owner_user_id,brand,craft,published,gst_registered,state) values('${id(21)}','${id(4)}','Other maker','Craft',true,true,'Delhi')`);
  await as(1); await fails("select baksa_bundle_save(null,$1,'Mixed','',30000,$2::jsonb,true)", [id(21), items], "P0001");
  await as(4); await fails("select baksa_bundle_delete($1)", [b.id], "42501");
  await as(2); await db.query("select baksa_bundle_delete($1)", [b.id]);
  expect((await one<unknown[]>("select baksa_maker_bundles($1) r", [id(20)])).length).toBe(1);
});

it("order emails: server-only data with buyer, address, pieces and maker emails; each email claimed once", async () => {
  const sale = await bound(1, 3, "order_Emails0001");
  await as("service"); await confirm(sale.order, "pay_Emails0001", sale.total);
  for (const who of [1, 2, 3, "anon"] as const) { await as(who); await fails("select baksa_order_email_data($1)", [sale.checkoutId], "42501"); await fails("select baksa_email_claim('x')", [], "42501"); }
  await as("service");
  const d = await one<{ buyerEmail: string; totalPaise: number; delivery: { name: string; pincode: string }; items: { ref: string; productName: string; brand: string; orderId: string }[]; makers: { brand: string; email: string }[] }>("select baksa_order_email_data($1) r", [sale.checkoutId]);
  expect(d).toMatchObject({ totalPaise: sale.total, delivery: { name: "Buyer fixture", pincode: "110001" }, items: [{ productName: "Fixture object", brand: "Fixture maker" }] });
  expect(d.makers).toEqual([{ id: id(20), brand: "Fixture maker", email: expect.any(String) }]);
  expect(await one("select baksa_order_email_data(null, 'pay_Emails0001') r")).toMatchObject({ checkoutId: sale.checkoutId }); // by Razorpay payment (refunds)
  const item = await one<{ ref: string; status: string; paid: boolean }>("select baksa_order_email_item($1) r", [d.items[0]!.orderId]);
  expect(item).toMatchObject({ ref: d.items[0]!.ref, status: "new", paid: true });
  expect(await one("select baksa_email_claim('paid:x') r")).toBe(true);
  expect(await one("select baksa_email_claim('paid:x') r")).toBe(false);
  await db.query("select baksa_email_release('paid:x')");
  expect(await one("select baksa_email_claim('paid:x') r")).toBe(true);
});
