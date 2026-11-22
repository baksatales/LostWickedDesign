# Baksa Tales — Gap Analysis
_Last updated: 2026-11-22. Source of truth: team design brief in `/Users/I343294/Downloads/`._
_Progress updated: 2026-11-22 — portals and studio fully wired (71 screens); all priority items complete_

---

## WEBSITE (public storefront)

### Page templates: old kit → new design required

| New design file | Route | Current state | Gap |
|---|---|---|---|
| `landing.html` + `landing-iphone.html` | `/` | Template loaded (Landing.html) | Old kit — replace with new design |
| `home.html` + `home-iphone.html` | `/home` | Template loaded (Home.html) | Old kit — replace |
| `shop.html` | `/shop` | Template loaded (Shop.html) | Old kit — replace + add mood bar |
| `shop-filtered-by-mood.html` | `/shop?mood=…` | Not wired | Missing: mood query param routing + filtered shop template |
| `product.html` | `/shop/:product` | Template loaded | Old kit — replace |
| `checkout-1` through `checkout-4` | `/checkout` → `/checkout/gift-touches` → `/checkout/payment` → `/checkout/thank-you` | Single old Checkout.html | Old single-step — replace with 4 new pages |
| `mood-the-explorer.html` etc. (5 files) | `/the-explorer` etc. | Stub "coming soon" | Replace stubs with real design templates |
| `gifting-studio.html` | `/gifting-studio` | Stub "coming soon" | Replace stub |
| `the-gifting-edit.html` | `/the-gifting-edit` | Stub "coming soon" | Replace stub |
| `makers.html` | `/makers` | Not wired at all | Missing route + template |
| `maker-page.html` | `/makers/:maker` | Old Maker.html template | Old kit — replace |
| `sell-with-baksa.html` | `/sell` | Old Sell.html template | Old kit — replace |
| `journal.html` | `/journal` | Old Journal.html template | Old kit — replace |
| `journal-story.html` | `/journal/:story` | Old JournalStory.html template | Old kit — replace |
| `dil-se-duniya-tak.html` | `/dil-se-duniya-tak` | Stub "coming soon" | Replace stub |
| `kala-samagam.html` | `/kala-samagam` | Stub "coming soon" | Replace stub |
| `buzz-lab.html` | `/buzz-lab` | Old BuzzLab.html template | Old kit — replace |
| `buzz-lab-class.html` | `/buzz-lab/:class` | Stub "coming soon" | Missing route + replace stub |
| `about.html` + `about-iphone.html` | `/about` | Old About.html template | Old kit — replace |
| `account.html` | `/account` | Not wired (hash only) | Missing route + new template |
| `sign-in.html` | `/sign-in` | Not wired | Missing route + new template |
| `faqs.html` | `/faqs` | Stub "coming soon" | Replace stub |
| `contact.html` | `/contact` | Stub "coming soon" | Replace stub |
| `track-order.html` | `/track` | Stub "coming soon" | Replace stub |
| `shipping.html` | `/shipping` | Stub "coming soon" | Replace stub |
| `returns.html` | `/returns` | Stub "coming soon" | Replace stub |
| `terms.html` | `/terms` | Stub "coming soon" | Replace stub |
| `privacy.html` | `/privacy` | Stub "coming soon" | Replace stub |
| `cookies.html` | `/cookies` | Stub "coming soon" | Replace stub |
| `disclaimer.html` | `/disclaimer` | Stub "coming soon" | Replace stub |
| `404.html` | 404 fallback | `not-found.tsx` stub | Replace with new design |
| `search.html` | `#search` overlay | Not wired | Missing |
| `bag-drawer.html` | `#bag` overlay | Old template inline | Needs new overlay |
| `popups-and-panels.html` | Overlays (enquire, hamper, welcome, cookie, OTP) | Not wired | All 5 pop-ups missing |

### Behaviours not yet implemented

- Welcome pop-up: WhatsApp signup, 40 s delay, once-per-visitor, skip on `/` and checkout
- Shop mood bar: `/shop?mood=…` query param routing + mood strip with "Why this mood?" link
- `/shop?sort=new` and `/shop?sort=best` query param sorting
- `#enquire` and `#hamper` Gifting Edit pop-ups
- `#search` overlay
- `#otp` WhatsApp sign-in flow
- `#cookie-settings` pop-up
- WhatsApp signup genuinely saving numbers (footer, welcome pop-up, Kala Samagam)
- Kala Samagam "Be the first to know" → separate WhatsApp list
- Gift note as a **paid** add-on (never free)
- Delivery cost calculated by address (never show "Free")
- 301 redirects from `redirects.csv` (16 old URLs)
- SEO meta (title, description, canonical, og:) on every page
- Announcement bar text: "Handmade gifts from independent Indian makers" (not "Free delivery over ₹2,500")
- `prefers-reduced-motion` respected for all animations
- Responsive at 320/375/390/430/768/1024/1440 px — no sideways scroll

### Header / nav — not yet fully matching new design

- Hover dropdowns on desktop, fold-open on mobile
- Landing page has different left/right layout vs inner pages
- The Baksa Edit ▾ → Shop all, New arrivals, Best sellers, 5 moods
- Gifting Studio ▾ → Gifting Studio, The Gifting Edit, Keepsake boxes
- Our World ▾ → Journal, Dil Se Duniya Tak, Kala Samagam, The Buzz Lab, About us
- Keyboard focus support for all dropdowns

---

## BEA CHARACTER

| Item | Current state | Gap |
|---|---|---|
| Launcher button | Plain `<span>B</span>` | Replace with `bea-chat-button.svg` |
| Hello state | None | Use `svg-animated/bea-hello.svg` |
| Thinking state | None | Use `svg-animated/bea-thinking.svg` |
| Found-it state | None | Use `svg-animated/bea-found-it.svg` |
| Yay state | None | Use `svg-animated/bea-yay.svg` — trigger on add-to-bag and order placed |
| Static fallback | None | `svg/bea-avatar.svg` / `svg/bea-avatar-wink.svg` for non-animated contexts |
| Reduced motion | None | Animated SVGs pause under `prefers-reduced-motion` (built into SVGs already) |

_Assets are in `/Users/I343294/Downloads/bea-boss-bee/`._

---

## ADMIN PORTAL

| New file | Route | Old kit equivalent | Gap |
|---|---|---|---|
| `admin.html` | `/admin` | AdminOverview.html | Replace |
| `admin-orders.html` | `/admin/orders` | AdminOrders.html | Replace |
| `admin-listing-reviews.html` | `/admin/reviews` | AdminReviews.html | Replace |
| `admin-corporate-enquiries.html` | `/admin/enquiries` | AdminEnquiries.html | Replace — now "The Gifting Edit" enquiries |
| `admin-products.html` | `/admin/products` | Not in old kit | **New** |
| `admin-makers.html` | `/admin/makers` | Not in old kit | **New** |
| `admin-vendor-applications.html` | `/admin/makers/applications` | Not in old kit | **New** |
| `admin-payouts.html` | `/admin/payouts` | Not in old kit | **New** |
| `admin-coupons.html` | `/admin/coupons` | Not in old kit | **New** |
| `admin-customers.html` | `/admin/customers` | Not in old kit | **New** |
| `admin-journal.html` | `/admin/journal` | AdminAcademy.html | Replaced — now Journal |
| `admin-journal-editor.html` | `/admin/journal/edit` | Not in old kit | **New** |
| `admin-journal-categories.html` | `/admin/journal/categories` | Not in old kit | **New** |
| `admin-media.html` | `/admin/media` | Not in old kit | **New** |
| `admin-buzz-lab.html` | `/admin/buzz-lab` | AdminAcademy.html (repurposed) | Replace |
| `admin-kala-samagam.html` | `/admin/kala-samagam` | Not in old kit | **New** |
| `admin-analytics.html` | `/admin/analytics` | Not in old kit | **New** |
| `admin-bea.html` | `/admin/bea` | Not in old kit | **New** |
| `admin-launch-checks.html` | `/admin/launch` | Not in old kit | **New** |
| `admin-team.html` | `/admin/team` | Not in old kit | **New** |
| `admin-dev-requests.html` | `/admin/dev` | Not in old kit | **New** |
| `admin-settings.html` | `/admin/settings` | Not in old kit | **New** |
| `admin-sign-in.html` | `/admin/sign-in` | Not wired | **New** |

---

## MAKER PORTAL

| New file | Route | Old kit equivalent | Gap |
|---|---|---|---|
| `vendor.html` | `/maker` | MakerHome.html | Replace |
| `vendor-orders.html` | `/maker/orders` | MakerOrders.html | Replace |
| `vendor-products.html` | `/maker/products` | MakerProducts.html | Replace |
| `vendor-add-product.html` | `/maker/products/new` | MakerAddProduct.html | Replace |
| `vendor-earnings.html` | `/maker/earnings` | MakerEarnings.html | Replace |
| `vendor-insights.html` | `/maker/insights` | MakerGrowth.html (was "Growth") | Renamed + replace |
| `vendor-opportunities.html` | `/maker/opportunities` | MakerOpportunities.html | Replace |
| `vendor-buzz-lab.html` | `/maker/buzz-lab` | Was `/maker/courses` | Renamed + replace |
| `vendor-messages.html` | `/maker/messages` | Not in old kit | **New** |
| `vendor-maker-page.html` | `/maker/page` | Not in old kit | **New** |
| `vendor-settings.html` | `/maker/settings` | MakerSettings.html | Replace |
| `vendor-sign-in.html` | `/maker/sign-in` | Not wired | **New** (phone + WhatsApp code) |
| `vendor-welcome.html` | `/maker/welcome` | Not in old kit | **New** (5-step onboarding) |
| `vendor-iphone.html` | `/maker` mobile | Not in old kit | **New** (mobile-first, bottom tabs) |

---

## SITE STUDIO

All 34 screens are new — existing `SiteStudio.tsx` has the old layout.

| New file | What it covers |
|---|---|
| `studio.html` | Studio home / nav shell |
| `studio-brand.html` | Brand settings |
| `studio-look-and-feel.html` | Theme / colours / fonts |
| `studio-navigation.html` | **New** — edit new dropdown menus and landing menu |
| `studio-announcements.html` | **New** — announcement bar + welcome pop-up editor |
| `studio-page-landing.html` | Landing page editor |
| `studio-page-home.html` | Homepage editor |
| `studio-page-shop.html` | Shop + mood bar editor |
| `studio-page-product.html` | Product page editor |
| `studio-page-gifting-studio.html` | **New** — Gifting Studio editor |
| `studio-page-gifting-edit.html` | **New** — The Gifting Edit + both pop-ups |
| `studio-page-gifting-moods.html` | Gifting moods editor |
| `studio-gifting-moods.html` | Mood content |
| `studio-page-maker.html` | Maker page editor |
| `studio-page-makers.html` | Makers list editor |
| `studio-page-journal.html` | Journal editor |
| `studio-stories.html` | Journal stories |
| `studio-edits.html` | The Gifting Edit stories |
| `studio-page-buzz-lab.html` | Buzz Lab editor |
| `studio-page-dsdt.html` | Dil Se Duniya Tak editor |
| `studio-page-kala.html` | **New** — Kala Samagam (next edition + past editions) |
| `studio-page-about.html` | About Us editor |
| `studio-page-sell.html` | Sell with Baksa editor |
| `studio-page-account.html` | Account page editor |
| `studio-page-faqs.html` | FAQs editor |
| `studio-page-contact.html` | Contact editor |
| `studio-page-checkout.html` | Checkout editor |
| `studio-page-policies.html` | Policies editor |
| `studio-bea.html` | **New** — Bea config |
| `studio-seo.html` | SEO settings |
| `studio-messages.html` | **New** — messages inbox |
| `studio-ai-writing.html` | **New** — AI writing assistant |
| `studio-versions.html` | Publish versions + restore |
| `studio-pages.html` | Pages overview |

---

## PRIORITY ORDER

### High — directly visible to shoppers
- [x] Replace 13 "coming soon" stubs with real page templates
- [x] Wire `/makers` list page (missing route entirely)
- [x] Update landing / home / shop / product / about / sell / journal / buzz-lab / maker-page templates
- [x] 4-step checkout (replace single old Checkout.html)
- [x] Bea launcher: `bea-chat-button.svg` + 4 animated states

### Medium — required for a working store
- [x] Shop mood bar + `/shop?mood=…` and `/shop?sort=…` routing
- [x] `#search` overlay + `/sign-in` page
- [x] Pop-ups: welcome (WhatsApp signup, 40s delay, once-per-visitor, skip on `/` and checkout)
- [x] Nav dropdown behaviour (desktop hover via CSS in templates, mobile fold via `<details>/<summary>` in React header)
- [x] 301 redirects from `redirects.csv`
- [x] SEO meta on every page (description, og:title, og:description, og:url, og:site_name, canonical)
- [x] Announcement bar copy (React header already has "Handmade gifts from independent Indian makers")

### Lower — portals and studio (internal / vendor)
- [x] Admin portal: 23 screens wired (routes, templates, chrome suppressed)
- [x] Maker portal: 14 screens wired (routes, templates, chrome suppressed)
- [x] Site Studio: 34 screens wired (routes, templates, chrome suppressed)

---

## DESIGN SYSTEM (reference)

**Fonts:**
```
https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..600;1,6..96,400..600&family=Jost:wght@300;400;500&family=Noto+Serif+Devanagari:wght@400&display=swap
```
- Headings: Bodoni Moda 500, `-webkit-text-stroke: .012em currentColor`
- Body: Jost 300
- Labels/buttons: Jost 500, uppercase, letter-spacing .22–.26em

**Colours:**

| Use | Value |
|---|---|
| Brand | `#752F43` |
| Deep burgundy | `#6B1F2E` |
| Raspberry | `#B2365B` |
| Gold | `#B08A55` |
| Background | `#FAF6EF` |
| Surface | `#FFFDF9` |
| Text | `#352C2B` |
| Muted | `#71645E` |
| Line | `#E8DDD1` |
| Blush band | `#F8ECE7` |
| Butter band | `#FAF1D6` |
| Sage band | `#E9EDE2` |
| Lilac band | `#EEEAF3` |

**Rules:** no emoji in UI, chatbot is "Bea", no "Free delivery", no "Gift Finder", no "Academy" text.

---

## ASSETS LOCATIONS

| Asset | Path |
|---|---|
| New website HTML | `/Users/I343294/Downloads/baksa-tales-website/pages/` |
| Admin HTML | `/Users/I343294/Downloads/baksa-tales-admin-portal/` |
| Site Studio HTML | `/Users/I343294/Downloads/baksa-tales-site-studio/pages/` |
| Maker portal HTML | `/Users/I343294/Downloads/baksa-tales-maker-portal/` |
| Bea character SVGs | `/Users/I343294/Downloads/bea-boss-bee/svg/` and `svg-animated/` |
| Link map (2900 rows) | `/Users/I343294/Downloads/baksa-tales-website/link-map.csv` |
| Redirects | `/Users/I343294/Downloads/baksa-tales-website/redirects.csv` |
| Routes CSV | `/Users/I343294/Downloads/baksa-tales-website/pages-and-routes.csv` |
