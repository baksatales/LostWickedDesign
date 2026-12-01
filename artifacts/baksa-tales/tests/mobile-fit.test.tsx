import { describe, expect, it } from 'vitest';
import { phoneColumns, phoneFont, tracks, fitPhone, restore } from '../src/demo/mobile-fit';

describe('phone layout', () => {
  it('reads grid tracks', () => {
    expect(tracks('repeat(4, minmax(0, 1fr))')).toHaveLength(4);
    expect(tracks('240px minmax(0, 1fr)')).toEqual(['240px', 'minmax(0, 1fr)']);
  });
  it('pairs up card lists, stacks layouts, leaves icon rows alone', () => {
    expect(phoneColumns('repeat(4, minmax(0, 1fr))', 4, 390)).toBe('repeat(2, minmax(0, 1fr))');
    expect(phoneColumns('240px minmax(0, 1fr)', 2, 390)).toBe('1fr');
    expect(phoneColumns('100px minmax(0, 1fr) minmax(0, 520px)', 3, 390)).toBe('1fr');
    expect(phoneColumns('100px minmax(0px, 1fr) minmax(0px, 520px)', 3, 390)).toBe('1fr');
    expect(phoneColumns('repeat(4, minmax(0px, 1fr))', 4, 390)).toBe('repeat(2, minmax(0, 1fr))');
    expect(phoneColumns('1fr 1fr', 2, 390)).toBe('1fr');
    expect(phoneColumns('40px 1fr', 2, 390)).toBeNull();
    expect(phoneColumns('72px 1fr auto', 3, 390)).toBeNull();
    expect(phoneColumns('repeat(auto-fill, minmax(180px, 1fr))', 6, 390)).toBeNull();
  });
  it('scales big headings and keeps body text', () => {
    expect(phoneFont(16)).toBeNull();
    expect(phoneFont(58)).toBe(38);
    expect(phoneFont(44)).toBe(32);
    expect(phoneFont(30)).toBe(26);
  });
  it('adapts inline styles and can put the design back exactly', () => {
    const root = document.createElement('div');
    root.innerHTML = '<section style="padding-left: 64px; padding-right: 64px"><div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 56px"><i></i><i></i><i></i></div><h1 style="font-size: 58px">Hi</h1></section>';
    const before = root.innerHTML;
    fitPhone(root, 390);
    const sec = root.querySelector('section')!; const grid = root.querySelector('div')!;
    expect(sec.style.paddingLeft).toBe('20px');
    expect(grid.style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
    expect(root.querySelector('h1')!.style.fontSize).toBe('38px');
    restore(root);
    expect(root.innerHTML).toBe(before);
  });
});
