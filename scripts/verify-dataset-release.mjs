#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCHEDULE_DIR = path.join(ROOT, 'src/countries/IN/schedules');
const HSN_DIR = path.join(SCHEDULE_DIR, 'hsn');
const SAC_DIR = path.join(SCHEDULE_DIR, 'sac');

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TAXABILITIES = new Set(['TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST', 'ZERO_RATED']);

function dayBefore(isoDate) {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function validateRateHistory(label, history, errors) {
  if (!Array.isArray(history) || history.length === 0) {
    errors.push(`${label}: rateHistory must be a non-empty array`);
    return;
  }
  for (let i = 0; i < history.length; i += 1) {
    const p = history[i];
    if (typeof p.ratePercent !== 'number' || Number.isNaN(p.ratePercent) || p.ratePercent < 0) {
      errors.push(`${label}[${i}]: invalid ratePercent ${p.ratePercent}`);
    }
    if (!TAXABILITIES.has(p.taxability)) {
      errors.push(`${label}[${i}]: invalid taxability ${p.taxability}`);
    }
    if (!ISO_DATE_RE.test(String(p.effectiveFrom || ''))) {
      errors.push(`${label}[${i}]: invalid effectiveFrom ${p.effectiveFrom}`);
    }
    if (p.effectiveTo !== null && !ISO_DATE_RE.test(String(p.effectiveTo || ''))) {
      errors.push(`${label}[${i}]: invalid effectiveTo ${p.effectiveTo}`);
    }
    if (i + 1 < history.length) {
      const next = history[i + 1];
      const expectedEnd = dayBefore(next.effectiveFrom);
      if (p.effectiveTo !== expectedEnd) {
        errors.push(`${label}[${i}]: effectiveTo (${p.effectiveTo}) must equal ${expectedEnd}`);
      }
    } else if (p.effectiveTo !== null) {
      errors.push(`${label}[${i}]: active latest period effectiveTo must be null`);
    }
  }
}

function hashFile(filePath, hash) {
  hash.update(path.relative(ROOT, filePath));
  hash.update('\0');
  hash.update(fs.readFileSync(filePath));
  hash.update('\0');
}

function main() {
  const errors = [];
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (!SEMVER_RE.test(String(pkg.version || ''))) {
    errors.push(`package.json version '${pkg.version}' is not valid SemVer`);
  }

  const metaPath = path.join(SCHEDULE_DIR, 'meta.json');
  const cbicPath = path.join(SCHEDULE_DIR, 'cbic-notifications.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const cbic = JSON.parse(fs.readFileSync(cbicPath, 'utf8'));

  if (!cbic.version || typeof cbic.version !== 'string') {
    errors.push('cbic-notifications.json: missing dataset version');
  }
  if (!cbic.source || typeof cbic.source !== 'string') {
    errors.push('cbic-notifications.json: missing notification sources');
  }
  if (!Array.isArray(cbic.entries) || cbic.entries.length === 0) {
    errors.push('cbic-notifications.json: entries must be a non-empty array');
  } else {
    for (const entry of cbic.entries) {
      const id = `${entry.kind || 'HSN'}:${entry.code || 'unknown'}`;
      if (Array.isArray(entry.variants) && entry.variants.length > 0) {
        for (const variant of entry.variants) {
          validateRateHistory(`${id}#${variant.id || 'variant'}`, variant.rateHistory, errors);
        }
      } else {
        validateRateHistory(id, entry.rateHistory, errors);
      }
    }
  }

  if (!meta.source || !meta.effectiveFrom || !ISO_DATE_RE.test(meta.effectiveFrom)) {
    errors.push('meta.json: missing valid source or effectiveFrom date');
  }

  const hsnFiles = fs.readdirSync(HSN_DIR).filter((f) => /^ch-\d{2}\.json$/.test(f)).sort();
  const sacFiles = fs.readdirSync(SAC_DIR).filter((f) => /^hd-\d{4}\.json$/.test(f)).sort();

  let hsnCount = 0;
  let sacCount = 0;
  const seenChapters = [];
  for (const file of hsnFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(HSN_DIR, file), 'utf8'));
    seenChapters.push(data.chapter);
    if (typeof data.count === 'number' && data.count !== (data.entries || []).length) {
      errors.push(`${file}: header count (${data.count}) != entries.length (${(data.entries || []).length})`);
    }
    hsnCount += Array.isArray(data.entries) ? data.entries.length : 0;
    for (const e of data.entries || []) {
      validateRateHistory(`hsn:${e.code}`, e.rateHistory, errors);
    }
  }

  const seenHeadings = [];
  for (const file of sacFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(SAC_DIR, file), 'utf8'));
    seenHeadings.push(data.heading);
    if (typeof data.count === 'number' && data.count !== (data.entries || []).length) {
      errors.push(`${file}: header count (${data.count}) != entries.length (${(data.entries || []).length})`);
    }
    sacCount += Array.isArray(data.entries) ? data.entries.length : 0;
    for (const e of data.entries || []) {
      validateRateHistory(`sac:${e.code}`, e.rateHistory, errors);
    }
  }

  if (hsnCount !== meta.hsnCount) {
    errors.push(`meta.json hsnCount=${meta.hsnCount} mismatch with source HSN count=${hsnCount}`);
  }
  if (sacCount !== meta.sacCount) {
    errors.push(`meta.json sacCount=${meta.sacCount} mismatch with source SAC count=${sacCount}`);
  }
  if (JSON.stringify(seenChapters) !== JSON.stringify(meta.chapters || [])) {
    errors.push('meta.json chapters list does not match HSN chapter files');
  }
  if (JSON.stringify(seenHeadings) !== JSON.stringify(meta.sacHeadings || [])) {
    errors.push('meta.json sacHeadings list does not match SAC heading files');
  }

  if (errors.length > 0) {
    console.error(`[verify-dataset-release] FAILED (${errors.length} error(s)):`);
    for (const e of errors.slice(0, 25)) console.error(` - ${e}`);
    process.exit(1);
  }

  const digest = crypto.createHash('sha256');
  hashFile(cbicPath, digest);
  hashFile(metaPath, digest);
  for (const file of hsnFiles) hashFile(path.join(HSN_DIR, file), digest);
  for (const file of sacFiles) hashFile(path.join(SAC_DIR, file), digest);

  const report = {
    package: pkg.name,
    packageVersion: pkg.version,
    cbicDatasetVersion: cbic.version,
    cbicEntryCount: cbic.entries.length,
    effectiveFrom: meta.effectiveFrom,
    hsnCount,
    sacCount,
    chapters: seenChapters.length,
    sacHeadings: seenHeadings.length,
    datasetSha256: digest.digest('hex'),
  };
  console.log('[verify-dataset-release] PASS', JSON.stringify(report));
}

main();
