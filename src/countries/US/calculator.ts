import { createHash } from 'node:crypto';
import { ChargeMode, LiabilityParty } from '../../core/country/types.js';
import { DiscountMode, DiscountType } from '../../discount/types.js';
import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import { PricingMode } from '../../models/pricing-mode.js';
import { money } from '../../money/operations.js';
import {
  resolveProductTaxabilityRule,
  resolveUsJurisdictions,
  validateRateBundle,
} from './jurisdiction.js';
import { evaluateUsExemption, evaluateUsScopeAndNexus } from './nexusAndExemption.js';
import { resolveUsSourcing } from './sourcing.js';
import {
  UsSalesChannel,
  UsShippingTaxabilityMode,
  UsTaxOperation,
  type UsDocumentLineItem,
  type UsDocumentLineOutcome,
  type UsJurisdictionRate,
  type UsJurisdictionTaxLine,
  type UsTaxDocumentInput,
  type UsTaxDocumentOutcome,
} from './types.js';

const RATE_SCALE = 100_000_000n; // 100% * 1,000,000 micros per percent

export function toUsdCents(amount: number): bigint {
  if (!Number.isFinite(amount)) {
    throw new TaxEngineError('USD monetary amount must be finite', {
      code: TaxEngineErrorCode.INVALID_AMOUNT,
      details: { amount },
    });
  }
  const str = amount.toFixed(6);
  const match = /^([+-]?)(\d+)\.(\d+)$/.exec(str);
  if (!match || !match[2] || !match[3]) {
    throw new TaxEngineError('Invalid USD amount', {
      code: TaxEngineErrorCode.INVALID_AMOUNT,
      details: { amount },
    });
  }
  const whole = BigInt(match[2]);
  const frac = match[3];
  const centsDigits = BigInt(frac.slice(0, 2));
  const nextDigit = Number(frac.charAt(2));
  let cents = whole * 100n + centsDigits;
  if (nextDigit >= 5) cents += 1n;
  return match[1] === '-' ? -cents : cents;
}

export function fromUsdCents(cents: bigint): number {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const num = Number(`${whole.toString()}.${frac.toString().padStart(2, '0')}`);
  return neg ? -num : num;
}

export function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const neg = numerator < 0n;
  const absNum = neg ? -numerator : numerator;
  const q = (absNum * 2n + denominator) / (2n * denominator);
  return neg ? -q : q;
}

export function allocateCentsByWeights(totalCents: bigint, weights: readonly bigint[]): bigint[] {
  if (weights.length === 0) return [];
  if (totalCents === 0n) return weights.map(() => 0n);

  const positiveWeights = weights.map((w) => (w > 0n ? w : 0n));
  const weightSum = positiveWeights.reduce((acc, w) => acc + w, 0n);
  if (weightSum <= 0n) return weights.map(() => 0n);

  const shares = positiveWeights.map((w) => (totalCents * w) / weightSum);
  const remainders = positiveWeights.map((w, index) => ({
    index,
    rem: (totalCents * w) % weightSum,
  }));
  const allocated = shares.reduce((acc, s) => acc + s, 0n);
  let diff = totalCents - allocated;

  remainders.sort((a, b) => (a.rem > b.rem ? -1 : a.rem < b.rem ? 1 : a.index - b.index));
  const step = diff >= 0n ? 1n : -1n;
  let absDiff = diff >= 0n ? diff : -diff;
  for (let i = 0; i < remainders.length && absDiff > 0n; i += 1) {
    const entry = remainders[i];
    if (entry && positiveWeights[entry.index]! > 0n) {
      shares[entry.index] = (shares[entry.index] ?? 0n) + step;
      absDiff -= 1n;
    }
  }
  return shares;
}

function rateToMicros(ratePercent: number): bigint {
  if (!Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100) {
    throw new TaxEngineError(`Invalid US tax rate percent: ${ratePercent}`, {
      code: TaxEngineErrorCode.INVALID_TAX_RATE,
      details: { ratePercent },
    });
  }
  return BigInt(Math.round(ratePercent * 1_000_000));
}

function isHolidayExempt(
  rate: UsJurisdictionRate,
  calculationDate: string,
  taxCode: string,
  unitPriceCents: bigint,
): boolean {
  if (!rate.holidayPeriods || rate.holidayPeriods.length === 0) return false;
  const code = taxCode.toUpperCase();
  for (const holiday of rate.holidayPeriods) {
    if (calculationDate < holiday.effectiveFrom || calculationDate > holiday.effectiveTo) {
      continue;
    }
    if (
      holiday.exemptTaxCodes &&
      holiday.exemptTaxCodes.length > 0 &&
      !holiday.exemptTaxCodes.map((c) => c.toUpperCase()).includes(code)
    ) {
      continue;
    }
    if (holiday.maxUnitPriceCents !== undefined && unitPriceCents > BigInt(holiday.maxUnitPriceCents)) {
      continue;
    }
    return true;
  }
  return false;
}

function computeSnapshotHash(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function computeLineDiscountCents(item: UsDocumentLineItem, grossCents: bigint): bigint {
  if (!item.discount || item.discount.value <= 0) return 0n;
  if (item.discount.type === DiscountType.PERCENTAGE) {
    const pct = Math.min(100, Math.max(0, item.discount.value));
    const disc = roundDivHalfUp(grossCents * BigInt(Math.round(pct * 10_000)), 1_000_000n);
    return disc > grossCents ? grossCents : disc;
  }
  const fixed = toUsdCents(item.discount.value);
  return fixed > grossCents ? grossCents : fixed < 0n ? 0n : fixed;
}

function validateInput(input: UsTaxDocumentInput): void {
  if (input.currency !== 'USD') {
    throw new TaxEngineError(`US tax calculator requires currency USD (received '${input.currency}')`, {
      code: TaxEngineErrorCode.INVALID_CURRENCY,
      details: { currency: input.currency },
    });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.calculationDate)) {
    throw new TaxEngineError(`calculationDate must be YYYY-MM-DD (received '${input.calculationDate}')`, {
      code: TaxEngineErrorCode.INVALID_DATE,
      details: { calculationDate: input.calculationDate },
    });
  }
  if (!input.items || input.items.length === 0) {
    throw new TaxEngineError('At least one line item is required for US tax calculation', {
      code: TaxEngineErrorCode.INVALID_INPUT,
      details: { field: 'items' },
    });
  }
}

export class UsTaxDocumentCalculator {
  calculateDocument(input: UsTaxDocumentInput): UsTaxDocumentOutcome {
    validateInput(input);
    const operation = input.operation ?? UsTaxOperation.QUOTE;

    if (
      (operation === UsTaxOperation.RETURN || operation === UsTaxOperation.REFUND) &&
      input.originalSnapshot
    ) {
      return this.calculateReturnFromSnapshot(input, input.originalSnapshot);
    }

    const channel = input.channel ?? UsSalesChannel.POS;
    const sourcing = resolveUsSourcing({
      originAddress: input.seller.originAddress,
      ...(input.buyer?.shippingAddress ? { destinationAddress: input.buyer.shippingAddress } : {}),
      ...(input.buyer?.billingAddress ? { billingAddress: input.buyer.billingAddress } : {}),
      channel,
      ...(input.seller.stateScopes ? { stateScopes: input.seller.stateScopes } : {}),
    });

    const nexus = evaluateUsScopeAndNexus({
      stateCode: sourcing.taxedStateCode,
      calculationDate: input.calculationDate,
      channel,
      ...(input.seller.stateScopes ? { stateScopes: input.seller.stateScopes } : {}),
      ...(input.seller.registrations ? { registrations: input.seller.registrations } : {}),
      ...(input.scopePolicy ? { scopePolicy: input.scopePolicy } : {}),
      ...(input.seller.isMarketplaceFacilitator !== undefined
        ? { isMarketplaceFacilitator: input.seller.isMarketplaceFacilitator }
        : {}),
    });

    const rateBundle = validateRateBundle(input.rateBundle, input.calculationDate, {
      ...(input.scopePolicy?.allowSampleRates !== undefined
        ? { allowSampleRates: input.scopePolicy.allowSampleRates }
        : {}),
      ...(input.scopePolicy?.requireVerifiedRateSource !== undefined
        ? { requireVerifiedRateSource: input.scopePolicy.requireVerifiedRateSource }
        : {}),
    });

    const jurisdictionRates = resolveUsJurisdictions({
      sourcing,
      calculationDate: input.calculationDate,
      rateBundle,
    });

    const exemption = evaluateUsExemption({
      ...(input.buyer?.exemptionCertificate ? { certificate: input.buyer.exemptionCertificate } : {}),
      stateCode: sourcing.taxedStateCode,
      calculationDate: input.calculationDate,
    });

    const stateScope = input.seller.stateScopes?.find(
      (s) => s.stateCode.trim().toUpperCase() === sourcing.taxedStateCode,
    );

    const docDiscountCents =
      input.documentDiscount && input.documentDiscount.amount > 0
        ? toUsdCents(input.documentDiscount.amount)
        : 0n;
    const docDiscountMode = input.documentDiscount?.mode ?? input.discountMode ?? DiscountMode.BEFORE_TAX;

    // 1. Precompute gross & line discounts
    const linePrep = input.items.map((item, idx) => {
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        throw new TaxEngineError(`Negative or invalid unitPrice on line ${idx}`, {
          code: TaxEngineErrorCode.INVALID_AMOUNT,
          details: { lineIndex: idx, unitPrice: item.unitPrice },
        });
      }
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new TaxEngineError(`Invalid quantity on line ${idx}`, {
          code: TaxEngineErrorCode.INVALID_INPUT,
          details: { lineIndex: idx, quantity: item.quantity },
        });
      }
      const unitCents = toUsdCents(item.unitPrice);
      const grossCents = roundDivHalfUp(
        unitCents * BigInt(Math.round(item.quantity * 10_000)),
        10_000n,
      );
      const lineDiscCents = computeLineDiscountCents(item, grossCents);
      const netAfterLineDiscCents = grossCents > lineDiscCents ? grossCents - lineDiscCents : 0n;
      return {
        item,
        idx,
        unitCents,
        grossCents,
        lineDiscCents,
        netAfterLineDiscCents,
      };
    });

    const totalNetAfterLineDisc = linePrep.reduce((s, l) => s + l.netAfterLineDiscCents, 0n);
    const cappedDocDiscCents =
      docDiscountCents > totalNetAfterLineDisc ? totalNetAfterLineDisc : docDiscountCents;
    const docDiscAllocations =
      cappedDocDiscCents > 0n
        ? allocateCentsByWeights(
            cappedDocDiscCents,
            linePrep.map((l) => l.netAfterLineDiscCents),
          )
        : linePrep.map(() => 0n);

    // 2. Calculate tax per line
    let subtotalCents = 0n;
    let totalExemptCents = 0n;
    let totalTaxCents = 0n;
    let totalOriginalCents = 0n;
    let totalDiscountCents = 0n;
    let taxableItemsBaseCents = 0n;
    let totalItemsNetCents = 0n;
    let mixedPricingModes = false;
    const firstPricingMode = input.items[0]?.pricingMode ?? PricingMode.EXCLUSIVE;

    const aggregatedJurisdictions = new Map<
      string,
      {
        rate: UsJurisdictionRate;
        taxableBaseCents: bigint;
        taxAmountCents: bigint;
        effectiveRatePercent: number;
      }
    >();

    const documentLines: UsDocumentLineOutcome[] = [];

    for (let i = 0; i < linePrep.length; i += 1) {
      const prep = linePrep[i]!;
      const item = prep.item;
      if (item.pricingMode !== firstPricingMode) {
        mixedPricingModes = true;
      }
      const docAllocDisc = docDiscAllocations[i] ?? 0n;
      const lineTotalDisc = prep.lineDiscCents + docAllocDisc;
      totalOriginalCents += prep.grossCents;
      totalDiscountCents += lineTotalDisc;

      const effectiveNetCents =
        docDiscountMode === DiscountMode.BEFORE_TAX
          ? prep.netAfterLineDiscCents > docAllocDisc
            ? prep.netAfterLineDiscCents - docAllocDisc
            : 0n
          : prep.netAfterLineDiscCents;

      const taxCode = String(item.taxCode ?? 'GENERAL').trim().toUpperCase();
      const productRule = resolveProductTaxabilityRule({
        rateBundle,
        stateCode: sourcing.taxedStateCode,
        taxCode,
        calculationDate: input.calculationDate,
      });

      const certAppliesToItem =
        exemption.applied &&
        (!input.buyer?.exemptionCertificate?.exemptProductTaxCodes ||
          input.buyer.exemptionCertificate.exemptProductTaxCodes.length === 0 ||
          input.buyer.exemptionCertificate.exemptProductTaxCodes
            .map((c) => c.toUpperCase())
            .includes(taxCode));

      let lineTaxability: UsDocumentLineOutcome['taxability'] = 'TAXABLE';
      let taxabilityReason = 'Standard taxable item';
      let itemTaxable = true;

      if (!nexus.taxCollectionRequired) {
        itemTaxable = false;
        lineTaxability = 'NON_TAXABLE';
        taxabilityReason = nexus.reason;
      } else if (certAppliesToItem) {
        itemTaxable = false;
        lineTaxability = 'EXEMPT';
        taxabilityReason = `Customer exemption certificate (${exemption.reason ?? 'EXEMPT'})`;
      } else if (item.isExempt) {
        itemTaxable = false;
        lineTaxability = 'EXEMPT';
        taxabilityReason = item.exemptionReason ?? 'Line item marked exempt';
      } else if (item.isTaxable === false) {
        itemTaxable = false;
        lineTaxability = 'NON_TAXABLE';
        taxabilityReason = 'Product marked non-taxable';
      } else if (productRule && !productRule.isTaxable) {
        itemTaxable = false;
        lineTaxability = 'NON_TAXABLE';
        taxabilityReason = productRule.reason ?? `Non-taxable tax code ${taxCode} in ${sourcing.taxedStateCode}`;
      } else if (
        productRule?.exemptThresholdCents !== undefined &&
        prep.unitCents <= BigInt(productRule.exemptThresholdCents)
      ) {
        itemTaxable = false;
        lineTaxability = 'EXEMPT';
        taxabilityReason = productRule.reason ?? `Below statutory exempt threshold for ${taxCode}`;
      }

      // Compute effective jurisdiction rates for this line (accounting for holiday/reduced rate)
      const activeJurisdictions = itemTaxable
        ? jurisdictionRates.map((jr) => {
            const holidayZero = isHolidayExempt(
              jr,
              input.calculationDate,
              taxCode,
              prep.unitCents,
            );
            let effectiveRate = holidayZero ? 0 : jr.ratePercent;
            if (!holidayZero && productRule?.overrideRatePercent !== undefined && jr.jurisdictionLevel === 'STATE') {
              effectiveRate = productRule.overrideRatePercent;
            } else if (!holidayZero && productRule?.reducedRatePercent !== undefined && jr.jurisdictionLevel === 'STATE') {
              effectiveRate = productRule.reducedRatePercent;
            }
            return {
              rateObj: jr,
              effectiveRatePercent: effectiveRate,
              rateMicros: rateToMicros(effectiveRate),
            };
          })
        : [];

      const combinedRateMicros = activeJurisdictions.reduce((s, j) => s + j.rateMicros, 0n);
      const combinedRatePercent = Number(combinedRateMicros) / 1_000_000;

      let lineTaxableCents = 0n;
      let lineExemptCents = 0n;
      let lineTaxCents = 0n;

      if (!itemTaxable || combinedRateMicros === 0n) {
        if (item.pricingMode === PricingMode.INCLUSIVE) {
          lineTaxableCents = 0n;
          lineExemptCents = effectiveNetCents;
          subtotalCents += effectiveNetCents;
        } else {
          lineTaxableCents = 0n;
          lineExemptCents = effectiveNetCents;
          subtotalCents += effectiveNetCents;
        }
        totalExemptCents += lineExemptCents;
        totalItemsNetCents += effectiveNetCents;
      } else if (item.pricingMode === PricingMode.INCLUSIVE) {
        lineTaxableCents = roundDivHalfUp(
          effectiveNetCents * RATE_SCALE,
          RATE_SCALE + combinedRateMicros,
        );
        if (
          productRule?.capTaxableAmountCents !== undefined &&
          lineTaxableCents > BigInt(productRule.capTaxableAmountCents)
        ) {
          const capped = BigInt(productRule.capTaxableAmountCents);
          lineExemptCents = lineTaxableCents - capped;
          lineTaxableCents = capped;
          lineTaxability = 'PARTIALLY_EXEMPT';
          lineTaxCents = roundDivHalfUp(lineTaxableCents * combinedRateMicros, RATE_SCALE);
        } else {
          lineTaxCents = effectiveNetCents - lineTaxableCents;
        }
        subtotalCents += lineTaxableCents + lineExemptCents;
        taxableItemsBaseCents += lineTaxableCents;
        totalItemsNetCents += lineTaxableCents + lineExemptCents;
        totalExemptCents += lineExemptCents;
      } else {
        lineTaxableCents = effectiveNetCents;
        if (
          productRule?.capTaxableAmountCents !== undefined &&
          lineTaxableCents > BigInt(productRule.capTaxableAmountCents)
        ) {
          const capped = BigInt(productRule.capTaxableAmountCents);
          lineExemptCents = lineTaxableCents - capped;
          lineTaxableCents = capped;
          lineTaxability = 'PARTIALLY_EXEMPT';
        }
        lineTaxCents = roundDivHalfUp(lineTaxableCents * combinedRateMicros, RATE_SCALE);
        subtotalCents += lineTaxableCents + lineExemptCents;
        taxableItemsBaseCents += lineTaxableCents;
        totalItemsNetCents += lineTaxableCents + lineExemptCents;
        totalExemptCents += lineExemptCents;
      }

      const jurTaxShares = allocateCentsByWeights(
        lineTaxCents,
        activeJurisdictions.map((j) => j.rateMicros),
      );

      const lineJurisdictions: UsJurisdictionTaxLine[] = [];
      for (let jIdx = 0; jIdx < activeJurisdictions.length; jIdx += 1) {
        const aj = activeJurisdictions[jIdx]!;
        const jTaxCents = jurTaxShares[jIdx] ?? 0n;
        if (aj.rateMicros === 0n && jTaxCents === 0n) continue;

        const key = `${aj.rateObj.jurisdictionCode}:${aj.effectiveRatePercent}`;
        const prev = aggregatedJurisdictions.get(key);
        if (prev) {
          prev.taxableBaseCents += lineTaxableCents;
          prev.taxAmountCents += jTaxCents;
        } else {
          aggregatedJurisdictions.set(key, {
            rate: aj.rateObj,
            taxableBaseCents: lineTaxableCents,
            taxAmountCents: jTaxCents,
            effectiveRatePercent: aj.effectiveRatePercent,
          });
        }

        lineJurisdictions.push({
          jurisdictionCode: aj.rateObj.jurisdictionCode,
          jurisdictionName: aj.rateObj.jurisdictionName,
          jurisdictionLevel: aj.rateObj.jurisdictionLevel,
          stateCode: aj.rateObj.stateCode,
          ...(aj.rateObj.countyName ? { countyName: aj.rateObj.countyName } : {}),
          ...(aj.rateObj.cityName ? { cityName: aj.rateObj.cityName } : {}),
          ...(aj.rateObj.districtName ? { districtName: aj.rateObj.districtName } : {}),
          ratePercent: aj.effectiveRatePercent,
          taxableBase: money(fromUsdCents(lineTaxableCents), 'USD'),
          taxAmount: money(fromUsdCents(jTaxCents), 'USD'),
          sourcingRule: sourcing.rule,
          sourcingReason: sourcing.reason,
          sourceId: aj.rateObj.sourceId,
          sourceVersion: aj.rateObj.sourceVersion,
          effectiveFrom: aj.rateObj.effectiveFrom,
        });
      }

      totalTaxCents += lineTaxCents;
      const lineAfterTaxDisc =
        docDiscountMode === DiscountMode.AFTER_TAX ? docAllocDisc : 0n;
      const lineGrossBeforeAfterTaxDisc = lineTaxableCents + lineExemptCents + lineTaxCents;
      const lineFinalCents =
        lineGrossBeforeAfterTaxDisc > lineAfterTaxDisc
          ? lineGrossBeforeAfterTaxDisc - lineAfterTaxDisc
          : 0n;

      documentLines.push({
        lineIndex: i,
        ...(item.lineId ? { lineId: item.lineId } : {}),
        ...(item.productId ? { productId: item.productId } : {}),
        itemType: item.itemType,
        taxCode,
        taxability: lineTaxability,
        taxabilityReason,
        quantity: item.quantity,
        grossAmount: money(fromUsdCents(prep.grossCents), 'USD'),
        discountAmount: money(fromUsdCents(lineTotalDisc), 'USD'),
        taxableAmount: money(fromUsdCents(lineTaxableCents), 'USD'),
        exemptAmount: money(fromUsdCents(lineExemptCents), 'USD'),
        totalTax: money(fromUsdCents(lineTaxCents), 'USD'),
        finalAmount: money(fromUsdCents(lineFinalCents), 'USD'),
        effectiveRatePercent: combinedRatePercent,
        jurisdictions: lineJurisdictions,
      });
    }

    // 3. Shipping & Handling taxation
    const rawShippingCents = input.shipping && input.shipping.amount > 0
      ? toUsdCents(input.shipping.amount)
      : 0n;
    const shippingDiscCents = input.shipping?.discountAmount && input.shipping.discountAmount > 0
      ? toUsdCents(input.shipping.discountAmount)
      : 0n;
    const netShippingCents = rawShippingCents > shippingDiscCents ? rawShippingCents - shippingDiscCents : 0n;

    const shippingMode: UsShippingTaxabilityMode =
      stateScope?.shippingTaxabilityMode ??
      (stateScope?.shippingTaxable === true
        ? UsShippingTaxabilityMode.ALWAYS
        : UsShippingTaxabilityMode.NEVER);

    let taxableShippingCents = 0n;
    let exemptShippingCents = netShippingCents;
    let shippingTaxCents = 0n;
    const shippingJurisdictions: UsJurisdictionTaxLine[] = [];

    if (netShippingCents > 0n) {
      const shippingRates = jurisdictionRates.map((jr) => ({
        rateObj: jr,
        rateMicros: rateToMicros(jr.ratePercent),
      }));
      const combinedShipRateMicros = shippingRates.reduce((s, r) => s + r.rateMicros, 0n);

      let eligibleShipCents = 0n;
      if (nexus.taxCollectionRequired && !exemption.applied) {
        if (shippingMode === UsShippingTaxabilityMode.ALWAYS) {
          eligibleShipCents = netShippingCents;
        } else if (shippingMode === UsShippingTaxabilityMode.FOLLOW_ITEMS && totalItemsNetCents > 0n) {
          eligibleShipCents = roundDivHalfUp(
            netShippingCents * taxableItemsBaseCents,
            totalItemsNetCents,
          );
        }
      }

      if (eligibleShipCents > 0n && combinedShipRateMicros > 0n) {
        if (input.shipping?.isTaxInclusive) {
          taxableShippingCents = roundDivHalfUp(
            eligibleShipCents * RATE_SCALE,
            RATE_SCALE + combinedShipRateMicros,
          );
          shippingTaxCents = eligibleShipCents - taxableShippingCents;
          exemptShippingCents = netShippingCents - eligibleShipCents;
        } else {
          taxableShippingCents = eligibleShipCents;
          shippingTaxCents = roundDivHalfUp(
            taxableShippingCents * combinedShipRateMicros,
            RATE_SCALE,
          );
          exemptShippingCents = netShippingCents - taxableShippingCents;
        }

        const shipShares = allocateCentsByWeights(
          shippingTaxCents,
          shippingRates.map((r) => r.rateMicros),
        );
        for (let sIdx = 0; sIdx < shippingRates.length; sIdx += 1) {
          const sr = shippingRates[sIdx]!;
          const sTax = shipShares[sIdx] ?? 0n;
          if (sr.rateMicros === 0n && sTax === 0n) continue;
          const key = `${sr.rateObj.jurisdictionCode}:${sr.rateObj.ratePercent}`;
          const prev = aggregatedJurisdictions.get(key);
          if (prev) {
            prev.taxableBaseCents += taxableShippingCents;
            prev.taxAmountCents += sTax;
          } else {
            aggregatedJurisdictions.set(key, {
              rate: sr.rateObj,
              taxableBaseCents: taxableShippingCents,
              taxAmountCents: sTax,
              effectiveRatePercent: sr.rateObj.ratePercent,
            });
          }

          shippingJurisdictions.push({
            jurisdictionCode: sr.rateObj.jurisdictionCode,
            jurisdictionName: sr.rateObj.jurisdictionName,
            jurisdictionLevel: sr.rateObj.jurisdictionLevel,
            stateCode: sr.rateObj.stateCode,
            ...(sr.rateObj.countyName ? { countyName: sr.rateObj.countyName } : {}),
            ...(sr.rateObj.cityName ? { cityName: sr.rateObj.cityName } : {}),
            ...(sr.rateObj.districtName ? { districtName: sr.rateObj.districtName } : {}),
            ratePercent: sr.rateObj.ratePercent,
            taxableBase: money(fromUsdCents(taxableShippingCents), 'USD'),
            taxAmount: money(fromUsdCents(sTax), 'USD'),
            sourcingRule: sourcing.rule,
            sourcingReason: sourcing.reason,
            sourceId: sr.rateObj.sourceId,
            sourceVersion: sr.rateObj.sourceVersion,
            effectiveFrom: sr.rateObj.effectiveFrom,
          });
        }
      }
      subtotalCents += taxableShippingCents + exemptShippingCents;
      totalExemptCents += exemptShippingCents;
      totalTaxCents += shippingTaxCents;
    }

    const docAfterTaxDisc =
      docDiscountMode === DiscountMode.AFTER_TAX ? cappedDocDiscCents : 0n;
    const grandBeforeAfterTaxDisc = subtotalCents + totalTaxCents;
    const finalAmountCents =
      grandBeforeAfterTaxDisc > docAfterTaxDisc
        ? grandBeforeAfterTaxDisc - docAfterTaxDisc
        : 0n;

    const totalTaxableCents = taxableItemsBaseCents + taxableShippingCents;

    const jurisdictionsOut: UsJurisdictionTaxLine[] = [...aggregatedJurisdictions.values()].map(
      (entry) => ({
        jurisdictionCode: entry.rate.jurisdictionCode,
        jurisdictionName: entry.rate.jurisdictionName,
        jurisdictionLevel: entry.rate.jurisdictionLevel,
        stateCode: entry.rate.stateCode,
        ...(entry.rate.countyName ? { countyName: entry.rate.countyName } : {}),
        ...(entry.rate.cityName ? { cityName: entry.rate.cityName } : {}),
        ...(entry.rate.districtName ? { districtName: entry.rate.districtName } : {}),
        ratePercent: entry.effectiveRatePercent,
        taxableBase: money(fromUsdCents(entry.taxableBaseCents), 'USD'),
        taxAmount: money(fromUsdCents(entry.taxAmountCents), 'USD'),
        sourcingRule: sourcing.rule,
        sourcingReason: sourcing.reason,
        sourceId: entry.rate.sourceId,
        sourceVersion: entry.rate.sourceVersion,
        effectiveFrom: entry.rate.effectiveFrom,
      }),
    );

    const overallTaxability =
      totalTaxCents > 0n
        ? totalExemptCents > 0n
          ? 'PARTIALLY_EXEMPT'
          : 'TAXABLE'
        : exemption.applied
          ? 'EXEMPT'
          : 'NON_TAXABLE';

    const liabilityParty =
      nexus.liabilityParty === 'NONE'
        ? LiabilityParty.NONE
        : nexus.liabilityParty === 'MARKETPLACE'
          ? LiabilityParty.SELLER
          : LiabilityParty.SELLER;

    const coreBody = {
      operation,
      country: 'US' as const,
      taxability: overallTaxability,
      chargeMode: ChargeMode.FORWARD_CHARGE,
      liabilityParty,
      currency: 'USD' as const,
      pricingMode: mixedPricingModes ? ('MIXED' as const) : firstPricingMode,
      calculationDate: input.calculationDate,
      sourcing,
      nexus,
      exemption,
      rateSource: {
        sourceId: rateBundle.sourceId,
        sourceVersion: rateBundle.sourceVersion,
        effectiveFrom: rateBundle.effectiveFrom,
        ...(rateBundle.expiresAt ? { expiresAt: rateBundle.expiresAt } : {}),
        isSample: Boolean(rateBundle.isSample),
      },
      jurisdictions: jurisdictionsOut,
      documentLines,
      shippingTax: {
        shippingAmount: money(fromUsdCents(netShippingCents), 'USD'),
        taxableShippingAmount: money(fromUsdCents(taxableShippingCents), 'USD'),
        exemptShippingAmount: money(fromUsdCents(exemptShippingCents), 'USD'),
        totalTax: money(fromUsdCents(shippingTaxCents), 'USD'),
        taxabilityMode: shippingMode,
        jurisdictions: shippingJurisdictions,
      },
      originalAmount: money(fromUsdCents(totalOriginalCents + rawShippingCents), 'USD'),
      subtotal: money(fromUsdCents(subtotalCents), 'USD'),
      taxableAmount: money(fromUsdCents(totalTaxableCents), 'USD'),
      exemptAmount: money(fromUsdCents(totalExemptCents), 'USD'),
      totalDiscount: money(fromUsdCents(totalDiscountCents), 'USD'),
      taxes: jurisdictionsOut.map((j) => ({
        type: `US_${j.jurisdictionLevel}`,
        rate: j.ratePercent,
        taxableBase: j.taxableBase,
        amount: j.taxAmount,
        name: j.jurisdictionName,
      })),
      totalTax: money(fromUsdCents(totalTaxCents), 'USD'),
      roundingDifference: money(0, 'USD'),
      finalAmount: money(fromUsdCents(finalAmountCents), 'USD'),
      details: {
        sourcingRule: sourcing.rule,
        taxedStateCode: sourcing.taxedStateCode,
        rateSourceId: rateBundle.sourceId,
        rateSourceVersion: rateBundle.sourceVersion,
        nexusLiabilityParty: nexus.liabilityParty,
      },
    };

    return {
      ...coreBody,
      snapshotHash: computeSnapshotHash(coreBody),
    };
  }

  private calculateReturnFromSnapshot(
    input: UsTaxDocumentInput,
    original: UsTaxDocumentOutcome,
  ): UsTaxDocumentOutcome {
    const operation = input.operation ?? UsTaxOperation.RETURN;
    const origLines = original.documentLines ?? [];
    const returnLines: UsDocumentLineOutcome[] = [];
    const jurisdictionTotals = new Map<string, { base: UsJurisdictionTaxLine; taxableCents: bigint; taxCents: bigint }>();

    let subtotalCents = 0n;
    let taxableCents = 0n;
    let exemptCents = 0n;
    let totalTaxCents = 0n;
    let totalOriginalCents = 0n;
    let totalDiscountCents = 0n;

    for (let i = 0; i < input.items.length; i += 1) {
      const reqItem = input.items[i]!;
      const origLine =
        origLines.find((l) => reqItem.lineId && l.lineId === reqItem.lineId) ??
        origLines.find((l) => reqItem.productId && l.productId === reqItem.productId) ??
        origLines[i];

      if (!origLine) {
        throw new TaxEngineError(`Original line not found in tax snapshot for return line ${i}`, {
          code: TaxEngineErrorCode.INVALID_INPUT,
          details: { lineIndex: i },
        });
      }

      const origQty = origLine.quantity > 0 ? origLine.quantity : 1;
      const retQty = Math.min(origQty, Math.max(0, reqItem.quantity));
      const qtyNum = BigInt(Math.round(retQty * 10_000));
      const qtyDen = BigInt(Math.round(origQty * 10_000));

      const lineGross = roundDivHalfUp(toUsdCents(origLine.grossAmount.amount) * qtyNum, qtyDen);
      const lineDisc = roundDivHalfUp(toUsdCents(origLine.discountAmount.amount) * qtyNum, qtyDen);
      const lineTaxable = roundDivHalfUp(toUsdCents(origLine.taxableAmount.amount) * qtyNum, qtyDen);
      const lineExempt = roundDivHalfUp(toUsdCents(origLine.exemptAmount.amount) * qtyNum, qtyDen);
      const lineTax = roundDivHalfUp(toUsdCents(origLine.totalTax.amount) * qtyNum, qtyDen);

      const jurWeights = origLine.jurisdictions.map((j) => toUsdCents(j.taxAmount.amount));
      const jurShares = allocateCentsByWeights(lineTax, jurWeights);

      const retJurisdictions: UsJurisdictionTaxLine[] = origLine.jurisdictions.map((j, jIdx) => {
        const shareTax = jurShares[jIdx] ?? 0n;
        const shareBase = lineTaxable;
        const key = `${j.jurisdictionCode}:${j.ratePercent}`;
        const prev = jurisdictionTotals.get(key);
        if (prev) {
          prev.taxableCents += shareBase;
          prev.taxCents += shareTax;
        } else {
          jurisdictionTotals.set(key, { base: j, taxableCents: shareBase, taxCents: shareTax });
        }
        return {
          ...j,
          taxableBase: money(fromUsdCents(shareBase), 'USD'),
          taxAmount: money(fromUsdCents(shareTax), 'USD'),
        };
      });

      subtotalCents += lineTaxable + lineExempt;
      taxableCents += lineTaxable;
      exemptCents += lineExempt;
      totalTaxCents += lineTax;
      totalOriginalCents += lineGross;
      totalDiscountCents += lineDisc;

      returnLines.push({
        ...origLine,
        lineIndex: i,
        quantity: retQty,
        grossAmount: money(fromUsdCents(lineGross), 'USD'),
        discountAmount: money(fromUsdCents(lineDisc), 'USD'),
        taxableAmount: money(fromUsdCents(lineTaxable), 'USD'),
        exemptAmount: money(fromUsdCents(lineExempt), 'USD'),
        totalTax: money(fromUsdCents(lineTax), 'USD'),
        finalAmount: money(fromUsdCents(lineTaxable + lineExempt + lineTax), 'USD'),
        jurisdictions: retJurisdictions,
      });
    }

    // Shipping reversal if requested
    let shipAmountCents = 0n;
    let shipTaxableCents = 0n;
    let shipExemptCents = 0n;
    let shipTaxCents = 0n;
    const shipJurisdictions: UsJurisdictionTaxLine[] = [];

    if (input.shipping && input.shipping.amount > 0 && original.shippingTax.shippingAmount.amount > 0) {
      const origShipCents = toUsdCents(original.shippingTax.shippingAmount.amount);
      const reqShipCents = toUsdCents(input.shipping.amount);
      const cappedShip = reqShipCents > origShipCents ? origShipCents : reqShipCents;
      shipAmountCents = cappedShip;
      shipTaxableCents = roundDivHalfUp(
        toUsdCents(original.shippingTax.taxableShippingAmount.amount) * cappedShip,
        origShipCents,
      );
      shipExemptCents = cappedShip - shipTaxableCents;
      shipTaxCents = roundDivHalfUp(
        toUsdCents(original.shippingTax.totalTax.amount) * cappedShip,
        origShipCents,
      );

      const sWeights = original.shippingTax.jurisdictions.map((j) => toUsdCents(j.taxAmount.amount));
      const sShares = allocateCentsByWeights(shipTaxCents, sWeights);
      original.shippingTax.jurisdictions.forEach((j, jIdx) => {
        const sTax = sShares[jIdx] ?? 0n;
        const key = `${j.jurisdictionCode}:${j.ratePercent}`;
        const prev = jurisdictionTotals.get(key);
        if (prev) {
          prev.taxableCents += shipTaxableCents;
          prev.taxCents += sTax;
        } else {
          jurisdictionTotals.set(key, { base: j, taxableCents: shipTaxableCents, taxCents: sTax });
        }
        shipJurisdictions.push({
          ...j,
          taxableBase: money(fromUsdCents(shipTaxableCents), 'USD'),
          taxAmount: money(fromUsdCents(sTax), 'USD'),
        });
      });

      subtotalCents += shipTaxableCents + shipExemptCents;
      taxableCents += shipTaxableCents;
      exemptCents += shipExemptCents;
      totalTaxCents += shipTaxCents;
    }

    const jurisdictionsOut: UsJurisdictionTaxLine[] = [...jurisdictionTotals.values()].map((entry) => ({
      ...entry.base,
      taxableBase: money(fromUsdCents(entry.taxableCents), 'USD'),
      taxAmount: money(fromUsdCents(entry.taxCents), 'USD'),
    }));

    const coreBody = {
      operation,
      country: 'US' as const,
      taxability: original.taxability,
      chargeMode: original.chargeMode,
      liabilityParty: original.liabilityParty,
      currency: 'USD' as const,
      pricingMode: original.pricingMode,
      calculationDate: original.calculationDate,
      sourcing: original.sourcing,
      nexus: original.nexus,
      exemption: original.exemption,
      rateSource: original.rateSource,
      jurisdictions: jurisdictionsOut,
      documentLines: returnLines,
      shippingTax: {
        shippingAmount: money(fromUsdCents(shipAmountCents), 'USD'),
        taxableShippingAmount: money(fromUsdCents(shipTaxableCents), 'USD'),
        exemptShippingAmount: money(fromUsdCents(shipExemptCents), 'USD'),
        totalTax: money(fromUsdCents(shipTaxCents), 'USD'),
        taxabilityMode: original.shippingTax.taxabilityMode,
        jurisdictions: shipJurisdictions,
      },
      originalAmount: money(fromUsdCents(totalOriginalCents + shipAmountCents), 'USD'),
      subtotal: money(fromUsdCents(subtotalCents), 'USD'),
      taxableAmount: money(fromUsdCents(taxableCents), 'USD'),
      exemptAmount: money(fromUsdCents(exemptCents), 'USD'),
      totalDiscount: money(fromUsdCents(totalDiscountCents), 'USD'),
      taxes: jurisdictionsOut.map((j) => ({
        type: `US_${j.jurisdictionLevel}`,
        rate: j.ratePercent,
        taxableBase: j.taxableBase,
        amount: j.taxAmount,
        name: j.jurisdictionName,
      })),
      totalTax: money(fromUsdCents(totalTaxCents), 'USD'),
      roundingDifference: money(0, 'USD'),
      finalAmount: money(fromUsdCents(subtotalCents + totalTaxCents), 'USD'),
      details: {
        ...original.details,
        reversedFromSnapshotHash: original.snapshotHash,
      },
    };

    return {
      ...coreBody,
      snapshotHash: computeSnapshotHash(coreBody),
    };
  }
}
