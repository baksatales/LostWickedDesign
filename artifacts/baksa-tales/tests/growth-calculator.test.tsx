import { describe, expect, it } from 'vitest';
import { businessHealth, perPiece } from '../src/demo/pages/maker-growth-live';

const rates = { commissionPct: 12, commissionGstPct: 18, tcsPct: 0.5, paymentFeePct: 2 };
const base = { pricePaise: 89900, materialPaise: 25000, packagingPaise: 4000, shippingPaise: 8000, fixedPaise: 500000, units: 20, gstPct: 5 };

describe('Growth Studio calculator', () => {
  it('works out one piece the same way as the payout split (not GST-registered)', () => {
    expect(perPiece(89900, 5, false, rates)).toMatchObject({ gst: 0, commission: 10788, commissionGst: 1942, tcs: 0, fee: 1798, receive: 75372, net: 75372 });
  });
  it('for a GST-registered maker, takes off the GST they owe and adds back the TCS they claim', () => {
    const p = perPiece(105000, 5, true, rates); // ₹1,050 incl. 5% GST → ₹1,000 before GST
    expect(p).toMatchObject({ gst: 5000, commission: 12000, commissionGst: 2160, tcs: 500, fee: 2100 });
    expect(p.receive).toBe(105000 - 12000 - 2160 - 500 - 2100);
    expect(p.net).toBe(p.receive - 5000 + 500);
  });
  it('gives a healthy verdict with margin, break-even and monthly profit', () => {
    const h = businessHealth(base, false, rates);
    expect(h).toMatchObject({ keep: 38372, breakEven: 14, monthly: 38372 * 20 - 500000, verdict: 'green' });
    expect(Math.round(h.margin * 100)).toBe(43);
  });
  it('flags losing money, not covering fixed costs, and thin margins, with a price to aim for', () => {
    const losing = businessHealth({ ...base, materialPaise: 70000 }, false, rates);
    expect(losing.verdict).toBe('red'); expect(losing.headline).toMatch(/^Each sale loses/); expect(losing.for20).toBeGreaterThan(89900);
    expect(businessHealth({ ...base, units: 5 }, false, rates)).toMatchObject({ verdict: 'red', breakEven: 14 });
    const thin = businessHealth({ ...base, materialPaise: 55000, fixedPaise: 0 }, false, rates);
    expect(thin.verdict).toBe('amber'); expect(thin.tip).toMatch(/Raising the price to about/);
    // The suggested price really gives about 20%.
    const at = businessHealth({ ...base, materialPaise: 55000, fixedPaise: 0, pricePaise: thin.for20! }, false, rates);
    expect(at.margin).toBeGreaterThanOrEqual(0.2); expect(at.margin).toBeLessThan(0.21);
  });
});
