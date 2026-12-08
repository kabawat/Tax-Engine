import { describe, expect, it } from 'vitest';
import Tax, {
  ChargeMode,
  DiscountMode,
  DiscountType,
  IndiaTaxability,
  IndiaTaxHead,
  LiabilityParty,
  PricingMode,
  StateCodeSources,
  TaxEngineError,
  TaxEngineErrorCode,
  withIndiaCessHead,
  selectIndiaTaxHeads,
} from '../src/index.js';
import { assertResolvedIndiaRate } from '../src/countries/IN/validate-gst-rate.js';
import type { IndiaScheduleEntry } from '../src/countries/IN/schedules/index.js';

const DATE = '2026-04-01';
const KA_GSTIN = '29AABCU9603R1ZJ';
const MH_GSTIN = '27AABCU9603R1ZN';

const CESS_SCHEDULE: IndiaScheduleEntry[] = [
  {
    code: '8703',
    kind: 'HSN',
    rateHistory: [
      {
        ratePercent: 28,
        taxability: IndiaTaxability.TAXABLE,
        effectiveFrom: '2017-07-01',
        effectiveTo: null,
        cessRatePercent: 12,
      },
    ],
  },
  {
    code: '8471',
    kind: 'HSN',
    rateHistory: [
      {
        ratePercent: 18,
        taxability: IndiaTaxability.TAXABLE,
        effectiveFrom: '2017-07-01',
        effectiveTo: null,
      },
    ],
  },
  {
    code: '8704',
    kind: 'HSN',
    rateHistory: [
      {
        ratePercent: 28,
        taxability: IndiaTaxability.TAXABLE,
        effectiveFrom: '2017-07-01',
        effectiveTo: null,
        cessRatePercent: 0,
      },
    ],
  },
  {
    code: '999799',
    kind: 'SAC',
    rateHistory: [
      {
        ratePercent: 18,
        taxability: IndiaTaxability.TAXABLE,
        effectiveFrom: '2017-07-01',
        effectiveTo: null,
        reverseCharge: true,
        cessRatePercent: 5,
      },
    ],
  },
];

function tax() {
  return new Tax('IN', {
    stateCodeSource: StateCodeSources.STATE,
    schedule: CESS_SCHEDULE,
  });
}

function product(hsn: string, overrides: Record<string, unknown> = {}) {
  return {
    type: 'PRODUCT' as const,
    hsn,
    amount: { amount: 10000, currency: 'INR' },
    quantity: 1,
    pricingMode: PricingMode.EXCLUSIVE,
    ...overrides,
  };
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable('expected throw');
  } catch (error) {
    expect(error).toBeInstanceOf(TaxEngineError);
    expect((error as TaxEngineError).code).toBe(code);
  }
}

describe('India cess calculation', () => {
  it('withIndiaCessHead appends only when rate > 0', () => {
    const gst = selectIndiaTaxHeads({
      supplierState: 'KA',
      placeOfSupplyState: 'KA',
      totalRatePercent: 28,
    });
    expect(withIndiaCessHead(gst, undefined)).toEqual(gst);
    expect(withIndiaCessHead(gst, 0)).toEqual(gst);
    expect(withIndiaCessHead(gst, 12)).toEqual([
      ...gst,
      { type: IndiaTaxHead.CESS, ratePercent: 12 },
    ]);
  });

  it('exclusive intra-state: CGST+SGST+CESS', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [product('8703')],
      calculationDate: DATE,
    });
    expect(result.taxes.map((t) => t.type)).toEqual([
      IndiaTaxHead.CGST,
      IndiaTaxHead.SGST,
      IndiaTaxHead.CESS,
    ]);
    expect(result.taxes.map((t) => t.amount.amount)).toEqual([1400, 1400, 1200]);
    // gstTotal 2800 + cess 1200
    expect(result.totalTax.amount).toBe(4000);
    expect(result.roundingDifference.amount).toBe(0);
    expect(result.finalAmount.amount).toBe(14000);
  });

  it('exclusive inter-state: IGST+CESS', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'MH', gstin: MH_GSTIN },
      items: [product('8703')],
      calculationDate: DATE,
    });
    expect(result.taxes.map((t) => t.type)).toEqual([
      IndiaTaxHead.IGST,
      IndiaTaxHead.CESS,
    ]);
    expect(result.taxes.map((t) => t.amount.amount)).toEqual([2800, 1200]);
    expect(result.totalTax.amount).toBe(4000);
  });

  it('inclusive GST+cess: finalAmount === gross', () => {
    // 10000 taxable + 2800 GST + 1200 cess = 14000 gross
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [
        product('8703', {
          amount: { amount: 14000, currency: 'INR' },
          pricingMode: PricingMode.INCLUSIVE,
        }),
      ],
      calculationDate: DATE,
    });
    expect(result.finalAmount.amount).toBe(14000);
    expect(result.taxableAmount.amount).toBe(10000);
    expect(result.totalTax.amount).toBe(4000);
    expect(result.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(
      1200,
    );
  });

  it('cessRatePercent 0 omits CESS line', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [product('8704')],
      calculationDate: DATE,
    });
    expect(result.taxes.map((t) => t.type)).toEqual([
      IndiaTaxHead.CGST,
      IndiaTaxHead.SGST,
    ]);
    expect(result.totalTax.amount).toBe(2800);
  });

  it('omitted cessRatePercent → no CESS (8471 fixture)', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [product('8471')],
      calculationDate: DATE,
    });
    expect(result.taxes.map((t) => t.type)).not.toContain(IndiaTaxHead.CESS);
    expect(result.totalTax.amount).toBe(1800);
  });

  it('roundingDifference from GST heads; cess not used to pad', () => {
    // 1.03 * 28% = 0.2884 → 0.29; each 14% = 0.1442 → 0.14; cess 12% = 0.1236 → 0.12
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [product('8703', { amount: { amount: 1.03, currency: 'INR' } })],
      calculationDate: DATE,
    });
    expect(result.taxes.map((t) => t.amount.amount)).toEqual([0.14, 0.14, 0.12]);
    expect(result.totalTax.amount).toBe(0.41); // 0.29 + 0.12
    expect(result.roundingDifference.amount).toBe(0.01);
  });

  it('BEFORE_TAX discount then GST+cess on reduced base', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [
        product('8703', {
          discount: {
            type: DiscountType.FIXED,
            value: 1000,
            mode: DiscountMode.BEFORE_TAX,
          },
        }),
      ],
      calculationDate: DATE,
    });
    expect(result.taxableAmount.amount).toBe(9000);
    expect(result.totalTax.amount).toBe(3600); // 2520 + 1080
    expect(result.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(
      1080,
    );
  });

  it('AFTER_TAX discount reduces final after GST+cess', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [
        product('8703', {
          discount: {
            type: DiscountType.FIXED,
            value: 500,
            mode: DiscountMode.AFTER_TAX,
          },
        }),
      ],
      calculationDate: DATE,
    });
    expect(result.totalTax.amount).toBe(4000);
    expect(result.finalAmount.amount).toBe(13500);
  });

  it('multi-line merges CESS; document totals', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [product('8703'), product('8471')],
      calculationDate: DATE,
    });
    expect(result.lines).toHaveLength(2);
    expect(result.totalTax.amount).toBe(5800); // 4000 + 1800
    const cess = result.taxes.find((t) => t.type === IndiaTaxHead.CESS);
    expect(cess?.amount.amount).toBe(1200);
  });

  it('RCM taxable + cess', () => {
    const result = tax().calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'MH', gstin: MH_GSTIN },
      items: [
        {
          type: 'SERVICE',
          sac: '999799',
          amount: { amount: 10000, currency: 'INR' },
          quantity: 1,
          pricingMode: PricingMode.EXCLUSIVE,
        },
      ],
      calculationDate: DATE,
    });
    expect(result.chargeMode).toBe(ChargeMode.REVERSE_CHARGE);
    expect(result.liabilityParty).toBe(LiabilityParty.BUYER);
    expect(result.taxes.map((t) => t.type)).toEqual([
      IndiaTaxHead.IGST,
      IndiaTaxHead.CESS,
    ]);
    expect(result.taxes.map((t) => t.amount.amount)).toEqual([1800, 500]);
    expect(result.totalTax.amount).toBe(2300);
  });

  it('rejects cess on EXEMPT via assertResolvedIndiaRate', () => {
    expectCode(
      () =>
        assertResolvedIndiaRate({
          code: 'x',
          kind: 'HSN',
          ratePercent: 0,
          taxability: IndiaTaxability.EXEMPT,
          effectiveFrom: '2017-07-01',
          effectiveTo: null,
          cessRatePercent: 5,
        }),
      TaxEngineErrorCode.INVALID_TAX_RATE,
    );
  });

  it('unregistered seller → no GST and no cess', () => {
    const result = tax().calculate({
      seller: { state: 'KA' },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [product('8703')],
      calculationDate: DATE,
    });
    expect(result.taxes).toEqual([]);
    expect(result.totalTax.amount).toBe(0);
  });

  it('supports quantity-based fixed cess and combined (% + fixed/unit) cess (exclusive, inclusive & discounted)', () => {
    const fixedEngine = new Tax('IN', {
      stateCodeSource: StateCodeSources.STATE,
      schedule: [
        {
          code: '2701',
          kind: 'HSN',
          rateHistory: [
            { ratePercent: 5, taxability: IndiaTaxability.TAXABLE, effectiveFrom: '2017-07-01', effectiveTo: '2025-09-21', cessRatePercent: 0, cessPerUnitAmount: 400 },
            { ratePercent: 18, taxability: IndiaTaxability.TAXABLE, effectiveFrom: '2025-09-22', effectiveTo: null, cessRatePercent: 0, cessPerUnitAmount: 0 },
          ],
        },
        {
          code: '24022040',
          kind: 'HSN',
          rateHistory: [
            { ratePercent: 28, taxability: IndiaTaxability.TAXABLE, effectiveFrom: '2017-07-01', effectiveTo: '2026-01-31', cessRatePercent: 5, cessPerUnitAmount: 2.75 },
            { ratePercent: 40, taxability: IndiaTaxability.TAXABLE, effectiveFrom: '2026-02-01', effectiveTo: null, cessRatePercent: 0, cessPerUnitAmount: 0 },
          ],
        },
      ],
    });

    // Quantity-based: 2 tonnes * 5000 = 10000 -> 5% GST (500) + 2*400 (800 Cess) = 1300 tax
    const coalExcl = fixedEngine.calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'MH', gstin: MH_GSTIN },
      items: [{ type: 'PRODUCT', hsn: '2701', amount: { amount: 5000, currency: 'INR' }, quantity: 2, pricingMode: PricingMode.EXCLUSIVE }],
      calculationDate: '2025-06-01',
    });
    expect(coalExcl.taxes.find((t) => t.type === IndiaTaxHead.IGST)?.amount.amount).toBe(500);
    expect(coalExcl.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(800);
    expect(coalExcl.totalTax.amount).toBe(1300);
    expect(coalExcl.finalAmount.amount).toBe(11300);

    // Inclusive with fixed cess: gross 14000, qty 1, 5% GST + 400 fixed -> (14000-400)/1.05 = 12952.38
    const coalIncl = fixedEngine.calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'KA', gstin: KA_GSTIN },
      items: [{ type: 'PRODUCT', hsn: '2701', amount: { amount: 14000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.INCLUSIVE }],
      calculationDate: '2025-06-01',
    });
    expect(coalIncl.finalAmount.amount).toBe(14000);
    expect(coalIncl.taxableAmount.amount).toBe(12952.38);
    expect(coalIncl.totalTax.amount).toBe(1047.62);
    expect(coalIncl.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(400);

    // Combined (% + per-unit) cess with BEFORE_TAX discount: 1000 qty @ 10 = 10000 gross, 1000 disc -> 9000 taxable; 28% GST=2520; Cess=5% of 9000 (450) + 1000*2.75 (2750) = 3200
    const cig = fixedEngine.calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'MH', gstin: MH_GSTIN },
      items: [{
        type: 'PRODUCT',
        hsn: '24022040',
        amount: { amount: 10, currency: 'INR' },
        quantity: 1000,
        pricingMode: PricingMode.EXCLUSIVE,
        discount: { type: DiscountType.FIXED, value: 1000, mode: DiscountMode.BEFORE_TAX },
      }],
      calculationDate: '2025-06-01',
    });
    expect(cig.taxableAmount.amount).toBe(9000);
    expect(cig.taxes.find((t) => t.type === IndiaTaxHead.IGST)?.amount.amount).toBe(2520);
    expect(cig.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(3200);
    expect(cig.totalTax.amount).toBe(5720);

    // Post-2026-02-01 cessation moves 24022040 to 40% GST + 0 Cess
    const postCig = fixedEngine.calculate({
      seller: { state: 'KA', gstin: KA_GSTIN },
      buyer: { state: 'MH', gstin: MH_GSTIN },
      items: [{ type: 'PRODUCT', hsn: '24022040', amount: { amount: 10, currency: 'INR' }, quantity: 100, pricingMode: PricingMode.EXCLUSIVE }],
      calculationDate: '2026-04-01',
    });
    expect(postCig.taxes.map((t) => t.type)).toEqual([IndiaTaxHead.IGST]);
    expect(postCig.totalTax.amount).toBe(400);
  });

  it('resolves canonical bundled Compensation Cess across historical & effective dates and blocks ambiguous 240220', () => {
    const fullTax = new Tax('IN', { stateCodeSource: StateCodeSources.GSTIN });

    // Aerated beverages 22021010: 28% + 12% Cess pre-2025-09-22, 40% + 0 Cess post-2025-09-22
    const aeratedOld = fullTax.calculate({
      seller: { gstin: KA_GSTIN },
      buyer: { gstin: MH_GSTIN },
      items: [{ type: 'PRODUCT', hsn: '22021010', amount: { amount: 1000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
      calculationDate: '2025-06-01',
    });
    expect(aeratedOld.taxes.find((t) => t.type === IndiaTaxHead.IGST)?.rate).toBe(28);
    expect(aeratedOld.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(120);

    const aeratedNew = fullTax.calculate({
      seller: { gstin: KA_GSTIN },
      buyer: { gstin: MH_GSTIN },
      items: [{ type: 'PRODUCT', hsn: '22021010', amount: { amount: 1000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
      calculationDate: '2026-04-01',
    });
    expect(aeratedNew.taxes.find((t) => t.type === IndiaTaxHead.IGST)?.rate).toBe(40);
    expect(aeratedNew.taxes.find((t) => t.type === IndiaTaxHead.CESS)).toBeUndefined();

    // Coal 2701 bundled fixed cess Rs.400/tonne pre-2025-09-22 -> 18% post
    const coalOld = fullTax.calculate({
      seller: { gstin: KA_GSTIN },
      buyer: { gstin: MH_GSTIN },
      items: [{ type: 'PRODUCT', hsn: '2701', amount: { amount: 2000, currency: 'INR' }, quantity: 3, pricingMode: PricingMode.EXCLUSIVE }],
      calculationDate: '2025-06-01',
    });
    expect(coalOld.taxes.find((t) => t.type === IndiaTaxHead.IGST)?.amount.amount).toBe(300);
    expect(coalOld.taxes.find((t) => t.type === IndiaTaxHead.CESS)?.amount.amount).toBe(1200);

    // Ambiguous cigarette sub-heading 240220 refuses to guess Cess = 0
    expectCode(
      () =>
        fullTax.calculate({
          seller: { gstin: KA_GSTIN },
          buyer: { gstin: MH_GSTIN },
          items: [{ type: 'PRODUCT', hsn: '240220', amount: { amount: 1000, currency: 'INR' }, quantity: 1, pricingMode: PricingMode.EXCLUSIVE }],
          calculationDate: '2025-06-01',
        }),
      TaxEngineErrorCode.AMBIGUOUS_TAX_CLASSIFICATION,
    );
  });
});
