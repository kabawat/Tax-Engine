import { TaxEngineError, TaxEngineErrorCode } from '../../errors/TaxEngineError.js';
import type { NormalizedUsAddress, UsAddress } from './types.js';

export interface UsStateInfo {
  readonly code: string;
  readonly name: string;
  readonly zipPrefixes: readonly number[];
}

export const US_STATES: readonly UsStateInfo[] = [
  { code: 'AL', name: 'Alabama', zipPrefixes: [35, 36] },
  { code: 'AK', name: 'Alaska', zipPrefixes: [99] },
  { code: 'AZ', name: 'Arizona', zipPrefixes: [85, 86] },
  { code: 'AR', name: 'Arkansas', zipPrefixes: [71, 72] },
  { code: 'CA', name: 'California', zipPrefixes: [90, 91, 92, 93, 94, 95, 96] },
  { code: 'CO', name: 'Colorado', zipPrefixes: [80, 81] },
  { code: 'CT', name: 'Connecticut', zipPrefixes: [6] },
  { code: 'DE', name: 'Delaware', zipPrefixes: [19] },
  { code: 'DC', name: 'District of Columbia', zipPrefixes: [20, 56] },
  { code: 'FL', name: 'Florida', zipPrefixes: [32, 33, 34] },
  { code: 'GA', name: 'Georgia', zipPrefixes: [30, 31, 39] },
  { code: 'HI', name: 'Hawaii', zipPrefixes: [96] },
  { code: 'ID', name: 'Idaho', zipPrefixes: [83] },
  { code: 'IL', name: 'Illinois', zipPrefixes: [60, 61, 62] },
  { code: 'IN', name: 'Indiana', zipPrefixes: [46, 47] },
  { code: 'IA', name: 'Iowa', zipPrefixes: [50, 51, 52] },
  { code: 'KS', name: 'Kansas', zipPrefixes: [66, 67] },
  { code: 'KY', name: 'Kentucky', zipPrefixes: [40, 41, 42] },
  { code: 'LA', name: 'Louisiana', zipPrefixes: [70, 71] },
  { code: 'ME', name: 'Maine', zipPrefixes: [3, 4] },
  { code: 'MD', name: 'Maryland', zipPrefixes: [20, 21] },
  { code: 'MA', name: 'Massachusetts', zipPrefixes: [1, 2, 5] },
  { code: 'MI', name: 'Michigan', zipPrefixes: [48, 49] },
  { code: 'MN', name: 'Minnesota', zipPrefixes: [55, 56] },
  { code: 'MS', name: 'Mississippi', zipPrefixes: [38, 39] },
  { code: 'MO', name: 'Missouri', zipPrefixes: [63, 64, 65] },
  { code: 'MT', name: 'Montana', zipPrefixes: [59] },
  { code: 'NE', name: 'Nebraska', zipPrefixes: [68, 69] },
  { code: 'NV', name: 'Nevada', zipPrefixes: [88, 89] },
  { code: 'NH', name: 'New Hampshire', zipPrefixes: [3] },
  { code: 'NJ', name: 'New Jersey', zipPrefixes: [7, 8] },
  { code: 'NM', name: 'New Mexico', zipPrefixes: [87, 88] },
  { code: 'NY', name: 'New York', zipPrefixes: [0, 6, 10, 11, 12, 13, 14] },
  { code: 'NC', name: 'North Carolina', zipPrefixes: [27, 28] },
  { code: 'ND', name: 'North Dakota', zipPrefixes: [58] },
  { code: 'OH', name: 'Ohio', zipPrefixes: [43, 44, 45] },
  { code: 'OK', name: 'Oklahoma', zipPrefixes: [73, 74] },
  { code: 'OR', name: 'Oregon', zipPrefixes: [97] },
  { code: 'PA', name: 'Pennsylvania', zipPrefixes: [15, 16, 17, 18, 19] },
  { code: 'RI', name: 'Rhode Island', zipPrefixes: [2] },
  { code: 'SC', name: 'South Carolina', zipPrefixes: [29] },
  { code: 'SD', name: 'South Dakota', zipPrefixes: [57] },
  { code: 'TN', name: 'Tennessee', zipPrefixes: [37, 38] },
  { code: 'TX', name: 'Texas', zipPrefixes: [73, 75, 76, 77, 78, 79, 88] },
  { code: 'UT', name: 'Utah', zipPrefixes: [84] },
  { code: 'VT', name: 'Vermont', zipPrefixes: [5] },
  { code: 'VA', name: 'Virginia', zipPrefixes: [20, 22, 23, 24] },
  { code: 'WA', name: 'Washington', zipPrefixes: [98, 99] },
  { code: 'WV', name: 'West Virginia', zipPrefixes: [24, 25, 26] },
  { code: 'WI', name: 'Wisconsin', zipPrefixes: [53, 54] },
  { code: 'WY', name: 'Wyoming', zipPrefixes: [82, 83] },
  { code: 'PR', name: 'Puerto Rico', zipPrefixes: [0, 6, 7, 9] },
  { code: 'VI', name: 'U.S. Virgin Islands', zipPrefixes: [0, 8] },
  { code: 'GU', name: 'Guam', zipPrefixes: [96] },
  { code: 'AS', name: 'American Samoa', zipPrefixes: [96] },
  { code: 'MP', name: 'Northern Mariana Islands', zipPrefixes: [96] },
];

const STATE_BY_CODE = new Map(US_STATES.map((s) => [s.code, s]));
const STATE_BY_NAME = new Map(US_STATES.map((s) => [s.name.toLowerCase(), s]));

export function resolveUsStateInfo(raw?: string): UsStateInfo | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return STATE_BY_CODE.get(trimmed.toUpperCase()) ?? STATE_BY_NAME.get(trimmed.toLowerCase()) ?? null;
}

export function normalizeUsZip(raw: string | undefined, stateCode?: string): {
  readonly zip5: string;
  readonly plus4?: string;
  readonly postalCode: string;
} {
  const value = String(raw ?? '').trim();
  if (!value) {
    throw new TaxEngineError('US ZIP code is required for tax jurisdiction resolution', {
      code: TaxEngineErrorCode.INVALID_JURISDICTION,
      details: { reason: 'MISSING_ZIP_CODE' },
    });
  }
  const match = /^(\d{5})(?:[-\s]?(\d{4}))?$/.exec(value);
  if (!match || !match[1]) {
    throw new TaxEngineError(`Invalid US ZIP code format: '${value}'`, {
      code: TaxEngineErrorCode.INVALID_JURISDICTION,
      details: { reason: 'INVALID_ZIP_FORMAT', postalCode: value },
    });
  }
  const zip5 = match[1];
  const plus4 = match[2];
  if (zip5 === '00000') {
    throw new TaxEngineError('ZIP code 00000 is invalid', {
      code: TaxEngineErrorCode.INVALID_JURISDICTION,
      details: { reason: 'INVALID_ZIP_ZERO', postalCode: value },
    });
  }
  if (stateCode) {
    const state = resolveUsStateInfo(stateCode);
    if (!state) {
      throw new TaxEngineError(`Invalid US state code: '${stateCode}'`, {
        code: TaxEngineErrorCode.INVALID_JURISDICTION,
        details: { reason: 'INVALID_STATE', stateCode },
      });
    }
    const prefix2 = Number(zip5.slice(0, 2));
    if (!state.zipPrefixes.includes(prefix2)) {
      throw new TaxEngineError(
        `Ambiguous or mismatched US address: ZIP ${zip5} does not belong to state ${state.code}`,
        {
          code: TaxEngineErrorCode.INVALID_JURISDICTION,
          details: { reason: 'ZIP_STATE_MISMATCH', zip5, stateCode: state.code },
        },
      );
    }
  }
  return plus4
    ? { zip5, plus4, postalCode: `${zip5}-${plus4}` }
    : { zip5, postalCode: zip5 };
}

export function normalizeUsAddress(
  address: UsAddress | undefined,
  role: 'seller_origin' | 'buyer_destination' | 'buyer_billing',
): NormalizedUsAddress {
  if (!address) {
    throw new TaxEngineError(`Missing US ${role} address for tax calculation`, {
      code: TaxEngineErrorCode.INVALID_JURISDICTION,
      details: { reason: 'MISSING_ADDRESS', role },
    });
  }

  const rawCountry = (address.countryCode ?? address.country ?? 'US').trim().toUpperCase();
  if (
    rawCountry !== 'US' &&
    rawCountry !== 'USA' &&
    rawCountry !== 'UNITED STATES' &&
    rawCountry !== 'UNITED STATES OF AMERICA'
  ) {
    throw new TaxEngineError(`US tax calculation only accepts US addresses (received '${rawCountry}')`, {
      code: TaxEngineErrorCode.INVALID_JURISDICTION,
      details: { reason: 'NON_US_ADDRESS', role, country: rawCountry },
    });
  }

  const stateInput = address.stateCode ?? address.state;
  const stateInfo = resolveUsStateInfo(stateInput);
  if (!stateInfo) {
    throw new TaxEngineError(`Invalid or missing US state on ${role} address`, {
      code: TaxEngineErrorCode.INVALID_JURISDICTION,
      details: { reason: 'INVALID_OR_MISSING_STATE', role, state: stateInput ?? null },
    });
  }

  const rawZip = address.postalCode ?? address.zip ?? address.zip5;
  const zipInput = address.plus4 && rawZip && /^\d{5}$/.test(rawZip.trim())
    ? `${rawZip.trim()}-${address.plus4.trim()}`
    : rawZip;
  const normalizedZip = normalizeUsZip(zipInput, stateInfo.code);

  const city = address.city?.trim();
  const county = address.county?.trim();
  const line1 = address.line1?.trim();

  return {
    countryCode: 'US',
    stateCode: stateInfo.code,
    stateName: stateInfo.name,
    zip5: normalizedZip.zip5,
    postalCode: normalizedZip.postalCode,
    ...(normalizedZip.plus4 !== undefined ? { plus4: normalizedZip.plus4 } : {}),
    ...(line1 ? { line1 } : {}),
    ...(city ? { city } : {}),
    ...(county ? { county } : {}),
  };
}
