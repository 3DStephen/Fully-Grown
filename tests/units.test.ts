// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { formatLength, ft, parseLength, toFt } from '../src/lib/units';

describe('units', () => {
  it('formats meters as feet and inches', () => {
    expect(formatLength(ft(12.5))).toBe(`12' 6"`);
    expect(formatLength(ft(5))).toBe(`5' 0"`);
    expect(formatLength(ft(4 + 2 / 12))).toBe(`4' 2"`);
    expect(formatLength(ft(11.999))).toBe(`12' 0"`); // rounding carries into feet
    expect(formatLength(-ft(1.5))).toBe(`-1' 6"`);
    expect(formatLength(0)).toBe(`0' 0"`);
  });
  it('parses the accepted input forms', () => {
    for (const s of [`12'6"`, `12' 6"`, '12.5ft', '12.5', ' 12.5 ft ', `12'6`]) expect(toFt(parseLength(s)!)).toBeCloseTo(12.5, 6);
    expect(toFt(parseLength(`6"`)!)).toBeCloseTo(0.5, 6);
    expect(toFt(parseLength('18in')!)).toBeCloseTo(1.5, 6);
    expect(toFt(parseLength(`12'`)!)).toBeCloseTo(12, 6);
    expect(toFt(parseLength('-3')!)).toBeCloseTo(-3, 6);
  });
  it('rejects junk', () => {
    for (const s of ['', 'abc', '12m', `12'x`, '1.2.3']) expect(parseLength(s)).toBeNull();
  });
  it('round-trips', () => {
    expect(formatLength(parseLength(`7' 11"`)!)).toBe(`7' 11"`);
  });
});
