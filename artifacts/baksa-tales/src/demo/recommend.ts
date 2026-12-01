/**
 * Product-page suggestions (bug #16).
 * "You may also love": pieces most like this one: same gifting moods, occasions
 * and who it's for, a similar price, and the same maker a little higher.
 * "Pairs well with": used for "Frequently bought together" until real purchases
 * exist: different pieces that suit the same occasion or person, at or under
 * this piece's price, so they add to the gift rather than replace it.
 */
import type { DemoProduct } from './catalog';

const shared = (a: readonly string[] = [], b: readonly string[] = []) => a.filter(x => b.includes(x)).length;
const onSale = (p: DemoProduct) => p.status === 'live' && (p.madeToOrder || p.stock > 0);

/** How alike two pieces are (higher is closer). Exported for tests. */
export function likeness(p: DemoProduct, x: DemoProduct): number {
  let score = shared(p.feels, x.feels) * 3 + shared(p.occasions, x.occasions) * 2 + shared(p.recipients, x.recipients);
  if (x.makerId === p.makerId) score += 2;
  const ratio = x.pricePaise / Math.max(1, p.pricePaise);
  if (ratio >= 0.5 && ratio <= 2) score += 2;
  else if (ratio >= 0.25 && ratio <= 4) score += 1;
  return score;
}

/** Up to `n` pieces like this one, closest first; ties keep catalogue order. */
export function alsoLove(p: DemoProduct, all: DemoProduct[], n = 4, isPublished: (makerId: string) => boolean = () => true): DemoProduct[] {
  return all
    .filter(x => x.id !== p.id && onSale(x) && isPublished(x.makerId))
    .map((x, i) => ({ x, i, s: likeness(p, x) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n).map(r => r.x);
}

/** Pieces that go with this one as an extra in the same gift. */
export function pairsWith(p: DemoProduct, all: DemoProduct[], n = 2, skip: string[] = [], isPublished: (makerId: string) => boolean = () => true): DemoProduct[] {
  return all
    .filter(x => x.id !== p.id && !skip.includes(x.id) && onSale(x) && isPublished(x.makerId) && x.pricePaise <= p.pricePaise)
    .map((x, i) => ({ x, i, fit: shared(p.occasions, x.occasions) * 2 + shared(p.recipients, x.recipients) * 2 + shared(p.feels, x.feels) }))
    .filter(r => r.fit > 0)
    .map(r => ({ ...r, s: r.fit + (r.x.makerId === p.makerId ? 1 : 0) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n).map(r => r.x);
}

/** Real "bought together" ids from the server, in its order, limited to pieces on sale. */
export function boughtTogether(ids: string[], all: DemoProduct[], n = 2, isPublished: (makerId: string) => boolean = () => true): DemoProduct[] {
  return ids.map(id => all.find(x => x.id === id)).filter((x): x is DemoProduct => !!x && onSale(x) && isPublished(x.makerId)).slice(0, n);
}
