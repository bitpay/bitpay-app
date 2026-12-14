import fs from 'fs';
import path from 'path';

// Guard: every dialog and sheet dims with the shared backdrop (bgOverlay at
// BACKDROP_OPACITY, or KEYPAD_BACKDROP_OPACITY for the swap keypad).
// Fails when a file:
// - sets backdropOpacity to anything but those two names, or backdropColor to
//   anything but the bgOverlay role (as a JSX prop or an object key),
// - renders a react-native-modal without the shared opacity and color,
// - draws its own see-through black layer (a second dim on top of the backdrop).
const srcRoot = path.resolve(__dirname, '../../..');

// The shared parts that apply the backdrop for everyone else.
const SHARED_PARTS = new Set([
  'components/modal/base/BaseModal.tsx',
  'components/modal/base/sheet/SheetModal.tsx',
]);

// Files allowed to keep their own dim, with how many hits each may have
// (its own opacity, and a react-native-modal without the shared values).
const ALLOWED: Record<string, number> = {
  // Privacy cover: hides the app while it is locked, so it stays solid.
  'components/modal/biometric/BiometricModal.tsx': 2,
  // Unused dialogs (nothing renders them); to be deleted.
  'navigation/onboarding/components/OnboardingFinishModal.tsx': 2,
  'components/modal/base/top-popup/TopPopupModal.tsx': 2,
};

const listSourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(fullPath);
    }
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name)
      ? [fullPath]
      : [];
  });

const lineOf = (text: string, index: number) =>
  text.slice(0, index).split('\n').length;

const SHARED_OPACITY = /^(KEYPAD_)?BACKDROP_OPACITY$/;
const OVERLAY_ROLE = /^[\w$.()]*\bcolors\.bgOverlay$/;

// `backdropColor={overlayColor}` counts when the file sets
// `const overlayColor = ….colors.bgOverlay;` (and nothing else).
const isOverlayRole = (expression: string, text: string) => {
  const value = expression.trim();
  if (OVERLAY_ROLE.test(value)) {
    return true;
  }
  if (!/^[A-Za-z_$][\w$]*$/.test(value)) {
    return false;
  }
  const assignment = text.match(
    new RegExp(`\\b(?:const|let)\\s+${value}\\s*=\\s*([^;\\n]+);`),
  );
  return !!assignment && OVERLAY_ROLE.test(assignment[1].trim());
};

// JSX props (`backdropOpacity={…}`, `backdropColor="…"`) and object keys
// (`backdropOpacity: …`), but not type declarations (`backdropOpacity?: number`).
const PROP =
  /\b(backdropOpacity|backdropColor)(?:=(?:\{([^}]*)\}|("[^"]*"|'[^']*'))|\s*:\s*([^,}\n]+))/g;

const findOwnBackdrops = (text: string) => {
  const hits: string[] = [];
  for (const match of text.matchAll(PROP)) {
    const [whole, name, jsxValue, jsxString, keyValue] = match;
    const value = (jsxValue ?? jsxString ?? keyValue).trim();
    if (keyValue !== undefined && /^(number|string|ColorValue)\b/.test(value)) {
      continue;
    }
    const ok =
      name === 'backdropOpacity'
        ? SHARED_OPACITY.test(value)
        : isOverlayRole(value, text);
    if (!ok) {
      hits.push(`${lineOf(text, match.index ?? 0)}: ${whole.trim()}`);
    }
  }
  return hits;
};

// Each react-native-modal tag must pass the shared opacity and color;
// without them the library falls back to its own 70% dim.
const findBareModals = (text: string) => {
  const importName = text.match(
    /import\s+(\w+)[^;]*from\s+'react-native-modal'/,
  )?.[1];
  if (!importName) {
    return [];
  }
  const tags = [...text.matchAll(new RegExp(`<${importName}[\\s>]`, 'g'))];
  const opacities = [
    ...text.matchAll(/backdropOpacity=\{\s*(KEYPAD_)?BACKDROP_OPACITY\s*\}/g),
  ].length;
  const colors = [...text.matchAll(/backdropColor=\{([^}]*)\}/g)].filter(
    match => isOverlayRole(match[1], text),
  ).length;
  if (tags.length <= Math.min(opacities, colors)) {
    return [];
  }
  const line = lineOf(text, tags[0].index ?? 0);
  const counts = `${opacities} shared opacity, ${colors} shared color`;
  return [`${line}: ${tags.length} react-native-modal tag(s), ${counts}`];
};

// In a file that opens a dialog or sheet, a see-through black background
// (rgba(0, 0, 0, 0.x), #000000xx or #000x) is a second dim on top of the
// backdrop.
const OPENS_DIALOG = /<(SheetModal|BaseModal)\b|from 'react-native-modal'/;
const SEE_THROUGH_BLACK_BACKGROUND =
  /backgroundColor(?:=\{?|\s*:\s*)\s*['"]?(?:rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0?\.\d*[1-9]\d*\s*\)|#000000(?!00|ff)[0-9a-f]{2}\b|#000(?!0|f)[0-9a-f]\b)/gi;

const findSeeThroughBlack = (text: string) =>
  OPENS_DIALOG.test(text)
    ? [...text.matchAll(SEE_THROUGH_BLACK_BACKGROUND)].map(
        match => `${lineOf(text, match.index ?? 0)}: ${match[0]}`,
      )
    : [];

describe('backdrop guard', () => {
  it('finds no dialog or sheet with its own backdrop dim', () => {
    const offenders: string[] = [];
    const allowedSeen: Record<string, number> = {};

    for (const file of listSourceFiles(srcRoot)) {
      const relativePath = path
        .relative(srcRoot, file)
        .split(path.sep)
        .join('/');
      if (SHARED_PARTS.has(relativePath)) {
        continue;
      }
      const text = fs.readFileSync(file, 'utf8');
      const hits = [
        ...findOwnBackdrops(text),
        ...findBareModals(text),
        ...findSeeThroughBlack(text),
      ];
      const allowed = ALLOWED[relativePath] ?? 0;
      if (allowed) {
        allowedSeen[relativePath] = hits.length;
      }
      hits
        .slice(allowed)
        .forEach(hit => offenders.push(`src/${relativePath}:${hit}`));
    }

    expect(offenders).toEqual([]);
    // Keep the allow-list honest: drop an entry once its file is gone or fixed.
    expect(allowedSeen).toEqual(ALLOWED);
  });
});
