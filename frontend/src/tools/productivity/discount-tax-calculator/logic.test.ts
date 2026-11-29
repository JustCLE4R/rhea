import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISCOUNT_TAX_INPUTS,
  calculateDiscountAndTax,
  roundCents,
} from './logic';

describe('discount-tax-calculator logic', () => {
  it('rounds cents cleanly and computes stacked 20% + 10% discounts (= 28% effective)', () => {
    expect(roundCents(0.1 + 0.2)).toBe(0.3);

    // $100 with 20% off -> $80, then extra 10% off -> $72 (28% effective savings), + 10% tax = $79.20
    const res = calculateDiscountAndTax({
      originalPrice: 100,
      primaryDiscountKind: 'percent',
      primaryDiscountValue: 20,
      secondaryDiscountKind: 'percent',
      secondaryDiscountValue: 10,
      taxPercent: 10,
      taxMode: 'exclusive',
    });
    expect(res.error).toBeNull();
    expect(res.afterAllDiscounts).toBe(72);
    expect(res.totalSavings).toBe(28);
    expect(res.effectiveDiscountPercent).toBe(28);
    expect(res.taxAmount).toBe(7.2);
    expect(res.finalPrice).toBe(79.2);
  });

  it('extracts embedded VAT/GST accurately in tax-inclusive mode and rejects invalid percentages', () => {
    const inclusive = calculateDiscountAndTax({
      ...DEFAULT_DISCOUNT_TAX_INPUTS,
      originalPrice: 110,
      primaryDiscountValue: 0,
      secondaryDiscountValue: 0,
      taxPercent: 10,
      taxMode: 'inclusive',
    });
    expect(inclusive.finalPrice).toBe(110);
    expect(inclusive.netBeforeTax).toBe(100);
    expect(inclusive.taxAmount).toBe(10);

    expect(
      calculateDiscountAndTax({ ...DEFAULT_DISCOUNT_TAX_INPUTS, primaryDiscountValue: 150 }).error,
    ).toMatch(/cannot exceed 100%/i);
  });
});
