import { ChargeMode, LiabilityParty } from '../../core/country/types.js';
import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import type { ResolvedIndiaScheduleEntry } from './schedules/index.js';
import type { ResolvedIndiaParty } from './parties.js';
import { IndiaCustomerType, IndiaTaxpayerType } from './types.js';

export interface ChargeDecision {
  readonly chargeMode: ChargeMode;
  readonly liabilityParty: typeof LiabilityParty[keyof typeof LiabilityParty];
  readonly levyTax: boolean;
  readonly forceInterState?: boolean;
  readonly reason?: string;
}

export function resolveChargeMode(options: {
  readonly seller: ResolvedIndiaParty;
  readonly buyer: ResolvedIndiaParty;
  readonly schedule: ResolvedIndiaScheduleEntry;
  // Caller/app decides RCM; package does not detect 9(3)/9(4)/9(5)
  readonly reverseCharge?: boolean;
  // For SEZ / Export zero-rated supplies: IGST paid vs LUT/Bond (default false = LUT)
  readonly withPaymentOfTax?: boolean;
}): ChargeDecision {
  const { seller, buyer, schedule, reverseCharge, withPaymentOfTax } = options;

  if (seller.taxpayerType === IndiaTaxpayerType.COMPOSITION) {
    return {
      chargeMode: ChargeMode.FORWARD_CHARGE,
      liabilityParty: LiabilityParty.NONE,
      levyTax: false,
      reason: 'COMPOSITION_SELLER',
    };
  }

  if (!seller.gstRegistered && reverseCharge !== true && schedule.reverseCharge !== true) {
    return {
      chargeMode: ChargeMode.FORWARD_CHARGE,
      liabilityParty: LiabilityParty.NONE,
      levyTax: false,
      reason: 'UNREGISTERED_SELLER',
    };
  }

  if (
    buyer.customerType === IndiaCustomerType.SEZ
    || buyer.customerType === IndiaCustomerType.EXPORT
  ) {
    if (withPaymentOfTax === true && seller.gstRegistered) {
      return {
        chargeMode: ChargeMode.FORWARD_CHARGE,
        liabilityParty: LiabilityParty.SELLER,
        levyTax: true,
        forceInterState: true,
        reason: 'ZERO_RATED_WITH_IGST',
      };
    }
    return {
      chargeMode: ChargeMode.FORWARD_CHARGE,
      liabilityParty: LiabilityParty.NONE,
      levyTax: false,
      forceInterState: true,
      reason: 'ZERO_RATED_LUT',
    };
  }

  // Explicit caller flag, else schedule reverseCharge (backward compatible)
  const isReverseCharge =
    reverseCharge === true ||
    (reverseCharge !== false && schedule.reverseCharge === true);

  if (isReverseCharge) {
    if (!buyer.gstRegistered) {
      throw new TaxEngineError(
        'Reverse charge requires a registered recipient (buyer GSTIN)',
        {
          code: TaxEngineErrorCode.UNSUPPORTED_CASE,
          details: { code: schedule.code },
        },
      );
    }
    return {
      chargeMode: ChargeMode.REVERSE_CHARGE,
      liabilityParty: LiabilityParty.BUYER,
      levyTax: true,
    };
  }

  if (!seller.gstRegistered) {
    return {
      chargeMode: ChargeMode.FORWARD_CHARGE,
      liabilityParty: LiabilityParty.NONE,
      levyTax: false,
    };
  }

  return {
    chargeMode: ChargeMode.FORWARD_CHARGE,
    liabilityParty: LiabilityParty.SELLER,
    levyTax: true,
  };
}
