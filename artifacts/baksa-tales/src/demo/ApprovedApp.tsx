import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent } from 'react';
import { useLocation, useSearch } from 'wouter';
import { createPortal } from 'react-dom';
import { type SupabaseClient } from '@supabase/supabase-js';
import { liveApi, sharedSupabase } from './live-api';
import { useGetRuntime, useGetSite, type SiteDocument } from '@workspace/api-client-react';
import { $$, type Ctx } from './dom';
import { type TemplateName, prepareTemplate, rawTemplate } from './templates';
import { hydrateChrome, setPortalUser } from './chrome';
import { bagCount, bagLines, bagTotals, formatINR, getState, imgUrl, isBagOpen, normalisePhone, setBagOpen, setBagQty, subscribe, subscribeBag, update } from './store';
import { hydrateAcademy, hydrateCorporate, hydrateFinder, hydrateMain, hydrateMakerStory, hydrateMakersDirectory, hydrateProduct, hydrateResults, hydrateSearch, hydrateShop, hydrateSell } from './pages/storefront';
import { hydrateCheckout } from './pages/checkout';
import { hydrateAdminSales } from './pages/admin-sales';
import { hydrateAdminMessages } from './pages/admin-messages';
import { hydrateAdminMakersLive } from './pages/admin-makers-live';
import { hydrateContactForm } from './pages/contact-form';
import { hydrateAdminOrdersLive } from './pages/admin-orders';
import { hydrateMakerOrdersLive } from './pages/maker-orders-live';
import { makerAccess, showMakerNotice, showMakerShop } from './maker-access';
import { wireMakerHeader } from './maker-header';
import { notePath } from './track';
import { hydrateMakerInsightsLive } from './pages/maker-insights-live';
import { hydrateMakerOpportunitiesLive } from './pages/maker-opportunities-live';
import { hydrateAdminOpportunities, opportunitiesNav } from './pages/admin-opportunities';
import { hydrateMakerBuzzLabLive } from './pages/maker-buzzlab-live';
import { hydrateMakerGrowthLive } from './pages/maker-growth-live';
import { hydrateAdminCourses } from './pages/admin-courses';
import { adminContentLive, adminContentNav } from './pages/admin-content-live';
import { hydrateStudioLive } from './pages/studio-live';
import { hydrateAccountLive } from './pages/account-live';
import { keepPhoneFit } from './mobile-fit';
import { hydrateMakerBundlesLive } from './pages/bundles-live';
import { liveSidebarCounts } from './sidebar-counts';
import { LOGO, swapLogo } from './brand-logo';
import { mountHeaderSearch } from './search-suggest';
import { startFireworks } from './footer-fireworks';
import { buzzLabPublicLive, giftingEditLive, giftingStudioLive, homeMakerLive, moodPicksLive, sellMakersLive } from './pages/public-live';
import { hydrateAdminOverviewLive } from './pages/admin-overview-live';
import { hydrateAdminProductsLive } from './pages/admin-products-live';
import { homeTalesLive, hydrateDsdtLive, hydrateEventsLive, hydrateJournalLive, hydrateJournalStoryLive } from './pages/editorial-live';
import { hydrateSellLive } from './pages/sell-live';
import { hydrateAdminApplicationsLive } from './pages/admin-applications-live';
import { hydrateMakerAddProductLive } from './pages/maker-add-product-live';
import { hydrateMakerProductsLive } from './pages/maker-products-live';
import { hydrateAdminReviewsLive } from './pages/admin-reviews-live';
import { hydrateMakerPageLive } from './pages/maker-page-live';
import { hydrateMakerSettingsLive } from './pages/maker-settings-live';
import { hydrateMakerEarningsLive } from './pages/maker-earnings-live';
import { hydrateMakerHomeLive } from './pages/maker-home-live';
import { hydrateMakerMessagesLive } from './pages/maker-messages-live';
import { hydrateAdminMakerMessages } from './pages/admin-maker-messages';
import { refreshProductCards, wireProductCardLinks } from './product-links';
import { whatsappUrl, wireContactLinks } from './contact';
import { hydrateTrackOrder } from './pages/track-order';
import { hydrateCheckoutGift, hydrateCheckoutPay, hydrateCheckoutThanks, hydrateCheckoutWhere } from './pages/checkout-steps';
import { hydrateMakerAddProduct, hydrateMakerBuzzLab, hydrateMakerEarnings, hydrateMakerGrowth, hydrateMakerHome, hydrateMakerInsights, hydrateMakerMessages, hydrateMakerOpportunities, hydrateMakerOrders, hydrateMakerPageEditor, hydrateMakerProducts, hydrateMakerSettings } from './pages/maker';
import { hydrateAdminAcademy, hydrateAdminBea, hydrateAdminCoupons, hydrateAdminCustomers, hydrateAdminDev, hydrateAdminEnquiries, hydrateAdminJournalCategories, hydrateAdminJournalEditor, hydrateAdminLaunch, hydrateAdminMakers, hydrateAdminMedia, hydrateAdminOrders, hydrateAdminOverview, hydrateAdminPayouts, hydrateAdminProducts, hydrateAdminReviews, hydrateAdminSettings, hydrateAdminTabs, hydrateAdminTeam, hydrateAdminVendorApplications } from './pages/admin';
import InformationDialog, { openDemoInformation } from './InformationDialog';
import StudioRoute from '../home-studio/StudioRoute';
import SampleNote from './SampleNote';
import { areOrdersOpen, initLiveMode, isLiveMode, isLiveSettled, isLiveUnreachable, subscribeLive } from './live';
import './orders-paused';
import { SampleBlog } from './SampleBlog';
import BaksaApp from '../pages/BaksaApp';
import { BeaWidget } from './BeaPopover';
import { CorporatePackagingGallery, ShopperAccountEntry } from './components';
// stub-pages no longer needed — all routes handled via templates
import { starterDocument } from '../pages/starter-document';

type Kind = 'store' | 'maker' | 'admin' | 'none';
interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

interface RouteDef { tpl: TemplateName; kind: Kind; hydrate?: (c: Ctx) => void; params?: Record<string, string> }

/** The private maker portal (/maker, /maker/...), not the public /makers pages. */
const isMakerPortal = (p: string) => p === '/maker' || p.startsWith('/maker/');

function resolve(path: string): RouteDef | null {
  const p = path.replace(/\/+$/, '') || '/';
  const fixed: Record<string, RouteDef> = {
    '/': { tpl: 'Landing', kind: 'none', hydrate: hydrateMain },
    '/home': { tpl: 'Home', kind: 'store', hydrate: hydrateMain },
    '/about': { tpl: 'About', kind: 'none' },
    '/shop': { tpl: 'Shop', kind: 'store', hydrate: hydrateShop },
    '/product': { tpl: 'Product', kind: 'store', hydrate: hydrateProduct, params: { slug: 'blue-lotus-pond' } },
    '/corporate': { tpl: 'Corporate', kind: 'store', hydrate: hydrateCorporate },
    '/sell': { tpl: 'Sell', kind: 'none' },
    '/buzz-lab': { tpl: 'BuzzLab', kind: 'none' },
    '/journal': { tpl: 'Journal', kind: 'none' },
    '/makers/tathaastu': { tpl: 'Maker', kind: 'store', hydrate: hydrateMakerStory },
    '/checkout': { tpl: 'Checkout1', kind: 'none' },
    '/checkout/gift-touches': { tpl: 'Checkout2', kind: 'none' },
    '/checkout/payment': { tpl: 'Checkout3', kind: 'none' },
    '/checkout/thank-you': { tpl: 'Checkout4', kind: 'none' },
    '/sign-in': { tpl: 'SignIn', kind: 'none' },
    '/search': { tpl: 'Search', kind: 'store', hydrate: hydrateSearch },
    '/bea': { tpl: 'Finder', kind: 'store', hydrate: hydrateFinder },
    '/finder': { tpl: 'Finder', kind: 'store', hydrate: hydrateFinder },
    '/results': { tpl: 'Results', kind: 'store', hydrate: hydrateResults },
    '/academy': { tpl: 'Academy', kind: 'store', hydrate: hydrateAcademy },
    '/maker': { tpl: 'MakerHome', kind: 'maker', hydrate: hydrateMakerHome },
    '/maker/orders': { tpl: 'MakerOrders', kind: 'maker', hydrate: hydrateMakerOrders },
    '/maker/products': { tpl: 'MakerProducts', kind: 'maker', hydrate: hydrateMakerProducts },
    '/maker/products/new': { tpl: 'MakerAddProduct', kind: 'maker', hydrate: hydrateMakerAddProduct },
    '/maker/earnings': { tpl: 'MakerEarnings', kind: 'maker', hydrate: hydrateMakerEarnings },
    '/maker/growth': { tpl: 'MakerBuzzLab', kind: 'maker', hydrate: hydrateMakerGrowth }, // drawn in the portal frame (live)
    '/maker/insights': { tpl: 'MakerInsights', kind: 'maker', hydrate: hydrateMakerInsights },
    '/maker/opportunities': { tpl: 'MakerOpportunities', kind: 'maker', hydrate: hydrateMakerOpportunities },
    '/maker/courses': { tpl: 'MakerOpportunities', kind: 'maker', hydrate: hydrateMakerOpportunities },
    '/maker/buzz-lab': { tpl: 'MakerBuzzLab', kind: 'maker', hydrate: hydrateMakerBuzzLab },
    '/maker/messages': { tpl: 'MakerMessages', kind: 'maker', hydrate: hydrateMakerMessages },
    '/maker/page': { tpl: 'MakerPageEditor', kind: 'maker', hydrate: hydrateMakerPageEditor },
    '/maker/settings': { tpl: 'MakerSettings', kind: 'maker', hydrate: hydrateMakerSettings },
    '/maker/bundles': { tpl: 'MakerProducts', kind: 'maker' }, // bundles (script 041, live only)
    '/maker/sign-in': { tpl: 'MakerSignIn', kind: 'maker' },
    '/maker/welcome': { tpl: 'MakerWelcome', kind: 'maker' },
    '/maker/mobile': { tpl: 'MakerMobile', kind: 'maker' },
    '/admin': { tpl: 'AdminOverview', kind: 'admin', hydrate: hydrateAdminOverview },
    '/admin/reviews': { tpl: 'AdminReviews', kind: 'admin', hydrate: hydrateAdminReviews },
    '/admin/orders': { tpl: 'AdminOrders', kind: 'admin', hydrate: hydrateAdminOrders },
    '/admin/enquiries': { tpl: 'AdminEnquiries', kind: 'admin', hydrate: hydrateAdminEnquiries },
    '/admin/academy': { tpl: 'AdminAcademy', kind: 'admin', hydrate: hydrateAdminAcademy },
    '/admin/products': { tpl: 'AdminProducts', kind: 'admin', hydrate: hydrateAdminProducts },
    '/admin/makers': { tpl: 'AdminMakers', kind: 'admin', hydrate: hydrateAdminMakers },
    '/admin/makers/applications': { tpl: 'AdminVendorApplications', kind: 'admin', hydrate: c => hydrateAdminVendorApplications(c) },
    '/admin/payouts': { tpl: 'AdminPayouts', kind: 'admin', hydrate: hydrateAdminPayouts },
    '/admin/coupons': { tpl: 'AdminCoupons', kind: 'admin', hydrate: c => hydrateAdminCoupons(c) },
    '/admin/customers': { tpl: 'AdminCustomers', kind: 'admin', hydrate: hydrateAdminCustomers },
    '/admin/journal': { tpl: 'AdminJournal', kind: 'admin', hydrate: hydrateAdminTabs },
    '/admin/journal/edit': { tpl: 'AdminJournalEditor', kind: 'admin', hydrate: hydrateAdminJournalEditor },
    '/admin/journal/categories': { tpl: 'AdminJournalCategories', kind: 'admin', hydrate: hydrateAdminJournalCategories },
    '/admin/media': { tpl: 'AdminMedia', kind: 'admin', hydrate: hydrateAdminMedia },
    '/admin/buzz-lab': { tpl: 'AdminLaunchChecks', kind: 'admin', hydrate: hydrateAdminCourses }, // courses on TagMango (script 033)
    '/admin/kala-samagam': { tpl: 'AdminKalaSamagam', kind: 'admin', hydrate: hydrateAdminTabs },
    '/admin/events': { tpl: 'AdminLaunchChecks', kind: 'admin' }, // Event Spaces (script 035, live only)
    '/admin/dsdt': { tpl: 'AdminLaunchChecks', kind: 'admin' }, // Dil Se Duniya Tak (script 035, live only)
    '/admin/analytics': { tpl: 'AdminAnalytics', kind: 'admin', hydrate: hydrateAdminTabs },
    '/admin/bea': { tpl: 'AdminBea', kind: 'admin', hydrate: hydrateAdminBea },
    '/admin/launch': { tpl: 'AdminLaunchChecks', kind: 'admin', hydrate: hydrateAdminLaunch },
    '/admin/bundles': { tpl: 'AdminLaunchChecks', kind: 'admin' }, // bundles (script 041, live only)
    '/admin/sales': { tpl: 'AdminLaunchChecks', kind: 'admin', hydrate: hydrateAdminSales },
    '/admin/messages': { tpl: 'AdminLaunchChecks', kind: 'admin', hydrate: hydrateAdminMessages },
    '/admin/messages/makers': { tpl: 'AdminLaunchChecks', kind: 'admin', hydrate: hydrateAdminMakerMessages },
    '/admin/opportunities': { tpl: 'AdminLaunchChecks', kind: 'admin', hydrate: hydrateAdminOpportunities },
    '/admin/team': { tpl: 'AdminTeam', kind: 'admin', hydrate: c => hydrateAdminTeam(c) },
    '/admin/dev': { tpl: 'AdminDevRequests', kind: 'admin', hydrate: hydrateAdminDev },
    '/admin/dev-requests': { tpl: 'AdminDevRequests', kind: 'admin', hydrate: hydrateAdminDev },
    '/admin/settings': { tpl: 'AdminSettings', kind: 'admin', hydrate: c => hydrateAdminSettings(c) },
    '/admin/sign-in': { tpl: 'AdminSignIn', kind: 'admin' },
    '/studio': { tpl: 'Studio', kind: 'none' },
    '/studio/brand': { tpl: 'StudioBrand', kind: 'none' },
    '/studio/look-and-feel': { tpl: 'StudioLookAndFeel', kind: 'none' },
    '/studio/navigation': { tpl: 'StudioNavigation', kind: 'none' },
    '/studio/announcements': { tpl: 'StudioAnnouncements', kind: 'none' },
    '/studio/page/landing': { tpl: 'StudioPageLanding', kind: 'none' },
    '/studio/page/home': { tpl: 'StudioPageHome', kind: 'none' },
    '/studio/page/shop': { tpl: 'StudioPageShop', kind: 'none' },
    '/studio/page/product': { tpl: 'StudioPageProduct', kind: 'none' },
    '/studio/page/gifting-studio': { tpl: 'StudioPageGiftingStudio', kind: 'none' },
    '/studio/page/gifting-edit': { tpl: 'StudioPageGiftingEdit', kind: 'none' },
    '/studio/page/gifting-moods': { tpl: 'StudioPageGiftingMoods', kind: 'none' },
    '/studio/gifting-moods': { tpl: 'StudioGiftingMoods', kind: 'none' },
    '/studio/page/maker': { tpl: 'StudioPageMaker', kind: 'none' },
    '/studio/page/makers': { tpl: 'StudioPageMakers', kind: 'none' },
    '/studio/page/journal': { tpl: 'StudioPageJournal', kind: 'none' },
    '/studio/stories': { tpl: 'StudioStories', kind: 'none' },
    '/studio/edits': { tpl: 'StudioEdits', kind: 'none' },
    '/studio/page/buzz-lab': { tpl: 'StudioPageBuzzLab', kind: 'none' },
    '/studio/page/dsdt': { tpl: 'StudioPageDsdt', kind: 'none' },
    '/studio/page/kala': { tpl: 'StudioPageKala', kind: 'none' },
    '/studio/page/about': { tpl: 'StudioPageAbout', kind: 'none' },
    '/studio/page/sell': { tpl: 'StudioPageSell', kind: 'none' },
    '/studio/page/account': { tpl: 'StudioPageAccount', kind: 'none' },
    '/studio/page/faqs': { tpl: 'StudioPageFaqs', kind: 'none' },
    '/studio/page/contact': { tpl: 'StudioPageContact', kind: 'none' },
    '/studio/page/checkout': { tpl: 'StudioPageCheckout', kind: 'none' },
    '/studio/page/policies': { tpl: 'StudioPagePolicies', kind: 'none' },
    '/studio/bea': { tpl: 'StudioBea', kind: 'none' },
    '/studio/seo': { tpl: 'StudioSeo', kind: 'none' },
    '/studio/messages': { tpl: 'StudioMessages', kind: 'none' },
    '/studio/ai-writing': { tpl: 'StudioAiWriting', kind: 'none' },
    '/studio/versions': { tpl: 'StudioVersions', kind: 'none' },
    '/studio/pages': { tpl: 'StudioPages', kind: 'none' },
    '/faqs': { tpl: 'Faqs', kind: 'none' },
    '/contact': { tpl: 'Contact', kind: 'none', hydrate: hydrateContactForm },
    '/track': { tpl: 'TrackOrder', kind: 'none', hydrate: hydrateTrackOrder },
    '/shipping': { tpl: 'Shipping', kind: 'none' },
    '/returns': { tpl: 'Returns', kind: 'none' },
    '/terms': { tpl: 'Terms', kind: 'none' },
    '/privacy': { tpl: 'Privacy', kind: 'none' },
    '/cookies': { tpl: 'Cookies', kind: 'none' },
    '/disclaimer': { tpl: 'Disclaimer', kind: 'none' },
    '/the-explorer': { tpl: 'MoodExplorer', kind: 'none' },
    '/the-heart-giver': { tpl: 'MoodHeartGiver', kind: 'none' },
    '/the-showstopper': { tpl: 'MoodShowstopper', kind: 'none' },
    '/the-soul-soother': { tpl: 'MoodSoulSoother', kind: 'none' },
    '/the-thoughtful-planner': { tpl: 'MoodThoughtfulPlanner', kind: 'none' },
    '/gifting-studio': { tpl: 'GiftingStudio', kind: 'none' },
    '/the-gifting-edit': { tpl: 'TheGiftingEdit', kind: 'none' },
    '/dil-se-duniya-tak': { tpl: 'DilSeDuniyaTak', kind: 'none' },
    '/kala-samagam': { tpl: 'KalaSamagam', kind: 'none' },
    '/events': { tpl: 'KalaSamagam', kind: 'none' },
    '/makers': { tpl: 'Makers', kind: 'store', hydrate: hydrateMakersDirectory },
    // Old wishlist address: the wishlist is the shop's saved view.
    '/wishlist': { tpl: 'Shop', kind: 'store', hydrate: c => { c.navigate('/shop?wishlist=1'); } },
    '/design': { tpl: 'index', kind: 'none' },
    '/design/header': { tpl: 'Header', kind: 'store' },
    '/design/footer': { tpl: 'Footer', kind: 'store' },
    '/design/maker-nav': { tpl: 'MakerNav', kind: 'maker' },
    '/design/admin-nav': { tpl: 'AdminNav', kind: 'admin' },
  };
  // Live mode: the working checkout (real accounts + Razorpay). The 4-step
  // Checkout1-4 designs remain static mock-ups in sample mode.
  if (p === '/checkout' || p.startsWith('/checkout/')) {
    // Live mode: the approved 4-step checkout design, working for real (roadmap 2.11).
    // Launch before payments: checkout says orders open soon (the bag is kept).
    if (isLiveMode() && !areOrdersOpen()) return { tpl: 'CheckoutLive', kind: 'none', hydrate: c => {
      c.root.innerHTML = `<section data-testid="checkout-paused" style="max-width: 640px; margin: 0 auto; padding: 120px 24px; text-align: center">
        <h1 style="margin: 0; font-family: 'Bodoni Moda', Didot, Georgia, serif; font-size: 44px; font-weight: 400">Orders open <em style="color: #752F43">very soon.</em></h1>
        <p style="margin: 18px 0 0; font-size: 17px; font-weight: 300; line-height: 1.7; color: #71645E">We’re welcoming our makers first. Save the pieces you love to your wishlist, and they’ll be waiting for you.</p>
        <a href="/shop" data-route="/shop" style="display: inline-block; margin-top: 28px; padding: 16px 30px; background: #752F43; color: #FAF6EF; font-size: 11.5px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; text-decoration: none">Keep browsing</a></section>`;
    } };
    if (isLiveMode()) {
      if (p === '/checkout') return { tpl: 'Checkout1', kind: 'none', hydrate: hydrateCheckoutWhere };
      if (p === '/checkout/gift-touches') return { tpl: 'Checkout2', kind: 'none', hydrate: hydrateCheckoutGift };
      if (p === '/checkout/payment') return { tpl: 'Checkout3', kind: 'none', hydrate: hydrateCheckoutPay };
      if (p === '/checkout/thank-you') return { tpl: 'Checkout4', kind: 'none', hydrate: hydrateCheckoutThanks };
      return { tpl: 'Checkout1', kind: 'none', hydrate: c => { c.navigate('/checkout'); } };
    }
    // The server didn't answer: say so (never show the sample mock-up as if it were checkout).
    if (isLiveSettled() && isLiveUnreachable()) return { tpl: 'CheckoutLive', kind: 'none', hydrate: c => {
      c.root.innerHTML = `<section data-testid="checkout-unreachable" style="max-width: 640px; margin: 0 auto; padding: 120px 32px; text-align: center">
        <h1 style="margin: 0; font-family: 'Bodoni Moda', Didot, Georgia, serif; font-size: 44px; font-weight: 400">We can’t reach Baksa Tales <em style="color: #752F43">right now.</em></h1>
        <p style="margin: 18px 0 0; font-size: 17px; font-weight: 300; line-height: 1.7; color: #71645E">Your bag is saved. Please try again in a minute.</p>
        <button type="button" data-testid="button-checkout-retry" style="margin-top: 28px; height: 50px; padding: 0 30px; border: 0; background: #752F43; color: #FAF6EF; font-size: 11.5px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; cursor: pointer">Try again</button></section>`;
      c.root.querySelector('button')?.addEventListener('click', () => window.location.reload());
    } };
    // Still checking for live mode: show nothing yet rather than the sample design.
    if (!isLiveSettled()) return { tpl: 'CheckoutLive', kind: 'none', hydrate: c => { c.root.style.visibility = 'hidden'; c.cleanups.push(() => { c.root.style.visibility = ''; }); } };
  }
  // Live mode: the shopper's account on the approved design (bugs #26, #27, #29, #31).
  if (isLiveMode() && (p === '/account' || p.startsWith('/account/'))) return { tpl: 'Account', kind: 'none', hydrate: hydrateAccountLive };
  if (fixed[p]) return fixed[p];
  const m = p.match(/^\/(?:product|shop)\/([^/]+)$/);
  if (m) return { tpl: 'Product', kind: 'store', hydrate: hydrateProduct, params: { slug: decodeURIComponent(m[1]) } };
  const mk = p.match(/^\/makers\/([^/]+)$/);
  if (mk) return { tpl: 'Maker', kind: 'store', hydrate: hydrateMakerStory, params: { slug: decodeURIComponent(mk[1]) } };
  const jl = p.match(/^\/journal\/([^/]+)$/);
  if (jl) return { tpl: 'JournalStory', kind: 'none', params: { slug: decodeURIComponent(jl[1]) } };
  const bl = p.match(/^\/buzz-lab\/([^/]+)$/);
  if (bl) return { tpl: 'BuzzLabClass', kind: 'none', params: { slug: decodeURIComponent(bl[1]) } };
  return null;
}

const HASH_MAP: Record<string, string> = {
  shop: '/shop', home: '/home', about: '/about', product: '/product/blue-lotus-pond',
  story: '/makers', maker: '/makers', account: '/account',
  wishlist: '/shop?wishlist=1', studio: '/maker', sell: '/sell', corporate: '/corporate',
  boxes: '/corporate', weddings: '/corporate', academy: '/academy', 'buzz-lab': '/buzz-lab',
  journal: '/journal', class: '/academy', brief: '/corporate#brief',
  finder: '/bea', bea: '/bea', results: '/results', checkout: '/checkout', 'sign-in': '/sign-in', search: '/search',
};

const STARTER_SITE_DOCUMENT = starterDocument();
const APP_BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

function siteImageUrl(path: string) {
  return /^https:\/\//i.test(path) ? path : `${APP_BASE}/${path.replace(/^\/+/, '')}`;
}

function readLocalSitePreview(): SiteDocument | null {
  try {
    const raw = localStorage.getItem('baksa-site-preview-draft');
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SiteDocument>;
    if (!value.brand || !value.theme || !Array.isArray(value.pages) || !Array.isArray(value.sections)) return null;
    const theme = value.theme;
    const colorKeys = ['background', 'surface', 'primary', 'secondary', 'accent', 'ink', 'muted'] as const;
    if (colorKeys.some(key => !/^#[0-9a-f]{6}$/i.test(String(theme[key] || '')))) return null;
    if (!['garamond', 'cormorant', 'georgia'].includes(theme.headingFont) ||
        !['garamond', 'inter', 'system', 'georgia'].includes(theme.bodyFont) ||
        !['compact', 'comfortable', 'generous'].includes(theme.spacing) ||
        !Number.isFinite(theme.radius) || theme.radius < 0 || theme.radius > 28) return null;
    const safeImage = (path: string) => !path || (/^\/images\/baksa\/(?!.*\.\.)[^\s]*$/i.test(path) || /^https:\/\//i.test(path));
    if (!safeImage(value.brand.logo) || !safeImage(value.brand.mark)) return null;
    if (!Array.isArray(value.footerLinks) || value.footerLinks.some(link =>
      !link || typeof link.label !== 'string' || !/^(\/|https:\/\/)/i.test(link.href) || link.href.startsWith('//'))) return null;
    return value as SiteDocument;
  } catch {
    return null;
  }
}

function siteFont(value: string, kind: 'heading' | 'body') {
  if (value === 'cormorant') return "'Bodoni Moda', Georgia, serif";
  if (value === 'georgia') return 'Georgia, serif';
  if (value === 'inter') return 'Inter, Arial, sans-serif';
  if (value === 'system') return 'system-ui, sans-serif';
  return kind === 'heading' ? "'Bodoni Moda', Georgia, serif" : "'Bodoni Moda', Georgia, serif";
}

function siteThemeStyle(document: SiteDocument, enabled: boolean): CSSProperties {
  if (!enabled) return {};
  const theme = document.theme;
  return {
    '--site-background': theme.background,
    '--site-surface': theme.surface,
    '--site-primary': theme.primary,
    '--site-secondary': theme.secondary,
    '--site-accent': theme.accent,
    '--site-ink': theme.ink,
    '--site-muted': theme.muted,
    '--site-heading-font': siteFont(theme.headingFont, 'heading'),
    '--site-body-font': siteFont(theme.bodyFont, 'body'),
    '--site-radius': `${theme.radius}px`,
    '--site-section-space': theme.spacing === 'compact' ? '48px' : theme.spacing === 'generous' ? '94px' : '72px',
  } as CSSProperties;
}

function siteThemeAttributes(document: SiteDocument, enabled: boolean) {
  return {
    'data-site-motion': enabled ? (document.theme.motion ? 'on' : 'off') : undefined,
    'data-site-ornament': enabled ? (document.theme.ornament ? 'on' : 'off') : undefined,
    'data-site-spacing': enabled ? document.theme.spacing : undefined,
  };
}

function styleTemplateWithDocument(html: string, document: SiteDocument) {
  const theme = document.theme;
  const colors = new Map<string, string>([
    ['#F6F3DF', theme.background], ['#FCF7EE', theme.background], ['#FBF4EA', theme.background],
    ['#FFFDF9', theme.surface], ['#FFFBF0', theme.surface], ['#FAF6EF', theme.surface], ['#FFFFFF', theme.surface],
    ['#752F43', theme.primary], ['#3E0F0B', theme.primary],
    ['#34514B', theme.secondary], ['#6B1F2E', theme.secondary], ['#2C4640', theme.secondary], ['#2C3A36', theme.secondary], ['#4E5B3A', theme.secondary],
    ['#B08A55', theme.accent], ['#752F43', theme.accent], ['#A9781F', theme.accent], ['#7A5517', theme.accent], ['#E14B49', theme.accent],
    ['#352C2B', theme.ink], ['#34251F', theme.ink], ['#3A2A24', theme.ink],
    ['#71645E', theme.muted], ['#746B5B', theme.muted],
    ['#E8DDD1', `color-mix(in srgb, ${theme.muted} 25%, ${theme.surface})`],
    ['#FAF6EF', theme.background],
    ['#ECE6CC', `color-mix(in srgb, ${theme.background} 60%, ${theme.surface})`],
    ['#F1F7F4', `color-mix(in srgb, ${theme.secondary} 10%, ${theme.surface})`],
    ['#F3F1E2', `color-mix(in srgb, ${theme.background} 50%, ${theme.surface})`],
    ['#F7D9CF', `color-mix(in srgb, ${theme.accent} 18%, ${theme.surface})`],
    ['#FBE3B2', `color-mix(in srgb, ${theme.accent} 20%, ${theme.surface})`],
    ['#D5E6DE', `color-mix(in srgb, ${theme.secondary} 18%, ${theme.surface})`],
    ['#E9DFF0', `color-mix(in srgb, ${theme.primary} 12%, ${theme.surface})`],
  ]);
  return html
    .replace(/#[0-9a-f]{6}/gi, color => colors.get(color.toUpperCase()) ?? color)
    .replace(/'Bodoni Moda', Georgia, serif/g, 'var(--site-body-font)')
    .replace(/Jost, Georgia, serif/g, 'var(--site-body-font)');
}

function sitePageId(path: string) {
  if (path === '/corporate') return 'corporate';
  if (path === '/academy') return 'academy';
  if (path === '/shop') return 'shop';
  if (path === '/makers/tathaastu') return 'makers';
  if (path === '/bea' || path === '/finder' || path === '/results') return 'gift-finder';
  if (path === '/checkout') return 'checkout';
  return '';
}

function applySiteCopy(root: HTMLElement, path: string, document: SiteDocument, enabled: boolean) {
  if (!enabled) return { title: '', description: '' };
  const id = sitePageId(path);
  const page = document.pages.find(item => item.id === id);
  const original = STARTER_SITE_DOCUMENT.pages.find(item => item.id === id);
  if (!page || !original) return { title: '', description: '' };

  const heading = root.querySelector('h1');
  if (heading && page.heading !== original.heading) heading.textContent = page.heading;
  if (heading && page.intro !== original.intro) {
    let next = heading.nextElementSibling ?? heading.parentElement?.nextElementSibling ?? null;
    while (next && next.tagName !== 'P') next = next.nextElementSibling;
    if (next) next.textContent = page.intro;
  }
  if (heading && path !== '/shop' && page.eyebrow !== original.eyebrow) {
    const previous = heading.previousElementSibling;
    if (previous?.tagName === 'P') previous.textContent = page.eyebrow;
  }
  const brandName = document.brand.name;
  const brand = root.querySelector('header a img')?.parentElement?.querySelector('span');
  if (brand && brandName !== STARTER_SITE_DOCUMENT.brand.name) brand.textContent = brandName;
  const mark = root.querySelector<HTMLImageElement>('header a img');
  if (mark && document.brand.mark && document.brand.mark !== STARTER_SITE_DOCUMENT.brand.mark) mark.src = siteImageUrl(document.brand.mark);
  const announcement = root.querySelector('header')?.previousElementSibling;
  if (announcement && document.brand.announcement !== STARTER_SITE_DOCUMENT.brand.announcement) {
    const firstText = announcement.querySelector('span');
    if (firstText) firstText.textContent = document.brand.announcement;
  }
  return {
    title: page.title !== original.title ? page.title : '',
    description: page.description !== original.description ? page.description : '',
  };
}

function footerGroupsFromDocument(document: SiteDocument) {
  const groups = [
    { title: 'Shop', match: (href: string) => ['/shop', '/gift-finder', '/makers', '/wishlist'].some(path => href.startsWith(path)) },
    { title: 'Gifting', match: (href: string) => href.startsWith('/corporate') },
    { title: 'For makers', match: (href: string) => ['/sell', '/maker', '/academy'].some(path => href.startsWith(path)) },
    { title: 'Your account', match: (href: string) => ['/account', '/sign-in'].some(path => href.startsWith(path)) },
  ];
  const used = new Set<number>();
  const result = groups.map(group => ({
    title: group.title,
    links: document.footerLinks.filter((link, index) => {
      if (used.has(index) || !group.match(link.href)) return false;
      used.add(index);
      return true;
    }),
  }));
  const more = document.footerLinks.filter((_, index) => !used.has(index));
  if (!document.footerLinks.some(link => link.label === 'Shipping and returns' || link.href === '/#returns')) {
    more.push({ label: 'Shipping and returns', href: '/#returns' });
  }
  if (more.length) result.push({ title: 'More', links: more });
  return result;
}

type SignInRole = 'buyer' | 'maker' | 'admin';

function SupabaseSignInPanel({ role, navigate }: { role: SignInRole; navigate: (to: string) => void }) {
  const runtimeQuery = useGetRuntime();
  const runtime = runtimeQuery.data;
  const supabase = useMemo<SupabaseClient | null>(() => {
    if (runtime?.auth && runtime.supabaseUrl && runtime.supabaseAnonKey)
      return sharedSupabase(runtime.supabaseUrl, runtime.supabaseAnonKey);
    return null;
  }, [runtime?.auth, runtime?.supabaseUrl, runtime?.supabaseAnonKey]);

  const [user, setUser] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) setUser(data.session.user);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => {
      if (s?.user) setUser(s.user);
    });
    return () => subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!user) return;
    // Return to the page that sent them here (e.g. the Sell form), if it is one of ours.
    const next = new URLSearchParams(window.location.search).get('next') ?? '';
    const safeNext = /^\/(?!\/)[\w\-/?=&.%]*$/.test(next) && !next.startsWith('/sign-in') ? next : '';
    if (safeNext || role === 'admin') { navigate(safeNext || '/admin'); return; }
    // Where to go depends on the account, not on which sign-in form was used:
    // a maker who signs in through the shoppers' form still opens the maker portal.
    let current = true;
    void (async () => {
      let dest = role === 'maker' ? '/maker' : '/account';
      try {
        const token = (await supabase?.auth.getSession())?.data.session?.access_token ?? '';
        const w = token ? await liveApi<{ roles: string[]; maker?: unknown }>(token, '/workspace') : null;
        if (w?.maker) dest = '/maker';
      } catch { /* keep the form's own destination */ }
      if (current) navigate(dest);
    })();
    return () => { current = false; };
  }, [user, role, navigate, supabase]);

  const [signup, setSignup] = useState(role === 'buyer');
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(''); setMessage('');
    if (!supabase) return;
    setBusy(true);
    try {
      if (forgot) {
        const r = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (r.error) throw r.error;
        setMessage('Check your email for a reset link. It expires in 1 hour.');
        setForgot(false);
      } else {
        const r = signup
          ? await supabase.auth.signUp({ email, password })
          : await supabase.auth.signInWithPassword({ email, password });
        if (r.error) throw r.error;
        if (signup && !r.data.session) setMessage('Check your email to confirm your account, then sign in.');
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication could not be completed.');
    } finally { setBusy(false); }
  };

  // Card + input styles taken from the approved vendor-sign-in design
  const card: React.CSSProperties = { width: 350, background: '#FFFDF9', border: '1px solid #E8DDD1', borderRadius: 18, padding: '34px 32px', boxShadow: '0 24px 50px -36px rgba(53,44,43,.5)', fontFamily: 'Jost, Futura, system-ui, sans-serif', boxSizing: 'border-box' };
  const eyebrow: React.CSSProperties = { fontSize: 10.5, fontWeight: 500, letterSpacing: '0.24em', textTransform: 'uppercase', color: '#B08A55', display: 'block', marginBottom: 12 };
  const heading: React.CSSProperties = { margin: '0 0 6px', fontFamily: "'Bodoni Moda', Didot, Georgia, serif", fontWeight: 500, WebkitTextStroke: '.012em currentColor', fontSize: 30, color: '#352C2B', letterSpacing: '-0.01em' };
  const desc: React.CSSProperties = { margin: '0 0 24px', fontSize: 13.5, fontWeight: 300, color: '#71645E', lineHeight: 1.55 };
  const fieldWrap: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 18 };
  const fieldLabel: React.CSSProperties = { fontSize: 12.5, fontWeight: 500, color: '#3A1824' };
  const inputBox: React.CSSProperties = { minHeight: 42, border: '1px solid #E3D6C9', borderRadius: 10, background: '#fff', padding: '10px 14px', fontSize: 14, fontWeight: 400, color: '#352C2B', fontFamily: 'Jost, Futura, system-ui, sans-serif', outline: 'none', width: '100%', boxSizing: 'border-box' };
  const btnPrimary: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: 46, borderRadius: 99, background: busy ? '#9E6070' : '#752F43', color: '#fff', border: 0, fontSize: 12, fontWeight: 500, letterSpacing: '0.2em', textTransform: 'uppercase', cursor: busy ? 'default' : 'pointer', marginTop: 6 };
  const btnText: React.CSSProperties = { background: 'none', border: 'none', fontSize: 13, fontWeight: 300, color: '#752F43', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3, padding: 0 };

  const eyebrowText = role === 'admin' ? 'Internal only' : role === 'maker' ? 'Sign in' : forgot ? 'Reset password' : signup ? 'Create account' : 'Sign in';
  const headingText = role === 'admin'
    ? <>Your email</>
    : role === 'maker'
      ? <>Your email</>
      : forgot ? <>Reset your password</>
      : signup ? <>Join Baksa Tales</>
      : <>Sign in or <em style={{ color: '#752F43' }}>join.</em></>;
  const descText = role === 'admin'
    ? 'Admin portal access. Use your team email and password.'
    : role === 'maker'
      ? 'The email you signed up with. We\'ll send you in.'
      : forgot
        ? 'Enter your email and we\'ll send a reset link.'
        : signup
          ? 'Create a free account to track orders and save gifts.'
          : 'Welcome back. Sign in to your account.';

  if (runtimeQuery.isLoading) {
    return <div style={card}><span style={eyebrow}>Sign in</span></div>;
  }

  if (!runtime?.auth || !supabase) {
    return (
      <div style={card}>
        <span style={eyebrow}>Sign in</span>
        <h2 style={heading}>Not connected</h2>
        <p style={desc}>{runtime?.message || 'The marketplace owner needs to connect Supabase authentication.'}</p>
      </div>
    );
  }

  const beaSvg = `<svg viewBox="0 0 84 76" width="80" height="72" aria-hidden="true" style="overflow:visible;display:block"><g class="wa"><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(36 20) rotate(-28) scale(1.55)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.58" stroke-linejoin="round"/><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(51 18) rotate(22) scale(1.35)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.67" stroke-linejoin="round"/></g><g class="wb"><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(34 27) rotate(-62) scale(1.45)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.62" stroke-linejoin="round"/><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(53 25) rotate(58) scale(1.25)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.72" stroke-linejoin="round"/></g><defs><clipPath id="bzsi"><ellipse cx="44" cy="46" rx="25" ry="21"/></clipPath></defs><ellipse cx="44" cy="46" rx="25" ry="21" fill="#F7D97A"/><g clip-path="url(#bzsi)"><path d="M22 22 C 17 36, 17 56, 22 70 L29 70 C 24 56, 24 36, 29 22 Z M34 22 C 29 36, 29 56, 34 70 L41 70 C 36 56, 36 36, 41 22 Z" fill="#752F43"/><ellipse cx="56" cy="36" rx="9" ry="5" fill="#FFF1C2" opacity=".7"/></g><ellipse cx="44" cy="46" rx="25" ry="21" fill="none" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/><path d="M19.5 46 l-6 2 l6 2" fill="#752F43" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/><path d="M54 27 C 52 19, 49 14, 46 11 M62 28 C 64 20, 68 15, 72 13" fill="none" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/><circle cx="45.5" cy="10.5" r="2.6" fill="#752F43"/><circle cx="72.5" cy="12.5" r="2.6" fill="#752F43"/><ellipse cx="55" cy="43" rx="2.9" ry="3.8" fill="#2A211D"/><circle cx="56" cy="41.6" r="1.1" fill="#FFFFFF"/><ellipse cx="64" cy="43" rx="2.9" ry="3.8" fill="#2A211D"/><circle cx="65" cy="41.6" r="1.1" fill="#FFFFFF"/><ellipse cx="51.5" cy="50" rx="3.2" ry="2.1" fill="#F2A7A7" opacity=".8"/><ellipse cx="68" cy="50" rx="3" ry="2" fill="#F2A7A7" opacity=".8"/><path d="M57.5 50 q2.2 2.4 4.4 0" fill="none" stroke="#2A211D" stroke-width="1.1" stroke-linecap="round"/><path d="M36 65 l-2 5 M45 67 v5 M54 65 l2 5" fill="none" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/></svg>`;

  return (
    <>
      <div style={card}>
        {role === 'buyer' && !forgot && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
            {(['buyer', 'maker'] as const).map(r => (
              <a key={r} href={r === 'maker' ? '/maker/sign-in' : '/sign-in'}
                onClick={e => { e.preventDefault(); navigate(r === 'maker' ? '/maker/sign-in' : '/sign-in'); }}
                style={{ flex: 1, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 500, letterSpacing: '0.2em', textTransform: 'uppercase', textDecoration: 'none', borderRadius: 99, border: `1px solid ${r === role ? '#752F43' : '#E8DDD1'}`, background: r === role ? '#752F43' : 'transparent', color: r === role ? '#FAF6EF' : '#71645E', cursor: 'pointer' }}>
                {r === 'buyer' ? 'Shop' : 'Sell'}
              </a>
            ))}
          </div>
        )}
        <span style={eyebrow}>{eyebrowText}</span>
        <h2 style={heading}>{headingText}</h2>
        <p style={desc}>{descText}</p>
        {runtimeQuery.isLoading ? (
          <div style={{ height: 100, background: '#F0EAE4', borderRadius: 10 }} />
        ) : (
          <form onSubmit={submit}>
            <div style={fieldWrap}>
              <label style={fieldLabel}>Email address</label>
              <input required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} style={inputBox} />
            </div>
            {!forgot && (
              <div style={fieldWrap}>
                <label style={fieldLabel}>Password</label>
                <input required type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={6} value={password} onChange={e => setPassword(e.target.value)} style={inputBox} />
              </div>
            )}
            {error && <p style={{ margin: '0 0 12px', fontSize: 13, color: '#B2365B', fontWeight: 300 }} role="alert">{error}</p>}
            {message && <p style={{ margin: '0 0 12px', fontSize: 13, color: '#34514b', fontWeight: 300 }} role="status">{message}</p>}
            <button type="submit" disabled={busy} style={btnPrimary}>
              {busy ? 'Please wait…' : forgot ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}
            </button>
            <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              {!forgot && role !== 'admin' && (
                <button type="button" style={btnText} onClick={() => { setSignup(v => !v); setError(''); setMessage(''); }}>
                  {signup ? 'Already have an account? Sign in' : 'New here? Create a free account'}
                </button>
              )}
              {!signup && !forgot && (
                <button type="button" style={{ ...btnText, fontSize: 12, color: '#8A7C75' }} onClick={() => { setForgot(true); setError(''); setMessage(''); }}>
                  Forgot password?
                </button>
              )}
              {forgot && (
                <button type="button" style={btnText} onClick={() => { setForgot(false); setError(''); setMessage(''); }}>
                  Back to sign in
                </button>
              )}
            </div>
            {role === 'maker' && !signup && (
              <div style={{ borderTop: '1px solid #E8DDD1', marginTop: 20, paddingTop: 16, fontSize: 13, fontWeight: 300, color: '#71645E' }}>
                Not a Baksa maker yet? <a href="/sell" onClick={e => { e.preventDefault(); navigate('/sell'); }} style={{ color: '#752F43', textDecoration: 'underline', textUnderlineOffset: 3 }}>Sell with Baksa →</a>
              </div>
            )}
          </form>
        )}
      </div>
      {role === 'buyer' && (
        <div style={{ width: 220, flexShrink: 0, paddingTop: 8 }}>
          <span className="hover-bob" aria-hidden="true" style={{ display: 'inline-block', width: 80, height: 72, transform: 'rotate(-8deg)' }} dangerouslySetInnerHTML={{ __html: beaSvg }} />
          <h3 style={{ margin: '16px 0 0', fontFamily: "'Bodoni Moda', Didot, Georgia, serif", fontSize: 26, fontWeight: 500, lineHeight: 1.2, color: '#352C2B' }}>Why sign in?</h3>
          <ul style={{ margin: '14px 0 0', padding: 0, listStyle: 'none' }}>
            {['Follow every order', 'Save gifts for later', 'Gift reminders on WhatsApp', 'Faster checkout'].map(item => (
              <li key={item} style={{ display: 'flex', gap: 12, padding: '9px 0', fontSize: 15, fontWeight: 300, color: '#352C2B', borderBottom: '1px solid #E8DDD1' }}>
                <span style={{ color: '#B08A55', flexShrink: 0 }}>✦</span>{item}
              </li>
            ))}
          </ul>
          <p style={{ marginTop: 24, fontSize: 14, fontWeight: 300, color: '#71645E' }}>
            Selling with us?{' '}
            <a href="/maker/sign-in" onClick={e => { e.preventDefault(); navigate('/maker/sign-in'); }} style={{ color: '#752F43', textDecoration: 'underline', textUnderlineOffset: 3 }}>Maker sign in →</a>
          </p>
        </div>
      )}
    </>
  );
}

function TemplatePage({ path, search, siteDocument, siteSettingsActive }: { path: string; search: string; siteDocument: SiteDocument; siteSettingsActive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [portalTargets, setPortalTargets] = useState<{ account: HTMLElement | null; packaging: HTMLElement | null; signIn: HTMLElement | null; signInRole: SignInRole | null }>({ account: null, packaging: null, signIn: null, signInRole: null });
  const [, navigate] = useLocation();
  const navRef = useRef(navigate); navRef.current = navigate;
  const route = resolve(path);
  const siteDocumentKey = JSON.stringify(siteDocument);
  const runtimeQuery = useGetRuntime();
  const runtime = runtimeQuery.data;
  const runtimeRef = useRef(runtime); runtimeRef.current = runtime;

  // Keep portal user in sync so admin/maker sidebars show the real signed-in email
  useEffect(() => {
    if (!runtime?.supabaseUrl || !runtime?.supabaseAnonKey) return;
    const key = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    if (!key) { setPortalUser(null); return; }
    try {
      const session = JSON.parse(localStorage.getItem(key) ?? '{}');
      setPortalUser(session?.user?.email ?? null);
    } catch { setPortalUser(null); }
  }, [runtime?.supabaseUrl, runtime?.supabaseAnonKey, path]);

  // Load real makers + products from Supabase and replace demo seed data in the store.
  useEffect(() => {
    if (!runtime?.supabaseUrl || !runtime?.supabaseAnonKey) return;
    const base = runtime.supabaseUrl.replace(/\/$/, '');
    const key = runtime.supabaseAnonKey;
    const headers = { apikey: key, Authorization: `Bearer ${key}` };
    let alive = true;
    Promise.all([
      fetch(`${base}/rest/v1/makers?published=eq.true&select=id,brand,craft,city,state,tagline,bio,story,techniques,hero_image_url,gst_registered,trusted,approved_count,published`, { headers }).then(r => r.json()),
      fetch(`${base}/rest/v1/products?status=eq.live&select=id,maker_id,name,slug,price_paise,gst_pct,stock,made_to_order,dispatch_days,material,technique,size,story,feels,occasions,recipients,corporate_ok,in_bt_edit,status&order=published_at.desc`, { headers }).then(r => r.json()),
      fetch(`${base}/rest/v1/product_images?select=product_id,url,alt,sort&order=sort.asc`, { headers }).then(r => r.json()),
    ]).then(([rawMakers, rawProducts, rawImages]: [any[], any[], any[]]) => {
      if (!alive) return;
      // Live mode's catalogue (from the API) is authoritative: never overwrite it with this older loader.
      if (isLiveMode()) return;
      if (!Array.isArray(rawMakers) || !Array.isArray(rawProducts)) return;
      const imageMap = new Map<string, string>();
      (rawImages ?? []).forEach((img: any) => { if (!imageMap.has(img.product_id)) imageMap.set(img.product_id, img.url); });
      const makers = rawMakers.map((m: any) => ({
        id: m.id as string, brand: m.brand as string, gstRegistered: m.gst_registered as boolean,
        state: m.state as string | null, trusted: m.trusted as boolean, approvedCount: m.approved_count as number,
        published: m.published as boolean,
        slug: (m.brand as string).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        img: m.hero_image_url as string ?? '',
        craft: m.craft as string ?? '',
        tagline: m.tagline as string ?? '',
        bio: m.bio as string ?? '',
        story: m.story as string ?? '',
      }));
      const products = rawProducts.map((p: any) => ({
        id: p.id as string, makerId: p.maker_id as string, name: p.name as string,
        slug: p.slug as string ?? '',
        pricePaise: p.price_paise as number, gstPct: p.gst_pct as number,
        stock: p.stock as number, madeToOrder: p.made_to_order as boolean,
        dispatchDays: p.dispatch_days as number, status: p.status as import('./domain').ProductStatus,
        feels: (p.feels ?? []) as import('./domain').GiftFeel[], occasions: (p.occasions ?? []) as import('./domain').Occasion[],
        recipients: (p.recipients ?? []) as import('./domain').Recipient[],
        material: p.material as string ?? '', technique: p.technique as string ?? '',
        size: p.size as string ?? '', story: p.story as string ?? '',
        corp: p.corporate_ok as boolean ?? false,
        badge: p.in_bt_edit ? 'BT Edit' : undefined,
        img: imageMap.get(p.id) ?? '',
      }));
      update(state => ({ ...state, makers, products }));
    }).catch(() => { /* network error — keep existing store data */ });
    return () => { alive = false; };
  }, [runtime?.supabaseUrl, runtime?.supabaseAnonKey]);

  useEffect(() => {
    const root = ref.current; if (!root || !route) return;
    // For portal routes that need Supabase, wait until runtime is available to avoid
    // rendering the page with sampleApi data first and then replacing it with real data.
    const isSupabasePortal = ['AdminOrders', 'AdminMakers', 'MakerProducts', 'MakerHome', 'MakerOrders', 'MakerSettings', 'MakerEarnings', 'MakerGrowth', 'MakerOpportunities', 'MakerInsights', 'MakerPageEditor', 'MakerMessages', 'MakerBuzzLab', 'AdminOverview', 'AdminProducts'].includes(route.tpl ?? '');
    const rt = runtimeRef.current;
    if (isSupabasePortal && !rt?.supabaseUrl) return;
    // Guard all admin routes (except the sign-in page itself) behind a session check.
    // Always enforce — even when Supabase isn't configured yet — so the portal is never
    // shown with hardcoded demo data to an unauthenticated user.
    const isAdminRoute = (path.startsWith('/admin') || (!!rt?.supabaseUrl && path.startsWith('/studio'))) && path !== '/admin/sign-in';
    if (isAdminRoute) {
      const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      let hasSession = false;
      try {
        const session = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}');
        hasSession = !!session?.user?.email;
      } catch { /* no session */ }
      if (!hasSession) { navRef.current('/admin/sign-in'); return; }
    }
    // Guard all maker routes (except sign-in and welcome) behind a session check.
    const isMakerRoute = isMakerPortal(path) && path !== '/maker/sign-in' && path !== '/maker/welcome';
    if (isMakerRoute) {
      const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      let hasSession = false;
      try {
        const session = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}');
        hasSession = !!session?.user?.email;
      } catch { /* no session */ }
      if (!hasSession) { navRef.current('/maker/sign-in'); return; }
    }
    // Parse via a full document context so unbalanced closing tags in legacy templates are
    // absorbed by <html>/<body> rather than being ejected into root's parent element.
    const tplHtml = prepareTemplate(route.tpl);
    const parsed = new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${tplHtml}</body></html>`, 'text/html');
    if (!path.startsWith('/design')) swapLogo(parsed.body, path.startsWith('/admin') || path.startsWith('/studio') ? 'admin' : isMakerPortal(path) ? 'maker' : null);
    root.innerHTML = '';
    Array.from(parsed.body.childNodes).forEach(n => root.appendChild(n));
    const normPath = path.replace(/\/+$/, '') || '/';
    const isPortal = path.startsWith('/admin') || isMakerPortal(path) || path.startsWith('/studio');
    if (!path.startsWith('/design') && normPath !== '/' && !isPortal) {
      root.querySelectorAll('footer').forEach(footer => footer.remove());
      root.querySelectorAll('header').forEach(header => header.remove());
    }
    const nav = (to: string) => { navRef.current(to); };
    // Live site: demo-only maker screens go to their real pages.
    const liveRedirect: Record<string, string> = { '/maker/courses': '/maker/buzz-lab', '/maker/welcome': '/maker', '/maker/mobile': '/maker', '/admin/academy': '/admin/buzz-lab',
      '/admin/kala-samagam': '/admin/events', '/admin/journal/edit': '/admin/journal', '/admin/journal/categories': '/admin/journal' };
    if (rt?.supabaseUrl && liveRedirect[path.replace(/\/+$/, '')]) { navRef.current(liveRedirect[path.replace(/\/+$/, '')]!); return; }
    const ctx: Ctx = { root, navigate: nav, params: route.params ?? {}, path: path.replace(/\/+$/, '') || '/', search: new URLSearchParams(search), cleanups: [] };
    notePath(ctx.path); // where shoppers come from, for makers' Insights
    // Live site: the maker portal is only for approved makers (role + linked shop).
    // Keep the page hidden until that is confirmed, so others never see a sample portal.
    if (isMakerRoute && rt?.supabaseUrl && rt?.supabaseAnonKey) {
      let current = true; ctx.cleanups.push(() => { current = false; root.style.visibility = ''; });
      root.style.visibility = 'hidden';
      void makerAccess().then(access => {
        if (!current) return;
        if (access.state === 'ok') { showMakerShop(root, access); wireMakerHeader(root, nav); void liveSidebarCounts(root, 'maker'); }
        else showMakerNotice(root, nav, access);
        root.style.visibility = '';
      });
    }
    // Main's header is embedded in its full-page wrapper. Keep that approved
    // wrapper intact, but wire the same mobile menu, counts and footer actions.
    hydrateChrome(ctx, route.tpl === 'Main' ? 'store' : route.kind);
    const signIn = root.querySelector('[data-testid="link-sign-in"]');
    let accountMount: HTMLElement | null = null;
    if (signIn) {
      const mount = document.createElement('div');
      mount.className = 'bt-template-account-mount';
      signIn.replaceWith(mount);
      accountMount = mount;
    }
    const packagingMount = root.querySelector<HTMLElement>('[data-bt-packaging-gallery]');
    const signInEl = root.querySelector<HTMLElement>('[data-sign-in-mount]');
    const signInRole = (signInEl?.getAttribute('data-sign-in-mount') ?? null) as SignInRole | null;
    setPortalTargets({ account: accountMount, packaging: packagingMount, signIn: signInEl, signInRole });
    // Designed product cards show real catalogue data before pages wire their buttons.
    try { refreshProductCards(root); } catch (e) { console.error('product cards failed', e); }
    try {
      if (route.tpl === 'Sell') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) { hydrateSellLive(ctx); sellMakersLive(ctx); }
        else hydrateSell(ctx, '', '');
      } else if (route.tpl === 'AdminReviews') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateAdminReviewsLive(ctx);
        else hydrateAdminReviews(ctx, '', '');
      } else if (route.tpl === 'AdminMakers' && path === '/admin/makers') {
        // Real operator session: live maker directory (A.6/P.16). Sample hydrator only without Supabase.
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateAdminMakersLive(ctx);
        else route.hydrate?.(ctx);
      } else if (route.tpl === 'AdminOrders') {
        // Real operator session: live orders (roadmap A.1). Sample hydrator only without Supabase.
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateAdminOrdersLive(ctx);
        else hydrateAdminOrders(ctx, '', '');
      } else if (route.tpl === 'AdminVendorApplications') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateAdminApplicationsLive(ctx);
        else hydrateAdminVendorApplications(ctx, '', '');
      } else if (route.tpl === 'AdminCoupons' && !rt?.supabaseUrl) {
        hydrateAdminCoupons(ctx, rt?.supabaseUrl ?? '', rt?.supabaseAnonKey ?? '');
      } else if (route.tpl === 'AdminSettings' && !rt?.supabaseUrl) {
        hydrateAdminSettings(ctx, rt?.supabaseUrl ?? '', rt?.supabaseAnonKey ?? '');
      } else if (route.tpl === 'AdminTeam' && !rt?.supabaseUrl) {
        hydrateAdminTeam(ctx, rt?.supabaseUrl ?? '', rt?.supabaseAnonKey ?? '');
      } else if (route.tpl === 'AdminPayouts' && !rt?.supabaseUrl) {
        hydrateAdminPayouts(ctx);
      } else if (route.tpl === 'AdminProducts') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateAdminProductsLive(ctx); else hydrateAdminProducts(ctx);
      } else if (route.tpl === 'AdminMakers') {
        hydrateAdminMakers(ctx);
      } else if (path === '/maker/bundles') {
        if (rt?.supabaseUrl) hydrateMakerBundlesLive(ctx); else ctx.navigate('/maker/products');
      } else if (route.tpl === 'MakerProducts') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerProductsLive(ctx);
        else hydrateMakerProducts(ctx, '', '');
      } else if (route.tpl === 'MakerAddProduct') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerAddProductLive(ctx);
        else hydrateMakerAddProduct(ctx, '', '');
      } else if (route.tpl === 'MakerHome') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerHomeLive(ctx);
        else hydrateMakerHome(ctx, '', '');
      } else if (route.tpl === 'MakerOrders') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerOrdersLive(ctx);
        else hydrateMakerOrders(ctx, '', '');
      } else if (route.tpl === 'MakerSettings') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerSettingsLive(ctx);
        else hydrateMakerSettings(ctx, '', '');
      } else if (route.tpl === 'MakerEarnings') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerEarningsLive(ctx);
        else hydrateMakerEarnings(ctx, '', '');
      } else if (route.tpl === 'MakerGrowth') {
        hydrateMakerGrowth(ctx, rt?.supabaseUrl ?? '', rt?.supabaseAnonKey ?? '');
      } else if (route.tpl === 'MakerOpportunities') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey && ctx.path === '/maker/opportunities') hydrateMakerOpportunitiesLive(ctx);
        else hydrateMakerOpportunities(ctx, rt?.supabaseUrl ?? '', rt?.supabaseAnonKey ?? '');
      } else if (route.tpl === 'MakerInsights') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerInsightsLive(ctx);
        else hydrateMakerInsights(ctx, '', '');
      } else if (rt?.supabaseUrl && route.tpl === 'Journal') {
        hydrateJournalLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'JournalStory') {
        hydrateJournalStoryLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'KalaSamagam') {
        hydrateEventsLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'DilSeDuniyaTak') {
        hydrateDsdtLive(ctx);
      } else if (rt?.supabaseUrl && /^Mood/.test(route.tpl ?? '')) {
        route.hydrate?.(ctx); moodPicksLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'TheGiftingEdit') {
        route.hydrate?.(ctx); giftingEditLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'BuzzLab') {
        route.hydrate?.(ctx); buzzLabPublicLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'GiftingStudio') {
        route.hydrate?.(ctx); giftingStudioLive(ctx);
      } else if (rt?.supabaseUrl && route.tpl === 'Home') {
        route.hydrate?.(ctx); homeTalesLive(ctx); homeMakerLive(ctx);
      } else if (rt?.supabaseUrl && path.startsWith('/studio') && hydrateStudioLive(ctx)) {
        // Site Studio: live previews of every page
      } else if (rt?.supabaseUrl && path.startsWith('/admin') && adminContentLive(ctx, rt.supabaseUrl)) {
        // Journal, Event Spaces, DSDT, Dev requests, Bea, Media, Analytics, Coupons on real data
      } else if (route.tpl === 'AdminOverview') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateAdminOverviewLive(ctx); else route.hydrate?.(ctx);
      } else if (route.tpl === 'MakerBuzzLab') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) { if (ctx.path === '/maker/growth') hydrateMakerGrowthLive(ctx); else hydrateMakerBuzzLabLive(ctx); }
        else route.hydrate?.(ctx);
      } else if (route.tpl === 'MakerMessages') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerMessagesLive(ctx);
        else hydrateMakerMessages(ctx);
      } else if (route.tpl === 'MakerPageEditor') {
        if (rt?.supabaseUrl && rt?.supabaseAnonKey) hydrateMakerPageLive(ctx);
        else hydrateMakerPageEditor(ctx, '', '');
      } else {
        route.hydrate?.(ctx);
      }
    } catch (e) { console.error('hydrate failed', route.tpl, e); }
    // Opportunities sits under Makers in the admin sidebar (the design has no item for it).
    if (path.startsWith('/admin') && path !== '/admin/opportunities' && rt?.supabaseUrl) { try { opportunitiesNav(root, nav, false); } catch { /* sidebar only */ } }
    if (path.startsWith('/admin') && rt?.supabaseUrl) { try { adminContentNav(root, ctx.path); } catch { /* sidebar only */ } void liveSidebarCounts(root, 'admin'); }
    // Live admin: the design's sidebar badge numbers are samples; pages with real counts mark theirs data-live.
    if (path.startsWith('/admin') && rt?.supabaseUrl) root.querySelectorAll<HTMLElement>('aside a.it .ct').forEach(ct => { if (!ct.hasAttribute('data-live')) ct.style.display = 'none'; });
    // Placeholder "/shop/[product]" card links → the real product (or the shop).
    try { wireProductCardLinks(root); } catch (e) { console.error('product links failed', e); }
    try { wireContactLinks(root); } catch (e) { console.error('contact links failed', e); }
    // Designed pages with fixed content have nothing more to load: drop their
    // "Show more" buttons (the Shop wires its own).
    if (route.tpl !== 'Shop') root.querySelectorAll<HTMLAnchorElement>('a[href="#more"]').forEach(a => {
      const wrap = a.parentElement;
      if (wrap && wrap !== root && wrap.children.length === 1) wrap.remove(); else a.remove();
    });
    const sourceTitle = rawTemplate(route.tpl).match(/<title>([\s\S]*?)<\/title>/i)?.[1];
    const parsedTitle = sourceTitle ? new DOMParser().parseFromString(sourceTitle, 'text/html').body.textContent || 'Baksa Tales' : 'Baksa Tales';
    document.title = route.tpl === 'Finder' ? 'Bea · Gifting Concierge' : route.tpl === 'Results' ? "Bea's Gift Picks" : parsedTitle;

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const a = (e.target as Element).closest('a') as HTMLAnchorElement | null; if (!a || !root.contains(a)) return;
      const r = a.getAttribute('data-route');
      if (a.hasAttribute('data-bea-open') || r === '/bea') {
        e.preventDefault();
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent('bt:open-bea'));
        return;
      }
      if (r) { e.preventDefault(); nav(r); window.scrollTo({ top: 0 }); return; }
      const href = a.getAttribute('href') ?? '';
      if (!href.startsWith('#')) return;
      e.preventDefault();
      const id = href.slice(1);
      if (!id) return;
      const target = document.getElementById(id);
      if (target && root.contains(target)) { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if (id === 'bag') { setBagOpen(true); return; }
      if (id === 'pdf') { window.print(); return; }
      const to = HASH_MAP[id];
      if (to === '/bea') { window.dispatchEvent(new CustomEvent('bt:open-bea')); }
      else if (to) { nav(to); window.scrollTo({ top: 0 }); }
      else if (['orders', 'returns', 'faq', 'contact', 'email', 'whatsapp', 'instagram', 'enquire', 'hamper', 'cookie-settings', 'otp', 'close'].includes(id)) {
        if (id !== 'close') openDemoInformation(id, a.textContent?.trim() || a.getAttribute('aria-label') || 'Information');
      }
    };
    root.addEventListener('click', onClick);
    // Phone layout (bug #7): fit the shop's pages to narrow screens. The portals have their own phone layout.
    if (!path.startsWith('/studio') && !path.startsWith('/design')) {
      // Portals: only the page area (their menu has its own phone layout in approved.css).
      const area = path.startsWith('/admin') || isMakerPortal(path) ? root.querySelector<HTMLElement>('.content') : root;
      if (area) { try { ctx.cleanups.push(keepPhoneFit(area)); } catch (e) { console.error('phone layout failed', e); } }
    }
    const hash = window.location.hash.slice(1);
    if (hash) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: 'start' }));
    return () => { root.removeEventListener('click', onClick); ctx.cleanups.forEach(f => { try { f(); } catch { /* ignore */ } }); };
  }, [path, search, runtime?.supabaseUrl]);

  useEffect(() => {
    const root = ref.current;
    if (!root || !route) return;
    const documentForPage = siteSettingsActive ? siteDocument : STARTER_SITE_DOCUMENT;
    // Unedited approved screens must keep their own palette. The starter site's
    // theme is not an override: applying it here recolours ivory dashboard
    // cards and semantic accents even when no editor has changed anything.
    const applyStyle = (source: string) => siteSettingsActive
      ? styleTemplateWithDocument(source, documentForPage)
      : source;
    root.querySelectorAll<HTMLElement>('[style]').forEach(element => {
      const original = element.getAttribute('data-bt-site-original-style') ?? element.getAttribute('style') ?? '';
      if (!element.hasAttribute('data-bt-site-original-style')) element.setAttribute('data-bt-site-original-style', original);
      element.setAttribute('style', applyStyle(original));
    });
    root.querySelectorAll<HTMLStyleElement>('style').forEach(style => {
      const original = style.getAttribute('data-bt-site-original-css') ?? style.textContent ?? '';
      if (!style.hasAttribute('data-bt-site-original-css')) style.setAttribute('data-bt-site-original-css', original);
      style.textContent = applyStyle(original);
    });
    const pageCopy = applySiteCopy(root, path, siteDocument, siteSettingsActive);
    if (siteSettingsActive) {
      const routeLabels: Record<string, string> = {
        '/shop': '/shop',
        '/makers/tathaastu': '/makers',
        '/corporate': '/corporate',
        '/academy': '/academy',
      };
      $$<HTMLAnchorElement>(root, 'header nav[aria-label="Main"] a[data-route]').forEach(link => {
        const docHref = routeLabels[link.getAttribute('data-route') || ''];
        if (!docHref) return;
        const current = siteDocument.navigation.find(item => item.href === docHref);
        const initial = STARTER_SITE_DOCUMENT.navigation.find(item => item.href === docHref);
        if (current && initial && current.label !== initial.label) link.textContent = current.label;
      });
    }
    const sourceTitle = rawTemplate(route.tpl).match(/<title>([\s\S]*?)<\/title>/i)?.[1];
    const parsedTitle = sourceTitle ? new DOMParser().parseFromString(sourceTitle, 'text/html').body.textContent || 'Baksa Tales' : 'Baksa Tales';
    document.title = pageCopy.title || (route.tpl === 'Finder' ? 'Bea · Gifting Concierge' : route.tpl === 'Results' ? "Bea's Gift Picks" : parsedTitle);
    const description = pageCopy.description || `${root.querySelector('h1')?.textContent?.trim() || document.title} — Baksa Tales. Sample frontend demonstration.`;
    const canonicalHref = `https://baksatales.com${path}`;
    for (const [attribute, key, content] of [
      ['name', 'description', description],
      ['property', 'og:title', document.title],
      ['property', 'og:description', description],
      ['property', 'og:type', 'website'],
      ['property', 'og:url', canonicalHref],
      ['property', 'og:site_name', 'Baksa Tales'],
    ]) {
      let meta = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!meta) { meta = document.createElement('meta'); meta.setAttribute(attribute, key); document.head.appendChild(meta); }
      meta.content = content;
    }
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
    canonical.href = canonicalHref;
  }, [path, siteDocumentKey, siteSettingsActive]);

  if (!route) return <NotFound />;
  const publicThemeActive = siteSettingsActive && (route.kind === 'store' || path === '/checkout');
  return (
    <div className={publicThemeActive ? 'bt-site-theme' : undefined} style={siteThemeStyle(siteDocument, publicThemeActive)} {...siteThemeAttributes(siteDocument, publicThemeActive)}>
      <div ref={ref} data-testid={`page-${route.tpl}`} data-bt-page={route.kind} />
      {portalTargets.account && createPortal(<ShopperAccountEntry navigate={to => navRef.current(to)} />, portalTargets.account)}
      {portalTargets.packaging && createPortal(
        <CorporatePackagingGallery
          title="Keepsake packaging with Pop Bani"
          description="Every box carries the same Mithila love-story illustration, in five materials. Design mock-ups; final artwork can be customised for each couple or brand."
        />,
        portalTargets.packaging,
      )}
      {portalTargets.signIn && portalTargets.signInRole && createPortal(
        <SupabaseSignInPanel role={portalTargets.signInRole} navigate={to => navRef.current(to)} />,
        portalTargets.signIn,
      )}
    </div>
  );
}

function NotFound() {
  const [, navigate] = useLocation();
  return (
    <div data-testid="page-not-found" style={{ minHeight: '100dvh', background: '#FAF6EF', color: '#352C2B', fontFamily: "'Jost', system-ui, sans-serif", display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center' }}>
      <h1 style={{ margin: 0, fontSize: 48, fontWeight: 500, fontFamily: "'Bodoni Moda', Georgia, serif", WebkitTextStroke: '.012em currentColor' }}>This page isn't <em style={{ color: '#B2365B' }}>here.</em></h1>
      <button type="button" data-testid="button-home" onClick={() => navigate('/')} style={{ height: 50, padding: '0 28px', borderRadius: 2, border: 0, background: '#752F43', color: '#FFFDF9', fontFamily: "'Jost', system-ui, sans-serif", fontSize: 11, fontWeight: 500, letterSpacing: '.26em', textTransform: 'uppercase', cursor: 'pointer' }}>Back to Baksa Tales</button>
    </div>
  );
}

function useDemo() { return useSyncExternalStore(subscribe, getState); }

const WELCOME_POPUP_SVG = `<svg viewBox="0 0 84 76" width="74" height="67" aria-hidden="true" style="overflow:visible;display:block"><g class="wa"><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(36 20) rotate(-28) scale(1.55)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.58" stroke-linejoin="round"/><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(51 18) rotate(22) scale(1.35)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.67" stroke-linejoin="round"/></g><g class="wb"><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(34 27) rotate(-62) scale(1.45)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.62" stroke-linejoin="round"/><path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(53 25) rotate(58) scale(1.25)" fill="rgba(255,253,249,.88)" stroke="#B08A55" stroke-width="0.72" stroke-linejoin="round"/></g><defs><clipPath id="bzwp"><ellipse cx="44" cy="46" rx="25" ry="21"/></clipPath></defs><ellipse cx="44" cy="46" rx="25" ry="21" fill="#F7D97A"/><g clip-path="url(#bzwp)"><path d="M22 22 C 17 36, 17 56, 22 70 L29 70 C 24 56, 24 36, 29 22 Z M34 22 C 29 36, 29 56, 34 70 L41 70 C 36 56, 36 36, 41 22 Z" fill="#752F43"/><ellipse cx="56" cy="36" rx="9" ry="5" fill="#FFF1C2" opacity=".7"/></g><ellipse cx="44" cy="46" rx="25" ry="21" fill="none" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/><path d="M19.5 46 l-6 2 l6 2" fill="#752F43" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/><path d="M54 27 C 52 19, 49 14, 46 11 M62 28 C 64 20, 68 15, 72 13" fill="none" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/><circle cx="45.5" cy="10.5" r="2.6" fill="#752F43"/><circle cx="72.5" cy="12.5" r="2.6" fill="#752F43"/><ellipse cx="55" cy="43" rx="2.9" ry="3.8" fill="#2A211D"/><circle cx="56" cy="41.6" r="1.1" fill="#FFFFFF"/><ellipse cx="64" cy="43" rx="2.9" ry="3.8" fill="#2A211D"/><circle cx="65" cy="41.6" r="1.1" fill="#FFFFFF"/><ellipse cx="51.5" cy="50" rx="3.2" ry="2.1" fill="#F2A7A7" opacity=".8"/><ellipse cx="68" cy="50" rx="3" ry="2" fill="#F2A7A7" opacity=".8"/><path d="M57.5 50 q2.2 2.4 4.4 0" fill="none" stroke="#2A211D" stroke-width="1.1" stroke-linecap="round"/><path d="M36 65 l-2 5 M45 67 v5 M54 65 l2 5" fill="none" stroke="#4A3B33" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"/></svg>`;

function WelcomePopup({ location }: { location: string }) {
  const [visible, setVisible] = useState(false);
  const [sent, setSent] = useState(false);
  const [phone, setPhone] = useState('');

  const skip = location === '/' || location.startsWith('/checkout');

  useEffect(() => {
    if (skip) return;
    if (localStorage.getItem('baksa-welcome-seen')) return;
    const id = setTimeout(() => setVisible(true), 40_000);
    return () => clearTimeout(id);
  }, [skip]);

  const dismiss = () => {
    setVisible(false);
    localStorage.setItem('baksa-welcome-seen', '1');
  };

  if (!visible) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Baksa Tales"
      style={{ position: 'fixed', inset: 0, zIndex: 9000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(53,44,43,.55)', backdropFilter: 'blur(2px)' }}
      onClick={dismiss}
    >
      <div
        style={{ position: 'relative', width: 380, maxWidth: 'calc(100vw - 32px)', background: '#FAF6EF', boxShadow: '0 30px 60px -20px rgba(0,0,0,.5)', borderRadius: 2 }}
        onClick={e => e.stopPropagation()}
      >
        <button type="button" aria-label="Close" onClick={dismiss} style={{ position: 'absolute', right: 16, top: 12, fontSize: 22, color: '#71645E', background: 'none', border: 'none', cursor: 'pointer', lineHeight: 1, padding: 0 }}>×</button>
        <div style={{ background: '#F4E7E5', padding: '30px 30px 10px', textAlign: 'center' }}>
          <span aria-hidden="true" style={{ display: 'inline-block', width: 74, height: 67, transform: 'rotate(-8deg)' }} dangerouslySetInnerHTML={{ __html: WELCOME_POPUP_SVG }} />
        </div>
        {sent ? (
          <div style={{ padding: '32px 34px 36px', textAlign: 'center' }}>
            <h3 style={{ margin: 0, fontFamily: "'Bodoni Moda', Didot, Georgia, serif", fontSize: 28 }}>You're on the <em style={{ color: '#752F43' }}>list.</em></h3>
            <p style={{ margin: '10px 0 0', fontSize: 14.5, fontWeight: 300, lineHeight: 1.7, color: '#71645E' }}>We'll be in touch on WhatsApp. Up to one message a week — never spam.</p>
            <button type="button" onClick={dismiss} style={{ marginTop: 22, height: 50, padding: '0 30px', background: '#752F43', color: '#FAF6EF', border: 0, fontSize: 11.5, fontWeight: 500, letterSpacing: '.24em', textTransform: 'uppercase', cursor: 'pointer', width: '100%' }}>Continue shopping →</button>
          </div>
        ) : (
          <div style={{ padding: '26px 34px 32px', textAlign: 'center' }}>
            <h3 style={{ margin: 0, fontFamily: "'Bodoni Moda', Didot, Georgia, serif", fontSize: 32 }}>Come say <em style={{ color: '#752F43' }}>namaste.</em></h3>
            <p style={{ margin: '8px 0 0', fontSize: 14.5, fontWeight: 300, lineHeight: 1.7, color: '#71645E' }}>New finds, maker stories and Kala Samāgam news, straight to WhatsApp. Up to one message a week.</p>
            <div style={{ marginTop: 20, textAlign: 'left' }}>
              <label>
                <span style={{ display: 'block', fontSize: 10.5, fontWeight: 500, letterSpacing: '.24em', textTransform: 'uppercase', color: '#71645E' }}>Your WhatsApp number</span>
                <span style={{ marginTop: 8, display: 'flex', alignItems: 'center', borderBottom: '1px solid #352C2B' }}>
                  <span style={{ paddingRight: 10, fontSize: 16, fontWeight: 300, color: '#71645E' }}>+91</span>
                  <input
                    type="tel"
                    placeholder="98765 43210"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    style={{ flex: 1, minWidth: 0, height: 46, border: 0, background: 'transparent', fontFamily: 'Jost, Futura, system-ui, sans-serif', fontSize: 16, fontWeight: 300, color: '#352C2B', outline: 'none' }}
                  />
                </span>
              </label>
            </div>
            <div style={{ marginTop: 18 }}>
              <button
                type="button"
                onClick={() => { if (phone.trim()) { localStorage.setItem('baksa-welcome-seen', '1'); setSent(true); } }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 50, padding: '0 30px', background: '#752F43', color: '#FAF6EF', border: 0, textDecoration: 'none', fontSize: 11.5, fontWeight: 500, letterSpacing: '.24em', textTransform: 'uppercase', boxSizing: 'border-box', cursor: 'pointer', width: '100%' }}
              >
                Be the first to know →
              </button>
            </div>
            <p style={{ margin: '14px 0 0' }}><button type="button" onClick={dismiss} style={{ fontSize: 13, color: '#71645E', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>Maybe later</button></p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function BagDrawer() {
  const open = useSyncExternalStore(subscribeBag, isBagOpen);
  const s = useDemo();
  const [, navigate] = useLocation();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setBagOpen(false); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [open]);
  if (!open) return null;
  const lines = bagLines(s); const t = bagTotals(s);
  return (
    <div className="bt-drawer-scrim" onClick={() => setBagOpen(false)} data-testid="bag-drawer-scrim">
      <aside className="bt-drawer" role="dialog" aria-label="Your bag" data-testid="bag-drawer" onClick={e => e.stopPropagation()}>
        <div className="bt-drawer-head">
          <h2>Your <em>bag</em></h2>
          <button type="button" className="bt-icon-btn" aria-label="Close bag" data-testid="button-close-bag" onClick={() => setBagOpen(false)}>×</button>
        </div>
        {lines.length === 0 ? (
          <div className="bt-drawer-empty" data-testid="empty-bag">
            <p>Your bag is empty.</p>
            <button type="button" className="bt-btn-outline" data-testid="button-browse" onClick={() => { setBagOpen(false); navigate('/shop'); }}>Browse the Edit</button>
          </div>
        ) : (
          <>
            <ul className="bt-drawer-list">
              {lines.map(l => (
                <li key={l.kind + l.id} data-testid={`row-bag-${l.id}`}>
                  <img src={imgUrl(l.img)} alt="" />
                  <div>
                    <p className="bt-name">{l.name}</p>
                    <p className="bt-maker">{l.kind === 'bundle' ? `${l.maker} · Bundle` : l.maker}</p>
                    {l.includes ? <p className="bt-maker" data-testid={`text-bag-includes-${l.id}`} style={{ textTransform: 'none', letterSpacing: 0 }}>{l.includes}</p> : null}
                    {l.kind === 'product' || l.kind === 'bundle' ? (
                      <div className="bt-qty">
                        <button type="button" aria-label={`Fewer ${l.name}`} data-testid={`button-bag-minus-${l.id}`} onClick={() => update(x => setBagQty(x, l.id, l.qty - 1))}>−</button>
                        <span data-testid={`text-bag-qty-${l.id}`}>{l.qty}</span>
                        <button type="button" aria-label={`More ${l.name}`} data-testid={`button-bag-plus-${l.id}`} onClick={() => update(x => setBagQty(x, l.id, l.qty + 1))}>+</button>
                      </div>
                    ) : null}
                  </div>
                  <div className="bt-line-end">
                    {l.wasPaise && l.wasPaise > l.linePaise ? <s style={{ fontSize: 12.5, color: '#8A7C75' }}>{formatINR(l.wasPaise)}</s> : null}
                    <span data-testid={`text-bag-line-${l.id}`}>{formatINR(l.linePaise)}</span>
                    <button type="button" className="bt-link" data-testid={`button-bag-remove-${l.id}`} onClick={() => update(x => setBagQty(x, l.id, 0))}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="bt-drawer-foot">
              <div><span>Items</span><span data-testid="text-drawer-items">{formatINR(t.itemsPaise)}</span></div>
              <div><span>Delivery</span><span data-testid="text-drawer-delivery">{t.shippingPaise ? formatINR(t.shippingPaise) : 'Free'}</span></div>
              <div className="bt-total"><span>To pay</span><span data-testid="text-drawer-total">{formatINR(t.totalPaise)}</span></div>
              <button type="button" className="bt-btn" data-testid="button-checkout" onClick={() => { setBagOpen(false); navigate('/checkout'); window.scrollTo({ top: 0 }); }}>Check out</button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
function HomePreview() {
  const html = prepareTemplate('Home');
  if (!html) return <p style={{color:'red',padding:'20px',fontSize:'18px'}}>Home template is empty — check import.meta.glob</p>;
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function ApprovedApp() {
  const [location] = useLocation();
  if (location === '/studio-preview') return <StudioRoute localOnly preview={_doc => <HomePreview />} />;
  return <ApprovedRoutes />;
}

function nav(e: React.MouseEvent<HTMLAnchorElement>, to: string, navigate: (p: string) => void) { e.preventDefault(); navigate(to); }

/** Search button + bar with live suggestions (bug #3), mounted into the shopper header. */
function HeaderSearch({ navigate }: { navigate: (path: string) => void }) {
  const slot = useRef<HTMLSpanElement>(null);
  const navRef = useRef(navigate); navRef.current = navigate;
  useEffect(() => {
    const el = slot.current; const header = el?.closest('header');
    if (!el || !header) return;
    const stop = mountHeaderSearch(header as HTMLElement, el, to => navRef.current(to));
    return () => { stop?.(); header.querySelectorAll('[data-testid="button-search"], [data-testid="bar-search"]').forEach(n => n.remove()); };
  }, []);
  return <span ref={slot} style={{ display: 'none' }} aria-hidden="true" />;
}

function PublicPageHeader({ navigate, siteDocument, siteSettingsActive }: { navigate: (path: string) => void; siteDocument: SiteDocument; siteSettingsActive: boolean }) {
  const [menu, setMenu] = useState(false);
  const year = new Date().getFullYear();
  void year; void siteDocument; void siteSettingsActive;
  return (
    <>
      <div className="bk-notice">Handmade gifts from independent Indian makers</div>
      <header className="bk-header" data-testid="shopper-site-header"><div className="bk-header-main">
        <a className="bk-logo" href="/" onClick={e => nav(e, '/', navigate)}><img className="bk-wordmark" src={LOGO.burgundy} alt="Baksa Tales" width={163} height={48} style={{ height: 48, width: 'auto', display: 'block' }} data-testid="img-logo" /></a>
        <nav className="bk-nav" aria-label="Main navigation">
          <a href="/home" onClick={e => nav(e, '/home', navigate)}>Home</a>
          <span className="dd"><a href="/shop" onClick={e => nav(e, '/shop', navigate)}>The Baksa Edit<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" style={{marginLeft:6,verticalAlign:'1px'}}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg></a><div className="ddp ddp2"><div><p className="ddh">Shop</p><a href="/shop" className="ddl" onClick={e=>nav(e,'/shop',navigate)}>Shop all</a><a href="/shop?sort=new" className="ddl" onClick={e=>nav(e,'/shop?sort=new',navigate)}>New arrivals</a><a href="/shop?sort=best" className="ddl" onClick={e=>nav(e,'/shop?sort=best',navigate)}>Best sellers</a></div><div><p className="ddh">Shop by mood</p><a href="/shop?mood=explorer" className="ddl" onClick={e=>nav(e,'/shop?mood=explorer',navigate)}>The Explorer</a><a href="/shop?mood=heart-giver" className="ddl" onClick={e=>nav(e,'/shop?mood=heart-giver',navigate)}>The Heart-Giver</a><a href="/shop?mood=showstopper" className="ddl" onClick={e=>nav(e,'/shop?mood=showstopper',navigate)}>The Showstopper</a><a href="/shop?mood=soul-soother" className="ddl" onClick={e=>nav(e,'/shop?mood=soul-soother',navigate)}>The Soul Soother</a><a href="/shop?mood=thoughtful-planner" className="ddl" onClick={e=>nav(e,'/shop?mood=thoughtful-planner',navigate)}>The Thoughtful Planner</a></div></div></span>
          <span className="dd"><a href="/gifting-studio" onClick={e=>nav(e,'/gifting-studio',navigate)}>Gifting Studio<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" style={{marginLeft:6,verticalAlign:'1px'}}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg></a><div className="ddp"><p className="ddh">Gifting Studio</p><a href="/gifting-studio" className="ddl" onClick={e=>nav(e,'/gifting-studio',navigate)}>Gifting Studio</a><a href="/the-gifting-edit" className="ddl" onClick={e=>nav(e,'/the-gifting-edit',navigate)}>The Gifting Edit: for teams and bulk</a><a href="/gifting-studio#keepsake" className="ddl" onClick={e=>nav(e,'/gifting-studio',navigate)}>Keepsake boxes</a></div></span>
          <a href="/makers" onClick={e=>nav(e,'/makers',navigate)}>Meet the Makers</a>
          <span className="dd"><a href="#">Our World<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" style={{marginLeft:6,verticalAlign:'1px'}}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg></a><div className="ddp"><p className="ddh">Our World</p><a href="/journal" className="ddl" onClick={e=>nav(e,'/journal',navigate)}>The Journal</a><a href="/dil-se-duniya-tak" className="ddl" onClick={e=>nav(e,'/dil-se-duniya-tak',navigate)}>Dil Se Duniya Tak</a><a href="/events" className="ddl" onClick={e=>nav(e,'/events',navigate)}>Event Spaces</a><a href="/buzz-lab" className="ddl" onClick={e=>nav(e,'/buzz-lab',navigate)}>The Buzz Lab</a><a href="/about" className="ddl" onClick={e=>nav(e,'/about',navigate)}>About us</a></div></span>
        </nav>
        <div className="bk-actions">
          <HeaderSearch navigate={navigate} />
          <a className="bk-iconbtn" href="/shop?wishlist=1" onClick={e=>nav(e,'/shop?wishlist=1',navigate)} aria-label="Wishlist"><svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg></a>
          <ShopperAccountEntry navigate={navigate} />
          <button className="bk-iconbtn bk-mobile-menu" onClick={()=>setMenu(!menu)} aria-label={menu?'Close menu':'Open menu'}>{menu?<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>:<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>}</button>
        </div>
      </div>{menu&&<nav className="bk-mobile-panel">
        <a href="/home" className="bk-mplink" onClick={e=>nav(e,'/home',navigate)}>Home</a>
        <details className="bk-mpdd"><summary className="bk-mplink bk-mpsum">The Baksa Edit<span className="bk-mpchev">+</span></summary><div className="bk-mpitems"><a href="/shop" className="bk-mpitem" onClick={e=>nav(e,'/shop',navigate)}>Shop all</a><a href="/shop?sort=new" className="bk-mpitem" onClick={e=>nav(e,'/shop?sort=new',navigate)}>New arrivals</a><a href="/shop?sort=best" className="bk-mpitem" onClick={e=>nav(e,'/shop?sort=best',navigate)}>Best sellers</a><a href="/shop?mood=explorer" className="bk-mpitem" onClick={e=>nav(e,'/shop?mood=explorer',navigate)}>The Explorer</a><a href="/shop?mood=heart-giver" className="bk-mpitem" onClick={e=>nav(e,'/shop?mood=heart-giver',navigate)}>The Heart-Giver</a><a href="/shop?mood=showstopper" className="bk-mpitem" onClick={e=>nav(e,'/shop?mood=showstopper',navigate)}>The Showstopper</a><a href="/shop?mood=soul-soother" className="bk-mpitem" onClick={e=>nav(e,'/shop?mood=soul-soother',navigate)}>The Soul Soother</a><a href="/shop?mood=thoughtful-planner" className="bk-mpitem" onClick={e=>nav(e,'/shop?mood=thoughtful-planner',navigate)}>The Thoughtful Planner</a></div></details>
        <details className="bk-mpdd"><summary className="bk-mplink bk-mpsum">Gifting Studio<span className="bk-mpchev">+</span></summary><div className="bk-mpitems"><a href="/gifting-studio" className="bk-mpitem" onClick={e=>nav(e,'/gifting-studio',navigate)}>Gifting Studio</a><a href="/the-gifting-edit" className="bk-mpitem" onClick={e=>nav(e,'/the-gifting-edit',navigate)}>The Gifting Edit</a><a href="/gifting-studio" className="bk-mpitem" onClick={e=>nav(e,'/gifting-studio',navigate)}>Keepsake boxes</a></div></details>
        <a href="/makers" className="bk-mplink" onClick={e=>nav(e,'/makers',navigate)}>Meet the Makers</a>
        <details className="bk-mpdd"><summary className="bk-mplink bk-mpsum">Our World<span className="bk-mpchev">+</span></summary><div className="bk-mpitems"><a href="/journal" className="bk-mpitem" onClick={e=>nav(e,'/journal',navigate)}>The Journal</a><a href="/dil-se-duniya-tak" className="bk-mpitem" onClick={e=>nav(e,'/dil-se-duniya-tak',navigate)}>Dil Se Duniya Tak</a><a href="/events" className="bk-mpitem" onClick={e=>nav(e,'/events',navigate)}>Event Spaces</a><a href="/buzz-lab" className="bk-mpitem" onClick={e=>nav(e,'/buzz-lab',navigate)}>The Buzz Lab</a><a href="/about" className="bk-mpitem" onClick={e=>nav(e,'/about',navigate)}>About us</a></div></details>
        <div className="bk-mpfoot"><a href="/account" onClick={e=>nav(e,'/account',navigate)}>Account</a><a href="/track" onClick={e=>nav(e,'/track',navigate)}>Track an order</a><a href={whatsappUrl()} target="_blank" rel="noopener noreferrer">WhatsApp us</a></div>
      </nav>}</header>
    </>
  );
}

/** Firework lights over the top of the footer (bug #12). */
function FooterFireworks() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => (ref.current ? startFireworks(ref.current) : undefined), []);
  return <canvas ref={ref} aria-hidden="true" data-testid="footer-fireworks" style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: -1 }} />;
}

/** Sleeping Bea, carried over from the approved template footers (which are removed at runtime). */
function FooterSleepingBee() {
  const stroke = { fill: 'none', stroke: '#4A3B33', strokeWidth: 1.1, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  return (
    <div className="bk-footbee" aria-hidden="true">
      <span className="bk-footbee-body">
        <span className="bk-footbee-shadow" />
        <span className="bk-footbee-breathe">
          <svg viewBox="0 0 84 76" width="100%" height="100%" style={{ overflow: 'visible', display: 'block' }}>
            <path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(36 22) rotate(-24) scale(1.5)" fill="rgba(255,253,249,.88)" stroke="#B08A55" strokeWidth="0.60" strokeLinejoin="round" />
            <path d="M0 3 C -5 -4, -12 1, 0 11 C 12 1, 5 -4, 0 3 Z" transform="translate(50 20) rotate(18) scale(1.3)" fill="rgba(255,253,249,.88)" stroke="#B08A55" strokeWidth="0.69" strokeLinejoin="round" />
            <defs><clipPath id="bk-footbee-clip"><ellipse cx="44" cy="46" rx="25" ry="21" /></clipPath></defs>
            <ellipse cx="44" cy="46" rx="25" ry="21" fill="#F7D97A" />
            <g clipPath="url(#bk-footbee-clip)">
              <path d="M22 22 C 17 36, 17 56, 22 70 L29 70 C 24 56, 24 36, 29 22 Z M34 22 C 29 36, 29 56, 34 70 L41 70 C 36 56, 36 36, 41 22 Z" fill="#752F43" />
              <ellipse cx="56" cy="36" rx="9" ry="5" fill="#FFF1C2" opacity=".7" />
            </g>
            <ellipse cx="44" cy="46" rx="25" ry="21" {...stroke} />
            <path d="M19.5 46 l-6 2 l6 2" {...stroke} fill="#752F43" />
            <path d="M54 27 C 52 19, 49 14, 46 11 M62 28 C 64 20, 68 15, 72 13" {...stroke} />
            <circle cx="45.5" cy="10.5" r="2.6" fill="#F7D97A" />
            <circle cx="72.5" cy="12.5" r="2.6" fill="#F7D97A" />
            <path d="M52.5 44 q2.6 2.4 5.2 0 M61.5 44 q2.6 2.4 5.2 0" fill="none" stroke="#2A211D" strokeWidth="1.3" strokeLinecap="round" />
            <ellipse cx="51.5" cy="50" rx="3.2" ry="2.1" fill="#F2A7A7" opacity=".8" />
            <ellipse cx="68" cy="50" rx="3" ry="2" fill="#F2A7A7" opacity=".8" />
            <path d="M57.5 50 q2.2 2.4 4.4 0" fill="none" stroke="#2A211D" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M36 65 l-2 5 M45 67 v5 M54 65 l2 5" {...stroke} />
          </svg>
        </span>
      </span>
      <span className="bk-footbee-z bk-footbee-z1">z</span>
      <span className="bk-footbee-z bk-footbee-z2">z</span>
      <span className="bk-footbee-z bk-footbee-z3">Z</span>
    </div>
  );
}

function PublicFooter({ navigate }: { navigate: (path: string) => void; siteDocument: SiteDocument; siteSettingsActive: boolean }) {
  const year = new Date().getFullYear();
  return (
    <footer className="bk-footer" style={{ position: 'relative', isolation: 'isolate' }}>
      <FooterFireworks />
      <FooterSleepingBee />
      <div className="bk-footbrand">
        <p className="bk-footname" style={{ lineHeight: 0 }}><img src={LOGO.cream} alt="Baksa Tales" width={204} height={60} style={{ height: 60, width: 'auto', display: 'block' }} /></p>
        <p lang="hi" className="bk-footdevanagari">दिल से दुनिया तक</p>
        <p className="bk-footline">Beautiful things. Remarkable makers. Stories worth sharing.</p>
        <p className="bk-footsub">A curated world of handmade discoveries, thoughtful gifting and independent Indian makers.</p>
      </div>
      <div className="bk-footgrid">
        <div><p className="bk-foothead">Shop</p><div className="bk-footlinks"><a href="/shop" className="bk-fl" onClick={e=>nav(e,'/shop',navigate)}>The Baksa Edit</a><a href="/shop?sort=new" className="bk-fl" onClick={e=>nav(e,'/shop?sort=new',navigate)}>New arrivals</a><a href="/shop?sort=best" className="bk-fl" onClick={e=>nav(e,'/shop?sort=best',navigate)}>Best sellers</a><a href="/shop#moods" className="bk-fl" onClick={e=>nav(e,'/shop',navigate)}>Shop by mood</a><a href="/shop?wishlist=1" className="bk-fl" onClick={e=>nav(e,'/shop?wishlist=1',navigate)}>Wishlist</a></div></div>
        <div><p className="bk-foothead">Gifting</p><div className="bk-footlinks"><a href="/gifting-studio" className="bk-fl" onClick={e=>nav(e,'/gifting-studio',navigate)}>Gifting Studio</a><a href="/the-gifting-edit" className="bk-fl" onClick={e=>nav(e,'/the-gifting-edit',navigate)}>The Gifting Edit</a><a href="/gifting-studio" className="bk-fl" onClick={e=>nav(e,'/gifting-studio',navigate)}>Keepsake boxes</a><a href="/account" className="bk-fl" onClick={e=>nav(e,'/account',navigate)}>Gift reminders</a></div></div>
        <div><p className="bk-foothead">Makers</p><div className="bk-footlinks"><a href="/makers" className="bk-fl" onClick={e=>nav(e,'/makers',navigate)}>Meet the makers</a><a href="/sell" className="bk-fl" onClick={e=>nav(e,'/sell',navigate)}>Sell with Baksa</a><a href="/maker/sign-in" className="bk-fl" onClick={e=>nav(e,'/maker/sign-in',navigate)}>Maker sign in</a></div></div>
        <div><p className="bk-foothead">Our world</p><div className="bk-footlinks"><a href="/about" className="bk-fl" onClick={e=>nav(e,'/about',navigate)}>About us</a><a href="/dil-se-duniya-tak" className="bk-fl" onClick={e=>nav(e,'/dil-se-duniya-tak',navigate)}>Dil Se Duniya Tak</a><a href="/events" className="bk-fl" onClick={e=>nav(e,'/events',navigate)}>Event Spaces</a><a href="/buzz-lab" className="bk-fl" onClick={e=>nav(e,'/buzz-lab',navigate)}>The Buzz Lab</a><a href="/journal" className="bk-fl" onClick={e=>nav(e,'/journal',navigate)}>The Journal</a></div></div>
        <div><p className="bk-foothead">Help</p><div className="bk-footlinks"><a href="/faqs" className="bk-fl" onClick={e=>nav(e,'/faqs',navigate)}>FAQs</a><a href="/track" className="bk-fl" onClick={e=>nav(e,'/track',navigate)}>Track an order</a><a href="/shipping" className="bk-fl" onClick={e=>nav(e,'/shipping',navigate)}>Shipping</a><a href="/returns" className="bk-fl" onClick={e=>nav(e,'/returns',navigate)}>Returns and refunds</a><a href="/contact" className="bk-fl" onClick={e=>nav(e,'/contact',navigate)}>Contact us</a></div></div>
        <div><p className="bk-foothead">Policies</p><div className="bk-footlinks"><a href="/terms" className="bk-fl" onClick={e=>nav(e,'/terms',navigate)}>Terms and conditions</a><a href="/privacy" className="bk-fl" onClick={e=>nav(e,'/privacy',navigate)}>Privacy</a><a href="/cookies" className="bk-fl" onClick={e=>nav(e,'/cookies',navigate)}>Cookies</a><a href="/disclaimer" className="bk-fl" onClick={e=>nav(e,'/disclaimer',navigate)}>Disclaimer</a></div></div>
      </div>
      <div className="bk-footwa">
        <p className="bk-footwacopy">New tales, maker stories and Kala Sam&#257;gam news, <em>on WhatsApp.</em></p>
        <a href="/home" className="bk-footwabtn" onClick={e=>nav(e,'/home',navigate)}>Be the first to know &#8594;</a>
      </div>
      <div className="bk-footbase">
        <span>&#169; {year} Baksa Tales &middot; <a className="bk-fl" href="mailto:hello@baksatales.com">hello@baksatales.com</a></span>
        <span className="bk-footsocial"><a className="bk-fl" href="https://www.instagram.com/baksatales/" target="_blank" rel="noopener noreferrer">Instagram</a><a className="bk-fl" href={whatsappUrl()} target="_blank" rel="noopener noreferrer">WhatsApp</a></span>
      </div>
    </footer>
  );
}

function ApprovedRoutes() {
  const [location, navigate] = useLocation();
  const search = useSearch();
  // Real catalogue and checkout only once the server reports sales enabled.
  const live = useSyncExternalStore(subscribeLive, isLiveMode);
  const liveSettled = useSyncExternalStore(subscribeLive, isLiveSettled);
  useEffect(() => { void initLiveMode(); }, []);
  const siteQuery = useGetSite();
  const [localSiteDocument, setLocalSiteDocument] = useState(readLocalSitePreview);
  useEffect(() => {
    const refreshLocal = () => setLocalSiteDocument(readLocalSitePreview());
    const onPreviewDocument = (event: Event) => {
      const value = (event as CustomEvent<SiteDocument | null>).detail;
      setLocalSiteDocument(value || readLocalSitePreview());
    };
    window.addEventListener('storage', refreshLocal);
    window.addEventListener('bt:site-preview-document', onPreviewDocument);
    return () => {
      window.removeEventListener('storage', refreshLocal);
      window.removeEventListener('bt:site-preview-document', onPreviewDocument);
    };
  }, []);
  useEffect(() => { setLocalSiteDocument(readLocalSitePreview()); }, [location]);
  // A new page starts at its top (bug #9: opening a product from low on a page landed at its footer).
  const shownPathRef = useRef(location);
  useEffect(() => {
    if (shownPathRef.current !== location && !window.location.hash) window.scrollTo({ top: 0 });
    shownPathRef.current = location;
  }, [location]);
  const remoteSiteActive = Boolean((siteQuery.data?.revision ?? 0) > 0);
  const siteDocument = localSiteDocument ?? (remoteSiteActive ? siteQuery.data?.document : undefined) ?? STARTER_SITE_DOCUMENT;
  const siteSettingsActive = Boolean(localSiteDocument || remoteSiteActive);
  const publicTheme = siteThemeStyle(siteDocument, siteSettingsActive);
  const directBea = location === '/bea' || location === '/finder';
  const pageLocation = directBea ? '/' : location;
  const autoOpenKey = directBea ? `${location}?${search}` : '';
  const autoOpenDetail = directBea ? { step: Math.max(0, Number(new URLSearchParams(search).get('step') ?? '1') - 1) } : {};

  useEffect(() => {
    if (directBea) navigate('/');
  }, [directBea, navigate]);

  // 301 redirects: old URLs → new canonical paths
  const REDIRECTS: Record<string, string> = {
    '/sellwithus': '/sell', '/refund-option': '/returns', '/sayhello': '/contact',
    '/curated-brands': '/makers', '/aboutus': '/about', '/blog': '/journal',
    '/order-tracking': '/track', '/my-account': '/account',
    '/best-seller': '/shop?sort=best', '/new-arrivals': '/shop?sort=new',
    '/gifting-studio/corporate': '/the-gifting-edit', '/corporate': '/the-gifting-edit', '/kala-samagam': '/events',
    '/academy': '/buzz-lab', '/gift-finder': '/home',
    '/shop-cart': '/shop',
  };
  const redirectTo = REDIRECTS[location]
    ?? (location.startsWith('/vendors/') ? `/makers/${location.slice('/vendors/'.length)}` : null)
    ?? (location.startsWith('/blog/') ? `/journal/${location.slice('/blog/'.length)}` : null);
  useEffect(() => {
    if (redirectTo) navigate(redirectTo, { replace: true });
  }, [redirectTo, navigate]);
  if (redirectTo) return null;

  // Wait for live mode to settle so the old portal never flashes before the new account.
  if ((location === '/account' || location.startsWith('/account/')) && !liveSettled) return null;
  if (
    location === '/reset-password' ||
    (!live && (location === '/account' || location.startsWith('/account/')))
  ) {
    return <BaksaApp />;
  }
  if (location === '/blog' || location.startsWith('/blog/')) {
    return <div className="bt-site-theme" style={publicTheme} {...siteThemeAttributes(siteDocument, siteSettingsActive)}><PublicPageHeader navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} /><SampleBlog path={location} /><PublicFooter navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} /><BeaWidget /><InformationDialog /></div>;
  }
  const STUB_ROUTES: Record<string, React.ReactNode> = {};
  const stubContent = STUB_ROUTES[location];
  if (stubContent) {
    return (
      <div className="bt-site-theme" style={publicTheme} {...siteThemeAttributes(siteDocument, siteSettingsActive)}>
        <PublicPageHeader navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} />
        {stubContent}
        <BagDrawer />
        <BeaWidget />
        <InformationDialog />
        {!live && <SampleNote inline />}
        <PublicFooter navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} />
      </div>
    );
  }
  return (
    <div className="bt-site-theme" style={publicTheme} {...siteThemeAttributes(siteDocument, siteSettingsActive)}>
      {pageLocation !== '/' && !pageLocation.startsWith('/admin') && !isMakerPortal(pageLocation) && !pageLocation.startsWith('/studio') && <PublicPageHeader navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} />}
      {/* Landing page on phones (bug #7): the site's own phone header instead of the design's computer header. */}
      {pageLocation === '/' && <div className="bt-landing-phone-header"><PublicPageHeader navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} /></div>}
      <TemplatePage key={`${pageLocation}:${live ? 'live' : 'sample'}${!liveSettled && (pageLocation.startsWith('/product/') || pageLocation.startsWith('/checkout')) ? ':pending' : ''}`} path={pageLocation} search={directBea ? '' : search} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} />
      {!pageLocation.startsWith('/admin') && !isMakerPortal(pageLocation) && !pageLocation.startsWith('/studio') && <BagDrawer />}
      {!pageLocation.startsWith('/admin') && !isMakerPortal(pageLocation) && !pageLocation.startsWith('/studio') && <BeaWidget autoOpenKey={autoOpenKey} autoOpenDetail={autoOpenDetail} />}
      <InformationDialog />
      <WelcomePopup location={location} />
      {pageLocation !== '/' && !pageLocation.startsWith('/admin') && !isMakerPortal(pageLocation) && !pageLocation.startsWith('/studio') && !live && <SampleNote inline />}
      {pageLocation !== '/' && !pageLocation.startsWith('/design') && !pageLocation.startsWith('/admin') && !isMakerPortal(pageLocation) && !pageLocation.startsWith('/studio') && <PublicFooter navigate={navigate} siteDocument={siteDocument} siteSettingsActive={siteSettingsActive} />}
    </div>
  );
}
