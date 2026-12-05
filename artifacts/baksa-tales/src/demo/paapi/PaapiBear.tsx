/**
 * Paapi Bear: the secret villain of the About page.
 * He turns up at random, does one of his poses, and slips away. Click him and he talks back.
 * Mounted only on /about (see ApprovedApp). Settings: ./paapiConfig.ts. Choreography: ./paapiAnimations.ts.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { PAAPI_CONFIG, poseAsset, type PaapiPose } from './paapiConfig';
import { POSE_ANCHOR, choosePose, overlapArea, pickEdgeOffset, pickFreeSpot, randomBetween, type Rect } from './paapiAnimations';
import './PaapiBear.css';

interface Appearance {
  id: number;
  pose: PaapiPose;
  side: 'left' | 'right';
  left: number;
  top: number;
  width: number;
  height: number;
  duration: number;
  vars: Record<string, string>;
  leaving: boolean;
}

interface Bubble { text: string; x: number; y: number; fromClick: boolean }

/** Things on the page he must not cover: text that matters, links, buttons, the three bees and floating controls. */
const AVOID_SELECTOR = 'h1,h2,h3,h4,p,li,blockquote,img,a,button,input,select,textarea,label,[role="button"],.bea,.bt-bea-launcher,.bt-sample';
const BUBBLE_ROOM = 64;
const LEAVE_MS = 420;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function widthForScreen(): number {
  const w = window.innerWidth, c = PAAPI_CONFIG.width;
  return w < 640 ? c.mobile : w < 1024 ? c.tablet : c.desktop;
}

function avoidRects(): Rect[] {
  const vw = window.innerWidth, vh = window.innerHeight, out: Rect[] = [];
  document.querySelectorAll(AVOID_SELECTOR).forEach(el => {
    if (el.closest('.pb-layer')) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return;
    if (r.width * r.height > vw * vh * 0.5) return; // a wrapper, not a thing
    out.push({ left: r.left - 8, top: r.top - 8, width: r.width + 16, height: r.height + 16 });
  });
  return out;
}

/** Below whatever is pinned to the top of the window (the site header), with a little air. */
function topSafeArea(): number {
  let bottom = 0;
  document.querySelectorAll('header, [class*="header"]').forEach(el => {
    if (el.closest('.pb-layer')) return;
    const pos = getComputedStyle(el).position;
    const r = el.getBoundingClientRect();
    if ((pos === 'fixed' || pos === 'sticky') && r.top <= 1 && r.height < window.innerHeight / 3) bottom = Math.max(bottom, r.bottom);
  });
  return Math.max(bottom, 64) + 12;
}

let ids = 0;

/** Where and how he appears this time, or null if there is no good spot right now. */
function planAppearance(pose: PaapiPose, last: { x: number; y: number } | null, lastEdge: number | null): Appearance | null {
  const vw = window.innerWidth, vh = window.innerHeight;
  const asset = poseAsset(pose);
  const width = widthForScreen();
  const height = Math.round(width * asset.height / asset.width);
  const setting = PAAPI_CONFIG.poses[pose];
  const duration = setting.fixedDuration ?? randomBetween(PAAPI_CONFIG.visible);
  const topSafe = topSafeArea();
  const anchor = POSE_ANCHOR[pose];
  const base = { id: ++ids, pose, width, height, duration, leaving: false, side: 'left' as 'left' | 'right' };

  if (anchor === 'free') {
    const spot = pickFreeSpot({ viewport: { width: vw, height: vh }, box: { width, height: height + BUBBLE_ROOM }, avoid: avoidRects(), topSafe, bottomSafe: 16, last });
    if (!spot) return null;
    return { ...base, left: spot.left, top: spot.top + BUBBLE_ROOM, vars: {} };
  }
  if (anchor === 'side-edge') {
    const side = Math.random() < 0.5 ? 'left' : 'right';
    const y = pickEdgeOffset({ min: topSafe + width / 2 + BUBBLE_ROOM, max: vh - width / 2 - 96 }, lastEdge);
    return { ...base, side, left: side === 'left' ? -width / 2 : vw - width / 2, top: y - height, vars: { '--pb-peek': `${height}px`, '--pb-sign': side === 'left' ? '1' : '-1' } };
  }
  if (anchor === 'bottom-edge') {
    const avoid = avoidRects();
    let bestX = vw / 2, bestScore = Infinity;
    for (let i = 0; i < 10; i++) {
      const x = pickEdgeOffset({ min: width / 2 + 12, max: vw - width / 2 - 12 }, lastEdge);
      const r: Rect = { left: x - width / 2, top: vh - height * 0.8, width, height: height * 0.8 };
      const score = avoid.reduce((s, a) => s + overlapArea(r, a), 0);
      if (score < bestScore) { bestScore = score; bestX = x; }
      if (score === 0) break;
    }
    return { ...base, left: bestX - width / 2, top: vh - height, vars: {} };
  }
  // run: dash across, at a height clear of the header
  const y = pickEdgeOffset({ min: topSafe + BUBBLE_ROOM, max: vh - height - 24 }, lastEdge);
  const side = Math.random() < 0.5 ? 'left' : 'right';
  return { ...base, side, left: 0, top: y, vars: { '--pb-w': `${width}px`, '--pb-run': `${vw + width * 0.1}px` } };
}

/** A tiny "heh-heh-heh", only ever after a click, and only if switched on in the config. */
function hehHeh() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.17, 0.34].forEach((t, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(240 - i * 22, ctx.currentTime + t);
      o.frequency.exponentialRampToValueAtTime(170 - i * 18, ctx.currentTime + t + 0.13);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.14);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.16);
    });
    window.setTimeout(() => { void ctx.close(); }, 900);
  } catch { /* sound is optional */ }
}

export default function PaapiBear() {
  const [show, setShow] = useState<Appearance | null>(null);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [caught, setCaught] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const timers = useRef<{ next?: number; hide?: number; say?: number; gone?: number; preload?: number }>({});
  const lastPose = useRef<PaapiPose | null>(null);
  const lastSpot = useRef<{ x: number; y: number } | null>(null);
  const lastEdge = useRef<number | null>(null);
  const lastLine = useRef<string | null>(null);
  const alive = useRef(true);

  const clear = useCallback((which?: keyof typeof timers.current) => {
    const t = timers.current;
    (which ? [which] : (Object.keys(t) as (keyof typeof t)[])).forEach(k => { if (t[k] !== undefined) window.clearTimeout(t[k]); t[k] = undefined; });
  }, []);

  const bubbleAtBear = useCallback((text: string, fromClick: boolean) => {
    const r = imgRef.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth;
    const half = Math.min(120, vw / 2 - 12);
    setBubble({ text, fromClick, x: Math.min(Math.max(r.left + r.width / 2, half + 12), vw - half - 12), y: Math.max(r.top - 10, topSafeArea() + 44) });
  }, []);

  // Defined with refs so the timers always call the latest version.
  const schedule = useRef<(delay: number) => void>(() => {});
  const leave = useRef<() => void>(() => {});

  leave.current = () => {
    clear('hide'); clear('say');
    setShow(s => (s ? { ...s, leaving: true } : s));
    timers.current.gone = window.setTimeout(() => {
      if (!alive.current) return;
      setShow(null); setBubble(null); setCaught(false);
      schedule.current(randomBetween(PAAPI_CONFIG.gap));
    }, LEAVE_MS);
  };

  const appear = useCallback(() => {
    if (!alive.current) return;
    if (document.hidden) return; // the visibility handler restarts the cycle
    const reduced = prefersReducedMotion();
    let pose = choosePose(lastPose.current, reduced);
    let plan = pose ? planAppearance(pose, lastSpot.current, lastEdge.current) : null;
    if (!plan) {
      // No clear spot for a full appearance: try a pose that stays at an edge.
      const edgePoses = (['peekaboo', 'sneaky'] as PaapiPose[]).filter(p => PAAPI_CONFIG.poses[p].enabled && !(reduced && p === 'sneaky'));
      pose = edgePoses[Math.floor(Math.random() * edgePoses.length)] ?? null;
      plan = pose ? planAppearance(pose, lastSpot.current, lastEdge.current) : null;
    }
    if (!pose || !plan) { schedule.current(randomBetween(PAAPI_CONFIG.gap)); return; }
    lastPose.current = pose;
    lastSpot.current = { x: plan.left + plan.width / 2, y: plan.top + plan.height / 2 };
    lastEdge.current = POSE_ANCHOR[pose] === 'bottom-edge' ? plan.left + plan.width / 2 : plan.top;
    setCaught(false); setBubble(null); setShow(plan);
    const say = PAAPI_CONFIG.poses[pose].say;
    if (say) timers.current.say = window.setTimeout(() => bubbleAtBear(say, false), PAAPI_CONFIG.poses[pose].sayAt ?? 600);
    timers.current.hide = window.setTimeout(() => leave.current(), plan.duration);
  }, [bubbleAtBear]);

  schedule.current = (delay: number) => {
    clear('next');
    timers.current.next = window.setTimeout(appear, delay);
  };

  useEffect(() => {
    alive.current = true;
    schedule.current(randomBetween(PAAPI_CONFIG.firstDelay));
    // Fetch his pictures quietly, well after the page has loaded and before he can first appear.
    timers.current.preload = window.setTimeout(() => {
      const seen = new Set<string>();
      (Object.keys(PAAPI_CONFIG.poses) as PaapiPose[]).forEach(p => {
        const src = poseAsset(p).src;
        if (!seen.has(src)) { seen.add(src); const img = new Image(); img.decoding = 'async'; img.src = src; }
      });
    }, Math.max(2_000, PAAPI_CONFIG.firstDelay[0] - 6_000));
    const onVisibility = () => {
      if (document.hidden) {
        clear(); setShow(null); setBubble(null); setCaught(false);
      } else {
        schedule.current(randomBetween(PAAPI_CONFIG.gap));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive.current = false;
      clear();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [appear, clear]);

  const onClick = () => {
    if (!show || show.leaving) return;
    if (bubble?.fromClick) { leave.current(); return; } // a second click sends him away
    const pool = PAAPI_CONFIG.clickLines.filter(l => l !== lastLine.current);
    const line = pool[Math.floor(Math.random() * pool.length)] ?? PAAPI_CONFIG.clickLines[0]!;
    lastLine.current = line;
    clear('say');
    setCaught(true);
    bubbleAtBear(line, true);
    if (PAAPI_CONFIG.sound) hehHeh();
    clear('hide');
    timers.current.hide = window.setTimeout(() => leave.current(), PAAPI_CONFIG.clickLinger);
  };

  const asset = show ? poseAsset(show.pose) : null;
  const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

  return (
    <div className="pb-layer" style={{ zIndex: PAAPI_CONFIG.zIndex }} data-testid="paapi-bear-layer">
      {show && asset && (
        <div
          className={`pb pb--${show.pose} pb--${show.side}${show.leaving ? ' pb--out' : ' pb--in'}${caught ? ' pb--caught' : ''}`}
          style={{ left: show.left, top: show.top, width: show.width, height: show.height, '--pb-dur': `${show.duration}ms`, ...show.vars } as CSSProperties}
          data-testid="paapi-bear"
          data-pose={show.pose}
        >
          {show.pose === 'entrance' && <span className="pb-smoke" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
          <div className="pb-move">
            <div className="pb-rot">
              <button type="button" className="pb-body" onClick={onClick} aria-label="Paapi Bear, the mischievous villain. Click him.">
                <img ref={imgRef} src={asset.src} width={asset.width} height={asset.height} alt="" draggable={false} decoding="async" onError={() => leave.current()} />
                {asset.eyes.map((e, i) => (
                  <span key={`e${i}`} className="pb-eye" aria-hidden="true" style={{ left: pct(e.x), top: pct(e.y), width: pct(asset.eyeSize) }} />
                ))}
                {show.pose === 'lazy' && asset.eyes.map((e, i) => (
                  <span key={`l${i}`} className="pb-lid" aria-hidden="true" style={{ left: pct(e.x), top: pct(e.y), width: pct(asset.eyeSize * 1.7), '--pb-tilt': `${asset.eyeTilt}deg` } as CSSProperties} />
                ))}
                {show.pose === 'honey' && asset.drip && <span className="pb-drip" aria-hidden="true" style={{ left: pct(asset.drip.x), top: pct(asset.drip.y) }} />}
              </button>
            </div>
          </div>
          {show.pose === 'lazy' && <span className="pb-zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span>}
        </div>
      )}
      {bubble && (
        <div className="pb-bubble" style={{ left: bubble.x, top: bubble.y }} role="status" data-testid="paapi-bubble">{bubble.text}</div>
      )}
    </div>
  );
}
