/**
 * The Buzz Lab for makers on real data (roadmap M.10, script 033): courses the
 * Baksa team runs on TagMango. Each card opens the course's TagMango page,
 * where the maker pays (GST included, no refunds) and joins live or recorded.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { liveApi, supabaseClient } from '../live-api';
import { formatINR } from '../store';

export interface Course { id: string; title: string; format: 'live' | 'recorded'; pricePaise: number; scheduleText: string; durationText: string; seats: number | null; description: string; imageUrl: string; url: string; by: string }

export const courseLine = (c: Course) => [c.format === 'live' ? 'Live' : 'Recorded', c.format === 'live' ? c.scheduleText : '', c.durationText].filter(Boolean).join(' · ');
export function courseCard(c: Course) {
  return `<div class="card" data-testid="course-${esc(c.id)}" style="padding:0;overflow:hidden;display:flex;flex-direction:column">
    <div style="aspect-ratio:16/9;background:#F3E9DF;${c.imageUrl ? '' : 'display:flex;align-items:center;justify-content:center;color:#B9A79A;font-size:13px'}">${c.imageUrl ? `<img src="${esc(c.imageUrl)}" alt="" style="width:100%;height:100%;object-fit:cover">` : 'The Buzz Lab'}</div>
    <div style="padding:18px 20px 20px;display:flex;flex-direction:column;gap:6px;flex:1">
      <div class="cap">${esc(courseLine(c))}</div><h3 style="margin:0">${esc(c.title)}</h3>
      ${c.description ? `<p class="sm muted" style="margin:0;line-height:1.55">${esc(c.description)}</p>` : ''}
      <div class="row" style="justify-content:space-between;align-items:center;margin-top:auto;padding-top:12px;gap:10px">
        <div><div style="font-size:16px;font-weight:500">${c.pricePaise ? formatINR(c.pricePaise) : 'Free for Baksa makers'}</div>${c.pricePaise ? '<div class="xs muted">GST included</div>' : ''}${c.seats && c.format === 'live' ? `<div class="xs muted">${c.seats} seats</div>` : ''}</div>
        <a class="btn p s" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" data-testid="button-join-${esc(c.id)}">${c.format === 'live' ? 'Join the class' : 'Start learning'}</a></div></div></div>`;
}

export function hydrateMakerBuzzLabLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $<HTMLElement>(root, '.content');
  const head = content ? $<HTMLElement>(content, '.ph') : null;
  if (!content || !head) return;
  $$(head, '.sample').forEach(el => el.remove());
  const sub = $<HTMLElement>(head, '.sub'); if (sub) sub.textContent = 'Short classes from the Baksa team to help your shop grow. Live and recorded, on TagMango.';
  Array.from(content.children).forEach(el => { if (el !== head) el.remove(); });
  const body = document.createElement('div'); tid(body, 'maker-buzzlab'); content.appendChild(body);
  body.innerHTML = '<div class="card"><p class="muted">Loading…</p></div>';
  void (async () => {
    try {
      const supabase = await supabaseClient();
      const t = supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? '' : '';
      if (!t) { body.innerHTML = '<div class="card"><p class="muted">Sign in with your maker account.</p></div>'; return; }
      const { courses } = await liveApi<{ courses: Course[] }>(t, '/maker/courses');
      body.innerHTML = `${courses.length ? `<div class="grid g3" style="align-items:stretch">${courses.map(courseCard).join('')}</div>`
          : '<div class="card" data-testid="text-no-courses" style="text-align:center;padding:40px 24px"><h3>New classes are on the way</h3><p class="sm muted" style="max-width:440px;margin:8px auto 0">Courses from the Baksa team will appear here: photos, pricing, writing your story, GST and more.</p></div>'}
        <div class="grid g2" style="margin-top:24px;align-items:start">
          <div class="card"><h3>Your classes</h3><p class="sm muted" style="margin:6px 0 0;line-height:1.6">After you join, your classes live on TagMango: sign in there with the same email or phone you paid with to watch recordings and join live sessions. Course fees include GST and aren’t refundable.</p></div>
          <div class="card"><h3>Teach with us</h3><p class="sm muted" style="margin:6px 0 12px;line-height:1.6">You know something other makers want to learn? Propose a live workshop or a recorded masterclass.</p>
            <a class="btn s" href="/maker/messages" data-testid="button-propose-class">Propose a class</a></div></div>`;
      $<HTMLElement>(body, '[data-testid="button-propose-class"]')?.addEventListener('click', e => { e.preventDefault(); ctx.navigate('/maker/messages?subject=' + encodeURIComponent('Proposing a class')); });
    } catch (e) { body.innerHTML = `<div class="card"><p class="muted" data-testid="text-buzzlab-error">${esc(e instanceof Error ? e.message : 'Courses could not be loaded.')}</p></div>`; }
  })();
}
