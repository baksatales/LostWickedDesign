/**
 * Admin Buzz Lab (/admin/buzz-lab, roadmap A.13, script 033): the courses
 * makers see. Each course runs on TagMango (payment, GST included, no refunds);
 * here the team adds its photo, details and TagMango link, and publishes it.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';
import { courseCard, courseLine, type Course } from './maker-buzzlab-live';

interface AdminCourse extends Course { published: boolean; forMakers: boolean; sort: number }
const box = 'width:100%;border:1px solid #E8DDD1;border-radius:10px;background:#FFFDF9;padding:9px 12px;font:inherit;font-size:13.5px';

export function hydrateAdminCourses(ctx: Ctx) {
  const content = $<HTMLElement>(ctx.root, '.content');
  if (!content) return;
  tid(content, 'admin-courses');
  $$<HTMLAnchorElement>(ctx.root, 'aside a.it').forEach(a => a.classList.toggle('on', /Buzz Lab/.test(a.textContent ?? '')));
  let list: AdminCourse[] = [];
  let editing: Partial<AdminCourse> | null = null;
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;
  const token = async () => {
    const supabase = await supabaseClient();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return data.session?.access_token ?? '';
  };
  const note = () => flash ? `<div class="note ${flash.ok ? 's' : 'b'}" style="margin:12px 0" data-testid="text-courses-flash"><div>${esc(flash.text)}</div></div>` : '';

  function form(c: Partial<AdminCourse>) {
    const f = (k: string, label: string, val: string, ph = '', extra = '') => `<label style="display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:500">${label}<input data-f="${k}" value="${esc(val)}" placeholder="${esc(ph)}" ${extra} data-testid="input-course-${k}" style="${box}"></label>`;
    return `<div class="card" style="margin-bottom:18px" data-testid="card-course-form"><h3>${c.id ? 'Edit course' : 'Add a course'}</h3>
      <p class="sm muted" style="margin:4px 0 14px">Create the course on TagMango first (price including GST, no refunds), then paste its page link here.</p>
      <div style="display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);gap:12px 16px">
        ${f('title', 'Title', c.title ?? '', 'Product photos on a phone', 'maxlength="120"')}
        <label style="display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:500">Kind<select data-f="format" style="${box}"><option value="live"${c.format === 'live' ? ' selected' : ''}>Live</option><option value="recorded"${c.format === 'recorded' ? ' selected' : ''}>Recorded</option></select></label>
        ${f('price', 'Price, GST included (₹)', c.pricePaise !== undefined ? String(c.pricePaise / 100) : '', '1499 (0 for free)', 'inputmode="decimal"')}
        ${f('scheduleText', 'When (live)', c.scheduleText ?? '', 'Sat 7 Dec, 11 am', 'maxlength="120"')}
        ${f('durationText', 'Length', c.durationText ?? '', '90 min / 6 short parts', 'maxlength="80"')}
        ${f('seats', 'Seats (live, optional)', c.seats ? String(c.seats) : '', '30', 'inputmode="numeric"')}</div>
      <label style="display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:500;margin-top:12px">What they’ll learn<textarea data-f="description" rows="3" maxlength="1500" style="${box};resize:vertical">${esc(c.description ?? '')}</textarea></label>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,120px);gap:12px 16px;margin-top:12px">
        ${f('url', 'TagMango link', c.url ?? '', 'https://….tagmango.com/…', 'maxlength="500"')}${f('imageUrl', 'Photo link (optional)', c.imageUrl ?? '', 'https://…', 'maxlength="500"')}${f('sort', 'Order', String(c.sort ?? 0), '0', 'inputmode="numeric"')}</div>
      <label style="display:flex;gap:8px;align-items:center;font-size:13.5px;margin-top:14px"><input type="checkbox" data-f="published" ${c.published ? 'checked' : ''} data-testid="check-course-published">Show to makers in the Buzz Lab</label>
      ${note()}<div class="row" style="gap:10px;margin-top:14px"><button type="button" class="btn p s" data-save data-testid="button-save-course">Save</button><button type="button" class="btn g s" data-cancel>Cancel</button></div></div>`;
  }
  function render() {
    const rows = list.map(c => `<tr data-course="${esc(c.id)}" data-testid="row-course-${esc(c.id)}"><td><b style="font-weight:500">${esc(c.title)}</b><span style="display:block;font-size:12px;color:#8A7C75">${esc(courseLine(c))}</span></td>
      <td>${c.pricePaise ? formatINR(c.pricePaise) : 'Free'}</td><td>${c.published ? '<span class="pill t-ok">Shown</span>' : '<span class="pill" style="background:#F0E8DE;color:#71645E">Draft</span>'}</td>
      <td><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" style="color:#752F43">TagMango</a></td><td><button type="button" class="btn g s" data-edit>Edit</button></td></tr>`).join('');
    const shown = list.filter(c => c.published);
    content!.innerHTML = `<div class="ph"><div class="t"><div class="row" style="gap:14px"><span class="eb">Programmes</span></div><h1>The Buzz Lab</h1>
      <p class="sub">Courses for makers. They pay and learn on TagMango; this is where they find them.</p></div>
      <div class="row"><button type="button" class="btn p" data-new data-testid="button-new-course">Add a course</button></div></div>
      ${editing ? form(editing) : note()}
      <div class="card tight"><table><thead><tr><th>Course</th><th>Price</th><th>Makers see it</th><th>Page</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" style="padding:28px;text-align:center;color:#8A7C75" data-testid="text-no-admin-courses">No courses yet.</td></tr>'}</tbody></table></div>
      ${shown.length ? `<h3 style="margin:26px 0 12px">How makers see it</h3><div class="grid g3" style="align-items:stretch">${shown.map(courseCard).join('')}</div>` : ''}`;
    $<HTMLElement>(content!, '[data-new]')?.addEventListener('click', () => { editing = { format: 'live', published: false, sort: 0 }; flash = null; render(); });
    $<HTMLElement>(content!, '[data-cancel]')?.addEventListener('click', () => { editing = null; flash = null; render(); });
    $<HTMLElement>(content!, '[data-save]')?.addEventListener('click', () => void save());
    $$<HTMLElement>(content!, 'tr[data-course]').forEach(tr => $<HTMLElement>(tr, '[data-edit]')?.addEventListener('click', () => { editing = list.find(c => c.id === tr.getAttribute('data-course')) ?? null; flash = null; render(); window.scrollTo({ top: 0 }); }));
  }
  async function save() {
    if (busy || !editing) return;
    const v = (k: string) => ($<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(content!, `[data-f="${k}"]`)?.value ?? '').trim();
    const price = Number(v('price').replace(/[,₹\s]/g, '')), seats = v('seats') ? Number(v('seats')) : null;
    const next: Partial<AdminCourse> = { ...editing, title: v('title'), format: v('format') as Course['format'], pricePaise: Number.isFinite(price) ? Math.round(price * 100) : NaN,
      scheduleText: v('scheduleText'), durationText: v('durationText'), seats, description: v('description'), url: v('url'), imageUrl: v('imageUrl'),
      sort: Number(v('sort')) || 0, published: $<HTMLInputElement>(content!, '[data-f="published"]')?.checked ?? false };
    if (!v('price') || !Number.isFinite(price) || price < 0) { editing = next; flash = { text: 'Enter the price in rupees (0 for free).', ok: false }; render(); return; }
    if (seats !== null && (!Number.isInteger(seats) || seats < 1)) { editing = next; flash = { text: 'Seats: a whole number, or leave it empty.', ok: false }; render(); return; }
    busy = true;
    try {
      const r = await liveApi<{ message: string }>(await token(), '/admin/courses', { method: 'POST', body: next });
      editing = null; flash = { text: r.message, ok: true }; await load();
    } catch (e) { editing = next; flash = { text: e instanceof Error ? e.message : 'The course could not be saved.', ok: false }; render(); }
    finally { busy = false; }
  }
  async function load() {
    const t = await token();
    if (!t) { content!.innerHTML = '<div class="card"><p class="muted">Sign in with your Baksa operator account.</p></div>'; return; }
    list = (await liveApi<{ courses: AdminCourse[] }>(t, '/admin/courses')).courses;
    render();
  }
  content.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  load().catch(e => { content!.innerHTML = `<div class="card"><p class="muted" data-testid="text-courses-error">${esc(e instanceof Error ? e.message : 'Courses could not be loaded.')}</p></div>`; });
}
