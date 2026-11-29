/**
 * Pure stacked-discount and tax-exclusive / tax-inclusive calculator with safe currency rounding.
 */

export type DiscountKind = 'percent' | 'fixed';
export type TaxPricingMode = 'exclusive' | 'inclusive';

export interface DiscountTaxInputs {
  originalPrice: number;
  primaryDiscountKind: DiscountKind;
  primaryDiscountValue: number;
  secondaryDiscountKind: DiscountKind;
  secondaryDiscountValue: number;
  taxPercent: number;
  taxMode: TaxPricingMode;
}

export const DEFAULT_DISCOUNT_TAX_INPUTS: DiscountTaxInputs = {
  originalPrice: 120,
  primaryDiscountKind: 'percent',
  primaryDiscountValue: 20,
  secondaryDiscountKind: 'percent',
  secondaryDiscountValue: 10,
  taxPercent: 8.5,
  taxMode: 'exclusive',
};

export interface DiscountTaxBreakdown {
  originalPrice: number;
  afterPrimaryDiscount: number;
  afterAllDiscounts: number;
  totalSavings: number;
  effectiveDiscountPercent: number;
  netBeforeTax: number;
  taxAmount: number;
  finalPrice: number;
  error: string | null;
}

export function roundCents(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const r = Math.round((val + Number.EPSILON) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function formatCurrencyAmount(val: number): string {
  return roundCents(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function applySingleDiscount(price: number, kind: DiscountKind, value: number): number {
  if (value <= 0) return price;
  const rawAfter = kind === 'percent' ? price * (1 - value / 100) : price - value;
  return Math.max(0, roundCents(rawAfter));
}

export function calculateDiscountAndTax(inputs: DiscountTaxInputs): DiscountTaxBreakdown {
  const zero: DiscountTaxBreakdown = {
    originalPrice: 0,
    afterPrimaryDiscount: 0,
    afterAllDiscounts: 0,
    totalSavings: 0,
    effectiveDiscountPercent: 0,
    netBeforeTax: 0,
    taxAmount: 0,
    finalPrice: 0,
    error: null,
  };

  if (!Number.isFinite(inputs.originalPrice) || inputs.originalPrice < 0) {
    return { ...zero, error: 'Original price must be 0 or greater.' };
  }
  if (!Number.isFinite(inputs.primaryDiscountValue) || inputs.primaryDiscountValue < 0) {
    return { ...zero, error: 'Primary discount cannot be negative.' };
  }
  if (inputs.primaryDiscountKind === 'percent' && inputs.primaryDiscountValue > 100) {
    return { ...zero, error: 'Primary percentage discount cannot exceed 100%.' };
  }
  if (!Number.isFinite(inputs.secondaryDiscountValue) || inputs.secondaryDiscountValue < 0) {
    return { ...zero, error: 'Extra stacked discount cannot be negative.' };
  }
  if (inputs.secondaryDiscountKind === 'percent' && inputs.secondaryDiscountValue > 100) {
    return { ...zero, error: 'Extra percentage discount cannot exceed 100%.' };
  }
  if (!Number.isFinite(inputs.taxPercent) || inputs.taxPercent < 0 || inputs.taxPercent > 100) {
    return { ...zero, error: 'Tax rate must be between 0% and 100%.' };
  }

  const orig = roundCents(inputs.originalPrice);
  const afterPrimary = applySingleDiscount(orig, inputs.primaryDiscountKind, inputs.primaryDiscountValue);
  const afterAll = applySingleDiscount(
    afterPrimary,
    inputs.secondaryDiscountKind,
    inputs.secondaryDiscountValue,
  );

  const totalSavings = roundCents(orig - afterAll);
  const effectiveDiscountPercent =
    orig > 0 ? Math.round((totalSavings / orig) * 10000) / 100 : 0;

  let netBeforeTax: number;
  let taxAmount: number;
  let finalPrice: number;

  if (inputs.taxMode === 'exclusive') {
    netBeforeTax = afterAll;
    taxAmount = roundCents((netBeforeTax * inputs.taxPercent) / 100);
    finalPrice = roundCents(netBeforeTax + taxAmount);
  } else {
    // Price already includes tax (VAT / GST inclusive)
    finalPrice = afterAll;
    netBeforeTax = roundCents(finalPrice / (1 + inputs.taxPercent / 100));
    taxAmount = roundCents(finalPrice - netBeforeTax);
  }

  return {
    originalPrice: orig,
    afterPrimaryDiscount: afterPrimary,
    afterAllDiscounts: afterAll,
    totalSavings,
    effectiveDiscountPercent,
    netBeforeTax,
    taxAmount,
    finalPrice,
    error: null,
  };
}
