/**
 * Live sidebar counts (bug #2, script 038): the numbers beside the admin and
 * maker portal menus are real to-dos on every page. A zero hides the badge.
 */
import { $$ } from './dom';
import { liveApi, supabaseClient } from './live-api';

type Counts = Record<string, number>;
const ADMIN: [RegExp, string][] = [[/^Orders$/, 'orders'], [/^Listing reviews$/, 'reviews'], [/^Products$/, 'products'], [/^Makers$/, 'makers'],
  [/^Vendor applications$/, 'applications'], [/^Corporate enquiries$/, 'enquiries'], [/^Messages$/, 'messages'], [/^Payouts$/, 'payouts'], [/^Bea conversations$/, 'bea']];
const MAKER: [RegExp, string][] = [[/^Orders$/, 'orders'], [/^(My )?Products$/, 'products'], [/^Opportunities$/, 'opportunities'], [/^Messages$/, 'messages']];
let cache: { key: string; at: number; counts: Counts } | null = null;

const label = (a: HTMLElement) => Array.from(a.childNodes).filter(n => !(n instanceof HTMLElement && n.classList.contains('ct')))
  .map(n => n.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();

/** Fills the sidebar badges; numbers already set by a page (data-live) are replaced with the same source. */
export async function liveSidebarCounts(root: HTMLElement, kind: 'admin' | 'maker'): Promise<void> {
  const supabase = await supabaseClient();
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
  if (!token) return;
  const key = `${kind}:${token}`;
  let counts: Counts;
  if (cache && cache.key === key && Date.now() - cache.at < 20_000) counts = cache.counts;
  else {
    try { counts = await liveApi<Counts>(token, kind === 'admin' ? '/admin/content/counts' : '/maker/counts'); }
    catch { return; } // before script 038, leave the menu as it is
    cache = { key, at: Date.now(), counts };
  }
  const links = $$<HTMLAnchorElement>(root, 'aside a');
  const sample = links.map(a => a.querySelector<HTMLElement>('.ct')).find(Boolean);
  for (const a of links) {
    const name = label(a);
    const hit = (kind === 'admin' ? ADMIN : MAKER).find(([re]) => re.test(name));
    let ct = a.querySelector<HTMLElement>('.ct');
    if (!hit) { if (ct && !ct.hasAttribute('data-live')) ct.style.display = 'none'; continue; }
    const n = Number(counts[hit[1]] ?? 0);
    if (!ct && n > 0 && sample) { ct = sample.cloneNode(false) as HTMLElement; a.appendChild(ct); }
    if (!ct) continue;
    ct.setAttribute('data-live', ''); ct.setAttribute('data-testid', `count-${hit[1]}`);
    ct.textContent = n > 99 ? '99+' : String(n);
    ct.style.display = n > 0 ? '' : 'none';
  }
}
/** After a change (an order shipped, a listing reviewed), fetch fresh numbers next time. */
export const resetSidebarCounts = () => { cache = null; };
