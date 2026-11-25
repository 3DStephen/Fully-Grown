// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Storage is meters; display is imperial only (SPEC §4).
export const M_PER_FT = 0.3048;
export const ft = (feet: number) => feet * M_PER_FT;
export const toFt = (m: number) => m / M_PER_FT;

/** Format meters as feet and inches, e.g. 12' 6". Rounds to the nearest inch. */
export function formatLength(m: number): string {
  const neg = m < 0;
  let inches = Math.round(Math.abs(m) / M_PER_FT * 12);
  const feet = Math.floor(inches / 12);
  inches -= feet * 12;
  return `${neg && (feet || inches) ? '-' : ''}${feet}' ${inches}"`;
}

/** Decimal feet, e.g. "12.5 ft". */
export function formatFeet(m: number, digits = 1): string {
  return `${toFt(m).toFixed(digits)} ft`;
}

/**
 * Parse user input into meters. Accepts 12'6", 12' 6", 12.5ft, 12.5 (feet), 6" and 6in.
 * Returns null when the text is not a length.
 */
export function parseLength(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"');
  if (!s) return null;
  let m = s.match(/^(-?)\s*(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)?)?$/);
  if (m) {
    const v = (parseFloat(m[2]) + (m[3] ? parseFloat(m[3]) / 12 : 0)) * M_PER_FT;
    return m[1] ? -v : v;
  }
  m = s.match(/^(-?)\s*(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)$/);
  if (m) {
    const v = parseFloat(m[2]) / 12 * M_PER_FT;
    return m[1] ? -v : v;
  }
  m = s.match(/^-?\s*(?:\d+(?:\.\d*)?|\.\d+)$/);
  if (m) return parseFloat(s.replace(/\s/g, '')) * M_PER_FT;
  return null;
}

export const fToC = (f: number) => (f - 32) * 5 / 9;
export const cToF = (c: number) => c * 9 / 5 + 32;

export const M2_PER_SQFT = M_PER_FT * M_PER_FT;
/** Format square meters as square feet, e.g. "1,234 sq ft". */
export function formatArea(m2: number): string {
  return `${Math.round(m2 / M2_PER_SQFT).toLocaleString('en-US')} sq ft`;
}
