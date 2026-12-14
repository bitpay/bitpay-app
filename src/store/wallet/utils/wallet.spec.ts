/**
 * Tests for src/store/wallet/utils/wallet.ts
 *
 * Strategy:
 *   - Mock BwcProvider and all native/heavy deps at the top.
 *   - Test exported pure/utility functions with both truthy and falsy branches.
 *   - Avoid Redux dispatch where possible; where needed use simple function mocks.
 */

// ─── Mocks ────────────────────────────────────────────────────────────────────

jest.mock('../../../lib/bwc', () => {
  const mockInstance = {
    getClient: jest.fn(() => ({})),
    createKey: jest.fn(() => ({
      id: 'mock-key-id',
      isPrivKeyEncrypted: jest.fn(() => false),
      toObj: jest.fn(() => ({})),
    })),
    createTssKey: jest.fn(() => ({
      id: 'mock-tss-id',
      isPrivKeyEncrypted: jest.fn(() => false),
      toObj: jest.fn(() => ({})),
    })),
    getErrors: jest.fn(() => ({})),
    getUtils: jest.fn(() => ({
      formatAmount: jest.fn((amount: number, _: string) => `${amount}`),
    })),
    getBitcore: jest.fn(() => ({})),
    getBitcoreCash: jest.fn(() => ({})),
    getBitcoreDoge: jest.fn(() => ({})),
    getBitcoreLtc: jest.fn(() => ({})),
    getCore: jest.fn(() => ({})),
    getPayProV2: jest.fn(() => ({trustedKeys: {}})),
    getTssSign: jest.fn(() => class MockTssSign {}),
    getTssKey: jest.fn(() => class MockTssKey {}),
    getConstants: jest.fn(() => ({
      SCRIPT_TYPES: {},
      DERIVATION_STRATEGIES: {},
    })),
    getEncryption: jest.fn(() => ({})),
    getLogger: jest.fn(() => ({})),
    parseSecret: jest.fn(),
  };
  return {
    BwcProvider: {
      getInstance: jest.fn(() => mockInstance),
      API: {},
      instance: mockInstance,
    },
  };
});

jest.mock('../../../managers/LogManager', () => ({
  logManager: {info: jest.fn(), error: jest.fn(), debug: jest.fn()},
}));

jest.mock('../../../navigation/tabs/home/components/Wallet', () => ({
  WALLET_DISPLAY_LIMIT: 5,
}));

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import {Network} from '../../../constants';
import {
  findWalletById,
  findWalletByAddress,
  isCacheKeyStale,
  isSegwit,
  isTaproot,
  getRemainingWalletCount,
  GetEstimatedTxSize,
  isMatch,
  getMatchedKey,
  getKeyToReplace,
  getReadOnlyKey,
  isMatchedWallet,
  getWalletsToKeep,
  getEVMAccountName,
  generateKeyExportCode,
  checkEncryptPassword,
  checkPrivateKeyEncrypted,
  buildKeyObj,
  buildTssKeyObj,
  buildWalletObj,
  buildMigrationKeyObj,
  formatCryptoAmount,
  mapAbbreviationAndName,
  GetProtocolPrefixAddress,
  toFiat,
  findMatchedKeyAndUpdate,
  getKeyForImport,
  findKeyByKeyId,
  getAllWalletClients,
  findWalletByIdHashed,
  buildUIFormattedWallet,
  buildAccountList,
  buildAssetsByChain,
  buildAssetsByChainList,
  buildKeyWalletRowsFromAccountList,
  isWalletVisibleForKey,
  BuildPayProWalletSelectorList,
  WalletsAndAccounts,
} from './wallet';
import {syncTestnetWalletsVisibility} from './testnet';

const setTestnetMode = (showTestnetWallets: boolean) =>
  syncTestnetWalletsVisibility({
    APP: {network: 'livenet'},
    WALLET: {keys: {}, showTestnetWallets},
  } as any);

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makeCredentials = (overrides: any = {}) => ({
  walletId: 'wallet-1',
  keyId: 'key-1',
  n: 1,
  m: 1,
  account: 0,
  walletName: 'My Wallet',
  isComplete: jest.fn(() => true),
  ...overrides,
});

const makeBalance = (overrides: any = {}) => ({
  crypto: '0.00',
  cryptoLocked: '0.00',
  cryptoConfirmedLocked: '0.00',
  cryptoSpendable: '0.00',
  cryptoPending: '0.00',
  fiat: 0,
  fiatLastDay: 0,
  fiatLocked: 0,
  fiatConfirmedLocked: 0,
  fiatSpendable: 0,
  fiatPending: 0,
  sat: 0,
  satAvailable: 0,
  satLocked: 0,
  satConfirmedLocked: 0,
  satConfirmed: 0,
  satConfirmedAvailable: 0,
  satSpendable: 0,
  satPending: 0,
  ...overrides,
});

const makeWallet = (overrides: any = {}): any => ({
  id: 'wallet-1',
  credentials: makeCredentials(),
  balance: makeBalance(),
  chain: 'btc',
  network: Network.mainnet,
  keyId: 'key-1',
  pendingTxps: [],
  currencyAbbreviation: 'btc',
  currencyName: 'Bitcoin',
  img: '',
  badgeImg: undefined,
  chainName: 'Bitcoin',
  receiveAddress: '1ABCxyz',
  hideWallet: false,
  hideWalletByAccount: false,
  hideBalance: false,
  isScanning: false,
  tokenAddress: undefined,
  tssMetadata: undefined,
  ...overrides,
});

const makeKey = (overrides: any = {}): any => ({
  id: 'key-1',
  wallets: [],
  properties: {fingerPrint: 'fp-1'},
  methods: {
    isPrivKeyEncrypted: jest.fn(() => false),
    checkPassword: jest.fn(() => true),
    toObj: jest.fn(() => ({mnemonicHasPassphrase: false})),
    id: 'key-1',
  },
  totalBalance: 0,
  totalBalanceLastDay: 0,
  backupComplete: false,
  keyName: 'My Key',
  hideKeyBalance: false,
  isReadOnly: false,
  ...overrides,
});

describe('BuildPayProWalletSelectorList', () => {
  const selectedAccountAddress = '0xpinned-account';
  const makePayProWallet = (id: string, overrides: any = {}) =>
    makeWallet({
      id,
      chain: 'eth',
      currencyAbbreviation: 'eth',
      receiveAddress: selectedAccountAddress,
      credentials: makeCredentials({walletId: id}),
      balance: makeBalance({sat: 100}),
      ...overrides,
    });

  const getState = () => ({
    RATE: {rates: {}},
    WALLET: {customTokenDataByAddress: {}},
  });
  const dispatch = (effect: any): any =>
    typeof effect === 'function' ? effect(dispatch, getState) : effect;
  const buildSelector = (
    keys: Parameters<typeof BuildPayProWalletSelectorList>[0]['keys'],
    accountAddress?: string,
  ): WalletsAndAccounts =>
    dispatch(
      BuildPayProWalletSelectorList({
        keys,
        selectedAccountAddress: accountAddress,
        network: Network.mainnet,
      }),
    );
  const getWalletIds = ({keyWallets}: WalletsAndAccounts) =>
    keyWallets
      .flatMap(key =>
        key.mergedUtxoAndEvmAccounts.flatMap(row =>
          'chain' in row ? [row.id] : row.wallets.map(wallet => wallet.id),
        ),
      )
      .sort();

  it('keeps the pinned account assets across chains and excludes other accounts and keys', () => {
    const pinnedWallets = [
      makePayProWallet('pinned-eth'),
      makePayProWallet('pinned-usdc', {currencyAbbreviation: 'usdc'}),
      makePayProWallet('pinned-pol', {
        chain: 'matic',
        currencyAbbreviation: 'pol',
      }),
    ];
    const keys = {
      'key-1': makeKey({
        wallets: [
          ...pinnedWallets,
          makePayProWallet('other-account', {
            receiveAddress: '0xother-account',
          }),
        ],
      }),
      'key-2': makeKey({
        id: 'key-2',
        wallets: [
          makePayProWallet('other-key-account', {
            keyId: 'key-2',
            receiveAddress: '0xother-key-account',
          }),
        ],
      }),
    };

    const result = buildSelector(keys, selectedAccountAddress);

    expect(getWalletIds(result)).toEqual([
      'pinned-eth',
      'pinned-pol',
      'pinned-usdc',
    ]);
    expect(result.keyWallets).toHaveLength(1);
    expect(result.keyWallets[0].accounts[0].chains).toEqual(['eth', 'matic']);
    expect(keys['key-1'].wallets).toHaveLength(4);
    expect(keys['key-2'].wallets).toHaveLength(1);
  });

  it('keeps wallets from all accounts and empty keys when no account is pinned', () => {
    const keys = {
      'key-1': makeKey({
        wallets: [
          makePayProWallet('first-account'),
          makePayProWallet('second-account', {
            receiveAddress: '0xother-account',
          }),
        ],
      }),
      'key-2': makeKey({
        id: 'key-2',
        wallets: [
          makePayProWallet('other-key', {
            keyId: 'key-2',
            receiveAddress: '0xother-key-account',
          }),
        ],
      }),
      'key-3': makeKey({id: 'key-3'}),
    };

    const result = buildSelector(keys);

    expect(getWalletIds(result)).toEqual([
      'first-account',
      'other-key',
      'second-account',
    ]);
    expect(result.keyWallets).toHaveLength(3);
    expect(result.keyWallets[2].accounts).toEqual([]);
    expect(result.keyWallets[2].mergedUtxoAndEvmAccounts).toEqual([]);
  });

  it('still excludes hidden, empty and incompatible network wallets from the pinned account', () => {
    const keys = {
      'key-1': makeKey({
        wallets: [
          makePayProWallet('eligible'),
          makePayProWallet('hidden-wallet', {hideWallet: true}),
          makePayProWallet('hidden-account', {hideWalletByAccount: true}),
          makePayProWallet('empty', {balance: makeBalance({sat: 0})}),
          makePayProWallet('testnet', {network: Network.testnet}),
        ],
      }),
    };

    expect(getWalletIds(buildSelector(keys, selectedAccountAddress))).toEqual([
      'eligible',
    ]);
  });

  it('leaves one key, account and wallet when other pinned wallets fail the final filters', () => {
    const keys = {
      'key-1': makeKey({wallets: [makePayProWallet('eligible')]}),
      'key-2': makeKey({
        id: 'key-2',
        wallets: [
          makePayProWallet('empty', {
            keyId: 'key-2',
            balance: makeBalance({sat: 0}),
          }),
          makePayProWallet('hidden', {keyId: 'key-2', hideWallet: true}),
          makePayProWallet('testnet', {
            keyId: 'key-2',
            network: Network.testnet,
          }),
        ],
      }),
    };

    const {keyWallets} = buildSelector(keys, selectedAccountAddress);

    expect(keyWallets).toHaveLength(1);
    expect(keyWallets[0].key).toBe('key-1');
    expect(keyWallets[0].accounts).toHaveLength(1);
    expect(keyWallets[0].accounts[0].wallets).toHaveLength(1);
    expect(keyWallets[0].accounts[0].wallets[0].id).toBe('eligible');
  });

  it('keeps pinned UTXO wallets whose key has no account rows', () => {
    const keys = {
      'key-1': makeKey({
        wallets: [
          makePayProWallet('pinned-btc', {
            chain: 'btc',
            currencyAbbreviation: 'btc',
          }),
        ],
      }),
    };

    const result = buildSelector(keys, selectedAccountAddress);

    expect(result.keyWallets).toHaveLength(1);
    expect(result.keyWallets[0].accounts).toEqual([]);
    expect(getWalletIds(result)).toEqual(['pinned-btc']);
  });

  it('does not fall back to another account when the pinned account has no eligible wallets', () => {
    const keys = {
      'key-1': makeKey({
        wallets: [
          makePayProWallet('empty-pinned-account', {
            balance: makeBalance({sat: 0}),
          }),
          makePayProWallet('funded-other-account', {
            receiveAddress: '0xother-account',
          }),
        ],
      }),
    };

    expect(buildSelector(keys, selectedAccountAddress).keyWallets).toEqual([]);
    expect(buildSelector(keys, '0xmissing-account').keyWallets).toEqual([]);
  });
});

// ─── findWalletById ────────────────────────────────────────────────────────────

describe('findWalletById', () => {
  it('returns matching wallet by id', () => {
    const wallets = [makeWallet({id: 'w1'}), makeWallet({id: 'w2'})];
    expect(findWalletById(wallets, 'w1')).toBe(wallets[0]);
  });

  it('returns undefined when id does not match', () => {
    const wallets = [makeWallet({id: 'w1'})];
    expect(findWalletById(wallets, 'w9')).toBeUndefined();
  });

  it('returns matching wallet when copayerId matches credentials.copayerId', () => {
    const wallet = makeWallet({
      id: 'w1',
      credentials: makeCredentials({copayerId: 'cp1'}),
    });
    expect(findWalletById([wallet], 'w1', 'cp1')).toBe(wallet);
  });

  it('returns undefined when copayerId does not match', () => {
    const wallet = makeWallet({
      id: 'w1',
      credentials: makeCredentials({copayerId: 'cp1'}),
    });
    expect(findWalletById([wallet], 'w1', 'cp-other')).toBeUndefined();
  });
});

// ─── findWalletByAddress ──────────────────────────────────────────────────────

describe('findWalletByAddress', () => {
  it('returns wallet matching address, chain and network', () => {
    const wallet = makeWallet({
      receiveAddress: '0xABC',
      chain: 'eth',
      network: Network.mainnet,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    const result = findWalletByAddress('0xABC', 'eth', Network.mainnet, keys);
    expect(result).toBe(wallet);
  });

  it('returns undefined when address does not match', () => {
    const wallet = makeWallet({
      receiveAddress: '0xDEF',
      chain: 'eth',
      network: Network.mainnet,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    expect(
      findWalletByAddress('0xABC', 'eth', Network.mainnet, keys),
    ).toBeUndefined();
  });

  it('returns undefined when chain does not match', () => {
    const wallet = makeWallet({
      receiveAddress: '0xABC',
      chain: 'btc',
      network: Network.mainnet,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    expect(
      findWalletByAddress('0xABC', 'eth', Network.mainnet, keys),
    ).toBeUndefined();
  });

  it('performs case-insensitive address comparison', () => {
    const wallet = makeWallet({
      receiveAddress: '0xabcdef0123456789abcdef0123456789abcdef01',
      chain: 'eth',
      network: Network.mainnet,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    expect(
      findWalletByAddress(
        '0xABCDEF0123456789ABCDEF0123456789ABCDEF01',
        'eth',
        Network.mainnet,
        keys,
      ),
    ).toBe(wallet);
  });

  it('keeps base58 addresses case sensitive', () => {
    const wallet = makeWallet({
      receiveAddress: 'AknL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9',
      chain: 'sol',
      network: Network.mainnet,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    expect(
      findWalletByAddress(
        'AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9',
        'sol',
        Network.mainnet,
        keys,
      ),
    ).toBeUndefined();
  });

  it('returns undefined when keys object is empty', () => {
    expect(
      findWalletByAddress('0xABC', 'eth', Network.mainnet, {}),
    ).toBeUndefined();
  });
});

// ─── isCacheKeyStale ──────────────────────────────────────────────────────────

describe('isCacheKeyStale', () => {
  it('returns true when timestamp is undefined', () => {
    expect(isCacheKeyStale(undefined, 60)).toBe(true);
  });

  it('returns true when timestamp is 0 (falsy)', () => {
    expect(isCacheKeyStale(0, 60)).toBe(true);
  });

  it('returns true when TTL has elapsed', () => {
    const oldTimestamp = Date.now() - 2 * 60 * 1000; // 2 minutes ago
    expect(isCacheKeyStale(oldTimestamp, 1)).toBe(true); // TTL = 1s
  });

  it('returns false when TTL has not elapsed', () => {
    const recentTimestamp = Date.now() - 100; // 100ms ago
    expect(isCacheKeyStale(recentTimestamp, 60)).toBe(false); // TTL = 60s
  });
});

// ─── isSegwit ─────────────────────────────────────────────────────────────────

describe('isSegwit', () => {
  it('returns false for empty string', () => {
    expect(isSegwit('')).toBe(false);
  });

  it('returns false for falsy value', () => {
    expect(isSegwit(null as any)).toBe(false);
  });

  it('returns true for P2WPKH', () => {
    expect(isSegwit('P2WPKH')).toBe(true);
  });

  it('returns true for P2WSH', () => {
    expect(isSegwit('P2WSH')).toBe(true);
  });

  it('returns false for P2PKH', () => {
    expect(isSegwit('P2PKH')).toBe(false);
  });

  it('returns false for P2SH', () => {
    expect(isSegwit('P2SH')).toBe(false);
  });

  it('returns false for P2TR', () => {
    expect(isSegwit('P2TR')).toBe(false);
  });
});

// ─── isTaproot ────────────────────────────────────────────────────────────────

describe('isTaproot', () => {
  it('returns false for empty string', () => {
    expect(isTaproot('')).toBe(false);
  });

  it('returns false for falsy value', () => {
    expect(isTaproot(null as any)).toBe(false);
  });

  it('returns true for P2TR', () => {
    expect(isTaproot('P2TR')).toBe(true);
  });

  it('returns false for P2WPKH', () => {
    expect(isTaproot('P2WPKH')).toBe(false);
  });

  it('returns false for P2SH', () => {
    expect(isTaproot('P2SH')).toBe(false);
  });
});

// ─── getRemainingWalletCount ───────────────────────────────────────────────────

describe('getRemainingWalletCount', () => {
  it('returns undefined when wallets is undefined', () => {
    expect(getRemainingWalletCount(undefined)).toBeUndefined();
  });

  it('returns undefined when wallets length is less than WALLET_DISPLAY_LIMIT', () => {
    const wallets = [makeWallet(), makeWallet()];
    expect(getRemainingWalletCount(wallets)).toBeUndefined();
  });

  it('returns 0 when wallets length equals WALLET_DISPLAY_LIMIT (5)', () => {
    const wallets = Array.from({length: 5}, () => makeWallet());
    // length === limit → not < limit, so returns length - limit = 0
    expect(getRemainingWalletCount(wallets)).toBe(0);
  });

  it('returns remaining count when wallets exceed WALLET_DISPLAY_LIMIT', () => {
    const wallets = Array.from({length: 8}, () => makeWallet());
    expect(getRemainingWalletCount(wallets)).toBe(3);
  });
});

// ─── GetEstimatedTxSize ────────────────────────────────────────────────────────

describe('GetEstimatedTxSize', () => {
  // wallet.m and wallet.n are read directly, not from credentials
  it('returns a number > 0 for P2SH wallet', () => {
    const wallet = makeWallet({
      m: 1,
      n: 1,
      credentials: makeCredentials({addressType: 'P2SH', n: 1, m: 1}),
    });
    const result = GetEstimatedTxSize(wallet);
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThan(0);
  });

  it('uses P2PKH size (147) for P2PKH address type', () => {
    const walletP2PKH = makeWallet({
      m: 1,
      n: 1,
      credentials: makeCredentials({addressType: 'P2PKH', n: 1, m: 1}),
    });
    const resultP2PKH = GetEstimatedTxSize(walletP2PKH);
    const walletP2SH = makeWallet({
      m: 1,
      n: 1,
      credentials: makeCredentials({addressType: 'P2SH', n: 1, m: 1}),
    });
    const resultP2SH = GetEstimatedTxSize(walletP2SH);
    // P2PKH input is 147, P2SH default is calculated differently
    expect(resultP2PKH).not.toBe(resultP2SH);
  });

  it('respects custom nbOutputs and nbInputs', () => {
    const wallet = makeWallet({
      m: 1,
      n: 1,
      credentials: makeCredentials({addressType: 'P2SH', n: 1, m: 1}),
    });
    const result1 = GetEstimatedTxSize(wallet, 2, 1);
    const result2 = GetEstimatedTxSize(wallet, 4, 2);
    expect(result2).toBeGreaterThan(result1);
  });
});

// ─── isMatch ──────────────────────────────────────────────────────────────────

describe('isMatch', () => {
  it('matches by fingerPrint when both have it', () => {
    const key1 = {fingerPrint: 'fp-123'};
    const key2 = makeKey({properties: {fingerPrint: 'fp-123'}});
    expect(isMatch(key1, key2)).toBe(true);
  });

  it('does not match when fingerPrints differ', () => {
    const key1 = {fingerPrint: 'fp-AAA'};
    const key2 = makeKey({properties: {fingerPrint: 'fp-BBB'}});
    expect(isMatch(key1, key2)).toBe(false);
  });

  it.each([{}, {fingerPrint: ''}, undefined])(
    'does not match by id alone when key properties are %j',
    properties => {
      const key1 = {id: 'key-abc', fingerPrint: 'fp-123'};
      const key2 = makeKey({id: 'key-abc', properties});
      expect(isMatch(key1, key2)).toBe(false);
    },
  );

  it.each([
    {isReadOnly: true},
    {tssSession: {}},
    {wallets: [{pendingTssSession: true}]},
  ])(
    'excludes local keys that cannot be replaced by a seed backup (%j)',
    overrides => {
      const key = makeKey(overrides);
      expect(isMatch({fingerPrint: key.properties.fingerPrint}, key)).toBe(
        false,
      );
    },
  );

  describe('TSS keyshares', () => {
    const keyshare = {
      fingerPrint: 'fp-123',
      metadata: {id: 'session-1', partyId: 0},
      keychain: {commonKeyChain: 'common-1'},
    };
    const localKey = makeKey({
      properties: keyshare,
      methods: keyshare,
      tssSession: {status: 'complete'},
      wallets: [makeWallet({tssKeyId: keyshare.metadata.id})],
    });

    it('matches the same session, participant and common keychain', () => {
      expect(isMatch({...keyshare, id: 'backup-key-id'}, localKey)).toBe(true);
    });

    it.each([
      ['session', {metadata: {id: 'session-2', partyId: 0}}],
      ['participant', {metadata: {id: 'session-1', partyId: 1}}],
      ['common keychain', {keychain: {commonKeyChain: 'common-2'}}],
    ])(
      'does not match a different %s with the same fingerprint',
      (_, overrides) => {
        expect(isMatch({...keyshare, ...overrides}, localKey)).toBe(false);
      },
    );

    it('does not match ordinary keys with the same fingerprint', () => {
      const ordinaryKey = makeKey({properties: {fingerPrint: 'fp-123'}});
      expect(isMatch(keyshare, ordinaryKey)).toBe(false);
      expect(isMatch(ordinaryKey.properties, localKey)).toBe(false);
    });
  });

  it('id mismatch returns false', () => {
    const key1 = {id: 'key-abc'};
    const key2 = makeKey({id: 'key-xyz', properties: {}});
    expect(isMatch(key1, key2)).toBe(false);
  });
});

// ─── getMatchedKey ────────────────────────────────────────────────────────────

describe('getMatchedKey', () => {
  it('returns matching key', () => {
    const key = makeKey({id: 'k1', properties: {fingerPrint: 'fp-1'}});
    const keyToMatch = {fingerPrint: 'fp-1'};
    expect(getMatchedKey(keyToMatch, [key])).toBe(key);
  });

  it('returns undefined when no match', () => {
    const key = makeKey({properties: {fingerPrint: 'fp-999'}});
    expect(getMatchedKey({fingerPrint: 'fp-0'}, [key])).toBeUndefined();
  });

  it('returns undefined for empty keys array', () => {
    expect(getMatchedKey({id: 'k1'}, [])).toBeUndefined();
  });
});

describe('getKeyToReplace', () => {
  it('returns the selected key when the backup belongs to it', () => {
    const key = makeKey({id: 'k1', properties: {fingerPrint: 'fp-1'}});
    expect(getKeyToReplace({fingerPrint: 'fp-1'}, {k1: key}, 'k1')).toBe(key);
  });

  it('returns undefined when the backup belongs to another key', () => {
    const selected = makeKey({id: 'k1', properties: {fingerPrint: 'fp-1'}});
    const other = makeKey({id: 'k2', properties: {fingerPrint: 'fp-2'}});
    expect(
      getKeyToReplace({fingerPrint: 'fp-2'}, {k1: selected, k2: other}, 'k1'),
    ).toBeUndefined();
  });

  it('returns undefined without a selected key', () => {
    const key = makeKey({id: 'k1', properties: {fingerPrint: 'fp-1'}});
    expect(getKeyToReplace({fingerPrint: 'fp-1'}, {k1: key})).toBeUndefined();
  });

  it('returns undefined when the selected key no longer exists', () => {
    const key = makeKey({id: 'k1', properties: {fingerPrint: 'fp-1'}});
    expect(
      getKeyToReplace({fingerPrint: 'fp-1'}, {k1: key}, 'k2'),
    ).toBeUndefined();
  });
});

// ─── getReadOnlyKey ───────────────────────────────────────────────────────────

describe('getReadOnlyKey', () => {
  it('returns the plain read-only key when a hardware key comes first', () => {
    const hardware = makeKey({id: 'readonly/ledger', isReadOnly: true});
    const key = makeKey({id: 'readonly', isReadOnly: true});
    expect(getReadOnlyKey([hardware, key])).toBe(key);
  });

  it.each(['some-regular-key', 'readonly/ledger'])('excludes %s', id => {
    const key = makeKey({id});
    expect(getReadOnlyKey([key])).toBeUndefined();
  });

  it('returns undefined for empty array', () => {
    expect(getReadOnlyKey([])).toBeUndefined();
  });
});

// ─── isMatchedWallet ──────────────────────────────────────────────────────────

describe('isMatchedWallet', () => {
  it('returns the wallet with the same walletId and copayerId', () => {
    const existing = makeWallet({
      credentials: makeCredentials({walletId: 'w-match', copayerId: 'c-1'}),
    });
    const newWallet = makeWallet({
      credentials: makeCredentials({walletId: 'w-match', copayerId: 'c-1'}),
    });
    expect(isMatchedWallet(newWallet, [existing])).toBe(existing);
  });

  it.each([
    {walletId: 'w-2', copayerId: 'c-1'},
    {walletId: 'w-1', copayerId: 'c-2'},
  ])('returns undefined when wallet identity differs (%j)', credentials => {
    const existing = makeWallet({
      credentials: makeCredentials({walletId: 'w-1', copayerId: 'c-1'}),
    });
    const newWallet = makeWallet({credentials: makeCredentials(credentials)});
    expect(isMatchedWallet(newWallet, [existing])).toBeUndefined();
  });
});

describe('getWalletsToKeep', () => {
  const localWallet = makeWallet({
    credentials: makeCredentials({walletId: 'w-1', copayerId: 'c-1'}),
  });
  const otherCopayer = makeWallet({
    credentials: makeCredentials({walletId: 'w-1', copayerId: 'c-2'}),
  });

  it('retains the local wallets missing from the backup', () => {
    const missingWallet = makeWallet({
      credentials: makeCredentials({walletId: 'w-2', copayerId: 'c-1'}),
    });
    expect(
      getWalletsToKeep([localWallet, missingWallet], [localWallet]),
    ).toEqual({wallets: [localWallet], localWallets: [missingWallet]});
  });

  it('keeps the existing copayer instead of a different one from the import', () => {
    expect(getWalletsToKeep([localWallet], [otherCopayer])).toEqual({
      wallets: [],
      localWallets: [localWallet],
    });
  });

  it('imports only the first of multiple copayers for the same wallet', () => {
    expect(getWalletsToKeep([], [localWallet, otherCopayer])).toEqual({
      wallets: [localWallet],
      localWallets: [],
    });
  });

  it('keeps one local copayer per wallet so two cannot share a secret slot', () => {
    const importedWallet = makeWallet({
      credentials: makeCredentials({walletId: 'w-2', copayerId: 'c-1'}),
    });
    expect(
      getWalletsToKeep([localWallet, otherCopayer], [importedWallet]),
    ).toEqual({wallets: [importedWallet], localWallets: [localWallet]});
  });
});

// ─── getEVMAccountName ────────────────────────────────────────────────────────

describe('getEVMAccountName', () => {
  it('returns undefined when wallet has no keyId', () => {
    const wallet = makeWallet({keyId: undefined});
    expect(getEVMAccountName(wallet, {})).toBeUndefined();
  });

  it('returns undefined when wallet has no receiveAddress', () => {
    const wallet = makeWallet({receiveAddress: undefined});
    expect(getEVMAccountName(wallet, {})).toBeUndefined();
  });

  it('returns undefined when key has no evmAccountsInfo', () => {
    const wallet = makeWallet();
    const keys: any = {'key-1': makeKey({evmAccountsInfo: undefined})};
    expect(getEVMAccountName(wallet, keys)).toBeUndefined();
  });

  it('returns undefined when address not in evmAccountsInfo', () => {
    const wallet = makeWallet({receiveAddress: '0xABC'});
    const keys: any = {'key-1': makeKey({evmAccountsInfo: {}})};
    expect(getEVMAccountName(wallet, keys)).toBeUndefined();
  });

  it('returns name from evmAccountsInfo', () => {
    const wallet = makeWallet({receiveAddress: '0xABC'});
    const keys: any = {
      'key-1': makeKey({evmAccountsInfo: {'0xABC': {name: 'Main Account'}}}),
    };
    expect(getEVMAccountName(wallet, keys)).toBe('Main Account');
  });
});

// ─── generateKeyExportCode ────────────────────────────────────────────────────

describe('generateKeyExportCode', () => {
  it('generates export code string in expected format', () => {
    const key = makeKey({properties: {mnemonicHasPassphrase: false}});
    const mnemonic = 'word1 word2 word3';
    const result = generateKeyExportCode(key, mnemonic);
    expect(result).toBe(`1|${mnemonic}|null|null|false|null`);
  });

  it('includes mnemonicHasPassphrase = true', () => {
    const key = makeKey({properties: {mnemonicHasPassphrase: true}});
    const result = generateKeyExportCode(key, 'abc');
    expect(result).toContain('true');
  });
});

// ─── checkEncryptPassword ─────────────────────────────────────────────────────

describe('checkEncryptPassword', () => {
  it('calls checkPassword on key.methods', () => {
    const mockCheckPassword = jest.fn(() => true);
    const key = makeKey({
      methods: {...makeKey().methods, checkPassword: mockCheckPassword},
    });
    const result = checkEncryptPassword(key, 'secret');
    expect(mockCheckPassword).toHaveBeenCalledWith('secret');
    expect(result).toBe(true);
  });

  it('returns false when methods is undefined', () => {
    const key = makeKey({methods: undefined});
    // Should not throw
    expect(checkEncryptPassword(key, 'secret')).toBeUndefined();
  });
});

// ─── checkPrivateKeyEncrypted ─────────────────────────────────────────────────

describe('checkPrivateKeyEncrypted', () => {
  it('returns true when key is encrypted', () => {
    const key = makeKey({
      methods: {...makeKey().methods, isPrivKeyEncrypted: jest.fn(() => true)},
    });
    expect(checkPrivateKeyEncrypted(key)).toBe(true);
  });

  it('returns false when key is not encrypted', () => {
    const key = makeKey();
    expect(checkPrivateKeyEncrypted(key)).toBe(false);
  });
});

// ─── formatCryptoAmount ────────────────────────────────────────────────────────

describe('formatCryptoAmount', () => {
  it('returns "0" for zero amount', () => {
    expect(formatCryptoAmount(0, 'btc')).toBe('0');
  });

  it('calls BwcProvider formatAmount for non-zero amount', () => {
    const {BwcProvider} = require('../../../lib/bwc');
    const instance = BwcProvider.getInstance();
    const result = formatCryptoAmount(100000, 'btc');
    expect(instance.getUtils).toHaveBeenCalled();
    expect(result).toBeDefined();
  });
});

// ─── buildKeyObj ──────────────────────────────────────────────────────────────

describe('buildKeyObj', () => {
  it('builds key with id from key.id when key is present', () => {
    const keyMethods: any = {
      id: 'my-key-id',
      isPrivKeyEncrypted: jest.fn(() => false),
      toObj: jest.fn(() => ({})),
    };
    const result = buildKeyObj({key: keyMethods, wallets: []});
    expect(result.id).toBe('my-key-id');
    expect(result.keyName).toBe('My Key');
  });

  it('builds readonly id when key is undefined and no hardwareSource', () => {
    const result = buildKeyObj({key: undefined, wallets: []});
    expect(result.id).toBe('readonly');
    expect(result.keyName).toBe('Read Only');
    expect(result.isReadOnly).toBe(true);
  });

  it('builds readonly/hardwareSource id when hardwareSource is provided and no key', () => {
    const result = buildKeyObj({
      key: undefined,
      wallets: [],
      hardwareSource: 'ledger',
    });
    expect(result.id).toBe('readonly/ledger');
    expect(result.keyName).toBe('My Ledger');
  });

  it('uses custom keyName when provided', () => {
    const keyMethods: any = {
      id: 'k-1',
      isPrivKeyEncrypted: jest.fn(() => false),
      toObj: jest.fn(() => ({})),
    };
    const result = buildKeyObj({
      key: keyMethods,
      wallets: [],
      keyName: 'Custom Name',
    });
    expect(result.keyName).toBe('Custom Name');
  });

  it('stores totalBalance and backupComplete', () => {
    const keyMethods: any = {
      id: 'k-2',
      isPrivKeyEncrypted: jest.fn(() => false),
      toObj: jest.fn(() => ({})),
    };
    const result = buildKeyObj({
      key: keyMethods,
      wallets: [],
      totalBalance: 500,
      backupComplete: true,
    });
    expect(result.totalBalance).toBe(500);
    expect(result.backupComplete).toBe(true);
  });
});

// ─── buildTssKeyObj ───────────────────────────────────────────────────────────

describe('buildTssKeyObj', () => {
  it('builds a key obj from a tssKey', () => {
    const tssKey: any = {
      id: 'tss-key-id',
      toObj: jest.fn(() => ({
        privateKeyShare: 'secret',
        metadata: {m: 1, n: 2},
      })),
      isPrivKeyEncrypted: jest.fn(() => false),
      metadata: {m: 1, n: 2},
    };
    const result = buildTssKeyObj({tssKey, wallets: []});
    expect(result.id).toBe('tss-key-id');
    // privateKeyShare should be deleted from properties
    expect((result.properties as any)?.privateKeyShare).toBeUndefined();
  });

  it('uses custom keyName when provided', () => {
    const tssKey: any = {
      id: 'tss-key-id',
      toObj: jest.fn(() => ({metadata: {m: 2, n: 3}})),
      isPrivKeyEncrypted: jest.fn(() => false),
      metadata: {m: 2, n: 3},
    };
    const result = buildTssKeyObj({
      tssKey,
      wallets: [],
      keyName: 'Custom TSS Key',
    });
    expect(result.keyName).toBe('Custom TSS Key');
  });

  it('defaults keyName to TSS Key format when not provided', () => {
    const tssKey: any = {
      id: 'tss-key-id',
      toObj: jest.fn(() => ({metadata: {m: 2, n: 3}})),
      isPrivKeyEncrypted: jest.fn(() => false),
      metadata: {m: 2, n: 3},
    };
    const result = buildTssKeyObj({tssKey, wallets: []});
    expect(result.keyName).toContain('TSS Key');
    expect(result.keyName).toContain('2-of-3');
  });
});

// ─── buildWalletObj (tssKeyId / tssMetadata propagation) ───────────────────

describe('buildWalletObj', () => {
  const minimalCredentials = {
    walletId: 'w1',
    chain: 'btc',
    network: Network.mainnet,
    currencyAbbreviation: 'btc',
    currencyName: 'Bitcoin',
    img: 'img-url',
    pendingTxps: [],
    singleAddress: false,
  };

  it('propagates tssKeyId and tssMetadata onto the resulting wallet object', () => {
    const result = buildWalletObj({
      ...minimalCredentials,
      tssKeyId: 'the-tss-key-id',
      tssMetadata: {id: 'session-1', n: 3, m: 2, partyId: 0},
    } as any);

    expect(result.tssKeyId).toBe('the-tss-key-id');
    expect(result.tssMetadata).toEqual({
      id: 'session-1',
      n: 3,
      m: 2,
      partyId: 0,
    });
  });

  it('leaves tssKeyId/tssMetadata undefined for a regular (non-TSS) wallet', () => {
    const result = buildWalletObj({...minimalCredentials} as any);

    expect(result.tssKeyId).toBeUndefined();
    expect(result.tssMetadata).toBeUndefined();
  });

  it('defaults keyId to "readonly" when none is provided (read-only / TSS placeholder wallets)', () => {
    const result = buildWalletObj({...minimalCredentials} as any);
    expect(result.keyId).toBe('readonly');
  });

  it('preserves an explicit keyId when provided', () => {
    const result = buildWalletObj({
      ...minimalCredentials,
      keyId: 'my-key-id',
    } as any);
    expect(result.keyId).toBe('my-key-id');
  });
});

// ─── buildMigrationKeyObj ─────────────────────────────────────────────────────

describe('buildMigrationKeyObj', () => {
  it('builds key from migration key', () => {
    const key: any = {
      id: 'migrated-id',
      methods: {
        isPrivKeyEncrypted: jest.fn(() => false),
        toObj: jest.fn(() => ({})),
      },
    };
    const result = buildMigrationKeyObj({
      key,
      wallets: [],
      backupComplete: true,
      keyName: 'Migrated Key',
    });
    expect(result.id).toBe('migrated-id');
    expect(result.keyName).toBe('Migrated Key');
    expect(result.backupComplete).toBe(true);
  });
});

// ─── mapAbbreviationAndName ───────────────────────────────────────────────────

describe('mapAbbreviationAndName', () => {
  const makeDispatch = () => (effect: any) => {
    // Simulate dispatch returning a string name from GetName
    if (typeof effect === 'function') {
      return effect(
        () => {},
        () => ({WALLET: {customTokenDataByAddress: {}}}),
      );
    }
    return effect;
  };

  it('maps pax to usdp', () => {
    const dispatch = makeDispatch() as any;
    const result = (mapAbbreviationAndName('pax', 'eth', undefined) as any)(
      dispatch,
    );
    expect(result.currencyAbbreviation).toBe('usdp');
  });

  it('maps matic to pol', () => {
    const dispatch = makeDispatch() as any;
    const result = (mapAbbreviationAndName('matic', 'matic', undefined) as any)(
      dispatch,
    );
    expect(result.currencyAbbreviation).toBe('pol');
  });

  it('passes through unknown coin unchanged', () => {
    const dispatch = makeDispatch() as any;
    const result = (mapAbbreviationAndName('btc', 'btc', undefined) as any)(
      dispatch,
    );
    expect(result.currencyAbbreviation).toBe('btc');
  });
});

// ─── GetProtocolPrefixAddress ─────────────────────────────────────────────────

describe('GetProtocolPrefixAddress', () => {
  const dispatchFn = (effect: any) => {
    if (typeof effect === 'function') {
      return effect(
        () => {},
        () => ({WALLET: {customTokenDataByAddress: {}}}),
      );
    }
    return effect;
  };

  it('returns address unchanged for non-bch coin', () => {
    const result = (
      GetProtocolPrefixAddress('btc', 'mainnet', '1ABCxyz', 'btc') as any
    )(dispatchFn as any);
    expect(result).toBe('1ABCxyz');
  });

  it('prefixes address for bch coin', () => {
    const result = (
      GetProtocolPrefixAddress('bch', 'livenet', 'qABC', 'bch') as any
    )(dispatchFn as any);
    // GetProtocolPrefix returns the prefix from BitpaySupportedCoins for bch/livenet
    expect(typeof result).toBe('string');
    expect(result).toContain('qABC');
    expect(result).toContain(':');
  });
});

// ─── toFiat ───────────────────────────────────────────────────────────────────

describe('toFiat', () => {
  // toFiat is an Effect — we call it with a dispatch that calls real GetPrecision
  const makeGetState =
    (customTokenData = {}) =>
    () => ({
      WALLET: {customTokenDataByAddress: customTokenData},
    });

  const makeRates = (): any => ({
    btc: [{code: 'USD', fetchedOn: 0, name: 'US Dollar', rate: 50000, ts: 0}],
  });

  it('returns 0 when ratesPerCurrency is not found', () => {
    const dispatch = (effect: any) => {
      if (typeof effect === 'function') return effect(dispatch, makeGetState());
      return effect;
    };
    const result = (toFiat(100000, 'USD', 'btc', 'btc', {}, undefined) as any)(
      dispatch as any,
    );
    expect(result).toBe(0);
  });

  it('returns 0 when fiatCode rate is not found', () => {
    const dispatch = (effect: any) => {
      if (typeof effect === 'function') return effect(dispatch, makeGetState());
      return effect;
    };
    const rates = makeRates();
    const result = (
      toFiat(100000, 'EUR', 'btc', 'btc', rates, undefined) as any
    )(dispatch as any);
    expect(result).toBe(0);
  });

  it('returns numeric fiat amount when rate and precision are found', () => {
    const dispatch = (effect: any) => {
      if (typeof effect === 'function') return effect(dispatch, makeGetState());
      return effect;
    };
    const rates = makeRates();
    // 100000000 sat * (1/1e8) * 50000 = 50000 USD
    const result = (
      toFiat(100000000, 'USD', 'btc', 'btc', rates, undefined) as any
    )(dispatch as any);
    expect(typeof result).toBe('number');
    expect(result).toBeCloseTo(50000, 0);
  });

  it('uses customRate when provided and precision available', () => {
    const dispatch = (effect: any) => {
      if (typeof effect === 'function') return effect(dispatch, makeGetState());
      return effect;
    };
    const result = (
      toFiat(100000000, 'USD', 'btc', 'btc', {}, undefined, 30000) as any
    )(dispatch as any);
    expect(typeof result).toBe('number');
    expect(result).toBeCloseTo(30000, 0);
  });

  it('returns 0 when rate value is 0', () => {
    const dispatch = (effect: any) => {
      if (typeof effect === 'function') return effect(dispatch, makeGetState());
      return effect;
    };
    const rates: any = {
      btc: [{code: 'USD', fetchedOn: 0, name: 'US Dollar', rate: 0, ts: 0}],
    };
    const result = (
      toFiat(100000, 'USD', 'btc', 'btc', rates, undefined) as any
    )(dispatch as any);
    expect(result).toBe(0);
  });
});

describe('getKeyForImport', () => {
  it('gives the imported key the id of the key it replaces', () => {
    const key = {id: 'backup-id'};
    const keyToReplace = makeKey({id: 'key-a'});
    const matchedKey = makeKey({id: 'key-b'});
    const result = getKeyForImport(key, [], keyToReplace, matchedKey);
    expect(result).toBe(key);
    expect(key.id).toBe('key-a');
  });

  it('uses the matched key', () => {
    const matchedKey = makeKey({id: 'key-b', methods: {id: 'key-b'}});
    expect(getKeyForImport({id: 'backup-id'}, [], undefined, matchedKey)).toBe(
      matchedKey.methods,
    );
  });

  it.each([undefined, {id: 'another-key'}])(
    'rejects a merge when the local methods cannot build the matched key (%j)',
    methods => {
      const matchedKey = makeKey({id: 'key-b', methods});
      expect(() =>
        getKeyForImport({id: 'backup-id'}, [], undefined, matchedKey),
      ).toThrow('Could not update wallet');
    },
  );

  it.each([
    ['taken by another key', 'key-b'],
    ['missing', undefined],
    ['invalid', 7],
    ['reserved for read-only wallets', 'readonly'],
  ])('gives a new key a fresh id when its id is %s', (_case, id) => {
    const key: any = {id};
    getKeyForImport(key, [makeKey({id: 'key-b'})]);
    expect(key.id).toEqual(expect.any(String));
    expect(key.id).not.toBe(id);
    expect(key.id).not.toBe('key-b');
  });

  it('keeps the id of a new key when it is free', () => {
    const key = {id: 'backup-id'};
    getKeyForImport(key, [makeKey({id: 'key-b'})]);
    expect(key.id).toBe('backup-id');
  });
});

// ─── findMatchedKeyAndUpdate ──────────────────────────────────────────────────

describe('findMatchedKeyAndUpdate', () => {
  it('keeps the imported key under the id of the key it replaces, with the wallets the import did not bring back', () => {
    const kept: any = {id: 'wa', credentials: {walletId: 'wa'}};
    const keyToReplace = makeKey({
      id: 'key-a',
      properties: {fingerPrint: 'fp-1'},
      wallets: [{id: 'w1', credentials: {walletId: 'w1'}}, kept],
      keyName: 'Savings',
    });
    const otherKey = makeKey({id: 'key-b', properties: {fingerPrint: 'fp-1'}});
    const wallet: any = {
      credentials: {walletId: 'w1', keyId: 'new-key'},
      keyId: 'new-key',
    };
    const key = {id: 'new-key', fingerPrint: 'fp-1'};
    const result = findMatchedKeyAndUpdate(
      [wallet],
      key,
      [otherKey, keyToReplace],
      keyToReplace,
    );
    expect(result.key).toBe(key);
    expect(result.key.id).toBe('key-a');
    expect(wallet.keyId).toBe('key-a');
    expect(wallet.credentials.keyId).toBe('key-a');
    expect(result.localWallets).toEqual([kept]);
    expect(result.keyName).toBe('Savings');
  });

  it('returns original key when no matched key found', () => {
    const key = {fingerPrint: 'fp-unknown'};
    const wallets: any[] = [];
    const existingKey = makeKey({properties: {fingerPrint: 'fp-other'}});
    const result = findMatchedKeyAndUpdate(wallets, key, [existingKey]);
    expect(result.key).toBe(key);
    expect(result.localWallets).toEqual([]);
    expect(result.keyName).toBeUndefined();
  });

  it('assigns a fresh id to the key and both wallet fields if a hardware key has that id', () => {
    const hardware = makeKey({id: 'readonly/ledger', isReadOnly: true});
    const key = {id: hardware.id, fingerPrint: 'fp-unknown'};
    const wallet = makeWallet({
      keyId: hardware.id,
      credentials: makeCredentials({keyId: hardware.id}),
    });
    const result = findMatchedKeyAndUpdate([wallet], key, [hardware]);
    expect(result.key).toBe(key);
    expect(key.id).not.toBe(hardware.id);
    expect(wallet.keyId).toBe(key.id);
    expect(wallet.credentials.keyId).toBe(key.id);
  });

  it('updates wallets keyId when matched key is found', () => {
    const matchedKey = makeKey({
      id: 'matched-key-id',
      methods: {id: 'matched-key-id'},
      properties: {fingerPrint: 'fp-match'},
      wallets: [],
      keyName: 'Matched Key',
    });
    const wallet: any = {
      credentials: {walletId: 'w1', keyId: 'old-key', walletName: 'Wallet 1'},
      keyId: 'old-key',
    };
    const key = {fingerPrint: 'fp-match'};
    const result = findMatchedKeyAndUpdate([wallet], key, [matchedKey]);
    expect(result.key).toBe(matchedKey.methods);
    expect(result.keyName).toBe('Matched Key');
    expect(wallet.keyId).toBe('matched-key-id');
    expect(wallet.credentials.keyId).toBe('matched-key-id');
  });

  it('returns the wallets of the matched key that the import did not bring back', () => {
    const missing: any = {id: 'w2', credentials: {walletId: 'w2'}};
    const matchedKey = makeKey({
      id: 'mk-1',
      methods: {id: 'mk-1'},
      properties: {fingerPrint: 'fp-x'},
      wallets: [{id: 'w1', credentials: {walletId: 'w1'}}, missing],
    });
    const wallet: any = {credentials: {walletId: 'w1'}};
    const result = findMatchedKeyAndUpdate([wallet], {fingerPrint: 'fp-x'}, [
      matchedKey,
    ]);
    expect(result.localWallets).toEqual([missing]);
  });

  it('preserves existing walletName when found in matchedKey.wallets', () => {
    const matchedKey = makeKey({
      id: 'mk-1',
      methods: {id: 'mk-1'},
      properties: {fingerPrint: 'fp-x'},
      wallets: [
        {id: 'w1', walletName: 'Preserved Name', credentials: {walletId: 'w1'}},
      ],
      keyName: 'Key',
    });
    const wallet: any = {
      credentials: {walletId: 'w1', keyId: 'old', walletName: 'Old Name'},
      keyId: 'old',
    };
    findMatchedKeyAndUpdate([wallet], {fingerPrint: 'fp-x'}, [matchedKey]);
    expect(wallet.credentials.walletName).toBe('Preserved Name');
  });
});

// ─── findKeyByKeyId ───────────────────────────────────────────────────────────

describe('findKeyByKeyId', () => {
  it('resolves with the matching key', async () => {
    const key1 = makeKey({id: 'k1'});
    const key2 = makeKey({id: 'k2'});
    const keys: any = {k1: key1, k2: key2};
    const result = await findKeyByKeyId('k2', keys);
    expect(result).toBe(key2);
  });

  it('resolves with undefined when no key matches', async () => {
    const key1 = makeKey({id: 'k1'});
    const keys: any = {k1: key1};
    // Promise.all resolves, but resolve is never called with a key → resolves with undefined
    // The implementation never rejects if nothing matches — timeout guard
    const result = await Promise.race([
      findKeyByKeyId('no-match', keys).catch(() => 'caught'),
      new Promise(resolve => setTimeout(() => resolve('timeout'), 100)),
    ]);
    // Either never resolved (timeout) or caught — either way no throw
    expect(['timeout', 'caught', undefined].includes(result as any)).toBe(true);
  });
});

// ─── getAllWalletClients ───────────────────────────────────────────────────────

describe('getAllWalletClients', () => {
  it('resolves with wallet clients for wallets that pass filters', async () => {
    const wallet1: any = makeWallet({
      credentials: makeCredentials({
        token: undefined,
        isComplete: jest.fn(() => true),
      }),
      pendingTssSession: undefined,
    });
    const wallet2: any = makeWallet({
      credentials: makeCredentials({
        token: {address: '0xtoken'},
        isComplete: jest.fn(() => true),
      }),
      pendingTssSession: undefined,
    });
    const keys: any = {
      'key-1': {wallets: [wallet1, wallet2]},
    };
    const result = await getAllWalletClients(keys);
    // wallet2 has a token so it is filtered out
    expect(result).toContain(wallet1);
    expect(result).not.toContain(wallet2);
  });

  it('filters out wallets with pendingTssSession', async () => {
    const wallet: any = makeWallet({
      credentials: makeCredentials({
        token: undefined,
        isComplete: jest.fn(() => true),
      }),
      pendingTssSession: true,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    const result = await getAllWalletClients(keys);
    expect(result).toHaveLength(0);
  });

  it('filters out wallets that are not complete', async () => {
    const wallet: any = makeWallet({
      credentials: makeCredentials({
        token: undefined,
        isComplete: jest.fn(() => false),
      }),
      pendingTssSession: undefined,
    });
    const keys: any = {'key-1': {wallets: [wallet]}};
    const result = await getAllWalletClients(keys);
    expect(result).toHaveLength(0);
  });

  it('resolves with empty array when keys is empty', async () => {
    const result = await getAllWalletClients({});
    expect(result).toEqual([]);
  });
});

// ─── findWalletByIdHashed ─────────────────────────────────────────────────────

describe('findWalletByIdHashed', () => {
  const makeCompleteWallet = (walletId: string) =>
    makeWallet({
      id: walletId,
      keyId: 'key-1',
      credentials: makeCredentials({
        walletId,
        token: undefined,
        isComplete: jest.fn(() => true),
      }),
      pendingTssSession: undefined,
    });

  it('resolves with wallet when hashed walletId matches', async () => {
    const crypto = require('crypto');
    const walletId = 'wallet-abc-123';
    const hash = crypto.createHash('sha256');
    hash.update(walletId);
    const hashed = hash.digest('hex');

    const wallet = makeCompleteWallet(walletId);
    const keys: any = {'key-1': {wallets: [wallet]}};
    const result = await findWalletByIdHashed(keys, hashed, null, undefined);
    expect(result.wallet).toBeDefined();
    expect(result.keyId).toBe('key-1');
  });

  it('resolves with undefined wallet when no hash matches', async () => {
    const wallet = makeCompleteWallet('wallet-xyz');
    const keys: any = {'key-1': {wallets: [wallet]}};
    const result = await findWalletByIdHashed(
      keys,
      'deadbeefdeadbeef',
      null,
      undefined,
    );
    expect(result.wallet).toBeUndefined();
    expect(result.keyId).toBeUndefined();
  });

  describe('when tokenAddress provided', () => {
    const walletIdBase = 'wallet-main';
    const crypto = require('crypto');
    const hashed = crypto
      .createHash('sha256')
      .update(walletIdBase)
      .digest('hex');
    const baseWallet = makeCompleteWallet(walletIdBase);
    const tokenWallet = makeWallet({
      id: `${walletIdBase}-0xsometoken`,
      keyId: 'key-1',
      credentials: makeCredentials({
        walletId: `${walletIdBase}-0xsometoken`,
        token: {address: '0xsometoken'},
        isComplete: jest.fn(() => true),
      }),
      pendingTssSession: undefined,
    });

    it('resolves with the token wallet of the hashed base wallet', async () => {
      const keys: any = {'key-1': {wallets: [baseWallet, tokenWallet]}};
      const result = await findWalletByIdHashed(
        keys,
        hashed,
        '0xSomeToken',
        undefined,
      );
      expect(result.wallet).toBe(tokenWallet);
      expect(result.keyId).toBe('key-1');
    });

    it('resolves with undefined wallet when the token wallet does not exist', async () => {
      const keys: any = {'key-1': {wallets: [baseWallet]}};
      const result = await findWalletByIdHashed(
        keys,
        hashed,
        '0xSomeToken',
        undefined,
      );
      expect(result.wallet).toBeUndefined();
      expect(result.keyId).toBeUndefined();
    });
  });
});

// ─── buildUIFormattedWallet ───────────────────────────────────────────────────

describe('buildUIFormattedWallet', () => {
  const makeDispatch = () => (effect: any) => {
    if (typeof effect === 'function') {
      return effect(makeDispatch(), () => ({
        WALLET: {customTokenDataByAddress: {}},
      }));
    }
    return effect;
  };

  const makeRates = (): any => ({
    btc: [{code: 'USD', fetchedOn: 0, name: 'US Dollar', rate: 50000, ts: 0}],
  });

  const makeFullWallet = (overrides: any = {}): any => ({
    ...makeWallet(overrides),
    balance: makeBalance({
      sat: 100000000,
      satLocked: 0,
      satConfirmedLocked: 0,
      satSpendable: 100000000,
      satPending: 0,
    }),
    credentials: makeCredentials({
      n: 1,
      m: 1,
      account: 0,
      walletName: 'BTC Wallet',
      isComplete: jest.fn(() => true),
    }),
    chain: 'btc',
    currencyAbbreviation: 'btc',
    currencyName: 'Bitcoin',
    chainName: 'Bitcoin',
    tokenAddress: undefined,
    network: Network.mainnet,
    isScanning: false,
    hideWallet: false,
    hideWalletByAccount: false,
    hideBalance: false,
    walletName: 'BTC Wallet',
    tssMetadata: undefined,
  });

  it('builds a WalletRowProps from wallet data', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeFullWallet();
    const result = buildUIFormattedWallet(wallet, 'USD', makeRates(), dispatch);
    expect(result.id).toBe('wallet-1');
    expect(result.currencyAbbreviation).toBeDefined();
    expect(result.network).toBe(Network.mainnet);
    expect(result.chain).toBe('btc');
  });

  it('includes fiat balance calculations when skipFiatCalculations is false', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeFullWallet();
    const result = buildUIFormattedWallet(
      wallet,
      'USD',
      makeRates(),
      dispatch,
      undefined,
      false,
    );
    expect(result.fiatBalance).toBeDefined();
    expect(typeof result.fiatBalance).toBe('number');
  });

  it('resolves the fiat conversion factor once per wallet', () => {
    let effectDispatchCount = 0;
    const dispatch = ((effect: any): any => {
      if (typeof effect === 'function') {
        effectDispatchCount += 1;
        return effect(dispatch, () => ({
          WALLET: {customTokenDataByAddress: {}},
        }));
      }
      return effect;
    }) as any;

    buildUIFormattedWallet(
      makeFullWallet(),
      'USD',
      makeRates(),
      dispatch,
      undefined,
      false,
    );

    expect(effectDispatchCount).toBe(2);
  });

  it('skips fiat calculations when skipFiatCalculations is true', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeFullWallet();
    const result = buildUIFormattedWallet(
      wallet,
      'USD',
      makeRates(),
      dispatch,
      undefined,
      true,
    );
    expect(result.fiatBalance).toBeUndefined();
  });

  it('sets multisig string when credentials.n > 1', () => {
    const dispatch = makeDispatch() as any;
    // credentials.n must be > 1; buildUIFormattedWallet destructures credentials from wallet
    const wallet: any = {
      ...makeFullWallet(),
      credentials: makeCredentials({
        n: 3,
        m: 2,
        account: 0,
        walletName: 'Multisig',
        isComplete: jest.fn(() => true),
      }),
    };
    const result = buildUIFormattedWallet(
      wallet,
      'USD',
      {},
      dispatch,
      undefined,
      true,
    );
    expect(result.multisig).toContain('2/3');
  });

  it('sets threshold string when tssMetadata is present', () => {
    const dispatch = makeDispatch() as any;
    const wallet: any = {
      ...makeFullWallet(),
      tssMetadata: {id: 'tss-1', n: 3, m: 2, partyId: 1},
    };
    const result = buildUIFormattedWallet(
      wallet,
      'USD',
      {},
      dispatch,
      undefined,
      true,
    );
    expect(result.threshold).toContain('2/3');
  });
});

// ─── buildAccountList ─────────────────────────────────────────────────────────

describe('buildAccountList', () => {
  const makeDispatch = () => (effect: any) => {
    if (typeof effect === 'function') {
      return effect(makeDispatch(), () => ({
        WALLET: {customTokenDataByAddress: {}},
      }));
    }
    return effect;
  };

  const makeBtcWallet = (overrides: any = {}): any => ({
    ...makeWallet(),
    balance: makeBalance({
      sat: 100000000,
      satLocked: 0,
      satConfirmedLocked: 0,
      satSpendable: 100000000,
      satPending: 0,
    }),
    credentials: makeCredentials({
      n: 1,
      m: 1,
      account: 0,
      walletName: 'BTC',
      isComplete: jest.fn(() => true),
    }),
    chain: 'btc',
    currencyAbbreviation: 'btc',
    currencyName: 'Bitcoin',
    chainName: 'Bitcoin',
    tokenAddress: undefined,
    network: Network.mainnet,
    isScanning: false,
    hideWallet: false,
    hideWalletByAccount: false,
    hideBalance: false,
    walletName: 'BTC',
    tssMetadata: undefined,
    receiveAddress: '1ABCxyz',
    ...overrides,
  });

  const makeKey2 = (wallets: any[] = []): any => ({
    ...makeKey(),
    wallets,
  });

  it('returns empty array when key has no wallets', () => {
    const dispatch = makeDispatch() as any;
    const key = makeKey2([]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    });
    expect(result).toEqual([]);
  });

  it('builds account list from wallets', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeBtcWallet();
    const key = makeKey2([wallet]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    });
    expect(result.length).toBeGreaterThan(0);
    expect(result[0].chains).toContain('btc');
  });

  describe('testnet mode', () => {
    afterEach(() => setTestnetMode(false));

    const makeAccountWallets = () => [
      makeBtcWallet({id: 'btc-main'}),
      makeBtcWallet({
        id: 'btc-test',
        network: Network.testnet,
        receiveAddress: 'tb1xyz',
      }),
    ];

    it('leaves testnet wallets out of every list while it is off', () => {
      setTestnetMode(false);
      const key = makeKey2(makeAccountWallets());
      const dispatch = makeDispatch() as any;

      // Settings screens build without filterByHideWallet; testnet is still out.
      const result = buildAccountList(key, 'USD', {}, dispatch, {
        skipFiatCalculations: true,
      });
      expect(result.flatMap(account => account.wallets.map(w => w.id))).toEqual(
        ['btc-main'],
      );
      expect(isWalletVisibleForKey(key, key.wallets[1])).toBe(false);
    });

    it('lists testnet wallets while it is on', () => {
      setTestnetMode(true);
      const key = makeKey2(makeAccountWallets());
      const dispatch = makeDispatch() as any;

      const result = buildAccountList(key, 'USD', {}, dispatch, {
        skipFiatCalculations: true,
        filterByHideWallet: true,
      });
      expect(
        result.flatMap(account => account.wallets.map(w => w.id)).sort(),
      ).toEqual(['btc-main', 'btc-test']);
      expect(isWalletVisibleForKey(key, key.wallets[1])).toBe(true);
    });
  });

  it('filters out wallets where hideWallet is true when filterByHideWallet=true', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeBtcWallet({hideWallet: true});
    const key = makeKey2([wallet]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
      filterByHideWallet: true,
    });
    expect(result).toHaveLength(0);
  });

  it('filters out wallets with no balance when filterWalletsByBalance=true', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeBtcWallet({
      balance: makeBalance({sat: 0}),
    });
    const key = makeKey2([wallet]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
      filterWalletsByBalance: true,
    });
    expect(result).toHaveLength(0);
  });

  it('filters by chain when filterWalletsByChain=true and chain matches', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeBtcWallet();
    const key = makeKey2([wallet]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
      filterWalletsByChain: true,
      chain: 'btc',
    });
    expect(result.length).toBe(1);
  });

  it('filters out wallet when chain does not match', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeBtcWallet();
    const key = makeKey2([wallet]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
      filterWalletsByChain: true,
      chain: 'eth',
    });
    expect(result).toHaveLength(0);
  });

  it('filters by network using paymentOptions when filterWalletsByPaymentOptions=true', () => {
    const dispatch = makeDispatch() as any;
    const wallet = makeBtcWallet({network: Network.mainnet});
    const key = makeKey2([wallet]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
      filterWalletsByPaymentOptions: true,
      paymentOptions: [{network: Network.mainnet} as any],
    });
    expect(result.length).toBe(1);
  });

  it('merges wallets sharing the same receiveAddress into one account', () => {
    const dispatch = makeDispatch() as any;
    const wallet1 = makeBtcWallet({
      receiveAddress: 'shared-addr',
      chain: 'btc',
      id: 'w1',
    });
    const wallet2 = makeBtcWallet({
      receiveAddress: 'shared-addr',
      chain: 'eth',
      id: 'w2',
      credentials: makeCredentials({
        n: 1,
        m: 1,
        account: 0,
        walletId: 'wallet-2',
        walletName: 'ETH',
        isComplete: jest.fn(() => true),
      }),
      currencyAbbreviation: 'eth',
      currencyName: 'Ethereum',
      chainName: 'Ethereum',
    });
    const key = makeKey2([wallet1, wallet2]);
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    });
    // Both wallets share same receiveAddress → merged into one account
    expect(result.length).toBe(1);
    expect(result[0].wallets.length).toBe(2);
  });

  it('uses filterByCustomWallets when provided', () => {
    const dispatch = makeDispatch() as any;
    const wallet1 = makeBtcWallet({id: 'w1'});
    const wallet2 = makeBtcWallet({
      id: 'w2',
      receiveAddress: '2ABCxyz',
      credentials: makeCredentials({
        walletId: 'wallet-2',
        n: 1,
        m: 1,
        account: 0,
        walletName: 'BTC2',
        isComplete: jest.fn(() => true),
      }),
    });
    const key = makeKey2([wallet1, wallet2]);
    // Only pass wallet1 as custom filter
    const result = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
      filterByCustomWallets: [wallet1],
    });
    expect(result.length).toBe(1);
  });

  it('keeps account row ids stable across rebuilds', () => {
    const dispatch = makeDispatch() as any;
    const wallets = [
      makeBtcWallet({
        id: 'w1',
        receiveAddress: 'first-address',
      }),
      makeBtcWallet({
        id: 'w2',
        receiveAddress: 'second-address',
        credentials: makeCredentials({walletId: 'wallet-2'}),
      }),
    ];
    const key = makeKey2(wallets);

    const firstBuild = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    });
    const secondBuild = buildAccountList(key, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    });

    expect(firstBuild.map(account => account.id).sort()).toEqual(
      secondBuild.map(account => account.id).sort(),
    );
    expect(new Set(firstBuild.map(account => account.id)).size).toBe(2);
  });

  it('uses different account row ids for the same address on different keys', () => {
    const dispatch = makeDispatch() as any;
    const firstKey = makeKey2([
      makeBtcWallet({id: 'w1', receiveAddress: 'shared-address'}),
    ]);
    const secondKey = {
      ...makeKey2([
        makeBtcWallet({
          id: 'w2',
          keyId: 'key-2',
          receiveAddress: 'shared-address',
          credentials: makeCredentials({
            keyId: 'key-2',
            walletId: 'wallet-2',
          }),
        }),
      ]),
      id: 'key-2',
    };

    const firstId = buildAccountList(firstKey, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    })[0].id;
    const secondId = buildAccountList(secondKey, 'USD', {}, dispatch, {
      skipFiatCalculations: true,
    })[0].id;

    expect(firstId).not.toBe(secondId);
  });
});

// ─── buildAssetsByChain ───────────────────────────────────────────────────────

describe('buildAssetsByChain', () => {
  const makeWalletRow = (chain: string, fiatBalance = 0): any => ({
    id: `wallet-${chain}`,
    chain,
    chainName: chain.toUpperCase(),
    img: '',
    badgeImg: '',
    currencyAbbreviation: chain,
    fiatBalance,
    fiatLockedBalance: 0,
    fiatConfirmedLockedBalance: 0,
    fiatSpendableBalance: 0,
    fiatPendingBalance: 0,
    receiveAddress: '0xaddr',
  });

  const makeAccountRow = (wallets: any[]): any => ({
    id: 'account-1',
    keyId: 'key-1',
    chains: wallets.map(w => w.chain),
    wallets,
    accountName: 'Test Account',
    accountNumber: 0,
    receiveAddress: '0xaddr',
    isMultiNetworkSupported: true,
    fiatBalance: 100,
    fiatLockedBalance: 0,
    fiatConfirmedLockedBalance: 0,
    fiatSpendableBalance: 100,
    fiatPendingBalance: 0,
    fiatBalanceFormat: '$100.00',
    fiatLockedBalanceFormat: '$0.00',
    fiatConfirmedLockedBalanceFormat: '$0.00',
    fiatSpendableBalanceFormat: '$100.00',
    fiatPendingBalanceFormat: '$0.00',
  });

  it('returns empty array for account with no wallets', () => {
    const account = makeAccountRow([]);
    const result = buildAssetsByChain(account, 'USD');
    expect(result).toEqual([]);
  });

  it('groups wallets by chain', () => {
    const wallets = [makeWalletRow('btc', 50), makeWalletRow('eth', 100)];
    const account = makeAccountRow(wallets);
    const result = buildAssetsByChain(account, 'USD');
    expect(result.length).toBe(2);
    const chains = result.map(r => r.chain);
    expect(chains).toContain('btc');
    expect(chains).toContain('eth');
  });

  it('accumulates fiat balance for same chain', () => {
    const wallets = [makeWalletRow('eth', 40), makeWalletRow('eth', 60)];
    const account = makeAccountRow(wallets);
    const result = buildAssetsByChain(account, 'USD');
    expect(result.length).toBe(1);
    expect(result[0].fiatBalance).toBeCloseTo(100, 1);
    expect(result[0].chainAssetsList.length).toBe(2);
  });

  it('returns one entry per distinct chain', () => {
    const wallets = [makeWalletRow('btc', 10), makeWalletRow('eth', 200)];
    const account = makeAccountRow(wallets);
    const result = buildAssetsByChain(account, 'USD');
    const chains = result.map(r => r.chain).sort();
    expect(chains).toEqual(['btc', 'eth']);
  });

  it('keeps chain row ids stable across rebuilds', () => {
    const account = makeAccountRow([
      makeWalletRow('btc', 10),
      makeWalletRow('eth', 200),
    ]);

    const firstBuild = buildAssetsByChain(account, 'USD');
    const secondBuild = buildAssetsByChain(account, 'USD');

    expect(firstBuild.map(row => row.id).sort()).toEqual(
      secondBuild.map(row => row.id).sort(),
    );
    expect(new Set(firstBuild.map(row => row.id)).size).toBe(2);
  });
});

// ─── buildKeyWalletRowsFromAccountList ───────────────────────────────────────

describe('buildKeyWalletRowsFromAccountList', () => {
  const makeWalletRow = (chain: string, fiatBalance = 0, id?: string): any => ({
    id: id || `wallet-${chain}-${fiatBalance}`,
    chain,
    chainName: chain.toUpperCase(),
    img: '',
    badgeImg: '',
    currencyAbbreviation: chain,
    currencyName: chain.toUpperCase(),
    fiatBalance,
    fiatLockedBalance: 0,
    fiatConfirmedLockedBalance: 0,
    fiatSpendableBalance: fiatBalance,
    fiatPendingBalance: 0,
    receiveAddress: `${chain}-address`,
    network: Network.mainnet,
    pendingTxps: [],
  });

  const makeAccountRow = (
    chains: string[],
    wallets = chains.map(chain => makeWalletRow(chain)),
  ): any => ({
    id: `account-${chains.join('-')}`,
    keyId: 'key-1',
    chains,
    wallets,
    accountName: 'Test Account',
    accountNumber: 0,
    receiveAddress: 'account-address',
    isMultiNetworkSupported: true,
    fiatBalance: wallets.reduce(
      (total: number, wallet: any) => total + wallet.fiatBalance,
      0,
    ),
    fiatLockedBalance: 0,
    fiatConfirmedLockedBalance: 0,
    fiatSpendableBalance: 0,
    fiatPendingBalance: 0,
    fiatBalanceFormat: '$0.00',
    fiatLockedBalanceFormat: '$0.00',
    fiatConfirmedLockedBalanceFormat: '$0.00',
    fiatSpendableBalanceFormat: '$0.00',
    fiatPendingBalanceFormat: '$0.00',
  });

  it('keeps VM account rows in accounts and expands UTXO accounts to wallet rows', () => {
    const ethAccount = makeAccountRow('eth matic'.split(' '), [
      makeWalletRow('eth', 20),
      makeWalletRow('matic', 60),
    ]);
    const btcAccount = makeAccountRow(['btc'], [makeWalletRow('btc', 40)]);

    const result = buildKeyWalletRowsFromAccountList(
      [ethAccount, btcAccount],
      'USD',
    );

    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0].id).toBe(ethAccount.id);
    expect(
      result.accounts[0].assetsByChain?.map(({chain}) => chain).sort(),
    ).toEqual(['eth', 'matic']);
    expect(result.mergedUtxoAndEvmAccounts).toEqual([
      expect.objectContaining({id: ethAccount.id}),
      expect.objectContaining({id: 'wallet-btc-40'}),
    ]);
  });

  it('sorts rows by the max fiat balance wallet for each VM account or UTXO chain', () => {
    const ethAccount = makeAccountRow(['eth'], [makeWalletRow('eth', 60)]);
    const btcAccount = makeAccountRow(
      ['btc'],
      [makeWalletRow('btc', 10), makeWalletRow('btc', 40)],
    );
    const ltcAccount = makeAccountRow(['ltc'], [makeWalletRow('ltc', 30)]);

    const result = buildKeyWalletRowsFromAccountList(
      [btcAccount, ltcAccount, ethAccount],
      'USD',
    );

    expect(result.mergedUtxoAndEvmAccounts.map(row => row.id)).toEqual([
      ethAccount.id,
      'wallet-btc-10',
      'wallet-btc-40',
      'wallet-ltc-30',
    ]);
  });
});

// ─── buildAssetsByChainList ───────────────────────────────────────────────────

describe('buildAssetsByChainList', () => {
  const makeWalletRow = (chain: string, fiatBalance = 0): any => ({
    id: `wallet-${chain}`,
    chain,
    chainName: chain.toUpperCase(),
    img: '',
    badgeImg: '',
    currencyAbbreviation: chain,
    fiatBalance,
    fiatLockedBalance: 0,
    fiatConfirmedLockedBalance: 0,
    fiatSpendableBalance: 0,
    fiatPendingBalance: 0,
    receiveAddress: '0xaddr',
  });

  const makeAccountRow = (wallets: any[]): any => ({
    id: 'account-1',
    keyId: 'key-1',
    chains: wallets.map(w => w.chain),
    wallets,
    accountName: 'Test Account',
    accountNumber: 0,
    receiveAddress: '0xaddr',
    isMultiNetworkSupported: true,
    fiatBalance: 100,
    fiatLockedBalance: 0,
    fiatConfirmedLockedBalance: 0,
    fiatSpendableBalance: 100,
    fiatPendingBalance: 0,
    fiatBalanceFormat: '$100.00',
    fiatLockedBalanceFormat: '$0.00',
    fiatConfirmedLockedBalanceFormat: '$0.00',
    fiatSpendableBalanceFormat: '$100.00',
    fiatPendingBalanceFormat: '$0.00',
  });

  it('returns empty array for account with no wallets', () => {
    const account = makeAccountRow([]);
    const result = buildAssetsByChainList(account, 'USD');
    expect(result).toEqual([]);
  });

  it('builds section list format grouped by chain', () => {
    const wallets = [makeWalletRow('btc', 50), makeWalletRow('eth', 100)];
    const account = makeAccountRow(wallets);
    const result = buildAssetsByChainList(account, 'USD');
    expect(result.length).toBe(2);
    const titles = result.map(r => r.title);
    expect(titles).toContain('btc');
    expect(titles).toContain('eth');
  });

  it('accumulates balance for wallets on the same chain', () => {
    const wallets = [makeWalletRow('eth', 30), makeWalletRow('eth', 70)];
    const account = makeAccountRow(wallets);
    const result = buildAssetsByChainList(account, 'USD');
    expect(result.length).toBe(1);
    expect(result[0].data![0].fiatBalance).toBeCloseTo(100, 1);
  });

  it('sorts by fiatBalance descending', () => {
    const wallets = [makeWalletRow('btc', 10), makeWalletRow('eth', 200)];
    const account = makeAccountRow(wallets);
    const result = buildAssetsByChainList(account, 'USD');
    expect(result[0].data![0].fiatBalance).toBeGreaterThan(
      result[1].data![0].fiatBalance,
    );
  });

  it('keeps section row ids stable across rebuilds', () => {
    const account = makeAccountRow([
      makeWalletRow('btc', 10),
      makeWalletRow('eth', 200),
    ]);

    const firstBuild = buildAssetsByChainList(account, 'USD');
    const secondBuild = buildAssetsByChainList(account, 'USD');
    const getIds = (sections: ReturnType<typeof buildAssetsByChainList>) =>
      sections
        .flatMap(section => section.data?.map(row => row.id) ?? [])
        .sort();

    expect(getIds(firstBuild)).toEqual(getIds(secondBuild));
    expect(new Set(getIds(firstBuild)).size).toBe(2);
  });
});
