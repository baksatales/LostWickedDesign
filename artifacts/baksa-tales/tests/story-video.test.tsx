import { describe, expect, it } from 'vitest';
import { storyHtml } from '../src/demo/pages/editorial-live';

describe('Journal story videos', () => {
  it('turns a YouTube or Instagram link on its own line into a player', () => {
    const html = storyHtml('First paragraph.\nhttps://youtu.be/dQw4w9WgXcQ\n\nhttps://www.instagram.com/reel/Cabc123/\n\nLast words.');
    expect(html).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(html).toContain('https://www.instagram.com/reel/Cabc123/embed');
    expect(html.match(/data-testid="story-video"/g)?.length).toBe(2);
    expect(html).toContain('First paragraph.');
  });
  it('leaves other links and text alone', () => {
    const html = storyHtml('See https://example.com for more.\n\nhttps://vimeo.com/1');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('https://vimeo.com/1');
  });
});
