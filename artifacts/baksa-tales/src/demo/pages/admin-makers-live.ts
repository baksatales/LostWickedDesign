/**
 * Admin "Makers" (/admin/makers) on real data: every maker, how ready their
 * public page is, their category, and the one spotlight on the Makers page
 * (editorial, or sponsored with a visible label). Real operator session only.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { mountPageReviews } from './admin-page-reviews';
import { STATES } from './sell-live';

interface Row {
  id: string; brand: string; founder: string; craft: string; city: string; category: string | null;
  published: boolean; spotlight: boolean; sponsored: boolean; hasPhoto: boolean; hasStory: boolean; liveProducts: number;
  trusted?: boolean; gstRegistered?: boolean; gstin?: string; state?: string; email?: string; growthUntil?: string | null;
}
const CATS: [string, string][] = [['home', 'Home'], ['textiles', 'Textiles'], ['food', 'Food'], ['wellness', 'Wellness'], ['jewellery', 'Jewellery']];
const slug = (brand: string) => brand.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const pill = (text: string, tone: 'ok' | 'wait' | 'off') => `<span class="pill" style="${{ ok: 'background:#E6EEE3;color:#3F5B3A', wait: 'background:#FBF1D9;color:#7A5A12', off: 'background:#F0E8DE;color:#71645E' }[tone]}">${esc(text)}</span>`;

export function hydrateAdminMakersLive(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-makers');
  let token = '';
  let rows: Row[] = [];
  let flash: { id: string; text: string } | null = null;
  let managing: string | null = null;
  let typed: Partial<Row> | null = null; // what was typed in a refused save, kept for the next try

  const head = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">People</span></div>
    <h1>Makers</h1><p class="sub">Who appears on the Makers page, in which category, and who is in the spotlight.</p></div>
    <div class="row"><button type="button" class="btn g" data-act="reload" data-testid="button-makers-reload">Refresh</button></div></div>`;
  const notice = (t: string) => `<div class="card"><p style="margin:0;font-size:14px" data-testid="text-makers-notice">${esc(t)}</p></div>`;
  const help = `<div class="card" style="margin-bottom:18px"><p style="margin:0;font-size:13.5px;line-height:1.7;color:#71645E">
    <b style="color:#352C2B;font-weight:500">Spotlight</b> features one maker in the large section of the Makers page. Choose
    <b style="color:#352C2B;font-weight:500">Sponsored</b> only when the maker has paid for it: the page then shows a “Sponsored” label, as Indian advertising rules (ASCI) require.
    No spotlight hides the section.</p></div>`;

  async function auth() {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    token = data.session?.access_token ?? '';
    return token;
  }
  async function load() {
    try {
      if (!(await auth())) { content!.innerHTML = head + notice('Sign in with your real Baksa operator account to manage makers.'); wire(); return; }
      rows = (await liveApi<{ makers: Row[] }>(token, '/admin/makers/directory')).makers;
      render();
    } catch (e) { content!.innerHTML = head + notice(e instanceof Error ? e.message : 'Makers could not be loaded.'); wire(); }
  }

  function render() {
    const body = rows.map(m => {
      const ready = [m.hasPhoto ? '' : 'photo', m.hasStory ? '' : 'story', m.founder ? '' : 'founder name', m.city ? '' : 'city'].filter(Boolean);
      const page = m.published ? `<a href="/makers/${esc(slug(m.brand))}" target="_blank" rel="noopener noreferrer" style="color:#752F43" data-testid="link-maker-page-${esc(m.id)}">View page</a>` : '';
      const msg = flash?.id === m.id ? `<tr><td colspan="6" style="padding:8px 16px;color:#752F43;font-size:13.5px" data-testid="text-maker-flash">${esc(flash.text)}</td></tr>` : '';
      return `<tr data-maker="${esc(m.id)}" data-testid="row-maker-${esc(m.id)}">
        <td><b style="font-weight:500">${esc(m.brand)}</b>${m.trusted ? ' <span class="pill" style="background:#E6EEE3;color:#3F5B3A;height:20px;font-size:10.5px">Verified</span>' : ''}<span class="s2">${esc([m.founder, m.city].filter(Boolean).join(' · ') || m.craft)}</span>
          <a href="#" data-manage style="font-size:12.5px;color:#752F43" data-testid="button-manage-${esc(m.id)}">${managing === m.id ? 'Close' : 'Manage shop'}</a></td>
        <td>${m.published ? pill('Published', 'ok') : pill('Not published', 'off')}<span class="s2">${m.liveProducts} piece${m.liveProducts === 1 ? '' : 's'} live</span></td>
        <td>${ready.length ? pill(`Missing ${ready.join(', ')}`, 'wait') : pill('Complete', 'ok')}<span class="s2">${page}</span></td>
        <td><select data-field="category" data-testid="select-category-${esc(m.id)}" style="height:34px;border:1px solid #E8DDD1;border-radius:10px;padding:0 8px;font-size:13px;background:#FFFDF9">
          <option value="">No category</option>${CATS.map(([v, l]) => `<option value="${v}"${m.category === v ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
        <td><label style="display:flex;gap:8px;align-items:center;font-size:13.5px;cursor:pointer"><input type="radio" name="spotlight" data-field="spotlight" ${m.spotlight ? 'checked' : ''} ${m.published ? '' : 'disabled'} data-testid="radio-spotlight-${esc(m.id)}">Spotlight</label></td>
        <td><label style="display:flex;gap:8px;align-items:center;font-size:13.5px;cursor:pointer;${m.spotlight ? '' : 'opacity:.45'}"><input type="checkbox" data-field="sponsored" ${m.sponsored ? 'checked' : ''} ${m.spotlight ? '' : 'disabled'} data-testid="check-sponsored-${esc(m.id)}">Sponsored</label></td></tr>${managing === m.id ? controls(m) : ''}${msg}`;
    }).join('');
    const none = rows.every(m => !m.spotlight);
    content!.innerHTML = head + help + `<div class="card tight"><table><thead><tr><th>Maker</th><th>On the site</th><th>Public page</th><th>Category</th><th colspan="2">Makers page spotlight</th></tr></thead>
      <tbody data-testid="admin-makers-body">${body || '<tr><td colspan="6" style="padding:28px;text-align:center;color:#8A7C75">No makers yet. Approved vendor applications become makers.</td></tr>'}</tbody></table>
      ${rows.length ? `<div style="padding:12px 16px;border-top:1px solid #F0E8DE"><label style="display:flex;gap:8px;align-items:center;font-size:13.5px;cursor:pointer"><input type="radio" name="spotlight" data-field="no-spotlight" ${none ? 'checked' : ''} data-testid="radio-spotlight-none">No spotlight (hide the section)</label></div>` : ''}</div>`;
    flash = null;
    wire();
    // Page changes waiting for review sit above the table (script 025).
    const pr = document.createElement('div'); content!.querySelector('.ph')?.after(pr);
    void mountPageReviews(pr, token, () => void load());
  }

  // Live or hidden, Verified badge, GST and state (script 030).
  function controls(saved: Row) {
    const m: Row = { ...saved, ...(typed ?? {}) };
    const box = 'height:36px;border:1px solid #E8DDD1;border-radius:10px;padding:0 10px;font-size:13.5px;background:#FFFDF9';
    const check = (f: string, on: boolean, label: string, help: string) => `<label style="display:flex;gap:10px;align-items:flex-start;font-size:13.5px;cursor:pointer;margin-bottom:10px"><input type="checkbox" data-c="${f}" ${on ? 'checked' : ''} data-testid="check-${f}-${esc(m.id)}" style="margin-top:3px"><span>${label}<span style="display:block;font-size:12px;color:#8A7C75">${help}</span></span></label>`;
    return `<tr data-controls="${esc(m.id)}"><td colspan="6" style="background:#FBF7F1;padding:18px 20px">
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 32px;max-width:860px">
        <div><label style="display:block;font-size:12.5px;font-weight:500;margin-bottom:12px">Shop name<input data-c="brand" value="${esc(m.brand)}" maxlength="60" data-testid="input-brand-${esc(m.id)}" style="${box};width:100%;margin-top:5px"><span style="display:block;font-weight:400;font-size:12px;color:#8A7C75;margin-top:4px">As customers see it. Their page address follows the name.</span></label>
          ${check('published', m.published, 'Shop is live', m.published ? 'Untick to hide the shop and all its pieces from customers straight away. Nothing is deleted.' : m.liveProducts ? 'Tick to show the shop and its approved pieces on the site.' : 'Approve a product first; the shop goes live with it.')}
          ${check('trusted', !!m.trusted, 'Verified maker', 'Shows a Verified badge to customers. Use it for makers you have met or checked.')}
          ${m.email ? `<p style="font-size:12.5px;color:#8A7C75;margin:6px 0 0">Signs in as ${esc(m.email)}</p>` : ''}</div>
        <div>${check('gstRegistered', !!m.gstRegistered, 'GST registered', 'Their prices include GST and invoices show their GSTIN.')}
          <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px">
            <label style="font-size:12.5px;font-weight:500">GSTIN<input data-c="gstin" value="${esc(m.gstin ?? '')}" maxlength="15" placeholder="07ABCDE1234F1Z5" data-testid="input-gstin-${esc(m.id)}" style="${box};width:100%;margin-top:5px;text-transform:uppercase"></label>
            <label style="font-size:12.5px;font-weight:500">Ships from<select data-c="state" data-testid="select-state-${esc(m.id)}" style="${box};width:100%;margin-top:5px"><option value="">Choose a state</option>${STATES.map(st => `<option${st === m.state ? ' selected' : ''}>${esc(st)}</option>`).join('')}</select></label></div></div></div>
      <div style="margin-top:16px;padding-top:14px;border-top:1px solid #EDE3D8;max-width:860px"><div style="font-size:13.5px;font-weight:500">Growth Studio</div>
        <p style="font-size:12px;color:#8A7C75;margin:2px 0 8px">Yearly upgrade: the calculator and product summary. ${saved.growthUntil ? `Active until ${esc(new Date(`${saved.growthUntil}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }))}.` : 'Off.'}</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><input type="date" data-growth value="${esc(saved.growthUntil ?? '')}" data-testid="input-growth-${esc(m.id)}" style="${box}">
          <button type="button" class="btn g s" data-growth-year data-testid="button-growth-year-${esc(m.id)}">One year from today</button>
          <button type="button" class="btn g s" data-growth-save data-testid="button-growth-save-${esc(m.id)}">Save Growth Studio</button>
          ${saved.growthUntil ? `<button type="button" class="btn g s" data-growth-off>Switch off</button>` : ''}</div></div>
      <div style="margin-top:14px"><button type="button" class="btn p s" data-save-controls data-testid="button-save-controls-${esc(m.id)}">Save</button></div></td></tr>`;
  }
  async function saveControls(m: Row, tr: HTMLElement) {
    const on = (f: string) => $<HTMLInputElement>(tr, `[data-c="${f}"]`)?.checked ?? false;
    const val = (f: string) => ($<HTMLInputElement | HTMLSelectElement>(tr, `[data-c="${f}"]`)?.value ?? '').trim();
    const body = { brand: val('brand'), published: on('published'), trusted: on('trusted'), gstRegistered: on('gstRegistered'), gstin: val('gstin').toUpperCase(), state: val('state') };
    try {
      const r = await liveApi<{ message: string }>(await auth(), `/admin/makers/${m.id}/controls`, { method: 'PATCH', body });
      flash = { id: m.id, text: r.message }; managing = null; typed = null;
    } catch (e) { flash = { id: m.id, text: e instanceof Error ? e.message : 'That did not work. Nothing was changed.' }; typed = body; }
    await load();
  }

  async function saveGrowth(m: Row, until: string | null) {
    try {
      const r = await liveApi<{ message: string }>(await auth(), `/admin/makers/${m.id}/growth`, { method: 'PUT', body: { until } });
      flash = { id: m.id, text: r.message };
    } catch (e) { flash = { id: m.id, text: e instanceof Error ? e.message : 'Growth Studio could not be updated.' }; }
    await load();
  }

  async function save(m: Row, change: Partial<Pick<Row, 'category' | 'spotlight' | 'sponsored'>>) {
    const next = { category: m.category, spotlight: m.spotlight, sponsored: m.sponsored, ...change };
    if (!next.spotlight) next.sponsored = false;
    try {
      const r = await liveApi<{ message: string }>(await auth(), `/admin/makers/${m.id}/listing`, { method: 'PATCH', body: next });
      flash = { id: m.id, text: r.message };
    } catch (e) { flash = { id: m.id, text: e instanceof Error ? e.message : 'That did not work. Nothing was changed.' }; }
    await load();
  }

  function wire() {
    $(content!, '[data-act="reload"]')?.addEventListener('click', () => { void load(); });
    $$<HTMLTableRowElement>(content!, 'tr[data-maker]').forEach(tr => {
      const m = rows.find(r => r.id === tr.getAttribute('data-maker'));
      if (!m) return;
      $<HTMLSelectElement>(tr, '[data-field="category"]')?.addEventListener('change', e => { void save(m, { category: (e.target as HTMLSelectElement).value || null }); });
      $<HTMLInputElement>(tr, '[data-field="spotlight"]')?.addEventListener('change', () => { void save(m, { spotlight: true }); });
      $<HTMLInputElement>(tr, '[data-field="sponsored"]')?.addEventListener('change', e => { void save(m, { sponsored: (e.target as HTMLInputElement).checked }); });
      $<HTMLElement>(tr, '[data-manage]')?.addEventListener('click', e => { e.preventDefault(); managing = managing === m.id ? null : m.id; typed = null; render(); });
      const ctl = $<HTMLElement>(content!, `tr[data-controls="${m.id}"]`);
      $<HTMLElement>(ctl ?? tr, '[data-save-controls]')?.addEventListener('click', () => { if (ctl) void saveControls(m, ctl); });
      if (ctl) {
        $<HTMLElement>(ctl, '[data-growth-year]')?.addEventListener('click', () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); const el = $<HTMLInputElement>(ctl, '[data-growth]'); if (el) el.value = d.toISOString().slice(0, 10); });
        $<HTMLElement>(ctl, '[data-growth-save]')?.addEventListener('click', () => void saveGrowth(m, $<HTMLInputElement>(ctl, '[data-growth]')?.value || null));
        $<HTMLElement>(ctl, '[data-growth-off]')?.addEventListener('click', () => void saveGrowth(m, null));
      }
    });
    $<HTMLInputElement>(content!, '[data-field="no-spotlight"]')?.addEventListener('change', () => {
      const current = rows.find(r => r.spotlight); if (current) void save(current, { spotlight: false, sponsored: false });
    });
  }

  content.innerHTML = head + notice('Loading makers…');
  void load();
}
