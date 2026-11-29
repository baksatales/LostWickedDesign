import { chromium } from '/home/claude/repo/LostWickedDesign/node_modules/.pnpm/playwright@1.65.0/node_modules/playwright/index.mjs';
import fs from 'fs';
const catalog = JSON.parse(fs.readFileSync('/tmp/catalog2.json','utf8'));
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' });
for (const [live, u, file] of [[true, '/checkout', 'co-live'], [false, '/checkout', 'co-new1'], [false, '/checkout/gift-touches', 'co-new2'], [false, '/checkout/payment', 'co-new3']]) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.route('**/api/runtime', r => r.fulfill({ json: { auth:true, supabaseUrl:'https://abcdefgh.supabase.co', supabaseAnonKey:'anon' } }));
  await ctx.route('https://abcdefgh.supabase.co/**', r => r.fulfill({ status: 500, json: {} }));
  await ctx.route('**/api/sales/readiness', r => r.fulfill({ json: { checkoutEnabled: live } }));
  await ctx.route('**/api/catalog**', r => r.fulfill({ json: catalog }));
  await ctx.addInitScript(() => localStorage.setItem('baksa-live-bag', JSON.stringify({ bag: [], wishlist: [] })));
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:5199' + u, { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  await p.screenshot({ path: `/tmp/${file}.png` });
  await ctx.close();
}
await b.close();
