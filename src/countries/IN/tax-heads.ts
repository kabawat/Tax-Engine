import { IndiaTaxHead, type IndiaTaxHead as IndiaTaxHeadType } from './types.js';
import { isUnionTerritoryWithUtgst, normalizeIndiaState } from './states.js';

export interface TaxHeadSpec {
  readonly type: IndiaTaxHeadType;
  readonly ratePercent: number;
  readonly fixedPerUnit?: number;
}

export function selectIndiaTaxHeads(options: {
  readonly supplierState: string;
  readonly placeOfSupplyState: string;
  readonly totalRatePercent: number;
  readonly forceInterState?: boolean;
}): readonly TaxHeadSpec[] {
  const supplier = normalizeIndiaState(options.supplierState);
  const pos = normalizeIndiaState(options.placeOfSupplyState);
  const total = options.totalRatePercent;

  if (total < 0 || !Number.isFinite(total)) {
    return [];
  }

  if (options.forceInterState !== true && supplier === pos) {
    const half = total / 2;
    const localHead = isUnionTerritoryWithUtgst(pos)
      ? IndiaTaxHead.UTGST
      : IndiaTaxHead.SGST;
    return [
      { type: IndiaTaxHead.CGST, ratePercent: half },
      { type: localHead, ratePercent: half },
    ];
  }

  return [{ type: IndiaTaxHead.IGST, ratePercent: total }];
}

// Append ad-valorem and/or fixed per-unit CESS when > 0 (GST heads unchanged)
export function withIndiaCessHead(
  heads: readonly TaxHeadSpec[],
  cessRatePercent: number | undefined,
  cessPerUnitAmount?: number | undefined,
): readonly TaxHeadSpec[] {
  const hasRate =
    cessRatePercent !== undefined &&
    Number.isFinite(cessRatePercent) &&
    cessRatePercent > 0;
  const hasFixed =
    cessPerUnitAmount !== undefined &&
    Number.isFinite(cessPerUnitAmount) &&
    cessPerUnitAmount > 0;
  if (!hasRate && !hasFixed) {
    return heads;
  }
  return [
    ...heads,
    {
      type: IndiaTaxHead.CESS,
      ratePercent: hasRate ? cessRatePercent : 0,
      ...(hasFixed ? { fixedPerUnit: cessPerUnitAmount } : {}),
    },
  ];
}
