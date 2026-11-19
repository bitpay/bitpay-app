export function hexToRGB(h: string) {
  let r = '0',
    g = '0',
    b = '0';

  // 3 digits
  if (h.length === 4) {
    r = '0x' + h[1] + h[1];
    g = '0x' + h[2] + h[2];
    b = '0x' + h[3] + h[3];

    // 6 digits
  } else if (h.length === 7) {
    r = '0x' + h[1] + h[2];
    g = '0x' + h[3] + h[4];
    b = '0x' + h[5] + h[6];
  }

  return 'rgb(' + +r + ',' + +g + ',' + +b + ')';
}

function getRgbValues(rgbString: string): number[] {
  return rgbString
    .replace('rgb(', '')
    .replace(')', '')
    .split(',')
    .map(stringValue => parseInt(stringValue, 10));
}

/**
 * WCAG 2.x contrast ratio between two colors (hex or rgb() strings), from
 * 1 (same) to 21 (black on white). Text needs 4.5 or more (3 for large text).
 */
export function getContrastRatio(colorA: string, colorB: string): number {
  const luminance = (color: string) => {
    const rgbString = color.startsWith('rgb(') ? color : hexToRGB(color);
    const [r, g, b] = getRgbValues(rgbString).map(value => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(colorA), luminance(colorB)].sort(
    (x, y) => y - x,
  );
  return (lighter + 0.05) / (darker + 0.05);
}
