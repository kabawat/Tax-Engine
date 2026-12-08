import type { Money } from '../../models/money.js';
import type { PricingMode } from '../../models/pricing-mode.js';
import type { DiscountInput, DiscountMode } from '../../discount/types.js';
import type { PlaceOfSupplyRule } from './place-of-supply/index.js';
import type { ServiceFamilyRule } from './place-of-supply/service-family-rules.js';
import type { IndiaConditionalRule, IndiaConditionalTaxAttributes } from './schedules/conditional-rules.js';
import type { IndiaScheduleEntry, IndiaScheduleIndex } from './schedules/index.js';
import type { IndiaCustomerType, IndiaTaxpayerType } from './types.js';

export const StateCodeSource = {
  GSTIN: 'GSTIN',
  STATE: 'STATE',
} as const;

export type StateCodeSource = (typeof StateCodeSource)[keyof typeof StateCodeSource];

export interface IndiaTaxConfig {
  readonly stateCodeSource?: StateCodeSource;
  readonly discountMode?: DiscountMode;
  // HSN/SAC schedule (defaults to full)
  readonly schedule?: IndiaScheduleIndex | readonly IndiaScheduleEntry[];
  // Override SAC-family PoS table (ignored when placeOfSupplyRules is set)
  readonly serviceFamilyRules?: readonly ServiceFamilyRule[];
  // Full PoS rule list override
  readonly placeOfSupplyRules?: readonly PlaceOfSupplyRule[];
  // Conditional GST rules override/extension (defaults to statutory rules)
  readonly conditionalRules?: readonly IndiaConditionalRule[];
}

export interface IndiaParty {
  readonly state?: string;
  readonly gstin?: string;
  readonly taxpayerType?: IndiaTaxpayerType;
  readonly customerType?: IndiaCustomerType;
}

export interface ResolvedIndiaParty {
  readonly state: string;
  readonly gstRegistered: boolean;
  readonly stateSource: StateCodeSource;
  readonly gstin?: string;
  readonly taxpayerType?: IndiaTaxpayerType;
  readonly customerType?: IndiaCustomerType;
}

export interface IndiaItemInput {
  readonly type: 'PRODUCT' | 'SERVICE';
  readonly hsn?: string;
  readonly sac?: string;
  readonly amount: Money;
  readonly quantity: number;
  readonly pricingMode: PricingMode;
  readonly discount?: DiscountInput;
  readonly placeOfSupplyState?: string;
  readonly deliveryState?: string;
  readonly reverseCharge?: boolean;
  readonly cessRatePercent?: number;
  readonly cessPerUnitAmount?: number;
  readonly variantId?: string;
  readonly attributes?: IndiaConditionalTaxAttributes;
}

export interface IndiaTaxInput {
  readonly seller: IndiaParty;
  readonly buyer: IndiaParty;
  readonly items: readonly IndiaItemInput[];
  readonly calculationDate: string;
  readonly documentType?: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'ADVANCE';
  readonly reverseCharge?: boolean;
  readonly withPaymentOfTax?: boolean;
}
