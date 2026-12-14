import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import type {
  UsExemptionCertificate,
  UsExemptionEvaluation,
  UsNexusEvaluation,
  UsRegistrationRecord,
  UsSalesChannel,
  UsScopePolicy,
  UsStateScopeConfig,
} from './types.js';

function isWithinDates(
  from: string | undefined,
  to: string | undefined,
  calculationDate: string,
): boolean {
  if (from && calculationDate < from) return false;
  if (to && calculationDate > to) return false;
  return true;
}

export function evaluateUsScopeAndNexus(params: {
  readonly stateCode: string;
  readonly calculationDate: string;
  readonly channel: UsSalesChannel;
  readonly stateScopes?: readonly UsStateScopeConfig[];
  readonly registrations?: readonly UsRegistrationRecord[];
  readonly scopePolicy?: UsScopePolicy;
  readonly isMarketplaceFacilitator?: boolean;
}): UsNexusEvaluation {
  const stateCode = params.stateCode.trim().toUpperCase();
  const policy = params.scopePolicy ?? {};

  if (
    policy.allowedStates &&
    policy.allowedStates.length > 0 &&
    !policy.allowedStates.map((s) => s.trim().toUpperCase()).includes(stateCode)
  ) {
    throw new TaxEngineError(
      `US state '${stateCode}' is outside the approved launch tax scope.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: { reason: 'STATE_NOT_IN_LAUNCH_SCOPE', stateCode, allowedStates: policy.allowedStates },
      },
    );
  }

  if (
    policy.allowedChannels &&
    policy.allowedChannels.length > 0 &&
    !policy.allowedChannels.includes(params.channel)
  ) {
    throw new TaxEngineError(
      `Sales channel '${params.channel}' is not enabled in the approved US tax scope.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: { reason: 'CHANNEL_NOT_IN_LAUNCH_SCOPE', channel: params.channel, stateCode },
      },
    );
  }

  const scopes = params.stateScopes ?? [];
  if (scopes.length === 0) {
    throw new TaxEngineError(
      `No approved US state tax scope configuration found for ${stateCode}. Fail closed.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: { reason: 'MISSING_STATE_SCOPE_CONFIG', stateCode },
      },
    );
  }

  const stateScope = scopes.find((s) => s.stateCode.trim().toUpperCase() === stateCode);
  if (!stateScope || !stateScope.enabled) {
    throw new TaxEngineError(
      `State '${stateCode}' is not enabled in merchant tax scope configuration.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: { reason: 'STATE_SCOPE_DISABLED', stateCode },
      },
    );
  }

  if (!isWithinDates(stateScope.effectiveFrom, stateScope.effectiveTo, params.calculationDate)) {
    throw new TaxEngineError(
      `State scope for '${stateCode}' is not effective on ${params.calculationDate}.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: {
          reason: 'STATE_SCOPE_NOT_EFFECTIVE',
          stateCode,
          effectiveFrom: stateScope.effectiveFrom,
          effectiveTo: stateScope.effectiveTo ?? null,
          calculationDate: params.calculationDate,
        },
      },
    );
  }

  if (
    stateScope.allowedChannels &&
    stateScope.allowedChannels.length > 0 &&
    !stateScope.allowedChannels.includes(params.channel)
  ) {
    throw new TaxEngineError(
      `Channel '${params.channel}' is not allowed for state '${stateCode}'.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: { reason: 'STATE_CHANNEL_DISABLED', stateCode, channel: params.channel },
      },
    );
  }

  const registration =
    stateScope.registration ??
    params.registrations?.find((r) => r.stateCode.trim().toUpperCase() === stateCode);

  const isRegEffective =
    registration !== undefined &&
    registration.status === 'ACTIVE' &&
    isWithinDates(registration.effectiveFrom, registration.effectiveTo, params.calculationDate);

  const nexusEffective =
    !stateScope.nexusEffectiveFrom || params.calculationDate >= stateScope.nexusEffectiveFrom;
  const hasPhysicalNexus = Boolean(stateScope.hasPhysicalNexus) && nexusEffective;
  const hasEconomicNexus = Boolean(stateScope.hasEconomicNexus) && nexusEffective;
  const hasNexus = hasPhysicalNexus || hasEconomicNexus || isRegEffective;

  const isMarketplaceCollected =
    Boolean(params.isMarketplaceFacilitator) ||
    stateScope.sellerRole === 'MARKETPLACE_FACILITATOR' ||
    stateScope.remitterParty === 'MARKETPLACE';

  const requireRegistration =
    stateScope.requireActiveRegistration ?? policy.requireActiveRegistration ?? true;

  if (hasNexus && !isRegEffective && requireRegistration && !isMarketplaceCollected) {
    throw new TaxEngineError(
      `Merchant has tax nexus in '${stateCode}' on ${params.calculationDate} without an active effective tax registration.`,
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: {
          reason: 'ACTIVE_REGISTRATION_REQUIRED',
          stateCode,
          registrationStatus: registration?.status ?? 'MISSING',
          calculationDate: params.calculationDate,
        },
      },
    );
  }

  if (!hasNexus) {
    return {
      stateCode,
      inScope: true,
      hasPhysicalNexus: false,
      hasEconomicNexus: false,
      hasNexus: false,
      isRegistered: isRegEffective,
      ...(registration?.registrationNumber ? { registrationNumber: registration.registrationNumber } : {}),
      ...(registration?.status ? { registrationStatus: registration.status } : {}),
      taxCollectionRequired: false,
      liabilityParty: 'NONE',
      reason: `No physical/economic nexus or active registration in ${stateCode} on ${params.calculationDate}.`,
    };
  }

  return {
    stateCode,
    inScope: true,
    hasPhysicalNexus,
    hasEconomicNexus,
    hasNexus: true,
    isRegistered: isRegEffective,
    ...(registration?.registrationNumber ? { registrationNumber: registration.registrationNumber } : {}),
    ...(registration?.status ? { registrationStatus: registration.status } : {}),
    taxCollectionRequired: !isMarketplaceCollected,
    liabilityParty: isMarketplaceCollected ? 'MARKETPLACE' : 'SELLER',
    reason: isMarketplaceCollected
      ? `Marketplace facilitator collects and remits tax for ${stateCode}.`
      : `Seller holds ${hasPhysicalNexus ? 'physical' : hasEconomicNexus ? 'economic' : 'registered'} nexus and active registration in ${stateCode}.`,
  };
}

export function evaluateUsExemption(params: {
  readonly certificate?: UsExemptionCertificate;
  readonly stateCode: string;
  readonly calculationDate: string;
  readonly strictInvalidCertificate?: boolean;
}): UsExemptionEvaluation {
  const cert = params.certificate;
  if (!cert) {
    return { applied: false };
  }

  const stateCode = params.stateCode.trim().toUpperCase();
  if (cert.status === 'REVOKED') {
    if (params.strictInvalidCertificate) {
      throw new TaxEngineError(`Exemption certificate '${cert.certificateNumber}' has been revoked.`, {
        code: TaxEngineErrorCode.INVALID_INPUT,
        details: { reason: 'EXEMPTION_REVOKED', certificateNumber: cert.certificateNumber },
      });
    }
    return {
      applied: false,
      certificateNumber: cert.certificateNumber,
      ...(cert.certificateId ? { certificateId: cert.certificateId } : {}),
      status: cert.status,
      rejectionReason: 'REVOKED',
    };
  }

  if (cert.status !== 'ACTIVE') {
    return {
      applied: false,
      certificateNumber: cert.certificateNumber,
      ...(cert.certificateId ? { certificateId: cert.certificateId } : {}),
      status: cert.status,
      rejectionReason: `STATUS_${cert.status}`,
    };
  }

  if (!isWithinDates(cert.validFrom, cert.validTo, params.calculationDate)) {
    return {
      applied: false,
      certificateNumber: cert.certificateNumber,
      ...(cert.certificateId ? { certificateId: cert.certificateId } : {}),
      status: 'EXPIRED',
      rejectionReason: 'OUTSIDE_VALIDITY_DATES',
    };
  }

  const jurisdictions = cert.jurisdictionCodes.map((j) => j.trim().toUpperCase());
  if (!jurisdictions.includes('US') && !jurisdictions.includes(stateCode)) {
    return {
      applied: false,
      certificateNumber: cert.certificateNumber,
      ...(cert.certificateId ? { certificateId: cert.certificateId } : {}),
      status: cert.status,
      rejectionReason: `NOT_VALID_FOR_${stateCode}`,
    };
  }

  return {
    applied: true,
    reason: String(cert.reason),
    certificateNumber: cert.certificateNumber,
    ...(cert.certificateId ? { certificateId: cert.certificateId } : {}),
    status: cert.status,
  };
}
