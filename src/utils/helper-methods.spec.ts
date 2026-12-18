// Mock heavy wallet/crypto dependencies that are imported at module level
// but not needed for the pure utility functions under test.
jest.mock('../store/wallet/effects/address/address', () => ({
  createWalletAddress: jest.fn(),
}));
jest.mock('../store/wallet/effects', () => ({
  createMultipleWallets: jest.fn(),
}));
jest.mock('../store/wallet/utils/wallet', () => ({
  checkEncryptPassword: jest.fn(),
  toFiat: jest.fn(),
}));
jest.mock('../store/wallet/effects/amount/amount', () => ({
  FormatAmount: jest.fn(),
}));
jest.mock('../store/moralis/moralis.effects', () => ({
  getERC20TokenPrice: jest.fn(),
}));
jest.mock('../api/etherscan', () => ({default: {}}));
jest.mock('ethers', () => {
  // test/setup.js stubs isAddress as always true and BigNumber as a spy; these tests
  // need the real predicates and the real numeric parsing
  const {BigNumber, constants, utils} = jest.requireActual('ethers');

  return {BigNumber, constants, ethers: {BigNumber, constants, utils}, utils};
});
jest.mock('../managers/TokenManager', () => ({
  tokenManager: {getTokenOptions: () => ({tokenOptionsByAddress: {}})},
}));
jest.mock('../managers/LogManager', () => ({
  logManager: {
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import {
  titleCasing,
  unitStringToAtomicBigInt,
  atomicToUnitString,
  changeOpacity,
  parsePath,
  getDerivationStrategy,
  getNetworkName,
  getAccount,
  isValidDerivationPath,
  keyExtractor,
  getSignificantDigits,
  formatFiatAmount,
  formatMarketPrice,
  formatFiat,
  findContact,
  getContactObj,
  shouldScale,
  formatCryptoAddress,
  calculatePercentageDifference,
  getLastDayTimestampStartOfHourMs,
  formatFiatAmountObj,
  convertToFiat,
  getErrorString,
  addTokenChainSuffix,
  formatCurrencyAbbreviation,
  getCurrencyAbbreviation,
  getProtocolName,
  getProtocolsName,
  getEVMFeeCurrency,
  getCWCChain,
  getChainUsingSuffix,
  isL2NoSideChainNetwork,
  camelCaseToUpperWords,
  removeTrailingZeros,
  extractAddresses,
  splitInputsToChunks,
  toggleTSSModal,
  sleep,
  suffixChainMap,
  getRateByCurrencyName,
  getBadgeImg,
  getChainFromTokenByAddressKey,
  getFullLinkedWallet,
  getMnemonic,
  getVMGasWallets,
  getEvmGasWallets,
  getSvmGasWallets,
  canSummarizeSolanaTx,
  getSolanaSignerCount,
  getUnrecognizedSolanaInstructions,
  isSameAddress,
  matchesRequestToken,
  getTransactionValue,
  getTokenApproval,
  getTokenTransfer,
  processOtherMethodsRequest,
  processSwapRequest,
} from './helper-methods';
import {Network} from '../constants';
import {ethers} from 'ethers';
import {abiERC20} from '../navigation/wallet-connect/constants/abis/abi-erc20';
import {abiERC721} from '../navigation/wallet-connect/constants/abis/abi-erc721';
import {abiERC1155} from '../navigation/wallet-connect/constants/abis/abi-erc1155';
import {abiFiatTokenV2} from '../navigation/wallet-connect/constants/abis/abi-fiat-tokenV2';

describe('titleCasing', () => {
  it('capitalizes the first letter', () => {
    expect(titleCasing('hello')).toBe('Hello');
    expect(titleCasing('world')).toBe('World');
  });

  it('leaves already-capitalized strings unchanged', () => {
    expect(titleCasing('Hello')).toBe('Hello');
  });

  it('handles single character', () => {
    expect(titleCasing('a')).toBe('A');
  });
});

describe('unitStringToAtomicBigInt', () => {
  it('converts whole number strings', () => {
    expect(unitStringToAtomicBigInt('1', 8)).toBe(100000000n);
    expect(unitStringToAtomicBigInt('10', 8)).toBe(1000000000n);
    expect(unitStringToAtomicBigInt('0', 8)).toBe(0n);
  });

  it('converts decimal strings', () => {
    expect(unitStringToAtomicBigInt('0.5', 8)).toBe(50000000n);
    expect(unitStringToAtomicBigInt('1.5', 8)).toBe(150000000n);
    expect(unitStringToAtomicBigInt('0.00000001', 8)).toBe(1n);
  });

  it('handles negative values', () => {
    expect(unitStringToAtomicBigInt('-1', 8)).toBe(-100000000n);
    expect(unitStringToAtomicBigInt('-0.5', 8)).toBe(-50000000n);
  });

  it('returns 0n for empty/invalid input', () => {
    expect(unitStringToAtomicBigInt('', 8)).toBe(0n);
    expect(unitStringToAtomicBigInt(undefined as any, 8)).toBe(0n);
  });

  it('strips commas from formatted numbers', () => {
    expect(unitStringToAtomicBigInt('1,000', 8)).toBe(100000000000n);
  });

  it('handles 0 decimals', () => {
    expect(unitStringToAtomicBigInt('42', 0)).toBe(42n);
  });

  it('truncates fractional digits beyond unitDecimals', () => {
    // 0.123456789 with 6 decimals → 123456
    expect(unitStringToAtomicBigInt('0.123456789', 6)).toBe(123456n);
  });
});

describe('atomicToUnitString', () => {
  it('converts atomic bigint back to unit string', () => {
    expect(atomicToUnitString(100000000n, 8)).toBe('1');
    expect(atomicToUnitString(150000000n, 8)).toBe('1.5');
    expect(atomicToUnitString(1n, 8)).toBe('0.00000001');
  });

  it('handles zero', () => {
    expect(atomicToUnitString(0n, 8)).toBe('0');
  });

  it('handles negative values', () => {
    expect(atomicToUnitString(-100000000n, 8)).toBe('-1');
    expect(atomicToUnitString(-50000000n, 8)).toBe('-0.5');
  });

  it('handles 0 decimals', () => {
    expect(atomicToUnitString(42n, 0)).toBe('42');
  });

  it('trims trailing zeros from fractional part', () => {
    expect(atomicToUnitString(150000000n, 8)).toBe('1.5'); // not '1.50000000'
  });

  it('round-trips with unitStringToAtomicBigInt', () => {
    const values = ['1', '0.5', '0.00000001', '100.12345678'];
    for (const v of values) {
      const atomic = unitStringToAtomicBigInt(v, 8);
      expect(atomicToUnitString(atomic, 8)).toBe(v);
    }
  });
});

describe('changeOpacity', () => {
  it('converts a 6-digit hex to rgba with opacity', () => {
    expect(changeOpacity('#ffffff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
    expect(changeOpacity('#000000', 1)).toBe('rgba(0, 0, 0, 1)');
    expect(changeOpacity('#1a3b8b', 0.8)).toBe('rgba(26, 59, 139, 0.8)');
  });

  it('converts a 3-digit hex to rgba', () => {
    expect(changeOpacity('#fff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
    expect(changeOpacity('#000', 1)).toBe('rgba(0, 0, 0, 1)');
  });

  it('clamps opacity to 0–1', () => {
    expect(changeOpacity('#ffffff', 2)).toBe('rgba(255, 255, 255, 1)');
    expect(changeOpacity('#ffffff', -1)).toBe('rgba(255, 255, 255, 0)');
  });

  it('returns the original value for invalid hex', () => {
    expect(changeOpacity('notacolor', 0.5)).toBe('notacolor');
  });
});

describe('parsePath', () => {
  it('parses BIP44 path', () => {
    const result = parsePath("m/44'/0'/0'");
    expect(result.purpose).toBe("44'");
    expect(result.coinCode).toBe("0'");
    expect(result.account).toBe("0'");
  });

  it('parses BIP84 path', () => {
    const result = parsePath("m/84'/0'/0'");
    expect(result.purpose).toBe("84'");
    expect(result.coinCode).toBe("0'");
  });
});

describe('getDerivationStrategy', () => {
  it('returns BIP44 for purpose 44', () => {
    expect(getDerivationStrategy("m/44'/0'/0'")).toBe('BIP44');
  });

  it('returns BIP45 for purpose 45', () => {
    expect(getDerivationStrategy("m/45'")).toBe('BIP45');
  });

  it('returns BIP48 for purpose 48', () => {
    expect(getDerivationStrategy("m/48'/0'/0'")).toBe('BIP48');
  });

  it('returns BIP84 for purpose 84', () => {
    expect(getDerivationStrategy("m/84'/0'/0'")).toBe('BIP84');
  });

  it('returns empty string for unknown purpose', () => {
    expect(getDerivationStrategy("m/99'/0'/0'")).toBe('');
  });
});

describe('getNetworkName', () => {
  it('returns livenet for BIP45', () => {
    expect(getNetworkName("m/45'")).toBe('livenet');
  });

  it('returns livenet for BTC mainnet coin code 0', () => {
    expect(getNetworkName("m/44'/0'/0'")).toBe('livenet');
  });

  it('returns testnet for coin code 1', () => {
    expect(getNetworkName("m/44'/1'/0'")).toBe('testnet');
  });

  it('returns livenet for ETH coin code 60', () => {
    expect(getNetworkName("m/44'/60'/0'")).toBe('livenet');
  });

  it('returns livenet for BCH coin code 145', () => {
    expect(getNetworkName("m/44'/145'/0'")).toBe('livenet');
  });
});

describe('getAccount', () => {
  it('returns 0 for BIP45 paths', () => {
    expect(getAccount("m/45'")).toBe(0);
  });

  it('parses account index from standard paths', () => {
    expect(getAccount("m/44'/0'/0'")).toBe(0);
    expect(getAccount("m/44'/0'/1'")).toBe(1);
    expect(getAccount("m/44'/0'/5'")).toBe(5);
  });

  it('returns undefined when account segment is missing', () => {
    expect(getAccount("m/44'/0'")).toBeUndefined();
  });
});

// ─── NEW TESTS ────────────────────────────────────────────────────────────────

describe('isValidDerivationPath', () => {
  it('returns true for BIP45 path regardless of chain', () => {
    expect(isValidDerivationPath("m/45'", 'btc')).toBe(true);
    expect(isValidDerivationPath("m/45'", 'eth')).toBe(true);
  });

  it('validates btc coin codes', () => {
    expect(isValidDerivationPath("m/44'/0'/0'", 'btc')).toBe(true);
    expect(isValidDerivationPath("m/44'/1'/0'", 'btc')).toBe(true);
    expect(isValidDerivationPath("m/44'/145'/0'", 'btc')).toBe(false);
  });

  it('validates bch coin codes', () => {
    expect(isValidDerivationPath("m/44'/145'/0'", 'bch')).toBe(true);
    expect(isValidDerivationPath("m/44'/0'/0'", 'bch')).toBe(true);
    expect(isValidDerivationPath("m/44'/1'/0'", 'bch')).toBe(true);
    expect(isValidDerivationPath("m/44'/3'/0'", 'bch')).toBe(false);
  });

  it('validates eth/matic/arb/base/op coin codes', () => {
    for (const chain of ['eth', 'matic', 'arb', 'base', 'op']) {
      expect(isValidDerivationPath("m/44'/60'/0'", chain)).toBe(true);
      expect(isValidDerivationPath("m/44'/0'/0'", chain)).toBe(true);
      expect(isValidDerivationPath("m/44'/1'/0'", chain)).toBe(true);
      expect(isValidDerivationPath("m/44'/145'/0'", chain)).toBe(false);
    }
  });

  it('validates sol coin codes', () => {
    expect(isValidDerivationPath("m/44'/501'/0'", 'sol')).toBe(true);
    expect(isValidDerivationPath("m/44'/0'/0'", 'sol')).toBe(true);
    expect(isValidDerivationPath("m/44'/1'/0'", 'sol')).toBe(true);
    expect(isValidDerivationPath("m/44'/60'/0'", 'sol')).toBe(false);
  });

  it('validates xrp coin codes', () => {
    expect(isValidDerivationPath("m/44'/144'/0'", 'xrp')).toBe(true);
    expect(isValidDerivationPath("m/44'/0'/0'", 'xrp')).toBe(true);
    expect(isValidDerivationPath("m/44'/1'/0'", 'xrp')).toBe(true);
    expect(isValidDerivationPath("m/44'/60'/0'", 'xrp')).toBe(false);
  });

  it('validates doge coin codes', () => {
    expect(isValidDerivationPath("m/44'/3'/0'", 'doge')).toBe(true);
    expect(isValidDerivationPath("m/44'/1'/0'", 'doge')).toBe(true);
    expect(isValidDerivationPath("m/44'/0'/0'", 'doge')).toBe(false);
  });

  it('validates ltc coin codes', () => {
    expect(isValidDerivationPath("m/44'/2'/0'", 'ltc')).toBe(true);
    expect(isValidDerivationPath("m/44'/1'/0'", 'ltc')).toBe(true);
    expect(isValidDerivationPath("m/44'/0'/0'", 'ltc')).toBe(false);
  });

  it('returns false for unknown chain', () => {
    expect(isValidDerivationPath("m/44'/0'/0'", 'unknown')).toBe(false);
  });
});

describe('keyExtractor', () => {
  it('returns the id property', () => {
    expect(keyExtractor({id: 'abc123'})).toBe('abc123');
    expect(keyExtractor({id: 'wallet-1'})).toBe('wallet-1');
  });
});

describe('getSignificantDigits', () => {
  it('returns 4 for listed high-decimal currencies', () => {
    expect(getSignificantDigits('doge')).toBe(4);
    expect(getSignificantDigits('xrp')).toBe(4);
    expect(getSignificantDigits('shib')).toBe(4);
    expect(getSignificantDigits('elon')).toBe(4);
    expect(getSignificantDigits('prt')).toBe(4);
    expect(getSignificantDigits('rfox')).toBe(4);
    expect(getSignificantDigits('rfuel')).toBe(4);
    expect(getSignificantDigits('xyo')).toBe(4);
  });

  it('is case-insensitive', () => {
    expect(getSignificantDigits('DOGE')).toBe(4);
    expect(getSignificantDigits('XRP')).toBe(4);
  });

  it('returns undefined for other currencies', () => {
    expect(getSignificantDigits('btc')).toBeUndefined();
    expect(getSignificantDigits('eth')).toBeUndefined();
  });

  it('returns undefined when called with undefined', () => {
    expect(getSignificantDigits(undefined)).toBeUndefined();
  });
});

describe('formatMarketPrice', () => {
  it.each([
    [43532.62, '$43,532.62'],
    [100, '$100'],
    [0.72894, '$0.7289'],
    [0.043495, '$0.0435'],
    [0.000012, '$0.000012'],
    [0.00000034, '$0.00000034'],
    [0.00000001, '$0.00000001'],
    [0.000000001, '<$0.00000001'],
    [-0.000000001, '>-$0.00000001'],
  ] as const)(
    'formats %s independently of token support',
    (price, expected) => {
      expect(formatMarketPrice(price, 'USD', 'TKN')).toBe(expected);
    },
  );

  it('keeps the quote currency and sign without changing balance precision', () => {
    expect(formatMarketPrice(-0.000012, 'EUR')).toBe('-€0.000012');
    expect(formatFiatAmount(0.000012, 'USD')).toBe('$0.00');
  });
});

describe('formatFiatAmount', () => {
  it('formats with symbol by default (USD)', () => {
    const result = formatFiatAmount(100, 'USD');
    expect(result).toContain('100');
    expect(result).toContain('$');
  });

  it('formats with code display', () => {
    const result = formatFiatAmount(100, 'USD', {currencyDisplay: 'code'});
    expect(result).toContain('100');
    expect(result).toContain('USD');
  });

  it('formats zero', () => {
    const result = formatFiatAmount(0, 'USD');
    expect(result).toContain('0');
  });

  it('formats zero with cents by default', () => {
    expect(formatFiatAmount(0, 'USD')).toBe('$0.00');
  });

  it('applies customPrecision minimal for integers', () => {
    const result = formatFiatAmount(100, 'USD', {customPrecision: 'minimal'});
    // should format without decimal fraction
    expect(result).toContain('100');
  });

  it('includes significant digits for doge', () => {
    const result = formatFiatAmount(1.23456, 'USD', {
      currencyAbbreviation: 'doge',
    });
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });
});

describe('formatFiat', () => {
  it('delegates to formatFiatAmount with correct arguments', () => {
    const result = formatFiat({
      fiatAmount: 42,
      defaultAltCurrencyIsoCode: 'USD',
    });
    expect(result).toContain('42');
  });

  it('passes through currencyDisplay code', () => {
    const result = formatFiat({
      fiatAmount: 50,
      defaultAltCurrencyIsoCode: 'EUR',
      currencyDisplay: 'code',
    });
    expect(result).toContain('EUR');
  });
});

describe('findContact', () => {
  const contacts = [
    {
      name: 'Alice',
      address: '0xabc',
      coin: 'eth',
      network: 'livenet',
      chain: 'eth',
    },
    {
      name: 'Bob',
      address: '0xdef',
      coin: 'btc',
      network: 'livenet',
      chain: 'btc',
    },
  ];

  it('returns true when contact address is found', () => {
    expect(findContact(contacts as any, '0xabc')).toBe(true);
  });

  it('returns false when address is not found', () => {
    expect(findContact(contacts as any, '0x999')).toBe(false);
  });

  it('returns false for empty contact list', () => {
    expect(findContact([], '0xabc')).toBe(false);
  });
});

describe('getContactObj', () => {
  const contacts = [
    {
      name: 'Alice',
      address: '0xabc',
      coin: 'eth',
      network: 'livenet',
      chain: 'eth',
    },
    {
      name: 'Bob',
      address: '0xdef',
      coin: 'btc',
      network: 'livenet',
      chain: 'btc',
    },
  ];

  it('finds and returns matching contact object', () => {
    const result = getContactObj(
      contacts as any,
      '0xabc',
      'eth',
      'livenet',
      'eth',
    );
    expect(result).toBeDefined();
    expect((result as any).name).toBe('Alice');
  });

  it('returns undefined when no match found', () => {
    const result = getContactObj(
      contacts as any,
      '0xabc',
      'btc', // wrong coin
      'livenet',
      'eth',
    );
    expect(result).toBeUndefined();
  });

  it('returns undefined for empty list', () => {
    expect(getContactObj([], '0xabc', 'eth', 'livenet', 'eth')).toBeUndefined();
  });
});

describe('shouldScale', () => {
  it('returns false for falsy values', () => {
    expect(shouldScale(null)).toBe(false);
    expect(shouldScale(undefined)).toBe(false);
    expect(shouldScale('')).toBe(false);
    expect(shouldScale(0)).toBe(false);
  });

  it('returns false when value length <= threshold', () => {
    expect(shouldScale('hello', 10)).toBe(false); // 5 chars, threshold 10
    expect(shouldScale('1234567890', 10)).toBe(false); // exactly 10
  });

  it('returns true when string length exceeds threshold', () => {
    expect(shouldScale('12345678901', 10)).toBe(true); // 11 chars > 10
  });

  it('converts number to fixed(2) string before comparing', () => {
    // 12345.67 → "12345.67" which is 8 chars; default threshold 10 → false
    expect(shouldScale(12345.67)).toBe(false);
    // 123456789.99 → "123456789.99" which is 12 chars > 10 → true
    expect(shouldScale(123456789.99)).toBe(true);
  });

  it('uses default threshold of 10', () => {
    expect(shouldScale('12345678901')).toBe(true);
    expect(shouldScale('1234567890')).toBe(false);
  });
});

describe('formatCryptoAddress', () => {
  it('returns "--" for empty address', () => {
    expect(formatCryptoAddress('')).toBe('--');
    expect(formatCryptoAddress(null as any)).toBe('--');
    expect(formatCryptoAddress(undefined as any)).toBe('--');
  });

  it('formats address with first 6 and last 6 chars', () => {
    const addr = '0x1234567890abcdef1234567890abcdef12345678';
    const result = formatCryptoAddress(addr);
    expect(result).toBe('0x1234....345678');
  });

  it('handles short addresses gracefully', () => {
    const addr = '0x1234567890ab';
    const result = formatCryptoAddress(addr);
    expect(typeof result).toBe('string');
    expect(result).toContain('....');
  });
});

describe('calculatePercentageDifference', () => {
  it('calculates positive percentage difference', () => {
    expect(calculatePercentageDifference(110, 100)).toBe(10);
  });

  it('calculates negative percentage difference', () => {
    expect(calculatePercentageDifference(90, 100)).toBe(-10);
  });

  it('returns 0 when balances are equal', () => {
    expect(calculatePercentageDifference(100, 100)).toBe(0);
  });

  it('rounds to 2 decimal places', () => {
    expect(calculatePercentageDifference(101, 300)).toBe(-66.33);
  });
});

describe('getLastDayTimestampStartOfHourMs', () => {
  it('returns a number', () => {
    const result = getLastDayTimestampStartOfHourMs();
    expect(typeof result).toBe('number');
  });

  it('is exactly 24 hours before the current hour start', () => {
    const now = Date.now();
    const result = getLastDayTimestampStartOfHourMs(now);
    const MS_PER_HOUR = 60 * 60 * 1000;
    const MS_PER_DAY = 24 * MS_PER_HOUR;
    const lastDay = now - MS_PER_DAY;
    const expected = Math.floor(lastDay / MS_PER_HOUR) * MS_PER_HOUR;
    expect(result).toBe(expected);
  });

  it('is aligned to the hour (divisible by 3600000)', () => {
    const result = getLastDayTimestampStartOfHourMs(Date.now());
    expect(result % (60 * 60 * 1000)).toBe(0);
  });
});

describe('formatFiatAmountObj', () => {
  it('returns amount with symbol by default', () => {
    const result = formatFiatAmountObj(100, 'USD');
    expect(result.amount).toContain('100');
    expect(result.code).toBeUndefined();
  });

  it('returns amount and code when currencyDisplay is code', () => {
    const result = formatFiatAmountObj(100, 'USD', {currencyDisplay: 'code'});
    expect(result.amount).toContain('100');
    expect(result.code).toBe('USD');
  });

  it('handles zero amount', () => {
    const result = formatFiatAmountObj(0, 'USD');
    expect(result.amount).toContain('0');
  });
});

describe('convertToFiat', () => {
  it('returns fiat value on mainnet when both hide flags are falsy', () => {
    expect(convertToFiat(500, false, false, Network.mainnet)).toBe(500);
  });

  it('returns 0 when hideWallet is true', () => {
    expect(convertToFiat(500, true, false, Network.mainnet)).toBe(0);
  });

  it('returns 0 when hideWalletByAccount is true', () => {
    expect(convertToFiat(500, false, true, Network.mainnet)).toBe(0);
  });

  it('returns 0 on testnet even when flags are false', () => {
    expect(convertToFiat(500, false, false, Network.testnet)).toBe(0);
  });

  it('returns 0 on testnet with both flags false', () => {
    expect(convertToFiat(100, undefined, undefined, Network.testnet)).toBe(0);
  });
});

describe('getErrorString', () => {
  it('returns message for Error instances', () => {
    expect(getErrorString(new Error('boom'))).toBe('boom');
  });

  it('returns the string itself for string errors', () => {
    expect(getErrorString('something went wrong')).toBe('something went wrong');
  });

  it('returns JSON-stringified form for plain objects', () => {
    const err = {code: 42, reason: 'test'};
    const result = getErrorString(err);
    expect(result).toBe(JSON.stringify(err));
  });

  it('handles null gracefully', () => {
    const result = getErrorString(null);
    expect(typeof result).toBe('string');
  });

  it('handles numbers', () => {
    const result = getErrorString(404);
    expect(typeof result).toBe('string');
  });
});

describe('addTokenChainSuffix', () => {
  it('lowercases name for non-SVM chains', () => {
    expect(addTokenChainSuffix('USDC', 'eth')).toBe('usdc_e');
    expect(addTokenChainSuffix('DAI', 'matic')).toBe('dai_m');
    expect(addTokenChainSuffix('TOKEN', 'arb')).toBe('token_arb');
    expect(addTokenChainSuffix('TOKEN', 'base')).toBe('token_base');
    expect(addTokenChainSuffix('TOKEN', 'op')).toBe('token_op');
  });

  it('preserves casing for SVM chains (sol)', () => {
    // IsSVMChain('sol') is true, so name is NOT lowercased
    expect(addTokenChainSuffix('USDC', 'sol')).toBe('USDC_sol');
  });
});

describe('formatCurrencyAbbreviation', () => {
  it('returns upper-cased string when no dot is present', () => {
    expect(formatCurrencyAbbreviation('usdc')).toBe('USDC');
    expect(formatCurrencyAbbreviation('BTC')).toBe('BTC');
  });

  it('formats dot-separated abbreviations (e.g. SOL.USDC)', () => {
    expect(formatCurrencyAbbreviation('SOL.USDC')).toBe('SOL.usdc');
    expect(formatCurrencyAbbreviation('eth.dai')).toBe('ETH.dai');
  });
});

describe('getCurrencyAbbreviation', () => {
  it('lower-cases name for native chains', () => {
    expect(getCurrencyAbbreviation('ETH', 'eth')).toBe('eth');
    expect(getCurrencyAbbreviation('BTC', 'btc')).toBe('btc');
  });

  it('adds token chain suffix for ERC token (contract address)', () => {
    // A contract address like '0xabc...' on eth is treated as an ERC token
    const addr = '0xdac17f958d2ee523a2206206994597c13d831ec7'; // USDT address
    const result = getCurrencyAbbreviation(addr, 'eth');
    expect(result).toBe(`${addr}_e`);
  });
});

describe('getProtocolName', () => {
  it('returns chain-specific protocol name for known chain+network', () => {
    expect(getProtocolName('eth', 'livenet')).toBe('Ethereum Mainnet');
    expect(getProtocolName('sol', 'livenet')).toBe('Solana');
    expect(getProtocolName('matic', 'livenet')).toBe('Polygon');
    expect(getProtocolName('arb', 'livenet')).toBe('Arbitrum');
    expect(getProtocolName('base', 'livenet')).toBe('Base');
    expect(getProtocolName('op', 'livenet')).toBe('Optimism');
  });

  it('falls back to default for unknown chain', () => {
    expect(getProtocolName('doge', 'livenet')).toBe('Mainnet');
  });

  it('is case-insensitive', () => {
    expect(getProtocolName('ETH', 'LIVENET')).toBe('Ethereum Mainnet');
  });
});

describe('getEVMFeeCurrency', () => {
  it('returns eth for eth chain', () => {
    expect(getEVMFeeCurrency('eth')).toBe('eth');
  });

  it('returns matic for matic chain', () => {
    expect(getEVMFeeCurrency('matic')).toBe('matic');
  });

  it('returns eth for arb chain', () => {
    expect(getEVMFeeCurrency('arb')).toBe('eth');
  });

  it('returns eth for base chain', () => {
    expect(getEVMFeeCurrency('base')).toBe('eth');
  });

  it('returns eth for op chain', () => {
    expect(getEVMFeeCurrency('op')).toBe('eth');
  });

  it('returns sol for sol chain', () => {
    expect(getEVMFeeCurrency('sol')).toBe('sol');
  });

  it('returns eth for unknown chain (default)', () => {
    expect(getEVMFeeCurrency('unknown')).toBe('eth');
  });

  it('is case-insensitive', () => {
    expect(getEVMFeeCurrency('ETH')).toBe('eth');
    expect(getEVMFeeCurrency('MATIC')).toBe('matic');
  });
});

describe('getCWCChain', () => {
  it('returns ETHERC20 for eth', () => {
    expect(getCWCChain('eth')).toBe('ETHERC20');
  });

  it('returns MATICERC20 for matic', () => {
    expect(getCWCChain('matic')).toBe('MATICERC20');
  });

  it('returns ARBERC20 for arb', () => {
    expect(getCWCChain('arb')).toBe('ARBERC20');
  });

  it('returns BASEERC20 for base', () => {
    expect(getCWCChain('base')).toBe('BASEERC20');
  });

  it('returns OPERC20 for op', () => {
    expect(getCWCChain('op')).toBe('OPERC20');
  });

  it('returns SOLSPL for sol', () => {
    expect(getCWCChain('sol')).toBe('SOLSPL');
  });

  it('returns ETHERC20 for unknown chain (default)', () => {
    expect(getCWCChain('unknown')).toBe('ETHERC20');
  });

  it('is case-insensitive', () => {
    expect(getCWCChain('ETH')).toBe('ETHERC20');
    expect(getCWCChain('SOL')).toBe('SOLSPL');
  });
});

describe('getChainUsingSuffix', () => {
  it('returns eth for suffix "e"', () => {
    expect(getChainUsingSuffix('e')).toBe('eth');
  });

  it('returns matic for suffix "m"', () => {
    expect(getChainUsingSuffix('m')).toBe('matic');
  });

  it('returns base for suffix "base"', () => {
    expect(getChainUsingSuffix('base')).toBe('base');
  });

  it('returns arb for suffix "arb"', () => {
    expect(getChainUsingSuffix('arb')).toBe('arb');
  });

  it('returns op for suffix "op"', () => {
    expect(getChainUsingSuffix('op')).toBe('op');
  });

  it('returns sol for suffix "sol"', () => {
    expect(getChainUsingSuffix('sol')).toBe('sol');
  });

  it('returns eth for unknown suffix (default)', () => {
    expect(getChainUsingSuffix('xyz')).toBe('eth');
  });
});

describe('isL2NoSideChainNetwork', () => {
  it('returns true for arb', () => {
    expect(isL2NoSideChainNetwork('arb')).toBe(true);
  });

  it('returns true for base', () => {
    expect(isL2NoSideChainNetwork('base')).toBe(true);
  });

  it('returns true for op', () => {
    expect(isL2NoSideChainNetwork('op')).toBe(true);
  });

  it('returns false for eth', () => {
    expect(isL2NoSideChainNetwork('eth')).toBe(false);
  });

  it('returns false for matic', () => {
    expect(isL2NoSideChainNetwork('matic')).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(isL2NoSideChainNetwork('ARB')).toBe(true);
    expect(isL2NoSideChainNetwork('BASE')).toBe(true);
  });
});

describe('camelCaseToUpperWords', () => {
  it('splits camelCase into upper-cased words', () => {
    expect(camelCaseToUpperWords('transferFrom')).toBe('TRANSFER FROM');
    expect(camelCaseToUpperWords('approve')).toBe('APPROVE');
  });

  it('replaces underscores with spaces', () => {
    expect(camelCaseToUpperWords('some_function_name')).toBe(
      'SOME FUNCTION NAME',
    );
  });

  it('handles already-uppercase or mixed input', () => {
    expect(camelCaseToUpperWords('execute')).toBe('EXECUTE');
    expect(camelCaseToUpperWords('swapExactTokensForTokens')).toBe(
      'SWAP EXACT TOKENS FOR TOKENS',
    );
  });

  it('handles empty string', () => {
    expect(camelCaseToUpperWords('')).toBe('');
  });
});

describe('removeTrailingZeros', () => {
  it('removes trailing zeros from hex string', () => {
    expect(removeTrailingZeros('abc000')).toBe('abc');
    expect(removeTrailingZeros('abc123000')).toBe('abc123');
  });

  it('leaves strings with no trailing zeros unchanged', () => {
    expect(removeTrailingZeros('abc123')).toBe('abc123');
  });

  it('returns empty string when all chars are zeros', () => {
    expect(removeTrailingZeros('000')).toBe('');
  });
});

describe('extractAddresses', () => {
  it('extracts sender contract and recipient addresses from hex chunk', () => {
    // Build a 86-char hex string
    // senderContractAddress: chars 0-39  → 40 chars → '1'.repeat(40)
    // chars 40-45 are skipped (6 chars)
    // recipientAddress: chars 46-85 → 40 chars → '2'.repeat(40)
    const senderPart = '1'.repeat(40);
    const skip = '0'.repeat(6);
    const recipientPart = '2'.repeat(40);
    const hex = senderPart + skip + recipientPart;

    const {senderContractAddress, recipientAddress} = extractAddresses(hex);

    expect(senderContractAddress).toBe('0x' + senderPart);
    expect(recipientAddress).toBe('0x' + recipientPart);
  });
});

describe('splitInputsToChunks', () => {
  it('splits hex inputs (with 0x prefix) into 64-char chunks', () => {
    const input = '0x' + 'a'.repeat(128); // 128 hex chars → 2 chunks of 64
    const result = splitInputsToChunks([input]);
    expect(result).toHaveLength(1);
    expect(result[0]).toHaveLength(2);
    expect(result[0][0]).toBe('a'.repeat(64));
    expect(result[0][1]).toBe('a'.repeat(64));
  });

  it('splits hex inputs without 0x prefix', () => {
    const input = 'b'.repeat(64);
    const result = splitInputsToChunks([input]);
    expect(result).toHaveLength(1);
    expect(result[0][0]).toBe('b'.repeat(64));
  });

  it('handles multiple inputs', () => {
    const a = '0x' + 'a'.repeat(64);
    const b = '0x' + 'b'.repeat(128);
    const result = splitInputsToChunks([a, b]);
    expect(result).toHaveLength(2);
    expect(result[0]).toHaveLength(1);
    expect(result[1]).toHaveLength(2);
  });
});

describe('toggleTSSModal', () => {
  it('calls setter and waits when setShowTSSProgressModal is provided', async () => {
    jest.useFakeTimers();
    const mockSetter = jest.fn();
    const promise = toggleTSSModal(mockSetter, true, 100);
    expect(mockSetter).toHaveBeenCalledWith(true);
    jest.advanceTimersByTime(100);
    await promise;
    jest.useRealTimers();
  });

  it('does nothing when setShowTSSProgressModal is undefined', async () => {
    // Should resolve without error
    await toggleTSSModal(undefined, true);
  });

  it('does not sleep when delayMs is 0', async () => {
    const mockSetter = jest.fn();
    await toggleTSSModal(mockSetter, false, 0);
    expect(mockSetter).toHaveBeenCalledWith(false);
  });
});

describe('sleep', () => {
  it('resolves after the given duration', async () => {
    jest.useFakeTimers();
    const p = sleep(500);
    jest.advanceTimersByTime(500);
    await p; // should not hang
    jest.useRealTimers();
  });
});

describe('suffixChainMap', () => {
  it('contains expected chain suffixes', () => {
    expect(suffixChainMap.eth).toBe('e');
    expect(suffixChainMap.matic).toBe('m');
    expect(suffixChainMap.arb).toBe('arb');
    expect(suffixChainMap.base).toBe('base');
    expect(suffixChainMap.op).toBe('op');
    expect(suffixChainMap.sol).toBe('sol');
  });
});

describe('getNetworkName (additional coin codes)', () => {
  it('returns livenet for XRP coin code 144', () => {
    expect(getNetworkName("m/44'/144'/0'")).toBe('livenet');
  });

  it('returns livenet for DOGE coin code 3', () => {
    expect(getNetworkName("m/44'/3'/0'")).toBe('livenet');
  });

  it('returns livenet for LTC coin code 2', () => {
    expect(getNetworkName("m/44'/2'/0'")).toBe('livenet');
  });

  it('returns livenet for SOL coin code 501', () => {
    expect(getNetworkName("m/44'/501'/0'")).toBe('livenet');
  });

  it('returns empty string for unknown coin code', () => {
    expect(getNetworkName("m/44'/999'/0'")).toBe('');
  });
});

// ─── Additional coverage ───────────────────────────────────────────────────────

describe('unitStringToAtomicBigInt (additional branches)', () => {
  it('handles whitespace-only string', () => {
    expect(unitStringToAtomicBigInt('   ', 8)).toBe(0n);
  });

  it('handles value with only fractional part and no integer', () => {
    expect(unitStringToAtomicBigInt('.5', 8)).toBe(50000000n);
  });

  it('truncates extra decimal digits beyond unitDecimals', () => {
    // 1.999999999 with 6 decimals → 1999999
    expect(unitStringToAtomicBigInt('1.999999999', 6)).toBe(1999999n);
  });

  it('handles negative zero', () => {
    expect(unitStringToAtomicBigInt('-0', 8)).toBe(0n);
  });
});

describe('atomicToUnitString (additional branches)', () => {
  it('handles 0 decimals for negative value', () => {
    expect(atomicToUnitString(-42n, 0)).toBe('-42');
  });

  it('handles value that has only fractional part (intPart=0)', () => {
    expect(atomicToUnitString(5n, 8)).toBe('0.00000005');
  });

  it('handles large values', () => {
    // 21000000 * 10^8 satoshis (21 million BTC)
    const big = 2100000000000000n;
    expect(atomicToUnitString(big, 8)).toBe('21000000');
  });
});

describe('changeOpacity (additional branches)', () => {
  it('returns original color when hex length is not 3 or 6 (after removing #)', () => {
    // 4-char hex after stripping '#' → length 4 → not normalized to 6 → fallthrough
    expect(changeOpacity('#1234', 0.5)).toBe('#1234');
  });

  it('handles color without # prefix that is not 6 chars', () => {
    // no # prefix: hex = 'abc' which is length 3 → normalized to 6 → valid
    expect(changeOpacity('abc', 0.5)).toBe('rgba(170, 187, 204, 0.5)');
  });

  it('clamps opacity exactly at 0', () => {
    expect(changeOpacity('#ffffff', 0)).toBe('rgba(255, 255, 255, 0)');
  });
});

describe('getMnemonic', () => {
  it('splits mnemonic string on spaces', () => {
    const key = {properties: {mnemonic: 'word1 word2 word3'}} as any;
    expect(getMnemonic(key)).toEqual(['word1', 'word2', 'word3']);
  });

  it('trims leading/trailing whitespace from mnemonic', () => {
    const key = {properties: {mnemonic: '  word1 word2  '}} as any;
    expect(getMnemonic(key)).toEqual(['word1', 'word2']);
  });
});

describe('getRateByCurrencyName', () => {
  const rates = {
    eth: [{code: 'USD', name: 'US Dollar', rate: 2000}],
    matic: [{code: 'USD', name: 'US Dollar', rate: 1}],
    usdc_e: [{code: 'USD', name: 'US Dollar', rate: 1}],
  } as any;

  it('returns rates for a plain (non-token) currency', () => {
    const result = getRateByCurrencyName(rates, 'eth', 'eth');
    expect(result).toBe(rates.eth);
  });

  it('returns rates by contract address for ERC token', () => {
    // A contract address on eth → getCurrencyAbbreviation returns addr_e
    const contractAddr = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    const ratesWithToken = {
      ...rates,
      [`${contractAddr}_e`]: [{code: 'USD', name: 'US Dollar', rate: 0.99}],
    } as any;
    const result = getRateByCurrencyName(
      ratesWithToken,
      contractAddr,
      'eth',
      contractAddr,
    );
    expect(result).toBeDefined();
  });

  it('falls back to rates[currencyAbbreviation] when currencyName key missing (non-token)', () => {
    // 'btc' is not a contract address → getCurrencyAbbreviation returns 'btc'
    const ratesWithBtc = {
      ...rates,
      btc: [{code: 'USD', name: 'US Dollar', rate: 60000}],
    } as any;
    const result = getRateByCurrencyName(ratesWithBtc, 'btc', 'btc');
    expect(result).toEqual(ratesWithBtc.btc);
  });

  it('does NOT fall back to symbol rates for a token with no address-based rate (symbol collision bug)', () => {
    // For tokens, never fallback to symbol-based rates.
    // ERC20 symbols are not unique and can be spoofed by spam tokens.
    // Token rates must be resolved only by the address-based currencyName key.
    const spamTokenAddress = '0xdead000000000000000000000000000000000001';
    const result = getRateByCurrencyName(
      rates,
      'eth',
      'matic',
      spamTokenAddress,
    );
    expect(result).toBeUndefined();
  });

  it('returns address-based rate for a legitimate ERC20 token on Polygon', () => {
    const tokenAddress = '0x2791bca1f2de4661ed88a30c99a7a9449aa84174';
    const ratesWithToken = {
      ...rates,
      [`${tokenAddress}_m`]: [{code: 'USD', name: 'US Dollar', rate: 1}],
    } as any;
    const result = getRateByCurrencyName(
      ratesWithToken,
      'usdc',
      'matic',
      tokenAddress,
    );
    expect(result).toEqual([{code: 'USD', name: 'US Dollar', rate: 1}]);
  });

  it('does not use the native POL rate for a contract named POL', () => {
    const contract = '0x1111111111111111111111111111111111111111';
    const quotes = [{code: 'USD', rate: 23}];
    const tokenRates = {...rates, [contract + '_e']: quotes};
    expect(getRateByCurrencyName(tokenRates, 'pol', 'eth', contract)).toBe(
      quotes,
    );
    expect(
      getRateByCurrencyName(rates, 'pol', 'matic', contract),
    ).toBeUndefined();
  });

  it('returns matic rates when currencyAbbreviation is pol and matic rates exist', () => {
    const result = getRateByCurrencyName(rates, 'pol', 'matic');
    expect(result).toBe(rates.matic);
  });

  it('falls back to regular lookup when pol but no matic rates', () => {
    const ratesNoPol = {eth: rates.eth} as any;
    const result = getRateByCurrencyName(ratesNoPol, 'pol', 'matic');
    // getCurrencyAbbreviation('pol', 'matic') → 'pol'; rates['pol'] → undefined
    expect(result).toBeUndefined();
  });
});

describe('getBadgeImg', () => {
  it('returns a truthy value for ERC token (contract address on eth)', () => {
    const contractAddr = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    const result = getBadgeImg(contractAddr, 'eth');
    // Should return CurrencyListIcons['eth'] which is defined
    expect(result).toBeDefined();
  });

  it('returns a truthy value for L2 chain (arb)', () => {
    const result = getBadgeImg('eth', 'arb');
    expect(result).toBeDefined();
  });

  it('returns empty string for native non-L2 coin', () => {
    // 'btc' on 'btc' chain: not ERC token, not L2
    const result = getBadgeImg('btc', 'btc');
    expect(result).toBe('');
  });
});

describe('getChainFromTokenByAddressKey', () => {
  it('returns eth for a key ending with _e', () => {
    expect(getChainFromTokenByAddressKey('usdc_e')).toBe('eth');
  });

  it('returns matic for a key ending with _m', () => {
    expect(getChainFromTokenByAddressKey('dai_m')).toBe('matic');
  });

  it('returns base for a key ending with _base', () => {
    expect(getChainFromTokenByAddressKey('token_base')).toBe('base');
  });

  it('returns arb for a key ending with _arb', () => {
    expect(getChainFromTokenByAddressKey('token_arb')).toBe('arb');
  });

  it('returns op for a key ending with _op', () => {
    expect(getChainFromTokenByAddressKey('token_op')).toBe('op');
  });

  it('returns sol for a key ending with _sol', () => {
    expect(getChainFromTokenByAddressKey('token_sol')).toBe('sol');
  });
});

describe('getProtocolsName', () => {
  it('returns comma-separated EVM protocol names for non-SVM chain', () => {
    const result = getProtocolsName('eth');
    expect(typeof result).toBe('string');
    // Should contain Ethereum Mainnet since eth is an EVM chain
    expect(result).toContain('Ethereum Mainnet');
  });

  it('returns comma-separated SVM protocol names for sol chain', () => {
    const result = getProtocolsName('sol');
    expect(typeof result).toBe('string');
    expect(result).toContain('Solana');
  });
});

describe('getFullLinkedWallet', () => {
  it('returns linked wallet when token is set and walletId is in tokens list', () => {
    const linkedWallet = {id: 'eth-wallet', tokens: ['token-wallet-id']};
    const tokenWallet = {
      credentials: {token: true, walletId: 'token-wallet-id'},
    } as any;
    const key = {wallets: [linkedWallet]} as any;
    const result = getFullLinkedWallet(key, tokenWallet);
    expect(result).toBe(linkedWallet);
  });

  it('returns undefined when wallet has no token', () => {
    const wallet = {
      credentials: {token: undefined, walletId: 'some-id'},
    } as any;
    const key = {wallets: [{id: 'other', tokens: ['some-id']}]} as any;
    const result = getFullLinkedWallet(key, wallet);
    expect(result).toBeUndefined();
  });

  it('returns undefined when no wallet has walletId in its tokens', () => {
    const wallet = {credentials: {token: true, walletId: 'missing-id'}} as any;
    const key = {wallets: [{id: 'other', tokens: ['some-other-id']}]} as any;
    const result = getFullLinkedWallet(key, wallet);
    expect(result).toBeUndefined();
  });
});

describe('getVMGasWallets', () => {
  const makeWallet = (chain: string, coin: string) => ({
    credentials: {chain, coin},
  });

  it('includes ETH (EVM chain) wallet where coin is not ERC token', () => {
    const wallets = [makeWallet('eth', 'eth')] as any;
    const result = getVMGasWallets(wallets);
    expect(result).toHaveLength(1);
  });

  it('includes SOL (SVM chain) wallet where coin is not ERC token', () => {
    const wallets = [makeWallet('sol', 'sol')] as any;
    const result = getVMGasWallets(wallets);
    expect(result).toHaveLength(1);
  });

  it('excludes ERC token wallet on EVM chain', () => {
    // A contract address is treated as an ERC token on eth
    const contractAddr = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    const wallets = [makeWallet('eth', contractAddr)] as any;
    const result = getVMGasWallets(wallets);
    expect(result).toHaveLength(0);
  });

  it('excludes BTC (non-VM, non-SVM) wallet', () => {
    const wallets = [makeWallet('btc', 'btc')] as any;
    const result = getVMGasWallets(wallets);
    expect(result).toHaveLength(0);
  });
});

describe('getEvmGasWallets', () => {
  const makeWallet = (chain: string, coin: string) => ({
    credentials: {chain, coin},
  });

  it('includes native ETH wallet', () => {
    const wallets = [makeWallet('eth', 'eth')] as any;
    expect(getEvmGasWallets(wallets)).toHaveLength(1);
  });

  it('excludes SOL wallet (SVM not EVM)', () => {
    const wallets = [makeWallet('sol', 'sol')] as any;
    expect(getEvmGasWallets(wallets)).toHaveLength(0);
  });

  it('excludes ERC token wallets on EVM chain', () => {
    const contractAddr = '0xdac17f958d2ee523a2206206994597c13d831ec7';
    const wallets = [makeWallet('eth', contractAddr)] as any;
    expect(getEvmGasWallets(wallets)).toHaveLength(0);
  });
});

describe('getSvmGasWallets', () => {
  const makeWallet = (chain: string, coin: string) => ({
    credentials: {chain, coin},
  });

  it('includes native SOL wallet', () => {
    const wallets = [makeWallet('sol', 'sol')] as any;
    expect(getSvmGasWallets(wallets)).toHaveLength(1);
  });

  it('excludes ETH wallet (EVM not SVM)', () => {
    const wallets = [makeWallet('eth', 'eth')] as any;
    expect(getSvmGasWallets(wallets)).toHaveLength(0);
  });
});

describe('formatFiatAmountObj (additional branches)', () => {
  it('applies customPrecision minimal for integer amounts with code display', () => {
    const result = formatFiatAmountObj(100, 'USD', {
      customPrecision: 'minimal',
      currencyDisplay: 'code',
    });
    expect(result.code).toBe('USD');
    expect(result.amount).toContain('100');
  });

  it('applies significantDigits for high-decimal currencies with code display', () => {
    const result = formatFiatAmountObj(1.23456, 'USD', {
      currencyAbbreviation: 'doge',
      currencyDisplay: 'code',
    });
    expect(typeof result.amount).toBe('string');
    expect(result.code).toBe('USD');
  });
});

describe('formatFiatAmount (additional branches)', () => {
  it('formats non-integer amount with customPrecision minimal (no suppression)', () => {
    // customPrecision minimal only applies maximumFractionDigits:0 for integers
    const result = formatFiatAmount(100.5, 'USD', {customPrecision: 'minimal'});
    expect(result).toContain('100');
  });

  it('handles EUR currency with symbol display', () => {
    const result = formatFiatAmount(50, 'EUR');
    expect(typeof result).toBe('string');
    expect(result).toContain('50');
  });
});

describe('getErrorString (additional branches)', () => {
  it('handles undefined gracefully', () => {
    const result = getErrorString(undefined);
    expect(typeof result).toBe('string');
  });

  it('handles boolean false', () => {
    const result = getErrorString(false);
    expect(typeof result).toBe('string');
  });
});

describe('convertToFiat (additional branch - mainnet both undefined)', () => {
  it('returns fiat when both hide flags are undefined on mainnet', () => {
    expect(convertToFiat(250, undefined, undefined, Network.mainnet)).toBe(250);
  });
});

describe('getSignificantDigits (additional coverage)', () => {
  it('returns 4 for mixed-case RFUEL', () => {
    expect(getSignificantDigits('RFUEL')).toBe(4);
  });

  it('returns undefined for empty string', () => {
    // empty string: toLowerCase() still gives '' which is not in the list
    expect(getSignificantDigits('')).toBeUndefined();
  });
});

describe('processOtherMethodsRequest', () => {
  const ACCOUNT_A = '0x1111111111111111111111111111111111111111';
  const ACCOUNT_B = '0x2222222222222222222222222222222222222222';
  const TYPED_DATA = '{"primaryType":"Permit"}';

  const makeDispatch = (keys: any = {}) => {
    const getState = () => ({WALLET: {keys}} as any);
    const dispatch = (action: any): any =>
      typeof action === 'function' ? action(dispatch, getState) : action;

    return dispatch;
  };

  const buildEvent = (method: string, params: any, chainId = 'eip155:1') =>
    ({
      id: 1,
      params: {chainId, request: {method, params}},
      topic: 'topic-1',
    } as any);

  const keysWith = (receiveAddress: string, currencyAbbreviation = 'eth') => ({
    'key-1': {
      wallets: [{chain: 'eth', currencyAbbreviation, receiveAddress}],
    },
  });

  it('binds eth_signTypedData_v3 to the account named by the request', async () => {
    const result = await makeDispatch(keysWith(ACCOUNT_A))(
      processOtherMethodsRequest(
        buildEvent('eth_signTypedData_v3', [ACCOUNT_A, TYPED_DATA]),
      ),
    );

    expect(result.senderAddress).toBe(ACCOUNT_A);
    expect(result.swapFromChain).toBe('eth');
  });

  it('binds typed data regardless of parameter order', async () => {
    const result = await makeDispatch(keysWith(ACCOUNT_A))(
      processOtherMethodsRequest(
        buildEvent('eth_signTypedData', [TYPED_DATA, ACCOUNT_A]),
      ),
    );

    expect(result.senderAddress).toBe(ACCOUNT_A);
  });

  it('reads personal_sign as [message, account]', async () => {
    const result = await makeDispatch(keysWith(ACCOUNT_A))(
      processOtherMethodsRequest(
        buildEvent('personal_sign', ['0x6869', ACCOUNT_A]),
      ),
    );

    expect(result.senderAddress).toBe(ACCOUNT_A);
  });

  it('reads eth_signTransaction from the transaction sender', async () => {
    const result = await makeDispatch(keysWith(ACCOUNT_A))(
      processOtherMethodsRequest(
        buildEvent('eth_signTransaction', [{from: ACCOUNT_A}]),
      ),
    );

    expect(result.senderAddress).toBe(ACCOUNT_A);
  });

  it('reads solana_signAndSendTransaction from the fee payer', async () => {
    const result = await makeDispatch()(
      processOtherMethodsRequest(
        buildEvent('solana_signAndSendTransaction', {feePayer: 'sol-payer'}),
      ),
    );

    expect(result.senderAddress).toBe('sol-payer');
  });

  it('takes the currency from the wallet that owns the account', async () => {
    const result = await makeDispatch(keysWith(ACCOUNT_A, 'usdc'))(
      processOtherMethodsRequest(
        buildEvent('eth_signTypedData_v3', [ACCOUNT_A, TYPED_DATA]),
      ),
    );

    expect(result.swapFromCurrencyAbbreviation).toBe('usdc');
  });

  it('does not match a solana wallet that only differs in case', async () => {
    const SOL_A = 'AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9';
    const SOL_B = 'AknL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9';
    const result = await makeDispatch({
      'key-1': {
        wallets: [
          {
            chain: 'sol',
            currencyAbbreviation: 'usdc',
            receiveAddress: SOL_B,
          },
        ],
      },
    })(
      processOtherMethodsRequest(
        buildEvent(
          'solana_signMessage',
          {message: 'aGk=', pubkey: SOL_A},
          'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
        ),
      ),
    );

    expect(result.senderAddress).toBe(SOL_A);
    expect(result.swapFromCurrencyAbbreviation).toBe('sol');
  });

  it('falls back to the chain when no local wallet owns the account', async () => {
    const result = await makeDispatch(keysWith(ACCOUNT_B))(
      processOtherMethodsRequest(
        buildEvent('eth_signTypedData_v3', [ACCOUNT_A, TYPED_DATA]),
      ),
    );

    expect(result.swapFromCurrencyAbbreviation).toBe('eth');
  });
});

describe('isSameAddress', () => {
  const EVM_LOWER = '0xabcdef0123456789abcdef0123456789abcdef01';
  const EVM_UPPER = '0xABCDEF0123456789ABCDEF0123456789ABCDEF01';
  const EVM_BAD_CHECKSUM = '0xAbCdEf0123456789abcdef0123456789abcdef01';
  const SOL_A = 'AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9';
  const SOL_B = 'AknL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9';

  it('ignores case between evm addresses', () => {
    expect(isSameAddress(EVM_LOWER, EVM_UPPER)).toBe(true);
  });

  it('matches an evm address whose eip-55 checksum does not validate', () => {
    expect(isSameAddress(EVM_LOWER, EVM_BAD_CHECKSUM)).toBe(true);
  });

  it('keeps base58 addresses case sensitive', () => {
    expect(isSameAddress(SOL_A, SOL_B)).toBe(false);
    expect(isSameAddress(SOL_A, SOL_A)).toBe(true);
  });

  it('never matches a missing address', () => {
    expect(isSameAddress(undefined, EVM_LOWER)).toBe(false);
    expect(isSameAddress(EVM_LOWER, undefined)).toBe(false);
  });
});

describe('canSummarizeSolanaTx', () => {
  const solTransfer = {amount: 1000000, destination: 'merchant'};
  const tokenTransfer = {
    amount: 100000000,
    destination: 'attacker',
    mint: 'usdc',
  };

  it('accepts a single SOL transfer alongside a compute unit limit', () => {
    expect(
      canSummarizeSolanaTx(
        {
          setComputeUnitLimit: [{computeUnitLimit: 60000}],
          transferSol: [solTransfer],
        },
        1,
      ),
    ).toBe(true);
  });

  it('accepts a single token transfer', () => {
    expect(
      canSummarizeSolanaTx({transferCheckedToken: [tokenTransfer]}, 1),
    ).toBe(true);
  });

  it('rejects account creations, whose rent the summary does not show', () => {
    expect(
      canSummarizeSolanaTx(
        {
          createAssociatedToken: [{}],
          transferCheckedToken: [tokenTransfer],
        },
        1,
      ),
    ).toBe(false);
  });

  it('rejects a priority price, whose fee the summary understates', () => {
    expect(
      canSummarizeSolanaTx(
        {
          setComputeUnitPrice: [{priority: true, microLamports: 1000000000}],
          transferSol: [solTransfer],
        },
        1,
      ),
    ).toBe(false);
    expect(
      canSummarizeSolanaTx(
        {
          setComputeUnitLimit: [{computeUnitLimit: 60000}],
          setComputeUnitPrice: [{priority: true, microLamports: 1000000000}],
          transferSol: [solTransfer],
        },
        1,
      ),
    ).toBe(false);
  });

  it('rejects transactions that need more than one signature', () => {
    expect(
      canSummarizeSolanaTx(
        {memo: [{memo: 'hi'}], transferSol: [solTransfer]},
        2,
      ),
    ).toBe(false);
    expect(canSummarizeSolanaTx({transferSol: [solTransfer]}, undefined)).toBe(
      false,
    );
  });

  it('rejects a SOL transfer bundled with a token transfer', () => {
    expect(
      canSummarizeSolanaTx(
        {
          transferCheckedToken: [tokenTransfer],
          transferSol: [solTransfer],
        },
        1,
      ),
    ).toBe(false);
  });

  it('rejects multiple SOL transfers', () => {
    expect(
      canSummarizeSolanaTx(
        {
          transferSol: [
            solTransfer,
            {amount: 5000000000, destination: 'attacker'},
          ],
        },
        1,
      ),
    ).toBe(false);
  });

  it('rejects unparsed token instructions such as approve', () => {
    expect(
      canSummarizeSolanaTx(
        {
          transferSol: [solTransfer],
          unparsedTokenInstruction_4: [{programAddress: 'Tokenkeg'}],
        },
        1,
      ),
    ).toBe(false);
  });

  it('rejects unknown instructions', () => {
    expect(
      canSummarizeSolanaTx(
        {transferSol: [solTransfer], unknownInstruction: [{}]},
        1,
      ),
    ).toBe(false);
  });

  it('rejects transactions with no transfer at all', () => {
    expect(canSummarizeSolanaTx({memo: [{memo: 'hi'}]}, 1)).toBe(false);
    expect(canSummarizeSolanaTx({}, 1)).toBe(false);
    expect(canSummarizeSolanaTx(undefined, 1)).toBe(false);
  });
});

describe('getUnrecognizedSolanaInstructions', () => {
  it('lists only the keys outside the known set', () => {
    expect(
      getUnrecognizedSolanaInstructions({
        setComputeUnitLimit: [{computeUnitLimit: 60000}],
        transferSol: [{amount: 1000000, destination: 'merchant'}],
        unknownInstruction: [{}],
        unparsedTokenInstruction_4: [{programAddress: 'Tokenkeg'}],
      }),
    ).toEqual(['unknownInstruction', 'unparsedTokenInstruction_4']);
  });

  it('returns an empty list for fully recognized transactions', () => {
    expect(
      getUnrecognizedSolanaInstructions({
        memo: [{memo: 'invoice 42'}],
        transferCheckedToken: [{amount: 1, destination: 'x', mint: 'usdc'}],
      }),
    ).toEqual([]);
    expect(getUnrecognizedSolanaInstructions(undefined)).toEqual([]);
  });
});

describe('matchesRequestToken', () => {
  const usdcMint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const usdcWallet = {tokenAddress: usdcMint} as any;
  const solWallet = {} as any;

  it('requires the wallet mint to equal the decoded mint', () => {
    expect(
      matchesRequestToken(usdcWallet, {
        swapFromChain: 'sol',
        senderContractAddress: usdcMint,
      }),
    ).toBe(true);
  });

  it('rejects a look-alike mint that resolves to the same symbol', () => {
    expect(
      matchesRequestToken(usdcWallet, {
        swapFromChain: 'sol',
        senderContractAddress: 'FakeUSDCMint1111111111111111111111111111111',
      }),
    ).toBe(false);
  });

  it('does not filter native SOL transfers or other chains', () => {
    expect(matchesRequestToken(solWallet, {swapFromChain: 'sol'})).toBe(true);
    expect(
      matchesRequestToken(usdcWallet, {
        swapFromChain: 'eth',
        senderContractAddress: '0xA0B86991C6218B36C1D19D4A2E9EB0CE3606EB48',
      }),
    ).toBe(true);
  });
});

describe('getSolanaSignerCount', () => {
  const oneSigner =
    'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAQABA97Cik3vOLUe0FRM+w8LgW2AAUrvuztS0+hmDzo1emwj3BV8oQtBdNDweTQCTDoZ11oYr90bSxOlhKIS4nhhsroAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQICAAEMAgAAAICEHgAAAAAAAA==';

  it('reads the signature count from the serialized transaction', () => {
    expect(getSolanaSignerCount(oneSigner)).toBe(1);
    expect(getSolanaSignerCount('Ag' + oneSigner.slice(2))).toBe(2);
  });

  it('returns undefined when the count cannot be trusted', () => {
    expect(getSolanaSignerCount('')).toBeUndefined();
    expect(getSolanaSignerCount(undefined)).toBeUndefined();
    expect(getSolanaSignerCount('AA' + oneSigner.slice(2))).toBeUndefined();
  });
});

describe('getTokenApproval', () => {
  const spender = '0x2222222222222222222222222222222222222222';
  const owner = '0x3333333333333333333333333333333333333333';
  const checksummedAddress = ethers.utils.getAddress(
    '0x5aeda56215b167893e80b4fe645ba6d5bab767de',
  );
  const deadline = '1900000000';
  const erc20 = new ethers.utils.Interface(abiERC20);
  const fiatToken = new ethers.utils.Interface(abiFiatTokenV2);
  const amounts = [
    ['zero', '0', false],
    ['bounded', '123456', false],
    ['above safe integer', '9007199254740993', false],
    ['maximum minus one', ethers.constants.MaxUint256.sub(1).toString(), false],
    ['maximum', ethers.constants.MaxUint256.toString(), true],
  ] as const;

  it.each(amounts)(
    'preserves an approve %s amount exactly',
    (_, amount, isUnlimited) => {
      const data = erc20.encodeFunctionData('approve', [spender, amount]);

      expect(getTokenApproval(erc20.parseTransaction({data}))).toEqual({
        functionName: 'approve',
        spender,
        amount,
        isUnlimited,
      });
    },
  );

  it('preserves the ERC721 approve token ID without numeric conversion', () => {
    const erc721 = new ethers.utils.Interface(abiERC721);
    const data = erc721.encodeFunctionData('approve', [
      spender,
      '9007199254740993',
    ]);

    expect(getTokenApproval(erc721.parseTransaction({data}))).toEqual({
      functionName: 'approve',
      spender,
      amount: '9007199254740993',
      isUnlimited: false,
    });
  });

  describe.each(['0x', '0x1234'])(
    'approveAndCall with callback data %s',
    extraData => {
      it.each(amounts)(
        'preserves the %s allowance and spender',
        (_, amount, isUnlimited) => {
          const data = erc20.encodeFunctionData('approveAndCall', [
            checksummedAddress,
            amount,
            extraData,
          ]);

          expect(getTokenApproval(erc20.parseTransaction({data}))).toEqual({
            functionName: 'approveAndCall',
            spender: checksummedAddress,
            amount,
            isUnlimited,
          });
        },
      );
    },
  );

  it.each(['1', '9007199254740991'])(
    'preserves FiatTokenV2 approve amount %s with differently named ABI arguments',
    amount => {
      const data = fiatToken.encodeFunctionData('approve', [
        checksummedAddress,
        amount,
      ]);

      expect(getTokenApproval(fiatToken.parseTransaction({data}))).toEqual({
        functionName: 'approve',
        spender: checksummedAddress,
        amount,
        isUnlimited: false,
      });
    },
  );

  it('preserves the zero address when clearing an approval', () => {
    const data = erc20.encodeFunctionData('approve', [
      ethers.constants.AddressZero,
      '0',
    ]);

    expect(getTokenApproval(erc20.parseTransaction({data}))).toEqual({
      functionName: 'approve',
      spender: ethers.constants.AddressZero,
      amount: '0',
      isUnlimited: false,
    });
  });

  it.each(amounts)(
    'preserves an increaseAllowance %s increment exactly',
    (_, amount, isUnlimited) => {
      const data = fiatToken.encodeFunctionData('increaseAllowance', [
        spender,
        amount,
      ]);

      expect(getTokenApproval(fiatToken.parseTransaction({data}))).toEqual({
        functionName: 'increaseAllowance',
        spender,
        amount,
        isUnlimited,
      });
    },
  );

  describe.each([
    ['permit(address,address,uint256,uint256,bytes)', ['0x1234']],
    [
      'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)',
      [27, ethers.constants.HashZero, ethers.constants.HashZero],
    ],
  ] as const)('%s', (signature, signatureArgs) => {
    it.each(amounts)(
      'preserves the %s amount, owner and submission deadline',
      (_, amount, isUnlimited) => {
        const data = fiatToken.encodeFunctionData(signature, [
          owner,
          spender,
          amount,
          deadline,
          ...signatureArgs,
        ]);

        expect(getTokenApproval(fiatToken.parseTransaction({data}))).toEqual({
          functionName: 'permit',
          spender,
          amount,
          owner,
          deadline,
          isUnlimited,
        });
      },
    );

    it.each([
      '0',
      '1',
      '9007199254740993',
      ethers.constants.MaxUint256.toString(),
    ])(
      'preserves deadline %s without treating it as the allowance',
      permitDeadline => {
        const data = fiatToken.encodeFunctionData(signature, [
          checksummedAddress,
          spender,
          '7',
          permitDeadline,
          ...signatureArgs,
        ]);

        expect(getTokenApproval(fiatToken.parseTransaction({data}))).toEqual({
          functionName: 'permit',
          spender,
          amount: '7',
          owner: checksummedAddress,
          deadline: permitDeadline,
          isUnlimited: false,
        });
      },
    );
  });

  describe.each([
    ['ERC721', abiERC721],
    ['ERC1155', abiERC1155],
  ] as const)('%s setApprovalForAll', (_, abi) => {
    it.each([true, false])(
      'preserves approved=%s and warns only when enabled',
      approved => {
        const token = new ethers.utils.Interface(abi);
        const data = token.encodeFunctionData('setApprovalForAll', [
          spender,
          approved,
        ]);

        expect(getTokenApproval(token.parseTransaction({data}))).toEqual({
          functionName: 'setApprovalForAll',
          spender,
          approved,
          isUnlimited: approved,
        });
      },
    );

    it.each([ethers.constants.AddressZero, checksummedAddress])(
      'preserves operator %s when revoking permission',
      operator => {
        const token = new ethers.utils.Interface(abi);
        const data = token.encodeFunctionData('setApprovalForAll', [
          operator,
          false,
        ]);

        expect(getTokenApproval(token.parseTransaction({data}))).toEqual({
          functionName: 'setApprovalForAll',
          spender: operator,
          approved: false,
          isUnlimited: false,
        });
      },
    );
  });

  it('does not classify other token calls as approvals', () => {
    const data = erc20.encodeFunctionData('transfer', [spender, '123']);

    expect(getTokenApproval(erc20.parseTransaction({data}))).toBeUndefined();
  });

  it.each([
    {
      name: 'decreaseAllowance',
      abi: abiFiatTokenV2,
      args: [spender, ethers.constants.MaxUint256],
    },
    {name: 'allowance', abi: abiERC20, args: [owner, spender]},
    {name: 'isApprovedForAll', abi: abiERC721, args: [owner, spender]},
    {
      name: 'transferFrom',
      abi: abiERC20,
      args: [owner, spender, ethers.constants.MaxUint256],
    },
  ])('does not classify $name as a supported approval', ({name, abi, args}) => {
    const token = new ethers.utils.Interface(abi);
    const data = token.encodeFunctionData(name, args);

    expect(getTokenApproval(token.parseTransaction({data}))).toBeUndefined();
  });
});

describe('processSwapRequest', () => {
  const ACCOUNT_A = '0x1111111111111111111111111111111111111111';
  const SPENDER = '0x3333333333333333333333333333333333333333';
  const OWNER = '0x4444444444444444444444444444444444444444';
  const DEADLINE = '1900000000';

  const makeDispatch = (
    wallets = [
      {
        chain: 'eth',
        currencyAbbreviation: 'eth',
        network: 'livenet',
        receiveAddress: ACCOUNT_A,
      },
    ],
    customTokenOptionsByAddress = {},
  ) => {
    const getState = () =>
      ({
        APP: {defaultAltCurrency: {isoCode: 'USD'}},
        RATE: {rates: {}},
        WALLET: {
          customTokenOptionsByAddress,
          keys: {
            'key-1': {
              wallets,
            },
          },
        },
      } as any);
    const dispatch = (action: any): any =>
      typeof action === 'function' ? action(dispatch, getState) : action;

    return dispatch;
  };

  const buildTxEvent = (method: string, tx: any, chainId = 'eip155:1') =>
    ({
      id: 1,
      params: {chainId, request: {method, params: [tx]}},
      topic: 'topic-1',
    } as any);

  const approvalCases = [
    {
      name: 'bounded approveAndCall with callback data',
      abi: abiERC20,
      signature: 'approveAndCall',
      args: [SPENDER, '123456', '0x1234'],
      transactionDataName: 'APPROVE AND CALL',
      tokenApproval: {
        functionName: 'approveAndCall',
        spender: SPENDER,
        amount: '123456',
        isUnlimited: false,
      },
    },
    {
      name: 'unlimited approveAndCall with empty callback data',
      abi: abiERC20,
      signature: 'approveAndCall',
      args: [SPENDER, ethers.constants.MaxUint256, '0x'],
      transactionDataName: 'APPROVE AND CALL',
      tokenApproval: {
        functionName: 'approveAndCall',
        spender: SPENDER,
        amount: ethers.constants.MaxUint256.toString(),
        isUnlimited: true,
      },
    },
    {
      name: 'bounded approve',
      abi: abiERC20,
      signature: 'approve',
      args: [SPENDER, '123456'],
      transactionDataName: 'APPROVE',
      tokenApproval: {
        functionName: 'approve',
        spender: SPENDER,
        amount: '123456',
        isUnlimited: false,
      },
    },
    {
      name: 'unlimited approve',
      abi: abiERC20,
      signature: 'approve',
      args: [SPENDER, ethers.constants.MaxUint256],
      transactionDataName: 'APPROVE',
      tokenApproval: {
        functionName: 'approve',
        spender: SPENDER,
        amount: ethers.constants.MaxUint256.toString(),
        isUnlimited: true,
      },
    },
    {
      name: 'setApprovalForAll enabled',
      abi: abiERC721,
      signature: 'setApprovalForAll',
      args: [SPENDER, true],
      transactionDataName: 'SET APPROVAL FOR ALL',
      tokenApproval: {
        functionName: 'setApprovalForAll',
        spender: SPENDER,
        approved: true,
        isUnlimited: true,
      },
    },
    {
      name: 'setApprovalForAll revoked',
      abi: abiERC1155,
      signature: 'setApprovalForAll',
      args: [SPENDER, false],
      transactionDataName: 'SET APPROVAL FOR ALL',
      tokenApproval: {
        functionName: 'setApprovalForAll',
        spender: SPENDER,
        approved: false,
        isUnlimited: false,
      },
    },
    {
      name: 'increaseAllowance',
      abi: abiFiatTokenV2,
      signature: 'increaseAllowance',
      args: [SPENDER, '9007199254740993'],
      transactionDataName: 'INCREASE ALLOWANCE',
      tokenApproval: {
        functionName: 'increaseAllowance',
        spender: SPENDER,
        amount: '9007199254740993',
        isUnlimited: false,
      },
    },
    {
      name: 'permit with bytes signature',
      abi: abiFiatTokenV2,
      signature: 'permit(address,address,uint256,uint256,bytes)',
      args: [OWNER, SPENDER, '123456', DEADLINE, '0x1234'],
      transactionDataName: 'PERMIT',
      tokenApproval: {
        functionName: 'permit',
        spender: SPENDER,
        amount: '123456',
        owner: OWNER,
        deadline: DEADLINE,
        isUnlimited: false,
      },
    },
    {
      name: 'unlimited permit with v/r/s signature',
      abi: abiFiatTokenV2,
      signature:
        'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)',
      args: [
        OWNER,
        SPENDER,
        ethers.constants.MaxUint256,
        DEADLINE,
        27,
        ethers.constants.HashZero,
        ethers.constants.HashZero,
      ],
      transactionDataName: 'PERMIT',
      tokenApproval: {
        functionName: 'permit',
        spender: SPENDER,
        amount: ethers.constants.MaxUint256.toString(),
        owner: OWNER,
        deadline: DEADLINE,
        isUnlimited: true,
      },
    },
  ];

  describe.each(['eth_sendTransaction', 'eth_signTransaction'])(
    '%s approvals',
    method => {
      it.each(approvalCases)(
        'summarizes $name while preserving the native transaction value',
        async ({abi, signature, args, transactionDataName, tokenApproval}) => {
          const token = new ethers.utils.Interface(abi);
          const result = await makeDispatch()(
            processSwapRequest(
              buildTxEvent(method, {
                data: token.encodeFunctionData(signature, args),
                from: ACCOUNT_A,
                to: '0x2222222222222222222222222222222222222222',
                value: '0xde0b6b3a7640000',
              }),
            ),
          );

          expect(result).toEqual({
            transactionDataName,
            senderAddress: ACCOUNT_A,
            swapFromChain: 'eth',
            swapFromCurrencyAbbreviation: 'eth',
            swapAmount: '1000000000000000000',
            tokenApproval,
          });
        },
      );
    },
  );

  it.each([
    [undefined, undefined],
    ['0x0', '0'],
    ['9007199254740993', '9007199254740993'],
    ['invalid', undefined],
  ])(
    'keeps native value %s separate from the allowance',
    async (value, swapAmount) => {
      const token = new ethers.utils.Interface(abiERC20);
      const result = await makeDispatch()(
        processSwapRequest(
          buildTxEvent('eth_sendTransaction', {
            data: token.encodeFunctionData('approve', [
              SPENDER,
              ethers.constants.MaxUint256,
            ]),
            from: ACCOUNT_A,
            to: '0x2222222222222222222222222222222222222222',
            value,
          }),
        ),
      );

      expect(result).toEqual({
        transactionDataName: 'APPROVE',
        senderAddress: ACCOUNT_A,
        swapFromChain: 'eth',
        swapFromCurrencyAbbreviation: 'eth',
        ...(swapAmount === undefined ? {} : {swapAmount}),
        tokenApproval: {
          functionName: 'approve',
          spender: SPENDER,
          amount: ethers.constants.MaxUint256.toString(),
          isUnlimited: true,
        },
      });
    },
  );

  it.each([
    ['eip155:137', 'matic', 'pol'],
    ['eip155:10', 'op', 'eth'],
    ['eip155:42161', 'arb', 'eth'],
    ['eip155:8453', 'base', 'eth'],
    ['eip155:80002', 'matic', 'pol'],
  ])(
    'uses the requested chain and gas currency for %s',
    async (chainId, chain, currencyAbbreviation) => {
      const token = new ethers.utils.Interface(abiERC20);
      const result = await makeDispatch([
        {
          chain: 'eth',
          currencyAbbreviation: 'eth',
          network: 'livenet',
          receiveAddress: ACCOUNT_A,
        },
        {
          chain,
          currencyAbbreviation,
          network: chainId === 'eip155:80002' ? 'testnet' : 'livenet',
          receiveAddress: ACCOUNT_A,
        },
      ])(
        processSwapRequest(
          buildTxEvent(
            'eth_signTransaction',
            {
              data: token.encodeFunctionData('approve', [SPENDER, '0']),
              from: ACCOUNT_A,
              to: '0x2222222222222222222222222222222222222222',
              value: '0x0',
            },
            chainId,
          ),
        ),
      );

      expect(result).toEqual({
        transactionDataName: 'APPROVE',
        senderAddress: ACCOUNT_A,
        swapFromChain: chain,
        swapFromCurrencyAbbreviation: currencyAbbreviation,
        swapAmount: '0',
        tokenApproval: {
          functionName: 'approve',
          spender: SPENDER,
          amount: '0',
          isUnlimited: false,
        },
      });
    },
  );

  it.each([
    [undefined, {}],
    [null, {}],
    ['', {}],
    ['0x', {}],
    ['0xdeadbeef', {unknownContractCall: true}],
    ['0x123', {unknownContractCall: true}],
    ['0xzzzzzzzz', {unknownContractCall: true}],
  ])(
    'does not invent an approval for calldata %s',
    async (data, expectedFlags) => {
      const result = await makeDispatch()(
        processSwapRequest(
          buildTxEvent('eth_sendTransaction', {
            data,
            from: ACCOUNT_A,
            to: '0x2222222222222222222222222222222222222222',
            value: '0x7',
          }),
        ),
      );

      expect(result).toEqual({
        transactionDataName: 'ETH SEND TRANSACTION',
        senderAddress: ACCOUNT_A,
        swapFromChain: 'eth',
        swapFromCurrencyAbbreviation: 'eth',
        swapAmount: '7',
        ...expectedFlags,
      });
    },
  );

  it.each(approvalCases)(
    'does not summarize truncated $name calldata',
    async ({abi, signature, args}) => {
      const token = new ethers.utils.Interface(abi);
      const result = await makeDispatch()(
        processSwapRequest(
          buildTxEvent('eth_sendTransaction', {
            data: token.encodeFunctionData(signature, args).slice(0, -64),
            from: ACCOUNT_A,
            to: '0x2222222222222222222222222222222222222222',
            value: '0x7',
          }),
        ),
      );

      expect(result).toEqual({
        transactionDataName: 'ETH SEND TRANSACTION',
        senderAddress: ACCOUNT_A,
        swapFromChain: 'eth',
        swapFromCurrencyAbbreviation: 'eth',
        swapAmount: '7',
        unknownContractCall: true,
      });
    },
  );

  describe('ERC-20 transfer summary', () => {
    const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const CUSTOM_TOKEN = '0x5555555555555555555555555555555555555555';
    const RECIPIENT = '0x3333333333333333333333333333333333333333';
    const erc20 = () => new ethers.utils.Interface(abiERC20);
    const unsummarizedTransfer = {
      transactionDataName: 'TRANSFER',
      senderAddress: ACCOUNT_A,
      swapFromChain: 'eth',
      swapFromCurrencyAbbreviation: 'eth',
      unknownContractCall: true,
    };

    it('summarizes transfer() on a known token and does not warn', async () => {
      const result = await makeDispatch()(
        processSwapRequest(
          buildTxEvent('eth_sendTransaction', {
            data: erc20().encodeFunctionData('transfer', [
              RECIPIENT,
              '1500000',
            ]),
            from: ACCOUNT_A,
            to: USDC,
          }),
        ),
      );

      expect(result).toEqual({
        transactionDataName: 'TRANSFER',
        senderAddress: ACCOUNT_A,
        swapFromChain: 'eth',
        swapFromCurrencyAbbreviation: 'eth',
        tokenTransfer: {
          functionName: 'transfer',
          recipient: RECIPIENT,
          amount: '1500000',
          formattedAmount: '1.5',
          symbol: 'usdc',
        },
      });
    });

    it('summarizes transferFrom() on a known token and does not warn', async () => {
      const result = await makeDispatch()(
        processSwapRequest(
          buildTxEvent('eth_sendTransaction', {
            data: erc20().encodeFunctionData('transferFrom', [
              OWNER,
              RECIPIENT,
              '1234',
            ]),
            from: ACCOUNT_A,
            to: USDC,
          }),
        ),
      );

      expect(result).toEqual({
        transactionDataName: 'TRANSFER FROM',
        senderAddress: ACCOUNT_A,
        swapFromChain: 'eth',
        swapFromCurrencyAbbreviation: 'eth',
        tokenTransfer: {
          functionName: 'transferFrom',
          from: OWNER,
          recipient: RECIPIENT,
          amount: '1234',
          formattedAmount: '0.001234',
          symbol: 'usdc',
        },
      });
    });

    it.each([
      ['transfer', [RECIPIENT, '1000']],
      ['transferFrom', [ACCOUNT_A, RECIPIENT, '1234']],
    ])(
      'warns instead of summarizing %s on an unknown contract',
      async (name, args) => {
        const result = await makeDispatch()(
          processSwapRequest(
            buildTxEvent('eth_sendTransaction', {
              data: erc20().encodeFunctionData(name as string, args as any),
              from: ACCOUNT_A,
              to: '0x2222222222222222222222222222222222222222',
            }),
          ),
        );

        expect(result).toEqual({
          ...unsummarizedTransfer,
          transactionDataName:
            name === 'transfer' ? 'TRANSFER' : 'TRANSFER FROM',
        });
      },
    );

    it('warns instead of summarizing a mainnet token address on a testnet chain', async () => {
      const result = await makeDispatch([
        {
          chain: 'eth',
          currencyAbbreviation: 'eth',
          network: 'testnet',
          receiveAddress: ACCOUNT_A,
        },
      ])(
        processSwapRequest(
          buildTxEvent(
            'eth_sendTransaction',
            {
              data: erc20().encodeFunctionData('transfer', [RECIPIENT, '1000']),
              from: ACCOUNT_A,
              to: USDC,
            },
            'eip155:11155111',
          ),
        ),
      );

      expect(result).toEqual(unsummarizedTransfer);
    });

    it('warns instead of summarizing a transfer on a custom token', async () => {
      const result = await makeDispatch(undefined, {
        [`${CUSTOM_TOKEN}_e`]: {
          name: 'Custom Token',
          symbol: 'cst',
          decimals: 18,
          address: CUSTOM_TOKEN,
        },
      })(
        processSwapRequest(
          buildTxEvent('eth_sendTransaction', {
            data: erc20().encodeFunctionData('transfer', [RECIPIENT, '1000']),
            from: ACCOUNT_A,
            to: CUSTOM_TOKEN,
          }),
        ),
      );

      expect(result).toEqual(unsummarizedTransfer);
    });

    it.each([undefined, NaN, -1, 1.5, 256, '6'])(
      'leaves out the formatted amount for token decimals %s',
      decimals => {
        const decoded = erc20().parseTransaction({
          data: erc20().encodeFunctionData('transfer', [RECIPIENT, '1000']),
        });

        expect(
          getTokenTransfer(decoded, {
            symbol: 'usdc',
            decimals: decimals as any,
          }),
        ).toEqual({
          functionName: 'transfer',
          recipient: RECIPIENT,
          amount: '1000',
          symbol: 'usdc',
        });
      },
    );
  });

  describe.each(['eth_sendTransaction', 'eth_signTransaction'])(
    '%s with invalid address padding',
    method => {
      const corruptAddressPadding = (data: string, addressIndex: number) => {
        const offset = 10 + addressIndex * 64;
        return data.slice(0, offset) + 'f'.repeat(24) + data.slice(offset + 24);
      };
      const expectedFallback = {
        transactionDataName:
          method === 'eth_sendTransaction'
            ? 'ETH SEND TRANSACTION'
            : 'ETH SIGN TRANSACTION',
        senderAddress: ACCOUNT_A,
        swapFromChain: 'eth',
        swapFromCurrencyAbbreviation: 'eth',
        swapAmount: '7',
      };
      const makeEvent = (data: string) =>
        buildTxEvent(method, {
          data,
          from: ACCOUNT_A,
          to: '0x2222222222222222222222222222222222222222',
          value: '0x7',
        });

      it.each(
        approvalCases.flatMap(approvalCase =>
          (approvalCase.tokenApproval.functionName === 'permit'
            ? [0, 1]
            : [0]
          ).map(addressIndex => ({...approvalCase, addressIndex})),
        ),
      )(
        'marks $name with corrupt address argument $addressIndex as undecodable',
        async ({abi, signature, args, tokenApproval, addressIndex}) => {
          const errorLog = jest.requireMock('../managers/LogManager').logManager
            .error;
          errorLog.mockClear();
          const token = new ethers.utils.Interface(abi);
          const data = corruptAddressPadding(
            token.encodeFunctionData(signature, args),
            addressIndex,
          );
          const decoded = token.parseTransaction({data});

          expect(decoded.name).toBe(tokenApproval.functionName);
          expect(() => decoded.args[addressIndex]).toThrow();
          expect(() => JSON.stringify(decoded)).toThrow();

          const result = await makeDispatch()(
            processSwapRequest(makeEvent(data)),
          );

          expect(result).toEqual({
            ...expectedFallback,
            tokenApprovalDecodeError: true,
          });
          expect(errorLog).toHaveBeenCalledTimes(1);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining('Error processing swap request:'),
          );
        },
      );

      it.each([
        {name: 'transfer', abi: abiERC20, args: [SPENDER, '123']},
        {name: 'isApprovedForAll', abi: abiERC721, args: [OWNER, SPENDER]},
      ])(
        'keeps corrupt $name outside the approval error warning',
        async ({name, abi, args}) => {
          const errorLog = jest.requireMock('../managers/LogManager').logManager
            .error;
          errorLog.mockClear();
          const token = new ethers.utils.Interface(abi);
          const data = corruptAddressPadding(
            token.encodeFunctionData(name, args),
            0,
          );
          const decoded = token.parseTransaction({data});

          expect(decoded.name).toBe(name);
          expect(() => JSON.stringify(decoded)).toThrow();

          const result = await makeDispatch()(
            processSwapRequest(makeEvent(data)),
          );

          expect(result).toEqual({
            ...expectedFallback,
            unknownContractCall: true,
          });
          expect(errorLog).toHaveBeenCalledTimes(1);
          expect(errorLog).toHaveBeenCalledWith(
            expect.stringContaining('Error processing swap request:'),
          );
        },
      );

      it('does not retain the decode error on the next valid approval', async () => {
        const token = new ethers.utils.Interface(abiERC20);
        const data = token.encodeFunctionData('approve', [SPENDER, '123']);
        const dispatch = makeDispatch();

        const invalid = await dispatch(
          processSwapRequest(makeEvent(corruptAddressPadding(data, 0))),
        );
        const valid = await dispatch(processSwapRequest(makeEvent(data)));

        expect(invalid).toEqual({
          ...expectedFallback,
          tokenApprovalDecodeError: true,
        });
        expect(valid).toEqual({
          ...expectedFallback,
          transactionDataName: 'APPROVE',
          tokenApproval: {
            functionName: 'approve',
            spender: SPENDER,
            amount: '123',
            isUnlimited: false,
          },
        });
      });
    },
  );

  it('takes the amount of a plain transfer from the transaction value', async () => {
    const result = await makeDispatch()(
      processSwapRequest(
        buildTxEvent('eth_signTransaction', {
          data: '0x',
          from: ACCOUNT_A,
          to: '0x2222222222222222222222222222222222222222',
          value: '0xde0b6b3a7640000',
        }),
      ),
    );

    expect(result.swapAmount).toBe('1000000000000000000');
    expect(result.senderAddress).toBe(ACCOUNT_A);
  });

  it('keeps the native amount of a transaction that also carries calldata', async () => {
    // transfer(address,uint256) to 0x33..33 for 1 unit
    const transferData =
      '0xa9059cbb' + '3'.repeat(40).padStart(64, '0') + '1'.padStart(64, '0');
    const result = await makeDispatch()(
      processSwapRequest(
        buildTxEvent('eth_signTransaction', {
          data: transferData,
          from: ACCOUNT_A,
          to: '0x2222222222222222222222222222222222222222',
          value: '0xde0b6b3a7640000',
        }),
      ),
    );

    expect(result).toEqual({
      transactionDataName: 'TRANSFER',
      senderAddress: ACCOUNT_A,
      swapFromChain: 'eth',
      swapFromCurrencyAbbreviation: 'eth',
      swapAmount: '1000000000000000000',
      unknownContractCall: true,
    });
  });

  it('keeps the native amount when the summary cannot be built', async () => {
    const result = await makeDispatch()(
      processSwapRequest(
        buildTxEvent('eth_signTransaction', {
          data: '0xdeadbeef',
          from: ACCOUNT_A,
          to: '0x2222222222222222222222222222222222222222',
          value: '0xde0b6b3a7640000',
        }),
      ),
    );

    expect(result.swapAmount).toBe('1000000000000000000');
  });

  it('leaves the amount out when the transaction carries no value', async () => {
    const result = await makeDispatch()(
      processSwapRequest(
        buildTxEvent('eth_sendTransaction', {
          data: '0x',
          from: ACCOUNT_A,
          to: '0x2222222222222222222222222222222222222222',
        }),
      ),
    );

    expect(result.swapAmount).toBeUndefined();
  });
});

describe('getTransactionValue', () => {
  it('reads a hexadecimal amount', () => {
    expect(getTransactionValue('0xde0b6b3a7640000')).toBe(
      '1000000000000000000',
    );
  });

  it('reads a decimal string as decimal, not as hexadecimal', () => {
    expect(getTransactionValue('1000000000000000')).toBe('1000000000000000');
  });

  it('reads a number as decimal, not as hexadecimal', () => {
    expect(getTransactionValue(1000000)).toBe('1000000');
  });

  it('has no amount when the transaction carries none', () => {
    expect(getTransactionValue(undefined)).toBeUndefined();
    expect(getTransactionValue('')).toBeUndefined();
    expect(getTransactionValue(null)).toBeUndefined();
  });

  it('has no amount when the value cannot be parsed', () => {
    expect(getTransactionValue('not-a-number')).toBeUndefined();
  });
});
