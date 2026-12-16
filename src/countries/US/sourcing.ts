import { normalizeUsAddress } from './address.js';
import {
  UsSalesChannel,
  UsSourcingRule,
  type NormalizedUsAddress,
  type UsAddress,
  type UsSourcingResolution,
  type UsStateScopeConfig,
} from './types.js';

// Baseline intrastate sourcing classification by US state.
// Interstate transactions use DESTINATION sourcing; configured stateScopes override defaults.
const ORIGIN_INTRASTATE_STATES = new Set([
  'AZ',
  'IL',
  'MS',
  'MO',
  'NM',
  'OH',
  'PA',
  'TN',
  'TX',
  'UT',
  'VA',
]);

const MIXED_INTRASTATE_STATES = new Set(['CA']);

export function defaultIntrastateSourcingRule(stateCode: string): UsSourcingRule {
  const code = stateCode.toUpperCase();
  if (MIXED_INTRASTATE_STATES.has(code)) return UsSourcingRule.MIXED;
  if (ORIGIN_INTRASTATE_STATES.has(code)) return UsSourcingRule.ORIGIN;
  return UsSourcingRule.DESTINATION;
}

export interface ResolveUsSourcingParams {
  readonly originAddress: UsAddress;
  readonly destinationAddress?: UsAddress;
  readonly billingAddress?: UsAddress;
  readonly channel?: UsSalesChannel;
  readonly stateScopes?: readonly UsStateScopeConfig[];
}

export function resolveUsSourcing(params: ResolveUsSourcingParams): UsSourcingResolution {
  const origin = normalizeUsAddress(params.originAddress, 'seller_origin');
  const channel = params.channel ?? UsSalesChannel.POS;

  let destination: NormalizedUsAddress;
  if (params.destinationAddress) {
    destination = normalizeUsAddress(params.destinationAddress, 'buyer_destination');
  } else if (channel === UsSalesChannel.POS) {
    // Over-the-counter POS pickup takes possession at the store's physical origin.
    destination = origin;
  } else if (params.billingAddress) {
    destination = normalizeUsAddress(params.billingAddress, 'buyer_billing');
  } else {
    destination = origin;
  }

  const isInterstate = origin.stateCode !== destination.stateCode;
  if (isInterstate) {
    return {
      rule: UsSourcingRule.DESTINATION,
      reason: `Interstate sale (${origin.stateCode} -> ${destination.stateCode}) sourced to buyer destination ${destination.stateCode} (${destination.zip5}).`,
      isInterstate: true,
      originStateCode: origin.stateCode,
      destinationStateCode: destination.stateCode,
      originAddress: origin,
      destinationAddress: destination,
      taxedStateCode: destination.stateCode,
      taxedAddress: destination,
      localDistrictAddress: destination,
    };
  }

  const scope = params.stateScopes?.find(
    (s) => s.stateCode.trim().toUpperCase() === origin.stateCode,
  );
  const effectiveRule = scope?.sourcingRule ?? defaultIntrastateSourcingRule(origin.stateCode);

  if (effectiveRule === UsSourcingRule.ORIGIN) {
    return {
      rule: UsSourcingRule.ORIGIN,
      reason: `Intrastate sale in origin-sourcing state ${origin.stateCode} sourced to seller location (${origin.zip5}).`,
      isInterstate: false,
      originStateCode: origin.stateCode,
      destinationStateCode: destination.stateCode,
      originAddress: origin,
      destinationAddress: destination,
      taxedStateCode: origin.stateCode,
      taxedAddress: origin,
      localDistrictAddress: origin,
    };
  }

  if (effectiveRule === UsSourcingRule.MIXED) {
    return {
      rule: UsSourcingRule.MIXED,
      reason: `Intrastate sale in mixed-sourcing state ${origin.stateCode}: base state/county/city sourced to origin (${origin.zip5}) and district tax sourced to destination (${destination.zip5}).`,
      isInterstate: false,
      originStateCode: origin.stateCode,
      destinationStateCode: destination.stateCode,
      originAddress: origin,
      destinationAddress: destination,
      taxedStateCode: origin.stateCode,
      taxedAddress: origin,
      localDistrictAddress: destination,
    };
  }

  return {
    rule: UsSourcingRule.DESTINATION,
    reason: `Intrastate sale in destination-sourcing state ${destination.stateCode} sourced to delivery location (${destination.zip5}).`,
    isInterstate: false,
    originStateCode: origin.stateCode,
    destinationStateCode: destination.stateCode,
    originAddress: origin,
    destinationAddress: destination,
    taxedStateCode: destination.stateCode,
    taxedAddress: destination,
    localDistrictAddress: destination,
  };
}
