import type { CountryTaxLine } from '../../core/country/types.js';
import { computeDiscountAmount } from '../../discount/compute.js';
import {
  DiscountMode,
  resolveDiscountMode,
  type AppliedDiscount,
  type DiscountInput,
  type DiscountMode as DiscountModeType,
} from '../../discount/types.js';
import { PricingMode } from '../../models/pricing-mode.js';
import type { Money } from '../../models/money.js';
import { RoundingMode } from '../../models/money.js';
import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import {
  fromMinorUnits,
  money,
  roundAmount,
  sumMoneyAmounts,
  toMinorUnits,
} from '../../money/operations.js';
import { IndiaTaxHead } from './types.js';
import type { TaxHeadSpec } from './tax-heads.js';

const PRECISION = 2;

export interface IndiaGstLineAmountsInput {
  readonly amount: number;
  readonly quantity: number;
  readonly currency: string;
  readonly pricingMode: PricingMode;
  // Combined GST rate only (IGST / CGST+SGST total); cess is a separate head
  readonly totalRatePercent: number;
  readonly heads: readonly TaxHeadSpec[];
  readonly discount?: DiscountInput;
  readonly configDiscountMode?: DiscountModeType;
}

export interface IndiaGstLineAmountsResult {
  readonly originalAmount: Money;
  readonly taxableAmount: Money;
  readonly taxes: readonly CountryTaxLine[];
  readonly totalTax: Money;
  readonly roundingDifference: Money;
  readonly finalAmount: Money;
  readonly discount?: AppliedDiscount;
}

function cessRateFromHeads(heads: readonly TaxHeadSpec[]): number {
  return heads
    .filter((h) => h.type === IndiaTaxHead.CESS)
    .reduce((sum, h) => sum + h.ratePercent, 0);
}

function cessAmountFromTaxes(taxes: readonly CountryTaxLine[]): number {
  return roundAmount(
    sumMoneyAmounts(
      taxes
        .filter((t) => t.type === IndiaTaxHead.CESS)
        .map((t) => t.amount.amount),
    ),
    PRECISION,
  );
}

function fixedCessFromHeads(heads: readonly TaxHeadSpec[], quantity: number): number {
  return roundAmount(
    heads.reduce((sum, h) => sum + (h.fixedPerUnit ?? 0) * quantity, 0),
    PRECISION,
  );
}

function buildHeads(
  taxableAmount: number,
  heads: readonly TaxHeadSpec[],
  currency: string,
  quantity = 1,
): CountryTaxLine[] {
  return heads.map((head) => {
    const adValorem = (taxableAmount * head.ratePercent) / 100;
    const fixed = (head.fixedPerUnit ?? 0) * quantity;
    const total = roundAmount(adValorem + fixed, PRECISION);
    return {
      type: head.type,
      rate: head.ratePercent,
      taxableBase: money(taxableAmount, currency),
      amount: money(total, currency),
      name: head.type,
      ...(head.fixedPerUnit !== undefined && head.fixedPerUnit > 0
        ? {
            fixedPerUnit: head.fixedPerUnit,
            fixedAmount: money(roundAmount(fixed, PRECISION), currency),
          }
        : {}),
    };
  });
}

function roundingDifferenceFrom(
  totalTax: number,
  taxes: readonly CountryTaxLine[],
  currency: string,
): Money {
  const headsSum = roundAmount(
    sumMoneyAmounts(taxes.map((t) => t.amount.amount)),
    PRECISION,
  );
  return money(roundAmount(totalTax - headsSum, PRECISION), currency);
}

function exclusiveOnTaxable(
  taxableAmount: number,
  totalRatePercent: number,
  heads: readonly TaxHeadSpec[],
  currency: string,
  originalAmount: Money,
  quantity = 1,
  finalAmountOverride?: number,
  discount?: AppliedDiscount,
): IndiaGstLineAmountsResult {
  const taxes = buildHeads(taxableAmount, heads, currency, quantity);
  const gstTotal = roundAmount((taxableAmount * totalRatePercent) / 100, PRECISION);
  const cessAmount = cessAmountFromTaxes(taxes);
  const totalTax = roundAmount(gstTotal + cessAmount, PRECISION);
  const finalAmount =
    finalAmountOverride !== undefined
      ? roundAmount(finalAmountOverride, PRECISION)
      : roundAmount(taxableAmount + totalTax, PRECISION);

  return {
    originalAmount,
    taxableAmount: money(taxableAmount, currency),
    taxes,
    totalTax: money(totalTax, currency),
    roundingDifference: roundingDifferenceFrom(totalTax, taxes, currency),
    finalAmount: money(finalAmount, currency),
    ...(discount !== undefined ? { discount } : {}),
  };
}

// Max taxable such that taxable + round(taxable * R/100) <= gross
function solveInclusiveTaxable(
  gross: number,
  totalRatePercent: number,
): { taxableAmount: number; totalTax: number } {
  if (gross === 0) {
    return { taxableAmount: 0, totalTax: 0 };
  }

  const grossUnits = toMinorUnits(gross, PRECISION);
  let low = 0;
  let high = grossUnits;

  while (low < high) {
    const mid = Math.ceil((low + high + 1) / 2);
    const taxable = fromMinorUnits(mid, PRECISION);
    const tax = roundAmount((taxable * totalRatePercent) / 100, PRECISION);
    const final = roundAmount(taxable + tax, PRECISION);
    if (final <= gross) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  const taxableAmount = fromMinorUnits(low, PRECISION);
  // Extracted tax so taxable + totalTax equals entered inclusive gross
  const totalTax = roundAmount(gross - taxableAmount, PRECISION);
  return { taxableAmount, totalTax };
}

function extractRate(gstRatePercent: number, heads: readonly TaxHeadSpec[]): number {
  return gstRatePercent + cessRateFromHeads(heads);
}

function inclusiveOnGross(
  gross: number,
  gstRatePercent: number,
  heads: readonly TaxHeadSpec[],
  currency: string,
  originalAmount: Money,
  quantity = 1,
): IndiaGstLineAmountsResult {
  const fixedCess = fixedCessFromHeads(heads, quantity);
  if (fixedCess > gross) {
    throw new TaxEngineError('Inclusive line amount cannot be less than statutory fixed per-unit cess', {
      code: TaxEngineErrorCode.INVALID_INPUT,
      details: { gross, fixedCess },
    });
  }
  const adValoremGross = roundAmount(gross - fixedCess, PRECISION);
  const solved = solveInclusiveTaxable(
    adValoremGross,
    extractRate(gstRatePercent, heads),
  );
  const taxableAmount = solved.taxableAmount;
  const totalTax = roundAmount(gross - taxableAmount, PRECISION);
  const taxes = buildHeads(taxableAmount, heads, currency, quantity);
  return {
    originalAmount,
    taxableAmount: money(taxableAmount, currency),
    taxes,
    totalTax: money(totalTax, currency),
    roundingDifference: roundingDifferenceFrom(totalTax, taxes, currency),
    finalAmount: money(gross, currency),
  };
}

function zeroTaxResult(
  lineAmount: number,
  currency: string,
  pricingMode: PricingMode,
  discount?: AppliedDiscount,
  finalAmount?: number,
): IndiaGstLineAmountsResult {
  const amount = money(lineAmount, currency);
  const final =
    finalAmount !== undefined
      ? money(roundAmount(finalAmount, PRECISION), currency)
      : amount;
  return {
    originalAmount: amount,
    taxableAmount: amount,
    taxes: [],
    totalTax: money(0, currency),
    roundingDifference: money(0, currency),
    finalAmount: final,
    ...(discount !== undefined ? { discount } : {}),
  };
}

export function calculateIndiaGstLineAmounts(
  input: IndiaGstLineAmountsInput,
): IndiaGstLineAmountsResult {
  const currency = input.currency;
  const lineAmount = roundAmount(input.amount * input.quantity, PRECISION);
  const originalAmount = money(lineAmount, currency);
  const heads = input.heads;
  const R = input.totalRatePercent;

  // Empty heads → no tax lines (NIL/EXEMPT/NON_GST). TAXABLE@0 keeps zero-rate heads.
  if (heads.length === 0) {
    if (input.discount === undefined) {
      return zeroTaxResult(lineAmount, currency, input.pricingMode);
    }
  }

  if (input.discount === undefined) {
    if (heads.length === 0) {
      return zeroTaxResult(lineAmount, currency, input.pricingMode);
    }

    if (input.pricingMode === PricingMode.EXCLUSIVE) {
      return exclusiveOnTaxable(lineAmount, R, heads, currency, originalAmount, input.quantity);
    }

    return inclusiveOnGross(lineAmount, R, heads, currency, originalAmount, input.quantity);
  }

  const mode = resolveDiscountMode(input.discount.mode, input.configDiscountMode);

  if (mode === DiscountMode.BEFORE_TAX) {
    const fixedCess = fixedCessFromHeads(heads, input.quantity);
    let preTaxBase: number;
    if (
      input.pricingMode === PricingMode.INCLUSIVE &&
      heads.length > 0 &&
      (extractRate(R, heads) !== 0 || fixedCess > 0)
    ) {
      if (fixedCess > lineAmount) {
        throw new TaxEngineError('Inclusive line amount cannot be less than statutory fixed per-unit cess', {
          code: TaxEngineErrorCode.INVALID_INPUT,
          details: { gross: lineAmount, fixedCess },
        });
      }
      preTaxBase = solveInclusiveTaxable(
        roundAmount(lineAmount - fixedCess, PRECISION),
        extractRate(R, heads),
      ).taxableAmount;
    } else {
      preTaxBase = lineAmount;
    }

    const discountAmount = computeDiscountAmount(
      preTaxBase,
      input.discount,
      PRECISION,
      RoundingMode.HALF_UP,
    );
    const taxable = roundAmount(preTaxBase - discountAmount, PRECISION);
    const discount: AppliedDiscount = {
      type: input.discount.type,
      value: input.discount.value,
      mode,
      amount: money(discountAmount, currency),
    };

    if (heads.length === 0) {
      return zeroTaxResult(lineAmount, currency, input.pricingMode, discount, taxable);
    }

    return exclusiveOnTaxable(
      taxable,
      R,
      heads,
      currency,
      originalAmount,
      input.quantity,
      undefined,
      discount,
    );
  }

  // AFTER_TAX
  let taxed: IndiaGstLineAmountsResult;
  if (heads.length === 0) {
    taxed = zeroTaxResult(lineAmount, currency, input.pricingMode);
  } else if (input.pricingMode === PricingMode.INCLUSIVE) {
    taxed = inclusiveOnGross(lineAmount, R, heads, currency, originalAmount, input.quantity);
  } else {
    taxed = exclusiveOnTaxable(lineAmount, R, heads, currency, originalAmount, input.quantity);
  }

  const discountAmount = computeDiscountAmount(
    taxed.finalAmount.amount,
    input.discount,
    PRECISION,
    RoundingMode.HALF_UP,
  );
  const finalAmount = roundAmount(taxed.finalAmount.amount - discountAmount, PRECISION);

  return {
    ...taxed,
    finalAmount: money(finalAmount, currency),
    discount: {
      type: input.discount.type,
      value: input.discount.value,
      mode,
      amount: money(discountAmount, currency),
    },
  };
}

export function computeRoundingDifference(
  totalTax: Money,
  taxes: readonly CountryTaxLine[],
): Money {
  return roundingDifferenceFrom(totalTax.amount, taxes, totalTax.currency);
}
