/**
 * Admin → Makers: maker page changes waiting for review (roadmap M.5, script 025).
 * Shows what each maker wants to change against what's public now; Approve puts
 * the draft live, Ask for changes sends a note back to their My maker page.
 */
import { $$, esc, tid } from '../dom';
import { liveApi } from '../live-api';

interface PageFields { displayName: string; city: string; craft: string; tagline: string; story: string; instagram: string; portrait: string; startedYear: number | null; workshopImages: string[] }
interface Waiting { id: string; brand: string; published: boolean; submittedAt: string; draft: Partial<PageFields>; current: PageFields }
const LABELS: [keyof PageFields, string][] = [['portrait', 'Portrait'], ['displayName', 'Name'], ['city', 'Where they work'], ['craft', 'Craft'],
  ['tagline', 'One line'], ['story', 'Story'], ['instagram', 'Instagram'], ['startedYear', 'Started in'], ['workshopImages', 'Workshop photos']];

const show = (k: keyof PageFields, v: unknown) => {
  if (k === 'portrait') return v ? `<img src="${esc(String(v))}" alt="" style="width:64px;height:78px;object-fit:cover;border-radius:32px 32px 8px 8px">` : '<span class="muted">None</span>';
  if (k === 'workshopImages') { const a = (v as string[] | undefined) ?? []; return a.length ? a.map(u => `<img src="${esc(u)}" alt="" style="width:54px;height:54px;object-fit:cover;border-radius:6px;margin:0 4px 4px 0">`).join('') : '<span class="muted">None</span>'; }
  const s = v === null || v === undefined ? '' : String(v);
  return s ? `<span style="white-space:pre-line">${esc(s)}</span>` : '<span class="muted">Empty</span>';
};

/** Renders the panel into `host` (re-callable after the Makers table redraws). */
export async function mountPageReviews(host: HTMLElement, token: string, onDone: () => void) {
  let pages: Waiting[];
  try { pages = (await liveApi<{ pages: Waiting[] }>(token, '/admin/makers/page-reviews')).pages; }
  catch (e) { host.innerHTML = /script 025/.test(String((e as Error).message)) ? `<div class="card" style="margin-bottom:18px"><p class="sm muted" style="margin:0">${esc((e as Error).message)}</p></div>` : ''; return; }
  tid(host, 'admin-page-reviews');
  if (!pages.length) { host.innerHTML = ''; return; }
  host.innerHTML = `<div class="card" style="margin-bottom:18px;border-color:#C98EA0"><div class="row" style="margin-bottom:6px"><h3 style="flex:1">Maker page changes waiting</h3><span class="pill t-hot">${pages.length}</span></div>
    ${pages.map(p => {
      const changed = LABELS.filter(([k]) => p.draft[k] !== undefined && JSON.stringify(p.draft[k] ?? '') !== JSON.stringify(p.current[k] ?? ''));
      return `<div data-page="${esc(p.id)}" data-testid="page-review-${esc(p.id)}" style="border-top:1px solid #F0E8DE;padding:16px 0">
        <div class="row"><b style="font-weight:500;flex:1">${esc(p.brand)}</b><span class="xs muted">${p.published ? 'Public page' : 'Shop not published yet'} · sent ${new Date(p.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span></div>
        ${changed.length ? `<table style="margin-top:10px"><thead><tr><th style="width:150px"></th><th>Now</th><th>Proposed</th></tr></thead><tbody>${changed.map(([k, l]) =>
          `<tr><td class="xs muted">${l}</td><td style="font-size:13px;vertical-align:top">${show(k, p.current[k])}</td><td style="font-size:13px;vertical-align:top;background:#FBF7F1">${show(k, p.draft[k])}</td></tr>`).join('')}</tbody></table>`
          : '<p class="sm muted" style="margin:8px 0">No visible differences from the public page.</p>'}
        <div class="row" style="gap:8px;margin-top:12px;align-items:flex-start"><input data-note placeholder="Note to the maker (needed to ask for changes)" maxlength="1000" data-testid="input-page-note-${esc(p.id)}"
          style="flex:1;height:34px;border:1px solid #E8DDD1;border-radius:10px;padding:0 12px;font:inherit;font-size:13px">
          <button type="button" class="btn s" data-decide="changes" data-testid="button-page-changes-${esc(p.id)}">Ask for changes</button>
          <button type="button" class="btn p s" data-decide="approved" data-testid="button-page-approve-${esc(p.id)}">Approve</button></div>
        <p class="xs" data-msg style="margin:8px 0 0;color:#752F43"></p></div>`;
    }).join('')}</div>`;
  $$<HTMLElement>(host, '[data-page]').forEach(row => {
    const id = row.getAttribute('data-page')!;
    $$<HTMLButtonElement>(row, '[data-decide]').forEach(b => b.addEventListener('click', async () => {
      const decision = b.getAttribute('data-decide')!, note = (row.querySelector('[data-note]') as HTMLInputElement).value.trim();
      const msg = row.querySelector('[data-msg]') as HTMLElement;
      if (decision === 'changes' && !note) { msg.textContent = 'Write a note telling the maker what to change.'; return; }
      b.disabled = true;
      try { const r = await liveApi<{ message: string }>(token, `/admin/makers/${id}/page-review`, { method: 'POST', body: { decision, note } }); msg.textContent = r.message; setTimeout(onDone, 900); }
      catch (e) { msg.textContent = e instanceof Error ? e.message : 'The review could not be saved.'; b.disabled = false; }
    }));
  });
}
