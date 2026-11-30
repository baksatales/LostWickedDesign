/**
 * Live admin content pages (launch clean-up, script 035): Journal, Event Spaces,
 * Dil Se Duniya Tak, Dev requests, Bea conversations, Media library, Analytics
 * and Coupons — on real data only, with no sample rows. Each replaces the
 * design's `.content` area; the sidebar gains "Event Spaces" and "Dil Se Duniya Tak".
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { uploadPhotos } from '../media-upload';
import { formatINR } from '../store';
import { embedUrl } from './editorial-live';

type Val = string | number | boolean | string[] | null | undefined;
type Item = Record<string, Val> & { id?: string };
interface Field { k: string; label: string; type?: 'text' | 'area' | 'select' | 'check' | 'date' | 'photo' | 'photos' | 'num'; opts?: [string, string][]; ph?: string; max?: number; rows?: number; wide?: boolean; hint?: string }
interface Spec {
  testid: string; route: string; eyebrow: string; title: string; sub: string; newLabel: string; api: string; folder?: string;
  intro?: string; headers: string[]; empty: string; canDelete?: boolean; rerenderOn?: string[];
  fields: (it: Item) => Field[]; row: (it: Item) => string[]; blank: () => Item; prepare?: (token: string) => Promise<void>;
  check?: (it: Item) => string | null; after?: (items: Item[]) => string;
}

const box = 'width:100%;border:1px solid #E8DDD1;border-radius:10px;background:#FFFDF9;padding:9px 12px;font:inherit;font-size:13.5px;box-sizing:border-box';
const lab = 'display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:500';
let storageBase = '';
const day = (v: Val) => v ? new Date(String(v)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const pill = (on: boolean, yes = 'Published', no = 'Draft') => on ? `<span class="pill t-ok">${yes}</span>` : `<span class="pill" style="background:#F0E8DE;color:#71645E">${no}</span>`;
const sub = (s: Val) => s ? `<span style="display:block;font-size:12px;color:#8A7C75">${esc(String(s))}</span>` : '';
const ext = (url: Val, label: string) => url ? `<a href="${esc(String(url))}" target="_blank" rel="noopener noreferrer" style="color:#752F43">${label}</a>` : '<span class="muted">—</span>';
export const siteMediaUrl = (bucket: string, path: string) => `${storageBase}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;

async function token() {
  const supabase = await supabaseClient();
  const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
  return data.session?.access_token ?? '';
}
function page(content: HTMLElement, eyebrow: string, title: string, subText: string, actions = '') {
  return `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">${esc(eyebrow)}</span></div><h1>${esc(title)}</h1><p class="sub">${subText}</p></div><div class="row">${actions}</div></div>`;
}
function failed(content: HTMLElement, e: unknown, what: string) {
  content.innerHTML = `<div class="card"><p class="muted" data-testid="text-content-error">${esc(e instanceof Error ? e.message : `${what} could not be loaded.`)}</p></div>`;
}

/** Sidebar on the live site: "Kala Samāgam" becomes Event Spaces, plus a Dil Se Duniya Tak item; marks the current page. */
export function adminContentNav(root: HTMLElement, path: string) {
  const links = $$<HTMLAnchorElement>(root, 'aside a.it');
  const kala = links.find(a => ['/admin/kala-samagam', '/admin/events'].includes(a.getAttribute('data-route') ?? ''));
  if (kala) {
    kala.setAttribute('data-route', '/admin/events');
    const span = $$<HTMLElement>(kala, 'span').find(s => /Kala|Event/.test(s.textContent ?? '')); if (span) span.textContent = 'Event Spaces';
    if (!links.some(a => a.getAttribute('data-route') === '/admin/dsdt')) {
      const d = kala.cloneNode(true) as HTMLAnchorElement;
      d.setAttribute('data-route', '/admin/dsdt'); d.classList.remove('on');
      const s = $$<HTMLElement>(d, 'span').find(x => /Event/.test(x.textContent ?? '')); if (s) s.textContent = 'Dil Se Duniya Tak';
      const svg = d.querySelector('svg'); if (svg) svg.innerHTML = '<rect x="2.5" y="4.5" width="15" height="11" rx="2"/><path d="m8.5 7.5 4 2.5-4 2.5z"/>';
      kala.after(d);
    }
  }
  const p = path === '/admin/dev' ? '/admin/dev-requests' : path;
  const mine = ['/admin/journal', '/admin/events', '/admin/dsdt', '/admin/dev-requests', '/admin/bea', '/admin/media', '/admin/analytics', '/admin/coupons'].includes(p);
  if (mine) $$<HTMLAnchorElement>(root, 'aside a.it').forEach(a => a.classList.toggle('on', a.getAttribute('data-route') === p));
}

// A list with an add/edit form, shared by Journal, Event Spaces, DSDT and Dev requests.
function crudPage(ctx: Ctx, spec: Spec) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, spec.testid);
  let list: Item[] = [];
  let editing: Item | null = null;
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;
  const note = () => flash ? `<div class="note ${flash.ok ? 's' : 'b'}" style="margin:12px 0" data-testid="text-content-flash"><div>${esc(flash.text)}</div></div>` : '';

  function input(f: Field, v: Val) {
    const id = `data-f="${f.k}" data-testid="input-${spec.testid}-${f.k}"`;
    const max = f.max ? ` maxlength="${f.max}"` : '';
    const hint = f.hint ? `<span style="font-weight:400;font-size:11.5px;color:#8A7C75">${f.hint}</span>` : '';
    const wide = f.wide ? 'grid-column:1/-1;' : '';
    switch (f.type) {
      case 'area': return `<label style="${lab};${wide}">${esc(f.label)}${hint}<textarea ${id} rows="${f.rows ?? 3}"${max} placeholder="${esc(f.ph ?? '')}" style="${box};resize:vertical;line-height:1.55">${esc(String(v ?? ''))}</textarea></label>`;
      case 'select': return `<label style="${lab};${wide}">${esc(f.label)}${hint}<select ${id} style="${box}">${(f.opts ?? []).map(([val, t]) => `<option value="${esc(val)}"${String(v ?? '') === val ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      case 'check': return `<label style="display:flex;gap:8px;align-items:center;font-size:13.5px;${wide}"><input type="checkbox" ${id}${v ? ' checked' : ''}>${esc(f.label)}</label>`;
      case 'date': return `<label style="${lab};${wide}">${esc(f.label)}${hint}<input type="date" ${id} value="${esc(String(v ?? ''))}" style="${box}"></label>`;
      case 'photo': case 'photos': {
        const urls = (Array.isArray(v) ? v : v ? [String(v)] : []) as string[];
        const thumbs = urls.map((u, i) => `<span style="position:relative;display:inline-block"><img src="${esc(u)}" alt="" style="width:96px;height:72px;object-fit:cover;border-radius:8px;border:1px solid #E8DDD1"><button type="button" data-rm="${f.k}:${i}" title="Remove" style="position:absolute;top:3px;right:3px;border:0;border-radius:50%;width:22px;height:22px;background:rgba(42,33,29,.75);color:#fff;cursor:pointer">×</button></span>`).join('');
        return `<div style="${lab};grid-column:1/-1">${esc(f.label)}${hint}<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">${thumbs}
          <label class="btn g s" style="cursor:pointer">${urls.length && f.type === 'photo' ? 'Change photo' : 'Upload photo' + (f.type === 'photos' ? 's' : '')}<input type="file" accept="image/jpeg,image/png,image/webp" ${f.type === 'photos' ? 'multiple' : ''} data-up="${f.k}" data-testid="upload-${spec.testid}-${f.k}" style="display:none"></label></div></div>`;
      }
      default: return `<label style="${lab};${wide}">${esc(f.label)}${hint}<input ${id} value="${esc(v === null || v === undefined ? '' : String(v))}"${max} placeholder="${esc(f.ph ?? '')}"${f.type === 'num' ? ' inputmode="numeric"' : ''} style="${box}"></label>`;
    }
  }
  function collect() {
    if (!editing) return;
    for (const f of spec.fields(editing)) {
      if (f.type === 'photo' || f.type === 'photos') continue;
      const el = $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(content!, `[data-f="${f.k}"]`);
      if (!el) continue;
      if (f.type === 'check') editing[f.k] = (el as HTMLInputElement).checked;
      else if (f.type === 'num') editing[f.k] = Number(el.value) || 0;
      else editing[f.k] = f.type === 'area' ? el.value : el.value.trim();
    }
  }
  function render() {
    const fields = editing ? spec.fields(editing) : [];
    const form = editing ? `<div class="card" style="margin-bottom:18px" data-testid="card-${spec.testid}-form"><h3>${editing.id ? 'Edit' : spec.newLabel}</h3>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;margin-top:14px">${fields.map(f => input(f, editing![f.k])).join('')}</div>
      ${note()}<div class="row" style="gap:10px;margin-top:16px"><button type="button" class="btn p s" data-save data-testid="button-save-${spec.testid}">Save</button><button type="button" class="btn g s" data-cancel>Cancel</button>
      ${editing.id && spec.canDelete ? '<span style="flex:1"></span><button type="button" class="btn g s" data-del style="color:#9B2C2C" data-testid="button-delete">Delete</button>' : ''}</div></div>` : note();
    const rows = list.map((it, i) => `<tr data-i="${i}" data-testid="row-${spec.testid}-${i}">${spec.row(it).map(c => `<td>${c}</td>`).join('')}<td style="text-align:right"><button type="button" class="btn g s" data-edit>Edit</button></td></tr>`).join('');
    content!.innerHTML = page(content!, spec.eyebrow, spec.title, spec.sub, `<button type="button" class="btn p" data-new data-testid="button-new-${spec.testid}">${esc(spec.newLabel)}</button>`)
      + (spec.intro && !editing ? spec.intro : '') + form
      + `<div class="card tight"><table><thead><tr>${spec.headers.map(h => `<th>${esc(h)}</th>`).join('')}<th></th></tr></thead><tbody>${rows || `<tr><td colspan="${spec.headers.length + 1}" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-${spec.testid}-empty">${spec.empty}</td></tr>`}</tbody></table></div>`
      + (spec.after ? spec.after(list) : '');
    $<HTMLElement>(content!, '[data-new]')?.addEventListener('click', () => { editing = spec.blank(); flash = null; render(); });
    $<HTMLElement>(content!, '[data-cancel]')?.addEventListener('click', () => { editing = null; flash = null; render(); });
    $<HTMLElement>(content!, '[data-save]')?.addEventListener('click', () => void save());
    $<HTMLElement>(content!, '[data-del]')?.addEventListener('click', () => void remove());
    $$<HTMLElement>(content!, 'tr[data-i]').forEach(tr => $<HTMLElement>(tr, '[data-edit]')?.addEventListener('click', () => { editing = { ...list[Number(tr.getAttribute('data-i'))] }; flash = null; render(); window.scrollTo({ top: 0 }); }));
    for (const k of spec.rerenderOn ?? []) $<HTMLElement>(content!, `[data-f="${k}"]`)?.addEventListener('change', () => { collect(); render(); });
    $$<HTMLButtonElement>(content!, '[data-rm]').forEach(b => b.addEventListener('click', () => {
      collect(); const [k, i] = (b.getAttribute('data-rm') ?? '').split(':');
      const f = fields.find(x => x.k === k); if (!f || !editing) return;
      if (f.type === 'photo') editing[k!] = ''; else editing[k!] = ((editing[k!] as string[]) ?? []).filter((_, j) => j !== Number(i));
      render();
    }));
    $$<HTMLInputElement>(content!, 'input[data-up]').forEach(inp => inp.addEventListener('change', () => void upload(inp)));
  }
  async function upload(inp: HTMLInputElement) {
    const k = inp.getAttribute('data-up') ?? ''; const f = spec.fields(editing ?? {}).find(x => x.k === k);
    const files = Array.from(inp.files ?? []); if (!files.length || !editing || !f) return;
    collect(); flash = { text: 'Uploading…', ok: true }; render();
    const folder = spec.folder ?? 'library';
    const { urls, failed: bad } = await uploadPhotos(f.type === 'photo' ? files.slice(0, 1) : files.slice(0, 12), { bucket: 'site-media', folder, publicBase: `${storageBase}/storage/v1/object/public/site-media/${folder}/` }, 'photos');
    if (f.type === 'photo') { if (urls[0]) editing[k] = urls[0]; } else editing[k] = [...((editing[k] as string[]) ?? []), ...urls].slice(0, 12);
    flash = bad ? { text: `${bad} photo${bad > 1 ? 's' : ''} could not be uploaded (JPEG, PNG or WebP, under 25 MB). Has script 035 been run?`, ok: false } : null;
    render();
  }
  async function save() {
    if (busy || !editing) return;
    collect();
    const problem = spec.check?.(editing);
    if (problem) { flash = { text: problem, ok: false }; render(); return; }
    busy = true;
    try {
      const r = await liveApi<{ message: string }>(await token(), spec.api, { method: 'POST', body: editing });
      editing = null; flash = { text: r.message, ok: true }; await load();
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'It could not be saved.', ok: false }; render(); }
    finally { busy = false; }
  }
  async function remove() {
    if (busy || !editing?.id || !window.confirm('Delete this for good? It disappears from the website straight away.')) return;
    busy = true;
    try { await liveApi(await token(), `${spec.api}/${editing.id}`, { method: 'DELETE' }); editing = null; flash = { text: 'Deleted.', ok: true }; await load(); }
    catch (e) { flash = { text: e instanceof Error ? e.message : 'It could not be deleted.', ok: false }; render(); }
    finally { busy = false; }
  }
  async function load() {
    const t = await token();
    if (!t) { content!.innerHTML = '<div class="card"><p class="muted">Sign in with your Baksa operator account.</p></div>'; return; }
    if (spec.prepare) await spec.prepare(t).catch(() => undefined);
    list = await liveApi<Item[]>(t, spec.api);
    render();
  }
  content.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  load().catch(e => failed(content, e, spec.title));
}

// Journal ---------------------------------------------------------------------------
function journal(ctx: Ctx) {
  let makers: [string, string][] = [['', 'No maker']];
  crudPage(ctx, {
    testid: 'admin-journal', route: '/admin/journal', eyebrow: 'Content', title: 'Journal', newLabel: 'Write a story', api: '/admin/content/journal', folder: 'journal', canDelete: true,
    sub: 'Stories on the Journal. Only the Baksa team writes here; drafts stay hidden until you publish.',
    headers: ['Story', 'Status', 'Updated', 'On the site'], empty: 'No stories yet. Write the first one.',
    prepare: async t => { const r = await liveApi<{ makers: { id: string; brand: string }[] }>(t, '/admin/makers/directory'); makers = [['', 'No maker'], ...r.makers.sort((a, b) => a.brand.localeCompare(b.brand)).map(m => [m.id, m.brand] as [string, string])]; },
    blank: () => ({ title: '', category: 'Maker stories', excerpt: '', body: '', coverUrl: '', makerId: '', author: '', published: false }),
    fields: () => [
      { k: 'title', label: 'Title', max: 140, ph: 'The quilt that took three winters', wide: true },
      { k: 'category', label: 'Category', max: 40, ph: 'Maker stories / Gifting / Craft notes' }, { k: 'author', label: 'Written by (optional)', max: 80, ph: 'Preeti' },
      { k: 'makerId', label: 'About a maker (optional)', type: 'select', opts: makers, hint: 'Links the story to their shop.' },
      { k: 'excerpt', label: 'Short summary', type: 'area', rows: 2, max: 300, ph: 'One or two lines shown on the Journal list.', wide: true },
      { k: 'coverUrl', label: 'Cover photo', type: 'photo' },
      { k: 'body', label: 'The story', type: 'area', rows: 16, wide: true, hint: 'Leave a blank line between paragraphs. Start a line with “## ” for a heading, or “> ” for a quote.' },
      { k: 'published', label: 'Published — show it on the Journal', type: 'check', wide: true }],
    check: it => String(it.title ?? '').length < 3 ? 'Give the story a title.' : it.published && String(it.body ?? '').trim().length < 100 ? 'Write a little more before publishing (at least a short paragraph).' : null,
    row: it => [`<b style="font-weight:500">${esc(String(it.title))}</b>${sub([it.category, (it.maker as unknown as { brand?: string } | null)?.brand].filter(Boolean).join(' · '))}`,
      pill(!!it.published), esc(day(it.updatedAt)), it.published ? `<a href="/journal/${esc(String(it.slug))}" target="_blank" rel="noopener" style="color:#752F43">View</a>` : '<span class="muted">—</span>'],
  });
}

// Event Spaces ------------------------------------------------------------------------
function events(ctx: Ctx) {
  crudPage(ctx, {
    testid: 'admin-events', route: '/admin/events', eyebrow: 'Programmes', title: 'Event Spaces', newLabel: 'Add an event', api: '/admin/content/events', folder: 'events', canDelete: true,
    sub: 'Kala Samāgam and every other gathering. Upcoming events lead the Event Spaces page; past ones move to “Where we’ve gathered”.',
    headers: ['Event', 'When', 'Status', 'Link'], empty: 'No events yet. Add the next one.',
    blank: () => ({ name: '', tagline: '', datesText: '', startsOn: '', venue: '', city: '', description: '', photos: [], linkUrl: '', linkLabel: '', makersText: '', published: false }),
    fields: () => [
      { k: 'name', label: 'Event name', max: 120, ph: 'Kala Samāgam, Winter edition' }, { k: 'tagline', label: 'One-line tagline', max: 200, ph: 'A curated craft carnival' },
      { k: 'datesText', label: 'Dates as shown', max: 120, ph: '13–15 December 2026' }, { k: 'startsOn', label: 'First day', type: 'date', hint: 'Decides upcoming or past.' },
      { k: 'venue', label: 'Venue', max: 160, ph: 'Dilli Haat, INA' }, { k: 'city', label: 'City', max: 80, ph: 'New Delhi' },
      { k: 'description', label: 'About the event', type: 'area', rows: 5, max: 4000, wide: true },
      { k: 'makersText', label: 'Makers line (optional)', max: 80, ph: '40+ makers' }, { k: 'linkLabel', label: 'Button text (optional)', max: 40, ph: 'Register / Apply for a stall' },
      { k: 'linkUrl', label: 'Button link (optional)', max: 500, ph: 'https://…', wide: true },
      { k: 'photos', label: 'Photos (up to 12)', type: 'photos' },
      { k: 'published', label: 'Show it on the Event Spaces page', type: 'check', wide: true }],
    check: it => String(it.name ?? '').length < 3 ? 'Give the event a name.' : it.linkUrl && !/^https:\/\//.test(String(it.linkUrl)) ? 'The button link must start with https://' : null,
    row: it => [`<b style="font-weight:500">${esc(String(it.name))}</b>${sub([it.venue, it.city].filter(Boolean).join(', '))}`,
      `${esc(String(it.datesText || day(it.startsOn) || '—'))}${sub((it.upcoming ?? (!it.startsOn || String(it.startsOn) >= new Date().toISOString().slice(0, 10))) ? 'Upcoming' : 'Past')}`, pill(!!it.published, 'Shown', 'Draft'), ext(it.linkUrl, String(it.linkLabel || 'Open'))],
  });
}

// Dil Se Duniya Tak ----------------------------------------------------------------------
function dsdt(ctx: Ctx) {
  const kinds: [string, string][] = [['episode', 'Episode'], ['trailer', 'Trailer (top of the page)'], ['live', 'DSDT Live evening']];
  crudPage(ctx, {
    testid: 'admin-dsdt', route: '/admin/dsdt', eyebrow: 'Programmes', title: 'Dil Se Duniya Tak', newLabel: 'Add a video or evening', api: '/admin/content/dsdt', canDelete: true, rerenderOn: ['kind'],
    sub: 'The trailer, episodes and DSDT Live dates. Videos stay on YouTube or Instagram; paste the link and the page plays it.',
    headers: ['Title', 'Kind', 'Video', 'Status'], empty: 'Nothing yet. Add the trailer or the first episode.',
    blank: () => ({ kind: 'episode', title: '', guest: '', brand: '', city: '', lengthText: '', summary: '', videoUrl: '', datesText: '', venue: '', partner: '', linkUrl: '', sort: 0, published: false }),
    fields: it => {
      const k = String(it.kind || 'episode');
      const common: Field[] = [{ k: 'kind', label: 'What is it', type: 'select', opts: kinds }, { k: 'title', label: 'Title', max: 140, ph: k === 'live' ? 'From the screen to the stage' : 'From winter habit to a small business' }];
      const video: Field = { k: 'videoUrl', label: k === 'live' ? 'Video link (optional)' : 'YouTube or Instagram link', max: 500, ph: 'https://youtu.be/… or https://www.instagram.com/reel/…', wide: true };
      const tail: Field[] = [{ k: 'summary', label: k === 'live' ? 'About the evening' : 'One-line summary', type: 'area', rows: k === 'live' ? 4 : 2, max: 1000, wide: true },
        { k: 'sort', label: 'Order (lower first)', type: 'num' }, { k: 'published', label: 'Show it on the page', type: 'check' }];
      if (k === 'episode') return [...common, { k: 'guest', label: 'Guest', max: 80, ph: 'Puj' }, { k: 'brand', label: 'Brand', max: 80, ph: 'Socksify' }, { k: 'city', label: 'City', max: 80, ph: 'Hyderabad' }, { k: 'lengthText', label: 'Length', max: 40, ph: '18 min' }, video, ...tail];
      if (k === 'live') return [...common, { k: 'datesText', label: 'Date as shown', max: 120, ph: '14 February 2027' }, { k: 'venue', label: 'Venue', max: 160, ph: 'India Habitat Centre' }, { k: 'partner', label: 'With (partner)', max: 120, ph: 'IWPC' }, { k: 'linkUrl', label: 'Register link', max: 500, ph: 'https://…' }, video, ...tail];
      return [...common, video, ...tail];
    },
    check: it => String(it.title ?? '').length < 3 ? 'Give it a title.' : it.videoUrl && !embedUrl(String(it.videoUrl)) ? 'Paste a YouTube or Instagram post/reel link.' : it.kind !== 'live' && !it.videoUrl ? 'Paste the YouTube or Instagram link.' : null,
    row: it => [`<b style="font-weight:500">${esc(String(it.title))}</b>${sub(it.kind === 'live' ? [it.datesText, it.venue].filter(Boolean).join(' · ') : [it.guest, it.brand, it.city, it.lengthText].filter(Boolean).join(' · '))}`,
      esc(kinds.find(x => x[0] === it.kind)?.[0] === 'live' ? 'DSDT Live' : it.kind === 'trailer' ? 'Trailer' : 'Episode'), ext(it.videoUrl, /instagram/.test(String(it.videoUrl)) ? 'Instagram' : 'YouTube'), pill(!!it.published, 'Shown', 'Draft')],
  });
}

// Dev requests ------------------------------------------------------------------------------
function devRequests(ctx: Ctx) {
  const statuses: [string, string][] = [['open', 'Open'], ['in_progress', 'In progress'], ['done', 'Done'], ['closed', 'Closed']];
  crudPage(ctx, {
    testid: 'admin-dev', route: '/admin/dev-requests', eyebrow: 'System', title: 'Dev requests', newLabel: 'New request', api: '/admin/content/dev-requests',
    sub: 'Features and bug fixes for the developers. Raise the ticket in Jira, then log it here with its link.',
    headers: ['Request', 'Kind', 'Status', 'Jira', 'Raised'], empty: 'No requests. When something needs building or fixing, add it here with its Jira ticket.',
    blank: () => ({ kind: 'feature', title: '', detail: '', jiraUrl: '', status: 'open' }),
    fields: () => [{ k: 'title', label: 'Title', max: 140, ph: 'Gift note on the order page', wide: true },
      { k: 'kind', label: 'Kind', type: 'select', opts: [['feature', 'Feature'], ['bug', 'Bug fix']] }, { k: 'status', label: 'Status', type: 'select', opts: statuses },
      { k: 'jiraUrl', label: 'Jira ticket link', max: 500, ph: 'https://….atlassian.net/browse/BT-12', wide: true },
      { k: 'detail', label: 'Details (optional)', type: 'area', rows: 4, max: 4000, wide: true }],
    check: it => String(it.title ?? '').length < 3 ? 'Give the request a short title.' : it.jiraUrl && !/^https:\/\//.test(String(it.jiraUrl)) ? 'Paste the Jira ticket link (starting https://).' : null,
    row: it => [`<b style="font-weight:500">${esc(String(it.title))}</b>${sub(String(it.detail ?? '').slice(0, 120))}`, it.kind === 'bug' ? '<span class="pill t-hot">Bug</span>' : '<span class="pill t-wait">Feature</span>',
      esc(statuses.find(s => s[0] === it.status)?.[1] ?? ''), ext(it.jiraUrl, 'Ticket'), `${esc(day(it.createdAt))}${sub(it.by)}`],
  });
}

// Bea conversations ----------------------------------------------------------------------------
interface Chat { session: string; messages: { role: string; content: string }[]; turns: number; createdAt: string; updatedAt: string }
function bea(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content'); if (!content) return;
  tid(content, 'admin-bea');
  let chats: Chat[] = []; let open = -1;
  const render = () => {
    const week = chats.filter(c => Date.now() - new Date(c.updatedAt).getTime() < 7 * 864e5).length;
    const rows = chats.map((c, i) => {
      const first = c.messages.find(m => m.role === 'user')?.content ?? '';
      const transcript = i === open ? `<tr><td colspan="4" style="background:#FAF6EF;padding:16px 18px">${c.messages.map(m => `<div style="margin:0 0 10px;${m.role === 'user' ? '' : 'padding-left:18px;border-left:2px solid #E8DDD1'}"><div class="xs muted" style="margin-bottom:3px">${m.role === 'user' ? 'Shopper' : 'Bea'}</div><div style="font-size:13.5px;white-space:pre-wrap">${esc(m.content)}</div></div>`).join('')}</td></tr>` : '';
      return `<tr data-i="${i}" style="cursor:pointer" data-testid="row-bea-${i}"><td><b style="font-weight:500">${esc(first.slice(0, 140) || '(no question)')}</b></td><td>${c.turns}</td><td>${esc(day(c.updatedAt))}</td><td style="text-align:right"><span class="btn g s">${i === open ? 'Hide' : 'Read'}</span></td></tr>${transcript}`;
    }).join('');
    content.innerHTML = page(content, 'Insight', 'Bea conversations', 'What shoppers ask Bea. No names or contact details are kept, and chats are forgotten after 90 days.')
      + `<div class="grid g3" style="margin-bottom:18px"><div class="card stat"><div class="cap">Conversations</div><div class="n" data-testid="text-bea-total">${chats.length}</div><div class="d">last 90 days</div></div><div class="card stat"><div class="cap">This week</div><div class="n">${week}</div><div class="d">last 7 days</div></div><div class="card stat"><div class="cap">Questions asked</div><div class="n">${chats.reduce((s, c) => s + c.turns, 0)}</div><div class="d">across all chats</div></div></div>`
      + `<div class="card tight"><table><thead><tr><th>First question</th><th>Questions</th><th>Last message</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-bea-empty">No conversations yet. They appear here as shoppers chat with Bea.</td></tr>'}</tbody></table></div>`;
    $$<HTMLElement>(content, 'tr[data-i]').forEach(tr => tr.addEventListener('click', () => { const i = Number(tr.getAttribute('data-i')); open = open === i ? -1 : i; render(); }));
  };
  content.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  void (async () => { const t = await token(); chats = await liveApi<Chat[]>(t, '/admin/content/bea'); render(); })().catch(e => failed(content, e, 'Bea conversations'));
}

// Media library ----------------------------------------------------------------------------------
interface Media { bucket: string; path: string; createdAt: string; bytes: number | null; by: string; area: string }
function media(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content'); if (!content) return;
  tid(content, 'admin-media');
  let items: Media[] = []; let filter: 'all' | 'maker-media' | 'site-media' = 'all'; let msg = '';
  const size = (b: number | null) => !b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
  const render = () => {
    const shown = items.filter(m => filter === 'all' || m.bucket === filter);
    const tab = (k: typeof filter, t: string) => `<a href="#" data-tab="${k}" class="${filter === k ? 'on' : ''}">${t} (${k === 'all' ? items.length : items.filter(m => m.bucket === k).length})</a>`;
    content.innerHTML = page(content, 'Content', 'Media library', 'Every photo makers and the team have uploaded. Buyers can’t upload photos yet; when they can, theirs will appear here too.',
      `<label class="btn p" style="cursor:pointer">Upload photos<input type="file" multiple accept="image/jpeg,image/png,image/webp" data-up style="display:none" data-testid="upload-media"></label>`)
      + (msg ? `<div class="note s" style="margin:0 0 14px"><div>${esc(msg)}</div></div>` : '')
      + `<div class="tabs">${tab('all', 'All')}${tab('maker-media', 'Makers')}${tab('site-media', 'Baksa team')}</div>`
      + (shown.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px">${shown.map(m => { const url = siteMediaUrl(m.bucket, m.path); return `<a href="${esc(url)}" target="_blank" rel="noopener" class="card" style="padding:8px;display:block;color:inherit;text-decoration:none" data-testid="media-item"><img src="${esc(url)}" alt="" loading="lazy" style="width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;background:#F0E8DE"><div style="font-size:12.5px;font-weight:500;margin-top:8px">${esc(m.by)}</div><div class="xs muted">${esc([m.area, day(m.createdAt), size(m.bytes)].filter(Boolean).join(' · '))}</div></a>`; }).join('')}</div>`
        : '<div class="card"><p class="muted" style="text-align:center;padding:18px 0" data-testid="text-media-empty">No photos yet. Makers’ product and page photos, and the team’s uploads, appear here.</p></div>');
    $$<HTMLAnchorElement>(content, '[data-tab]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); filter = a.getAttribute('data-tab') as typeof filter; render(); }));
    $<HTMLInputElement>(content, 'input[data-up]')?.addEventListener('change', e => void (async () => {
      const files = Array.from((e.target as HTMLInputElement).files ?? []).slice(0, 20); if (!files.length) return;
      msg = 'Uploading…'; render();
      const r = await uploadPhotos(files, { bucket: 'site-media', folder: 'library', publicBase: `${storageBase}/storage/v1/object/public/site-media/library/` }, 'photos');
      msg = `${r.urls.length} uploaded${r.failed ? `, ${r.failed} could not be (JPEG, PNG or WebP only)` : ''}.`; await load();
    })());
  };
  const load = async () => { items = await liveApi<Media[]>(await token(), '/admin/content/media'); render(); };
  content.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  load().catch(e => failed(content, e, 'The media library'));
}

// Analytics ----------------------------------------------------------------------------------------
interface Stats { from: string; to: string; trackingSince: string | null; visitors: number; views: number; bagAdds: number; orders: number; sales: number; buyers: number; beaChats: number;
  sources: Record<string, number>; topViewed: { product: string; maker: string; views: number; bagAdds: number }[]; makers: { maker: string; orders: number; sold: number; revenue: number }[] }
function analytics(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content'); if (!content) return;
  tid(content, 'admin-analytics');
  let period = 30;
  const n = (v: number) => v.toLocaleString('en-IN');
  const render = (s: Stats, rows: { day: string; visitors: number; orders: number }[]) => {
    const max = Math.max(1, ...rows.map(r => r.visitors));
    const w = 720, h = 140, bw = Math.max(2, w / Math.max(rows.length, 1) - 2);
    const bars = rows.map((r, i) => `<rect x="${i * (w / rows.length)}" y="${h - (r.visitors / max) * (h - 10)}" width="${bw}" height="${(r.visitors / max) * (h - 10)}" rx="1.5" fill="#752F43" opacity=".8"><title>${esc(day(r.day))}: ${r.visitors} visitors, ${r.orders} orders</title></rect>`).join('');
    const stat = (cap: string, v: string, d: string, id = '') => `<div class="card stat"><div class="cap">${cap}</div><div class="n"${id ? ` data-testid="${id}"` : ''}>${v}</div><div class="d">${d}</div></div>`;
    const srcNames: Record<string, string> = { bea: 'Bea', search: 'Search', shop: 'Shop', maker: 'Maker pages', home: 'Home', direct: 'Direct', other: 'Other' };
    const sources = Object.entries(s.sources ?? {}).sort((a, b) => b[1] - a[1]);
    const total = sources.reduce((t, [, v]) => t + v, 0) || 1;
    const empty = (t: string) => `<p class="muted sm" style="padding:10px 0">${t}</p>`;
    content.innerHTML = page(content, 'Insight', 'Analytics', `Real activity on the site${s.trackingSince ? `, tracked since ${esc(day(s.trackingSince))}` : '. Tracking starts with the first product view'}.`)
      + `<div class="tabs">${[7, 30, 90, 365].map(d => `<a href="#" data-days="${d}" class="${period === d ? 'on' : ''}">${d === 365 ? '12 months' : `${d} days`}</a>`).join('')}</div>`
      + `<div class="grid g4" style="margin-bottom:18px">${stat('Visitors', n(s.visitors), 'people who viewed a product', 'text-analytics-visitors')}${stat('Sales', formatINR(s.sales), `${n(s.orders)} paid order${s.orders === 1 ? '' : 's'}`)}${stat('Buy rate', s.visitors ? `${((s.buyers / s.visitors) * 100).toFixed(1)}%` : '—', `${n(s.buyers)} buyer${s.buyers === 1 ? '' : 's'}`)}${stat('Added to bag', n(s.bagAdds), `from ${n(s.views)} product views`)}</div>`
      + `<div class="card" style="margin-bottom:18px"><div class="ch"><h3>Visitors each day</h3><span class="xs muted">${esc(day(s.from))} – ${esc(day(s.to))}</span></div>${rows.some(r => r.visitors) ? `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:160px;margin-top:10px" preserveAspectRatio="none">${bars}</svg>` : empty('No visits in this period yet.')}</div>`
      + `<div class="grid g2" style="align-items:start;margin-bottom:18px"><div class="card"><div class="ch"><h3>Where product views come from</h3></div>${sources.length ? sources.map(([k, v]) => `<div style="margin:10px 0"><div class="row" style="justify-content:space-between;font-size:13px"><span>${esc(srcNames[k] ?? k)}</span><span class="muted">${n(v)} · ${Math.round((v / total) * 100)}%</span></div><div class="bar" style="height:6px;margin-top:5px"><i style="width:${(v / total) * 100}%;background:#752F43"></i></div></div>`).join('') : empty('No product views yet.')}</div>
        <div class="card"><div class="ch"><h3>Bea</h3></div><div class="serif" style="font-size:34px;margin:8px 0 4px">${n(s.beaChats)}</div><p class="muted sm">conversations in this period. <a href="#" data-route="/admin/bea" style="color:#752F43">Read them</a></p></div></div>`
      + `<div class="grid g2" style="align-items:start"><div class="card tight"><table><thead><tr><th>Most viewed</th><th>Views</th><th>Bag</th></tr></thead><tbody>${s.topViewed.length ? s.topViewed.map(p => `<tr><td><b style="font-weight:500">${esc(p.product)}</b>${sub(p.maker)}</td><td>${n(p.views)}</td><td>${n(p.bagAdds)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted" style="padding:18px">No product views yet.</td></tr>'}</tbody></table></div>
        <div class="card tight"><table><thead><tr><th>Makers by sales</th><th>Orders</th><th>Sales</th></tr></thead><tbody>${s.makers.length ? s.makers.map(m => `<tr><td><b style="font-weight:500">${esc(m.maker)}</b>${sub(`${n(m.sold)} item${m.sold === 1 ? '' : 's'}`)}</td><td>${n(m.orders)}</td><td>${formatINR(m.revenue)}</td></tr>`).join('') : '<tr><td colspan="3" class="muted" style="padding:18px">No paid orders yet.</td></tr>'}</tbody></table></div></div>`;
    $$<HTMLAnchorElement>(content, '[data-days]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); period = Number(a.getAttribute('data-days')); void load(); }));
  };
  const load = async () => {
    const raw = await liveApi<Stats & { days: unknown }>(await token(), `/admin/content/analytics?days=${period}`);
    render(raw, Array.isArray(raw.days) ? raw.days : []);
  };
  content.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  load().catch(e => failed(content, e, 'Analytics'));
}

// Coupons -------------------------------------------------------------------------------------------
function coupons(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content'); if (!content) return;
  tid(content, 'admin-coupons');
  content.innerHTML = page(content, 'Sell', 'Coupons', 'Discount codes for shoppers.')
    + '<div class="card" style="text-align:center;padding:40px 24px" data-testid="text-coupons-empty"><h3>No coupons yet</h3><p class="muted sm" style="max-width:460px;margin:10px auto 0">Coupons aren’t switched on at checkout yet. When you need one for a campaign, add it as a Dev request with its Jira ticket and it will be built for you.</p><button type="button" class="btn g s" data-route="/admin/dev-requests" style="margin-top:16px">Go to Dev requests</button></div>';
}

const pages: Record<string, (ctx: Ctx) => void> = {
  '/admin/journal': journal, '/admin/events': events, '/admin/dsdt': dsdt, '/admin/dev-requests': devRequests, '/admin/dev': devRequests,
  '/admin/bea': bea, '/admin/media': media, '/admin/analytics': analytics, '/admin/coupons': coupons,
};
/** Live admin: draws the content page for this path; false when the path isn't one of these. */
export function adminContentLive(ctx: Ctx, supabaseUrl: string): boolean {
  storageBase = supabaseUrl.replace(/\/+$/, '');
  const fn = pages[ctx.path];
  if (!fn) return false;
  fn(ctx);
  return true;
}
