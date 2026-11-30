/**
 * Who may use the maker portal. Signing in is not enough: the account needs the
 * maker role, which the Baksa team grants by approving a vendor application,
 * and a maker shop linked to it. Anyone else sees a plain "not approved yet"
 * page instead of the portal. (The data was never exposed: the database only
 * returns a maker's own records. This stops showing them an empty portal.)
 */
import { esc, type Nav } from './dom';
import { liveApi, supabaseClient } from './live-api';
import { refreshBadge } from './pages/maker-messages-live';

export type MakerAccess =
  | { state: 'ok'; brand: string; published: boolean; admin: boolean }
  | { state: 'signed-out' | 'not-maker' | 'no-shop' | 'error'; message?: string };

let cached: { token: string; at: number; access: MakerAccess } | null = null;

export async function makerAccess(): Promise<MakerAccess> {
  const supabase = await supabaseClient();
  const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
  const token = data.session?.access_token ?? '';
  if (!token) return { state: 'signed-out' };
  if (cached && cached.token === token && Date.now() - cached.at < 60_000) return cached.access;
  try {
    const w = await liveApi<{ roles: string[]; maker?: { brand?: string; published?: boolean } | null; makerProfile?: { published?: boolean } | null }>(token, '/workspace');
    const admin = w.roles.includes('admin');
    const access: MakerAccess = w.maker
      ? { state: 'ok', brand: w.maker.brand ?? '', published: !!(w.makerProfile?.published ?? w.maker.published), admin } // the shop's live flag is in makerProfile
      : admin ? { state: 'ok', brand: 'Baksa team', published: true, admin }
      : w.roles.includes('maker') ? { state: 'no-shop' } : { state: 'not-maker' };
    cached = { token, at: Date.now(), access };
    return access;
  } catch (e) {
    return { state: 'error', message: e instanceof Error ? e.message : 'We could not check your maker account.' };
  }
}

const NOTICE: Record<Exclude<MakerAccess['state'], 'ok'>, [string, string]> = {
  'signed-out': ['Sign in to your maker account', 'Use the email and password from your maker invitation.'],
  'not-maker': ['Your maker account isn’t approved yet',
    'Signing up gives you a Baksa Tales account, but the maker portal opens only once the Baksa team approves your application. If you haven’t applied yet, start with a short application.'],
  'no-shop': ['Your shop is being set up',
    'Your application is approved and the Baksa team is setting up your shop. You’ll be able to use the maker portal as soon as it’s linked to your account.'],
  'error': ['We couldn’t open the maker portal', 'Please try again in a minute.'],
};

/** Replace the portal with a notice for anyone who isn't an approved maker. */
export function showMakerNotice(root: HTMLElement, navigate: Nav, access: Exclude<MakerAccess, { state: 'ok' }>) {
  const [title, text] = NOTICE[access.state];
  const primary = access.state === 'signed-out' ? ['Sign in', '/maker/sign-in'] : access.state === 'not-maker' ? ['Apply to sell', '/sell'] : ['Back to Baksa Tales', '/'];
  root.innerHTML = `<div data-testid="maker-access-notice" style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FAF6EF;padding:40px 20px;font-family:Jost,system-ui,sans-serif">
    <div style="max-width:520px;background:#FFFDF9;border:1px solid #E8DDD1;border-radius:20px;padding:40px 36px;text-align:center">
      <div style="font-size:10.5px;font-weight:500;letter-spacing:.26em;text-transform:uppercase;color:#752F43">Baksa Tales · Maker portal</div>
      <h1 style="font-family:'Bodoni Moda',Georgia,serif;font-weight:500;color:#3A1824;font-size:30px;line-height:1.15;margin:14px 0 12px">${esc(title)}</h1>
      <p style="font-size:15px;line-height:1.6;color:#71645E;margin:0 0 26px">${esc(access.message && access.state === 'error' ? access.message : text)}</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <a href="${primary[1]}" data-go="${primary[1]}" data-testid="button-maker-notice-primary" style="display:inline-flex;align-items:center;height:44px;padding:0 22px;border-radius:999px;background:#752F43;color:#FAF6EF;font-size:11px;font-weight:500;letter-spacing:.2em;text-transform:uppercase;text-decoration:none">${esc(primary[0])}</a>
        ${access.state !== 'signed-out' ? `<a href="#" data-signout data-testid="button-maker-notice-signout" style="display:inline-flex;align-items:center;height:44px;padding:0 22px;border-radius:999px;border:1px solid #752F43;color:#752F43;font-size:11px;font-weight:500;letter-spacing:.2em;text-transform:uppercase;text-decoration:none">Sign out</a>` : ''}
      </div>
      <p style="font-size:12.5px;color:#8A7C75;margin:22px 0 0">Questions? <a href="mailto:hello@baksatales.com" style="color:#752F43">hello@baksatales.com</a></p>
    </div></div>`;
  root.querySelector<HTMLAnchorElement>('[data-go]')?.addEventListener('click', e => { e.preventDefault(); navigate(primary[1]!); });
  root.querySelector<HTMLAnchorElement>('[data-signout]')?.addEventListener('click', async e => {
    e.preventDefault();
    try { await (await supabaseClient())?.auth.signOut(); } catch { /* signed out locally anyway */ }
    cached = null;
    navigate('/maker/sign-in');
  });
}

/** Put the signed-in maker's own shop name in the sidebar (the design shows a sample maker). */
export function showMakerShop(root: HTMLElement, access: Extract<MakerAccess, { state: 'ok' }>) {
  // The design's sidebar badges are sample numbers; a page that has real counts marks its badge data-live.
  // The design's frame is only as tall as its content; fill the window so the sidebar runs to the bottom.
  const app = root.querySelector<HTMLElement>('.app'); if (app) app.style.minHeight = '100vh';
  root.querySelectorAll<HTMLElement>('aside nav a .ct').forEach(ct => { if (!ct.hasAttribute('data-live')) ct.style.display = 'none'; });
  void refreshBadge(root); // unread messages from the Baksa team
  const chip = root.querySelector<HTMLElement>('.shopchip');
  if (!chip) return;
  const name = chip.querySelector<HTMLElement>('div[style*="font-size:14px"]');
  const sub = chip.querySelector<HTMLElement>('.xs');
  const av = chip.querySelector<HTMLElement>('.av');
  if (name) name.textContent = access.brand || 'Your shop';
  if (av) av.textContent = (access.brand.trim()[0] ?? '·').toUpperCase();
  if (sub) { sub.textContent = access.admin && access.brand === 'Baksa team' ? 'Viewing as admin' : access.published ? 'Live on Baksa Tales' : 'Not published yet'; sub.style.color = access.published ? '#3F5B3A' : '#8A7C75'; }
}
