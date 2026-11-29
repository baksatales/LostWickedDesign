/**
 * Add a product on real data (roadmap M.1, M.2). The approved six-step design:
 * Photos → About it → Price → Stock and dispatch → Its story → Check and send.
 * Photos go straight into the maker's own folder in storage (script 024); the
 * draft is saved to their account from the Price step on (a product needs a
 * name and price to exist); "Send for review" hands it to the Baksa team.
 * Editing: /maker/products/new?id=<product> for drafts and "changes asked".
 */
import { $, $$, type Ctx, esc, tid } from '../dom';
import { formatINR } from '../store';
import { liveApi, supabaseClient } from '../live-api';

export interface MakerProduct {
  id: string; slug: string; name: string; pricePaise: number; gstPct: number; stock: number; madeToOrder: boolean; dispatchDays: number;
  material: string; technique: string; size: string; story: string; corporateOk: boolean; status: 'draft' | 'review' | 'changes' | 'live';
  reviewNote: string; makerVerified: boolean; images: string[]; costPaise: number | null; updatedAt: string;
}
export interface MakerProductsPayload {
  products: MakerProduct[];
  maker: { id: string; brand: string; gstRegistered: boolean; state: string; published: boolean };
  fees: { commissionPct: number; commissionGstPct: number; tcsPct: number };
  media: { bucket: string; folder: string; publicBase: string };
}
interface Draft {
  id?: string; images: string[]; name: string; material: string; technique: string; size: string;
  price: string; gstPct: number; cost: string; corporateOk: boolean; stock: string; madeToOrder: boolean; dispatchDays: string;
  story: string; confirmed: boolean;
}
const STEPS = ['Photos', 'About it', 'Price', 'Stock and dispatch', 'Its story', 'Check and send'];
const GST_RATES = [0, 3, 5, 12, 18, 28];
const LOCAL = 'baksa-new-product';
const rupees = (s: string) => { const n = Number(s.replace(/[₹,\s]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };

/** What reaches the maker for one sale, with each deduction (all in paise). */
export function earnings(pricePaise: number, gstPct: number, fees: MakerProductsPayload['fees'], gstRegistered: boolean) {
  const gst = gstRegistered ? Math.round(pricePaise - pricePaise / (1 + gstPct / 100)) : 0;
  const base = pricePaise - gst;
  const fee = Math.round(base * fees.commissionPct / 100);
  const feeGst = Math.round(fee * fees.commissionGstPct / 100);
  const tcs = gstRegistered ? Math.round(base * fees.tcsPct / 100) : 0;
  return { gst, base, fee, feeGst, tcs, reaches: pricePaise - gst - fee - feeGst - tcs };
}

/** Shrink a photo to at most 1600 px on the long side, as WebP. */
async function prepare(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, bad) => c.toBlob(b => b ? ok(b) : bad(new Error('Photo could not be read')), 'image/webp', 0.86));
}

export function hydrateMakerAddProductLive(ctx: Ctx) {
  const { root } = ctx;
  const content = $(root, '.content');
  if (!content) return;
  $$(content, '.sample').forEach(el => el.remove());
  const h1 = $(content, 'h1'), sub = $(content, '.ph .sub');
  const cards = $$<HTMLElement>(content, ':scope > .card');
  const stepper = cards[0]?.querySelector<HTMLElement>('.row');
  const grid = $$<HTMLElement>(content, ':scope > .grid')[0];
  const left = grid?.children[0] as HTMLElement | undefined, right = grid?.children[1] as HTMLElement | undefined;
  const notes = $(content, '.grid.g3');
  if (!stepper || !left || !right) return;
  if (notes) notes.style.display = 'none';
  tid(left, 'product-step'); tid(right, 'product-side');

  let data: MakerProductsPayload | null = null;
  let token = '';
  let step = 0;
  const visited = new Set<number>([0]);
  let busy = false;
  let flash: { text: string; ok: boolean } | null = null;
  let d: Draft = { images: [], name: '', material: '', technique: '', size: '', price: '', gstPct: 18, cost: '', corporateOk: false,
    stock: '1', madeToOrder: false, dispatchDays: '3', story: '', confirmed: false };
  let savedImages = '';
  const editId = ctx.search.get('id');

  const auth = async () => {
    const supabase = await supabaseClient();
    const { data: s } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    return (token = s.session?.access_token ?? '');
  };
  const keepLocal = (_withId = false) => { if (!editId) try { localStorage.setItem(LOCAL, JSON.stringify(d)); } catch { /* ignore */ } };

  // ---------- rendering ----------
  const input = (field: keyof Draft, label: string, opts: { ph?: string; help?: string; prefix?: string; type?: string; max?: number; area?: boolean } = {}) => {
    const v = esc(String(d[field] ?? ''));
    const ctl = opts.area
      ? `<textarea data-f="${field}" data-testid="input-product-${field}" maxlength="${opts.max ?? 5000}" rows="7" placeholder="${esc(opts.ph ?? '')}" style="width:100%;border:0;outline:0;font:inherit;background:transparent;resize:vertical">${v}</textarea>`
      : `${opts.prefix ? `<span class="muted">${opts.prefix}</span>` : ''}<input data-f="${field}" data-testid="input-product-${field}" ${opts.type ? `type="${opts.type}" inputmode="numeric"` : ''} maxlength="${opts.max ?? 200}" value="${v}" placeholder="${esc(opts.ph ?? '')}" style="flex:1;min-width:0;border:0;outline:0;font:inherit;background:transparent">`;
    return `<div class="fl"><label>${label}</label><div class="in${opts.area ? ' ta' : ''}">${ctl}</div>${opts.help ? `<span class="help">${opts.help}</span>` : ''}<span class="help err" data-err="${field}" style="color:#9A2C4C"></span></div>`;
  };
  const toggle = (field: 'corporateOk' | 'madeToOrder' | 'confirmed', title: string, help: string) =>
    `<div class="row" style="margin:6px 0 18px;cursor:pointer" data-toggle="${field}" data-testid="toggle-product-${field}"><div style="flex:1"><div style="font-size:14px;font-weight:400">${title}</div><div class="xs muted">${help}</div></div><span class="tg${d[field] ? ' on' : ''}"></span></div>`;

  function stepHtml(): string {
    const gstReg = data?.maker.gstRegistered ?? false;
    switch (step) {
      case 0: return `<h2>Photos</h2><p class="sub">Up to 8 photos. The first one is the cover.</p>
        <div data-testid="product-photos" style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0">${d.images.map((u, i) => `
          <div style="position:relative;aspect-ratio:1;border-radius:12px;overflow:hidden;border:1px solid #E8DDD1;background:#F5EFE7">
            <img src="${esc(u)}" alt="" style="width:100%;height:100%;object-fit:cover">
            ${i === 0 ? '<span class="pill t-bur" style="position:absolute;left:6px;top:6px;height:20px;font-size:10px">Cover</span>' : `<button type="button" class="btn g s" data-cover="${i}" style="position:absolute;left:6px;bottom:6px;height:24px;padding:0 8px;background:#FFFDF9">Make cover</button>`}
            <button type="button" data-remove="${i}" data-testid="button-remove-photo-${i}" aria-label="Remove photo" style="position:absolute;right:6px;top:6px;width:26px;height:26px;min-width:0;min-height:0;padding:0;border-radius:50%;border:0;background:#FFFDF9;cursor:pointer;font-size:15px;line-height:26px">×</button></div>`).join('')}
          ${d.images.length < 8 ? `<label style="aspect-ratio:1;border-radius:12px;border:1.5px dashed #D9CDC1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;cursor:pointer;color:#752F43;font-size:13px">
            <span style="font-size:26px;line-height:1">+</span>Add photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-testid="input-product-photos" style="display:none"></label>` : ''}</div>
        <span class="help err" data-err="images" style="color:#9A2C4C"></span>`;
      case 1: return `<h2>About it</h2><p class="sub">The facts a buyer needs.</p><div style="margin-top:20px">
        ${input('name', 'Name', { ph: 'Blue Lotus Pond', max: 200 })}${input('material', 'What it’s made of', { ph: 'Soy wax, brass urli', max: 500 })}
        <div class="g2s" style="display:grid;grid-template-columns:1fr 1fr;gap:18px">${input('technique', 'How it’s made (optional)', { ph: 'Hand-poured, hand-painted' })}${input('size', 'Size (optional)', { ph: '12 cm across, 300 g' })}</div></div>`;
      case 2: return `<h2>What will it cost?</h2><p class="sub">Type the price customers pay. We’ll show exactly what reaches you.</p><div style="margin-top:20px">
        ${input('price', 'Price on Baksa, including GST', { prefix: '₹', type: 'text', ph: '2,400', max: 9, help: 'This is what customers see.' })}
        <div class="g2s" style="display:grid;grid-template-columns:1fr 1fr;gap:18px">
          <div class="fl"><label>GST rate on this product</label><div class="in"><select data-f="gstPct" data-testid="select-product-gst" ${gstReg ? '' : 'disabled'} style="flex:1;border:0;outline:0;font:inherit;background:transparent">
            ${(gstReg ? GST_RATES : [0]).map(r => `<option value="${r}" ${r === (gstReg ? d.gstPct : 0) ? 'selected' : ''}>${r} %</option>`).join('')}</select></div>
            <span class="help">${gstReg ? 'Not sure? Ask the Baksa team.' : 'You aren’t GST-registered, so no GST is added.'}</span></div>
          ${input('cost', 'What it costs you to make (optional)', { prefix: '₹', ph: '900', max: 9, help: 'Materials, packing and your time. Only you see this.' })}</div>
        ${toggle('corporateOk', 'Open to corporate orders of 25 or more', 'Companies can ask the Baksa team for a quote.')}</div>`;
      case 3: return `<h2>Stock and dispatch</h2><p class="sub">How many you have, and how fast you can send one.</p><div style="margin-top:20px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">${input('stock', 'Pieces ready to sell', { type: 'text', ph: '5', max: 5, help: 'Each sale reduces this. Change it any time from Products.' })}
        ${input('dispatchDays', 'Days to dispatch', { type: 'text', ph: '3', max: 2, help: 'From order to handing it to the courier (1–60).' })}</div>
        ${toggle('madeToOrder', 'Made to order', 'You make each one after it’s ordered. Set the stock to how many you can make at a time.')}</div>`;
      case 4: return `<h2>Its story</h2><p class="sub">In your own words: who makes it, how, and why it makes a good gift.</p><div style="margin-top:20px">
        ${input('story', 'Story', { area: true, max: 5000, ph: 'Each pond is poured by hand in our Gurugram studio…', help: 'A few short paragraphs. Talk about the hands and the place.' })}</div>`;
      default: {
        const row = (k: string, v: string, s: number) => `<div class="row" style="padding:9px 0;border-bottom:1px solid #F0E8DE;font-size:13.5px"><span class="muted" style="width:170px">${k}</span><span style="flex:1">${v || '<span class="muted">Not added</span>'}</span><a href="#" class="lnk xs" data-goto="${s}">Edit</a></div>`;
        return `<h2>Check and send</h2><p class="sub">The Baksa team reviews every new piece before it goes live.</p><div style="margin-top:16px">
          ${row('Photos', d.images.length ? `${d.images.length} photo${d.images.length > 1 ? 's' : ''}` : '', 0)}${row('Name', esc(d.name), 1)}${row('Made of', esc(d.material), 1)}
          ${row('Price', rupees(d.price) ? formatINR(rupees(d.price)) : '', 2)}${row('Stock', esc(d.stock) + (d.madeToOrder ? ' · made to order' : ''), 3)}
          ${row('Dispatch', d.dispatchDays ? `${esc(d.dispatchDays)} days` : '', 3)}${row('Story', d.story ? esc(d.story.slice(0, 90)) + (d.story.length > 90 ? '…' : '') : '', 4)}</div>
          <div style="margin-top:18px">${toggle('confirmed', 'These details are true', 'It’s made by us, the photos show the real piece, and the materials and size are correct.')}</div>`;
      }
    }
  }

  function sideHtml(): string {
    if (step === 2 && data) {
      const p = rupees(d.price), gstReg = data.maker.gstRegistered, g = gstReg ? d.gstPct : 0;
      if (!p) return `<div class="cap">What you’ll earn</div><p class="sm muted" style="margin-top:10px">Type a price to see what reaches you.</p>`;
      const e = earnings(p, g, data.fees, gstReg), cost = rupees(d.cost);
      const line = (k: string, v: string) => `<div class="row" style="justify-content:space-between;padding:5px 0;font-size:13.5px"><span class="muted">${k}</span><span>${v}</span></div>`;
      const keep = e.reaches - cost, pct = cost && e.reaches ? Math.round(keep / p * 100) : null;
      return `<div class="cap">What you’ll earn</div><div class="big" data-testid="text-product-earn" style="font-size:40px;margin:10px 0 2px">${formatINR(e.reaches)}</div><div class="sm muted">each time it sells</div><hr>
        ${line('Customer pays', formatINR(p))}${gstReg ? line(`GST you pay to the government (${g}%)`, `− ${formatINR(e.gst)}`) : ''}
        ${line(`Baksa fee (${data.fees.commissionPct}% of ${formatINR(e.base)})`, `− ${formatINR(e.fee)}`)}${line('GST on Baksa fee', `− ${formatINR(e.feeGst)}`)}
        ${gstReg ? line(`TCS (${data.fees.tcsPct}%)`, `− ${formatINR(e.tcs)}`) : ''}<hr>${line('Reaches you', formatINR(e.reaches))}
        ${cost ? `${line('Your cost to make', `− ${formatINR(cost)}`)}<div class="row" style="justify-content:space-between;margin-top:6px"><b style="font-weight:500">You keep</b><span class="big" style="font-size:26px">${formatINR(keep)}</span></div>
          ${pct !== null ? `<div class="note ${keep > 0 ? 's' : 'b'}" style="margin-top:14px"><div>${keep > 0 ? `That’s about ${pct}% of the price as profit.` : 'At this price you would lose money on each sale.'}</div></div>` : ''}` : ''}
        ${gstReg ? '<p class="xs muted" style="margin-top:12px">TCS isn’t lost: you can claim it back when you file GST.</p>' : ''}`;
    }
    const tips: Record<number, [string, string]> = {
      0: ['Good photos', 'Daylight, a plain background, no filters or watermarks. Show the piece from a few sides and once in use, so buyers can see its size.'],
      1: ['Be exact', 'Materials and size are what buyers ask about most. If it’s handmade, small differences are part of its charm: say so in the story.'],
      3: ['Dispatch time', 'Promise only what you can always meet. Orders show a “dispatch by” date in your Orders page.'],
      4: ['A good story', 'Who makes it and where, how long it takes, what makes it special, and who it’s a lovely gift for.'],
      5: ['What happens next', 'The Baksa team checks the photos, facts, price and story, usually within a day or two. You’ll see the result in Products. If something needs changing, we’ll say exactly what.'],
    };
    const [t, x] = tips[step] ?? ['', ''];
    return `<div class="cap">${t}</div><p class="sm muted" style="margin-top:10px;line-height:1.6">${x}</p>`;
  }

  function paintStepper() {
    const done = (i: number) => [d.images.length > 0, !!(d.name.trim() && d.material.trim()), rupees(d.price) > 0,
      Number(d.stock) >= 0 && d.stock !== '' && Number(d.dispatchDays) >= 1, d.story.trim().length >= 40, false][i] && visited.has(i);
    stepper!.innerHTML = STEPS.map((s, i) => `${i ? '<span class="stepline"></span>' : ''}<span class="step ${i === step ? 'on' : done(i) ? 'done' : ''}" data-goto="${i}" data-testid="step-${i}" style="cursor:pointer"><i>${i !== step && done(i) ? '✓' : i + 1}</i>${s}</span>`).join('');
  }

  function render() {
    visited.add(step);
    paintStepper();
    const msg = flash ? `<div class="note ${flash.ok ? 's' : 'b'}" data-testid="text-product-flash" style="margin-bottom:16px"><div>${esc(flash.text)}</div></div>` : '';
    const last = step === STEPS.length - 1;
    left!.innerHTML = msg + stepHtml() + `<div class="row" style="justify-content:space-between;margin-top:24px">
      ${step ? '<a class="btn g" href="#" data-nav="back" data-testid="button-product-back">Back</a>' : '<span></span>'}
      <div class="row" style="gap:10px"><a class="btn g" href="#" data-nav="save" data-testid="button-product-save">Save draft</a>
      <a class="btn p" href="#" data-nav="${last ? 'send' : 'next'}" data-testid="button-product-${last ? 'send' : 'next'}">${last ? 'Send for review' : `Next: ${STEPS[step + 1]!.toLowerCase()}`}</a></div></div>`;
    right!.innerHTML = sideHtml();
    wire();
  }

  // ---------- behaviour ----------
  function read() {
    $$<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(left!, '[data-f]').forEach(el => {
      const f = el.getAttribute('data-f') as keyof Draft;
      if (f === 'gstPct') d.gstPct = Number(el.value); else (d as unknown as Record<string, unknown>)[f] = el.value;
    });
  }
  function errors(): Record<string, string> {
    const e: Record<string, string> = {};
    if (step === 0 && !d.images.length) e.images = 'Add at least one photo.';
    if (step === 1) { if (!d.name.trim()) e.name = 'Give it a name.'; if (!d.material.trim()) e.material = 'Say what it’s made of.'; }
    if (step === 2) { if (!rupees(d.price)) e.price = 'Enter the price in rupees.'; if (d.cost.trim() && rupees(d.cost) === 0 && d.cost.trim() !== '0') e.cost = 'Enter a number, or leave it empty.'; }
    if (step === 3) {
      const s = Number(d.stock), dd = Number(d.dispatchDays);
      if (!/^\d+$/.test(d.stock.trim()) || s > 10000) e.stock = 'A whole number from 0 to 10,000.';
      if (!/^\d+$/.test(d.dispatchDays.trim()) || dd < 1 || dd > 60) e.dispatchDays = 'Between 1 and 60 days.';
    }
    if (step === 4 && d.story.trim().length < 40) e.story = 'Write a little more: at least a couple of sentences.';
    return e;
  }
  function showErrors(e: Record<string, string>) {
    $$<HTMLElement>(left!, '[data-err]').forEach(el => { el.textContent = e[el.getAttribute('data-err')!] ?? ''; });
  }

  async function saveToAccount(confirm = false): Promise<boolean> {
    if (!data) return false;
    const price = rupees(d.price);
    if (!d.name.trim() || !price) { keepLocal(); flash = { text: 'Saved on this device. Add a name and price to save it to your account.', ok: true }; return true; }
    const body: Record<string, unknown> = { ...(d.id ? { id: d.id } : {}), name: d.name.trim(), pricePaise: price,
      stock: /^\d+$/.test(d.stock) ? Math.min(Number(d.stock), 10000) : 0, dispatchDays: Math.min(Math.max(Number(d.dispatchDays) || 3, 1), 60),
      factualConfirmation: confirm, material: d.material.trim(), description: d.story.trim(), technique: d.technique.trim(), size: d.size.trim(),
      gstPct: data.maker.gstRegistered ? d.gstPct : 0, madeToOrder: d.madeToOrder, corporateOk: d.corporateOk,
      ...(d.cost.trim() ? { costPaise: rupees(d.cost) } : {}) };
    const r = await liveApi<{ id: string; message: string }>(await auth(), '/maker/products', { method: 'POST', body });
    d.id = r.id;
    if (d.images.length && JSON.stringify(d.images) !== savedImages) {
      await liveApi(token, `/maker/products/${d.id}/images`, { method: 'PUT', body: { images: d.images } });
      savedImages = JSON.stringify(d.images);
    }
    // New products: remember which draft this is on the device, so a reload continues it.
    if (!editId) keepLocal(true); else try { localStorage.removeItem(LOCAL); } catch { /* ignore */ }
    flash = { text: r.message, ok: true };
    return true;
  }

  async function act(kind: string) {
    if (busy) return;
    read();
    if (kind === 'back') { step = Math.max(0, step - 1); flash = null; render(); return; }
    if (kind === 'next') { const e = errors(); if (Object.keys(e).length) { showErrors(e); return; } }
    busy = true;
    try {
      if (kind === 'send') {
        const missing = [d.images.length ? '' : 'a photo', d.name.trim() ? '' : 'a name', d.material.trim() ? '' : 'what it’s made of',
          rupees(d.price) ? '' : 'a price', d.story.trim().length >= 40 ? '' : 'its story'].filter(Boolean);
        if (missing.length) { flash = { text: `Add ${missing.join(', ')} first.`, ok: false }; render(); return; }
        if (!d.confirmed) { flash = { text: 'Tick “These details are true” to send it.', ok: false }; render(); return; }
        await saveToAccount(true);
        const r = await liveApi<{ message: string }>(token, `/maker/products/${d.id}/submit`, { method: 'POST' });
        try { localStorage.removeItem(LOCAL); } catch { /* ignore */ }
        left!.innerHTML = `<div data-testid="product-sent"><h2>Sent for review</h2><p class="sub" style="margin-bottom:22px">${esc(r.message)}</p>
          <div class="row" style="gap:10px"><a class="btn p" href="/maker/products" data-go="/maker/products">See my products</a><a class="btn g" href="/maker/products/new" data-go="/maker/products/new?fresh=1">Add another</a></div></div>`;
        right!.innerHTML = sideHtml();
        $$<HTMLAnchorElement>(left!, '[data-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); ctx.navigate(a.getAttribute('data-go')!); }));
        return;
      }
      if (rupees(d.price) && d.name.trim() || kind === 'save') await saveToAccount(false); else keepLocal();
      if (kind === 'next') { step = Math.min(STEPS.length - 1, step + 1); if (!rupees(d.price)) flash = null; }
      render();
    } catch (e) {
      flash = { text: e instanceof Error ? e.message : 'Something went wrong. Please try again.', ok: false }; render();
    } finally { busy = false; }
  }

  async function addPhotos(files: FileList) {
    if (!data) return;
    const supabase = await supabaseClient();
    if (!supabase) { flash = { text: 'Photo upload is not available right now.', ok: false }; render(); return; }
    const room = 8 - d.images.length;
    const list = Array.from(files).slice(0, room);
    flash = { text: `Uploading ${list.length} photo${list.length > 1 ? 's' : ''}…`, ok: true }; render();
    let failed = 0;
    for (const file of list) {
      try {
        if (file.size > 25 * 1024 * 1024) throw new Error('too big');
        const blob = await prepare(file);
        const path = `${data.media.folder}/products/${crypto.randomUUID()}.webp`;
        const up = await supabase.storage.from(data.media.bucket).upload(path, blob, { contentType: 'image/webp', upsert: false });
        if (up.error) throw up.error;
        d.images.push(data.media.publicBase + path.slice(data.media.folder.length + 1));
      } catch (e) { console.warn('photo upload failed', e); failed++; }
    }
    flash = failed ? { text: `${failed} photo${failed > 1 ? 's' : ''} could not be uploaded. Use JPG, PNG or WebP photos.`, ok: false } : null;
    if (d.id && d.images.length) { try { await liveApi(await auth(), `/maker/products/${d.id}/images`, { method: 'PUT', body: { images: d.images } }); savedImages = JSON.stringify(d.images); } catch (e) { flash = { text: e instanceof Error ? e.message : 'Photos could not be saved.', ok: false }; } }
    else keepLocal();
    render();
  }

  function wire() {
    $$<HTMLElement>(content!, '[data-goto]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); read(); step = Number(el.getAttribute('data-goto')); flash = null; render(); }));
    $$<HTMLElement>(left!, '[data-nav]').forEach(el => el.addEventListener('click', e => { e.preventDefault(); void act(el.getAttribute('data-nav')!); }));
    $$<HTMLElement>(left!, '[data-toggle]').forEach(el => el.addEventListener('click', () => {
      read(); const f = el.getAttribute('data-toggle') as 'corporateOk' | 'madeToOrder' | 'confirmed'; d[f] = !d[f]; render();
    }));
    $<HTMLInputElement>(left!, 'input[type="file"]')?.addEventListener('change', e => { const f = (e.target as HTMLInputElement).files; if (f?.length) void addPhotos(f); });
    $$<HTMLElement>(left!, '[data-remove]').forEach(b => b.addEventListener('click', () => { d.images.splice(Number(b.getAttribute('data-remove')), 1); keepLocal(); render(); }));
    $$<HTMLElement>(left!, '[data-cover]').forEach(b => b.addEventListener('click', () => { const i = Number(b.getAttribute('data-cover')); d.images.unshift(...d.images.splice(i, 1)); keepLocal(); render(); }));
    if (step === 2) $$<HTMLInputElement | HTMLSelectElement>(left!, '[data-f="price"],[data-f="cost"],[data-f="gstPct"]').forEach(el =>
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { read(); right!.innerHTML = sideHtml(); }));
  }

  async function load() {
    try {
      if (!(await auth())) { left!.innerHTML = '<p class="muted">Sign in with your maker account to add products.</p>'; return; }
      data = await liveApi<MakerProductsPayload>(token, '/maker/products/list');
      if (!data.maker.gstRegistered) d.gstPct = 0;
      if (editId) {
        const p = data.products.find(x => x.id === editId);
        if (!p) { left!.innerHTML = '<p class="muted" data-testid="text-product-missing">This product isn’t in your shop.</p>'; right!.innerHTML = ''; return; }
        if (p.status === 'review' || p.status === 'live') {
          if (h1) h1.textContent = p.name;
          left!.innerHTML = `<h2>${p.status === 'live' ? 'This piece is live' : 'This piece is with the Baksa team'}</h2><p class="sub" data-testid="text-product-locked">${p.status === 'live'
            ? 'You can change its stock from Products. To change anything else, message the Baksa team so we can review the change.'
            : 'It’s waiting for review, so it can’t be changed right now. We’ll let you know in Products.'}</p><div style="margin-top:20px"><a class="btn p" href="/maker/products" data-go="/maker/products">Back to products</a></div>`;
          right!.innerHTML = '';
          $<HTMLAnchorElement>(left!, '[data-go]')?.addEventListener('click', e => { e.preventDefault(); ctx.navigate('/maker/products'); });
          return;
        }
        d = { id: p.id, images: [...p.images], name: p.name, material: p.material, technique: p.technique, size: p.size, price: String(p.pricePaise / 100),
          gstPct: p.gstPct, cost: p.costPaise !== null ? String(p.costPaise / 100) : '', corporateOk: p.corporateOk, stock: String(p.stock),
          madeToOrder: p.madeToOrder, dispatchDays: String(p.dispatchDays), story: p.story, confirmed: false };
        savedImages = JSON.stringify(p.images);
        if (h1) h1.textContent = p.status === 'changes' ? 'Make the requested changes' : 'Finish your product';
        if (sub) sub.textContent = p.status === 'changes' ? `The Baksa team asked: “${p.reviewNote}”` : 'Six short steps. You can save and come back any time.';
        step = p.status === 'changes' ? 0 : !p.images.length ? 0 : !p.material ? 1 : !p.story ? 4 : 5;
        [0, 1, 2, 3, 4].forEach(i => visited.add(i));
      } else if (!ctx.search.get('fresh')) {
        try {
          const local = JSON.parse(localStorage.getItem(LOCAL) ?? 'null') as Draft | null;
          if (local) {
            // A draft already saved to the account continues only if it is still editable there.
            const saved = local.id ? data.products.find(x => x.id === local.id) : undefined;
            d = { ...d, ...local, id: saved && (saved.status === 'draft' || saved.status === 'changes') ? saved.id : undefined };
            if (d.id) savedImages = JSON.stringify(saved!.images);
          }
        } catch { /* ignore */ }
      } else { try { localStorage.removeItem(LOCAL); } catch { /* ignore */ } }
      render();
    } catch (e) {
      left!.innerHTML = `<p class="muted" data-testid="text-product-error">${esc(e instanceof Error ? e.message : 'Your shop could not be loaded.')}</p>`;
    }
  }
  left.innerHTML = '<p class="muted">Loading…</p>'; right.innerHTML = '';
  void load();
}
