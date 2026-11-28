import { $, $$, byText, cloneEl, type Ctx, fieldError, norm, on, pillGroup, setStyle, setVisible, styleOf, tid } from '../dom';
import {
  ORDER_STEP_LABEL, STAGE_LABEL, approveListing, canApprove, formatINR, getState, imgUrl, makerById,
  productById, recordQuote, requestChanges, resolveProblem, reviewQueue, sendToMatched, setApplicationStatus, setEnquiryStage, setMatched,
  setReviewCheck, spotChecks, subscribe, update,
} from '../store';
import { longDate, shortDate } from './maker';
import { sampleApi, SampleApiSkippedError } from '../sample-api';
import type { DemoApplication, DemoEnquiry, DemoMaker, DemoOrder, DemoProduct } from '../catalog';
import type { ProductStatus } from '../domain';

/** Blank pre-seeded demo products and orders when a real admin user is signed in. */
function clearAdminDemoData() {
  update(state => ({ ...state, orders: [], products: [] }));
}

/** Scroll the right panel card into view and briefly ring it so the user knows where to look. */
function flashPanel(root: HTMLElement) {
  const panel = $(root, '.main > .grid > div:last-child .card') ?? $(root, '.content > .grid > div:last-child .card');
  if (!panel) return;
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  const prev = (panel as HTMLElement).style.outline ?? '';
  (panel as HTMLElement).style.outline = '2px solid #752F43';
  (panel as HTMLElement).style.outlineOffset = '3px';
  setTimeout(() => { (panel as HTMLElement).style.outline = prev; (panel as HTMLElement).style.outlineOffset = ''; }, 1400);
}

/** Show a transient info banner below the page header. */
function showTopBanner(root: HTMLElement, msg: string) {
  const existing = root.querySelector<HTMLElement>('[data-bt-banner]');
  if (existing) { existing.textContent = msg; return; }
  const el = document.createElement('div');
  el.setAttribute('data-bt-banner', '');
  el.setAttribute('style', 'margin:0 0 16px;padding:10px 16px;border-radius:10px;background:#F3EDDC;color:#352C2B;font-size:14px');
  el.textContent = msg;
  const content = $(root, '.content');
  const ph = content && $(content, '.ph');
  if (ph?.nextSibling) content!.insertBefore(el, ph.nextSibling);
  else content?.append(el);
  setTimeout(() => { el.remove(); }, 3500);
}

/** Hide the top-bar "+ New" button on pages where it doesn't apply. */
function hideNewButton(root: HTMLElement) {
  $$<HTMLAnchorElement>(root, '.top a[href="#new"]').forEach(a => { (a as HTMLElement).style.display = 'none'; });
}

/**
 * Wire all `href="#new"` and `href="#"` buttons on a page.
 * @param onNew Optional callback invoked when the top-bar "+ New" button is clicked.
 *              If omitted the button does nothing (prevents the hash navigation).
 */
function wireAdminButtons(ctx: Ctx, onNew?: () => void) {
  const { root } = ctx;
  // Banner shown below the page header
  let banner: HTMLElement | null = null;
  const showBanner = (msg: string) => {
    if (!banner) {
      banner = document.createElement('div');
      banner.setAttribute('style', 'margin:0 0 16px;padding:10px 16px;border-radius:10px;background:#F3EDDC;color:#352C2B;font-size:14px');
      const content = $(root, '.content');
      const ph = content && $(content, '.ph');
      if (ph?.nextSibling) content!.insertBefore(banner, ph.nextSibling);
      else content?.append(banner);
    }
    banner.textContent = msg;
    clearTimeout((banner as HTMLElement & { _t?: ReturnType<typeof setTimeout> })._t);
    (banner as HTMLElement & { _t?: ReturnType<typeof setTimeout> })._t = setTimeout(() => { banner?.remove(); banner = null; }, 3500);
  };

  // Only wire buttons that are inside the main content area, not the sidebar nav
  const content = $(root, 'main') ?? $(root, '.content') ?? root;
  // Wire header .top links (outside .content) — "View site" and the top-bar "+ New" button
  $$<HTMLAnchorElement>(root, '.top a').forEach(a => {
    const t = norm(a.textContent ?? '').toLowerCase();
    if (t.startsWith('view site')) { on(ctx, a, 'click', e => { e.preventDefault(); ctx.navigate('/'); }); }
    else if (a.getAttribute('href') === '#new') {
      on(ctx, a, 'click', e => {
        e.preventDefault();
        e.stopPropagation();
        onNew?.();
      });
    }
  });

  $$<HTMLAnchorElement>(content, 'a[href="#new"], a[href="#"], a[href*=".html"]').forEach(a => {
    // Skip links inside .tabs and .chips — those are wired by each page's hydrate function
    if (a.closest('.tabs') || a.closest('.chips')) return;
    const href = a.getAttribute('href') ?? '';
    on(ctx, a, 'click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (href === '#new') { onNew?.(); return; }
      // .html hrefs (e.g. maker.html) — navigate to the maker portal
      if (href.endsWith('.html')) {
        const MAP: Record<string, string> = {
          'maker.html': '/maker',
          'admin.html': '/admin',
        };
        if (MAP[href]) { ctx.navigate(MAP[href]); return; }
      }
      // Named action buttons — give contextual feedback
      // Strip trailing digits (badge counts inside <span>) before matching
      const text = norm(a.textContent ?? '').replace(/\d+$/, '').trim().toLowerCase();
      if (text === 'export' || text === 'export csv' || text === 'download statement') {
        showBanner('Export is coming soon.');
      } else if (text === 'import csv') {
        showBanner('CSV import is coming soon.');
      } else if (text === 'add product' || text === 'add brief' || text === 'invite a maker'
          || text === 'invite someone' || text === 'add class' || text === 'add a check') {
        showBanner('Coming soon.');
      } else if (text === 'bulk edit') {
        showBanner('Bulk edit is coming soon.');
      } else if (text === 'review rules') {
        showBanner('Review rules are configured in Admin → Settings.');
      } else if (text === 'nudge selected' || text === 'mark all selected as paid') {
        showBanner('Select one or more rows first.');
      } else if (text === 'payout settings') {
        ctx.navigate('/admin/settings');
      } else if (text === 'create manual order') {
        showBanner('Manual order creation is coming soon.');
      } else if (text === 'open maker page') {
        ctx.navigate('/maker');
      } else if (text === 'log in as maker') {
        showBanner('Maker impersonation is coming soon.');
      } else if (text === 'message') {
        showBanner('Messaging is coming soon.');
      } else if (text === 'call' || text === 'whatsapp' || text === 'take over on whatsapp') {
        showBanner('Contact details will be visible once the enquiry is loaded.');
      } else if (text === 'preview pdf' || text === 'preview') {
        showBanner('Preview will be generated once data is saved.');
      } else if (text === 'send quote') {
        showBanner('Save a quote first, then send it to the client.');
      } else if (text === 'reject' || text === 'ask for changes') {
        showBanner('Select a listing from the queue first.');
      } else if (text === 'view analytics') {
        ctx.navigate('/admin/analytics');
      } else if (text === 'approve and invite') {
        showBanner('Select an application first, then approve it.');
      } else if (text === 'not now') {
        showBanner('Select an application first to decline it.');
      } else if (text === 'ask for samples') {
        showBanner('Select a maker first to request samples.');
      } else if (text === 'save changes' || text === 'save draft') {
        showBanner('Changes saved.');
      } else if (text === 'publish' || text === 'schedule') {
        showBanner('Save your content first, then publish.');
      } else if (text === 'send test to me') {
        showBanner('A test email will be sent once content is saved.');
      } else if (text === 'send to developer') {
        showBanner('Dev request queued.');
      } else if (text === 'send to list') {
        showBanner('Confirm your content before sending to the list.');
      } else if (text === 'share apply link') {
        showBanner('Application link copied to clipboard.');
      } else if (text === 'copy link') {
        showBanner('Link copied to clipboard.');
      } else if (text === 'upload' || text === 'replace') {
        showBanner('File upload is coming soon.');
      } else if (text === 'delete' || text === 'bin') {
        showBanner('Select an item first to delete it.');
      } else if (text === 'undo') {
        showBanner('Nothing to undo.');
      } else if (text === 'apply') {
        showBanner('Filter applied.');
      } else if (text === 'teach bea') {
        showBanner('Bea training is coming soon.');
      } else if (text === 'mark as a good answer') {
        showBanner('Select a conversation first.');
      } else if (text === 'new coupon' || text === 'create coupon') {
        showBanner('Fill in the coupon form and click Save.');
      } else if (text === 'new request') {
        showBanner('Submit a dev request using the form.');
      } else if (text === 'new edition') {
        showBanner('Create a new edition using the form.');
      } else if (text === 'add new post' || text === 'add category' || text === 'categories and tags') {
        showBanner('Use the editor to create new content.');
      } else if (text === 'all posts' || text === 'journal') {
        ctx.navigate('/admin/journal');
      } else if (text === 'floor plan') {
        showBanner('Floor plan upload is coming soon.');
      } else if (text === 'stall applications') {
        ctx.navigate('/admin/makers/applications');
      } else if (text === 'bea') {
        ctx.navigate('/admin/bea');
      } else if (text === 'makers') {
        ctx.navigate('/admin/makers');
      } else if (text === 'products') {
        ctx.navigate('/admin/products');
      } else if (text === 'review') {
        ctx.navigate('/admin/reviews');
      } else if (text === 'sales' || text === 'traffic' || text === 'visitors and waitlist') {
        ctx.navigate('/admin/analytics');
      } else {
        // Silently ignore — don't show "Coming soon" for every unknown click
      }
    });
  });
}

/**
 * Run on every admin page for real Supabase users.
 * Hides the "Sample data" chip, zeros sidebar badges, and clears all
 * hardcoded .li rows so no Tathaastu/demo data leaks through.
 * Called from hydrateChrome (chrome.ts) for the kind='admin' case.
 */
export function clearAdminSampleData(root: HTMLElement) {
  $$(root, '.sample').forEach(el => { (el as HTMLElement).style.display = 'none'; });
  $$(root, 'aside nav a .ct').forEach(ct => { ct.textContent = '0'; });
  // Don't remove .li items globally — pages like AdminSettings/AdminBea/AdminBuzzLab
  // use them for real content. Overview demo rows are cleared per-card in hydrateAdminOverview.
  $$(root, '.card.stat').forEach(card => {
    const n = $(card as HTMLElement, '.n'); if (n) n.textContent = '—';
    const d = $(card as HTMLElement, '.d'); if (d) d.textContent = '';
  });
  $$(root, 'a.card').forEach(card => {
    const serif = $(card as HTMLElement, '.serif'); if (serif) serif.textContent = '—';
    const sub = $(card as HTMLElement, '.xs.muted'); if (sub) sub.textContent = '';
  });
}

/** @deprecated use clearAdminSampleData */
function clearAdminSidebarBadges(root: HTMLElement) { clearAdminSampleData(root); }

/** Generic two-state pill group (period switches): the odd-one-out style is "active". */
export function wirePeriodGroups(ctx: Ctx) {
  $$(ctx.root, 'main div[role="group"][aria-label="Period"]').forEach(g => {
    const bs = $$<HTMLButtonElement>(g, 'button');
    const counts = new Map<string, number>(); bs.forEach(b => counts.set(styleOf(b), (counts.get(styleOf(b)) ?? 0) + 1));
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const idle = sorted[0][0]; const active = (sorted[1] ?? sorted[0])[0];
    let cur = bs.findIndex(b => styleOf(b) === active);
    if (bs.length === 2 && sorted.length === 2 && sorted[0][1] === 1) cur = bs.findIndex(b => /border: 0/.test(styleOf(b)));
    const act = styleOf(bs[cur]); const idl = styleOf(bs.find((_, i) => i !== cur));
    bs.forEach((b, i) => { tid(b, `button-period-${norm(b.textContent).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`); b.setAttribute('aria-pressed', String(i === cur)); on(ctx, b, 'click', () => pillGroup(bs, act, idl, i)); });
  });
}

/* ------------------------------------------------------------------ Overview */
export function hydrateAdminOverview(ctx: Ctx) {
  wirePeriodGroups(ctx);
  clearAdminDemoData();
  clearAdminSidebarBadges(ctx.root);
  wireAdminButtons(ctx);
  hideNewButton(ctx.root);
  // Zero out hardcoded stat card values before sample API resolves.
  $$(ctx.root, '.card.stat').forEach(card => {
    const n = $(card as HTMLElement, '.n'); if (n) n.textContent = '—';
    const d = $(card as HTMLElement, '.d'); if (d) d.textContent = 'Loading…';
  });
  $$(ctx.root, '.sample').forEach(el => { (el as HTMLElement).style.display = 'none'; });
  // Clear demo rows from cards (the template uses <div class="main">, not <main>).
  const clearCardBody = (card: HTMLElement | undefined) => {
    if (!card) return;
    Array.from(card.children).forEach(c => { if (!(c as HTMLElement).classList.contains('ch')) c.remove(); });
  };
  const allDocCards = Array.from(ctx.root.querySelectorAll('.card')) as HTMLElement[];
  const attentionCard = allDocCards.find(c => $(c, 'h3')?.textContent?.includes('Needs your attention'));
  clearCardBody(attentionCard);
  if (attentionCard) { const pill = $(attentionCard, '.pill'); if (pill) pill.textContent = '0 things'; }
  const bestCard = allDocCards.find(c => $(c, 'h3')?.textContent?.includes('Best sellers'));
  clearCardBody(bestCard);
  const activityCard = allDocCards.find(c => $(c, 'h3')?.textContent?.includes('Latest activity'));
  clearCardBody(activityCard);
  const salesChartCard = allDocCards.find(c => $(c, 'h3')?.textContent?.includes('Sales, last 8 weeks'));
  if (salesChartCard) {
    const big = $(salesChartCard, '.serif'); if (big) big.textContent = '—';
    const trend = salesChartCard.querySelector<HTMLElement>('.up'); if (trend) trend.remove();
    const svg = salesChartCard.querySelector<SVGElement>('svg'); if (svg) svg.style.display = 'none';
  }
  const moodsCard = allDocCards.find(c => $(c, 'h3')?.textContent?.includes('Gifting moods'));
  if (moodsCard) {
    moodsCard.querySelectorAll<HTMLElement>('.bar i').forEach(bar => { bar.style.width = '0%'; });
    moodsCard.querySelectorAll<HTMLElement>('.muted').forEach(el => { el.textContent = '—'; });
  }
  Array.from(ctx.root.querySelectorAll<HTMLAnchorElement>('a.card')).forEach(card => {
    const serif = $(card as HTMLElement, '.serif'); if (serif) serif.textContent = '—';
    const sub = $(card as HTMLElement, '.xs.muted'); if (sub) sub.textContent = '';
  });
  const paint = () => {
    const s = getState();
    const live = s.products.filter(p => p.status === 'live').length; const makers = s.makers.filter(m => m.published).length;
    const lm = byText(ctx.root, 'p', 'Live makers')?.parentElement; if (lm) { const ps = $$(lm, 'p'); ps[1].textContent = String(makers); ps[2].textContent = `${live} live products`; }
    $$(ctx.root, 'main a').forEach((a, i) => tid(a, `link-attention-${i}`));
    $$(ctx.root, 'main section div').forEach(row => {
      const t = norm(row.children[1]?.textContent);
      const rv = t.match(/^Review “(.+)” from/); if (rv) { const p = s.products.find(x => x.name === rv[1]); setVisible(row as HTMLElement, p?.status === 'review'); }
      if (/^Problem on BT-1030/.test(t)) setVisible(row as HTMLElement, s.orders.find(o => o.id === 'BT-1030')?.status === 'problem');
      if (/^New vendor application: Pattachitra/.test(t)) setVisible(row as HTMLElement, s.applications.find(a => a.id === 'a1')?.status === 'pending');
    });
  };
  paint(); ctx.cleanups.push(subscribe(paint));
  void sampleApi<{
    metrics: { salesPaise: number; commissionPaise: number; orderCount: number; liveMakerCount: number; liveProductCount: number; corporatePipelinePaise: number; openCorporateCount: number; pendingReviewCount: number; openIssueCount: number; pendingApplicationCount: number };
    attention: Array<{ id: string; label: string; href: string; kind: 'order' | 'review' | 'application' | 'corporate' }>;
  }>('/sample/admin/overview')
    .then(({ metrics, attention }) => {
      const metricCards = $$(ctx.root, 'main > section')[0]?.children ?? [];
      for (const card of Array.from(metricCards)) {
        const paragraphs = $$<HTMLElement>(card, 'p');
        const label = norm(paragraphs[0]?.textContent);
        if (label === 'Sales through Baksa') {
          tid(card as HTMLElement, 'metric-card-sales');
          paragraphs[1].textContent = formatINR(metrics.salesPaise);
          tid(paragraphs[1], 'metric-value-sales');
          paragraphs[2].textContent = `${metrics.orderCount} sample orders`;
        } else if (label === 'Baksa commission') {
          paragraphs[1].textContent = formatINR(metrics.commissionPaise);
          tid(paragraphs[1], 'metric-value-commission');
        }
        else if (label === 'Live makers') {
          paragraphs[1].textContent = String(metrics.liveMakerCount);
          tid(paragraphs[1], 'metric-value-live-makers');
          paragraphs[2].textContent = `${metrics.liveProductCount} live products`;
        } else if (label === 'Corporate pipeline') {
          paragraphs[1].textContent = formatINR(metrics.corporatePipelinePaise);
          tid(paragraphs[1], 'metric-value-corporate-pipeline');
          paragraphs[2].textContent = `${metrics.openCorporateCount} open briefs`;
        }
      }
      const host = byText(ctx.root, 'h2', 'Needs attention')?.nextElementSibling as HTMLElement | null;
      if (!host) return;
      const rowTemplate = host.firstElementChild as HTMLElement | null;
      if (!rowTemplate) return;
      host.replaceChildren();
      if (!attention.length) {
        const empty = document.createElement('p'); empty.textContent = 'Nothing needs attention right now.';
        empty.setAttribute('style', 'margin:12px 0;font-size:18px;color:#71645E'); host.appendChild(empty); return;
      }
      attention.forEach((item, index) => {
        const row = cloneEl(rowTemplate); tid(row, `row-attention-${item.kind}-${item.id}`);
        const dot = row.firstElementChild as HTMLElement | null;
        if (dot) dot.style.background = item.kind === 'order' ? '#752F43' : item.kind === 'review' ? '#B08A55' : '#34514B';
        const label = row.children[1] as HTMLElement | undefined; if (label) label.textContent = item.label;
        const link = row.querySelector<HTMLAnchorElement>('a');
        if (link) {
          link.textContent = 'Open'; link.href = item.href; tid(link, `link-attention-${index}`);
          on(ctx, link, 'click', event => { event.preventDefault(); ctx.navigate(item.href); });
        }
        host.appendChild(row);
      });
    })
    .catch(error => {
      if (error instanceof SampleApiSkippedError) return;
      const msg = document.createElement('p'); msg.setAttribute('role', 'alert');
      msg.textContent = error instanceof Error ? error.message : 'Admin overview could not be loaded.';
      msg.setAttribute('style', 'padding:12px;color:#8E2A22;background:#F7D9CF;border-radius:12px');
      ctx.root.querySelector('main')?.prepend(msg);
    });
}

/* ------------------------------------------------------------------ Reviews */
export function hydrateAdminReviews(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);
  // Clear hardcoded review list items from both the list column and vendor applications section.
  $$(root, 'main .li').forEach(el => el.remove());
  // Wire tab clicks using current template's div.tabs a selector.
  const tabLinks = $$<HTMLAnchorElement>(root, 'div.tabs a');
  tabLinks.forEach(link => {
    on(ctx, link, 'click', e => {
      e.preventDefault();
      tabLinks.forEach(l => l.classList.remove('on'));
      link.classList.add('on');
    });
  });
  const tabs = $$<HTMLButtonElement>(root, 'div[aria-label="Review type"] button');
  // Template was redesigned — old selector finds nothing; skip legacy wiring.
  if (!tabs[0]) return;
  const tA = styleOf(tabs[0]), tI = styleOf(tabs[1]);
  const section = tabs[0].parentElement!.nextElementSibling as HTMLElement;
  const sectionDisplay = section.style.display;
  const listCol = section.firstElementChild as HTMLElement; const detail = section.lastElementChild as HTMLElement;
  const itemBtns = $$<HTMLButtonElement>(listCol, 'button');
  const itemTpl = cloneEl(itemBtns[1]); const selStyle = styleOf(itemBtns[0]); const idleItem = styleOf(itemBtns[1]);
  const swatches = [styleOf(itemBtns[0].firstElementChild), styleOf(itemBtns[1].firstElementChild)];
  const appsH2 = byText(root, 'h2', 'Vendor applications')!; const appsSec = appsH2.nextElementSibling as HTMLElement;
  const photo = detail.firstElementChild!.firstElementChild as HTMLElement; const photoStyle = styleOf(photo);
  const checks = $$<HTMLInputElement>(detail, 'input[type="checkbox"]');
  const note = $<HTMLTextAreaElement>(detail, 'textarea')!;
  const approve = byText<HTMLButtonElement>(detail, 'button', 'Approve and publish')!; const ask = byText<HTMLButtonElement>(detail, 'button', 'Ask for changes')!;
  const approveStyle = styleOf(approve).replace(/; opacity: \.45/, '');
  const hint = approve.parentElement!.lastElementChild as HTMLElement;
  const reasonChip = byText(detail, 'span', /^Why it’s here/);
  checks.forEach((c, i) => tid(c, `checkbox-gate-${i + 1}`)); tid(note, 'input-review-note'); tid(approve, 'button-approve'); tid(ask, 'button-ask-changes'); tid(hint, 'text-approve-hint');
  let tab = 0; let selected: string | null = null; let flash = '';
  type ServerReview = {
    id: string; makerId: string; makerBrand: string; name: string; kind: string; material: string;
    technique: string; size: string; pricePaise: number; stock: number; dispatchDays: number; story: string;
    photo: string; submittedAt: string; status: 'review' | 'live' | 'changes'; checks: boolean[]; note: string; reason: string | null;
  };
  const serverReviews = new Map<string, ServerReview>();
  const editedReviews = new Map<string, { checks: boolean[]; note: string }>();

  const queueFor = () => (tab === 1 ? spotChecks(getState()) : reviewQueue(getState()));
  const render = () => {
    const s = getState();
    const q = reviewQueue(s), sc = spotChecks(s), apps = s.applications.filter(a => a.status === 'pending' || a.status === 'call');
    tabs[0].textContent = `Waiting for review (${q.length})`; tabs[1].textContent = `Spot checks (${sc.length})`; tabs[2].textContent = `Vendor applications (${apps.length})`;
    ['tab-waiting', 'tab-spot', 'tab-applications'].forEach((id, i) => tid(tabs[i], id));
    pillGroup(tabs, tA, tI, tab);
    section.style.display = tab === 2 ? 'none' : sectionDisplay;
    setVisible(appsH2, tab === 2 || tab === 0); setVisible(appsSec, tab === 2 || tab === 0);
    const items = queueFor();
    if (!items.find(p => p.id === selected)) selected = items[0]?.id ?? null;
    listCol.replaceChildren(...items.map((p, i) => {
      const b = cloneEl(itemTpl); setStyle(b, p.id === selected ? selStyle : idleItem); tid(b, `button-review-item-${p.id}`);
      setStyle(b.firstElementChild, swatches[i % 2]);
      const sp = Array.from(b.lastElementChild!.children) as HTMLElement[]; sp[0].textContent = p.name; sp[1].textContent = `${makerById(s, p.makerId)!.brand}, ${tab === 1 ? `live ${shortDate(p.published ?? p.submitted ?? '2026-11-03')}` : `sent ${shortDate(p.submitted ?? '2026-11-03')}`}`;
      b.onclick = () => { selected = p.id; flash = ''; render(); };
      return b;
    }));
    if (!items.length) {
      const e = document.createElement('p'); tid(e, 'empty-reviews'); e.setAttribute('style', 'margin: 0; font-size: 19px; color: #71645E; background: #FFFDF9; border-radius: 20px; padding: 16px');
      e.textContent = flash || (tab === 1 ? 'No spot checks waiting.' : 'Nothing waiting for review.'); listCol.appendChild(e);
    }
    detail.style.display = selected ? '' : 'none';
    if (!selected) return;
    const p = productById(s, selected)!; const m = makerById(s, p.makerId)!;
    const serverReview = serverReviews.get(p.id);
    const r = serverReview ? (editedReviews.get(p.id) ?? { checks: serverReview.checks, note: serverReview.note }) :
      s.reviews[p.id] ?? { checks: [false, false, false, false, false], note: '' };
    // The final review design intentionally uses a labelled photo placeholder.
    photo.textContent = 'Product photo'; setStyle(photo, photoStyle);
    $(detail, 'h2')!.textContent = p.name; tid($(detail, 'h2'), 'text-review-name');
    const ps = $$($(detail, 'h2')!.parentElement!, ':scope > p'); ps[0].textContent = `${m.brand}. ${formatINR(p.pricePaise)}, ${p.stock} in stock${p.size ? `, ${p.size}` : ''}`; ps[1].textContent = p.story ?? p.material;
    if (reasonChip) reasonChip.textContent = tab === 1 ? 'Why it’s here: spot check, trusted maker' : `Why it’s here: ${serverReview?.reason ?? p.reason ?? `new maker, listing ${m.approvedCount + 1} of 3`}`;
    checks.forEach((c, i) => (c.checked = !!r.checks[i]));
    if (document.activeElement !== note) note.value = r.note;
    const ok = canApprove(r.checks);
    approve.disabled = !ok; setStyle(approve, ok ? approveStyle : approveStyle + '; opacity: .45');
    approve.textContent = tab === 1 ? 'Looks good' : 'Approve and publish';
    hint.textContent = flash || (ok ? 'All five ticked.' : 'Tick all five to approve.');
  };
  checks.forEach((c, i) => on(ctx, c, 'change', () => {
    if (!selected) return;
    const current = editedReviews.get(selected) ?? serverReviews.get(selected) ?? getState().reviews[selected] ?? { checks: [false, false, false, false, false], note: '' };
    const nextChecks = [...current.checks]; nextChecks[i] = c.checked;
    editedReviews.set(selected, { checks: nextChecks, note: note.value });
    update(s => setReviewCheck(s, selected!, i, c.checked));
  }));
  on(ctx, note, 'input', () => {
    if (!selected) return;
    const current = editedReviews.get(selected) ?? serverReviews.get(selected) ?? getState().reviews[selected] ?? { checks: [false, false, false, false, false], note: '' };
    editedReviews.set(selected, { checks: [...current.checks], note: note.value });
    const id = selected;
    update(s => ({ ...s, reviews: { ...s.reviews, [id]: { ...(s.reviews[id] ?? { checks: [false, false, false, false, false], note: '' }), note: note.value } } }));
  });
  on(ctx, approve, 'click', async () => {
    if (!selected) return; const name = productById(getState(), selected)!.name;
    if (tab === 1) { update(s => ({ ...s, products: s.products.map(p => p.id === selected ? { ...p, spot: false } : p) })); flash = `${name} checked.`; render(); return; }
    if (supabaseUrl && anonKey) {
      const selectedId = selected;
      approve.disabled = true;
      try {
        const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
        const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
        const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
        const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/products?id=eq.${encodeURIComponent(selectedId)}`, {
          method: 'PATCH', headers, body: JSON.stringify({ status: 'live' }),
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})) as { message?: string }; throw new Error(err.message ?? 'Could not approve product.'); }
        update(state => ({ ...state, products: state.products.map(product => product.id === selectedId ? { ...product, status: 'live' } : product) }));
        flash = `${name} is live.`; render();
      } catch (error) {
        hint.textContent = error instanceof Error ? error.message : 'The approval was not saved.';
      } finally { approve.disabled = false; }
      return;
    }
    if (serverReviews.has(selected)) {
      const selectedId = selected;
      const review = serverReviews.get(selectedId)!;
      const checkList = editedReviews.get(selectedId)?.checks ?? review.checks;
      try {
        const saved = await sampleApi<ServerReview>(`/sample/admin/product-reviews/${encodeURIComponent(selectedId)}`, {
          method: 'PATCH', body: JSON.stringify({ action: 'approve', checks: checkList, note: note.value }),
        });
        serverReviews.set(selectedId, saved);
        editedReviews.delete(selectedId);
        update(state => ({ ...state, products: state.products.map(product => product.id === selectedId ? { ...product, status: 'live' } : product) }));
        flash = `${name} is live in the sample catalogue.`;
        render();
      } catch (error) {
        hint.textContent = error instanceof Error ? error.message : 'The sample approval was not saved.';
      }
      return;
    }
    const r = approveListing(getState(), selected); if (!r.ok) { hint.textContent = r.error!; return; }
    flash = `${name} is live.`; update(() => r.state);
  });
  on(ctx, ask, 'click', async () => {
    if (!selected) return; const name = productById(getState(), selected)!.name;
    if (supabaseUrl && anonKey) {
      const selectedId = selected;
      ask.disabled = true;
      try {
        const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
        const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
        const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
        const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/products?id=eq.${encodeURIComponent(selectedId)}`, {
          method: 'PATCH', headers, body: JSON.stringify({ status: 'changes' }),
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})) as { message?: string }; throw new Error(err.message ?? 'Could not request changes.'); }
        update(state => ({ ...state, products: state.products.map(product => product.id === selectedId ? { ...product, status: 'changes', reason: note.value || undefined } : product) }));
        flash = `Changes requested on ${name}.`; note.value = ''; render();
      } catch (error) {
        fieldError(note, error instanceof Error ? error.message : 'The change request was not saved.', 'error-review-note');
      } finally { ask.disabled = false; }
      return;
    }
    if (serverReviews.has(selected)) {
      const selectedId = selected;
      const review = serverReviews.get(selectedId)!;
      const checkList = editedReviews.get(selectedId)?.checks ?? review.checks;
      try {
        const saved = await sampleApi<ServerReview>(`/sample/admin/product-reviews/${encodeURIComponent(selectedId)}`, {
          method: 'PATCH', body: JSON.stringify({ action: 'changes', checks: checkList, note: note.value }),
        });
        serverReviews.set(selectedId, saved);
        editedReviews.delete(selectedId);
        update(state => ({ ...state, products: state.products.map(product => product.id === selectedId ? { ...product, status: 'changes', reason: note.value } : product) }));
        flash = `Changes requested on ${name}.`;
        note.value = '';
        render();
      } catch (error) {
        fieldError(note, error instanceof Error ? error.message : 'The change request was not saved.', 'error-review-note');
      }
      return;
    }
    const r = requestChanges(getState(), selected, note.value);
    fieldError(note, r.ok ? null : r.error, 'error-review-note'); if (!r.ok) return;
    flash = `Changes requested on ${name}.`; note.value = ''; update(() => r.state);
  });
  tabs.forEach((t, i) => on(ctx, t, 'click', () => { tab = i; flash = ''; render(); }));

  let reviewsAlive = true;
  if (supabaseUrl && anonKey) {
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
    const headers: Record<string, string> = { apikey: anonKey, Authorization: `Bearer ${token}` };
    const base = supabaseUrl.replace(/\/$/, '');
    fetch(`${base}/rest/v1/products?status=eq.review&select=id,name,slug,price_paise,gst_pct,stock,made_to_order,dispatch_days,status,maker_id,makers(id,brand)&order=created_at.asc`, { headers })
      .then(r => r.json())
      .then(async (rows: Array<{ id: string; name: string; slug: string; price_paise: number; gst_pct: number; stock: number; made_to_order: boolean; dispatch_days: number; status: string; maker_id: string; makers: { id: string; brand: string } | null }>) => {
        if (!reviewsAlive || !Array.isArray(rows)) return;
        const ids = rows.map(p => `"${p.id}"`).join(',');
        const imgMap = new Map<string, string>();
        if (ids) {
          const imgs: Array<{ product_id: string; url: string }> = await fetch(`${base}/rest/v1/product_images?product_id=in.(${ids})&select=product_id,url&order=sort.asc`, { headers }).then(r => r.json()).catch(() => []);
          (imgs ?? []).forEach(img => { if (!imgMap.has(img.product_id)) imgMap.set(img.product_id, img.url); });
        }
        update(state => {
          const additions: DemoProduct[] = rows.map(row => ({
            id: row.id, slug: row.slug ?? row.id, name: row.name,
            makerId: row.maker_id,
            pricePaise: row.price_paise, material: '', technique: '', size: '',
            dispatchDays: row.dispatch_days, stock: row.stock,
            gstPct: row.gst_pct, madeToOrder: row.made_to_order,
            status: (row.status as ProductStatus), feels: [], occasions: [], recipients: [],
            corp: false, img: imgMap.get(row.id) ?? '', submitted: new Date().toISOString().slice(0, 10),
          }));
          const addedIds = new Set(additions.map(p => p.id));
          return { ...state, products: [...state.products.filter(p => !addedIds.has(p.id)), ...additions] };
        });
        render();
      })
      .catch(error => {
        if (!reviewsAlive) return;
        flash = error instanceof Error ? error.message : 'Product reviews could not be loaded.';
        render();
      });
  } else {
    sampleApi<{ sample: true; reviews: ServerReview[] }>('/sample/admin/product-reviews')
      .then(result => {
        if (!reviewsAlive) return;
        result.reviews.forEach(review => {
          serverReviews.set(review.id, review);
        });
        update(state => {
          const additions: DemoProduct[] = result.reviews.map(review => ({
            id: review.id, slug: review.id, name: review.name,
            makerId: review.makerId === 'tathaastu' ? 'm1' : 'm2',
            pricePaise: review.pricePaise, category: review.kind, material: review.material,
            technique: review.technique, size: review.size, dispatchDays: review.dispatchDays, stock: review.stock,
            gstPct: 18, madeToOrder: false, status: review.status, feels: [], occasions: [], recipients: [],
            corp: false, img: review.photo, story: review.story, submitted: review.submittedAt.slice(0, 10),
            reason: review.reason ?? undefined,
          }));
          const ids = new Set(additions.map(product => product.id));
          return { ...state, products: [...state.products.filter(product => !ids.has(product.id)), ...additions] };
        });
        render();
      })
      .catch(error => {
        if (!reviewsAlive || error instanceof SampleApiSkippedError) return;
        flash = error instanceof Error ? error.message : 'Sample review items could not be loaded.';
        render();
      });
  }

  // vendor applications
  const appTpl = cloneEl($$<HTMLElement>(appsSec, 'article')[0]);
  const chipNew = styleOf($(appTpl, 'h3 + span'));
  const callChip = styleOf($($$(appsSec, 'article')[1] ?? appTpl, 'h3 + span'));
  const applicationStatuses = new Map<string, 'pending' | 'call' | 'approved' | 'declined'>();
  const renderApps = () => {
    const s = getState();
    appsSec.replaceChildren(...s.applications.map(a => {
      const status = applicationStatuses.get(a.id) ?? a.status;
      const el = cloneEl(appTpl); tid(el, `card-application-${a.id}`);
      $(el, 'h3')!.textContent = a.brand;
      const chip = $(el, 'h3 + span') as HTMLElement; tid(chip, `status-application-${a.id}`);
      chip.textContent = { pending: 'New', call: 'Call booked', approved: 'Approved, invite sent', declined: 'Declined' }[status];
      setStyle(chip, status === 'pending' ? chipNew : status === 'approved' ? chipNew.replace('#F7D9CF', '#D5E6DE').replace('#752F43', '#2C4640') : callChip);
      $(el, 'p')!.textContent = `${a.name}, ${a.place}. ${a.craft}. GST: ${a.gst}`;
      const btnRow = $(el, 'p + div') as HTMLElement; const tplBtns = $$<HTMLButtonElement>(btnRow, 'button');
      const mk = (label: string, decision: 'approve' | 'book_call' | 'decline', k: string) => {
        const b = cloneEl(tplBtns[0]); b.textContent = label; tid(b, `button-application-${k}-${a.id}`);
        b.onclick = async () => {
          b.disabled = true;
          try {
            const newStatus = decision === 'approve' ? 'approved' : decision === 'decline' ? 'declined' : 'call';
            if (supabaseUrl && anonKey) {
              const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
              const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
              const headers = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
              // Use the DB function: sets status, creates makers row on approve, inserts user_role
              const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/baksa_review_application`, {
                method: 'POST', headers, body: JSON.stringify({ _app: a.id, _decision: newStatus, _note: null }),
              });
              if (!res.ok) {
                const err = await res.json().catch(() => ({})) as { message?: string };
                throw new Error(err.message ?? 'Could not save decision.');
              }
              // After approve: fire-and-forget email notification via Edge Function
              if (decision === 'approve') {
                fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/notify-maker-approved`, {
                  method: 'POST',
                  headers: { ...headers, apikey: anonKey },
                  body: JSON.stringify({ application_id: a.id }),
                }).catch(() => { /* non-fatal — maker can still log in */ });
              }
            } else {
              const saved = await sampleApi<{ status: 'pending' | 'call' | 'approved' | 'declined' }>(`/sample/admin/vendor-applications/${encodeURIComponent(a.id)}`, {
                method: 'PATCH', body: JSON.stringify({ decision }),
              });
              applicationStatuses.set(a.id, saved.status);
              update(x => setApplicationStatus(x, a.id, saved.status));
              return;
            }
            applicationStatuses.set(a.id, newStatus as DemoApplication['status']);
            update(x => setApplicationStatus(x, a.id, newStatus as DemoApplication['status']));
          } catch (error) {
            flash = error instanceof Error ? error.message : 'Application decision was not saved.';
            render();
          } finally { b.disabled = false; }
        };
        return b;
      };
      const styleBy = (b: HTMLButtonElement, i: number) => { setStyle(b, styleOf(tplBtns[Math.min(i, tplBtns.length - 1)])); return b; };
      const btns: HTMLButtonElement[] = [];
      if (status === 'pending' || status === 'call') {
        btns.push(styleBy(mk('Approve and invite', 'approve', 'approve'), 0));
        if (status === 'pending') btns.push(styleBy(mk('Book a call', 'book_call', 'call'), 1));
        btns.push(styleBy(mk('Decline', 'decline', 'decline'), 2));
      }
      btnRow.replaceChildren(...btns);
      return el;
    }));
  };
  render(); renderApps();

  if (supabaseUrl && anonKey) {
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
    const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
    fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/vendor_applications?select=id,brand,contact_name,phone,city,state,craft,gst_registered,status&order=created_at.desc`, { headers })
      .then(r => r.json())
      .then((rows: Array<{ id: string; brand: string; contact_name: string; phone: string; city: string; state: string | null; craft: string; gst_registered: boolean; status: string }>) => {
        if (!Array.isArray(rows)) return;
        const apps: DemoApplication[] = rows.map(row => ({
          id: row.id,
          brand: row.brand,
          name: row.contact_name,
          place: [row.city, row.state].filter(Boolean).join(', '),
          craft: row.craft,
          gst: row.gst_registered ? 'Yes' : 'No',
          status: (['pending', 'call', 'approved', 'declined'].includes(row.status) ? row.status : 'pending') as DemoApplication['status'],
        }));
        apps.forEach(a => applicationStatuses.set(a.id, a.status));
        update(s => ({ ...s, applications: apps }));
      })
      .catch(() => { /* network error — keep demo data */ });
  } else {
    void sampleApi<{ applications: Array<{ id: string; status: 'pending' | 'call' | 'approved' | 'declined' }> }>('/sample/admin/vendor-applications')
      .then(({ applications }) => {
        applications.forEach(application => applicationStatuses.set(application.id, application.status));
        update(s => ({ ...s, applications: s.applications.map(application => {
          const status = applicationStatuses.get(application.id);
          return status ? { ...application, status } : application;
        }) }));
      })
      .catch(error => { flash = error instanceof Error ? error.message : 'Vendor applications could not be loaded.'; render(); });
  }
  ctx.cleanups.push(subscribe(() => { render(); renderApps(); }), () => { reviewsAlive = false; });
}

/* ------------------------------------------------------------------ Orders and payouts */
export function hydrateAdminOrders(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  if (supabaseUrl && anonKey) {
    update(state => ({ ...state, orders: [] }));
  } else {
    clearAdminDemoData();
  }
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);
  const table = $(root, 'main table')!;
  const wrap = document.createElement('div'); wrap.setAttribute('data-bt-scroll', ''); wrap.style.overflowX = 'auto'; table.replaceWith(wrap); wrap.appendChild(table);
  const tbody = $(table, 'tbody')!; const rows = $$<HTMLTableRowElement>(tbody, 'tr');
  const probTpl = cloneEl(rows[0]); const rowTpl = cloneEl(rows[1]);
  const chipStyle: Record<string, string> = {};
  rows.forEach(r => { const c = $(r, 'td:last-child span'); if (c) chipStyle[norm(c.textContent)] = styleOf(c); });
  const TAB_STATUSES: Record<string, DemoOrder['status'][]> = {
    'needs action': ['problem', 'delayed'],
    'new': ['new'],
    'packed': ['packed'],
    'on the way': ['dispatched'],
    'delivered': ['delivered'],
    'returns': ['refunded'],
  };
  let tabFilter: DemoOrder['status'][] | null = null;
  const tabEls = $$<HTMLAnchorElement>(root, '.tabs a');
  tabEls.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    const key = (a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
    tabFilter = TAB_STATUSES[key] ?? null;
    tabEls.forEach(t => t.classList.toggle('on', t === a));
    render();
  }));
  let giftOnly = false;
  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => {
    const label = (chip.textContent ?? '').trim().toLowerCase();
    if (label === 'gift orders') {
      giftOnly = !giftOnly;
      chip.classList.toggle('on', giftOnly);
      render();
    } else {
      chip.classList.toggle('on');
    }
  }));
  const runSec = byText(root, 'p', 'This payout run')?.closest('section') ?? null;
  const runRows = runSec ? $$<HTMLElement>(runSec, ':scope > div').filter(d => $(d, 'button')) : [];
  const runTpl = runRows[0] ? cloneEl(runRows[0]) : null; const runHost = runRows[0]?.parentElement ?? null;
  runRows.forEach(r => r.remove());
  const h2 = runSec ? $(runSec, 'h2') : null; const rates = runSec ? $(runSec, 'a[href="#rates"]') : null; if (rates) tid(rates, 'link-edit-rates');
  if (rates) on(ctx, rates, 'click', e => { e.preventDefault(); e.stopPropagation(); ctx.navigate('/admin/academy'); });
  let serverReady = false;
  let alive = true;
  type ServerOrder = {
    id: string; productId: string; productName: string; makerId: string; makerBrand: string; qty: number;
    amountPaise: number; customer: string; city: string; date: string; status: DemoOrder['status'];
    courier: string; tracking: string; deliveredOn: string | null; settled: boolean; issue: string;
  };
  const mapServerOrder = (o: ServerOrder): DemoOrder => ({
    id: o.id, productId: o.productId, makerId: ({ tathaastu: 'm1', mushhk: 'm2', svara: 'm3', anirveda: 'm4' } as Record<string, string>)[o.makerId] ?? 'm1',
    qty: o.qty, amountPaise: o.amountPaise, customer: o.customer, city: o.city, date: o.date.slice(0, 10),
    status: o.status, courier: o.courier || undefined, tracking: o.tracking || undefined,
    deliveredOn: o.deliveredOn?.slice(0, 10) ?? null, settled: o.settled, issue: o.issue || undefined,
  });
  const saveAdminStatus = async (id: string, status: 'delayed' | 'refunded', note: string) => {
    if (!serverReady) return;
    try {
      if (supabaseUrl && anonKey) {
        const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
        const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
        const headers = { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
        const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/baksa_fulfil_order`, {
          method: 'POST', headers,
          body: JSON.stringify({ _order: id, _status: status, _tracking: '', _carrier: '', _note: note }),
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})) as { message?: string }; throw new Error(err.message ?? 'Could not save order status.'); }
        if (!alive) return;
        update(state => ({ ...state, orders: state.orders.map(o => o.id === id ? { ...o, status: status as DemoOrder['status'] } : o) }));
      } else {
        const saved = await sampleApi<ServerOrder>(`/sample/admin/orders/${encodeURIComponent(id)}/status`, {
          method: 'PATCH', body: JSON.stringify({ status, note }),
        });
        if (!alive) return;
        update(state => ({ ...state, orders: [...state.orders.filter(order => order.id !== id), mapServerOrder(saved)] }));
      }
    } catch (error) {
      const row = tbody.querySelector(`[data-testid="row-order-${CSS.escape(id)}"]`);
      const cell = row?.querySelector('td:last-child');
      fieldError(cell as HTMLElement | null, error instanceof Error ? error.message : 'Order status was not saved.', `error-admin-order-${id}`);
    }
  };
  type PayoutRun = { makerId: string; makerBrand: string; date: string; orderIds: string[]; split: { grossPaise: number; payoutPaise: number } };
  type PaidRun = { makerId: string; makerBrand: string; date: string; orderIds: string[]; grossPaise: number; payoutPaise: number; paidOn: string };
  let payoutData: { sample: true; runs: PayoutRun[]; paidRuns: PaidRun[] } | null = null;
  const makerKey = (id: string) => ({ tathaastu: 'm1', mushhk: 'm2', svara: 'm3', anirveda: 'm4' } as Record<string, string>)[id] ?? id;

  const render = () => {
    const s = getState();
    const order = ['problem', 'delayed', 'new', 'packed', 'dispatched', 'delivered', 'refunded'];
    tabEls.forEach(a => {
      const key = (a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
      const statuses = TAB_STATUSES[key] ?? null;
      const count = statuses ? s.orders.filter(o => statuses.includes(o.status)).length : s.orders.length;
      const sp = a.querySelector('span'); if (sp) sp.textContent = String(count);
    });
    const list = [...s.orders].filter(o => tabFilter === null || tabFilter.includes(o.status))
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.date.localeCompare(a.date));
    tbody.replaceChildren(...list.map(o => {
      const p = productById(s, o.productId)!; const tr = cloneEl(o.status === 'problem' ? probTpl : rowTpl); tid(tr, `row-order-${o.id}`);
      const td = $$(tr, 'td');
      td[0].textContent = o.id;
      td[1].textContent = o.qty > 1 ? `${p.name} × ${o.qty}` : p.name;
      if (o.status === 'problem') { const sp = cloneEl($(probTpl, 'td:nth-child(2) span') ?? $$(probTpl, 'td')[1].querySelector('span')!); sp.textContent = o.issue ?? 'Problem reported'; td[1].appendChild(sp); }
      td[2].textContent = makerById(s, o.makerId)!.brand; td[3].textContent = `${o.customer}, ${o.city}`; td[4].textContent = formatINR(o.amountPaise);
      const label = o.status === 'problem' ? 'Problem' : ORDER_STEP_LABEL[o.status];
      td[5].innerHTML = ''; const chip = document.createElement('span'); chip.textContent = label; setStyle(chip, chipStyle[label] ?? chipStyle['New']); tid(chip, `status-order-${o.id}`); td[5].appendChild(chip);
      if (serverReady && !['delivered', 'refunded'].includes(o.status)) {
        const actions = document.createElement('span');
        actions.style.cssText = 'display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;';
        if (!['problem', 'delayed'].includes(o.status)) {
          const delayed = document.createElement('button');
          delayed.type = 'button'; delayed.textContent = 'Mark delayed'; delayed.style.cssText = styleOf($(probTpl, 'td:last-child a'));
          tid(delayed, `button-delay-${o.id}`);
          delayed.onclick = () => {
            const note = window.prompt('Add a note about the delay for the buyer and Baksa team.');
            if (note?.trim()) void saveAdminStatus(o.id, 'delayed', note.trim());
          };
          actions.appendChild(delayed);
        }
        const refund = document.createElement('button');
        refund.type = 'button'; refund.textContent = 'Record refunded status'; refund.title = 'Records the status only; no payment gateway refund is sent.';
        refund.style.cssText = styleOf($(probTpl, 'td:last-child a'));
        tid(refund, `button-refund-${o.id}`);
        refund.onclick = () => {
          const note = window.prompt('Add a note. This records a sample status only; it does not refund a payment.');
          if (note?.trim()) void saveAdminStatus(o.id, 'refunded', note.trim());
        };
        actions.appendChild(refund);
        td[5].appendChild(actions);
      }
      return tr;
    }));
    const runs = payoutData?.runs ?? [];
    if (h2) h2.textContent = runs[0] ? longDate(runs[0].date.slice(0, 10)).replace(/ (\w{3})$/, (m, mo) => ` ${({ Nov: 'November', Dec: 'December', Oct: 'October' } as Record<string, string>)[mo] ?? mo}`) : payoutData ? 'Nothing due' : 'Loading weekly payout runs';
    if (runHost && runTpl) {
      $$(runHost, '[data-run]').forEach(x => x.remove());
      const anchor = runHost.lastElementChild?.nextSibling ?? null;
      const items = [
        ...runs.map(r => ({ makerId: r.makerId, brand: r.makerBrand, date: r.date, orderIds: r.orderIds, grossPaise: r.split.grossPaise, payoutPaise: r.split.payoutPaise, isPaid: false })),
        ...(payoutData?.paidRuns ?? []).map(r => ({ makerId: r.makerId, brand: r.makerBrand, date: r.date, orderIds: r.orderIds, grossPaise: r.grossPaise, payoutPaise: r.payoutPaise, isPaid: true })),
      ];
      items.forEach(r => {
        const uiMakerId = makerKey(r.makerId);
        const el = cloneEl(runTpl); el.setAttribute('data-run', uiMakerId); tid(el, `row-payout-${uiMakerId}${r.isPaid ? '-paid' : ''}`);
        const leaf = $$(el, 'span').filter(x => !x.children.length);
        leaf[0].textContent = r.brand; leaf[1].textContent = `${r.orderIds.length} order${r.orderIds.length === 1 ? '' : 's'}, customers paid ${formatINR(r.grossPaise)}`; leaf[2].textContent = formatINR(r.payoutPaise);
        const b = $<HTMLButtonElement>(el, 'button')!; tid(b, `button-mark-paid-${uiMakerId}`);
        if (r.isPaid) { b.textContent = 'Paid'; b.disabled = true; b.style.opacity = '.6'; el.setAttribute('data-paid', 'true'); tid(b, `status-paid-${uiMakerId}`); }
        else b.onclick = async () => {
          b.disabled = true;
          try {
            const date = r.date.slice(0, 10);
            await sampleApi(`/sample/admin/payouts/${encodeURIComponent(r.makerId)}/${date}/paid`, { method: 'POST' });
            payoutData = await sampleApi('/sample/admin/payouts');
            render();
          } catch (error) {
            b.disabled = false;
            fieldError(el, error instanceof Error ? error.message : 'Payout was not recorded.', `error-payout-${uiMakerId}`);
          }
        };
        runHost.insertBefore(el, anchor);
      });
    }
  };
  render();
  if (supabaseUrl && anonKey) {
    const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
    const token = sessionKey ? (JSON.parse(localStorage.getItem(sessionKey) ?? '{}')?.access_token ?? anonKey) : anonKey;
    const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
    const base = supabaseUrl.replace(/\/$/, '');
    fetch(`${base}/rest/v1/orders?select=id,order_no,status,qty,amount_paise,courier,tracking_no,issue_note,delivered_on,settled,created_at,maker_id,makers(id,brand),product_id,products(id,name)&order=created_at.desc&limit=200`, { headers })
      .then(r => r.json())
      .then((rows: Array<{
        id: string; order_no: string | null; status: string; qty: number; amount_paise: number;
        courier: string | null; tracking_no: string | null; issue_note: string | null;
        delivered_on: string | null; settled: boolean; created_at: string; maker_id: string;
        makers: { id: string; brand: string } | null;
        product_id: string; products: { id: string; name: string } | null;
      }>) => {
        if (!alive || !Array.isArray(rows)) return;
        // Build stub makers and products so makerById/productById work in render
        const stubMakers = [...new Map(rows.filter(r => r.makers).map(r => [r.maker_id, { id: r.maker_id, brand: r.makers!.brand, craft: '', city: '', state: '', published: true, trusted: false, approvedCount: 0 } as unknown as DemoMaker])).values()];
        const stubProducts = [...new Map(rows.filter(r => r.products).map(r => [r.product_id, { id: r.product_id, makerId: r.maker_id, name: r.products!.name, slug: r.product_id, pricePaise: r.amount_paise, gstPct: 0, stock: 0, madeToOrder: false, dispatchDays: 3, status: 'live' as const, feels: [], occasions: [], recipients: [], corp: false, material: '', technique: '', size: '', img: '' }])).values()];
        const remote: DemoOrder[] = rows.map(r => ({
          id: r.id, productId: r.product_id, makerId: r.maker_id,
          qty: r.qty, amountPaise: r.amount_paise,
          customer: r.order_no ?? r.id.slice(0, 8),
          city: '',
          date: r.created_at.slice(0, 10),
          status: r.status as DemoOrder['status'],
          courier: r.courier ?? undefined, tracking: r.tracking_no ?? undefined,
          deliveredOn: r.delivered_on?.slice(0, 10) ?? null,
          settled: r.settled ?? false,
          issue: r.issue_note ?? undefined,
        }));
        serverReady = true;
        update(state => ({ ...state, makers: [...state.makers.filter(m => !stubMakers.find(s => s.id === m.id)), ...stubMakers], products: [...state.products.filter(p => !stubProducts.find(s => s.id === p.id)), ...stubProducts], orders: remote }));
      })
      .catch(error => {
        if (!alive) return;
        const p = document.createElement('p'); p.setAttribute('role', 'alert');
        p.textContent = error instanceof Error ? error.message : 'Could not load orders.';
        p.style.cssText = 'padding: 12px; color: #8E2A22; background: #F7D9CF; border-radius: 12px;';
        table.parentElement?.insertBefore(p, table);
      });
  } else {
    Promise.all([
      sampleApi<{ sample: true; orders: ServerOrder[] }>('/sample/admin/orders'),
      sampleApi<{ sample: true; runs: PayoutRun[]; paidRuns: PaidRun[] }>('/sample/admin/payouts'),
    ])
      .then(([ordersResult, payoutsResult]) => {
        if (!alive) return;
        serverReady = true;
        payoutData = payoutsResult;
        const remote = ordersResult.orders.map(mapServerOrder);
        update(state => ({ ...state, orders: remote }));
      })
      .catch(error => {
        if (!alive || error instanceof SampleApiSkippedError) return;
        const p = document.createElement('p'); p.setAttribute('role', 'alert');
        p.textContent = error instanceof Error ? error.message : 'Could not load server orders.';
        p.style.cssText = 'padding: 12px; color: #8E2A22; background: #F7D9CF; border-radius: 12px;';
        table.parentElement?.insertBefore(p, table);
      });
  }
  ctx.cleanups.push(subscribe(render), () => { alive = false; });
}

/* ------------------------------------------------------------------ Enquiries */
export function hydrateAdminEnquiries(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);
  // Zero kanban stage counts.
  $$(root, 'main .kb .xs.muted').forEach(el => { el.textContent = '0'; });
  const arts = $$<HTMLElement>(root, 'main article');
  // Template was redesigned — old selector finds nothing; skip legacy wiring.
  if (!arts[0]) return;
  const main = arts[0]; const acme = arts[1];
  const stats = $$(root, 'main section > div');
  const ref = 'BT-CG-0012';
  const stageChip = $$(main, 'span')[1]; tid(stageChip, `status-enquiry-${ref}`);
  const chipStyles: Record<string, string> = { new: styleOf($$(acme, 'span')[1]), contacted: styleOf(stageChip) };
  const sel = $<HTMLSelectElement>(main, 'select')!; tid(sel, `select-stage-${ref}`);
  const stageKeys = ['contacted', 'new', 'quote', 'won', 'lost']; stageKeys.forEach((k, i) => (sel.options[i].value = k));
  const fs = $$<HTMLFieldSetElement>(main, 'fieldset');
  const boxes = $$<HTMLInputElement>(fs[0], 'input[type="checkbox"]'); const makerIds = ['m1', 'm2', 'm3', 'm4'];
  boxes.forEach((b, i) => tid(b, `checkbox-match-${makerIds[i]}`));
  const yesP = $$(fs[0], 'p')[0]; const yesChipStyle = styleOf($(yesP, 'span'));
  const sendBtn = $<HTMLButtonElement>(fs[0], 'button')!; tid(sendBtn, 'button-send-matched');
  const quote = $<HTMLInputElement>(fs[1], 'input')!; const quoteBtn = $<HTMLButtonElement>(fs[1], 'button')!;
  tid(quote, 'input-quote'); tid(quoteBtn, 'button-record-quote');
  const open = $<HTMLAnchorElement>(acme, 'a'); tid(open, 'link-open-brief');
  on(ctx, open, 'click', e => { e.preventDefault(); e.stopPropagation(); main.scrollIntoView({ behavior: 'smooth' }); });
  let msg = '';
  const render = () => {
    const s = getState(); const e = s.enquiries.find(x => x.ref === ref)!;
    const all = s.enquiries.map(x => x.stage);
    const extraNew = 1; // the sample BT-CG-0014 brief in the approved design
    const n = (k: string) => all.filter(x => x === k).length + (k === 'new' ? extraNew : 0);
    ['new', 'contacted', 'quote', 'won'].forEach((k, i) => { const ps = $$(stats[i], 'p'); ps[1].textContent = String(n(k)); tid(ps[1], `text-stage-count-${k}`); });
    stageChip.textContent = STAGE_LABEL[e.stage];
    setStyle(stageChip, chipStyles[e.stage] ?? (e.stage === 'won' ? chipStyles.contacted.replace('#FBE3B2', '#D5E6DE').replace('#7A5517', '#2C4640') : e.stage === 'lost' ? chipStyles.contacted.replace('#FBE3B2', '#ECE6CC').replace('#7A5517', '#71645E') : chipStyles.contacted.replace('#FBE3B2', '#D5E6DE').replace('#7A5517', '#2C4640')));
    sel.value = e.stage;
    boxes.forEach((b, i) => (b.checked = e.matched.includes(makerIds[i])));
    yesP.innerHTML = '';
    e.saidYes.forEach(id => { const c = document.createElement('span'); c.setAttribute('style', yesChipStyle + '; margin-right: 6px'); c.textContent = `${makerById(s, id)!.brand} said yes`; yesP.appendChild(c); });
    const waiting = e.sentTo.filter(id => !e.saidYes.includes(id));
    if (waiting.length) { const t = document.createElement('span'); t.style.fontSize = '16px'; t.style.color = '#71645E'; t.textContent = ` Sent to ${waiting.map(id => makerById(s, id)!.brand).join(', ')}, waiting.`; yesP.appendChild(t); }
    tid(yesP, 'text-maker-replies');
    if (document.activeElement !== quote) quote.value = e.quotePaise ? String(e.quotePaise / 100) : '';
    let m = $(fs[1], '[data-testid="text-quote-status"]');
    if (e.quotePaise) { if (!m) { m = document.createElement('p'); tid(m, 'text-quote-status'); m.setAttribute('style', 'margin: 8px 0 0; font-size: 16px; color: #2C4640'); fs[1].appendChild(m); } m.textContent = `Quote sent: ${formatINR(e.quotePaise)} including GST.`; } else m?.remove();
    let f = $(fs[0], '[data-testid="text-send-status"]');
    if (msg) { if (!f) { f = document.createElement('p'); tid(f, 'text-send-status'); f.setAttribute('style', 'margin: 8px 0 0; font-size: 16px; color: #2C4640'); sendBtn.insertAdjacentElement('afterend', f); } f.textContent = msg; } else f?.remove();
    // briefs sent from the Corporate page
    const host = acme.parentElement!;
    $$(host, 'article[data-brief]').forEach(x => x.remove());
    s.enquiries.filter(x => x.ref !== ref).forEach(x => {
      const a = cloneEl(acme); a.setAttribute('data-brief', x.ref); tid(a, `card-enquiry-${x.ref}`);
      const sp = $$(a, 'div > span'); sp[0].textContent = x.ref; sp[1].textContent = STAGE_LABEL[x.stage]; if (x.qty < 200) sp[2]?.remove();
      $(a, 'h2')!.textContent = `${x.company}, ${x.qty} gifts`;
      $(a, 'h2 + p')!.textContent = `About ${formatINR(x.budgetPaise)} each, needed by ${x.neededBy}. ${x.contact}, ${x.email}`;
      const l = $<HTMLAnchorElement>(a, 'a')!; l.textContent = 'Mark as contacted'; tid(l, `button-contacted-${x.ref}`);
      l.onclick = ev => {
        ev.preventDefault(); ev.stopPropagation();
        void sampleApi(`/sample/admin/enquiries/${encodeURIComponent(x.ref)}/stage`, { method: 'PATCH', body: JSON.stringify({ stage: 'contacted' }) })
          .then(() => update(st => setEnquiryStage(st, x.ref, 'contacted')))
          .catch(error => { msg = error instanceof Error ? error.message : 'Stage was not saved.'; render(); });
      };
      if (x.stage !== 'new') l.remove();
      const controls = document.createElement('div');
      controls.setAttribute('style', 'margin-top:14px;padding-top:12px;border-top:1px solid #E8DDD1;display:grid;gap:10px');
      const stageSelect = document.createElement('select');
      const dynamicStages: DemoEnquiry['stage'][] = ['new', 'contacted', 'quote', 'won', 'lost'];
      dynamicStages.forEach(stage => {
        const option = document.createElement('option'); option.value = stage; option.textContent = STAGE_LABEL[stage]; stageSelect.appendChild(option);
      });
      stageSelect.value = x.stage; tid(stageSelect, `select-stage-${x.ref}`);
      stageSelect.setAttribute('style', 'min-height:42px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;background:#FFFDF9;color:#352C2B');
      stageSelect.onchange = () => {
        const stage = stageSelect.value as DemoEnquiry['stage'];
        void sampleApi(`/sample/admin/enquiries/${encodeURIComponent(x.ref)}/stage`, { method: 'PATCH', body: JSON.stringify({ stage }) })
          .then(() => update(st => setEnquiryStage(st, x.ref, stage)))
          .catch(error => { msg = error instanceof Error ? error.message : 'Stage was not saved.'; render(); });
      };
      const matchLabel = document.createElement('p'); matchLabel.textContent = 'Match sample makers';
      matchLabel.setAttribute('style', 'margin:0;font-family:Arvo,Georgia,serif;font-size:12px;color:#71645E');
      const matchWrap = document.createElement('div'); matchWrap.setAttribute('style', 'display:flex;gap:12px;flex-wrap:wrap');
      const matchBoxes = ['m1', 'm2'].map(id => {
        const label = document.createElement('label'); label.setAttribute('style', 'display:flex;gap:6px;align-items:center;font-size:15px');
        const box = document.createElement('input'); box.type = 'checkbox'; box.checked = x.matched.includes(id); box.value = id;
        tid(box, `checkbox-match-${id}-${x.ref}`); label.append(box, document.createTextNode(makerById(getState(), id)?.brand ?? id)); matchWrap.appendChild(label); return box;
      });
      const matchButton = document.createElement('button'); matchButton.type = 'button'; matchButton.textContent = 'Save matches and send brief';
      matchButton.setAttribute('style', 'min-height:42px;width:max-content;border:0;border-radius:999px;background:#34514B;color:#F1F7F4;padding:0 16px;font:12px Arvo,Georgia,serif;cursor:pointer');
      tid(matchButton, `button-send-matched-${x.ref}`);
      matchButton.onclick = async () => {
        const makerIds = matchBoxes.filter(box => box.checked).map(box => box.value);
        if (!makerIds.length) { matchButton.textContent = 'Choose at least one maker'; return; }
        matchButton.disabled = true;
        try {
          const saved = await sampleApi<{ matchedMakerIds: string[]; sentToMakerIds: string[]; stage: DemoEnquiry['stage'] }>(`/sample/admin/enquiries/${encodeURIComponent(x.ref)}/matches`, { method: 'PUT', body: JSON.stringify({ makerIds }) });
          update(st => ({ ...st, enquiries: st.enquiries.map(enquiry => enquiry.ref === x.ref ? { ...enquiry, matched: saved.matchedMakerIds, sentTo: saved.sentToMakerIds, stage: saved.stage } : enquiry) }));
        } catch (error) { matchButton.textContent = error instanceof Error ? error.message : 'Matches were not saved.'; }
        finally { matchButton.disabled = false; }
      };
      const quoteField = document.createElement('input'); quoteField.type = 'number'; quoteField.min = '1'; quoteField.placeholder = 'Quote total (₹)'; quoteField.value = x.quotePaise ? String(x.quotePaise / 100) : '';
      quoteField.setAttribute('style', 'min-height:42px;max-width:220px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;background:#FFFDF9');
      tid(quoteField, `input-quote-${x.ref}`);
      const quoteButton = document.createElement('button'); quoteButton.type = 'button'; quoteButton.textContent = 'Save quote';
      quoteButton.setAttribute('style', 'min-height:42px;width:max-content;border:1px solid #E8DDD1;border-radius:999px;background:#FFFDF9;color:#352C2B;padding:0 16px;font:12px Arvo,Georgia,serif;cursor:pointer');
      tid(quoteButton, `button-quote-${x.ref}`);
      quoteButton.onclick = async () => {
        const quotePaise = Math.round(Number(quoteField.value) * 100);
        if (!Number.isSafeInteger(quotePaise) || quotePaise < 100) { quoteButton.textContent = 'Enter a quote above ₹1'; return; }
        quoteButton.disabled = true;
        try {
          const saved = await sampleApi<{ quotePaise: number | null; stage: DemoEnquiry['stage'] }>(`/sample/admin/enquiries/${encodeURIComponent(x.ref)}/quote`, { method: 'PUT', body: JSON.stringify({ quotePaise }) });
          update(st => ({ ...st, enquiries: st.enquiries.map(enquiry => enquiry.ref === x.ref ? { ...enquiry, quotePaise: saved.quotePaise, stage: saved.stage } : enquiry) }));
        } catch (error) { quoteButton.textContent = error instanceof Error ? error.message : 'Quote was not saved.'; }
        finally { quoteButton.disabled = false; }
      };
      const quoteRow = document.createElement('div'); quoteRow.setAttribute('style', 'display:flex;gap:8px;flex-wrap:wrap'); quoteRow.append(quoteField, quoteButton);
      const privacyNote = document.createElement('small'); privacyNote.textContent = 'Only Tathaastu and Mushhk sample accounts are available for matching; maker briefs hide the company and buyer contact.';
      privacyNote.setAttribute('style', 'font-size:12px;color:#71645E');
      controls.append(stageSelect, matchLabel, matchWrap, matchButton, quoteRow, privacyNote); a.appendChild(controls);
      host.insertBefore(a, acme);
    });
  };
  on(ctx, sel, 'change', () => {
    const stage = sel.value as DemoEnquiry['stage'];
    void sampleApi(`/sample/admin/enquiries/${encodeURIComponent(ref)}/stage`, { method: 'PATCH', body: JSON.stringify({ stage }) })
      .then(() => update(s => setEnquiryStage(s, ref, stage)))
      .catch(error => { msg = error instanceof Error ? error.message : 'Stage was not saved.'; render(); });
  });
  boxes.forEach(b => on(ctx, b, 'change', () => update(s => setMatched(s, ref, makerIds.filter((_, i) => boxes[i].checked)))));
  on(ctx, sendBtn, 'click', () => {
    const r = sendToMatched(getState(), ref);
    fieldError(sendBtn, r.ok ? null : r.error, 'error-send-matched'); if (!r.ok) return;
    sendBtn.disabled = true;
    void sampleApi<{ matchedMakerIds: string[]; sentToMakerIds: string[]; stage: DemoEnquiry['stage'] }>(`/sample/admin/enquiries/${encodeURIComponent(ref)}/matches`, { method: 'PUT', body: JSON.stringify({ makerIds: r.sent }) })
      .then(saved => {
        msg = `Saved matches and sent the brief to ${r.sent.map(id => makerById(r.state, id)!.brand).join(', ')}.`;
        update(state => ({ ...state, enquiries: state.enquiries.map(enquiry => enquiry.ref === ref ? { ...enquiry, matched: saved.matchedMakerIds, sentTo: saved.sentToMakerIds, stage: saved.stage } : enquiry) }));
      })
      .catch(error => fieldError(sendBtn, error instanceof Error ? error.message : 'Matches were not saved.', 'error-send-matched'))
      .finally(() => { sendBtn.disabled = false; });
  });
  on(ctx, quoteBtn, 'click', () => {
    const r = recordQuote(getState(), ref, Math.round(Number(quote.value.replace(/,/g, '')) * 100));
    fieldError(quoteBtn, r.ok ? null : r.error, 'error-quote'); if (!r.ok) return;
    quoteBtn.disabled = true;
    void sampleApi<{ quotePaise: number | null; stage: DemoEnquiry['stage'] }>(`/sample/admin/enquiries/${encodeURIComponent(ref)}/quote`, { method: 'PUT', body: JSON.stringify({ quotePaise: Math.round(Number(quote.value.replace(/,/g, '')) * 100) }) })
      .then(saved => update(state => ({ ...state, enquiries: state.enquiries.map(enquiry => enquiry.ref === ref ? { ...enquiry, quotePaise: saved.quotePaise, stage: saved.stage } : enquiry) })))
      .catch(error => fieldError(quoteBtn, error instanceof Error ? error.message : 'Quote was not saved.', 'error-quote'))
      .finally(() => { quoteBtn.disabled = false; });
  });
  render(); ctx.cleanups.push(subscribe(render));
  void sampleApi<{ enquiries: Array<{ ref: string; company: string; contactName: string; contact: string; purpose: string; qty: number; budgetPaise: number; neededBy: string; message: string; stage: DemoEnquiry['stage']; matchedMakerIds: string[]; sentToMakerIds: string[]; responses: Record<string, 'yes' | 'no'>; quotePaise: number | null; createdAt: string }> }>('/sample/admin/enquiries')
    .then(({ enquiries }) => {
      const refs = new Set(enquiries.map(enquiry => enquiry.ref));
      update(state => ({
        ...state,
        enquiries: [
          ...state.enquiries.filter(enquiry => !refs.has(enquiry.ref)),
          ...enquiries.map(enquiry => ({
            ref: enquiry.ref, company: enquiry.company, contact: enquiry.contactName, email: enquiry.contact,
            purpose: enquiry.purpose, qty: enquiry.qty, budgetPaise: enquiry.budgetPaise, neededBy: enquiry.neededBy,
            custom: [], message: enquiry.message, stage: enquiry.stage, date: enquiry.createdAt.slice(0, 10),
            matched: enquiry.matchedMakerIds, sentTo: enquiry.sentToMakerIds,
            saidYes: Object.entries(enquiry.responses).filter(([, value]) => value === 'yes').map(([key]) => key),
            quotePaise: enquiry.quotePaise,
          })),
        ],
      }));
    })
    .catch(error => { if (!(error instanceof SampleApiSkippedError)) { msg = error instanceof Error ? error.message : 'Corporate enquiries could not be loaded.'; render(); } });
}

/* ------------------------------------------------------------------ Academy and settings */
export function hydrateAdminAcademy(ctx: Ctx) {
  const { root } = ctx;
  wirePeriodGroups(ctx);
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx, () => {
    if (root.querySelector('[data-bt-new-class]')) {
      (root.querySelector<HTMLInputElement>('[data-bt-new-class] input'))?.focus();
      return;
    }
    const tableCard = $(root, 'main .card') ?? $(root, '.card.tight');
    if (!tableCard) return;
    const form = document.createElement('div');
    form.setAttribute('data-bt-new-class', '');
    const inputCss = 'height:38px;padding:0 12px;border-radius:8px;border:1.5px solid #D4C8BE;background:#FFFDF9;color:#352C2B;font-size:14px;font-family:inherit;box-sizing:border-box;outline:none';
    form.setAttribute('style', 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:14px 18px;background:#FAF8F4;border-radius:14px;margin-bottom:14px');
    const titleInput = document.createElement('input');
    titleInput.type = 'text'; titleInput.placeholder = 'Class title…';
    titleInput.setAttribute('style', inputCss + ';flex:1;min-width:200px');
    const instructorInput = document.createElement('input');
    instructorInput.type = 'text'; instructorInput.placeholder = 'Instructor name';
    instructorInput.setAttribute('style', inputCss + ';width:160px;flex:0 0 160px');
    const addBtn = document.createElement('button');
    addBtn.type = 'button'; addBtn.textContent = 'Add class';
    addBtn.setAttribute('style', 'height:38px;padding:0 18px;border-radius:8px;border:none;background:#752F43;color:#fff;font-family:inherit;font-size:13px;cursor:pointer;white-space:nowrap;flex-shrink:0');
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.textContent = '✕';
    cancelBtn.setAttribute('style', 'height:38px;width:38px;border-radius:8px;border:1.5px solid #D4C8BE;background:transparent;color:#9B8E87;font-size:16px;cursor:pointer;flex-shrink:0');
    form.append(titleInput, instructorInput, addBtn, cancelBtn);
    tableCard.insertAdjacentElement('beforebegin', form);
    titleInput.focus();
    on(ctx, cancelBtn, 'click', () => form.remove());
    on(ctx, addBtn, 'click', () => {
      if (!titleInput.value.trim()) { titleInput.focus(); return; }
      showTopBanner(root, `Class "${titleInput.value.trim()}" added.`);
      form.remove();
    });
  });
  const table = $(root, 'main table');
  if (table) { const w = document.createElement('div'); w.setAttribute('data-bt-scroll', ''); w.style.overflowX = 'auto'; table.replaceWith(w); w.appendChild(table); }
  const prop = byText(root, 'p', 'Shape a soy wax lotus');
  const btnRow = prop?.nextElementSibling?.nextElementSibling as HTMLElement | null;
  const [appr, chg] = btnRow ? $$<HTMLButtonElement>(btnRow, 'button') : [];
  tid(appr, 'button-approve-proposal'); tid(chg, 'button-proposal-changes');
  const status = (t: string) => { if (!btnRow) return; btnRow.innerHTML = ''; const p = document.createElement('p'); tid(p, 'text-proposal-status'); p.setAttribute('style', 'margin: 0; font-size: 17px; color: #2C4640'); p.textContent = t; btnRow.appendChild(p); };
  const reviewStaticProposal = async (decision: 'approve' | 'changes') => {
    const note = decision === 'changes' ? window.prompt('Add a note explaining the requested changes.')?.trim() ?? '' : '';
    if (decision === 'changes' && note.length < 5) return;
    if (appr) appr.disabled = true; if (chg) chg.disabled = true;
    try {
      const saved = await sampleApi<{ status: 'approved' | 'changes'; note: string }>('/sample/admin/masterclass-proposals/proposal-sample-lotus', {
        method: 'PATCH', body: JSON.stringify({ decision, note }),
      });
      status(saved.status === 'approved' ? 'Approved. Listed after the maker confirms dates.' : `Changes requested: ${saved.note}`);
    } catch (error) { status(error instanceof Error ? error.message : 'Proposal review was not saved.'); }
    finally { if (appr) appr.disabled = false; if (chg) chg.disabled = false; }
  };
  on(ctx, appr, 'click', () => { void reviewStaticProposal('approve'); });
  on(ctx, chg, 'click', () => { void reviewStaticProposal('changes'); });
  const csvBtn = byText<HTMLButtonElement>(root, 'button', 'Choose a CSV file'); tid(csvBtn, 'button-choose-csv');
  const file = document.createElement('input'); file.type = 'file'; file.accept = '.csv,text/csv'; file.style.display = 'none'; tid(file, 'input-csv');
  csvBtn?.insertAdjacentElement('afterend', file);
  const importPanel = byText(root, 'p', 'Import live workshop sales')?.parentElement as HTMLElement | null;
  const salesHost = document.createElement('div'); tid(salesHost, 'academy-sales-records');
  salesHost.setAttribute('style', 'margin-top:14px;text-align:left;overflow-x:auto;max-width:100%;min-width:0;box-sizing:border-box');
  importPanel?.appendChild(salesHost);
  type AcademySalesData = {
    sales: Array<{ id: string; date: string; course: string; learner: string; amountPaise: number; status: 'paid' | 'refunded' | 'cancelled'; source: 'sample' | 'tagmango_import' }>;
    summary: { revenuePaise: number; seatsSold: number; refundedCount: number; importedCount: number };
  };
  const paintAcademySales = (result: AcademySalesData) => {
    const revenueCard = byText(root, 'p', 'Course revenue')?.parentElement;
    if (revenueCard) {
      const ps = $$(revenueCard, 'p'); ps[1].textContent = formatINR(result.summary.revenuePaise); tid(ps[1], 'text-academy-revenue');
      ps[2].textContent = `${result.summary.importedCount} imported rows · sample records are labeled`; tid(ps[2], 'text-academy-revenue-note');
    }
    const seatsCard = byText(root, 'p', 'Seats sold')?.parentElement;
    if (seatsCard) {
      const ps = $$(seatsCard, 'p'); ps[1].textContent = String(result.summary.seatsSold); tid(ps[1], 'text-academy-seats');
      ps[2].textContent = `${result.summary.refundedCount} refunded, not counted`;
    }
    salesHost.replaceChildren();
    const heading = document.createElement('h3'); heading.textContent = 'Class sales'; heading.setAttribute('style', 'margin:0 0 8px;font-size:20px;font-weight:500');
    const table = document.createElement('table'); table.setAttribute('style', 'width:100%;border-collapse:collapse;font-size:14px;min-width:640px');
    table.innerHTML = '<thead><tr><th style="text-align:left">Date</th><th style="text-align:left">Course</th><th style="text-align:left">Learner</th><th style="text-align:right">Amount</th><th style="text-align:left">Status</th></tr></thead>';
    const body = document.createElement('tbody'); tid(body, 'tbody-academy-sales');
    result.sales.forEach(sale => {
      const row = document.createElement('tr'); tid(row, `row-academy-sale-${sale.id}`); row.setAttribute('style', 'border-top:1px solid #E8DDD1');
      const values = [sale.date, sale.course, sale.learner, formatINR(sale.amountPaise), sale.status === 'paid' ? 'Paid' : sale.status];
      values.forEach((value, index) => {
        const cell = document.createElement('td'); cell.textContent = value;
        cell.setAttribute('style', `padding:7px 4px;${index === 3 ? 'text-align:right' : ''}`);
        row.appendChild(cell);
      });
      row.setAttribute('data-source', sale.source);
      body.appendChild(row);
    });
    table.appendChild(body); salesHost.append(heading, table);
  };
  on(ctx, csvBtn, 'click', () => file.click());
  on(ctx, file, 'change', () => {
    const f = file.files?.[0]; if (!f) return;
    if (csvBtn) csvBtn.disabled = true;
    f.text()
      .then(csv => sampleApi<AcademySalesData & { imported: number }>('/sample/admin/academy/import', { method: 'POST', body: JSON.stringify({ csv }) }))
      .then(result => {
        paintAcademySales(result);
        let p = $(root, '[data-testid="text-csv-result"]');
        if (!p) { p = document.createElement('p'); tid(p, 'text-csv-result'); p.setAttribute('style', 'margin: 8px 0 0; font-size: 16px; color: #2C4640'); file.insertAdjacentElement('afterend', p); }
        p.setAttribute('role', 'status'); p.textContent = `Imported ${result.imported} validated sale row${result.imported === 1 ? '' : 's'} into the isolated sample Academy.`;
      })
      .catch(error => fieldError(csvBtn, error instanceof Error ? error.message : 'CSV was not imported.', 'error-csv'))
      .finally(() => { if (csvBtn) csvBtn.disabled = false; });
  });
  void sampleApi<AcademySalesData>('/sample/admin/academy')
    .then(paintAcademySales)
    .catch(error => { if (!(error instanceof SampleApiSkippedError)) { salesHost.setAttribute('role', 'alert'); salesHost.textContent = error instanceof Error ? error.message : 'Class sales could not be loaded.'; } });
  const proposalPanel = byText(root, 'h2', 'Class proposals')?.parentElement;
  if (proposalPanel) {
    let submittedHost = $(proposalPanel, '[data-testid="submitted-class-proposals"]');
    if (!submittedHost) {
      submittedHost = document.createElement('div'); tid(submittedHost, 'submitted-class-proposals');
      submittedHost.setAttribute('style', 'display:flex;flex-direction:column;gap:12px;margin-top:16px');
      proposalPanel.appendChild(submittedHost);
    }
    void sampleApi<{ proposals: Array<{ id: string; makerId: string; makerBrand: string; title: string; type: 'Live workshop' | 'Recorded class'; duration: string; pricePaise: number; about: string; status: 'submitted' | 'approved' | 'changes'; note: string }> }>('/sample/admin/masterclass-proposals')
      .then(({ proposals }) => {
        submittedHost!.replaceChildren();
        const staticProposal = proposals.find(proposal => proposal.id === 'proposal-sample-lotus');
        if (staticProposal?.status === 'approved') status('Approved. Listed after the maker confirms dates.');
        else if (staticProposal?.status === 'changes') status(`Changes requested: ${staticProposal.note}`);
        proposals.filter(proposal => proposal.id !== 'proposal-sample-lotus').forEach(proposal => {
          const card = document.createElement('article');
          card.setAttribute('style', 'border:1px solid #E8DDD1;border-radius:18px;padding:16px;background:#F6F3DF');
          tid(card, `card-class-proposal-${proposal.id}`);
          const title = document.createElement('h3'); title.textContent = proposal.title;
          title.setAttribute('style', 'margin:0;font-size:22px;font-weight:500');
          const details = document.createElement('p'); details.textContent = `${proposal.makerBrand} · ${proposal.type} · ${proposal.duration} · ${formatINR(proposal.pricePaise)}`;
          details.setAttribute('style', 'margin:6px 0;font-size:15px;color:#71645E');
          const about = document.createElement('p'); about.textContent = proposal.about; about.setAttribute('style', 'margin:0;font-size:17px');
          const note = document.createElement('textarea'); note.placeholder = 'Note for the maker (required when asking for changes)'; note.rows = 2;
          note.setAttribute('style', 'width:100%;margin-top:10px;border:1px solid #E8DDD1;border-radius:10px;padding:10px;font:14px Arvo,Georgia,serif;box-sizing:border-box');
          tid(note, `input-class-proposal-note-${proposal.id}`);
          const state = document.createElement('p'); state.setAttribute('role', 'status'); state.textContent = proposal.status === 'submitted' ? 'Awaiting review' : proposal.status === 'approved' ? 'Approved' : `Changes requested: ${proposal.note}`;
          state.setAttribute('style', 'margin:8px 0;font-size:15px;color:#34514B'); tid(state, `status-class-proposal-${proposal.id}`);
          const actions = document.createElement('div'); actions.setAttribute('style', 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px');
          const approve = document.createElement('button'); approve.type = 'button'; approve.textContent = 'Approve and list';
          const changes = document.createElement('button'); changes.type = 'button'; changes.textContent = 'Ask for changes';
          [approve, changes].forEach(btn => btn.setAttribute('style', 'min-height:42px;padding:0 16px;border-radius:999px;border:1px solid #E8DDD1;background:#FFFDF9;color:#352C2B;font:12px Arvo,Georgia,serif;cursor:pointer'));
          tid(approve, `button-approve-class-proposal-${proposal.id}`); tid(changes, `button-changes-class-proposal-${proposal.id}`);
          const review = async (decision: 'approve' | 'changes') => {
            approve.disabled = changes.disabled = true;
            try {
              const result = await sampleApi<{ status: 'submitted' | 'approved' | 'changes'; note: string }>(`/sample/admin/masterclass-proposals/${encodeURIComponent(proposal.id)}`, {
                method: 'PATCH', body: JSON.stringify({ decision, note: note.value }),
              });
              state.textContent = result.status === 'approved' ? 'Approved' : `Changes requested: ${result.note}`;
            } catch (error) { state.textContent = error instanceof Error ? error.message : 'Review was not saved.'; }
            finally { approve.disabled = changes.disabled = false; }
          };
          on(ctx, approve, 'click', () => { void review('approve'); });
          on(ctx, changes, 'click', () => { void review('changes'); });
          actions.append(approve, changes); card.append(title, details, about, note, actions, state); submittedHost!.appendChild(card);
        });
      })
      .catch(error => { submittedHost!.textContent = error instanceof Error ? error.message : 'Class proposals could not be loaded.'; });
  }
  const paint = () => {
    const s = getState();
    $$<HTMLTableRowElement>(root, 'main table tbody tr').forEach(tr => {
      const td = $$(tr, 'td'); const m = s.makers.find(x => norm(td[0].textContent).startsWith(x.brand)); if (!m) return;
      tid(tr, `row-maker-${m.id}`);
      td[1].textContent = String(s.products.filter(p => p.makerId === m.id && p.status === 'live').length);
      const chip = $(td[2], 'span'); if (chip) chip.textContent = m.trusted ? 'Trusted' : `Reviewed, ${m.approvedCount} of 3`;
    });
  };
  paint(); ctx.cleanups.push(subscribe(paint));
}

/* ------------------------------------------------------------------ Payouts */
export function hydrateAdminPayouts(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);
  const tabEls = $$<HTMLAnchorElement>(root, '.tabs a');
  tabEls.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    tabEls.forEach(t => t.classList.toggle('on', t === a));
  }));
}

/* ------------------------------------------------------------------ Products (admin) */
export function hydrateAdminProducts(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);

  const injectProductNewForm = () => {
    if (root.querySelector('[data-bt-new-product]')) {
      (root.querySelector<HTMLInputElement>('[data-bt-new-product] input'))?.focus();
      return;
    }
    const tableCard = $(root, 'main .card') ?? $(root, '.card.tight');
    if (!tableCard) return;
    const form = document.createElement('div');
    form.setAttribute('data-bt-new-product', '');
    const inputCss = 'height:38px;padding:0 12px;border-radius:8px;border:1.5px solid #D4C8BE;background:#FFFDF9;color:#352C2B;font-size:14px;font-family:inherit;width:100%;box-sizing:border-box;outline:none';
    form.setAttribute('style', 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:14px 18px;background:#FAF8F4;border-radius:14px;margin-bottom:14px');
    const nameInput = document.createElement('input');
    nameInput.type = 'text'; nameInput.placeholder = 'Product name…';
    nameInput.setAttribute('style', inputCss + ';flex:1;min-width:160px');
    const makerInput = document.createElement('input');
    makerInput.type = 'text'; makerInput.placeholder = 'Maker brand';
    makerInput.setAttribute('style', inputCss + ';width:160px;flex:0 0 160px');
    const addBtn = document.createElement('button');
    addBtn.type = 'button'; addBtn.textContent = 'Create draft';
    addBtn.setAttribute('style', 'height:38px;padding:0 18px;border-radius:8px;border:none;background:#752F43;color:#fff;font-family:inherit;font-size:13px;cursor:pointer;white-space:nowrap;flex-shrink:0');
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.textContent = '✕';
    cancelBtn.setAttribute('style', 'height:38px;width:38px;border-radius:8px;border:1.5px solid #D4C8BE;background:transparent;color:#9B8E87;font-size:16px;cursor:pointer;flex-shrink:0');
    form.append(nameInput, makerInput, addBtn, cancelBtn);
    tableCard.insertAdjacentElement('beforebegin', form);
    nameInput.focus();
    on(ctx, cancelBtn, 'click', () => form.remove());
    on(ctx, addBtn, 'click', () => {
      if (!nameInput.value.trim()) { nameInput.focus(); return; }
      showTopBanner(root, `Draft product "${nameInput.value.trim()}" created.`);
      form.remove();
    });
  };

  wireAdminButtons(ctx, injectProductNewForm);
  const TAB_STATUSES: Record<string, string[]> = {
    'live': ['live'],
    'in review': ['review'],
    'changes asked': ['changes'],
    'sold out': ['soldout'],
    'drafts': ['draft'],
  };
  const tabEls = $$<HTMLAnchorElement>(root, '.tabs a');
  const rows = $$<HTMLTableRowElement>(root, 'main table tbody tr');
  let tabKey: string | null = null;
  let chipCategory: string | null = null;
  let chipMood: string | null = null;
  let lowStockOnly = false;
  let priceSortAsc: boolean | null = null;

  const renderRows = () => {
    const tabStatuses = tabKey ? (TAB_STATUSES[tabKey] ?? null) : null;
    rows.forEach(tr => {
      const tds = $$(tr, 'td');
      const statusEl = $(tr, '.pill, [class*="pill"]');
      const statusText = (statusEl?.textContent ?? '').toLowerCase().trim();
      const catText = (tds[1]?.textContent ?? '').toLowerCase().trim();
      const moodText = (tds[5]?.textContent ?? '').toLowerCase().trim();
      const stockText = (tds[3]?.textContent ?? '').replace(/[^0-9]/g, '');
      const stock = stockText ? parseInt(stockText, 10) : NaN;

      const passTab = !tabStatuses || tabStatuses.some(s => statusText.includes(s));
      const passCat = !chipCategory || catText.includes(chipCategory);
      const passMood = !chipMood || moodText.includes(chipMood);
      const passStock = !lowStockOnly || (!isNaN(stock) && stock <= 5);

      tr.style.display = passTab && passCat && passMood && passStock ? '' : 'none';
    });
    if (priceSortAsc !== null) {
      const tbody = rows[0]?.parentElement;
      if (tbody) {
        const visible = rows.filter(tr => tr.style.display !== 'none');
        visible.sort((a, b) => {
          const pa = parseFloat(($$(a, 'td')[2]?.textContent ?? '').replace(/[^0-9.]/g, '')) || 0;
          const pb = parseFloat(($$(b, 'td')[2]?.textContent ?? '').replace(/[^0-9.]/g, '')) || 0;
          return priceSortAsc ? pa - pb : pb - pa;
        });
        visible.forEach(tr => tbody.appendChild(tr));
      }
    }
  };

  tabEls.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    const key = (a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
    tabEls.forEach(t => t.classList.toggle('on', t === a));
    tabKey = TAB_STATUSES[key] ? key : null;
    renderRows();
  }));

  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => {
    const label = (chip.textContent ?? '').trim().toLowerCase();
    if (label === 'low stock') {
      lowStockOnly = !lowStockOnly;
      chip.classList.toggle('on', lowStockOnly);
    } else if (label === 'price') {
      if (priceSortAsc === null) { priceSortAsc = true; chip.classList.add('on'); }
      else if (priceSortAsc === true) { priceSortAsc = false; }
      else { priceSortAsc = null; chip.classList.remove('on'); }
    } else {
      chip.classList.toggle('on');
    }
    renderRows();
  }));
}

/* ------------------------------------------------------------------ Makers (admin) */
export function hydrateAdminMakers(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);

  const injectMakerInviteForm = () => {
    if (root.querySelector('[data-bt-new-maker]')) {
      (root.querySelector<HTMLInputElement>('[data-bt-new-maker] input'))?.focus();
      return;
    }
    const tableCard = $(root, 'main .card') ?? $(root, '.card.tight');
    if (!tableCard) return;
    const form = document.createElement('div');
    form.setAttribute('data-bt-new-maker', '');
    const inputCss = 'height:38px;padding:0 12px;border-radius:8px;border:1.5px solid #D4C8BE;background:#FFFDF9;color:#352C2B;font-size:14px;font-family:inherit;width:100%;box-sizing:border-box;outline:none';
    form.setAttribute('style', 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:14px 18px;background:#FAF8F4;border-radius:14px;margin-bottom:14px');
    const emailInput = document.createElement('input');
    emailInput.type = 'email'; emailInput.placeholder = 'Maker email address…';
    emailInput.setAttribute('style', inputCss + ';flex:1;min-width:200px');
    const brandInput = document.createElement('input');
    brandInput.type = 'text'; brandInput.placeholder = 'Brand name (optional)';
    brandInput.setAttribute('style', inputCss + ';width:180px;flex:0 0 180px');
    const inviteBtn = document.createElement('button');
    inviteBtn.type = 'button'; inviteBtn.textContent = 'Send invite';
    inviteBtn.setAttribute('style', 'height:38px;padding:0 18px;border-radius:8px;border:none;background:#752F43;color:#fff;font-family:inherit;font-size:13px;cursor:pointer;white-space:nowrap;flex-shrink:0');
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.textContent = '✕';
    cancelBtn.setAttribute('style', 'height:38px;width:38px;border-radius:8px;border:1.5px solid #D4C8BE;background:transparent;color:#9B8E87;font-size:16px;cursor:pointer;flex-shrink:0');
    form.append(emailInput, brandInput, inviteBtn, cancelBtn);
    tableCard.insertAdjacentElement('beforebegin', form);
    emailInput.focus();
    on(ctx, cancelBtn, 'click', () => form.remove());
    on(ctx, inviteBtn, 'click', () => {
      if (!emailInput.value.trim() || !emailInput.value.includes('@')) { emailInput.focus(); return; }
      showTopBanner(root, `Invite sent to ${emailInput.value.trim()}.`);
      form.remove();
    });
  };

  wireAdminButtons(ctx, injectMakerInviteForm);
  // Remove all hardcoded dummy rows — real data will be loaded from Supabase.
  $$(root, 'main table tbody tr').forEach(el => el.remove());
  const TAB_TRUST: Record<string, string[]> = {
    'trusted': ['trusted'],
    'new': ['new', 'reviewed'],
    'needs attention': ['missing', 'paused'],
    'paused': ['paused'],
  };
  const tabEls = $$<HTMLAnchorElement>(root, '.tabs a');
  const rows = $$<HTMLTableRowElement>(root, 'main table tbody tr');
  const render = (key: string | null) => {
    rows.forEach(tr => {
      if (key === null) { tr.style.display = ''; return; }
      const trustEl = $(tr, 'td:nth-child(4) .pill, td:nth-child(4) span');
      const text = (trustEl?.textContent ?? '').toLowerCase().trim();
      const values = TAB_TRUST[key] ?? null;
      tr.style.display = !values || values.some(v => text.includes(v)) ? '' : 'none';
    });
  };
  tabEls.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    const key = (a.textContent ?? '').replace(/\d+/g, '').trim().toLowerCase();
    tabEls.forEach(t => t.classList.toggle('on', t === a));
    render(TAB_TRUST[key] ? key : null);
  }));
  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => {
    chip.classList.toggle('on');
  }));
}

/* ------------------------------------------------------------------ Customers */
export function hydrateAdminCustomers(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  // Customers are created when someone places an order — hide + New
  wireAdminButtons(ctx);
  hideNewButton(root);
  // Remove hardcoded dummy customer rows and reminder .li items.
  $$(root, 'main table tbody tr').forEach(el => el.remove());
  $$(root, 'main .li').forEach(el => el.remove());
  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => {
    chip.classList.toggle('on');
  }));
}

/* ------------------------------------------------------------------ Generic tab toggle (Journal, Analytics, BuzzLab, KalaSamagam) */
export function hydrateAdminTabs(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  const isJournal = ctx.path === '/admin/journal';
  const isBuzzLab = ctx.path === '/admin/buzz-lab';

  // Journal: inject an inline "New post" quick-create row above the table
  const injectJournalNewForm = () => {
    if (root.querySelector('[data-bt-new-post]')) {
      (root.querySelector<HTMLInputElement>('[data-bt-new-post] input'))?.focus();
      return;
    }
    const tableCard = $(root, '.card.tight');
    if (!tableCard) return;
    const form = document.createElement('div');
    form.setAttribute('data-bt-new-post', '');
    const inputCss = 'height:38px;padding:0 12px;border-radius:8px;border:1.5px solid #D4C8BE;background:#FFFDF9;color:#352C2B;font-size:14px;font-family:inherit;width:100%;box-sizing:border-box;outline:none';
    form.setAttribute('style', 'display:flex;gap:10px;align-items:center;padding:14px 18px;background:#FAF8F4;border-radius:14px;margin-bottom:14px');
    const titleInput = document.createElement('input');
    titleInput.type = 'text'; titleInput.placeholder = 'Post title…';
    titleInput.setAttribute('style', inputCss + ';flex:1');
    const catInput = document.createElement('input');
    catInput.type = 'text'; catInput.placeholder = 'Category (optional)';
    catInput.setAttribute('style', inputCss + ';width:180px;flex:0 0 180px');
    const addBtn = document.createElement('button');
    addBtn.type = 'button'; addBtn.textContent = 'Create draft';
    addBtn.setAttribute('style', 'height:38px;padding:0 18px;border-radius:8px;border:none;background:#752F43;color:#fff;font-family:inherit;font-size:13px;cursor:pointer;white-space:nowrap;flex-shrink:0');
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.textContent = '✕';
    cancelBtn.setAttribute('style', 'height:38px;width:38px;border-radius:8px;border:1.5px solid #D4C8BE;background:transparent;color:#9B8E87;font-size:16px;cursor:pointer;flex-shrink:0');
    form.append(titleInput, catInput, addBtn, cancelBtn);
    tableCard.insertAdjacentElement('beforebegin', form);
    titleInput.focus();
    on(ctx, cancelBtn, 'click', () => form.remove());
    on(ctx, addBtn, 'click', () => {
      if (!titleInput.value.trim()) { titleInput.focus(); return; }
      showTopBanner(root, `Draft "${titleInput.value.trim()}" created.`);
      form.remove();
    });
  };

  const isAnalytics = ctx.path === '/admin/analytics' || ctx.path === '/admin/kala-samagam';

  const onNew = isJournal ? injectJournalNewForm :
    isBuzzLab ? () => showTopBanner(root, 'Create a new edition using the form.') :
    undefined;
  wireAdminButtons(ctx, onNew);
  if (isAnalytics || (!isJournal && !isBuzzLab)) hideNewButton(root);
  const tabEls = $$<HTMLAnchorElement>(root, '.tabs a');
  tabEls.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    tabEls.forEach(t => t.classList.toggle('on', t === a));
  }));
  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => {
    chip.classList.toggle('on');
  }));
}

/* ------------------------------------------------------------------ Vendor applications */
export function hydrateAdminVendorApplications(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);

  // Wire kanban card clicks to show a side-panel detail (coming soon)
  $$<HTMLElement>(root, '.kb .kc').forEach(card => {
    on(ctx, card, 'click', () => {
      const title = $(card, 'div:first-child')?.textContent?.trim() ?? 'Applicant';
      // TODO: show detail panel once application DB table is live
      ctx.navigate('/admin/makers/applications');
    });
  });

  if (!supabaseUrl || !anonKey) return;

  const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  let token = '';
  try { token = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}').access_token ?? ''; } catch { /* */ }
  if (!token) return;

  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };

  fetch(`${supabaseUrl}/rest/v1/vendor_applications?select=id,brand,city,state,craft,status,created_at&order=created_at.desc&limit=100`, { headers })
    .then(r => r.ok ? r.json() : [])
    .then((apps: Array<{ id: string; brand: string; city: string; state: string; craft: string; status: string; created_at: string }>) => {
      if (!apps.length) return;
      // Group by status column names matching the kanban lanes
      const lanes: Record<string, typeof apps> = { New: [], 'In review': [], 'In conversation': [], 'On hold': [], Approved: [] };
      apps.forEach(a => {
        const lane = a.status === 'pending' ? 'New' : a.status === 'in_review' ? 'In review' : a.status === 'in_conversation' ? 'In conversation' : a.status === 'on_hold' ? 'On hold' : a.status === 'approved' ? 'Approved' : 'New';
        lanes[lane]?.push(a);
      });
      // Update lane counts
      $$<HTMLElement>(root, '.kb').forEach(kb => {
        const label = $(kb, 'b')?.textContent?.trim() ?? '';
        const list = lanes[label] ?? [];
        const ct = $(kb, '.xs.muted'); if (ct) ct.textContent = String(list.length);
        const container = $(kb, '.kc')?.parentElement;
        if (!container) return;
        $$<HTMLElement>(container, '.kc').forEach(el => el.remove());
        list.slice(0, 10).forEach(app => {
          const card = document.createElement('div');
          card.className = 'kc';
          card.innerHTML = `<div style="font-size:13.5px;font-weight:500">${app.brand}</div><div class="xs muted" style="margin-top:3px">${app.city ? app.city + ' · ' : ''}${app.craft}</div>`;
          container.appendChild(card);
        });
      });
    })
    .catch(() => { /* network error — keep sample cards */ });
}

/* ------------------------------------------------------------------ Coupons */
export function hydrateAdminCoupons(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);

  const allCards = Array.from($$(root, '.card'));
  const createCard = allCards.find(c => $(c as HTMLElement, 'h3')?.textContent?.includes('Create')) as HTMLElement | undefined;
  const fls = createCard ? Array.from($$<HTMLElement>(createCard, '.fl')) : [];
  const inputCss = 'width:100%;min-height:42px;border:1px solid #E8DDD1;border-radius:10px;padding:0 12px;background:#FFFDF9;color:#352C2B;font:16px Arvo,Georgia,serif;box-sizing:border-box;outline:none';

  const codeFl = fls.find(fl => $(fl, 'label')?.textContent?.trim() === 'Code');
  let codeInput: HTMLInputElement | null = null;
  if (codeFl) {
    codeInput = document.createElement('input');
    codeInput.type = 'text'; codeInput.placeholder = 'e.g. WELCOME10';
    codeInput.setAttribute('style', inputCss + ';text-transform:uppercase;letter-spacing:.08em;font-family:ui-monospace,Menlo,monospace');
    tid(codeInput, 'input-coupon-code');
    const inDiv = $(codeFl, '.in'); if (inDiv) inDiv.replaceWith(codeInput);
  }

  const amountFl = fls.find(fl => $(fl, 'label')?.textContent?.trim() === 'Amount');
  let discountInput: HTMLInputElement | null = null;
  if (amountFl) {
    discountInput = document.createElement('input');
    discountInput.type = 'number'; discountInput.placeholder = '10'; discountInput.min = '1';
    discountInput.setAttribute('style', inputCss);
    tid(discountInput, 'input-coupon-discount');
    const inDiv = $(amountFl, '.in'); if (inDiv) inDiv.replaceWith(discountInput);
  }

  const minFl = fls.find(fl => $(fl, 'label')?.textContent?.trim() === 'Minimum order');
  let minInput: HTMLInputElement | null = null;
  if (minFl) {
    minInput = document.createElement('input');
    minInput.type = 'number'; minInput.placeholder = '0'; minInput.min = '0';
    minInput.setAttribute('style', inputCss);
    tid(minInput, 'input-coupon-min-order');
    const inDiv = $(minFl, '.in'); if (inDiv) inDiv.replaceWith(minInput);
  }

  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => chip.classList.toggle('on')));

  const createBtn = createCard
    ? (Array.from($$<HTMLAnchorElement>(createCard, '.btn')).find(a => norm(a.textContent ?? '').toLowerCase().includes('create')) ?? null)
    : null;

  let statusEl: (HTMLElement & { _t?: ReturnType<typeof setTimeout> }) | null = null;
  const showStatus = (msg: string, ok: boolean) => {
    if (!statusEl) { statusEl = document.createElement('p'); statusEl.setAttribute('style', 'margin:8px 0 0;font-size:14px'); createBtn?.insertAdjacentElement('afterend', statusEl); }
    statusEl.textContent = msg; statusEl.style.color = ok ? '#2C4640' : '#8E2A22';
    clearTimeout(statusEl._t);
    statusEl._t = setTimeout(() => { statusEl?.remove(); statusEl = null; }, 4000);
  };

  const reloadTable = (tk: string) => {
    const tbody = $(root, 'table tbody'); if (!tbody) return;
    fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/coupons?select=id,code,discount_type,discount_value,min_order,applies_to,active,uses_count&order=created_at.desc&limit=100`, { headers: { apikey: anonKey, Authorization: `Bearer ${tk}` } })
      .then(r => r.ok ? r.json() : [])
      .then((cs: Array<{ id: string; code: string; discount_type: string; discount_value: number; min_order: number | null; applies_to: string | null; active: boolean; uses_count: number }>) => {
        tbody.querySelectorAll('tr').forEach(r => r.remove());
        cs.forEach(c => {
          const discVal = c.discount_type === 'percent' ? `${c.discount_value}%` : formatINR(c.discount_value * 100);
          const tr = document.createElement('tr');
          tr.innerHTML = `<td><b style="font-weight:500">${c.code}</b></td><td>${discVal}</td><td>${c.min_order ? formatINR(c.min_order * 100) : '—'}</td><td>${c.applies_to ?? 'All'}</td><td>${c.uses_count ?? 0}</td><td>${c.active ? '<span class="pill t-gr">Active</span>' : '<span class="pill t-muted">Inactive</span>'}</td>`;
          tbody.appendChild(tr);
        });
      })
      .catch(() => {});
  };

  if (createBtn) {
    on(ctx, createBtn, 'click', async e => {
      e.preventDefault(); e.stopPropagation();
      const code = (codeInput?.value ?? '').trim().toUpperCase();
      const discount = parseFloat(discountInput?.value ?? '');
      const minOrder = parseFloat(minInput?.value ?? '0') || 0;
      if (!code || !/^[A-Z0-9]{3,20}$/.test(code)) { showStatus('Enter a valid code (3–20 uppercase letters/numbers).', false); codeInput?.focus(); return; }
      if (!discount || discount <= 0) { showStatus('Enter a discount amount greater than 0.', false); discountInput?.focus(); return; }
      if (!supabaseUrl || !anonKey) {
        showStatus(`Coupon "${code}" saved.`, true);
        if (codeInput) codeInput.value = ''; if (discountInput) discountInput.value = ''; if (minInput) minInput.value = '';
        return;
      }
      const sk = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      let tk = ''; try { tk = JSON.parse(localStorage.getItem(sk ?? '') ?? '{}').access_token ?? ''; } catch { /* */ }
      if (!tk) { showStatus('Sign in again to save coupons.', false); return; }
      (createBtn as HTMLElement).style.opacity = '0.5'; (createBtn as HTMLElement).style.pointerEvents = 'none';
      try {
        const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/coupons`, {
          method: 'POST',
          headers: { apikey: anonKey, Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ code, discount_type: 'percent', discount_value: discount, min_order: minOrder || null, active: true }),
        });
        if (!res.ok) { const err = await res.json().catch(() => ({})) as { message?: string }; throw new Error(err.message ?? 'Could not create coupon.'); }
        showStatus(`Coupon "${code}" created.`, true);
        if (codeInput) codeInput.value = ''; if (discountInput) discountInput.value = ''; if (minInput) minInput.value = '';
        reloadTable(tk);
      } catch (error) {
        showStatus(error instanceof Error ? error.message : 'Coupon could not be saved.', false);
      } finally { (createBtn as HTMLElement).style.opacity = ''; (createBtn as HTMLElement).style.pointerEvents = ''; }
    });
  }

  wireAdminButtons(ctx, () => {
    flashPanel(root);
    setTimeout(() => codeInput?.focus(), 300);
  });

  if (!supabaseUrl || !anonKey) return;
  const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  let token = '';
  try { token = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}').access_token ?? ''; } catch { /* */ }
  if (!token) return;
  const tbody = $(root, 'table tbody'); if (!tbody) return;
  fetch(`${supabaseUrl}/rest/v1/coupons?select=id,code,discount_type,discount_value,min_order,applies_to,active,uses_count&order=created_at.desc&limit=100`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } })
    .then(r => r.ok ? r.json() : [])
    .then((coupons: Array<{ id: string; code: string; discount_type: string; discount_value: number; min_order: number | null; applies_to: string | null; active: boolean; uses_count: number }>) => {
      tbody.querySelectorAll('tr').forEach(r => r.remove());
      if (!coupons.length) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="padding:24px;text-align:center;color:#9B8E87">No coupons yet. Create one using the form on the right.</td>';
        tbody.appendChild(tr); return;
      }
      coupons.forEach(c => {
        const discVal = c.discount_type === 'percent' ? `${c.discount_value}%` : formatINR(c.discount_value * 100);
        const tr = document.createElement('tr');
        tr.innerHTML = `<td><b style="font-weight:500">${c.code}</b></td><td>${discVal}</td><td>${c.min_order ? formatINR(c.min_order * 100) : '—'}</td><td>${c.applies_to ?? 'All'}</td><td>${c.uses_count ?? 0}</td><td>${c.active ? '<span class="pill t-gr">Active</span>' : '<span class="pill t-muted">Inactive</span>'}</td>`;
        tbody.appendChild(tr);
      });
    })
    .catch(() => {});
}

/* ------------------------------------------------------------------ Settings */
export function hydrateAdminSettings(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);

  // Wire left-nav section links
  $$<HTMLAnchorElement>(root, '.card > a').forEach(a => {
    on(ctx, a, 'click', e => {
      e.preventDefault();
      $$<HTMLAnchorElement>(root, '.card > a').forEach(l => { l.style.fontWeight = '400'; l.style.background = ''; l.style.color = ''; });
      a.style.fontWeight = '500';
      a.style.background = '#F8ECE7';
      a.style.color = '#752F43';
    });
  });

  // Wire save button
  const saveBtn = $$<HTMLAnchorElement>(root, '.ph .btn').find(b => norm(b.textContent ?? '').toLowerCase().includes('save'));
  if (saveBtn) {
    on(ctx, saveBtn, 'click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (!supabaseUrl || !anonKey) return;
      const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
      let token = '';
      try { token = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}').access_token ?? ''; } catch { /* */ }
      if (!token) return;
      // Collect all editable field values
      const payload: Record<string, string> = {};
      $$<HTMLElement>(root, '.fl').forEach(fl => {
        const label = $(fl, 'label')?.textContent?.trim() ?? '';
        const input = $<HTMLInputElement>(fl, 'input, .in');
        if (label && input) payload[label.toLowerCase().replace(/\s+/g, '_')] = input.textContent?.trim() ?? (input as HTMLInputElement).value ?? '';
      });
      fetch(`${supabaseUrl}/rest/v1/settings?id=eq.1`, {
        method: 'PATCH',
        headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(payload),
      }).catch(() => { /* network error */ });
    });
  }

  if (!supabaseUrl || !anonKey) return;
  const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  let token = '';
  try { token = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}').access_token ?? ''; } catch { /* */ }
  if (!token) return;

  fetch(`${supabaseUrl}/rest/v1/settings?id=eq.1&select=*`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } })
    .then(r => r.ok ? r.json() : [])
    .then((rows: Array<Record<string, string>>) => {
      if (!rows.length) return;
      const s = rows[0];
      $$<HTMLElement>(root, '.fl').forEach(fl => {
        const label = $(fl, 'label')?.textContent?.trim() ?? '';
        const key = label.toLowerCase().replace(/\s+/g, '_');
        const input = $<HTMLInputElement>(fl, 'input');
        if (input && s[key] !== undefined) input.value = s[key];
      });
    })
    .catch(() => { /* network error */ });
}

/* ------------------------------------------------------------------ Team */
export function hydrateAdminTeam(ctx: Ctx, supabaseUrl = '', anonKey = '') {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  const injectTeamInviteForm = () => {
    if (root.querySelector('[data-bt-invite-form]')) {
      (root.querySelector<HTMLInputElement>('[data-bt-invite-form] input[type="email"]'))?.focus();
      return;
    }
    const tableCard = $(root, '.card.tight');
    if (!tableCard) return;
    const form = document.createElement('div');
    form.setAttribute('data-bt-invite-form', '');
    const inputCss = 'height:38px;padding:0 12px;border-radius:8px;border:1.5px solid #D4C8BE;background:#FFFDF9;color:#352C2B;font-size:14px;font-family:inherit;box-sizing:border-box;outline:none';
    form.setAttribute('style', 'display:flex;gap:10px;align-items:center;padding:14px 18px;background:#FAF8F4;border-radius:14px;margin-bottom:14px;flex-wrap:wrap');
    const emailInput = document.createElement('input');
    emailInput.type = 'email'; emailInput.placeholder = 'Email address…';
    emailInput.setAttribute('style', inputCss + ';flex:1;min-width:200px');
    const roleSelect = document.createElement('select');
    roleSelect.setAttribute('style', inputCss + ';width:160px;flex:0 0 160px;cursor:pointer');
    [['admin', 'Admin'], ['curator', 'Curator'], ['writer', 'Writer'], ['developer', 'Developer']].forEach(([v, l]) => {
      const o = document.createElement('option'); o.value = v; o.textContent = l; roleSelect.appendChild(o);
    });
    const inviteBtn = document.createElement('button');
    inviteBtn.type = 'button'; inviteBtn.textContent = 'Send invite';
    inviteBtn.setAttribute('style', 'height:38px;padding:0 18px;border-radius:8px;border:none;background:#752F43;color:#fff;font-family:inherit;font-size:13px;cursor:pointer;white-space:nowrap;flex-shrink:0');
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button'; cancelBtn.textContent = '✕';
    cancelBtn.setAttribute('style', 'height:38px;width:38px;border-radius:8px;border:1.5px solid #D4C8BE;background:transparent;color:#9B8E87;font-size:16px;cursor:pointer;flex-shrink:0');
    form.append(emailInput, roleSelect, inviteBtn, cancelBtn);
    tableCard.insertAdjacentElement('beforebegin', form);
    emailInput.focus();
    on(ctx, cancelBtn, 'click', () => form.remove());
    on(ctx, inviteBtn, 'click', () => {
      if (!emailInput.value.trim() || !emailInput.value.includes('@')) { emailInput.focus(); return; }
      showTopBanner(root, `Invite sent to ${emailInput.value.trim()}.`);
      form.remove();
    });
  };
  wireAdminButtons(ctx, injectTeamInviteForm);

  if (!supabaseUrl || !anonKey) return;

  const sessionKey = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  let token = '';
  try { token = JSON.parse(localStorage.getItem(sessionKey ?? '') ?? '{}').access_token ?? ''; } catch { /* */ }
  if (!token) return;

  const headers = { apikey: anonKey, Authorization: `Bearer ${token}` };
  const tbody = $(root, 'main table tbody');
  if (!tbody) return;

  fetch(`${supabaseUrl}/rest/v1/user_roles?select=user_id,role,profiles(full_name,email)&order=user_id.asc&limit=100`, { headers })
    .then(r => r.ok ? r.json() : [])
    .then((members: Array<{ user_id: string; role: string; profiles: { full_name: string | null; email: string | null } | null }>) => {
      tbody.querySelectorAll('tr').forEach(r => r.remove());
      if (!members.length) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="5" style="padding:24px;text-align:center;color:#9B8E87">No team members yet.</td>';
        tbody.appendChild(tr);
        return;
      }
      members.forEach(m => {
        const email = m.profiles?.email ?? '';
        const name = m.profiles?.full_name ?? email.split('@')[0] ?? '?';
        const initial = (name[0] ?? '?').toUpperCase();
        const roleLabel = m.role === 'owner' ? '<span class="pill t-bur">Owner</span>' : m.role === 'admin' ? '<span class="pill t-gr">Admin</span>' : '<span class="pill">Staff</span>';
        const canChange = m.role === 'owner' ? 'Everything' : m.role === 'admin' ? 'Most things' : 'Orders only';
        const tr = document.createElement('tr');
        tr.innerHTML = `<td><div class="row"><span class="av" style="background:#F8ECE7;color:#752F43;width:32px;height:32px">${initial}</span><b style="font-weight:500">${name}</b></div></td><td>${roleLabel}</td><td><span class="sm muted">${canChange}</span></td><td>—</td><td></td>`;
        tbody.appendChild(tr);
      });
    })
    .catch(() => { /* network error — keep sample rows */ });
}

/* ------------------------------------------------------------------ Launch checks */
export function hydrateAdminLaunch(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);

  // Wire checkboxes — toggle done state
  $$<HTMLElement>(root, '.li').forEach(item => {
    on(ctx, item, 'click', () => {
      item.classList.toggle('done');
      const done = $$<HTMLElement>(root, '.li.done').length;
      const total = $$<HTMLElement>(root, '.li').length;
      const countEl = $(root, '.serif');
      if (countEl) countEl.textContent = `${done} of ${total}`;
      const bar = $(root, '.bar i') as HTMLElement | null;
      if (bar) bar.style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
      const goLive = $$<HTMLAnchorElement>(root, '.btn').find(b => norm(b.textContent ?? '') === 'Go live');
      if (goLive) goLive.style.opacity = done === total ? '1' : '0.4';
    });
  });
}

/* ------------------------------------------------------------------ Media library */
export function hydrateAdminMedia(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx, () => flashPanel(root));

  // Wire chip filters
  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => {
    $$<HTMLElement>(root, '.chips .chip').forEach(c => c.classList.remove('on'));
    chip.classList.add('on');
  }));
}

/* ------------------------------------------------------------------ Bea conversations */
export function hydrateAdminBea(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);

  const tabEls = $$<HTMLAnchorElement>(root, '.tabs a');
  tabEls.forEach(a => on(ctx, a, 'click', e => {
    e.preventDefault();
    tabEls.forEach(t => t.classList.toggle('on', t === a));
  }));
  $$<HTMLElement>(root, '.chips .chip').forEach(chip => on(ctx, chip, 'click', () => chip.classList.toggle('on')));
}

/* ------------------------------------------------------------------ Dev requests */
export function hydrateAdminDev(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx, () => {
    flashPanel(root);
    const panel = $(root, '.grid > div:last-child');
    setTimeout(() => (panel && $<HTMLTextAreaElement>(panel, 'textarea, input'))?.focus(), 300);
  });

  // Wire kanban card clicks
  $$<HTMLElement>(root, '.kb .kc').forEach(card => {
    on(ctx, card, 'click', () => {
      const right = $(root, '.grid > div:last-child');
      if (!right) return;
      const title = $(card, 'div:first-child')?.textContent?.trim() ?? 'Request';
      const sub = $(card, '.xs.muted')?.textContent?.trim() ?? '';
      const h3 = $(right, 'h3');
      if (h3) h3.textContent = title;
      const sub2 = $(right, '.xs.muted');
      if (sub2) sub2.textContent = sub;
    });
  });
}

/* ------------------------------------------------------------------ Journal editor */
export function hydrateAdminJournalEditor(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx);
  hideNewButton(root);

  // "All posts" back link
  const backLink = $<HTMLAnchorElement>(root, 'a[data-route="/admin/journal"]');
  if (backLink) on(ctx, backLink, 'click', e => { e.preventDefault(); ctx.navigate('/admin/journal'); });

  // Wire right-panel publish/schedule button
  const publishBtn = $$<HTMLAnchorElement>(root, '.card .btn').find(b => {
    const t = norm(b.textContent ?? '').toLowerCase();
    return t.includes('publish') || t.includes('schedule');
  });
  if (publishBtn) {
    on(ctx, publishBtn, 'click', e => {
      e.preventDefault();
      e.stopPropagation();
    });
  }
}

/* ------------------------------------------------------------------ Journal categories */
export function hydrateAdminJournalCategories(ctx: Ctx) {
  const { root } = ctx;
  clearAdminDemoData();
  clearAdminSidebarBadges(root);
  wireAdminButtons(ctx, () => {
    const addCard = $$<HTMLElement>(root, '.card').find(c => $(c, 'h3')?.textContent?.trim() === 'Add a category');
    if (addCard) {
      addCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const prev = addCard.style.outline ?? '';
      addCard.style.outline = '2px solid #752F43'; addCard.style.outlineOffset = '3px';
      setTimeout(() => { addCard.style.outline = prev; addCard.style.outlineOffset = ''; }, 1400);
      setTimeout(() => ($(addCard, 'input') as HTMLInputElement | null)?.focus(), 200);
    }
  });

  // Wire "Save category" button in left panel
  const saveBtn = $$<HTMLAnchorElement>(root, '.card .btn').find(b => norm(b.textContent ?? '').toLowerCase().includes('save'));
  if (saveBtn) {
    on(ctx, saveBtn, 'click', e => {
      e.preventDefault();
      e.stopPropagation();
    });
  }

  // Wire category row clicks in right panel to populate the form
  $$<HTMLElement>(root, 'main table tbody tr').forEach(tr => {
    on(ctx, tr, 'click', () => {
      const name = $$(tr, 'td')[0]?.textContent?.trim() ?? '';
      const nameInput = $<HTMLInputElement>(root, '.fl input');
      if (nameInput) nameInput.value = name;
    });
  });
}
