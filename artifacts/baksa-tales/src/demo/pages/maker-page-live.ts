/**
 * "My maker page" on real data (roadmap M.5). The approved MakerPageEditor:
 * portrait, name, where they work, craft, one line, story, Instagram, the year
 * they started and workshop photos, with a live preview. Saves go to a private
 * draft; "Send for review" hands it to the Baksa team, and the public page
 * changes only once they approve it (script 025).
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { uploadPhotos, type MediaTarget } from '../media-upload';

interface Page { displayName: string; city: string; craft: string; tagline: string; story: string; instagram: string; portrait: string; startedYear: number | null; workshopImages: string[] }
interface Payload {
  maker: { id: string; brand: string; published: boolean; slug: string };
  current: Page; draft: Partial<Page> | null; status: 'published' | 'draft' | 'review' | 'changes'; reviewNote: string; media: MediaTarget;
}
const STATUS: Record<Payload['status'], [string, string]> = {
  published: ['', ''],
  draft: ['Draft saved', 'You have changes that only you can see. Send them for review when you’re ready.'],
  review: ['With the Baksa team', 'Your changes are waiting for review. Your public page updates as soon as they’re approved.'],
  changes: ['Changes asked', ''],
};

export function hydrateMakerPageLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $(root, '.content');
  const grid = content ? $(content, '.grid.g2') : null;
  const form = grid?.children[0] as HTMLElement | undefined, side = grid?.children[1] as HTMLElement | undefined;
  if (!content || !grid || !form || !side) return;
  $$(content, '.sample').forEach(el => el.remove());
  tid(form, 'maker-page-form'); tid(side, 'maker-page-preview');

  let data: Payload | null = null;
  let p: Page = { displayName: '', city: '', craft: '', tagline: '', story: '', instagram: '', portrait: '', startedYear: null, workshopImages: [] };
  let flash: { text: string; ok: boolean } | null = null;
  let busy = false;
  const auth = async () => {
    const supabase = await supabaseClient();
    const { data: s } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return s.session?.access_token ?? '';
  };

  const field = (k: keyof Page, label: string, opts: { ph?: string; help?: string; area?: boolean; max?: number; prefix?: string } = {}) => {
    const v = esc(String(p[k] ?? ''));
    const ctl = opts.area
      ? `<textarea data-f="${k}" data-testid="input-page-${k}" rows="8" maxlength="${opts.max ?? 5000}" placeholder="${esc(opts.ph ?? '')}" style="width:100%;border:0;outline:0;font:inherit;background:transparent;resize:vertical">${v}</textarea>`
      : `${opts.prefix ? `<span class="muted">${opts.prefix}</span>` : ''}<input data-f="${k}" data-testid="input-page-${k}" maxlength="${opts.max ?? 120}" value="${v}" placeholder="${esc(opts.ph ?? '')}" style="flex:1;min-width:0;border:0;outline:0;font:inherit;background:transparent">`;
    return `<div class="fl"><label>${label}</label><div class="in${opts.area ? ' ta' : ''}">${ctl}</div>${opts.help ? `<span class="help">${opts.help}</span>` : ''}</div>`;
  };

  function renderForm() {
    if (!data) return;
    const [title, text] = STATUS[data.status];
    const banner = data.status === 'published' ? '' : `<div class="note ${data.status === 'changes' ? 'b' : data.status === 'review' ? '' : 'l'}" data-testid="text-page-status" style="margin-bottom:18px"><div><b style="font-weight:500">${title}.</b> ${esc(data.status === 'changes' ? `The Baksa team asked: “${data.reviewNote}” Make the changes and send it again.` : text)}</div></div>`;
    const msg = flash ? `<div class="note ${flash.ok ? 's' : 'b'}" data-testid="text-page-flash" style="margin:14px 0"><div>${esc(flash.text)}</div></div>` : '';
    form!.innerHTML = `${banner}<h3>About you</h3>
      <div class="row" style="gap:16px;margin:16px 0 20px;align-items:center">
        <span class="thumb" style="width:76px;height:92px;border-radius:40px 40px 10px 10px;background:#F8ECE7;overflow:hidden">${p.portrait ? `<img src="${esc(p.portrait)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
        <div style="flex:1"><div style="font-size:14px;font-weight:500">Your portrait</div><p class="xs muted" style="margin:2px 0 10px">A real photo of you or your team at work. It shows in an arch frame.</p>
          <label class="btn s" style="cursor:pointer">${p.portrait ? 'Change photo' : 'Upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" data-upload="portrait" data-testid="input-page-portrait" style="display:none"></label>
          ${p.portrait ? '<button type="button" class="btn g s" data-clear="portrait" style="margin-left:6px">Remove</button>' : ''}</div></div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 18px">
        <div class="fl"><label>Shop name</label><div class="in" style="background:#FBF7F1">${esc(data.maker.brand)}</div><span class="help">To change it, message the Baksa team.</span></div>
        ${field('displayName', 'Your name', { ph: 'Ritu Sharma' })}${field('city', 'Where you work', { ph: 'Gurugram', max: 100 })}${field('craft', 'Your craft', { ph: 'Soy wax florals' })}</div>
      ${field('tagline', 'One line, in your words', { ph: 'Small details. Lasting impressions.', max: 200, help: 'Shows big on your page, like a quote.' })}
      ${field('story', 'Your story', { area: true, ph: 'How you started, who makes the pieces, where and how. 3–5 short paragraphs.', help: 'Tip: talk about the hands and the place. Customers love the details.' })}
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 18px">${field('instagram', 'Instagram', { prefix: '@', ph: 'yourbrand', max: 60 })}
        <div class="fl"><label>Started in</label><div class="in"><input data-f="startedYear" data-testid="input-page-startedYear" inputmode="numeric" maxlength="4" value="${p.startedYear ?? ''}" placeholder="2019" style="flex:1;min-width:0;border:0;outline:0;font:inherit;background:transparent"></div></div></div>
      <div class="fl"><label>Workshop photos</label><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px" data-testid="page-workshop">
        ${p.workshopImages.map((u, i) => `<div style="position:relative;aspect-ratio:1;border-radius:12px;overflow:hidden;background:#F5EFE7"><img src="${esc(u)}" alt="" style="width:100%;height:100%;object-fit:cover">
          <button type="button" data-remove="${i}" aria-label="Remove photo" style="position:absolute;right:6px;top:6px;width:26px;height:26px;min-width:0;min-height:0;padding:0;border-radius:50%;border:0;background:#FFFDF9;cursor:pointer;font-size:15px;line-height:26px">×</button></div>`).join('')}
        ${p.workshopImages.length < 6 ? `<label style="aspect-ratio:1;border-radius:12px;border:1.5px dashed #D9CDC1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;cursor:pointer;color:#752F43;font-size:13px">
          <span style="font-size:24px;line-height:1">+</span>Add<input type="file" multiple accept="image/jpeg,image/png,image/webp" data-upload="workshop" data-testid="input-page-workshop" style="display:none"></label>` : ''}</div>
        <span class="help">Up to six: your hands at work, your tools, the place.</span></div>
      <div class="note l" style="margin:6px 0 16px"><div>Changes go to the Baksa team first. Your page updates once they say yes.</div></div>
      ${msg}<div class="row" style="gap:10px"><a class="btn g" href="#" data-act="save" data-testid="button-page-save">Save draft</a><a class="btn p" href="#" data-act="send" data-testid="button-page-send">Send for review</a></div>`;
    wire();
  }

  function renderPreview() {
    if (!data) return;
    const eb = [p.city, p.craft, p.startedYear ? `since ${p.startedYear}` : ''].filter(Boolean).join(' · ');
    const url = `/makers/${data.maker.slug}`;
    side!.innerHTML = `<div class="row" style="margin-bottom:10px"><span class="cap" style="flex:1">How your page looks</span>
        ${data.maker.published ? `<a class="lnk xs" href="${esc(url)}" data-go="${esc(url)}" data-testid="link-page-open">Open full page</a>` : '<span class="xs muted">Goes public when your shop is published</span>'}</div>
      <div class="card" style="padding:0;overflow:hidden">
        <div class="row" style="gap:16px;padding:22px;background:#F8ECE7;align-items:center">
          <span style="width:84px;height:104px;border-radius:44px 44px 12px 12px;overflow:hidden;background:#EBDCD3;flex:none">${p.portrait ? `<img src="${esc(p.portrait)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
          <div><div class="eb">${esc(eb || 'Where you work · your craft')}</div><div class="big" style="font-size:30px;margin-top:6px">${esc(data.maker.brand)}</div>${p.displayName ? `<div class="sm muted">by ${esc(p.displayName)}</div>` : ''}</div></div>
        <div style="padding:22px"><div class="serif" style="font-size:20px;font-style:italic;color:#752F43">${p.tagline ? `“${esc(p.tagline)}”` : '<span class="muted">“Your line in your words.”</span>'}</div>
          <p class="sm muted" style="margin-top:12px;line-height:1.6;white-space:pre-line">${p.story ? esc(p.story.length > 360 ? `${p.story.slice(0, 360)}…` : p.story) : 'Your story…'}</p>
          ${p.workshopImages.length ? `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px">${p.workshopImages.slice(0, 3).map(u => `<div style="aspect-ratio:1;border-radius:8px;overflow:hidden"><img src="${esc(u)}" alt="" style="width:100%;height:100%;object-fit:cover"></div>`).join('')}</div>` : ''}
          ${p.instagram ? `<p class="xs muted" style="margin-top:12px">Instagram @${esc(p.instagram)}</p>` : ''}</div></div>`;
    $<HTMLAnchorElement>(side!, '[data-go]')?.addEventListener('click', e => { e.preventDefault(); window.open(url, '_blank', 'noopener'); });
  }

  function read() {
    $$<HTMLInputElement | HTMLTextAreaElement>(form!, '[data-f]').forEach(el => {
      const k = el.getAttribute('data-f') as keyof Page;
      if (k === 'startedYear') { const y = el.value.trim(); p.startedYear = /^\d{4}$/.test(y) ? Number(y) : null; }
      else (p as unknown as Record<string, unknown>)[k] = k === 'instagram' ? el.value.trim().replace(/^@+/, '') : el.value;
    });
  }
  function yearProblem(): string {
    const y = $<HTMLInputElement>(form!, '[data-f="startedYear"]')?.value.trim() ?? '';
    return y && (!/^\d{4}$/.test(y) || Number(y) < 1900 || Number(y) > new Date().getFullYear()) ? 'Started in: use a four-digit year, like 2019.' : '';
  }

  async function save(submit: boolean) {
    if (busy || !data) return;
    read();
    const problem = yearProblem() || (submit && !p.tagline.trim() ? 'Add your one line before sending it.' : '') || (submit && p.story.trim().length < 80 ? 'Write a few sentences of your story before sending it.' : '');
    if (problem) { flash = { text: problem, ok: false }; renderForm(); return; }
    busy = true;
    try {
      const r = await liveApi<{ status: string; message: string }>(await auth(), '/maker/page', { method: 'PUT', body: { draft: { ...p, instagram: p.instagram.replace(/^@/, '') }, submit } });
      data.status = r.status === 'submitted' ? 'review' : 'draft'; flash = { text: r.message, ok: true };
    } catch (e) { flash = { text: e instanceof Error ? e.message : 'Your page could not be saved.', ok: false }; }
    finally { busy = false; renderForm(); renderPreview(); }
  }

  async function upload(kind: 'portrait' | 'workshop', files: FileList) {
    if (!data) return;
    read();
    const list = Array.from(files).slice(0, kind === 'portrait' ? 1 : 6 - p.workshopImages.length);
    flash = { text: 'Uploading…', ok: true }; renderForm();
    const { urls, failed } = await uploadPhotos(list, data.media, 'page');
    if (kind === 'portrait' && urls[0]) p.portrait = urls[0]; else p.workshopImages.push(...urls);
    flash = failed ? { text: 'A photo could not be uploaded. Use JPG, PNG or WebP photos.', ok: false } : { text: 'Photo added. Save or send for review to keep it.', ok: true };
    renderForm(); renderPreview();
  }

  function wire() {
    $$<HTMLElement>(form!, '[data-act]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); void save(a.getAttribute('data-act') === 'send'); }));
    $$<HTMLInputElement>(form!, '[data-upload]').forEach(inp => inp.addEventListener('change', () => { if (inp.files?.length) void upload(inp.getAttribute('data-upload') as 'portrait' | 'workshop', inp.files); }));
    $$<HTMLElement>(form!, '[data-remove]').forEach(b => b.addEventListener('click', () => { read(); p.workshopImages.splice(Number(b.getAttribute('data-remove')), 1); renderForm(); renderPreview(); }));
    $<HTMLElement>(form!, '[data-clear="portrait"]')?.addEventListener('click', () => { read(); p.portrait = ''; renderForm(); renderPreview(); });
    $$<HTMLInputElement | HTMLTextAreaElement>(form!, '[data-f]').forEach(el => el.addEventListener('input', () => { read(); renderPreview(); }));
  }

  async function load() {
    try {
      const t = await auth();
      if (!t) { form!.innerHTML = '<p class="muted">Sign in with your maker account.</p>'; return; }
      data = await liveApi<Payload>(t, '/maker/page');
      p = { ...data.current, ...(data.draft ?? {}) } as Page;
      p.workshopImages = [...(p.workshopImages ?? [])];
      renderForm(); renderPreview();
    } catch (e) { form!.innerHTML = `<p class="muted" data-testid="text-page-error">${esc(e instanceof Error ? e.message : 'Your page could not be loaded.')}</p>`; side!.innerHTML = ''; }
  }
  form.innerHTML = '<p class="muted">Loading…</p>'; side.innerHTML = '';
  void load();
}
