import { GetCatalogResponse } from "@workspace/api-zod";
import type { Product as DomainProduct, Maker as DomainMaker } from "./domain";

const image = (slug: string) => `/images/baksa/${slug}.webp`;
export const sampleMakers = [
  { id: "tathaastu", slug: "tathaastu", brand: "Tathaastu", craft: "Sculptural candle florals", tagline: "Small details. Lasting impressions.", story: "Discover the supplied collection of lotus-inspired candles, floral bouquets and decorative vessels. Product facts and dispatch estimates in this development catalogue await maker confirmation.", image: image("t-bluelotus") },
  { id: "mushhk", slug: "mushhk", brand: "Mushhk", craft: "Thoughtful everyday rituals", tagline: "A little space for yourself.", story: "Explore a collection of oils, room mists and gift sets. The supplied product photographs introduce the collection; ingredients, suitability and product claims must be confirmed by the maker.", image: image("mu-box") },
  { id: "svara", slug: "svara", brand: "Svara", craft: "Personal fragrance", tagline: "Find your own note.", story: "A fragrance collection presented through Sandhya, Ratri, Divya and Nimisha. This is a sample catalogue, not a statement of verified ingredients or therapeutic benefits.", image: image("sv-sandhya") },
  { id: "anirveda", slug: "anirveda", brand: "Anirveda", craft: "Bath and skincare gifts", tagline: "The beauty of a daily ritual.", story: "Bath and skincare products in illustrated packaging. Explore the supplied collection as a visual introduction; ingredients and usage information are awaiting maker confirmation.", image: image("an-range") },
];

// Source: uploaded 004_seed.sql. Stock/prices/lead times are explicitly sample data.
const seed = [
  ["t-bluelotus", "Blue Lotus Pond", "tathaastu", 240000, "Candles & home", "Soy wax, brass urli", 4, ["showstopper", "explorer"], ["diwali", "housewarming"], ["parent", "colleague"]],
  ["t-crimson", "Crimson Lotus Urli", "tathaastu", 180000, "Candles & home", "Soy wax, brass urli", 4, ["heart", "showstopper"], ["diwali", "wedding"], ["parent", "partner"]],
  ["t-marigold", "Marigold Urli", "tathaastu", 120000, "Candles & home", "Soy wax", 4, ["heart", "thoughtful"], ["diwali", "housewarming"], ["friend", "parent"]],
  ["t-teapot", "Large Teapot Bouquet", "tathaastu", 320000, "Candles & home", "Soy wax", 4, ["heart", "showstopper"], ["birthday", "housewarming"], ["parent", "friend"]],
  ["t-lotuspond", "Lotus Pond Candle Set", "tathaastu", 240000, "Candles & home", "Soy wax", 4, ["showstopper", "heart"], ["diwali", "housewarming"], ["parent", "partner"]],
  ["t-succulents", "Succulent Bowl", "tathaastu", 130000, "Candles & home", "Soy wax", 4, ["thoughtful", "explorer"], ["birthday", "housewarming"], ["friend", "colleague"]],
  ["mu-box", "The Mushhk Essential Box", "mushhk", 320000, "Rituals & care", "Gift collection — details to confirm", 2, ["heart", "thoughtful"], ["diwali", "thanks", "justbecause"], ["parent", "colleague", "partner"]],
  ["mu-dream", "Dream Haven Room Mist", "mushhk", 95000, "Rituals & care", "Ingredients awaiting confirmation", 2, ["soother"], ["housewarming", "justbecause"], ["friend", "colleague", "self"]],
  ["mu-toes", "Tranquil Toes Foot Soak", "mushhk", 65000, "Rituals & care", "Ingredients awaiting confirmation", 2, ["soother", "thoughtful"], ["thanks", "justbecause"], ["colleague", "parent"]],
  ["sv-sandhya", "Svara Sandhya", "svara", 180000, "Fragrance", "Ingredients awaiting confirmation", 2, ["thoughtful", "heart"], ["birthday", "thanks"], ["partner", "colleague"]],
  ["sv-divya", "Svara Divya", "svara", 180000, "Fragrance", "Ingredients awaiting confirmation", 2, ["showstopper", "heart"], ["wedding", "birthday"], ["partner", "friend"]],
  ["an-range", "The Anirveda Ritual Set", "anirveda", 350000, "Rituals & care", "Ingredients awaiting confirmation", 2, ["showstopper", "heart"], ["diwali", "wedding", "thanks"], ["parent", "colleague"]],
] as const;

export const sampleCatalog = GetCatalogResponse.parse({
  sample: true,
  makers: sampleMakers,
  products: seed.map(([slug, name, makerId, pricePaise, category, material, dispatchDays]) => ({
    id: slug, slug, name, makerId, pricePaise, category, material, dispatchDays,
    image: image(slug), stock: 6, sample: true, status: "live",
    description: `${name}, from ${sampleMakers.find(m => m.id === makerId)?.brand}. An introduction to the supplied collection. Prices, materials and dispatch times are development samples and must be confirmed before sale.`,
  })),
});

export const sampleDomainProducts: DomainProduct[] = seed.map(([slug, name, makerId, pricePaise, , , dispatchDays, feels, occasions, recipients]) => ({
  id: slug, makerId, name, pricePaise, dispatchDays, stock: 6, gstPct: 18,
  madeToOrder: false, status: "live", feels: [...feels], occasions: [...occasions], recipients: [...recipients],
}));
export const sampleDomainMakers = new Map<string, DomainMaker>(sampleMakers.map(m => [
  m.id, { id: m.id, brand: m.brand, gstRegistered: false, state: null, trusted: false, approvedCount: 0, published: true },
]));

/** "The Mushhk Co." → "the-mushhk-co": readable maker addresses (/makers/the-mushhk-co). */
export function makerSlug(brand: string): string {
  return brand.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
/** Holiday mode, while the break is on (India time). Script 026. */
function awayNow(row: Record<string, unknown>) {
  const from = typeof row.holiday_from === "string" ? row.holiday_from : "", until = typeof row.holiday_until === "string" ? row.holiday_until : "";
  if (!from || !until) return null;
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  if (today < from || today > until) return null;
  return { until, message: typeof row.holiday_message === "string" ? row.holiday_message : "", takeOrders: row.holiday_orders === true };
}
const CATEGORIES = new Set(["home", "textiles", "food", "wellness", "jewellery"]);
export function mapMaker(row: Record<string, unknown>, slug?: string) {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    id: String(row.id), slug: slug || makerSlug(String(row.brand)) || String(row.id), brand: String(row.brand),
    craft: text(row.craft), tagline: text(row.tagline),
    story: text(row.story) || text(row.bio), image: text(row.hero_image_url),
    // Optional public profile details (present once migration 017 and maker profiles exist).
    founder: text(row.display_name), city: text(row.city) || text(row.state), bio: text(row.bio),
    techniques: Array.isArray(row.techniques) ? row.techniques.filter((t): t is string => typeof t === "string") : [],
    instagram: text(row.instagram), oliveGreen: row.olive_green === true, verified: row.trusted === true,
    category: typeof row.category === "string" && CATEGORIES.has(row.category) ? row.category : null,
    spotlight: row.spotlight === true, sponsored: row.spotlight === true && row.spotlight_sponsored === true,
    startedYear: typeof row.started_year === "number" ? row.started_year : null,
    workshopImages: Array.isArray(row.workshop_images) ? row.workshop_images.filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u)).slice(0, 6) : [],
    away: awayNow(row),
  };
}
/** Unique, readable slugs for a list of makers; a clash keeps the brand plus a short id. */
export function mapMakers(rows: Record<string, unknown>[]) {
  const seen = new Map<string, number>();
  rows.forEach(r => { const s = makerSlug(String(r.brand)); seen.set(s, (seen.get(s) ?? 0) + 1); });
  return rows.map(r => {
    const base = makerSlug(String(r.brand));
    return mapMaker(r, !base ? String(r.id) : (seen.get(base) ?? 0) > 1 ? `${base}-${String(r.id).slice(0, 6)}` : base);
  });
}
export function mapProduct(row: Record<string, unknown>, sample = false) {
  const images = (Array.isArray(row.product_images) ? row.product_images : []) as { url: string; sort: number }[];
  const photo = [...images].sort((a, b) => a.sort - b.sort)[0];
  return {
    id: String(row.id), slug: String(row.slug || row.id), makerId: String(row.maker_id),
    name: String(row.name), pricePaise: Number(row.price_paise), image: photo?.url ?? "",
    images: [...images].sort((a, b) => a.sort - b.sort).map(i => i.url).filter(Boolean).slice(0, 8),
    ...(typeof row.technique === "string" ? { technique: row.technique } : {}),
    ...(typeof row.size === "string" ? { size: row.size } : {}),
    category: "Handmade", material: String(row.material ?? ""), description: String(row.story ?? ""),
    dispatchDays: Number(row.dispatch_days), stock: Number(row.stock), sample,
    status: String(row.status), reviewNote: String(row.review_note ?? ""),
    ...(row.made_to_order === undefined ? {} : { madeToOrder: Boolean(row.made_to_order) }),
    ...(Array.isArray(row.feels) ? { feels: (row.feels as unknown[]).map(String) } : {}),
    ...(Array.isArray(row.occasions) ? { occasions: (row.occasions as unknown[]).map(String) } : {}),
    ...(Array.isArray(row.recipients) ? { recipients: (row.recipients as unknown[]).map(String) } : {}),
  };
}
