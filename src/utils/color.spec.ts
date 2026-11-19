import {hexToRGB, getContrastRatio} from './color';

describe('hexToRGB', () => {
  it('converts a 6-digit hex to rgb', () => {
    expect(hexToRGB('#ffffff')).toBe('rgb(255,255,255)');
    expect(hexToRGB('#000000')).toBe('rgb(0,0,0)');
    expect(hexToRGB('#ff0000')).toBe('rgb(255,0,0)');
    expect(hexToRGB('#1a3b8b')).toBe('rgb(26,59,139)');
  });

  it('converts a 3-digit hex to rgb', () => {
    expect(hexToRGB('#fff')).toBe('rgb(255,255,255)');
    expect(hexToRGB('#000')).toBe('rgb(0,0,0)');
    expect(hexToRGB('#f00')).toBe('rgb(255,0,0)');
  });
});

describe('getContrastRatio', () => {
  it('returns 21 for black on white and 1 for the same color', () => {
    expect(getContrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(getContrastRatio('#2240C4', '#2240C4')).toBeCloseTo(1, 5);
  });

  it('is the same in either order and accepts rgb() strings', () => {
    expect(getContrastRatio('#ffffff', '#2240C4')).toBeCloseTo(
      getContrastRatio('rgb(34,64,196)', '#ffffff'),
      5,
    );
  });

  it('matches known WCAG values', () => {
    // Action on white, and a mid purple on black that fails 4.5:1
    expect(getContrastRatio('#2240C4', '#FFFFFF')).toBeCloseTo(8.08, 1);
    expect(getContrastRatio('#8A2BE2', '#000000')).toBeLessThan(4.5);
  });
});
