import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import PaapiBear from '../src/demo/paapi/PaapiBear';
import { PAAPI_CONFIG, type PaapiPose } from '../src/demo/paapi/paapiConfig';
import { choosePose, pickFreeSpot } from '../src/demo/paapi/paapiAnimations';

describe('Paapi Bear choreography', () => {
  it('never repeats the last pose, and skips switched-off poses', () => {
    const before = PAAPI_CONFIG.poses.run.enabled;
    PAAPI_CONFIG.poses.run.enabled = false;
    let last: PaapiPose | null = null;
    for (let i = 0; i < 200; i++) {
      const p = choosePose(last, false)!;
      expect(p).not.toBe(last);
      expect(p).not.toBe('run');
      last = p;
    }
    PAAPI_CONFIG.poses.run.enabled = before;
  });
  it('uses only calm poses when someone prefers less motion', () => {
    for (let i = 0; i < 100; i++) expect(['sneaky', 'run']).not.toContain(choosePose(null, true));
  });
  it('picks a spot inside the window that avoids the page content, or none if the page is full', () => {
    const viewport = { width: 1440, height: 900 }, box = { width: 180, height: 230 };
    const centre = { left: 300, top: 0, width: 840, height: 900 };
    for (let i = 0; i < 50; i++) {
      const s = pickFreeSpot({ viewport, box, avoid: [centre], topSafe: 90, bottomSafe: 16, last: null })!;
      expect(s.left).toBeGreaterThanOrEqual(12);
      expect(s.left + box.width).toBeLessThanOrEqual(viewport.width - 12);
      expect(s.top).toBeGreaterThanOrEqual(90);
      expect(s.left + box.width <= 300 || s.left >= 1140).toBe(true);
    }
    expect(pickFreeSpot({ viewport, box, avoid: [{ left: 0, top: 0, width: 1440, height: 900 }], topSafe: 90, bottomSafe: 16, last: null })).toBeNull();
  });
});

describe('Paapi Bear on the page', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => { vi.useFakeTimers(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

  it('stays hidden at first, appears after the wait, talks back when clicked, and leaves no timers behind', () => {
    const first = PAAPI_CONFIG.firstDelay;
    PAAPI_CONFIG.firstDelay = [20_000, 20_000];
    act(() => root.render(<PaapiBear />));
    act(() => { vi.advanceTimersByTime(19_900); });
    expect(host.querySelector('[data-testid="paapi-bear"]')).toBeNull();
    act(() => { vi.advanceTimersByTime(200); });
    PAAPI_CONFIG.firstDelay = first;
    const bear = host.querySelector('[data-testid="paapi-bear"]');
    expect(bear).not.toBeNull();
    act(() => { (host.querySelector('.pb-body') as HTMLButtonElement).click(); });
    expect(PAAPI_CONFIG.clickLines).toContain(host.querySelector('[data-testid="paapi-bubble"]')?.textContent);
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    root = createRoot(host);
  });
});
