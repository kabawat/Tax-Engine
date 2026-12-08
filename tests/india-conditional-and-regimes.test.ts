import { describe, expect, it } from 'vitest';
import {
  ChargeMode,
  IndiaCustomerType,
  IndiaTaxHead,
  IndiaTaxability,
  IndiaTaxpayerType,
  LiabilityParty,
  PricingMode,
  Tax,
  TaxEngineErrorCode,
} from '../src/index.js';
import { applyConditionalIndiaTaxRules, INDIA_FULL_SCHEDULE_INDEX, resolveScheduleEntry } from '../src/in/schedule.js';

const engine = new Tax('IN', { stateCodeSource: 'GSTIN' });
const MH_SELLER = '27AABCU9603R1ZN';
const MH_BUYER = '27AABCU9603R1ZN';

describe('India special taxpayer & zero-rated regimes', () => {
  it('COMPOSITION seller collects 0 GST (Bill of Supply) even for taxable HSN', () => {
    const res = engine.calculate({
      seller: { gstin: MH_SELLER, taxpayerType: IndiaTaxpayerType.COMPOSITION },
      buyer: { gstin: MH_BUYER, customerType: IndiaCustomerType.B2B },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(res.totalTax.amount).toBe(0);
    expect(res.finalAmount.amount).toBe(1000);
    expect(res.taxes).toEqual([]);
    expect(res.liabilityParty).toBe(LiabilityParty.NONE);
  });

  it('REGULAR seller charges normal GST when buyer is COMPOSITION', () => {
    const res = engine.calculate({
      seller: { gstin: MH_SELLER, taxpayerType: IndiaTaxpayerType.REGULAR },
      buyer: { gstin: MH_BUYER, taxpayerType: IndiaTaxpayerType.COMPOSITION, customerType: IndiaCustomerType.B2B },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(res.totalTax.amount).toBe(180);
    expect(res.finalAmount.amount).toBe(1180);
    expect(res.taxes.map((t) => t.type)).toEqual([IndiaTaxHead.CGST, IndiaTaxHead.SGST]);
  });

  it('SEZ intra-state under LUT charges 0 GST with ZERO_RATED taxability', () => {
    const res = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER, customerType: IndiaCustomerType.SEZ },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(res.taxability).toBe(IndiaTaxability.ZERO_RATED);
    expect(res.totalTax.amount).toBe(0);
    expect(res.taxes).toEqual([]);
  });

  it('SEZ intra-state withPaymentOfTax=true charges IGST (never CGST+SGST)', () => {
    const res = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER, customerType: IndiaCustomerType.SEZ },
      calculationDate: '2026-04-01',
      withPaymentOfTax: true,
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(res.taxability).toBe(IndiaTaxability.ZERO_RATED);
    expect(res.totalTax.amount).toBe(180);
    expect(res.taxes).toHaveLength(1);
    expect(res.taxes[0]?.type).toBe(IndiaTaxHead.IGST);
  });

  it('EXPORT under LUT is ZERO_RATED at 0 tax and EXPORT withPaymentOfTax charges IGST', () => {
    const lut = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { customerType: IndiaCustomerType.EXPORT },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 2000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(lut.taxability).toBe(IndiaTaxability.ZERO_RATED);
    expect(lut.totalTax.amount).toBe(0);

    const paid = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { customerType: IndiaCustomerType.EXPORT },
      calculationDate: '2026-04-01',
      withPaymentOfTax: true,
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 2000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(paid.taxability).toBe(IndiaTaxability.ZERO_RATED);
    expect(paid.totalTax.amount).toBe(360);
    expect(paid.taxes[0]?.type).toBe(IndiaTaxHead.IGST);
  });
});

describe('India conditional tax rules and cess overrides', () => {
  it('resolves footwear HSN 6403 at 5% up to Rs 2500 and 18% above Rs 2500', () => {
    const budgetShoe = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '6403',
        amount: { amount: 2000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(budgetShoe.totalTax.amount).toBe(100);

    const premiumShoe = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '6403',
        amount: { amount: 4000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(premiumShoe.totalTax.amount).toBe(720);
  });

  it('resolves pre-packaged vs loose/over-25kg food staples dynamically', () => {
    const base = resolveScheduleEntry('1001', 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX)!;
    const prePackaged5kg = applyConditionalIndiaTaxRules({
      resolved: base,
      calculationDate: '2026-04-01',
      attributes: { isPrePackaged: true, unitWeightGrams: 5000 },
    });
    expect(prePackaged5kg.ratePercent).toBe(5);
    expect(prePackaged5kg.taxability).toBe(IndiaTaxability.TAXABLE);

    const bulk30kg = applyConditionalIndiaTaxRules({
      resolved: base,
      calculationDate: '2026-04-01',
      attributes: { isPrePackaged: true, unitWeightGrams: 30000 },
    });
    expect(bulk30kg.ratePercent).toBe(0);
    expect(bulk30kg.taxability).toBe(IndiaTaxability.EXEMPT);

    const loose = applyConditionalIndiaTaxRules({
      resolved: base,
      calculationDate: '2026-04-01',
      attributes: { isPrePackaged: false },
    });
    expect(loose.ratePercent).toBe(0);
    expect(loose.taxability).toBe(IndiaTaxability.EXEMPT);
  });

  it('resolves HSN 3926 general heading at 18% and sub-item classifications dynamically', () => {
    const generalPlastic = resolveScheduleEntry('3926', 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX)!;
    expect(generalPlastic.ratePercent).toBe(18);
    expect(generalPlastic.taxability).toBe(IndiaTaxability.TAXABLE);
    expect(generalPlastic.description).toContain('OTHER ARTICLES OF PLASTICS');

    const feedingBottle2026 = applyConditionalIndiaTaxRules({
      resolved: generalPlastic,
      calculationDate: '2026-04-01',
      attributes: { classification: 'FEEDING_BOTTLES' },
    });
    expect(feedingBottle2026.ratePercent).toBe(5);
    expect(feedingBottle2026.taxability).toBe(IndiaTaxability.TAXABLE);

    const feedingBottleHistorical = applyConditionalIndiaTaxRules({
      resolved: resolveScheduleEntry('3926', 'HSN', '2024-04-01', INDIA_FULL_SCHEDULE_INDEX)!,
      calculationDate: '2024-04-01',
      attributes: { classification: 'FEEDING_BOTTLES' },
    });
    expect(feedingBottleHistorical.ratePercent).toBe(12);

    const plasticBangles = applyConditionalIndiaTaxRules({
      resolved: generalPlastic,
      calculationDate: '2026-04-01',
      attributes: { classification: 'PLASTIC_BANGLES' },
    });
    expect(plasticBangles.ratePercent).toBe(0);
    expect(plasticBangles.taxability).toBe(IndiaTaxability.EXEMPT);
  });

  it('resolves corrected 4-digit headings and exception classifications (7006, 8213, 8504, 8506, 8534, 8536, 9620)', () => {
    for (const code of ['6504', '7006', '7020', '7317', '8213', '8445', '8446', '8504', '8506', '8534', '8536', '8908', '9004', '9206', '9604', '9620']) {
      const entry = resolveScheduleEntry(code, 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX);
      expect(entry, `HSN ${code}`).toBeDefined();
      expect(entry!.ratePercent, `HSN ${code} rate`).toBe(18);
      expect(entry!.taxability, `HSN ${code} taxability`).toBe(IndiaTaxability.TAXABLE);
    }

    const cork = resolveScheduleEntry('4502', 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX)!;
    expect(cork.ratePercent).toBe(5);

    const aircraft = resolveScheduleEntry('8802', 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX)!;
    expect(aircraft.ratePercent).toBe(5);
    expect(applyConditionalIndiaTaxRules({
      resolved: aircraft,
      calculationDate: '2026-04-01',
      attributes: { classification: 'PERSONAL_USE_AIRCRAFT' },
    }).ratePercent).toBe(40);

    const evCharger = applyConditionalIndiaTaxRules({
      resolved: resolveScheduleEntry('8504', 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX)!,
      calculationDate: '2026-04-01',
      attributes: { classification: 'EV_CHARGER' },
    });
    expect(evCharger.ratePercent).toBe(5);
  });

  it('supports item cessRatePercent alongside GST heads and RCM for unregistered seller', () => {
    const withCess = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '8471',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
        cessRatePercent: 12,
      }],
    });
    expect(withCess.totalTax.amount).toBe(300);
    expect(withCess.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(120);

    const rcm = engine.calculate({
      seller: { state: 'MH' },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      reverseCharge: true,
      items: [{
        type: 'SERVICE',
        sac: '996511',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      }],
    });
    expect(rcm.chargeMode).toBe(ChargeMode.REVERSE_CHARGE);
    expect(rcm.liabilityParty).toBe(LiabilityParty.BUYER);
    expect(rcm.totalTax.amount).toBe(50);
  });

  it('resolves chapters 06, 29, 60-63, skipped active headings, and keeps chapter 77 excluded', () => {
    // Chapter 06: 0% EXEMPT
    const plant = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '06031100', amount: { amount: 500, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(plant.taxability).toBe(IndiaTaxability.EXEMPT);
    expect(plant.totalTax.amount).toBe(0);

    // Chapter 29: Organic chemicals (18% general, 5% menthol 29061110, 5% gibberellic acid)
    const phenol = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '2907', amount: { amount: 1000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(phenol.totalTax.amount).toBe(180);

    const menthol = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '29061110', amount: { amount: 1000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(menthol.totalTax.amount).toBe(50);

    // Chapter 60: Knitted fabrics 5%
    const knitFabric = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '6001', amount: { amount: 1000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(knitFabric.totalTax.amount).toBe(50);

    // Chapters 61-63: Apparel Rs.2500 threshold post-2025-09-22 vs Rs.1000 pre-2025-09-22
    const tshirtLow = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '6109', amount: { amount: 1800, currency: 'INR' }, quantity: 2, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(tshirtLow.totalTax.amount).toBe(180); // 5% of 3600

    const suitHigh = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '6203', amount: { amount: 3000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(suitHigh.totalTax.amount).toBe(540); // 18% of 3000

    const pre2025Shirt = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2025-06-01',
      items: [{ type: 'PRODUCT', hsn: '6205', amount: { amount: 1500, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(pre2025Shirt.totalTax.amount).toBe(180); // 12% pre-Sep 2025 above Rs.1000

    const rakhi = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '6307', attributes: { classification: 'RAKHI_NON_PRECIOUS' }, amount: { amount: 200, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(rakhi.taxability).toBe(IndiaTaxability.EXEMPT);

    // Previously skipped active headings + 2709 NON_GST + 8806 drone + 8549 e-waste
    const crude = engine.calculate({
      seller: { gstin: MH_SELLER },
      buyer: { gstin: MH_BUYER },
      calculationDate: '2026-04-01',
      items: [{ type: 'PRODUCT', hsn: '2709', amount: { amount: 5000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
    });
    expect(crude.taxability).toBe(IndiaTaxability.NON_GST);
    expect(crude.totalTax.amount).toBe(0);

    for (const [hsn, expectedRate] of [['3902', 18], ['5402', 5], ['5501', 5], ['7209', 18], ['8102', 18], ['8485', 18], ['8524', 18], ['8549', 18], ['8806', 5]] as const) {
      const r = resolveScheduleEntry(hsn, 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX);
      expect(r?.ratePercent, `HSN ${hsn}`).toBe(expectedRate);
    }

    // Chapter 77 remains excluded
    expect(() =>
      engine.calculate({
        seller: { gstin: MH_SELLER },
        buyer: { gstin: MH_BUYER },
        calculationDate: '2026-04-01',
        items: [{ type: 'PRODUCT', hsn: '7701', amount: { amount: 100, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
      }),
    ).toThrow(expect.objectContaining({ code: TaxEngineErrorCode.NO_RULE_FOUND }));
  });
});
