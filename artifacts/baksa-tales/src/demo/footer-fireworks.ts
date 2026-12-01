/**
 * Firework lights over the footer (bug #12): soft bursts of gold, blush and
 * cream sparks, like Diwali seen from a terrace. They only run while the footer
 * is on screen, pause when the tab is hidden, and become a still scatter of
 * sparkles for people who ask their device for less motion.
 */
const COLOURS = ['#F7D97A', '#F2C15A', '#F2A7A7', '#FAF6EF', '#E9B872'];
interface Spark { x: number; y: number; px: number; py: number; vx: number; vy: number; life: number; max: number; c: string; r: number }

export function startFireworks(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const host = canvas.parentElement!;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let w = 0, h = 0;
  const size = () => {
    w = host.clientWidth; h = Math.min(host.clientHeight, 420);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size();
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (still) {
    // A quiet, unmoving scatter of lights.
    for (let i = 0; i < 70; i++) {
      ctx.globalAlpha = 0.25 + Math.random() * 0.45; ctx.fillStyle = COLOURS[i % COLOURS.length]!;
      ctx.beginPath(); ctx.arc(Math.random() * w, Math.random() * h * 0.8, 0.8 + Math.random() * 1.4, 0, Math.PI * 2); ctx.fill();
    }
    return () => undefined;
  }
  const sparks: Spark[] = [];
  let raf = 0, visible = false, next = 0, last = 0;
  const burst = () => {
    const x = w * (0.3 + Math.random() * 0.66), y = h * (0.12 + Math.random() * 0.4); // mostly over the open right side
    const n = 60 + Math.floor(Math.random() * 40), c = COLOURS[Math.floor(Math.random() * COLOURS.length)]!;
    const speed = 2 + Math.random() * 1.4;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.12, v = speed * (0.55 + Math.random() * 0.6);
      sparks.push({ x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 60 + Math.random() * 45, c: Math.random() < 0.18 ? '#FAF6EF' : c, r: 1.2 + Math.random() * 1 });
    }
  };
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    const step = Math.min(2.5, (t - (last || t)) / 16.7); last = t;
    if (t >= next) { burst(); next = t + 1100 + Math.random() * 1500; }
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]!;
      s.px = s.x; s.py = s.y;
      s.vx *= 0.985; s.vy = s.vy * 0.985 + 0.022 * step;
      s.x += s.vx * step; s.y += s.vy * step; s.life += step;
      const k = 1 - s.life / s.max;
      if (k <= 0) { sparks.splice(i, 1); continue; }
      const twinkle = s.life > s.max * 0.6 ? 0.55 + 0.45 * Math.sin(s.life * 0.9) : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.1) * twinkle);
      ctx.strokeStyle = s.c; ctx.lineWidth = s.r; ctx.shadowColor = s.c; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(s.px - s.vx * 2.2, s.py - s.vy * 2.2); ctx.lineTo(s.x, s.y); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  };
  const run = () => { if (!raf && visible && !document.hidden) { last = 0; next = performance.now() + 300; raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) run(); else stop(); }, { threshold: 0.05 });
  io.observe(host);
  const onVis = () => { if (document.hidden) stop(); else run(); };
  document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(size); ro.observe(host);
  return () => { stop(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); };
}
