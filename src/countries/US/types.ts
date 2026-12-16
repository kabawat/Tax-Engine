import type { Money } from '../../models/money.js';
import type { PricingMode } from '../../models/pricing-mode.js';
import type { DiscountInput, DiscountMode } from '../../discount/types.js';
import type { TaxOutcome } from '../../core/country/types.js';

export const UsSourcingRule = {
  ORIGIN: 'ORIGIN',
  DESTINATION: 'DESTINATION',
  MIXED: 'MIXED',
} as const;
export type UsSourcingRule = (typeof UsSourcingRule)[keyof typeof UsSourcingRule];

export const UsJurisdictionLevel = {
  STATE: 'STATE',
  COUNTY: 'COUNTY',
  CITY: 'CITY',
  SPECIAL_DISTRICT: 'SPECIAL_DISTRICT',
} as const;
export type UsJurisdictionLevel =
  (typeof UsJurisdictionLevel)[keyof typeof UsJurisdictionLevel];

export const UsShippingTaxabilityMode = {
  ALWAYS: 'ALWAYS',
  NEVER: 'NEVER',
  FOLLOW_ITEMS: 'FOLLOW_ITEMS',
  SEPARATE_EXEMPT: 'SEPARATE_EXEMPT',
} as const;
export type UsShippingTaxabilityMode =
  (typeof UsShippingTaxabilityMode)[keyof typeof UsShippingTaxabilityMode];

export const UsExemptionReason = {
  RESALE: 'RESALE',
  GOVERNMENT: 'GOVERNMENT',
  NON_PROFIT: 'NON_PROFIT',
  AGRICULTURAL: 'AGRICULTURAL',
  MANUFACTURING: 'MANUFACTURING',
  EXPORT: 'EXPORT',
  DIRECT_PAY: 'DIRECT_PAY',
  OTHER: 'OTHER',
} as const;
export type UsExemptionReason =
  (typeof UsExemptionReason)[keyof typeof UsExemptionReason];

export const UsTaxOperation = {
  QUOTE: 'QUOTE',
  COMMIT: 'COMMIT',
  VOID: 'VOID',
  RETURN: 'RETURN',
  REFUND: 'REFUND',
  ADJUST: 'ADJUST',
} as const;
export type UsTaxOperation =
  (typeof UsTaxOperation)[keyof typeof UsTaxOperation];

export const UsSalesChannel = {
  POS: 'POS',
  ONLINE: 'ONLINE',
  QR_CATALOG: 'QR_CATALOG',
  B2B: 'B2B',
  INVOICE: 'INVOICE',
} as const;
export type UsSalesChannel =
  (typeof UsSalesChannel)[keyof typeof UsSalesChannel];

export interface UsAddress {
  readonly country?: string;
  readonly countryCode?: string;
  readonly line1?: string;
  readonly line2?: string;
  readonly city?: string;
  readonly county?: string;
  readonly state?: string;
  readonly stateCode?: string;
  readonly postalCode?: string;
  readonly zip?: string;
  readonly zip5?: string;
  readonly plus4?: string;
}

export interface NormalizedUsAddress {
  readonly countryCode: 'US';
  readonly line1?: string;
  readonly city?: string;
  readonly county?: string;
  readonly stateCode: string;
  readonly stateName: string;
  readonly zip5: string;
  readonly plus4?: string;
  readonly postalCode: string;
}

export interface UsRegistrationRecord {
  readonly stateCode: string;
  readonly registrationNumber: string;
  readonly registrationType?: string;
  readonly status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
  readonly effectiveFrom?: string;
  readonly effectiveTo?: string;
}

export interface UsStateScopeConfig {
  readonly stateCode: string;
  readonly enabled: boolean;
  readonly effectiveFrom: string;
  readonly effectiveTo?: string;
  readonly sourcingRule?: UsSourcingRule;
  readonly shippingTaxable?: boolean;
  readonly shippingTaxabilityMode?: UsShippingTaxabilityMode;
  readonly sellerRole?: 'DIRECT_SELLER' | 'MARKETPLACE_SELLER' | 'MARKETPLACE_FACILITATOR';
  readonly remitterParty?: 'SELLER' | 'MARKETPLACE';
  readonly hasPhysicalNexus?: boolean;
  readonly hasEconomicNexus?: boolean;
  readonly nexusEffectiveFrom?: string;
  readonly requireActiveRegistration?: boolean;
  readonly registration?: UsRegistrationRecord;
  readonly allowedChannels?: readonly UsSalesChannel[];
}

export interface UsExemptionCertificate {
  readonly certificateId?: string;
  readonly certificateNumber: string;
  readonly reason: UsExemptionReason | string;
  readonly jurisdictionCodes: readonly string[];
  readonly validFrom?: string;
  readonly validTo?: string;
  readonly status: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'PENDING_VERIFICATION';
  readonly verified?: boolean;
  readonly exemptProductTaxCodes?: readonly string[];
}

export interface UsTaxHolidayPeriod {
  readonly id: string;
  readonly name: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string;
  readonly exemptTaxCodes?: readonly string[];
  readonly maxUnitPriceCents?: number;
}

export interface UsJurisdictionRate {
  readonly country: 'US';
  readonly stateCode: string;
  readonly countyName?: string;
  readonly cityName?: string;
  readonly districtName?: string;
  readonly districtCode?: string;
  readonly zip5?: string;
  readonly zipStart?: string;
  readonly zipEnd?: string;
  readonly jurisdictionCode: string;
  readonly jurisdictionLevel: UsJurisdictionLevel;
  readonly jurisdictionName: string;
  readonly ratePercent: number;
  readonly effectiveFrom: string;
  readonly effectiveTo?: string;
  readonly sourceId: string;
  readonly sourceVersion: string;
  readonly holidayPeriods?: readonly UsTaxHolidayPeriod[];
}

export interface UsProductTaxabilityRule {
  readonly taxCode: string;
  readonly stateCode: string;
  readonly isTaxable: boolean;
  readonly overrideRatePercent?: number;
  readonly reducedRatePercent?: number;
  readonly exemptThresholdCents?: number;
  readonly capTaxableAmountCents?: number;
  readonly reason?: string;
  readonly effectiveFrom: string;
  readonly effectiveTo?: string;
}

export interface UsRateSourceBundle {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly sourceVersion: string;
  readonly effectiveFrom: string;
  readonly effectiveTo?: string;
  readonly expiresAt?: string;
  readonly isSample?: boolean;
  readonly jurisdictions: readonly UsJurisdictionRate[];
  readonly productTaxability?: readonly UsProductTaxabilityRule[];
}

export interface UsDocumentLineItem {
  readonly lineId?: string;
  readonly productId?: string;
  readonly sku?: string;
  readonly name?: string;
  readonly itemType: 'PRODUCT' | 'SERVICE';
  readonly taxCode?: string;
  readonly isTaxable?: boolean;
  readonly unitPrice: number;
  readonly quantity: number;
  readonly pricingMode: PricingMode;
  readonly discount?: DiscountInput;
  readonly isExempt?: boolean;
  readonly exemptionReason?: string;
}

export interface UsScopePolicy {
  readonly allowedStates?: readonly string[];
  readonly allowedChannels?: readonly UsSalesChannel[];
  readonly requireVerifiedRateSource?: boolean;
  readonly allowSampleRates?: boolean;
  readonly requireActiveRegistration?: boolean;
  readonly outagePolicy?: 'FAIL_CLOSED' | 'APPROVED_CACHED_BUNDLE';
}

export interface UsTaxDocumentInput {
  readonly documentId?: string;
  readonly idempotencyKey?: string;
  readonly operation?: UsTaxOperation;
  readonly calculationDate: string;
  readonly currency: 'USD';
  readonly channel?: UsSalesChannel;
  readonly discountMode?: DiscountMode;
  readonly documentDiscount?: {
    readonly amount: number;
    readonly mode?: DiscountMode;
  };
  readonly seller: {
    readonly storeId?: string;
    readonly agencyId?: string;
    readonly originAddress: UsAddress;
    readonly stateScopes?: readonly UsStateScopeConfig[];
    readonly registrations?: readonly UsRegistrationRecord[];
    readonly isMarketplaceFacilitator?: boolean;
  };
  readonly buyer?: {
    readonly customerId?: string;
    readonly customerType?: 'B2C' | 'B2B' | 'GOVERNMENT' | 'NON_PROFIT' | 'RESELLER';
    readonly billingAddress?: UsAddress;
    readonly shippingAddress?: UsAddress;
    readonly exemptionCertificate?: UsExemptionCertificate;
  };
  readonly items: readonly UsDocumentLineItem[];
  readonly shipping?: {
    readonly amount: number;
    readonly isTaxInclusive?: boolean;
    readonly taxCode?: string;
    readonly discountAmount?: number;
  };
  readonly rateBundle?: UsRateSourceBundle;
  readonly scopePolicy?: UsScopePolicy;
  readonly originalSnapshot?: UsTaxDocumentOutcome;
}

export interface UsJurisdictionTaxLine {
  readonly jurisdictionCode: string;
  readonly jurisdictionName: string;
  readonly jurisdictionLevel: UsJurisdictionLevel;
  readonly stateCode: string;
  readonly countyName?: string;
  readonly cityName?: string;
  readonly districtName?: string;
  readonly ratePercent: number;
  readonly taxableBase: Money;
  readonly taxAmount: Money;
  readonly sourcingRule: UsSourcingRule;
  readonly sourcingReason: string;
  readonly sourceId: string;
  readonly sourceVersion: string;
  readonly effectiveFrom: string;
}

export interface UsSourcingResolution {
  readonly rule: UsSourcingRule;
  readonly reason: string;
  readonly isInterstate: boolean;
  readonly originStateCode: string;
  readonly destinationStateCode: string;
  readonly originAddress: NormalizedUsAddress;
  readonly destinationAddress: NormalizedUsAddress;
  readonly taxedStateCode: string;
  readonly taxedAddress: NormalizedUsAddress;
  readonly localDistrictAddress: NormalizedUsAddress;
}

export interface UsNexusEvaluation {
  readonly stateCode: string;
  readonly inScope: boolean;
  readonly hasPhysicalNexus: boolean;
  readonly hasEconomicNexus: boolean;
  readonly hasNexus: boolean;
  readonly isRegistered: boolean;
  readonly registrationNumber?: string;
  readonly registrationStatus?: string;
  readonly taxCollectionRequired: boolean;
  readonly liabilityParty: 'SELLER' | 'MARKETPLACE' | 'NONE';
  readonly reason: string;
}

export interface UsExemptionEvaluation {
  readonly applied: boolean;
  readonly reason?: string;
  readonly certificateId?: string;
  readonly certificateNumber?: string;
  readonly status?: string;
  readonly rejectionReason?: string;
}

export interface UsDocumentLineOutcome {
  readonly lineIndex: number;
  readonly lineId?: string;
  readonly productId?: string;
  readonly itemType: 'PRODUCT' | 'SERVICE';
  readonly taxCode: string;
  readonly taxability: 'TAXABLE' | 'EXEMPT' | 'NON_TAXABLE' | 'PARTIALLY_EXEMPT';
  readonly taxabilityReason: string;
  readonly quantity: number;
  readonly grossAmount: Money;
  readonly discountAmount: Money;
  readonly taxableAmount: Money;
  readonly exemptAmount: Money;
  readonly totalTax: Money;
  readonly finalAmount: Money;
  readonly effectiveRatePercent: number;
  readonly jurisdictions: readonly UsJurisdictionTaxLine[];
}

export interface UsTaxDocumentOutcome extends Omit<TaxOutcome, 'lines'> {
  readonly operation: UsTaxOperation;
  readonly country: 'US';
  readonly currency: 'USD';
  readonly calculationDate: string;
  readonly sourcing: UsSourcingResolution;
  readonly nexus: UsNexusEvaluation;
  readonly exemption: UsExemptionEvaluation;
  readonly rateSource: {
    readonly sourceId: string;
    readonly sourceVersion: string;
    readonly effectiveFrom: string;
    readonly expiresAt?: string;
    readonly isSample: boolean;
  };
  readonly jurisdictions: readonly UsJurisdictionTaxLine[];
  readonly documentLines: readonly UsDocumentLineOutcome[];
  readonly shippingTax: {
    readonly shippingAmount: Money;
    readonly taxableShippingAmount: Money;
    readonly exemptShippingAmount: Money;
    readonly totalTax: Money;
    readonly taxabilityMode: UsShippingTaxabilityMode;
    readonly jurisdictions: readonly UsJurisdictionTaxLine[];
  };
  readonly subtotal: Money;
  readonly exemptAmount: Money;
  readonly totalDiscount: Money;
  readonly snapshotHash: string;
}
