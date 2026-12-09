import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IndiaTaxability,
  Tax,
  TaxEngineErrorCode,
} from '../src/index.js';
import {
  INDIA_FULL_SCHEDULE,
  INDIA_FULL_SCHEDULE_INDEX,
  resolveIndiaScheduleOutcome,
  searchIndiaSchedule,
  validateIndiaGstRate,
} from '../src/in/schedule.js';
import { buildScheduleIndex } from '../src/countries/IN/schedules/index.js';

const PLACEHOLDER_DESC_PATTERN = /^(omitted|-+|nil)$/i;
function isUsableDescription(value: string): boolean {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > 0 && !PLACEHOLDER_DESC_PATTERN.test(clean);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const CLEAR_SYNC_SCRIPT = join(HERE, '../scripts/sync-schedule-from-clear.mjs');
const HAS_CLEAR_SYNC_SCRIPT = existsSync(CLEAR_SYNC_SCRIPT);
const CBIC_REGISTRY = JSON.parse(
  readFileSync(join(HERE, '../src/countries/IN/schedules/cbic-notifications.json'), 'utf8'),
);

const LEGAL_12_PERCENT_BRICK_CODES = new Set([
  '6815',
  '69010010',
  '690410',
  '69041000',
  '690510',
  '69051000',
]);

describe('Indian GST Dataset-Wide Audit & Reconciliation Invariants', () => {
  it('ensures zero empty, omitted, or placeholder descriptions across all HSN and SAC entries', () => {
    const invalid: string[] = [];
    for (const entry of INDIA_FULL_SCHEDULE) {
      if (!isUsableDescription(entry.description ?? '')) {
        invalid.push(`${entry.kind}:${entry.code}`);
      }
    }
    expect(invalid).toEqual([]);
  });

  it('ensures zero stale 28% active slabs and only CBIC-verified 12% special brick scheme entries remain', () => {
    const active28: string[] = [];
    const unexpected12: string[] = [];
    for (const entry of INDIA_FULL_SCHEDULE) {
      if (entry.resolutionStatus === 'AMBIGUOUS') continue;
      const open = entry.rateHistory.find((p) => p.effectiveTo === null);
      if (!open) continue;
      if (open.ratePercent === 28) active28.push(`${entry.kind}:${entry.code}`);
      if (entry.kind === 'HSN' && open.ratePercent === 12 && !LEGAL_12_PERCENT_BRICK_CODES.has(entry.code)) {
        unexpected12.push(entry.code);
      }
    }
    expect(active28).toEqual([]);
    expect(unexpected12).toEqual([]);
  });

  it('ensures SAC 9984 telecom/broadcasting heading uses 18% standard slab and 9972 has official descriptions', () => {
    const sac9984 = INDIA_FULL_SCHEDULE.filter((e) => e.kind === 'SAC' && e.code.startsWith('9984'));
    expect(sac9984.length).toBe(28);
    for (const entry of sac9984) {
      const open = entry.rateHistory.find((p) => p.effectiveTo === null);
      expect(open?.ratePercent, `SAC ${entry.code}`).toBe(18);
    }

    const sac9972 = INDIA_FULL_SCHEDULE.filter((e) => e.kind === 'SAC' && e.code.startsWith('9972'));
    expect(sac9972.length).toBe(9);
    for (const entry of sac9972) {
      expect(entry.description?.trim().length).toBeGreaterThan(10);
    }
  });

  it('ensures no 6-digit HSN subheading carries a pre-2025 rate while all 8-digit children moved post-2025-09-22', () => {
    const overrides = new Set(
      (CBIC_REGISTRY.entries ?? [])
        .filter((e: { kind: string }) => e.kind === 'HSN')
        .map((e: { code: string }) => e.code),
    );
    const byCode = new Map(
      INDIA_FULL_SCHEDULE.filter((e) => e.kind === 'HSN').map((e) => [e.code, e]),
    );
    const stale: string[] = [];
    for (const [code, parent] of byCode.entries()) {
      if (code.length !== 6 || overrides.has(code)) continue;
      const pOpen = parent.rateHistory.find((p) => p.effectiveTo === null);
      if (!pOpen || pOpen.effectiveFrom >= '2025-09-22') continue;
      const children = [...byCode.values()].filter((c) => c.code.length === 8 && c.code.startsWith(code));
      if (!children.length) continue;
      const cOpens = children.map((c) => c.rateHistory.find((p) => p.effectiveTo === null));
      if (cOpens.every((o) => o && o.effectiveFrom >= '2025-09-22')) {
        const uniq = new Set(cOpens.map((o) => `${o!.ratePercent}:${o!.taxability}`));
        if (uniq.size === 1 && `${pOpen.ratePercent}:${pOpen.taxability}` !== [...uniq][0]) {
          stale.push(code);
        }
      }
    }
    expect(stale).toEqual([]);
  });
});

describe('Multi-Notification Variants, Ambiguity Refusal & Parent-Child Safety', () => {
  const engine = new Tax('IN', { stateCodeSource: 'GSTIN' });

  it('resolves HSN 3926 general heading (18%) alongside variantId, classification, and historical dates', () => {
    const search = searchIndiaSchedule({ query: '3926', kind: 'HSN', calculationDate: '2026-04-01', limit: 5 });
    expect(search.items[0]?.code).toBe('3926');
    expect(search.items[0]?.resolvedRate?.ratePercent).toBe(18);
    expect(search.items[0]?.variants?.length).toBe(4);

    // Selecting Feeding Bottles via variantId
    const byVariant = engine.calculate({
      seller: { gstin: '27AABCU9603R1ZN' },
      buyer: { gstin: '27AABCU9603R1ZN' },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '3926',
        variantId: 'FEEDING_BOTTLES',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: 'EXCLUSIVE',
      }],
    });
    expect(byVariant.totalTax.amount).toBe(50);

    // Historical rate before 22-Sep-2025 for Feeding Bottles was 12%
    const historicalBottle = validateIndiaGstRate({
      kind: 'HSN',
      code: '3926',
      variantId: 'FEEDING_BOTTLES',
      calculationDate: '2024-04-01',
    });
    expect(historicalBottle.ratePercent).toBe(12);

    // Exempt classification under same HSN 3926
    const bangle = engine.calculate({
      seller: { gstin: '27AABCU9603R1ZN' },
      buyer: { gstin: '27AABCU9603R1ZN' },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '3926',
        attributes: { classification: 'PLASTIC_BANGLES' },
        amount: { amount: 500, currency: 'INR' },
        quantity: 1,
        pricingMode: 'EXCLUSIVE',
      }],
    });
    expect(bangle.taxability).toBe(IndiaTaxability.EXEMPT);
    expect(bangle.totalTax.amount).toBe(0);
  });

  it('refuses to guess on AMBIGUOUS headings without variantId/classification and fails explicitly', () => {
    const outcome = resolveIndiaScheduleOutcome('2106', 'HSN', '2026-04-01', INDIA_FULL_SCHEDULE_INDEX);
    expect(outcome.status).toBe('AMBIGUOUS');
    expect(outcome.variants.length).toBeGreaterThanOrEqual(4);

    // Search exposes AMBIGUOUS status + candidates without fabricating resolvedRate
    const search = searchIndiaSchedule({ code: '2106', kind: 'HSN', calculationDate: '2026-04-01', limit: 1 });
    expect(search.items[0]?.resolutionStatus).toBe('AMBIGUOUS');
    expect(search.items[0]?.resolvedRate).toBeUndefined();
    expect(search.items[0]?.variants?.length).toBeGreaterThanOrEqual(4);

    expect(() =>
      engine.calculate({
        seller: { gstin: '27AABCU9603R1ZN' },
        buyer: { gstin: '27AABCU9603R1ZN' },
        calculationDate: '2026-04-01',
        items: [{
          type: 'PRODUCT',
          hsn: '2106',
          amount: { amount: 1000, currency: 'INR' },
          quantity: 1,
          pricingMode: 'EXCLUSIVE',
        }],
      }),
    ).toThrow(expect.objectContaining({ code: TaxEngineErrorCode.AMBIGUOUS_TAX_CLASSIFICATION }));

    // Disambiguating resolves deterministically
    const panMasala = engine.calculate({
      seller: { gstin: '27AABCU9603R1ZN' },
      buyer: { gstin: '27AABCU9603R1ZN' },
      calculationDate: '2026-04-01',
      items: [{
        type: 'PRODUCT',
        hsn: '2106',
        variantId: 'PAN_MASALA',
        amount: { amount: 1000, currency: 'INR' },
        quantity: 1,
        pricingMode: 'EXCLUSIVE',
      }],
    });
    expect(panMasala.totalTax.amount).toBe(400);
  });

  it('prevents blind parent rate inheritance when children diverge or parent is ambiguous', () => {
    // Custom heterogeneous parent: 8703 has children at 5% and 40%, so unknown 87039999 must not inherit blindly
    const custom = buildScheduleIndex([
      {
        code: '8703',
        kind: 'HSN',
        description: 'MOTOR CARS',
        rateHistory: [{ ratePercent: 40, taxability: IndiaTaxability.TAXABLE, effectiveFrom: '2025-09-22', effectiveTo: null }],
      },
      {
        code: '87038010',
        kind: 'HSN',
        description: 'ELECTRIC VEHICLES',
        rateHistory: [{ ratePercent: 5, taxability: IndiaTaxability.TAXABLE, effectiveFrom: '2019-08-01', effectiveTo: null }],
      },
    ]);
    const outcome = resolveIndiaScheduleOutcome('87039999', 'HSN', '2026-04-01', custom);
    expect(outcome.status).toBe('AMBIGUOUS');
    expect(outcome.reason).toBe('HETEROGENEOUS_PARENT_HEADING');
  });

  it.runIf(HAS_CLEAR_SYNC_SCRIPT)(
    'sync pipeline preserves multiple notification rows, canonical CTH descriptions, and historical periods',
    async () => {
      const {
        buildReconciledClearEntry,
        isCanonicalStatutoryDescription,
      } = await import('../scripts/sync-schedule-from-clear.mjs');
      expect(isCanonicalStatutoryDescription('OTHER ARTICLES OF PLASTICS')).toBe(true);
    expect(isCanonicalStatutoryDescription('Feeding bottles')).toBe(false);

    const localEntry = {
      code: '3926',
      description: 'OTHER ARTICLES OF PLASTICS AND ARTICLES OF OTHER MATERIALS OF HEADINGS 3901 TO 3914',
      rateHistory: [
        { ratePercent: 18, taxability: 'TAXABLE', effectiveFrom: '2017-07-01', effectiveTo: null },
      ],
    };

    // Multiple conflicting rows returned by ClearTax API must NOT collapse to first result
    const clearRows = [
      {
        hsnCode: '3926',
        description: 'Feeding bottles',
        active: true,
        taxDetails: [{ effectiveDate: '22/09/2025', rateOfTax: 5, description: 'Feeding bottles' }],
      },
      {
        hsnCode: '3926',
        description: 'OTHER ARTICLES OF PLASTICS AND ARTICLES OF OTHER MATERIALS OF HEADINGS 3901 TO 3914',
        active: true,
        taxDetails: [{ effectiveDate: '22/09/2025', rateOfTax: 18, description: 'General plastics' }],
      },
    ];

    const reconciled = buildReconciledClearEntry(clearRows, localEntry);
    expect(reconciled.ok).toBe(true);
    expect(reconciled.description).toBe(localEntry.description);
    expect(reconciled.variants).toHaveLength(2);
    expect(reconciled.variants?.map((v: { rateHistory: { ratePercent: number }[] }) => v.rateHistory.at(-1)?.ratePercent).sort((a: number, b: number) => a - b)).toEqual([5, 18]);

    // When no local canonical default matches conflicting API rates, sync marks entry AMBIGUOUS instead of guessing
    const ambiguous = buildReconciledClearEntry(
      [
        { hsnCode: '2106', description: 'Khakhra', active: true, taxDetails: [{ effectiveDate: '22/09/2025', rateOfTax: 0, description: 'Khakhra' }] },
        { hsnCode: '2106', description: 'Pan masala', active: true, taxDetails: [{ effectiveDate: '22/09/2025', rateOfTax: 40, description: 'Pan masala' }] },
      ],
      { code: '2106', description: 'Khakhra', rateHistory: [{ ratePercent: 0, taxability: 'NIL_RATED', effectiveFrom: '2017-07-01', effectiveTo: null }] },
    );
    expect(ambiguous.resolutionStatus).toBe('AMBIGUOUS');
    expect(ambiguous.variants).toHaveLength(2);
    },
  );

  it('reconciles Chapter 45 (4501-4504 at 5%, 4534 invalid) and Notification 01/2026-CT(R) 220299 subheadings effective 2026-05-01', () => {
    for (const corkCode of ['4501', '4502', '4503', '4504']) {
      const outcome = resolveIndiaScheduleOutcome(corkCode, 'HSN', '2026-05-01', INDIA_FULL_SCHEDULE_INDEX);
      expect(outcome.status).toBe('RESOLVED');
      expect(outcome.resolved?.ratePercent).toBe(5);
    }
    const invalid4534 = resolveIndiaScheduleOutcome('4534', 'HSN', '2026-05-01', INDIA_FULL_SCHEDULE_INDEX);
    expect(invalid4534.status).toBe('UNRESOLVED');

    for (const code5 of ['22029921', '22029929', '22029931', '22029939']) {
      const pre = resolveIndiaScheduleOutcome(code5, 'HSN', '2026-04-30', INDIA_FULL_SCHEDULE_INDEX);
      expect(pre.status).toBe('UNRESOLVED');
      const post = resolveIndiaScheduleOutcome(code5, 'HSN', '2026-05-01', INDIA_FULL_SCHEDULE_INDEX);
      expect(post.status).toBe('RESOLVED');
      expect(post.resolved?.ratePercent).toBe(5);
    }
    for (const code40 of ['22029991', '22029999']) {
      const post = resolveIndiaScheduleOutcome(code40, 'HSN', '2026-05-01', INDIA_FULL_SCHEDULE_INDEX);
      expect(post.status).toBe('RESOLVED');
      expect(post.resolved?.ratePercent).toBe(40);
    }
  });
});
