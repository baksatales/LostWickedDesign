/**
 * The maker's own products (roadmap M.1–M.3). One list with every status,
 * photos, the team's review note and the maker's private making cost, plus the
 * fee settings (for "what you'll earn") and the folder their photos go into.
 * Stock on a live listing changes through baksa_maker_set_stock (script 024),
 * which keeps the listing live and on sale.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { GetMakerProductsResponse, SetMakerProductStockBody, SetMakerProductStockParams, SetMakerProductStockResponse } from "@workspace/api-zod";
import { identity, HttpError, publicConfig } from "../lib/supabase";
import { logger } from "../lib/logger";

const router: IRouter = Router();
router.use("/maker/products", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

export const MEDIA_BUCKET = "maker-media";
/** Public address prefix for a maker's own photo folder. */
export function makerMediaBase(makerId: string): string {
  return `${publicConfig().url}/storage/v1/object/public/${MEDIA_BUCKET}/${makerId}/`;
}

/** The signed-in maker and their shop, or a clear refusal. */
export async function makerShop(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("maker")) throw new HttpError(403, "This account is not an approved maker yet.");
  const shop = await who.db.from("makers").select("id,brand,gst_registered,state,published").eq("owner_user_id", who.user.id).maybeSingle();
  if (shop.error) throw new HttpError(502, "Your shop could not be loaded. Please try again.");
  if (!shop.data) throw new HttpError(403, "No maker shop is linked to your account yet.");
  return { ...who, shop: shop.data as { id: string; brand: string; gst_registered: boolean; state: string; published: boolean } };
}

const FIELDS = "id,slug,name,price_paise,gst_pct,stock,made_to_order,dispatch_days,material,technique,size,story,corporate_ok,status,review_note,maker_verified,submitted_at,published_at,updated_at,product_images(url,sort),product_costs(cost_paise)";

router.get("/maker/products/list", async (req, res): Promise<void> => {
  const { db, shop } = await makerShop(req);
  const [products, settings] = await Promise.all([
    db.from("products").select(FIELDS).eq("maker_id", shop.id).order("updated_at", { ascending: false }).limit(300),
    db.from("settings").select("commission_pct,commission_gst_pct,tcs_pct").maybeSingle(),
  ]);
  if (products.error) { logger.warn({ code: products.error.code, message: products.error.message }, "maker products"); throw new HttpError(502, "Your products could not be loaded. Please try again."); }
  type Row = Record<string, unknown> & { product_images?: { url: string; sort: number }[]; product_costs?: { cost_paise: number } | { cost_paise: number }[] | null };
  const list = (products.data as Row[] ?? []).map(p => {
    const cost = Array.isArray(p.product_costs) ? p.product_costs[0] : p.product_costs;
    return {
      id: p.id, slug: p.slug ?? "", name: p.name, pricePaise: p.price_paise, gstPct: Number(p.gst_pct), stock: p.stock,
      madeToOrder: p.made_to_order, dispatchDays: p.dispatch_days, material: p.material ?? "", technique: p.technique ?? "", size: p.size ?? "",
      story: p.story ?? "", corporateOk: p.corporate_ok, status: p.status, reviewNote: p.review_note ?? "", makerVerified: p.maker_verified,
      submittedAt: p.submitted_at, publishedAt: p.published_at, updatedAt: p.updated_at,
      images: [...(p.product_images ?? [])].sort((a, b) => a.sort - b.sort).map(i => i.url),
      costPaise: cost?.cost_paise ?? null,
    };
  });
  const s = settings.data ?? { commission_pct: 12, commission_gst_pct: 18, tcs_pct: 0.5 };
  res.json({
    ...GetMakerProductsResponse.parse({ products: list }),
    maker: { id: shop.id, brand: shop.brand, gstRegistered: shop.gst_registered, state: shop.state, published: shop.published },
    fees: { commissionPct: Number(s.commission_pct), commissionGstPct: Number(s.commission_gst_pct), tcsPct: Number(s.tcs_pct) },
    media: { bucket: MEDIA_BUCKET, folder: shop.id, publicBase: makerMediaBase(shop.id) },
  });
});

router.patch("/maker/products/:id/stock", writes, async (req, res): Promise<void> => {
  const { db } = await makerShop(req);
  const params = SetMakerProductStockParams.safeParse(req.params);
  const body = SetMakerProductStockBody.safeParse(req.body);
  if (!params.success || !body.success) throw new HttpError(400, "Stock must be a whole number from 0 to 10,000.");
  const result = await db.rpc("baksa_maker_set_stock", { _product: params.data.id, _stock: body.data.stock });
  if (result.error?.code === "42501") throw new HttpError(403, "This product is not one of yours.");
  if (["PGRST202", "42883"].includes(result.error?.code ?? "")) throw new HttpError(503, "Run script 024 (maker products) in Supabase first.");
  if (result.error) throw new HttpError(result.error.code === "P0001" ? 400 : 502, result.error.code === "P0001" ? result.error.message : "Stock could not be saved. Please try again.");
  res.json(SetMakerProductStockResponse.parse({ id: params.data.id, message: body.data.stock === 0 ? "Saved. It shows as sold out until you add stock." : `Saved: ${body.data.stock} in stock.` }));
});
export default router;
