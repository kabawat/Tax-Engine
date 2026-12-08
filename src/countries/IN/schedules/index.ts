import type { IndiaTaxability } from '../types.js';
import { TaxEngineError, TaxEngineErrorCode } from '../../../errors/TaxEngineError.js';
import {
  assertRateHistoryIntegrity,
  findEffectiveRatePeriod,
  isEffectiveRatePeriod,
  sortedRateHistoryDesc,
} from './rate-history.js';

export {
  assertRateHistoryIntegrity,
  findEffectiveRatePeriod,
  isEffectiveRatePeriod,
} from './rate-history.js';

export interface IndiaScheduleRatePeriod {
  readonly ratePercent: number;
  readonly taxability: IndiaTaxability;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly reverseCharge?: boolean;
  readonly cessRatePercent?: number;
  readonly cessPerUnitAmount?: number;
}

export interface IndiaScheduleVariant {
  readonly id: string;
  readonly description: string;
  readonly condition?: string;
  readonly notificationRef?: string;
  readonly isDefault?: boolean;
  readonly rateHistory: readonly IndiaScheduleRatePeriod[];
}

export type IndiaScheduleResolutionStatus = 'RESOLVED' | 'AMBIGUOUS' | 'UNRESOLVED';

// One HSN/SAC code → rate history (+ optional multi-notification variants)
export interface IndiaScheduleEntry {
  readonly code: string;
  readonly kind: 'HSN' | 'SAC';
  readonly description?: string;
  readonly rateHistory: readonly IndiaScheduleRatePeriod[];
  readonly variants?: readonly IndiaScheduleVariant[];
  readonly resolutionStatus?: 'RESOLVED' | 'AMBIGUOUS';
  readonly ambiguousReason?: string;
  readonly hasMixedChildren?: boolean;
}

export interface ResolvedIndiaScheduleVariant {
  readonly id: string;
  readonly description: string;
  readonly condition?: string;
  readonly notificationRef?: string;
  readonly isDefault?: boolean;
  readonly ratePercent: number;
  readonly taxability: IndiaTaxability;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly reverseCharge?: boolean;
  readonly cessRatePercent?: number;
  readonly cessPerUnitAmount?: number;
}

// Schedule row resolved for a calculation date
export interface ResolvedIndiaScheduleEntry {
  readonly code: string;
  readonly kind: 'HSN' | 'SAC';
  readonly description?: string;
  readonly ratePercent: number;
  readonly taxability: IndiaTaxability;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly reverseCharge?: boolean;
  readonly cessRatePercent?: number;
  readonly cessPerUnitAmount?: number;
  readonly variantId?: string;
  readonly variantDescription?: string;
  readonly notificationRef?: string;
  readonly variants?: readonly ResolvedIndiaScheduleVariant[];
  readonly resolutionStatus?: 'RESOLVED' | 'AMBIGUOUS';
}

export interface ResolveIndiaScheduleOptions {
  readonly variantId?: string;
  readonly classification?: string;
  readonly allowParentFallback?: boolean;
}

export interface ResolveIndiaScheduleOutcome {
  readonly status: IndiaScheduleResolutionStatus;
  readonly code: string;
  readonly kind: 'HSN' | 'SAC';
  readonly calculationDate: string;
  readonly matchedCode?: string;
  readonly resolved?: ResolvedIndiaScheduleEntry;
  readonly variants: readonly ResolvedIndiaScheduleVariant[];
  readonly reason?: string;
}

// O(1) index: kind:code → entry (Map or lazy shards)
export interface IndiaScheduleIndex {
  readonly size: number;
  get(key: string): IndiaScheduleEntry | undefined;
  has(key: string): boolean;
  forEach(
    callbackfn: (
      value: IndiaScheduleEntry,
      key: string,
      map: IndiaScheduleIndex,
    ) => void,
    thisArg?: unknown,
  ): void;
  entries(): IterableIterator<[string, IndiaScheduleEntry]>;
  keys(): IterableIterator<string>;
  values(): IterableIterator<IndiaScheduleEntry>;
  [Symbol.iterator](): IterableIterator<[string, IndiaScheduleEntry]>;
}

export function scheduleLookupKey(kind: 'HSN' | 'SAC', code: string): string {
  return `${kind}:${code.trim()}`;
}

export function resolveScheduleVariantsForDate(
  variants: readonly IndiaScheduleVariant[] | undefined,
  calculationDate: string,
): ResolvedIndiaScheduleVariant[] {
  if (!variants || variants.length === 0) return [];
  const out: ResolvedIndiaScheduleVariant[] = [];
  for (const variant of variants) {
    const history = variant.rateHistory.every(
      (period, index, values) =>
        index === 0 || values[index - 1]!.effectiveFrom >= period.effectiveFrom,
    )
      ? variant.rateHistory
      : sortedRateHistoryDesc(variant.rateHistory);
    const period = findEffectiveRatePeriod(history, calculationDate);
    if (period === undefined) continue;
    out.push({
      id: variant.id,
      description: variant.description,
      ...(variant.condition !== undefined ? { condition: variant.condition } : {}),
      ...(variant.notificationRef !== undefined
        ? { notificationRef: variant.notificationRef }
        : {}),
      ...(variant.isDefault !== undefined ? { isDefault: variant.isDefault } : {}),
      ratePercent: period.ratePercent,
      taxability: period.taxability,
      effectiveFrom: period.effectiveFrom,
      effectiveTo: period.effectiveTo,
      ...(period.reverseCharge !== undefined
        ? { reverseCharge: period.reverseCharge }
        : {}),
      ...(period.cessRatePercent !== undefined
        ? { cessRatePercent: period.cessRatePercent }
        : {}),
      ...(period.cessPerUnitAmount !== undefined
        ? { cessPerUnitAmount: period.cessPerUnitAmount }
        : {}),
    });
  }
  return out;
}

function toResolvedEntry(
  entry: IndiaScheduleEntry,
  period: IndiaScheduleRatePeriod,
  resolvedVariants?: readonly ResolvedIndiaScheduleVariant[],
  selectedVariant?: ResolvedIndiaScheduleVariant,
): ResolvedIndiaScheduleEntry {
  return {
    code: entry.code,
    kind: entry.kind,
    ...(entry.description !== undefined ? { description: entry.description } : {}),
    ratePercent: selectedVariant?.ratePercent ?? period.ratePercent,
    taxability: selectedVariant?.taxability ?? period.taxability,
    effectiveFrom: selectedVariant?.effectiveFrom ?? period.effectiveFrom,
    effectiveTo: selectedVariant?.effectiveTo ?? period.effectiveTo,
    ...((selectedVariant?.reverseCharge ?? period.reverseCharge) !== undefined
      ? { reverseCharge: selectedVariant?.reverseCharge ?? period.reverseCharge }
      : {}),
    ...((selectedVariant?.cessRatePercent ?? period.cessRatePercent) !== undefined
      ? { cessRatePercent: selectedVariant?.cessRatePercent ?? period.cessRatePercent }
      : {}),
    ...((selectedVariant?.cessPerUnitAmount ?? period.cessPerUnitAmount) !== undefined
      ? { cessPerUnitAmount: selectedVariant?.cessPerUnitAmount ?? period.cessPerUnitAmount }
      : {}),
    ...(selectedVariant !== undefined
      ? {
          variantId: selectedVariant.id,
          variantDescription: selectedVariant.description,
          ...(selectedVariant.notificationRef !== undefined
            ? { notificationRef: selectedVariant.notificationRef }
            : {}),
        }
      : {}),
    ...(resolvedVariants && resolvedVariants.length > 0
      ? { variants: resolvedVariants }
      : {}),
    ...(entry.resolutionStatus !== undefined
      ? { resolutionStatus: entry.resolutionStatus }
      : {}),
  };
}

function pickRatePeriod(
  entry: IndiaScheduleEntry | undefined,
  calculationDate: string,
): ResolvedIndiaScheduleEntry | undefined {
  if (entry === undefined) {
    return undefined;
  }

  const period = findEffectiveRatePeriod(entry.rateHistory, calculationDate);
  if (period === undefined) return undefined;
  const activeVariants = resolveScheduleVariantsForDate(entry.variants, calculationDate);
  return toResolvedEntry(entry, period, activeVariants);
}

function variantMatchesClassification(
  variant: ResolvedIndiaScheduleVariant,
  classification: string,
): boolean {
  const normalized = classification.trim().toUpperCase();
  if (!normalized) return false;
  if (variant.id.trim().toUpperCase() === normalized) return true;
  if (!variant.condition) return false;
  const condMatch = variant.condition.match(/classification\s*=\s*([A-Z0-9_-]+)/i);
  return condMatch ? condMatch[1]!.trim().toUpperCase() === normalized : false;
}

// Build Map index from catalog entries
export function buildScheduleIndex(
  entries: readonly IndiaScheduleEntry[],
): IndiaScheduleIndex {
  const map = new Map<string, IndiaScheduleEntry>();
  const normalizedEntries: IndiaScheduleEntry[] = [];

  for (const entry of entries) {
    assertRateHistoryIntegrity(entry.rateHistory, {
      kind: entry.kind,
      code: entry.code,
    });
    const normalizedVariants = entry.variants?.map((variant) => {
      assertRateHistoryIntegrity(variant.rateHistory, {
        kind: entry.kind,
        code: `${entry.code}#${variant.id}`,
      });
      return {
        ...variant,
        rateHistory: sortedRateHistoryDesc(variant.rateHistory),
      };
    });
    const normalized: IndiaScheduleEntry = {
      ...entry,
      rateHistory: sortedRateHistoryDesc(entry.rateHistory),
      ...(normalizedVariants && normalizedVariants.length > 0
        ? { variants: normalizedVariants }
        : {}),
    };
    normalizedEntries.push(normalized);
  }

  // Flag parents in custom indexes when active child entries diverge in rate or ambiguity
  const openRateKey = (e: IndiaScheduleEntry): string | undefined => {
    const cur = e.rateHistory.find((p) => p.effectiveTo === null);
    return cur
      ? `${cur.ratePercent}:${cur.taxability}:${cur.cessRatePercent ?? 0}:${cur.cessPerUnitAmount ?? 0}`
      : undefined;
  };

  for (const entry of normalizedEntries) {
    let hasMixedChildren = entry.hasMixedChildren;
    if (hasMixedChildren === undefined && entry.code.length < 8) {
      const children = normalizedEntries.filter(
        (other) =>
          other.kind === entry.kind
          && other.code.length > entry.code.length
          && other.code.startsWith(entry.code),
      );
      if (children.length > 0) {
        const parentKey = openRateKey(entry);
        const childKeys = new Set(
          children.map(openRateKey).filter((k): k is string => k !== undefined),
        );
        if (
          childKeys.size > 1
          || (parentKey !== undefined && childKeys.size === 1 && !childKeys.has(parentKey))
          || children.some((c) => c.resolutionStatus === 'AMBIGUOUS' || (c.variants?.length ?? 0) > 1)
        ) {
          hasMixedChildren = true;
        }
      }
    }
    map.set(scheduleLookupKey(entry.kind, entry.code), {
      ...entry,
      ...(hasMixedChildren ? { hasMixedChildren: true } : {}),
    });
  }

  return map;
}

// Exact code, then parents (8→6→4… / length-1 down to 4); shared by HSN + SAC
export function scheduleLookupCandidates(code: string): readonly string[] {
  const normalized = code.trim();
  const out: string[] = [normalized];

  if (!/^\d+$/.test(normalized)) {
    return out;
  }

  for (const len of [8, 6, 4]) {
    if (normalized.length > len) {
      const prefix = normalized.slice(0, len);
      if (!out.includes(prefix)) {
        out.push(prefix);
      }
    }
  }

  for (let len = normalized.length - 1; len >= 4; len -= 1) {
    const prefix = normalized.slice(0, len);
    if (!out.includes(prefix)) {
      out.push(prefix);
    }
  }

  return out;
}

export function hsnLookupCandidates(code: string): readonly string[] {
  return scheduleLookupCandidates(code);
}

export function sacLookupCandidates(code: string): readonly string[] {
  return scheduleLookupCandidates(code);
}

// Resolve with explicit status: RESOLVED | AMBIGUOUS | UNRESOLVED.
// Never inherits parent rate if exact entry exists (even on date miss), if parent is ambiguous,
// or if parent has divergent child rates (unless explicitly disambiguated).
export function resolveIndiaScheduleOutcome(
  code: string,
  kind: 'HSN' | 'SAC',
  calculationDate: string,
  schedule: IndiaScheduleIndex | readonly IndiaScheduleEntry[],
  options: ResolveIndiaScheduleOptions = {},
): ResolveIndiaScheduleOutcome {
  const cleanCode = code.trim();
  const index = Array.isArray(schedule)
    ? buildScheduleIndex(schedule)
    : (schedule as IndiaScheduleIndex);

  for (const candidate of scheduleLookupCandidates(cleanCode)) {
    const entry = index.get(scheduleLookupKey(kind, candidate));
    if (entry === undefined) {
      continue;
    }

    const isParentFallback = entry.code !== cleanCode;
    if (isParentFallback && options.allowParentFallback === false) {
      return {
        status: 'UNRESOLVED',
        code: cleanCode,
        kind,
        calculationDate,
        matchedCode: entry.code,
        variants: [],
        reason: 'PARENT_FALLBACK_DISABLED',
      };
    }

    const activeVariants = resolveScheduleVariantsForDate(entry.variants, calculationDate);

    if (options.variantId) {
      const targetId = options.variantId.trim().toUpperCase();
      const matched = activeVariants.find((v) => v.id.trim().toUpperCase() === targetId);
      if (!matched) {
        return {
          status: 'UNRESOLVED',
          code: cleanCode,
          kind,
          calculationDate,
          matchedCode: entry.code,
          variants: activeVariants,
          reason: `UNKNOWN_VARIANT_${options.variantId}`,
        };
      }
      const period = findEffectiveRatePeriod(entry.rateHistory, calculationDate) ?? {
        ratePercent: matched.ratePercent,
        taxability: matched.taxability,
        effectiveFrom: matched.effectiveFrom,
        effectiveTo: matched.effectiveTo,
        ...(matched.reverseCharge !== undefined ? { reverseCharge: matched.reverseCharge } : {}),
        ...(matched.cessRatePercent !== undefined ? { cessRatePercent: matched.cessRatePercent } : {}),
        ...(matched.cessPerUnitAmount !== undefined ? { cessPerUnitAmount: matched.cessPerUnitAmount } : {}),
      };
      return {
        status: 'RESOLVED',
        code: cleanCode,
        kind,
        calculationDate,
        matchedCode: entry.code,
        resolved: toResolvedEntry(entry, period, activeVariants, matched),
        variants: activeVariants,
      };
    }

    if (options.classification) {
      const matched = activeVariants.find((v) =>
        variantMatchesClassification(v, options.classification!),
      );
      if (matched) {
        const period = findEffectiveRatePeriod(entry.rateHistory, calculationDate) ?? {
          ratePercent: matched.ratePercent,
          taxability: matched.taxability,
          effectiveFrom: matched.effectiveFrom,
          effectiveTo: matched.effectiveTo,
          ...(matched.reverseCharge !== undefined ? { reverseCharge: matched.reverseCharge } : {}),
          ...(matched.cessRatePercent !== undefined ? { cessRatePercent: matched.cessRatePercent } : {}),
          ...(matched.cessPerUnitAmount !== undefined ? { cessPerUnitAmount: matched.cessPerUnitAmount } : {}),
        };
        return {
          status: 'RESOLVED',
          code: cleanCode,
          kind,
          calculationDate,
          matchedCode: entry.code,
          resolved: toResolvedEntry(entry, period, activeVariants, matched),
          variants: activeVariants,
        };
      }
    }

    if (entry.resolutionStatus === 'AMBIGUOUS') {
      return {
        status: 'AMBIGUOUS',
        code: cleanCode,
        kind,
        calculationDate,
        matchedCode: entry.code,
        variants: activeVariants,
        reason:
          entry.ambiguousReason
          ?? (isParentFallback ? 'AMBIGUOUS_PARENT_CLASSIFICATION' : 'MULTIPLE_NOTIFICATION_RATES'),
      };
    }

    if (isParentFallback && entry.hasMixedChildren) {
      return {
        status: 'AMBIGUOUS',
        code: cleanCode,
        kind,
        calculationDate,
        matchedCode: entry.code,
        variants: activeVariants,
        reason: 'HETEROGENEOUS_PARENT_HEADING',
      };
    }

    const base = pickRatePeriod(entry, calculationDate);
    if (base === undefined) {
      return {
        status: 'UNRESOLVED',
        code: cleanCode,
        kind,
        calculationDate,
        matchedCode: entry.code,
        variants: activeVariants,
        reason: 'NO_PERIOD_FOR_DATE',
      };
    }

    return {
      status: 'RESOLVED',
      code: cleanCode,
      kind,
      calculationDate,
      matchedCode: entry.code,
      resolved: base,
      variants: activeVariants,
    };
  }

  return {
    status: 'UNRESOLVED',
    code: cleanCode,
    kind,
    calculationDate,
    variants: [],
    reason: 'NOT_FOUND',
  };
}

// Resolve by kind+code. Returns undefined if unresolved or ambiguous without disambiguation.
export function resolveScheduleEntry(
  code: string,
  kind: 'HSN' | 'SAC',
  calculationDate: string,
  schedule: IndiaScheduleIndex | readonly IndiaScheduleEntry[],
  options?: ResolveIndiaScheduleOptions,
): ResolvedIndiaScheduleEntry | undefined {
  const outcome = resolveIndiaScheduleOutcome(
    code,
    kind,
    calculationDate,
    schedule,
    options,
  );
  return outcome.status === 'RESOLVED' ? outcome.resolved : undefined;
}

export interface PickIndiaScheduleCodes {
  readonly hsn?: readonly string[];
  readonly sac?: readonly string[];
}

function findScheduleEntry(
  schedule: IndiaScheduleIndex,
  kind: 'HSN' | 'SAC',
  code: string,
): IndiaScheduleEntry | undefined {
  for (const candidate of scheduleLookupCandidates(code)) {
    const hit = schedule.get(scheduleLookupKey(kind, candidate));
    if (hit !== undefined) {
      return hit;
    }
  }
  return undefined;
}

function requireScheduleEntry(
  schedule: IndiaScheduleIndex,
  kind: 'HSN' | 'SAC',
  code: string,
): IndiaScheduleEntry {
  const entry = findScheduleEntry(schedule, kind, code);
  if (entry === undefined) {
    throw new TaxEngineError(`Unknown ${kind} code: ${code.trim()}`, {
      code: TaxEngineErrorCode.NO_RULE_FOUND,
      details: { kind, code: code.trim() },
    });
  }
  return entry;
}

// Subset full schedule by HSN/SAC codes (no filter → full schedule)
export function pickIndiaSchedule(
  fullSchedule: IndiaScheduleIndex,
  codes: PickIndiaScheduleCodes = {},
): IndiaScheduleIndex {
  const { hsn, sac } = codes;
  if (hsn === undefined && sac === undefined) {
    return fullSchedule;
  }

  const out = new Map<string, IndiaScheduleEntry>();

  if (hsn !== undefined) {
    for (const raw of hsn) {
      const entry = requireScheduleEntry(fullSchedule, 'HSN', raw);
      out.set(scheduleLookupKey('HSN', entry.code), entry);
    }
  }

  if (sac !== undefined) {
    for (const raw of sac) {
      const entry = requireScheduleEntry(fullSchedule, 'SAC', raw);
      out.set(scheduleLookupKey('SAC', entry.code), entry);
    }
  }

  return out;
}
