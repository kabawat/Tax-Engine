import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import {
  UsJurisdictionLevel,
  UsSourcingRule,
  type NormalizedUsAddress,
  type UsJurisdictionRate,
  type UsProductTaxabilityRule,
  type UsRateSourceBundle,
  type UsSourcingResolution,
} from './types.js';

function isEffectiveOn(effectiveFrom: string, effectiveTo: string | undefined, calcDate: string): boolean {
  if (calcDate < effectiveFrom) return false;
  if (effectiveTo && calcDate > effectiveTo) return false;
  return true;
}

function normalizeName(v?: string): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function matchesZip(rate: UsJurisdictionRate, zip5: string): boolean {
  if (rate.zip5) return rate.zip5 === zip5;
  if (rate.zipStart && rate.zipEnd) return zip5 >= rate.zipStart && zip5 <= rate.zipEnd;
  return false;
}

function specificityScore(rate: UsJurisdictionRate, address: NormalizedUsAddress): number {
  let score = 0;
  if (rate.zip5 && rate.zip5 === address.zip5) {
    score += 100;
  } else if (rate.zipStart && rate.zipEnd && address.zip5 >= rate.zipStart && address.zip5 <= rate.zipEnd) {
    score += 80;
  } else if (rate.zip5 || (rate.zipStart && rate.zipEnd)) {
    return -1;
  }

  if (rate.cityName) {
    if (!address.city || normalizeName(rate.cityName) !== normalizeName(address.city)) {
      return -1;
    }
    score += 40;
  }
  if (rate.countyName) {
    if (address.county && normalizeName(rate.countyName) !== normalizeName(address.county)) {
      return -1;
    }
    if (address.county) score += 20;
    else if (!rate.zip5 && !(rate.zipStart && rate.zipEnd)) {
      // County rate without ZIP match requires explicit county on address to avoid ambiguity.
      return -1;
    }
  }
  return score;
}

export function validateRateBundle(
  bundle: UsRateSourceBundle | undefined,
  calculationDate: string,
  options: { readonly allowSampleRates?: boolean; readonly requireVerifiedRateSource?: boolean } = {},
): UsRateSourceBundle {
  if (!bundle) {
    throw new TaxEngineError(
      'US sales-tax rate source bundle is missing. Fail closed: silent sample rate fallback is prohibited.',
      {
        code: TaxEngineErrorCode.NO_RULE_FOUND,
        details: { reason: 'MISSING_RATE_BUNDLE', calculationDate },
      },
    );
  }
  if (bundle.isSample && options.allowSampleRates !== true) {
    throw new TaxEngineError(
      'Sample US sales-tax rates are blocked for production calculations. Configure an approved rate source or provider.',
      {
        code: TaxEngineErrorCode.UNSUPPORTED_CASE,
        details: { reason: 'SAMPLE_RATES_PROHIBITED', sourceId: bundle.sourceId, sourceVersion: bundle.sourceVersion },
      },
    );
  }
  if (!isEffectiveOn(bundle.effectiveFrom, bundle.effectiveTo, calculationDate)) {
    throw new TaxEngineError(
      `US tax rate bundle '${bundle.sourceId}@${bundle.sourceVersion}' is not effective on ${calculationDate}.`,
      {
        code: TaxEngineErrorCode.NO_RULE_FOUND,
        details: {
          reason: 'RATE_BUNDLE_NOT_EFFECTIVE',
          sourceId: bundle.sourceId,
          sourceVersion: bundle.sourceVersion,
          effectiveFrom: bundle.effectiveFrom,
          effectiveTo: bundle.effectiveTo ?? null,
          calculationDate,
        },
      },
    );
  }
  if (bundle.expiresAt && calculationDate > bundle.expiresAt.slice(0, 10)) {
    throw new TaxEngineError(
      `US tax rate bundle '${bundle.sourceId}@${bundle.sourceVersion}' expired at ${bundle.expiresAt}.`,
      {
        code: TaxEngineErrorCode.NO_RULE_FOUND,
        details: {
          reason: 'RATE_BUNDLE_EXPIRED',
          sourceId: bundle.sourceId,
          sourceVersion: bundle.sourceVersion,
          expiresAt: bundle.expiresAt,
          calculationDate,
        },
      },
    );
  }
  return bundle;
}

export function resolveUsJurisdictions(params: {
  readonly sourcing: UsSourcingResolution;
  readonly calculationDate: string;
  readonly rateBundle: UsRateSourceBundle;
}): readonly UsJurisdictionRate[] {
  const { sourcing, calculationDate, rateBundle } = params;
  const stateCode = sourcing.taxedStateCode;

  const stateEffectiveRates = rateBundle.jurisdictions.filter(
    (r) =>
      r.country === 'US' &&
      r.stateCode.toUpperCase() === stateCode &&
      isEffectiveOn(r.effectiveFrom, r.effectiveTo, calculationDate),
  );

  if (stateEffectiveRates.length === 0) {
    throw new TaxEngineError(
      `No effective US tax jurisdiction rates found for state ${stateCode} on ${calculationDate}.`,
      {
        code: TaxEngineErrorCode.NO_RULE_FOUND,
        details: {
          reason: 'NO_STATE_RATES',
          stateCode,
          calculationDate,
          sourceVersion: rateBundle.sourceVersion,
        },
      },
    );
  }

  const pickBestForLevel = (
    level: typeof UsJurisdictionLevel[keyof typeof UsJurisdictionLevel],
    address: NormalizedUsAddress,
  ): readonly UsJurisdictionRate[] => {
    const candidates = stateEffectiveRates
      .filter((r) => r.jurisdictionLevel === level)
      .map((rate) => ({ rate, score: specificityScore(rate, address) }))
      .filter((entry) => entry.score >= 0);

    if (candidates.length === 0) {
      return [];
    }

    if (level === UsJurisdictionLevel.SPECIAL_DISTRICT) {
      // Multiple distinct special districts (transit, stadium, etc.) may apply to one ZIP.
      const byDistrictCode = new Map<string, { rate: UsJurisdictionRate; score: number }>();
      for (const entry of candidates) {
        const key = entry.rate.jurisdictionCode;
        const prev = byDistrictCode.get(key);
        if (!prev || entry.score > prev.score) {
          byDistrictCode.set(key, entry);
        } else if (entry.score === prev.score && entry.rate.ratePercent !== prev.rate.ratePercent) {
          throw new TaxEngineError(
            `Ambiguous district tax rate for ${key} at ${address.stateCode} ${address.zip5}.`,
            {
              code: TaxEngineErrorCode.AMBIGUOUS_TAX_CLASSIFICATION,
              details: { reason: 'AMBIGUOUS_DISTRICT_RATE', jurisdictionCode: key, zip5: address.zip5 },
            },
          );
        }
      }
      return [...byDistrictCode.values()].map((v) => v.rate);
    }

    let maxScore = -1;
    for (const c of candidates) {
      if (c.score > maxScore) maxScore = c.score;
    }
    const top = candidates.filter((c) => c.score === maxScore).map((c) => c.rate);

    if (top.length > 1) {
      const distinctCodes = new Set(top.map((r) => `${r.jurisdictionCode}:${r.ratePercent}`));
      if (distinctCodes.size > 1) {
        throw new TaxEngineError(
          `Ambiguous ${level} jurisdiction resolution for ${address.stateCode} ${address.zip5}${address.city ? ` (${address.city})` : ''}. Provide specific city/county/ZIP.`,
          {
            code: TaxEngineErrorCode.AMBIGUOUS_TAX_CLASSIFICATION,
            details: {
              reason: 'AMBIGUOUS_LOCAL_JURISDICTION',
              level,
              stateCode: address.stateCode,
              zip5: address.zip5,
              city: address.city ?? null,
              candidates: top.map((c) => ({
                jurisdictionCode: c.jurisdictionCode,
                jurisdictionName: c.jurisdictionName,
                ratePercent: c.ratePercent,
              })),
            },
          },
        );
      }
    }

    const first = top[0];
    return first ? [first] : [];
  };

  // Detect ambiguous local rates when ZIP matches a county/city rule requiring city disambiguation
  const zipLocalRatesWithoutCityMatch = stateEffectiveRates.filter(
    (r) =>
      r.jurisdictionLevel === UsJurisdictionLevel.CITY &&
      matchesZip(r, sourcing.taxedAddress.zip5) &&
      r.cityName &&
      !sourcing.taxedAddress.city,
  );
  if (zipLocalRatesWithoutCityMatch.length > 1) {
    throw new TaxEngineError(
      `City name is required to disambiguate local tax in ${sourcing.taxedAddress.stateCode} ZIP ${sourcing.taxedAddress.zip5}.`,
      {
        code: TaxEngineErrorCode.AMBIGUOUS_TAX_CLASSIFICATION,
        details: {
          reason: 'CITY_REQUIRED_FOR_ZIP',
          stateCode: sourcing.taxedAddress.stateCode,
          zip5: sourcing.taxedAddress.zip5,
          candidates: zipLocalRatesWithoutCityMatch.map((r) => r.cityName),
        },
      },
    );
  }

  const districtAddress =
    sourcing.rule === UsSourcingRule.MIXED
      ? sourcing.localDistrictAddress
      : sourcing.taxedAddress;

  const resolved = [
    ...pickBestForLevel(UsJurisdictionLevel.STATE, sourcing.taxedAddress),
    ...pickBestForLevel(UsJurisdictionLevel.COUNTY, sourcing.taxedAddress),
    ...pickBestForLevel(UsJurisdictionLevel.CITY, sourcing.taxedAddress),
    ...pickBestForLevel(UsJurisdictionLevel.SPECIAL_DISTRICT, districtAddress),
  ];

  if (resolved.length === 0) {
    throw new TaxEngineError(
      `No applicable jurisdiction tax rule resolved for ${sourcing.taxedAddress.stateCode} ${sourcing.taxedAddress.zip5}.`,
      {
        code: TaxEngineErrorCode.NO_RULE_FOUND,
        details: {
          reason: 'UNRESOLVED_JURISDICTION',
          stateCode: sourcing.taxedAddress.stateCode,
          zip5: sourcing.taxedAddress.zip5,
        },
      },
    );
  }

  return resolved;
}

export function resolveProductTaxabilityRule(params: {
  readonly rateBundle: UsRateSourceBundle;
  readonly stateCode: string;
  readonly taxCode?: string;
  readonly calculationDate: string;
}): UsProductTaxabilityRule | null {
  const code = String(params.taxCode ?? 'GENERAL').trim().toUpperCase();
  const state = params.stateCode.toUpperCase();
  const rules = params.rateBundle.productTaxability ?? [];

  const exact = rules.find(
    (r) =>
      r.taxCode.toUpperCase() === code &&
      r.stateCode.toUpperCase() === state &&
      isEffectiveOn(r.effectiveFrom, r.effectiveTo, params.calculationDate),
  );
  if (exact) return exact;

  return (
    rules.find(
      (r) =>
        r.taxCode.toUpperCase() === code &&
        r.stateCode.toUpperCase() === 'US' &&
        isEffectiveOn(r.effectiveFrom, r.effectiveTo, params.calculationDate),
    ) ?? null
  );
}
