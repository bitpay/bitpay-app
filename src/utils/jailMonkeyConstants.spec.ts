import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(
  path.join(root, 'node_modules/jail-monkey/JailMonkey/JailMonkey.mm'),
  'utf8',
);

const methodBody = (signature: RegExp) =>
  source.match(
    new RegExp(`${signature.source}\\s*\\{[\\s\\S]*?^\\}`, 'm'),
  )?.[0];

it('computes the iOS constants without a location lookup', () => {
  const constantsToExport = methodBody(
    /^- \(NSDictionary \*\)constantsToExport/,
  );
  expect(constantsToExport).toBeDefined();
  expect(constantsToExport).not.toContain('canMockLocation');
});

it('builds the jailbreak message without repeating the jailbreak check', () => {
  const jailBrokenMessage = methodBody(/^-\(NSString \*\)jailBrokenMessage/);
  expect(jailBrokenMessage).toBeDefined();
  expect(jailBrokenMessage).not.toContain('isJailBroken');
});
