import { describe, expect, it } from 'vitest';
import Tax, {
  DiscountMode,
  DiscountType,
  PricingMode,
  TaxEngineError,
  TaxEngineErrorCode,
  UsSalesChannel,
  UsShippingTaxabilityMode,
  UsSourcingRule,
  UsTaxDocumentCalculator,
  UsTaxOperation,
  UsTaxOrchestrator,
  UsTaxProvider,
  VersionedRateTableAdapter,
  type UsRateSourceBundle,
  type UsStateScopeConfig,
  type UsTaxDocumentInput,
  type UsTaxProviderAdapter,
} from '../src/index.js';

// Test fixture rate bundle (marked isSample: false for sandbox engine verification of versioned table contract)
const SANDBOX_BUNDLE: UsRateSourceBundle = {
  sourceId: 'sandbox-fixture-rates',
  sourceName: 'Sandbox US Fixture Rate Table',
  sourceVersion: '2026.Q2.1',
  effectiveFrom: '2026-01-01',
  effectiveTo: '2026-12-31',
  expiresAt: '2026-12-31T23:59:59Z',
  isSample: false,
  jurisdictions: [
    // California (Los Angeles County / City / Special District + San Francisco)
    {
      country: 'US',
      stateCode: 'CA',
      jurisdictionCode: 'US-CA-STATE',
      jurisdictionLevel: 'STATE',
      jurisdictionName: 'California State Sales Tax',
      ratePercent: 6.0,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'CA',
      countyName: 'Los Angeles',
      zip5: '90001',
      jurisdictionCode: 'US-CA-LA-COUNTY',
      jurisdictionLevel: 'COUNTY',
      jurisdictionName: 'Los Angeles County Local Tax',
      ratePercent: 1.25,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'CA',
      countyName: 'Los Angeles',
      cityName: 'Los Angeles',
      zip5: '90001',
      jurisdictionCode: 'US-CA-LA-DISTRICT',
      jurisdictionLevel: 'SPECIAL_DISTRICT',
      jurisdictionName: 'LA Metro Transit District',
      ratePercent: 2.25,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'CA',
      countyName: 'San Francisco',
      cityName: 'San Francisco',
      zip5: '94103',
      jurisdictionCode: 'US-CA-SF-COUNTY',
      jurisdictionLevel: 'COUNTY',
      jurisdictionName: 'San Francisco County Local',
      ratePercent: 1.25,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'CA',
      countyName: 'San Francisco',
      cityName: 'San Francisco',
      zip5: '94103',
      jurisdictionCode: 'US-CA-SF-DISTRICT',
      jurisdictionLevel: 'SPECIAL_DISTRICT',
      jurisdictionName: 'SF BART/Transit District',
      ratePercent: 1.375,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    // Texas (Origin sourcing intrastate; Austin 8.25%, Dallas 8.25% vs rural 6.25%)
    {
      country: 'US',
      stateCode: 'TX',
      jurisdictionCode: 'US-TX-STATE',
      jurisdictionLevel: 'STATE',
      jurisdictionName: 'Texas State Sales Tax',
      ratePercent: 6.25,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
      holidayPeriods: [
        {
          id: 'tx-back-to-school-2026',
          name: 'TX Back-to-School Holiday',
          effectiveFrom: '2026-08-07',
          effectiveTo: '2026-08-09',
          exemptTaxCodes: ['APPAREL'],
          maxUnitPriceCents: 9999,
        },
      ],
    },
    {
      country: 'US',
      stateCode: 'TX',
      cityName: 'Austin',
      zip5: '78701',
      jurisdictionCode: 'US-TX-AUSTIN-CITY',
      jurisdictionLevel: 'CITY',
      jurisdictionName: 'City of Austin Sales Tax',
      ratePercent: 1.0,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'TX',
      cityName: 'Austin',
      zip5: '78701',
      jurisdictionCode: 'US-TX-MTA',
      jurisdictionLevel: 'SPECIAL_DISTRICT',
      jurisdictionName: 'Austin Capital Metro MTA',
      ratePercent: 1.0,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    // New York (Destination sourcing; NYC 8.875%)
    {
      country: 'US',
      stateCode: 'NY',
      jurisdictionCode: 'US-NY-STATE',
      jurisdictionLevel: 'STATE',
      jurisdictionName: 'New York State Sales Tax',
      ratePercent: 4.0,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'NY',
      cityName: 'New York',
      zip5: '10001',
      jurisdictionCode: 'US-NY-NYC-CITY',
      jurisdictionLevel: 'CITY',
      jurisdictionName: 'New York City Local Sales Tax',
      ratePercent: 4.5,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'NY',
      cityName: 'New York',
      zip5: '10001',
      jurisdictionCode: 'US-NY-MCTD',
      jurisdictionLevel: 'SPECIAL_DISTRICT',
      jurisdictionName: 'Metropolitan Commuter Transportation District',
      ratePercent: 0.375,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    // Ambiguous ZIP test (e.g., two cities in 75001)
    {
      country: 'US',
      stateCode: 'TX',
      cityName: 'Addison',
      zip5: '75001',
      jurisdictionCode: 'US-TX-ADDISON',
      jurisdictionLevel: 'CITY',
      jurisdictionName: 'City of Addison',
      ratePercent: 1.0,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
    {
      country: 'US',
      stateCode: 'TX',
      cityName: 'Dallas',
      zip5: '75001',
      jurisdictionCode: 'US-TX-DALLAS',
      jurisdictionLevel: 'CITY',
      jurisdictionName: 'City of Dallas',
      ratePercent: 2.0,
      effectiveFrom: '2026-01-01',
      sourceId: 'sandbox-fixture-rates',
      sourceVersion: '2026.Q2.1',
    },
  ],
  productTaxability: [
    {
      taxCode: 'GROCERY_UNPREPARED',
      stateCode: 'CA',
      isTaxable: false,
      reason: 'California exempts qualifying unprepared grocery food',
      effectiveFrom: '2026-01-01',
    },
    {
      taxCode: 'SAAS_DIGITAL',
      stateCode: 'CA',
      isTaxable: false,
      reason: 'California generally does not tax electronically delivered SaaS',
      effectiveFrom: '2026-01-01',
    },
    {
      taxCode: 'APPAREL',
      stateCode: 'NY',
      isTaxable: true,
      exemptThresholdCents: 10999, // Under $110 state portion exemption model
      reason: 'NY clothing/footwear under $110 exemption fixture',
      effectiveFrom: '2026-01-01',
    },
  ],
};

const DEFAULT_SCOPES: readonly UsStateScopeConfig[] = [
  {
    stateCode: 'CA',
    enabled: true,
    effectiveFrom: '2026-01-01',
    sourcingRule: UsSourcingRule.MIXED,
    shippingTaxabilityMode: UsShippingTaxabilityMode.NEVER,
    hasPhysicalNexus: true,
    nexusEffectiveFrom: '2026-01-01',
    registration: {
      stateCode: 'CA',
      registrationNumber: 'CA-SR-100200300',
      status: 'ACTIVE',
      effectiveFrom: '2026-01-01',
    },
  },
  {
    stateCode: 'TX',
    enabled: true,
    effectiveFrom: '2026-01-01',
    sourcingRule: UsSourcingRule.ORIGIN,
    shippingTaxabilityMode: UsShippingTaxabilityMode.FOLLOW_ITEMS,
    hasPhysicalNexus: true,
    nexusEffectiveFrom: '2026-01-01',
    registration: {
      stateCode: 'TX',
      registrationNumber: 'TX-32011223344',
      status: 'ACTIVE',
      effectiveFrom: '2026-01-01',
    },
  },
  {
    stateCode: 'NY',
    enabled: true,
    effectiveFrom: '2026-01-01',
    sourcingRule: UsSourcingRule.DESTINATION,
    shippingTaxabilityMode: UsShippingTaxabilityMode.ALWAYS,
    hasEconomicNexus: true,
    nexusEffectiveFrom: '2026-01-01',
    registration: {
      stateCode: 'NY',
      registrationNumber: 'NY-88990011',
      status: 'ACTIVE',
      effectiveFrom: '2026-01-01',
    },
  },
];

function makeBaseDoc(overrides: Partial<UsTaxDocumentInput> = {}): UsTaxDocumentInput {
  return {
    documentId: 'inv-us-1',
    calculationDate: '2026-05-15',
    currency: 'USD',
    channel: UsSalesChannel.ONLINE,
    seller: {
      storeId: 'store-us-1',
      originAddress: {
        countryCode: 'US',
        city: 'Los Angeles',
        county: 'Los Angeles',
        stateCode: 'CA',
        postalCode: '90001',
      },
      stateScopes: DEFAULT_SCOPES,
    },
    buyer: {
      shippingAddress: {
        countryCode: 'US',
        city: 'New York',
        stateCode: 'NY',
        postalCode: '10001',
      },
    },
    items: [
      {
        lineId: 'l1',
        productId: 'p1',
        itemType: 'PRODUCT',
        taxCode: 'GENERAL',
        unitPrice: 100.0,
        quantity: 1,
        pricingMode: PricingMode.EXCLUSIVE,
      },
    ],
    rateBundle: SANDBOX_BUNDLE,
    ...overrides,
  };
}

describe('Phase 2 US Tax Engine', () => {
  it('calculates multi-jurisdiction destination tax for interstate NY sale (8.875%)', () => {
    const calc = new UsTaxDocumentCalculator();
    const out = calc.calculateDocument(makeBaseDoc());

    expect(out.sourcing.rule).toBe('DESTINATION');
    expect(out.sourcing.taxedStateCode).toBe('NY');
    expect(out.sourcing.originAddress.stateCode).toBe('CA');
    expect(out.sourcing.destinationAddress.stateCode).toBe('NY');
    expect(out.jurisdictions.map((j) => j.jurisdictionLevel)).toEqual([
      'STATE',
      'CITY',
      'SPECIAL_DISTRICT',
    ]);
    // $100.00 * 8.875% = $8.88
    expect(out.totalTax.amount).toBe(8.88);
    expect(out.finalAmount.amount).toBe(108.88);
    const jurSum = out.jurisdictions.reduce((s, j) => s + j.taxAmount.amount, 0);
    expect(Math.round(jurSum * 100) / 100).toBe(out.totalTax.amount);
    expect(out.rateSource.sourceVersion).toBe('2026.Q2.1');
    expect(out.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('applies CA mixed sourcing intrastate (origin state/county, destination district)', () => {
    const calc = new UsTaxDocumentCalculator();
    const out = calc.calculateDocument(
      makeBaseDoc({
        buyer: {
          shippingAddress: {
            countryCode: 'US',
            city: 'San Francisco',
            county: 'San Francisco',
            stateCode: 'CA',
            postalCode: '94103',
          },
        },
      }),
    );

    expect(out.sourcing.rule).toBe('MIXED');
    expect(out.sourcing.originAddress.zip5).toBe('90001');
    expect(out.sourcing.destinationAddress.zip5).toBe('94103');
    expect(out.sourcing.taxedAddress.zip5).toBe('90001'); // origin LA
    expect(out.sourcing.localDistrictAddress.zip5).toBe('94103'); // dest SF
    // State 6% + LA County 1.25% + SF District 1.375% = 8.625% -> $8.63
    expect(out.totalTax.amount).toBe(8.63);
    expect(out.jurisdictions.some((j) => j.jurisdictionCode === 'US-CA-SF-DISTRICT')).toBe(true);
  });

  it('applies TX origin sourcing intrastate and shipping FOLLOW_ITEMS proration', () => {
    const calc = new UsTaxDocumentCalculator();
    const out = calc.calculateDocument(
      makeBaseDoc({
        seller: {
          storeId: 'store-tx-1',
          originAddress: {
            countryCode: 'US',
            city: 'Austin',
            stateCode: 'TX',
            postalCode: '78701',
          },
          stateScopes: DEFAULT_SCOPES,
        },
        buyer: {
          shippingAddress: {
            countryCode: 'US',
            city: 'El Paso',
            stateCode: 'TX',
            postalCode: '79901',
          },
        },
        items: [
          {
            lineId: 'taxable-1',
            itemType: 'PRODUCT',
            taxCode: 'GENERAL',
            unitPrice: 100,
            quantity: 1,
            pricingMode: PricingMode.EXCLUSIVE,
          },
          {
            lineId: 'exempt-1',
            itemType: 'PRODUCT',
            taxCode: 'GENERAL',
            isExempt: true,
            exemptionReason: 'Exempt line item',
            unitPrice: 100,
            quantity: 1,
            pricingMode: PricingMode.EXCLUSIVE,
          },
        ],
        shipping: { amount: 20 },
      }),
    );

    expect(out.sourcing.rule).toBe('ORIGIN');
    expect(out.sourcing.taxedAddress.city).toBe('Austin');
    // Half of items ($100 of $200) are taxable, so $10 of $20 shipping is taxable
    expect(out.shippingTax.taxableShippingAmount.amount).toBe(10);
    expect(out.shippingTax.exemptShippingAmount.amount).toBe(10);
    // 8.25% on $100 item ($8.25) + 8.25% on $10 shipping ($0.83) = $9.08
    expect(out.shippingTax.totalTax.amount).toBe(0.83);
    expect(out.totalTax.amount).toBe(9.08);
    expect(out.finalAmount.amount).toBe(229.08);
  });

  it('rejects ambiguous addresses, ZIP/state mismatches, and out-of-scope states fail-closed', () => {
    const calc = new UsTaxDocumentCalculator();

    expect(() =>
      calc.calculateDocument(
        makeBaseDoc({
          buyer: {
            shippingAddress: {
              countryCode: 'US',
              city: 'Los Angeles',
              stateCode: 'NY',
              postalCode: '90001', // CA ZIP with NY state
            },
          },
        }),
      ),
    ).toThrowError(TaxEngineError);

    expect(() =>
      calc.calculateDocument(
        makeBaseDoc({
          seller: {
            storeId: 'store-tx-1',
            originAddress: {
              countryCode: 'US',
              stateCode: 'TX',
              postalCode: '75001', // Ambiguous Addison vs Dallas without city
            },
            stateScopes: DEFAULT_SCOPES,
          },
          buyer: {
            shippingAddress: {
              countryCode: 'US',
              stateCode: 'TX',
              postalCode: '75001',
            },
          },
        }),
      ),
    ).toThrowError(TaxEngineError);

    expect(() =>
      calc.calculateDocument(
        makeBaseDoc({
          buyer: {
            shippingAddress: {
              countryCode: 'US',
              city: 'Seattle',
              stateCode: 'WA',
              postalCode: '98101',
            },
          },
          scopePolicy: { allowedStates: ['CA', 'NY', 'TX'] },
        }),
      ),
    ).toThrowError(TaxEngineError);
  });

  it('blocks sample rates, expired bundles, and missing registrations', () => {
    const calc = new UsTaxDocumentCalculator();

    expect(() =>
      calc.calculateDocument(
        makeBaseDoc({
          rateBundle: { ...SANDBOX_BUNDLE, isSample: true },
        }),
      ),
    ).toThrowError(TaxEngineError);

    expect(() =>
      calc.calculateDocument(
        makeBaseDoc({
          calculationDate: '2027-01-05', // After effectiveTo/expiresAt
        }),
      ),
    ).toThrowError(TaxEngineError);

    expect(() =>
      calc.calculateDocument(
        makeBaseDoc({
          seller: {
            storeId: 'store-1',
            originAddress: {
              countryCode: 'US',
              city: 'Los Angeles',
              county: 'Los Angeles',
              stateCode: 'CA',
              postalCode: '90001',
            },
            stateScopes: [
              {
                stateCode: 'NY',
                enabled: true,
                effectiveFrom: '2026-01-01',
                hasEconomicNexus: true,
                // Missing active registration
              },
            ],
          },
        }),
      ),
    ).toThrowError(TaxEngineError);

    // Production strict Tax('US', { allowLegacySampleSingleLine: false }) rejects legacy sample call
    const strictTax = new Tax('US', { allowLegacySampleSingleLine: false });
    expect(() =>
      strictTax.calculate({
        amount: { amount: 100, currency: 'USD' },
        quantity: 1,
        item: { type: 'PRODUCT', category: 'GENERAL' },
        pricingMode: PricingMode.EXCLUSIVE,
        jurisdiction: { state: 'CA' },
        calculationDate: '2026-05-15',
      }),
    ).toThrowError(TaxEngineError);
  });

  it('enforces exemption certificate validity, expiry, revocation, and jurisdiction scope', () => {
    const calc = new UsTaxDocumentCalculator();

    const validCert = calc.calculateDocument(
      makeBaseDoc({
        buyer: {
          shippingAddress: { countryCode: 'US', city: 'New York', stateCode: 'NY', postalCode: '10001' },
          exemptionCertificate: {
            certificateId: 'cert-1',
            certificateNumber: 'RESALE-NY-001',
            reason: 'RESALE',
            jurisdictionCodes: ['NY'],
            validFrom: '2026-01-01',
            validTo: '2026-12-31',
            status: 'ACTIVE',
          },
        },
      }),
    );
    expect(validCert.exemption.applied).toBe(true);
    expect(validCert.totalTax.amount).toBe(0);
    expect(validCert.exemptAmount.amount).toBe(100);

    const revokedCert = calc.calculateDocument(
      makeBaseDoc({
        buyer: {
          shippingAddress: { countryCode: 'US', city: 'New York', stateCode: 'NY', postalCode: '10001' },
          exemptionCertificate: {
            certificateId: 'cert-1',
            certificateNumber: 'RESALE-NY-001',
            reason: 'RESALE',
            jurisdictionCodes: ['NY'],
            validFrom: '2026-01-01',
            validTo: '2026-12-31',
            status: 'REVOKED',
          },
        },
      }),
    );
    expect(revokedCert.exemption.applied).toBe(false);
    expect(revokedCert.exemption.rejectionReason).toBe('REVOKED');
    expect(revokedCert.totalTax.amount).toBe(8.88);
  });

  it('supports tax holidays, product taxability thresholds, inclusive pricing, and discounts', () => {
    const calc = new UsTaxDocumentCalculator();

    // NY clothing under $110 threshold
    const exemptApparel = calc.calculateDocument(
      makeBaseDoc({
        items: [
          {
            itemType: 'PRODUCT',
            taxCode: 'APPAREL',
            unitPrice: 95.0,
            quantity: 1,
            pricingMode: PricingMode.EXCLUSIVE,
          },
        ],
      }),
    );
    expect(exemptApparel.totalTax.amount).toBe(0);
    expect(exemptApparel.documentLines[0]?.taxability).toBe('EXEMPT');

    // TX Back-to-School holiday (Aug 7-9, 2026)
    const holidayApparel = calc.calculateDocument(
      makeBaseDoc({
        calculationDate: '2026-08-08',
        seller: {
          originAddress: { countryCode: 'US', city: 'Austin', stateCode: 'TX', postalCode: '78701' },
          stateScopes: DEFAULT_SCOPES,
        },
        buyer: {
          shippingAddress: { countryCode: 'US', city: 'Austin', stateCode: 'TX', postalCode: '78701' },
        },
        items: [
          {
            itemType: 'PRODUCT',
            taxCode: 'APPAREL',
            unitPrice: 50,
            quantity: 2,
            pricingMode: PricingMode.EXCLUSIVE,
          },
        ],
      }),
    );
    // State 6.25% is holiday-exempt; city/MTA local 2.00% still applies in this fixture
    expect(holidayApparel.totalTax.amount).toBe(2.0);

    // Inclusive pricing + BEFORE_TAX document discount
    const inclusiveWithDiscount = calc.calculateDocument(
      makeBaseDoc({
        documentDiscount: { amount: 21.78, mode: DiscountMode.BEFORE_TAX },
        items: [
          {
            itemType: 'PRODUCT',
            taxCode: 'GENERAL',
            unitPrice: 108.88,
            quantity: 1,
            pricingMode: PricingMode.INCLUSIVE,
            discount: { type: DiscountType.FIXED, value: 0 },
          },
        ],
      }),
    );
    const line = inclusiveWithDiscount.documentLines[0]!;
    expect(Math.round((line.taxableAmount.amount + line.totalTax.amount) * 100) / 100).toBe(
      line.finalAmount.amount,
    );
    expect(inclusiveWithDiscount.finalAmount.amount).toBe(87.1);
  });

  it('reverses partial returns deterministically from originalSnapshot without current rate drift', () => {
    const calc = new UsTaxDocumentCalculator();
    const original = calc.calculateDocument(
      makeBaseDoc({
        items: [
          {
            lineId: 'l1',
            productId: 'p1',
            itemType: 'PRODUCT',
            taxCode: 'GENERAL',
            unitPrice: 50,
            quantity: 3,
            pricingMode: PricingMode.EXCLUSIVE,
          },
        ],
        shipping: { amount: 15 },
      }),
    );

    const partialReturn = calc.calculateDocument(
      makeBaseDoc({
        operation: UsTaxOperation.RETURN,
        calculationDate: '2026-09-01',
        // Even if bundle changed, originalSnapshot controls return tax
        rateBundle: { ...SANDBOX_BUNDLE, sourceVersion: '2026.Q3.99' },
        items: [
          {
            lineId: 'l1',
            productId: 'p1',
            itemType: 'PRODUCT',
            unitPrice: 50,
            quantity: 1,
            pricingMode: PricingMode.EXCLUSIVE,
          },
        ],
        shipping: { amount: 5 },
        originalSnapshot: original,
      }),
    );

    expect(partialReturn.operation).toBe('RETURN');
    expect(partialReturn.rateSource.sourceVersion).toBe('2026.Q2.1');
    expect(partialReturn.taxableAmount.amount).toBe(55);
    const jurSum = partialReturn.jurisdictions.reduce((s, j) => s + j.taxAmount.amount, 0);
    expect(Math.round(jurSum * 100) / 100).toBe(partialReturn.totalTax.amount);
  });

  it('orchestrator enforces FAIL_CLOSED vs APPROVED_CACHED_BUNDLE outage policy', async () => {
    const failingAdapter: UsTaxProviderAdapter = {
      providerId: 'MOCK_EXTERNAL',
      quote: async () => {
        throw new Error('Provider timeout');
      },
      commit: async () => {
        throw new Error('Provider timeout');
      },
      void: async () => {
        throw new Error('Provider timeout');
      },
      returnTax: async () => {
        throw new Error('Provider timeout');
      },
      adjustTax: async () => {
        throw new Error('Provider timeout');
      },
    };

    const failClosedOrch = new UsTaxProvider({
      adapter: failingAdapter,
      outagePolicy: 'FAIL_CLOSED',
    }).createOrchestrator();

    await expect(failClosedOrch.quote(makeBaseDoc())).rejects.toThrow('Provider timeout');

    const fallbackOrch = new UsTaxOrchestrator({
      primaryAdapter: failingAdapter,
      fallbackAdapter: new VersionedRateTableAdapter(),
      outagePolicy: 'APPROVED_CACHED_BUNDLE',
    });

    const recovered = await fallbackOrch.quote(makeBaseDoc());
    expect(recovered.totalTax.amount).toBe(8.88);
  });

  it('property check: zero penny variance across 40 randomized US carts', () => {
    const calc = new UsTaxDocumentCalculator();
    for (let i = 1; i <= 40; i += 1) {
      const price = Number(((i * 17.37) % 250 + 1.01).toFixed(2));
      const qty = (i % 5) + 1;
      const mode = i % 2 === 0 ? PricingMode.INCLUSIVE : PricingMode.EXCLUSIVE;
      const out = calc.calculateDocument(
        makeBaseDoc({
          items: [
            {
              lineId: `item-${i}`,
              itemType: 'PRODUCT',
              taxCode: 'GENERAL',
              unitPrice: price,
              quantity: qty,
              pricingMode: mode,
            },
          ],
          shipping: { amount: i % 3 === 0 ? 9.95 : 0 },
        }),
      );
      const jurSumCents = out.jurisdictions.reduce(
        (s, j) => s + Math.round(j.taxAmount.amount * 100),
        0,
      );
      const totalTaxCents = Math.round(out.totalTax.amount * 100);
      const subtotalCents = Math.round(out.subtotal.amount * 100);
      const finalCents = Math.round(out.finalAmount.amount * 100);
      expect(jurSumCents).toBe(totalTaxCents);
      expect(subtotalCents + totalTaxCents).toBe(finalCents);
    }
  });
});
