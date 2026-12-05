/**
 * Paapi Bear's choreography: which pose comes next, and where on screen he may appear.
 * Pure functions (no React), so they are easy to test.
 */
import { PAAPI_CONFIG, type PaapiPose } from './paapiConfig';

export interface Rect { left: number; top: number; width: number; height: number }

/** How a pose sits on screen. */
export type PoseAnchor = 'free' | 'left-edge' | 'right-edge' | 'bottom-edge' | 'run';

export const POSE_ANCHOR: Record<PaapiPose, PoseAnchor | 'side-edge'> = {
  sneaky: 'side-edge',      // peeks in from the left or right edge
  laugh: 'free',
  honey: 'free',
  stare: 'free',
  peekaboo: 'bottom-edge',  // pops up from the bottom
  entrance: 'free',
  lazy: 'free',
  run: 'run',               // dashes across
};

/** Poses whose resting place is fully on screen: the only ones used when someone prefers less motion. */
const CALM_POSES: PaapiPose[] = ['laugh', 'honey', 'stare', 'entrance', 'lazy', 'peekaboo'];

export function randomBetween([min, max]: [number, number], rnd: () => number = Math.random): number {
  return Math.round(min + (max - min) * rnd());
}

/** A random enabled pose, never the same as last time (when there is a choice). */
export function choosePose(last: PaapiPose | null, reducedMotion: boolean, rnd: () => number = Math.random): PaapiPose | null {
  let pool = (Object.keys(PAAPI_CONFIG.poses) as PaapiPose[]).filter(p => PAAPI_CONFIG.poses[p].enabled);
  if (reducedMotion) pool = pool.filter(p => CALM_POSES.includes(p));
  if (pool.length === 0) return null;
  const fresh = pool.length > 1 ? pool.filter(p => p !== last) : pool;
  return fresh[Math.floor(rnd() * fresh.length) % fresh.length]!;
}

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Picks the free spot (fully inside the viewport, below the header) that covers the least of the
 * things to avoid, and is not where he appeared last time. Returns null if every spot would cover
 * a lot of the page, so the caller can switch to a pose that hides at an edge instead.
 */
export function pickFreeSpot(opts: {
  viewport: { width: number; height: number };
  box: { width: number; height: number };
  avoid: Rect[];
  topSafe: number;
  bottomSafe: number;
  last: { x: number; y: number } | null;
  rnd?: () => number;
  tries?: number;
}): { left: number; top: number } | null {
  const { viewport, box, avoid, topSafe, bottomSafe, last } = opts;
  const rnd = opts.rnd ?? Math.random;
  const margin = 12;
  const minX = margin, maxX = viewport.width - box.width - margin;
  const minY = topSafe, maxY = viewport.height - box.height - bottomSafe;
  if (maxX < minX || maxY < minY) return null;
  let best: { left: number; top: number; score: number } | null = null;
  for (let i = 0; i < (opts.tries ?? 40); i++) {
    // Lean towards the sides, where pages usually have breathing room.
    const r = rnd();
    const fx = i % 2 === 0 ? r * 0.28 : 1 - r * 0.28;
    const left = Math.round(minX + (maxX - minX) * (i % 5 === 4 ? rnd() : fx));
    const top = Math.round(minY + (maxY - minY) * rnd());
    const cand: Rect = { left, top, width: box.width, height: box.height };
    let score = avoid.reduce((s, a) => s + overlapArea(cand, a), 0);
    if (last && Math.hypot(left + box.width / 2 - last.x, top + box.height / 2 - last.y) < 240) score += box.width * box.height;
    if (!best || score < best.score) best = { left, top, score };
    if (score === 0) break;
  }
  if (!best || best.score > box.width * box.height * 0.22) return null;
  return { left: best.left, top: best.top };
}

/** A height along a side edge (or a spot along the bottom) that avoids the header and floating buttons. */
export function pickEdgeOffset(span: { min: number; max: number }, last: number | null, rnd: () => number = Math.random): number {
  if (span.max <= span.min) return Math.round(span.min);
  for (let i = 0; i < 8; i++) {
    const v = Math.round(span.min + (span.max - span.min) * rnd());
    if (last === null || Math.abs(v - last) > 140) return v;
  }
  return Math.round(span.min + (span.max - span.min) * rnd());
}
