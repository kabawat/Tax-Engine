import { IndiaTaxability, type IndiaTaxability as IndiaTaxabilityType } from '../types.js';
import type { ResolvedIndiaScheduleEntry } from './index.js';

export interface IndiaConditionalTaxAttributes {
  readonly unitAmount?: number;
  readonly unitWeightGrams?: number;
  readonly isPrePackaged?: boolean;
  readonly isBranded?: boolean;
  readonly classification?: string;
}

export interface IndiaConditionalRuleCondition {
  readonly minUnitAmount?: number;
  readonly maxUnitAmount?: number;
  readonly minUnitAmountExclusive?: number;
  readonly maxUnitWeightGrams?: number;
  readonly minUnitWeightGramsExclusive?: number;
  readonly isPrePackaged?: boolean;
  readonly isBranded?: boolean;
  readonly classification?: string;
}

export interface IndiaConditionalRule {
  readonly id: string;
  readonly kind: 'HSN' | 'SAC';
  readonly codePrefixes: readonly string[];
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly conditions: IndiaConditionalRuleCondition;
  readonly ratePercent: number;
  readonly taxability: IndiaTaxabilityType;
  readonly cessRatePercent?: number;
  readonly cessPerUnitAmount?: number;
  readonly description: string;
}

export interface ConditionalRateResolution extends ResolvedIndiaScheduleEntry {
  readonly appliedRuleId?: string;
  readonly appliedRuleDescription?: string;
}

/**
 * Verified statutory CBIC conditional rate rules for HSN headings present in the shipped schedule.
 */
export const DEFAULT_INDIA_CONDITIONAL_RULES: readonly IndiaConditionalRule[] = [
  {
    id: 'FOOTWEAR_UPTO_2500_2025',
    kind: 'HSN',
    codePrefixes: ['6401', '6402', '6403', '6404', '6405'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { maxUnitAmount: 2500 },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Footwear of sale value not exceeding Rs.2500 per pair',
  },
  {
    id: 'FOOTWEAR_ABOVE_2500_2025',
    kind: 'HSN',
    codePrefixes: ['6401', '6402', '6403', '6404', '6405'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { minUnitAmountExclusive: 2500 },
    ratePercent: 18,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Footwear of sale value exceeding Rs.2500 per pair',
  },
  {
    id: 'FOOD_STAPLES_PREPACKAGED_UPTO_25KG',
    kind: 'HSN',
    codePrefixes: ['0403', '1001', '1006'],
    effectiveFrom: '2022-07-18',
    effectiveTo: null,
    conditions: { isPrePackaged: true, maxUnitWeightGrams: 25000 },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Pre-packaged and labelled food staples up to 25 kg',
  },
  {
    id: 'FOOD_STAPLES_LOOSE_OR_OVER_25KG',
    kind: 'HSN',
    codePrefixes: ['0403', '1001', '1006'],
    effectiveFrom: '2022-07-18',
    effectiveTo: null,
    conditions: { isPrePackaged: false },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Unpackaged / loose essential food staples',
  },
  {
    id: 'FOOD_STAPLES_BULK_OVER_25KG',
    kind: 'HSN',
    codePrefixes: ['0403', '1001', '1006'],
    effectiveFrom: '2022-07-18',
    effectiveTo: null,
    conditions: { minUnitWeightGramsExclusive: 25000 },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Food staple packages exceeding 25 kg outside Legal Metrology pre-packaged rule',
  },
  {
    id: 'PLASTIC_FEEDING_BOTTLES_PRE_2025',
    kind: 'HSN',
    codePrefixes: ['3926'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    conditions: { classification: 'FEEDING_BOTTLES' },
    ratePercent: 12,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Feeding bottles under heading 3926 prior to 22-Sep-2025 rate rationalisation',
  },
  {
    id: 'PLASTIC_FEEDING_BOTTLES_2025',
    kind: 'HSN',
    codePrefixes: ['3926'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'FEEDING_BOTTLES' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Feeding bottles under heading 3926 at 5% concessional slab',
  },
  {
    id: 'PLASTIC_BEADS_2025',
    kind: 'HSN',
    codePrefixes: ['3926'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'PLASTIC_BEADS' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Plastic beads under heading 3926 at 5% concessional slab',
  },
  {
    id: 'PLASTIC_BANGLES_EXEMPT',
    kind: 'HSN',
    codePrefixes: ['3926'],
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    conditions: { classification: 'PLASTIC_BANGLES' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Plastic bangles exempt from GST',
  },
  {
    id: 'EXERCISE_BOOKS_NOTEBOOKS_EXEMPT_2025',
    kind: 'HSN',
    codePrefixes: ['4820'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'EXERCISE_BOOKS' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Exercise books, graph books, laboratory note books and notebooks under 4820',
  },
  {
    id: 'GLASS_LAMP_GLOBES_CHIMNEYS_PRE_2017_11',
    kind: 'HSN',
    codePrefixes: ['7020'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2017-11-14',
    conditions: { classification: 'LAMP_GLOBES_OR_CHIMNEYS' },
    ratePercent: 12,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Glass globes/chimneys for lamps and lanterns prior to 15-Nov-2017',
  },
  {
    id: 'GLASS_LAMP_GLOBES_CHIMNEYS_2025',
    kind: 'HSN',
    codePrefixes: ['7020'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'LAMP_GLOBES_OR_CHIMNEYS' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Glass globes, founts and chimneys for lamps and lanterns under 7020',
  },
  {
    id: 'ANIMAL_SHOE_NAILS_2025',
    kind: 'HSN',
    codePrefixes: ['7317'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'ANIMAL_SHOE_NAILS' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Animal shoe nails under heading 7317',
  },
  {
    id: 'AIRCRAFT_ENGINES_CONCESSIONAL',
    kind: 'HSN',
    codePrefixes: ['8411'],
    effectiveFrom: '2017-11-15',
    effectiveTo: null,
    conditions: { classification: 'AIRCRAFT_ENGINES' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Aircraft engines under heading 8411',
  },
  {
    id: 'HAND_OPERATED_RUBBER_ROLLER_2018',
    kind: 'HSN',
    codePrefixes: ['8420'],
    effectiveFrom: '2018-07-27',
    effectiveTo: '2025-09-21',
    conditions: { classification: 'HAND_OPERATED_RUBBER_ROLLER' },
    ratePercent: 12,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Hand operated rubber roller under 8420 prior to 22-Sep-2025',
  },
  {
    id: 'HAND_OPERATED_RUBBER_ROLLER_2025',
    kind: 'HSN',
    codePrefixes: ['8420'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'HAND_OPERATED_RUBBER_ROLLER' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Hand operated rubber roller under 8420 at 5% concessional slab',
  },
  {
    id: 'HAND_SPINNING_CHARKHA_EXEMPT',
    kind: 'HSN',
    codePrefixes: ['8445'],
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    conditions: { classification: 'HAND_SPINNING_CHARKHA' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Hand-operated charkha / spinning wheel under heading 8445',
  },
  {
    id: 'HANDLOOM_EXEMPT',
    kind: 'HSN',
    codePrefixes: ['8446'],
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    conditions: { classification: 'HANDLOOM' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Handloom weaving machinery under heading 8446',
  },
  {
    id: 'COMPOSTING_MACHINES_2025',
    kind: 'HSN',
    codePrefixes: ['8479'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'COMPOSTING_MACHINES' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Composting machines under heading 8479',
  },
  {
    id: 'EV_CHARGING_STATION_CONCESSIONAL',
    kind: 'HSN',
    codePrefixes: ['8504'],
    effectiveFrom: '2019-08-01',
    effectiveTo: null,
    conditions: { classification: 'EV_CHARGER' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Electric vehicle chargers and charging stations under heading 8504',
  },
  {
    id: 'DRONE_HIGH_PERF_BATTERIES_EXEMPT_2025',
    kind: 'HSN',
    codePrefixes: ['8506'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'DRONE_HIGH_PERFORMANCE_BATTERY' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'High performance batteries for drones and specialised equipment under 8506',
  },
  {
    id: 'FLIGHT_MOTION_SIMULATOR_EXEMPT_2025',
    kind: 'HSN',
    codePrefixes: ['8536'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'FLIGHT_MOTION_SIMULATOR' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Flight Motion Simulator and its parts under 8536',
  },
  {
    id: 'PERSONAL_USE_AIRCRAFT_PRE_2025',
    kind: 'HSN',
    codePrefixes: ['8802'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    conditions: { classification: 'PERSONAL_USE_AIRCRAFT' },
    ratePercent: 28,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Aircraft for personal use under 8802 prior to 22-Sep-2025',
  },
  {
    id: 'PERSONAL_USE_AIRCRAFT_2025',
    kind: 'HSN',
    codePrefixes: ['8802'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'PERSONAL_USE_AIRCRAFT' },
    ratePercent: 40,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Aircraft for personal use under 8802 at 40% demerit slab',
  },
  {
    id: 'CORRECTIVE_SPECTACLES_2025',
    kind: 'HSN',
    codePrefixes: ['9004'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'CORRECTIVE_SPECTACLES' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Corrective spectacles (other than goggles) under heading 9004',
  },
  {
    id: 'NATURAL_MENTHOL_PRE_2025',
    kind: 'HSN',
    codePrefixes: ['2906'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    conditions: { classification: 'NATURAL_MENTHOL' },
    ratePercent: 12,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Natural menthol and mentha oil derivatives prior to 22-Sep-2025',
  },
  {
    id: 'NATURAL_MENTHOL_2025',
    kind: 'HSN',
    codePrefixes: ['2906'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'NATURAL_MENTHOL' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Natural menthol and mentha oil derivatives under 9/2025-CT(R) Sch I',
  },
  {
    id: 'GIBBERELLIC_ACID_PRE_2025',
    kind: 'HSN',
    codePrefixes: ['2932'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    conditions: { classification: 'GIBBERELLIC_ACID' },
    ratePercent: 12,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Gibberellic acid prior to 22-Sep-2025',
  },
  {
    id: 'GIBBERELLIC_ACID_2025',
    kind: 'HSN',
    codePrefixes: ['2932'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { classification: 'GIBBERELLIC_ACID' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Gibberellic acid agricultural plant growth regulator under 9/2025-CT(R) Sch I',
  },
  {
    id: 'RAKHI_NON_PRECIOUS_EXEMPT',
    kind: 'HSN',
    codePrefixes: ['6307'],
    effectiveFrom: '2018-07-27',
    effectiveTo: null,
    conditions: { classification: 'RAKHI_NON_PRECIOUS' },
    ratePercent: 0,
    taxability: IndiaTaxability.EXEMPT,
    description: 'Rakhi (other than those made of precious/semi-precious stones)',
  },
  {
    id: 'SACKS_NATURAL_FIBRE_5',
    kind: 'HSN',
    codePrefixes: ['6305'],
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    conditions: { classification: 'NATURAL_FIBRE_SACK' },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Sacks and bags of cotton, jute or natural textile fibres (<= threshold)',
  },
  {
    id: 'SACKS_PLASTIC_FIBC_18',
    kind: 'HSN',
    codePrefixes: ['6305'],
    effectiveFrom: '2017-07-01',
    effectiveTo: null,
    conditions: { classification: 'PLASTIC_FIBC_SACK' },
    ratePercent: 18,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Flexible Intermediate Bulk Containers (FIBC) and sacks of man-made strip/plastic',
  },
  {
    id: 'APPAREL_MADEUPS_UPTO_1000_PRE_2025',
    kind: 'HSN',
    codePrefixes: ['61', '62', '6301', '6302', '6303', '6304', '6306', '6307', '6308'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    conditions: { maxUnitAmount: 1000 },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Apparel and made-up textile articles of sale value not exceeding Rs.1000 per piece prior to 22-Sep-2025',
  },
  {
    id: 'APPAREL_MADEUPS_ABOVE_1000_PRE_2025',
    kind: 'HSN',
    codePrefixes: ['61', '62', '6301', '6302', '6303', '6304', '6306', '6307', '6308'],
    effectiveFrom: '2017-07-01',
    effectiveTo: '2025-09-21',
    conditions: { minUnitAmountExclusive: 1000 },
    ratePercent: 12,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Apparel and made-up textile articles of sale value exceeding Rs.1000 per piece prior to 22-Sep-2025',
  },
  {
    id: 'APPAREL_MADEUPS_UPTO_2500_2025',
    kind: 'HSN',
    codePrefixes: ['61', '62', '6301', '6302', '6303', '6304', '6306', '6307', '6308'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { maxUnitAmount: 2500 },
    ratePercent: 5,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Apparel and made-up textile articles of sale value not exceeding Rs.2500 per piece under 9/2025-CT(R)',
  },
  {
    id: 'APPAREL_MADEUPS_ABOVE_2500_2025',
    kind: 'HSN',
    codePrefixes: ['61', '62', '6301', '6302', '6303', '6304', '6306', '6307', '6308'],
    effectiveFrom: '2025-09-22',
    effectiveTo: null,
    conditions: { minUnitAmountExclusive: 2500 },
    ratePercent: 18,
    taxability: IndiaTaxability.TAXABLE,
    description: 'Apparel and made-up textile articles of sale value exceeding Rs.2500 per piece under 9/2025-CT(R)',
  },
];

function isDateWithinPeriod(date: string, from: string, to: string | null): boolean {
  if (date < from) return false;
  if (to !== null && date > to) return false;
  return true;
}

function matchesConditions(
  conditions: IndiaConditionalRuleCondition,
  attributes: IndiaConditionalTaxAttributes,
): boolean {
  if (conditions.minUnitAmount !== undefined) {
    if (attributes.unitAmount === undefined || !Number.isFinite(attributes.unitAmount)) return false;
    if (attributes.unitAmount < conditions.minUnitAmount) return false;
  }
  if (conditions.maxUnitAmount !== undefined) {
    if (attributes.unitAmount === undefined || !Number.isFinite(attributes.unitAmount)) return false;
    if (attributes.unitAmount > conditions.maxUnitAmount) return false;
  }
  if (conditions.minUnitAmountExclusive !== undefined) {
    if (attributes.unitAmount === undefined || !Number.isFinite(attributes.unitAmount)) return false;
    if (attributes.unitAmount <= conditions.minUnitAmountExclusive) return false;
  }
  if (conditions.maxUnitWeightGrams !== undefined && attributes.unitWeightGrams !== undefined) {
    if (!Number.isFinite(attributes.unitWeightGrams) || attributes.unitWeightGrams > conditions.maxUnitWeightGrams) {
      return false;
    }
  }
  if (conditions.minUnitWeightGramsExclusive !== undefined) {
    if (attributes.unitWeightGrams === undefined || !Number.isFinite(attributes.unitWeightGrams)) return false;
    if (attributes.unitWeightGrams <= conditions.minUnitWeightGramsExclusive) return false;
  }
  if (conditions.isPrePackaged !== undefined) {
    if (attributes.isPrePackaged === undefined || attributes.isPrePackaged !== conditions.isPrePackaged) {
      return false;
    }
  }
  if (conditions.isBranded !== undefined) {
    if (attributes.isBranded === undefined || attributes.isBranded !== conditions.isBranded) {
      return false;
    }
  }
  if (conditions.classification !== undefined) {
    if (
      !attributes.classification
      || attributes.classification.trim().toUpperCase() !== conditions.classification.trim().toUpperCase()
    ) {
      return false;
    }
  }
  return true;
}

export function ruleUsesUnitAmount(
  kind: 'HSN' | 'SAC',
  code: string,
  calculationDate: string,
  rules: readonly IndiaConditionalRule[] = DEFAULT_INDIA_CONDITIONAL_RULES,
): boolean {
  const cleanCode = code.trim();
  return rules.some(
    (rule) =>
      rule.kind === kind
      && isDateWithinPeriod(calculationDate, rule.effectiveFrom, rule.effectiveTo)
      && rule.codePrefixes.some((prefix) => cleanCode.startsWith(prefix))
      && (
        rule.conditions.minUnitAmount !== undefined
        || rule.conditions.maxUnitAmount !== undefined
        || rule.conditions.minUnitAmountExclusive !== undefined
      ),
  );
}

export function applyConditionalIndiaTaxRules(options: {
  readonly resolved: ResolvedIndiaScheduleEntry;
  readonly calculationDate: string;
  readonly attributes?: IndiaConditionalTaxAttributes;
  readonly rules?: readonly IndiaConditionalRule[];
}): ConditionalRateResolution {
  const { resolved, calculationDate, attributes, rules = DEFAULT_INDIA_CONDITIONAL_RULES } = options;
  if (!attributes) return resolved;

  const cleanCode = resolved.code.trim();
  const candidates = rules.filter(
    (rule) =>
      rule.kind === resolved.kind
      && isDateWithinPeriod(calculationDate, rule.effectiveFrom, rule.effectiveTo)
      && rule.codePrefixes.some((prefix) => cleanCode.startsWith(prefix)),
  );

  // Evaluate more restrictive / packaging+weight rules before pure weight or price rules deterministically
  for (const rule of candidates) {
    if (matchesConditions(rule.conditions, attributes)) {
      return {
        ...resolved,
        ratePercent: rule.ratePercent,
        taxability: rule.taxability,
        effectiveFrom: rule.effectiveFrom,
        effectiveTo: rule.effectiveTo,
        ...(rule.cessRatePercent !== undefined ? { cessRatePercent: rule.cessRatePercent } : {}),
        ...(rule.cessPerUnitAmount !== undefined ? { cessPerUnitAmount: rule.cessPerUnitAmount } : {}),
        appliedRuleId: rule.id,
        appliedRuleDescription: rule.description,
      };
    }
  }

  return resolved;
}
