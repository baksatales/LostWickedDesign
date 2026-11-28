# Maker Portal Roadmap — Parity with Admin Portal Work

This document records every issue to fix in the maker portal, in the same order we fixed the admin portal:
1. Navigation wiring (sidebar + content hrefs)
2. Dummy-data removal + live Supabase data
3. Tabs and filters
4. Stat tiles
5. Top-bar "Add product" button
6. Action buttons inside page content
7. Missing hydrate functions

Work happens in three files:
- `src/demo/pages/maker.ts` — hydrate functions
- `src/demo/chrome.ts` — MAKER_HREF_MAP (does not exist yet)
- `src/demo/ApprovedApp.tsx` — route registration + Supabase param wiring

---

## 1. Navigation — MAKER_HREF_MAP (chrome.ts)

**Problem:** Every maker template sidebar uses `vendor-*.html` hrefs. The admin portal has `ADMIN_HREF_MAP`; the maker portal has nothing. Clicking any sidebar link navigates to a 404.

**Fix:** In `chrome.ts`, inside the `if (kind === 'maker' && nav)` block (create it; it doesn't exist), add:

```typescript
if (kind === 'maker' && nav) {
  const MAKER_HREF_MAP: Record<string, string> = {
    'vendor.html':              '/maker',
    'vendor-orders.html':       '/maker/orders',
    'vendor-products.html':     '/maker/products',
    'vendor-add-product.html':  '/maker/products/new',
    'vendor-maker-page.html':   '/maker/page',
    'vendor-earnings.html':     '/maker/earnings',
    'vendor-insights.html':     '/maker/insights',
    'vendor-opportunities.html':'/maker/opportunities',
    'vendor-buzz-lab.html':     '/maker/buzz-lab',
    'vendor-settings.html':     '/maker/settings',
  };
  $$<HTMLAnchorElement>(nav, 'a').forEach(a => {
    const rawHref = a.getAttribute('href') ?? '';
    const route = MAKER_HREF_MAP[rawHref];
    if (route) {
      a.setAttribute('href', routeHref(route));
      a.setAttribute('data-route', route);
    }
  });
}
```

Place this block immediately after the existing `if (kind === 'admin' && nav)` block (around line 145).

There are also `vendor-*.html` hrefs inside page *content* (not just the sidebar). Those need the same map applied to the entire root, not just nav. Add a second pass after the sidebar block:

```typescript
// Fix vendor-*.html hrefs anywhere on the page (content buttons, cards, etc.)
$$<HTMLAnchorElement>(root, 'a').forEach(a => {
  const rawHref = a.getAttribute('href') ?? '';
  const route = MAKER_HREF_MAP[rawHref];
  if (route) {
    a.setAttribute('href', routeHref(route));
    a.setAttribute('data-route', route);
  }
});
```

**All `vendor-*.html` values that appear in maker templates:**
| Template href | SPA route |
|---|---|
| `vendor.html` | `/maker` |
| `vendor-orders.html` | `/maker/orders` |
| `vendor-products.html` | `/maker/products` |
| `vendor-add-product.html` | `/maker/products/new` |
| `vendor-maker-page.html` | `/maker/page` |
| `vendor-earnings.html` | `/maker/earnings` |
| `vendor-insights.html` | `/maker/insights` |
| `vendor-opportunities.html` | `/maker/opportunities` |
| `vendor-buzz-lab.html` | `/maker/buzz-lab` |
| `vendor-settings.html` | `/maker/settings` |

**Also wire in chrome.ts:** The top bar "See my page" link already has `data-route="/maker"` and `href="#"` — it is already correct. The Messages link in the sidebar and in the `.help` footer also already have `data-route="/maker/messages"` — also correct. No change needed for those.

---

## 2. Routes without hydrate functions (ApprovedApp.tsx)

**Current state** — these routes have no hydrate callback at all:

| Route | Template | Status |
|---|---|---|
| `/maker/insights` | `MakerInsights` | No hydrate |
| `/maker/buzz-lab` | `MakerBuzzLab` | No hydrate |
| `/maker/messages` | `MakerMessages` | No hydrate |
| `/maker/page` | `MakerPageEditor` | No hydrate |
| `/maker/sign-in` | `MakerSignIn` | No hydrate (intentional — it's a form) |
| `/maker/welcome` | `MakerWelcome` | No hydrate (intentional — it's a landing) |
| `/maker/mobile` | `MakerMobile` | No hydrate |

**Required new hydrate functions to create in `maker.ts`:**

### `hydrateMakerInsights(ctx: Ctx)`
- Zero all `.card.stat` tiles (`.n` → `—`)
- Hide `.sample` badge
- If Supabase available: load insights data (product views, conversion, repeat buyers)
- Tabs: `All time / This month / Last 3 months` — wire tab switching
- "Add product" top-bar button: navigate to `/maker/products/new`

### `hydrateMakerBuzzLab(ctx: Ctx)`
- Hide `.sample` badge
- Zero enrollment count pills
- Wire "Save a seat" / "Register" buttons inside session cards to navigate to `/maker/messages` with a prefill param (or show inline confirmation)
- "Add product" top-bar button: navigate to `/maker/products/new`

### `hydrateMakerMessages(ctx: Ctx)`
- Hide `.sample` badge
- Clear any hardcoded message previews if no Supabase session
- "Add product" top-bar button: navigate to `/maker/products/new`

### `hydrateMakerPageEditor(ctx: Ctx, supabaseUrl = '', anonKey = '')`
- Hide `.sample` badge
- If Supabase available: load maker's existing page data (story, photos, tags)
- Wire the save/publish button to PATCH `maker_pages` table
- "Add product" top-bar button: navigate to `/maker/products/new`

**Register them in `ApprovedApp.tsx`:**

```typescript
// Add to the import line:
import { ..., hydrateMakerInsights, hydrateMakerBuzzLab, hydrateMakerMessages, hydrateMakerPageEditor } from './pages/maker';

// Update the route entries:
'/maker/insights':  { tpl: 'MakerInsights',   kind: 'maker', hydrate: hydrateMakerInsights },
'/maker/buzz-lab':  { tpl: 'MakerBuzzLab',    kind: 'maker', hydrate: hydrateMakerBuzzLab },
'/maker/messages':  { tpl: 'MakerMessages',   kind: 'maker', hydrate: hydrateMakerMessages },
'/maker/page':      { tpl: 'MakerPageEditor', kind: 'maker', hydrate: (ctx) => hydrateMakerPageEditor(ctx, rt?.supabaseUrl ?? '', rt?.supabaseAnonKey ?? '') },
```

---

## 3. Routes that have hydrate but are missing Supabase params (ApprovedApp.tsx)

The special-case block in `ApprovedApp.tsx` around line 621 passes `supabaseUrl`/`anonKey` only to:
`MakerProducts`, `MakerAddProduct`, `MakerHome`, `MakerOrders`, `MakerSettings`

These hydrate functions accept `(ctx, supabaseUrl, anonKey)` but are **not** in the special-case block, so they always get empty strings:

| Function | Needs live data |
|---|---|
| `hydrateMakerEarnings` | No — currently has no Supabase queries yet |
| `hydrateMakerGrowth` | No — currently has no Supabase queries yet |
| `hydrateMakerOpportunities` | No — currently has no Supabase queries yet |

Action: add `supabaseUrl`/`anonKey` params to `hydrateMakerEarnings`, `hydrateMakerGrowth`, `hydrateMakerOpportunities` signatures when you add live queries to them, then add them to the `isSupabasePortal` block.

The `isSupabasePortal` check in `ApprovedApp.tsx` controls this:
```typescript
const isSupabasePortal = ['AdminOrders', 'MakerProducts', 'MakerAddProduct', 'MakerHome', 'MakerOrders', 'MakerSettings'].includes(route.tpl ?? '');
```
Add `'MakerEarnings'`, `'MakerGrowth'`, `'MakerOpportunities'`, `'MakerInsights'`, `'MakerPageEditor'` to this list when their hydrate functions are ready to accept Supabase params.

---

## 4. Dummy data to clear — per page

All maker pages should call `clearDemoMakerData()` and `clearSidebarBadges(root)` at the top of their hydrate function. Currently only `hydrateMakerHome`, `hydrateMakerOrders`, and `hydrateMakerProducts` do this.

Add these two calls to the top of every new hydrate function and to any existing ones that are missing them:

```typescript
clearDemoMakerData();     // removes Tathaastu's pre-seeded demo orders/products from the store
clearSidebarBadges(root); // zeros the orange badge counts in the sidebar (Orders: 3, etc.)
```

**Per-page dummy data inventory:**

### `/maker` (Home)
- Already handled: `clearDemoMakerData()` + `clearSidebarBadges()` + stat zeroing + "Needs you today" section clearing
- Hardcoded next-payout card (`₹53,867`) — zero out or hide when no live data
- Shop strength bar (3 of 5) — zero/reset when no live data
- Upcoming Kala Samāgam / Buzz Lab cards — these are editorial, keep them but replace `[date]`, `[venue]`, `[time]` placeholders with real data from Supabase `events` table or leave them hidden until data exists

### `/maker/orders`
- Already handled: `clearDemoMakerData()` + `clearSidebarBadges()`
- Five hardcoded order cards (Large Teapot Bouquet, Bouquet with a Message, etc.) — hidden when live Supabase orders load, shown as empty-state otherwise
- Right-panel order detail card — clear or hide when no order selected
- Tab counts (To do: 3, On the way: 1, etc.) — zero them on load, populate from live data

### `/maker/products`
- Already handled: `clearDemoMakerData()` + `clearSidebarBadges()`
- Hardcoded product rows in the table — replaced by live Supabase query in `hydrateMakerProducts`

### `/maker/products/new` (Add Product)
- Already handled: form is functional, Supabase write works
- No persistent dummy data to clear

### `/maker/earnings`
- Stat tiles: `₹62,300`, `₹1.2L`, `₹53,867` etc. — zero to `—` on hydrate
- Chart bars are SVG/visual, replace with 0-height bars or hide chart section
- Recent payouts table — clear rows, show "No payouts yet" empty state
- `.sample` badge — hide

### `/maker/growth`
- Stat tiles: views, conversions, repeat buyers — zero to `—`
- Chart section — hide or show empty
- `.sample` badge — hide
- Insight text paragraphs referencing dummy data — hide until live data

### `/maker/insights`
- Stat tiles — zero to `—`
- Charts/bars — empty
- `.sample` badge — hide

### `/maker/opportunities`
- Event/opportunity cards — these are editorial (Kala Samāgam stall, Buzz Lab sessions, editorial edits)
- Replace `[dates]`, `[venue]`, `[time]` placeholders with live data from Supabase `events` table
- Badge count on Opportunities sidebar link (shows `2`) — zero via `clearSidebarBadges()`
- "My courses" tab content — zero enrolled count

### `/maker/buzz-lab`
- Session cards with enrollment counts — zero or hide
- `.sample` badge — hide

### `/maker/messages`
- Hardcoded "Baksa team" message thread — hide when no real session
- `.sample` badge — hide

### `/maker/page` (Page Editor)
- Pre-filled story text, photos, tags for Tathaastu — clear when real user loads, load their actual data from Supabase
- `.sample` badge — hide

### `/maker/earnings`
- Same as above under earnings section

### `/maker/settings`
- Already handles Supabase: loads maker profile
- Hardcoded bank/UPI placeholder text — clear and populate from live data
- `.sample` badge — hide

---

## 5. Top-bar "Add product" button — per page

Every maker template has this in `header.top`:
```html
<a class="btn p s" href="vendor-add-product.html">Add product</a>
```

After the MAKER_HREF_MAP runs in chrome.ts, this will automatically get `href` and `data-route` pointing to `/maker/products/new`. That is correct for all pages.

**No page-level overrides needed** — unlike the admin portal where `+ New` needed page-specific behavior, the maker's "Add product" CTA should always go to `/maker/products/new`. The MAKER_HREF_MAP in chrome.ts handles this uniformly.

The only exception: on `/maker/products/new` itself, the button is redundant (you're already on the page). Hide it there:

```typescript
// In hydrateMakerAddProduct, after wireAdminButtons or at top:
$$<HTMLAnchorElement>(root, '.top a[href="/maker/products/new"], .top a[href="vendor-add-product.html"]')
  .forEach(a => { (a as HTMLElement).style.display = 'none'; });
```

---

## 6. Action buttons inside content — per page

Buttons with `href="#"` inside content that need to be wired up:

### `/maker/orders`
| Button text | Expected behavior |
|---|---|
| "Pack it" | Show inline packing step panel / mark order status = packed |
| "Add courier" | Show inline courier entry form (tracking number + carrier select) |
| "Mark as packed" | PATCH order status to `packed` in Supabase |
| "Print slip" | `window.print()` or open a print-formatted view |
| "Book pickup" | Navigate to courier booking (external link or inline form) |
| "Pickup address" | Show/edit maker's dispatch address inline |

### `/maker/products`
| Button text | Expected behavior |
|---|---|
| "Edit" (per product row) | Navigate to `/maker/products/new?draftId=<id>` — already wired in `hydrateMakerProducts` |
| "Add product" (empty state CTA) | Navigate to `/maker/products/new` — already wired |

### `/maker/home`
| Button text | Expected behavior |
|---|---|
| "Pack it" (attention row) | Navigate to `/maker/orders` |
| "Add tracking" | Navigate to `/maker/orders` |
| "See brief" | Navigate to `/maker/opportunities` |
| "Update stock" | Navigate to `/maker/products` |
| "See how it adds up →" | Navigate to `/maker/earnings` |
| "Stall details" | Navigate to `/maker/opportunities` |
| "Save a seat" | Navigate to `/maker/buzz-lab` |
| "Suggest products" | Navigate to `/maker/opportunities` |

### `/maker/earnings`
| Button text | Expected behavior |
|---|---|
| "Download CSV" or similar | Generate CSV from payout data |
| "Add bank account" / "Change UPI" | Navigate to `/maker/settings#payment` |

### `/maker/growth`
| Button text | Expected behavior |
|---|---|
| Any "Add product" CTA inside content | Navigate to `/maker/products/new` |

### `/maker/page` (Page Editor)
| Button text | Expected behavior |
|---|---|
| "Save changes" / "Publish" | PATCH `maker_pages` table in Supabase |
| "Preview" | Navigate to `/makers/<slug>` in a new tab |
| Photo upload buttons | File picker + Supabase Storage upload |

### `/maker/settings`
| Button text | Expected behavior |
|---|---|
| "Save" (profile form) | PATCH `makers` table |
| "Save" (bank/UPI form) | PATCH `maker_payment_details` table |
| "Change password" | Trigger Supabase `auth.updateUser` |

---

## 7. Tabs and filters — per page

### `/maker/orders` — `.tabs` row
Tabs: `To do | On the way | Delivered | Returns | Corporate`

**Current state:** Tabs render but do nothing. Order cards are always visible.

**Fix in `hydrateMakerOrders`:** Wire tab clicks to filter the order list. Each tab click should:
1. Mark clicked tab `.on`, remove from others
2. Filter visible order cards by their status
3. Update the count `<span>` inside each tab

Pattern (already used in admin for orders/reviews):
```typescript
const tabs = $$<HTMLAnchorElement>(root, '.tabs a');
tabs.forEach(tab => {
  on(ctx, tab, 'click', e => {
    e.preventDefault();
    tabs.forEach(t => t.classList.remove('on'));
    tab.classList.add('on');
    const label = norm(tab.firstChild?.textContent ?? '');
    // filter order cards based on label vs order status
  });
});
```

### `/maker/insights` — time range tabs
Tabs: `All time | This month | Last 3 months`

Wire to re-query or re-filter the displayed data.

### `/maker/opportunities` — tabs
Tabs: `Events | Community | Editorial | My courses`

Wire to show/hide the relevant section of opportunity cards.

### `/maker/buzz-lab` — tabs (if present)
Wire to filter session type (live class / recorded / upcoming).

---

## 8. Stat tiles — per page

Pattern used in admin and already used in `hydrateMakerHome`:
```typescript
$$(root, '.card.stat').forEach(card => {
  const n = $(card as HTMLElement, '.n');
  if (n) n.textContent = '—';
  const d = $(card as HTMLElement, '.d');
  if (d) d.textContent = '';
});
```

Apply this in every hydrate function at the top, before any async data loads. This ensures real users never see Tathaastu's numbers even for a flash.

Pages with `.card.stat` tiles:
- `/maker` — 4 tiles (Sales, Orders, Views, On-time dispatch)
- `/maker/earnings` — multiple payout/revenue tiles
- `/maker/growth` — views / conversions / repeat buyers
- `/maker/insights` — same set as growth

---

## 9. Sample-data badge hiding — per page

Every maker template has `<span class="sample">Sample data</span>` in the page header. The `clearDemoMakerData()` function already hides these (line ~57 in maker.ts):
```typescript
$$(root, '.sample').forEach(el => { (el as HTMLElement).style.display = 'none'; });
```

This runs for pages that call `clearDemoMakerData()`. For pages that don't yet call it, add it explicitly.

---

## 10. Implementation order (suggested)

Do these in this sequence to avoid regressions:

1. **chrome.ts: MAKER_HREF_MAP** — fixes all navigation dead links in one shot; confirms every page loads
2. **ApprovedApp.tsx: add missing routes** — `/maker/insights`, `/maker/buzz-lab`, `/maker/messages`, `/maker/page` get hydrate callbacks
3. **maker.ts: new hydrate functions** — `hydrateMakerInsights`, `hydrateMakerBuzzLab`, `hydrateMakerMessages`, `hydrateMakerPageEditor` — minimal first: just clear dummy data + hide Add product on /products/new
4. **maker.ts: stat tile zeroing** — add `$$(root, '.card.stat')` zeroing to all existing hydrate functions that are missing it (`hydrateMakerEarnings`, `hydrateMakerGrowth`, `hydrateMakerOpportunities`)
5. **maker.ts: tab wiring** — orders tabs first (most user-visible), then insights, then others
6. **maker.ts: action buttons** — orders action buttons next (Pack it, Add courier), then home navigation buttons, then page editor save
7. **Supabase queries** — earnings live data, growth analytics, page editor read/write

---

## 11. Key file locations

| File | Lines to touch |
|---|---|
| `src/demo/chrome.ts` | ~145 — add `MAKER_HREF_MAP` block inside `if (kind === 'maker')` |
| `src/demo/ApprovedApp.tsx` | Line 12 (import) + lines 90-95 (route entries) + line 621 (`isSupabasePortal` list) |
| `src/demo/pages/maker.ts` | End of file — add new `hydrateMaker*` functions; top of existing functions — add stat zeroing |
| `src/demo/templates/Maker*.html` | Read-only reference; no changes needed |

---

## 12. What is already correct (do not touch)

- `hydrateChrome` already sets sidebar active state for maker
- `hydrateChrome` already personalizes the greeting and `.me` user chip
- `hydrateChrome` already wires sign-out for maker
- `hydrateMakerHome`, `hydrateMakerOrders`, `hydrateMakerProducts`, `hydrateMakerAddProduct` already call `clearDemoMakerData()` + `clearSidebarBadges()`
- `hydrateMakerProducts` already navigates to `/maker/products/new?draftId=` on row edit
- `hydrateMakerSettings` already has Supabase read/write for profile
- The Messages and Bea sidebar links already have `data-route` set directly in the HTML templates
- `ApprovedApp.tsx` already passes Supabase params to: `MakerHome`, `MakerOrders`, `MakerProducts`, `MakerAddProduct`, `MakerSettings`
