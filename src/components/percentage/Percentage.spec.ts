import {
  getDifferenceColor,
  getNeutralChangeColor,
  getPercentageColor,
  getShownDifference,
} from './Percentage';

describe('Percentage', () => {
  it('uses the range-label color for zero changes in light and dark mode', () => {
    for (const isDarkMode of [false, true]) {
      expect(
        getPercentageColor({
          percentageDifference: 0,
          isDarkMode,
        }),
      ).toBe(getNeutralChangeColor(isDarkMode));
    }
  });

  it('keeps non-zero values in gain and loss colors', () => {
    for (const [percentageDifference, isPositive] of [
      [1, true],
      [-1, false],
    ] as const) {
      expect(
        getPercentageColor({
          percentageDifference,
          isDarkMode: false,
        }),
      ).toBe(getDifferenceColor(isPositive, false));
    }
  });

  it('treats a change that rounds to zero at the shown decimals as zero', () => {
    expect(getShownDifference(-0.001, 2)).toBe(0);
    expect(getShownDifference(0.004, 2)).toBe(0);
    expect(getShownDifference(-0.0004)).toBe(0);
    expect(getShownDifference(-0.005, 2)).toBe(-0.005);
    expect(getShownDifference(-1.23, 2)).toBe(-1.23);
    expect(getShownDifference(-0.001)).toBe(-0.001);
    expect(Number.isNaN(getShownDifference(NaN, 2))).toBe(true);
    for (const isDarkMode of [false, true]) {
      expect(
        getPercentageColor({
          percentageDifference: getShownDifference(-0.001, 2),
          isDarkMode,
        }),
      ).toBe(getNeutralChangeColor(isDarkMode));
    }
  });
});
