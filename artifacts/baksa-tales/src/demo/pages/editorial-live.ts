/**
 * Public editorial pages on real data (launch clean-up, script 035): the
 * Journal and its stories, Home's "Today's tales", Event Spaces, and Dil Se
 * Duniya Tak (videos embedded from YouTube or Instagram). Nothing here shows
 * demo content: a part with no real content yet is hidden.
 */
import { $, $$, type Ctx, esc, tid } from '../dom';

export interface Story { id: string; slug: string; title: string; category: string; excerpt: string; coverUrl: string; author: string; publishedAt: string | null; readMinutes: number; maker: { id: string; brand: string } | null; body?: string }
export interface EventItem { id: string; name: string; tagline: string; datesText: string; startsOn: string | null; venue: string; city: string; description: string; photos: string[]; linkUrl: string; linkLabel: string; makersText: string; upcoming: boolean; published?: boolean }
export interface DsdtItem { id: string; kind: 'trailer' | 'episode' | 'live'; title: string; guest: string; brand: string; city: string; lengthText: string; summary: string; videoUrl: string; datesText: string; venue: string; partner: string; linkUrl: string; sort: number; published?: boolean }

const SERIF = "font-family:'Bodoni Moda',Didot,Georgia,serif;font-weight:400";
const WRAP = 'max-width:1280px;margin:0 auto;padding:0 64px;box-sizing:border-box';
const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
async function get<T>(path: string, fallback: T): Promise<T> {
  try { const r = await fetch(`/api${path}`, { cache: 'no-store' }); return r.ok ? await r.json() as T : fallback; } catch { return fallback; }
}

/** A safe embed address for a YouTube or Instagram link, or '' if it isn't one. Exported for tests. */
export function embedUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return '';
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id = '';
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (host === 'youtube.com') id = u.searchParams.get('v') ?? (u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] ?? '');
    if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
    const ig = host === 'instagram.com' ? u.pathname.match(/^\/(p|reel|tv)\/([A-Za-z0-9_-]+)/) : null;
    if (ig) return `https://www.instagram.com/${ig[1]}/${ig[2]}/embed`;
  } catch { /* not a link */ }
  return '';
}
const video = (url: string, title: string, ratio = '16/9') => {
  const src = embedUrl(url);
  const insta = src.includes('instagram.com');
  return src ? `<div style="position:relative;width:100%;${insta ? 'max-width:420px;aspect-ratio:4/5' : `aspect-ratio:${ratio}`};border-radius:14px;overflow:hidden;background:#1F1418">
    <iframe src="${esc(src)}" title="${esc(title)}" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>` : '';
};

/** Story text: blank lines make paragraphs, "## " makes a heading, "> " a quote,
 *  and a YouTube or Instagram link on a line of its own plays as a video (bug #13). */
export function storyHtml(body: string): string {
  // A video link on its own line becomes its own block, even without blank lines around it.
  const blocks = body.split(/\n\s*\n/).flatMap(b => b.split('\n').some(l => embedUrl(l.trim())) ? b.split('\n') : [b]);
  return blocks.map(b => b.trim()).filter(Boolean).map(b => {
    if (/^https:\/\/\S+$/.test(b) && embedUrl(b)) return `<figure style="margin:32px 0;display:flex;justify-content:center" data-testid="story-video">${video(b, 'Video')}</figure>`;
    if (b.startsWith('## ')) return `<h2 style="${SERIF};font-size:30px;margin:40px 0 12px;color:#3A1824">${esc(b.slice(3))}</h2>`;
    if (b.startsWith('> ')) return `<blockquote style="${SERIF};font-style:italic;font-size:24px;line-height:1.5;color:#752F43;margin:32px 0;padding-left:22px;border-left:2px solid #E8D5CC">${esc(b.replace(/^> ?/gm, ''))}</blockquote>`;
    return `<p style="font-size:17px;line-height:1.85;font-weight:300;margin:0 0 20px;color:#352C2B">${esc(b).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}
const storyCard = (s: Story) => `<a href="/journal/${esc(s.slug)}" data-go="/journal/${esc(s.slug)}" data-testid="story-card-${esc(s.slug)}" style="display:flex;flex-direction:column;gap:10px;text-decoration:none;color:inherit">
  <span style="aspect-ratio:4/3;border-radius:14px;overflow:hidden;background:#F3E9DF;display:block">${s.coverUrl ? `<img src="${esc(s.coverUrl)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
  <span style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#752F43">${esc(s.category)}${s.maker ? ` · ${esc(s.maker.brand)}` : ''}</span>
  <span style="${SERIF};font-size:24px;line-height:1.2;color:#3A1824">${esc(s.title)}</span>
  ${s.excerpt ? `<span style="font-size:14.5px;line-height:1.6;font-weight:300;color:#5A4E4A">${esc(s.excerpt)}</span>` : ''}
  <span style="font-size:12.5px;color:#8A7C75">${s.readMinutes} min read</span></a>`;
const goLinks = (ctx: Ctx, root: HTMLElement) => $$<HTMLAnchorElement>(root, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); window.scrollTo({ top: 0 }); }));
const sections = (root: HTMLElement) => $$<HTMLElement>(root, 'section').filter(s => !s.parentElement?.closest('section'));

// Journal ------------------------------------------------------------------------
export function hydrateJournalLive(ctx: Ctx) {
  const all = sections(ctx.root);
  const hero = all[0];
  all.slice(1).forEach(s => s.remove());
  const body = document.createElement('section'); tid(body, 'journal-live'); body.style.cssText = `${WRAP};padding-top:56px;padding-bottom:96px`;
  (hero ?? ctx.root).after(body);
  body.innerHTML = '<p style="color:#8A7C75">Loading stories…</p>';
  void get<Story[]>('/journal', []).then(list => {
    body.innerHTML = list.length ? `<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:40px 32px">${list.map(storyCard).join('')}</div>`
      : `<div data-testid="text-journal-empty" style="text-align:center;padding:40px 0"><p style="${SERIF};font-size:28px;color:#3A1824;margin:0">The first stories are being written.</p><p style="font-size:15px;color:#71645E;margin:12px 0 0">Meanwhile, <a href="/makers" data-go="/makers" style="color:#752F43">meet the makers</a>.</p></div>`;
    goLinks(ctx, body);
  });
}
export function hydrateJournalStoryLive(ctx: Ctx) {
  const root = ctx.root;
  sections(root).forEach(s => s.remove());
  const page = document.createElement('article'); tid(page, 'journal-story'); page.style.cssText = 'padding:40px 0 100px';
  root.appendChild(page);
  page.innerHTML = `<div style="${WRAP}"><p style="color:#8A7C75">Loading…</p></div>`;
  void get<Story | null>(`/journal/${encodeURIComponent(ctx.params.slug ?? '')}`, null).then(s => {
    if (!s) { page.innerHTML = `<div style="${WRAP};text-align:center;padding-top:60px" data-testid="text-story-missing"><p style="${SERIF};font-size:30px;color:#3A1824">This story isn’t here.</p><p><a href="/journal" data-go="/journal" style="color:#752F43">Back to the Journal</a></p></div>`; goLinks(ctx, page); return; }
    document.title = `${s.title} · Baksa Tales`;
    page.innerHTML = `<div style="max-width:760px;margin:0 auto;padding:0 24px">
      <p style="font-size:12.5px;color:#71645E"><a href="/home" data-go="/home" style="color:#71645E;text-decoration:none">Home</a> ✦ <a href="/journal" data-go="/journal" style="color:#71645E;text-decoration:none">The Journal</a></p>
      <p style="font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#752F43;margin:28px 0 0">${esc(s.category)}${s.maker ? ` · ${esc(s.maker.brand)}` : ''}</p>
      <h1 style="${SERIF};font-size:52px;line-height:1.08;margin:14px 0 18px;color:#3A1824">${esc(s.title)}</h1>
      ${s.excerpt ? `<p style="font-size:19px;line-height:1.6;font-weight:300;color:#5A4E4A;margin:0 0 18px">${esc(s.excerpt)}</p>` : ''}
      <p style="font-size:13px;color:#8A7C75;margin:0 0 30px">${[s.author ? `By ${esc(s.author)}` : '', s.publishedAt ? esc(day(s.publishedAt)) : '', `${s.readMinutes} min read`].filter(Boolean).join(' · ')}</p></div>
      ${s.coverUrl ? `<div style="max-width:1100px;margin:0 auto 40px;padding:0 24px"><img src="${esc(s.coverUrl)}" alt="" style="width:100%;max-height:620px;object-fit:cover;border-radius:16px"></div>` : ''}
      <div style="max-width:700px;margin:0 auto;padding:0 24px" data-testid="story-body">${storyHtml(s.body ?? '')}
        ${s.maker ? `<div style="margin-top:44px;padding:22px 24px;border-radius:14px;background:#F8ECE7"><p style="margin:0;font-size:15px">Meet the maker: <a href="/makers" data-go="/makers" style="color:#752F43;font-weight:500">${esc(s.maker.brand)} →</a></p></div>` : ''}</div>`;
    goLinks(ctx, page);
  });
}
/** Home's "Today's tales": real stories, or the section is hidden. */
export function homeTalesLive(ctx: Ctx) {
  const sec = sections(ctx.root).find(s => /Today.s tales/i.test($(s, 'h2')?.textContent ?? ''));
  if (!sec) return;
  sec.style.display = 'none';
  void get<Story[]>('/journal', []).then(list => {
    if (!list.length) return;
    const row = $$<HTMLAnchorElement>(sec, 'a.tale')[0]?.parentElement;
    if (!row) return;
    const shown = list.slice(0, 8);
    row.innerHTML = shown.map(s => `<a href="/journal/${esc(s.slug)}" data-go="/journal/${esc(s.slug)}" class="tale" style="flex:0 0 calc((100% - 96px) / 4);text-decoration:none;color:inherit;display:flex;flex-direction:column;gap:10px">
      <span style="aspect-ratio:3/4;border-radius:14px;overflow:hidden;background:#F3E9DF;display:block">${s.coverUrl ? `<img src="${esc(s.coverUrl)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : ''}</span>
      <span style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#752F43">${esc(s.maker?.brand ?? s.category)}</span>
      <span style="${SERIF};font-size:20px;line-height:1.25;color:#3A1824">${esc(s.title)}</span></a>`).join('');
    goLinks(ctx, row);
    sec.style.display = '';
  });
}

// Event Spaces ----------------------------------------------------------------------
export function hydrateEventsLive(ctx: Ctx) {
  sections(ctx.root).forEach(s => s.remove());
  document.title = 'Event Spaces · Baksa Tales';
  const page = document.createElement('div'); tid(page, 'events-live'); ctx.root.appendChild(page);
  const hero = `<section style="background:#EEEAF3;padding:72px 0 64px"><div style="${WRAP}">
    <p style="font-size:12.5px;color:#71645E"><a href="/home" data-go="/home" style="color:#71645E;text-decoration:none">Home</a> ✦ Event Spaces</p>
    <h1 style="${SERIF};font-size:60px;line-height:1.06;margin:18px 0 0;color:#3A1824">Event Spaces</h1>
    <p style="font-size:18px;font-weight:300;line-height:1.6;color:#5A4E4A;max-width:640px;margin:16px 0 0">Where Baksa Tales makers meet you in person: craft carnivals, pop-ups and evenings of stories. Come say namaste.</p></div></section>`;
  page.innerHTML = hero + `<section style="${WRAP};padding-top:56px;padding-bottom:96px"><p style="color:#8A7C75">Loading…</p></section>`;
  void get<EventItem[]>('/events', []).then(list => {
    const up = list.filter(e => e.upcoming), past = list.filter(e => !e.upcoming);
    const facts = (e: EventItem) => [e.datesText, [e.venue, e.city].filter(Boolean).join(', '), e.makersText].filter(Boolean).map(esc).join(' · ');
    const big = (e: EventItem) => `<article data-testid="event-${esc(e.id)}" style="display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:40px;align-items:center;margin-bottom:56px">
      <div style="aspect-ratio:4/3;border-radius:18px;overflow:hidden;background:#F3E9DF">${e.photos[0] ? `<img src="${esc(e.photos[0])}" alt="" style="width:100%;height:100%;object-fit:cover">` : ''}</div>
      <div><p style="font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#752F43;margin:0">Coming up</p>
        <h2 style="${SERIF};font-size:42px;line-height:1.1;margin:12px 0 8px;color:#3A1824">${esc(e.name)}</h2>${e.tagline ? `<p style="font-size:18px;font-weight:300;color:#5A4E4A;margin:0 0 12px">${esc(e.tagline)}</p>` : ''}
        ${facts(e) ? `<p style="font-size:15px;color:#352C2B;margin:0 0 16px">${facts(e)}</p>` : ''}
        ${e.description ? `<p style="font-size:15.5px;line-height:1.75;font-weight:300;color:#5A4E4A;margin:0 0 22px;white-space:pre-line">${esc(e.description)}</p>` : ''}
        ${e.linkUrl ? `<a href="${esc(e.linkUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#752F43;color:#FAF6EF;padding:14px 26px;border-radius:999px;text-decoration:none;font-size:12px;letter-spacing:.2em;text-transform:uppercase">${esc(e.linkLabel || 'Find out more')}</a>` : ''}</div>
      ${e.photos.length > 1 ? `<div style="grid-column:1/-1;display:grid;grid-template-columns:repeat(${Math.min(e.photos.length - 1, 4)},minmax(0,1fr));gap:14px">${e.photos.slice(1, 5).map(u => `<img src="${esc(u)}" alt="" loading="lazy" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px">`).join('')}</div>` : ''}</article>`;
    const small = (e: EventItem) => `<article data-testid="event-${esc(e.id)}" style="display:flex;flex-direction:column;gap:8px"><div style="aspect-ratio:4/3;border-radius:14px;overflow:hidden;background:#F3E9DF">${e.photos[0] ? `<img src="${esc(e.photos[0])}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : ''}</div>
      <h3 style="${SERIF};font-size:24px;margin:6px 0 0;color:#3A1824">${esc(e.name)}</h3>${facts(e) ? `<p style="font-size:13.5px;color:#71645E;margin:0">${facts(e)}</p>` : ''}</article>`;
    const sec = page.querySelectorAll('section')[1] as HTMLElement;
    sec.innerHTML = (up.length ? up.map(big).join('') : `<div data-testid="text-events-empty" style="text-align:center;padding:24px 0 48px"><p style="${SERIF};font-size:28px;color:#3A1824;margin:0">Our next event is being planned.</p><p style="font-size:15px;color:#71645E;margin:12px 0 0">Follow us on Instagram, or <a href="/contact" data-go="/contact" style="color:#752F43">write to us</a> to hear first.</p></div>`)
      + (past.length ? `<h2 style="${SERIF};font-size:36px;margin:24px 0 24px;color:#3A1824">Where we’ve gathered</h2><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:32px">${past.map(small).join('')}</div>` : '');
    goLinks(ctx, page);
  });
  goLinks(ctx, page);
}

// Dil Se Duniya Tak ------------------------------------------------------------------
const hasPlaceholder = (el: Element) => /\[[^\]\n]{1,60}\]/.test(el.textContent ?? '');
/** Hide the smallest blocks that still show design placeholders like [Guest name]. */
function hidePlaceholders(scope: HTMLElement) {
  $$<HTMLElement>(scope, 'p,span,a,div,li,h3,h4,blockquote,figure').filter(el => hasPlaceholder(el) && !$$<HTMLElement>(el, 'p,span,a,div,li,h3,h4,blockquote,figure').some(hasPlaceholder))
    .forEach(el => { const box = el.closest('blockquote,figure,li') ?? el; (box as HTMLElement).style.display = 'none'; });
}
export function hydrateDsdtLive(ctx: Ctx) {
  const all = sections(ctx.root);
  const byText = (re: RegExp) => all.find(s => re.test(s.textContent ?? ''));
  const hero = all[0], episodes = byText(/Fifteen stories|Season 1 · The Archive/), taught = byText(/What Season 1 taught us/), live = byText(/DSDT Live|From the screen to the stage/), stats = byText(/The movement so far/);
  const makersTable = byText(/The Makers’ Table|The Makers' Table/);
  $$<HTMLAnchorElement>(makersTable ?? ctx.root, 'a').filter(a => /Kala Sam/i.test(a.textContent ?? '')).forEach(a => { a.textContent = 'Event Spaces →'; a.setAttribute('href', '/events'); a.setAttribute('data-go', '/events'); });
  [episodes, live, stats].forEach(s => { if (s) s.style.display = 'none'; });
  if (taught) hidePlaceholders(taught);
  if (hero) hidePlaceholders(hero);
  // Hero links: "Watch Season 1" scrolls to the episodes once they exist.
  $$<HTMLAnchorElement>(hero ?? ctx.root, 'a').filter(a => /Watch Season 1/i.test(a.textContent ?? '')).forEach(a => { a.style.display = 'none'; a.setAttribute('data-watch', ''); });
  void get<DsdtItem[]>('/dsdt', []).then(items => {
    const trailer = items.find(i => i.kind === 'trailer' && embedUrl(i.videoUrl));
    const eps = items.filter(i => i.kind === 'episode'), lives = items.filter(i => i.kind === 'live');
    if (trailer && hero) {
      const slot = document.createElement('div'); slot.setAttribute('data-testid', 'dsdt-trailer'); slot.style.cssText = 'margin-top:28px;max-width:860px';
      slot.innerHTML = video(trailer.videoUrl, trailer.title);
      const anchor = $$<HTMLElement>(hero, '*').filter(el => el.style.display === 'none' && /trailer/i.test(el.textContent ?? '')).pop();
      (anchor?.parentElement ?? hero.firstElementChild ?? hero).appendChild(slot);
    }
    if (episodes && eps.length) {
      const grid = document.createElement('div'); grid.setAttribute('data-testid', 'dsdt-episodes');
      grid.style.cssText = 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:32px;margin-top:28px';
      grid.innerHTML = eps.map((e, i) => `<article style="display:flex;flex-direction:column;gap:8px">${video(e.videoUrl, e.title) || '<div style="aspect-ratio:16/9;border-radius:14px;background:#F3E9DF"></div>'}
        <p style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#752F43;margin:6px 0 0">Episode ${String(i + 1).padStart(2, '0')}</p>
        <h3 style="${SERIF};font-size:22px;margin:0;color:#3A1824">${esc(e.guest || e.title)}</h3>
        <p style="font-size:13.5px;color:#71645E;margin:0">${[e.brand, e.city, e.lengthText].filter(Boolean).map(esc).join(' · ')}</p>
        ${e.summary ? `<p style="font-size:14px;line-height:1.6;font-weight:300;color:#5A4E4A;margin:0">${esc(e.summary)}</p>` : ''}</article>`).join('');
      // Replace the design's episode cards with the real ones, in the same row.
      const row = $<HTMLAnchorElement>(episodes, 'a.tale')?.parentElement;
      if (row) row.replaceWith(grid); else episodes.appendChild(grid);
      $$<HTMLAnchorElement>(episodes, 'a').filter(a => /Watch all/i.test(a.textContent ?? '')).forEach(a => { a.style.display = 'none'; });
      episodes.style.display = ''; episodes.id = episodes.id || 'season-1';
      $$<HTMLAnchorElement>(ctx.root, '[data-watch]').forEach(a => { a.style.display = ''; a.href = '#season-1'; a.addEventListener('click', e => { e.preventDefault(); episodes.scrollIntoView({ behavior: 'smooth' }); }); });
    }
    const next = lives[0];
    if (live && next) {
      const when = $$<HTMLElement>(live, 'div').find(el => /\[Date\]|\[Venue\]/.test(el.textContent ?? '') && !$$<HTMLElement>(el, 'div').some(d => /\[Date\]/.test(d.textContent ?? '')));
      if (when) when.innerHTML = [esc([next.datesText, next.venue].filter(Boolean).join(' · ')), next.partner ? `With ${esc(next.partner)}` : ''].filter(Boolean).join('<br>');
      if (next.summary) { const p = $$<HTMLElement>(live, 'p').find(x => /An evening of stories/.test(x.textContent ?? '')); if (p) p.textContent = next.summary; }
      const h2 = $(live, 'h2'); if (h2 && next.title && !/^DSDT Live$/i.test(next.title)) h2.textContent = next.title;
      $$<HTMLAnchorElement>(live, 'a[href="#live"]').forEach(a => { if (next.linkUrl) { a.href = next.linkUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.style.display = 'none'; });
      hidePlaceholders(live);
      live.style.display = '';
    }
    goLinks(ctx, ctx.root);
  });
}
