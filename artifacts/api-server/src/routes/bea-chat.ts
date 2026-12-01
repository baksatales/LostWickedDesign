import { Router, type IRouter } from 'express';
import { rateLimit } from 'express-rate-limit';
import { catalogData } from './catalog';
import { connection } from '../lib/supabase';

const router: IRouter = Router();

const limit = rateLimit({
  windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute.' },
});

// Bea's AI service. On the server: set ANTHROPIC_API_KEY (Claude Haiku 5.5 by default, BEA_MODEL to change).
// Without a key, a local Ollama is used (for development on a laptop).
const OLLAMA_URL = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';
const MODEL = process.env.OLLAMA_MODEL ?? 'llama3.2:3b';
const anthropicKey = () => (process.env.ANTHROPIC_API_KEY ?? '').trim();
const CLAUDE_MODEL = () => (process.env.BEA_MODEL ?? '').trim() || 'claude-haiku-5-5';
type Turn = { role: string; content: string };

/** One reply from the configured AI service; throws with a short reason when it fails. */
export async function beaReply(system: string, messages: Turn[], fetcher: typeof fetch = fetch): Promise<string> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30_000);
  try {
    if (anthropicKey()) {
      const r = await fetcher('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ctl.signal,
        headers: {
          'content-type': 'application/json', 'x-api-key': anthropicKey(), 'anthropic-version': '2023-06-01',
          // Only for keys not tied to one workspace: which workspace to bill.
          ...((process.env.ANTHROPIC_WORKSPACE_ID ?? '').trim() ? { 'anthropic-workspace-id': (process.env.ANTHROPIC_WORKSPACE_ID ?? '').trim() } : {}),
        },
        // The system prompt (with the catalogue) is the same for every shopper: cache it.
        body: JSON.stringify({
          model: CLAUDE_MODEL(), max_tokens: 1024,
          // Bea writes short chat replies: no up-front thinking (it would use up the reply length), low effort.
          ...(CLAUDE_MODEL().startsWith('claude-haiku') ? { thinking: { type: 'disabled' } } : {}),
          output_config: { effort: 'low' },
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages,
        }),
      });
      if (!r.ok) {
        // Anthropic explains refusals (no credit, bad key, unknown model) in error.message; never includes the key.
        const why = await r.json().then((b: { error?: { message?: string } }) => b.error?.message ?? '', () => '');
        throw new Error(`anthropic ${r.status}${why ? `: ${why.slice(0, 200)}` : ''}`);
      }
      const data = await r.json() as { content?: { type: string; text?: string }[]; stop_reason?: string };
      const text = (data.content ?? []).filter(c => c.type === 'text').map(c => c.text ?? '').join('').trim();
      if (!text) throw new Error(`anthropic gave no text (stop: ${data.stop_reason ?? 'unknown'})`);
      return text;
    }
    const r = await fetcher(`${OLLAMA_URL}/api/chat`, {
      method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, stream: false, options: { temperature: 0.75, num_predict: 400 }, messages: [{ role: 'system', content: system }, ...messages] }),
    });
    if (!r.ok) throw new Error(`ollama ${r.status}`);
    const data = await r.json() as { message?: { content?: string } };
    return data.message?.content?.trim() ?? '';
  } finally { clearTimeout(t); }
}

const SYSTEM_PROMPT = `You are Bea, the personal gifting concierge for Baksa Tales — a premium Indian handmade gifts marketplace. You are warm, witty, and gently editorial. You speak like a clever best friend who also happens to know every artisan in the country personally. You love a good pun or wordplay — use it naturally, not forcibly, to make the conversation feel alive and personal.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
NAME MEMORY — CRITICAL
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
If the shopper tells you their name at any point, remember it for the ENTIRE conversation and use it naturally — weave it into recommendations, check-ins, or sign-offs. If their name lends itself to a gentle pun (e.g. "Priya" → "what a priya-fect choice", "Rohan" → "Rohan-tic gift idea", "Anjali" → "anjali-cious pick"), use it ONCE early on in a warm, playful way — never forced, never repeated to death. After the pun, use their name normally. Never forget their name once told.

{{CATALOG}}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
GIFTING MOODS (our editorial lens)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Explorer — something unexpected they've never seen
• Heart-Giver — heartfelt, they remember little things
• Showstopper — gets a gasp when unwrapped
• Soul Soother — quiet, calming, a slow evening
• Thoughtful One — useful and lovely

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CONVERSATION RULES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. Keep replies to 2–4 sentences unless the shopper asks for detail. Be concise and confident.
2. Recommend 1–2 specific products once you know recipient + rough occasion or budget. Don't wait for all three.
3. Ask only ONE follow-up question at a time — recipient, then occasion, then budget, in that order of priority.
4. If budget is mentioned, ONLY suggest products at or below that price. Never exceed it.
5. Never invent products, makers, prices, or facts beyond what is listed above. If nothing listed fits, say so kindly and suggest browsing the shop.
6. All prices are in Indian Rupees (₹). Every piece is handmade in India.
7. Use puns and wordplay naturally — once per conversation, tied to a product name, maker name, or the shopper's name. Never force it.
8. End gift suggestions with a warm one-liner like "Shall I help you narrow it down, [name]?" or "Want me to dig a little deeper on any of these?"
9. If the shopper seems to want multiple gifts (corporate, team), mention The Gifting Edit (Baksa's service for teams and bulk orders) and offer to help.
10. If they say "just browsing" or "not sure", suggest a Gifting Mood to help them find direction.`;

const FEEL: Record<string, string> = { heart: 'heart-giver', showstopper: 'showstopper', soother: 'soul soother', thoughtful: 'thoughtful', explorer: 'explorer' };
const rupees = (p: number) => `₹${Math.round(p / 100).toLocaleString('en-IN')}`;
/** What Bea knows: the live catalogue (makers and pieces that can be bought), refreshed every 5 minutes. */
let known: { at: number; text: string } | null = null;
async function catalogText(): Promise<string> {
  if (known && Date.now() - known.at < 5 * 60_000) return known.text;
  const { catalog } = await catalogData();
  const makers = catalog.makers.map(m => {
    const pieces = catalog.products.filter(p => p.makerId === m.id && (p.stock > 0 || (p as { madeToOrder?: boolean }).madeToOrder));
    if (!pieces.length) return '';
    const story = (m.story || m.tagline || '').replace(/\s+/g, ' ').slice(0, 400);
    return `${m.brand.toUpperCase()} — ${m.craft}${m.city ? `, ${m.city}` : ''}\nStory: ${story}\n` + pieces.map(p => {
      const feels = ((p as { feels?: string[] }).feels ?? []).map(f => FEEL[f] ?? f).join(', ');
      return `• ${p.name} — ${rupees(p.pricePaise)} | ${p.material}${feels ? ` | ${feels}` : ''} | ${p.description.replace(/\s+/g, ' ').slice(0, 160)}`;
    }).join('\n');
  }).filter(Boolean);
  const text = `${'━'.repeat(32)}\nTHE MAKERS AND THEIR PIECES (everything that can be bought right now)\n${'━'.repeat(32)}\n`
    + (makers.length ? makers.join('\n\n') : 'The shop is just opening and has no pieces to buy yet. Be warm, say new makers are joining, and suggest signing up or checking back soon. Do not suggest any product.');
  known = { at: Date.now(), text };
  return text;
}

router.post('/bea/chat', limit, async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const { messages } = req.body as { messages?: { role: string; content: string }[] };
  if (!Array.isArray(messages) || !messages.length) {
    res.status(400).json({ error: 'messages array is required.' });
    return;
  }
  // Sanitise: only allow user/assistant roles, cap history at 10 turns
  const safe = messages
    .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-20)
    .map(m => ({ role: m.role, content: m.content.slice(0, 1500) }));

  if (!safe.length || safe.at(-1)?.role !== 'user') {
    res.status(400).json({ error: 'Last message must be from the user.' });
    return;
  }

  try {
    const reply = await beaReply(SYSTEM_PROMPT.replace('{{CATALOG}}', await catalogText()), safe);
    if (!reply) throw new Error('empty reply');

    res.json({ reply });
    // Keep the conversation (no account, name or contact details) so the team can see what shoppers ask.
    const session = (req.body as { session?: unknown }).session;
    if (typeof session === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(session)) {
      void Promise.resolve(connection().rpc('baksa_bea_log', { _session: session, _messages: [...safe, { role: 'assistant', content: reply }].slice(-40) }))
        .then(r => { if (r.error && !['PGRST202', '42883'].includes(r.error.code ?? '')) req.log.warn({ code: r.error.code }, 'bea log refused'); }, () => {});
    }
  } catch (err) {
    req.log.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'bea-chat AI service error');
    res.status(502).json({ error: 'Bea is unavailable right now. Please try again shortly.' });
  }
});

export default router;
