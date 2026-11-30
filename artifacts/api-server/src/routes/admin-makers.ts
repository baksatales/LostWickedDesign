/**
 * Admin maker directory (roadmap A.6, P.16): each maker's category and the one
 * editorial (or sponsored) spotlight on the Makers page. The database functions
 * check is_admin() themselves; the role check here gives a clearer message sooner.
 */
import { Router, type IRouter, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import {
  GetAdminMakerDirectoryResponse, SetAdminMakerListingBody, SetAdminMakerListingParams, SetAdminMakerListingResponse,
} from "@workspace/api-zod";
import { identity, HttpError } from "../lib/supabase";

const router: IRouter = Router();
router.use("/admin/makers", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const writes = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: "Please wait a moment before trying again." } });

async function admin(req: Request) {
  const who = await identity(req);
  if (!who.roles.includes("admin")) throw new HttpError(403, "Only the verified Baksa operator can use this screen.");
  return who;
}
function dbError(error: { code?: string; message?: string } | null, fallback: string): void {
  if (!error) return;
  if (error.code === "42501") throw new HttpError(403, "Only the verified Baksa operator can do this.");
  if (error.code === "22023") throw new HttpError(400, "Choose one of the listed categories.");
  if (error.code === "P0001" && error.message) throw new HttpError(409, error.message);
  if (["PGRST202", "42883"].includes(error.code ?? "")) throw new HttpError(503, "Run script 017 (maker directory) in Supabase first.");
  throw new HttpError(502, fallback);
}

router.get("/admin/makers/directory", async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const result = await db.rpc("baksa_admin_maker_directory");
  dbError(result.error, "Makers could not be loaded.");
  res.json(GetAdminMakerDirectoryResponse.parse({ makers: result.data ?? [] }));
});

router.patch("/admin/makers/:id/listing", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = SetAdminMakerListingParams.safeParse(req.params);
  const body = SetAdminMakerListingBody.safeParse(req.body);
  if (!params.success || !body.success) throw new HttpError(400, "Choose a category, and whether this maker is in the spotlight.");
  const v = body.data;
  const result = await db.rpc("baksa_admin_set_maker_listing", {
    _maker: params.data.id, _category: v.category ?? null, _spotlight: v.spotlight, _sponsored: v.spotlight && v.sponsored,
  });
  dbError(result.error, "The maker could not be updated. Nothing was changed.");
  res.json(SetAdminMakerListingResponse.parse({ id: params.data.id,
    message: v.spotlight ? (v.sponsored ? "Saved. In the spotlight, labelled Sponsored." : "Saved. In the spotlight on the Makers page.") : "Saved." }));
});

// Live or hidden, Verified badge, GST and state (script 030).
router.patch("/admin/makers/:id/controls", writes, async (req, res): Promise<void> => {
  const { db } = await admin(req);
  const params = SetAdminMakerListingParams.safeParse(req.params);
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (!params.success || typeof b.published !== "boolean" || typeof b.trusted !== "boolean" || typeof b.gstRegistered !== "boolean") {
    throw new HttpError(400, "Choose whether the shop is live, verified and GST-registered.");
  }
  const result = await db.rpc("baksa_admin_update_maker", { _maker: params.data.id, _published: b.published, _trusted: b.trusted,
    _gst_registered: b.gstRegistered, _gstin: typeof b.gstin === "string" ? b.gstin.slice(0, 20) : "", _state: typeof b.state === "string" ? b.state.slice(0, 60) : "", _brand: typeof b.brand === "string" ? b.brand.slice(0, 80) : "" });
  if (["PGRST202", "42883"].includes(result.error?.code ?? "")) throw new HttpError(503, "Run script 030 (maker controls) in Supabase first.");
  if (result.error?.code === "P0001" && result.error.message) throw new HttpError(400, result.error.message);
  dbError(result.error, "The maker could not be updated. Nothing was changed.");
  res.json({ id: params.data.id, message: b.published ? "Saved. The shop is live." : "Saved. The shop is hidden from customers." });
});

export default router;
