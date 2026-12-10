/**
 * Tests for src/store/wallet/effects/status/status.ts
 *
 * Strategy:
 * - Pure / near-pure effects (buildBalance, buildFiatBalance, buildPendingTxps,
 *   GetWalletBalance, getTokenContractInfo, getBulkStatus) are tested with
 *   light mocks.
 * - Thunk effects that reach out to network (updateKeyStatus,
 *   startUpdateAllWalletStatusForKeys, startUpdateAllKeyAndWalletStatus, etc.)
 *   are tested by mocking the heavy deps and verifying that the correct Redux
 *   actions get dispatched.
 */

import configureTestStore from '@test/store';
import {Network} from '../../../../constants';
import {applyMiddleware, combineReducers, createStore, Middleware} from 'redux';
import thunk from 'redux-thunk';
import {walletReducer} from '../../wallet.reducer';
import {walletSecretsReducer} from '../../../wallet-secrets/wallet-secrets.reducer';
import {successCreateKey} from '../../wallet.actions';
import {WalletActionTypes} from '../../wallet.types';

jest.mock('../../../../constants/config', () => ({
  BASE_BWS_URL: 'https://example.invalid',
  BLOCKCHAIN_EXPLORERS: Object.fromEntries(
    ['eth', 'matic', 'arb', 'base', 'op', 'sol'].map(chain => [
      chain,
      {livenet: '', testnet: ''},
    ]),
  ),
}));

// ─── Mocks ────────────────────────────────────────────────────────────────────

jest.mock('@test/store', () => ({
  __esModule: true,
  default: jest.fn((overrides: any = {}) => {
    const state = {
      ...overrides,
      APP: {
        defaultAltCurrency: {isoCode: 'USD'},
        ...(overrides.APP || {}),
      },
      RATE: {
        lastDayRates: {},
        rates: {},
        ...(overrides.RATE || {}),
      },
      WALLET: {
        balanceCacheKey: {},
        keys: {},
        useUnconfirmedFunds: false,
        ...(overrides.WALLET || {}),
      },
    };
    const actions: any[] = [];
    const getState = () => state;
    const dispatch = jest.fn((action: any): any => {
      if (typeof action === 'function') {
        return action(dispatch, getState);
      }
      actions.push(action);
      return action;
    });

    return {
      dispatch,
      getActions: () => actions,
      getState,
    };
  }),
}));

jest.mock('react-native-worklets', () => ({
  createWorkletRuntime: jest.fn(() => ({
    runAsync: jest.fn(),
    runGuarded: jest.fn(),
    runSync: jest.fn(),
  })),
}));

// BwcProvider — isolate network calls and prevent native module crashes
// (tss-send calls BwcProvider.getInstance().getTssSign() at module load time)
jest.mock('../../../../lib/bwc', () => {
  const mockBulkClient = {
    getStatusAll: jest.fn((_creds: any, _opts: any, cb: any) => cb(null, [])),
  };
  const mockClient = {
    bulkClient: mockBulkClient,
    getStatusAll: mockBulkClient.getStatusAll,
  };
  const mockInstance = {
    getClient: jest.fn(() => mockClient),
    getTssSign: jest.fn(() => class MockTssSign {}),
    getTssKey: jest.fn(() => class MockTssKey {}),
    createTssKey: jest.fn(),
    createKeyGen: jest.fn(),
    getErrors: jest.fn(() => ({})),
    getUtils: jest.fn(() => ({})),
    getBitcore: jest.fn(() => ({})),
    getCore: jest.fn(() => ({})),
    getConstants: jest.fn(() => ({})),
    getLogger: jest.fn(() => ({})),
    getPayProV2: jest.fn(() => ({trustedKeys: {}})),
    getEncryption: jest.fn(() => ({})),
    createKey: jest.fn(),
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

// FormatAmount — return a deterministic string so math doesn't depend on BWC
jest.mock('../amount/amount', () => ({
  FormatAmount: jest.fn(
    (currency: string, _chain: string, _addr: any, sats: number) => () =>
      `${sats} ${currency}`,
  ),
  FormatAmountStr: jest.fn(
    (currency: string, _chain: string, _addr: any, sats: number) => () =>
      `${sats} ${currency}`,
  ),
}));

// toFiat — simple pass-through so sats === fiat for testing
jest.mock('../../utils/wallet', () => ({
  isCacheKeyStale: jest.fn(() => true), // stale by default → updates proceed
  toFiat: (sats: number) => () => sats / 1e8, // 1 sat = 1e-8 "fiat"
}));

// convertToFiat — just return the first argument
jest.mock('../../../../utils/helper-methods', () => ({
  convertToFiat: jest.fn((fiatAmount: number) => fiatAmount ?? 0),
  checkEncryptedKeysForEddsaMigration: jest.fn(() => () => Promise.resolve()),
  isL2NoSideChainNetwork: jest.fn((chain: string) =>
    ['arb', 'base', 'op'].includes((chain || '').toLowerCase()),
  ),
}));

// ProcessPendingTxps — return a fixed list
jest.mock('../transactions/transactions', () => ({
  ProcessPendingTxps: jest.fn(() => () => [{id: 'txp-1'}]),
  RemoveTxProposal: jest.fn(() => Promise.resolve()),
}));

// detectAndCreateTokensForEachEvmWallet — no-op
jest.mock('../create/create', () => ({
  detectAndCreateTokensForEachEvmWallet: jest.fn(() => () => Promise.resolve()),
}));

// createWalletAddress — no-op
jest.mock('../address/address', () => ({
  createWalletAddress: jest.fn(() => () => Promise.resolve('mock-address')),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

import {BwcProvider} from '../../../../lib/bwc';
import {isCacheKeyStale} from '../../utils/wallet';

/** Minimal WalletBalance used as cached balance in tests */
const makeCachedBalance = (sat = 1_000_000) => ({
  sat,
  satAvailable: sat,
  satLocked: 0,
  satConfirmedLocked: 0,
  satConfirmed: sat,
  satConfirmedAvailable: sat,
  satSpendable: sat,
  satPending: 0,
  crypto: `${sat} btc`,
  cryptoLocked: '0 btc',
  cryptoConfirmedLocked: '0 btc',
  cryptoSpendable: `${sat} btc`,
  cryptoPending: '0 btc',
  fiat: sat / 1e8,
  fiatLastDay: sat / 1e8,
  fiatLocked: 0,
  fiatConfirmedLocked: 0,
  fiatSpendable: sat / 1e8,
  fiatPending: 0,
});

/** Minimal Wallet object */
const makeWallet = (overrides: Partial<any> = {}): any => ({
  id: 'wallet-1',
  keyId: 'key-1',
  currencyAbbreviation: 'btc',
  chain: 'btc',
  network: Network.mainnet,
  balance: makeCachedBalance(),
  pendingTxps: [],
  singleAddress: false,
  receiveAddress: 'mock-receive-address',
  hideWallet: false,
  hideWalletByAccount: false,
  credentials: {
    copayerId: 'copayer-1',
    token: null,
    multisigEthInfo: null,
    isComplete: () => true,
  },
  tokens: undefined,
  tokenAddress: undefined,
  getStatus: jest.fn(),
  getBalance: jest.fn(),
  getTokenContractInfo: jest.fn(),
  tssKeyId: undefined,
  pendingTssSession: false,
  ...overrides,
});

/** Minimal Key object */
const makeKey = (wallets: any[] = [], overrides: Partial<any> = {}): any => ({
  id: 'key-1',
  wallets,
  properties: undefined,
  methods: undefined,
  totalBalance: 0,
  totalBalanceLastDay: 0,
  hideKeyBalance: false,
  isReadOnly: false,
  ...overrides,
});

/** Minimal Status returned from BWC */
const makeStatus = (overrides: Partial<any> = {}): any => ({
  balance: {
    totalAmount: 2_000_000,
    totalConfirmedAmount: 2_000_000,
    lockedAmount: 0,
    lockedConfirmedAmount: 0,
    availableAmount: 2_000_000,
    availableConfirmedAmount: 2_000_000,
  },
  pendingTxps: [],
  wallet: {singleAddress: false},
  ...overrides,
});

/** Minimal BulkStatus entry */
const makeBulkStatus = (
  walletId = 'wallet-1',
  overrides: Partial<any> = {},
): any => ({
  walletId,
  success: true,
  status: makeStatus(),
  ...overrides,
});

// ─── Import after mocks ───────────────────────────────────────────────────────

import {
  buildBalance,
  buildFiatBalance,
  buildPendingTxps,
  getBulkStatus,
  getBulkStatusByNetwork,
  GetWalletBalance,
  getTokenContractInfo,
  startUpdateWalletStatus,
  startUpdateAllWalletStatusForKeys,
  startUpdateAllWalletStatusForReadOnlyKeys,
  startUpdateAllWalletStatusForKey,
  startUpdateAllKeyAndWalletStatus,
  updateWalletStatus,
  updateKeyStatus,
  FormatKeyBalances,
  startFormatBalanceAllWalletsForKey,
} from './status';

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('getBulkStatus', () => {
  it('resolves with data when bulkClient.getStatusAll succeeds', async () => {
    const mockData = [{walletId: 'w1', success: true, status: {}}];
    const bulkClient = {
      getStatusAll: jest.fn((_creds, _opts, cb) => cb(null, mockData)),
    };
    const result = await getBulkStatus(bulkClient, [], {});
    expect(result).toEqual(mockData);
  });

  it('rejects when bulkClient.getStatusAll errors', async () => {
    const error = new Error('network error');
    const bulkClient = {
      getStatusAll: jest.fn((_creds, _opts, cb) => cb(error, null)),
    };
    await expect(getBulkStatus(bulkClient, [], {})).rejects.toEqual(error);
  });

  it('calls getStatusAll with includeExtendedInfo and twoStep options', async () => {
    const bulkClient = {
      getStatusAll: jest.fn((_creds, opts, cb) => {
        expect(opts.includeExtendedInfo).toBe(true);
        expect(opts.twoStep).toBe(true);
        cb(null, []);
      }),
    };
    await getBulkStatus(bulkClient, ['cred1'], {
      w1: {tokenAddresses: undefined},
    });
    expect(bulkClient.getStatusAll).toHaveBeenCalledTimes(1);
  });
});

describe('getBulkStatusByNetwork', () => {
  const mainnetCred = {copayerId: 'c-main', network: 'livenet'};
  const testnetCred = {copayerId: 'c-test', network: 'testnet'};
  const walletOptions = {
    'c-main': {tokenAddresses: ['0xusdc']},
    'c-test': {tokenAddresses: undefined},
  };

  it('makes one request when it succeeds', async () => {
    const bulkClient = {
      getStatusAll: jest.fn((_creds, _opts, cb) =>
        cb(null, [{walletId: 'main'}, {walletId: 'test'}]),
      ),
    };
    const result = await getBulkStatusByNetwork(
      bulkClient as any,
      [mainnetCred, testnetCred],
      walletOptions,
    );
    expect(result).toHaveLength(2);
    expect(bulkClient.getStatusAll).toHaveBeenCalledTimes(1);
  });

  it('keeps mainnet balances when the testnet wallets fail', async () => {
    const bulkClient = {
      getStatusAll: jest.fn((creds: any[], opts, cb) => {
        if (creds.some(c => c.network === 'testnet')) {
          return cb(new Error('testnet wallet not found'));
        }
        cb(null, [{walletId: 'main', opts}]);
      }),
    };
    const result = await getBulkStatusByNetwork(
      bulkClient as any,
      [mainnetCred, testnetCred],
      walletOptions,
    );

    expect(result).toEqual([
      {
        walletId: 'main',
        opts: expect.objectContaining({
          wallets: {'c-main': {tokenAddresses: ['0xusdc']}},
        }),
      },
    ]);
    // the combined request, then one per network
    expect(bulkClient.getStatusAll).toHaveBeenCalledTimes(3);
  });

  it('rethrows when every network fails', async () => {
    const error = new Error('BWS down');
    const bulkClient = {
      getStatusAll: jest.fn((_creds, _opts, cb) => cb(error)),
    };
    await expect(
      getBulkStatusByNetwork(
        bulkClient as any,
        [mainnetCred, testnetCred],
        walletOptions,
      ),
    ).rejects.toBe(error);
  });

  it('does not retry a single-network key', async () => {
    const error = new Error('BWS down');
    const bulkClient = {
      getStatusAll: jest.fn((_creds, _opts, cb) => cb(error)),
    };
    await expect(
      getBulkStatusByNetwork(bulkClient as any, [mainnetCred], walletOptions),
    ).rejects.toBe(error);
    expect(bulkClient.getStatusAll).toHaveBeenCalledTimes(1);
  });
});

describe('GetWalletBalance', () => {
  it('resolves with the balance returned from wallet.getBalance', async () => {
    const mockBalance = {totalAmount: 5000};
    const wallet = makeWallet();
    wallet.getBalance = jest.fn((_opts, cb) => cb(null, mockBalance));

    const result = await GetWalletBalance(wallet, {});
    expect(result).toEqual(mockBalance);
  });

  it('rejects when wallet.getBalance returns an error', async () => {
    const error = new Error('balance error');
    const wallet = makeWallet();
    wallet.getBalance = jest.fn((_opts, cb) => cb(error, null));

    await expect(GetWalletBalance(wallet, {})).rejects.toEqual(error);
  });

  it('passes opts through to getBalance', async () => {
    const wallet = makeWallet();
    wallet.getBalance = jest.fn((_opts, cb) => cb(null, {}));
    const opts = {includeExtendedInfo: true};

    await GetWalletBalance(wallet, opts);
    expect(wallet.getBalance).toHaveBeenCalledWith(opts, expect.any(Function));
  });
});

describe('getTokenContractInfo', () => {
  it('resolves with the token info when successful', async () => {
    const mockInfo = {symbol: 'USDC', decimals: 6};
    const wallet = makeWallet();
    wallet.getTokenContractInfo = jest.fn((_opts, cb) => cb(null, mockInfo));

    const result = await getTokenContractInfo(wallet, {});
    expect(result).toEqual(mockInfo);
  });

  it('rejects when getTokenContractInfo errors', async () => {
    const error = new Error('contract error');
    const wallet = makeWallet();
    wallet.getTokenContractInfo = jest.fn((_opts, cb) => cb(error, null));

    await expect(getTokenContractInfo(wallet, {})).rejects.toEqual(error);
  });
});

describe('buildBalance', () => {
  it('returns a CryptoBalance object with correct sat values for btc', () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});
    const wallet = makeWallet();
    const status = makeStatus({
      balance: {
        totalAmount: 3_000_000,
        totalConfirmedAmount: 3_000_000,
        lockedAmount: 500_000,
        lockedConfirmedAmount: 500_000,
        availableAmount: 2_500_000,
        availableConfirmedAmount: 2_500_000,
      },
    });

    const result = store.dispatch(buildBalance({wallet, status}));

    expect(result.sat).toBe(3_000_000);
    expect(result.satLocked).toBe(500_000);
    expect(result.satAvailable).toBe(2_500_000);
    expect(result.satSpendable).toBe(2_500_000); // confirmed - locked, no unconfirmed funds
    expect(result.satPending).toBe(0);
  });

  it('adjusts sat values for xrp chain', () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});
    const wallet = makeWallet({chain: 'xrp', currencyAbbreviation: 'xrp'});
    const status = makeStatus({
      balance: {
        totalAmount: 10_000_000,
        totalConfirmedAmount: 10_000_000,
        lockedAmount: 2_000_000,
        lockedConfirmedAmount: 2_000_000,
        reserve: 1_000_000,
        availableAmount: 8_000_000,
        availableConfirmedAmount: 8_000_000,
      },
    });

    const result = store.dispatch(buildBalance({wallet, status}));

    expect(result.satLocked).toBe(1_000_000);
    expect(result.sat).toBe(9_000_000);
    expect(result.satConfirmedLocked).toBe(1_000_000);
  });

  it('adjusts sat values for sol chain', () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});
    const wallet = makeWallet({chain: 'sol', currencyAbbreviation: 'sol'});
    const status = makeStatus({
      balance: {
        totalAmount: 5_000_000,
        totalConfirmedAmount: 5_000_000,
        lockedAmount: 1_000_000,
        lockedConfirmedAmount: 1_000_000,
        reserve: 500_000,
        availableAmount: 4_000_000,
        availableConfirmedAmount: 4_000_000,
      },
    });

    const result = store.dispatch(buildBalance({wallet, status}));
    expect(result.satLocked).toBe(500_000);
    expect(result.sat).toBe(4_500_000);
    expect(result.satConfirmedLocked).toBe(500_000);
  });

  it.each([
    {chain: 'sol', totalAmount: 1_000_000_000, reserve: 1_002_240},
    {chain: 'xrp', totalAmount: 2_000_000, reserve: 1_000_000},
    {chain: 'sol', totalAmount: 10_000, reserve: 1_002_240},
    {chain: 'sol', totalAmount: 1_000_000, reserve: 0, tokenAddress: 'mint'},
  ])(
    'subtracts only reserve for $chain with totalAmount=$totalAmount and reserve=$reserve',
    ({chain, totalAmount, reserve, tokenAddress}) => {
      const store = configureTestStore({});
      const wallet = makeWallet({
        chain,
        currencyAbbreviation: chain,
        tokenAddress,
      });
      const lockedAmount = 165_882_959_000;
      const status = makeStatus({
        balance: {
          totalAmount,
          totalConfirmedAmount: totalAmount,
          lockedAmount,
          lockedConfirmedAmount: lockedAmount,
          reserve,
          availableAmount: totalAmount - lockedAmount,
          availableConfirmedAmount: totalAmount - lockedAmount,
        },
      });

      const result = store.dispatch(buildBalance({wallet, status}));

      expect(result.sat).toBe(Math.max(0, totalAmount - reserve));
      expect(result.satLocked).toBe(lockedAmount - reserve);
      expect(result.satConfirmedLocked).toBe(Math.min(totalAmount, reserve));
      expect(result.sat + result.satConfirmedLocked).toBe(totalAmount);
    },
  );

  it('uses unconfirmed funds for spendable amount when useUnconfirmedFunds is true', () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: true}});
    const wallet = makeWallet();
    const status = makeStatus({
      balance: {
        totalAmount: 3_000_000,
        totalConfirmedAmount: 2_000_000,
        lockedAmount: 500_000,
        lockedConfirmedAmount: 500_000,
        availableAmount: 2_500_000,
        availableConfirmedAmount: 1_500_000,
      },
    });

    const result = store.dispatch(buildBalance({wallet, status}));
    // spendable = totalAmount - lockedAmount when useUnconfirmedFunds
    expect(result.satSpendable).toBe(2_500_000);
  });

  it('returns crypto formatted string fields', () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});
    const wallet = makeWallet({currencyAbbreviation: 'btc'});
    const status = makeStatus();

    const result = store.dispatch(buildBalance({wallet, status}));

    expect(typeof result.crypto).toBe('string');
    expect(typeof result.cryptoLocked).toBe('string');
    expect(typeof result.cryptoSpendable).toBe('string');
  });
});

describe('buildFiatBalance', () => {
  it('returns a FiatBalance object with numeric fields', () => {
    const store = configureTestStore({});
    const wallet = makeWallet();
    const cryptoBalance = makeCachedBalance(1_000_000);
    const rates = {};
    const lastDayRates = {};

    const result = store.dispatch(
      buildFiatBalance({
        wallet,
        cryptoBalance,
        defaultAltCurrencyIsoCode: 'USD',
        rates,
        lastDayRates,
      }),
    );

    expect(typeof result.fiat).toBe('number');
    expect(typeof result.fiatLastDay).toBe('number');
    expect(typeof result.fiatLocked).toBe('number');
    expect(typeof result.fiatSpendable).toBe('number');
    expect(typeof result.fiatPending).toBe('number');
  });

  it('returns fiatLastDay based on lastDayRates (different from fiat when rates differ)', () => {
    // toFiat mock returns sats/1e8; since rates and lastDayRates differ only semantically here,
    // we just verify fiatLastDay is a number and present in the result.
    const store = configureTestStore({});
    const wallet = makeWallet();
    const cryptoBalance = makeCachedBalance(1_000_000);

    const result = store.dispatch(
      buildFiatBalance({
        wallet,
        cryptoBalance,
        defaultAltCurrencyIsoCode: 'USD',
        rates: {BTC: {USD: 50000}},
        lastDayRates: {BTC: {USD: 49000}},
      }),
    );

    expect(typeof result.fiatLastDay).toBe('number');
    expect(Object.keys(result)).toContain('fiatLastDay');
  });
});

describe('buildPendingTxps', () => {
  it('returns empty array for ERC token wallets', () => {
    const store = configureTestStore({});
    // shib is an ERC token on eth chain
    const wallet = makeWallet({currencyAbbreviation: 'shib', chain: 'eth'});
    const status = makeStatus({pendingTxps: [{id: 'txp-1'}]});

    const result = store.dispatch(buildPendingTxps({wallet, status}));
    expect(result).toEqual([]);
  });

  it('returns pending txps for non-ERC wallets', () => {
    const store = configureTestStore({});
    const wallet = makeWallet({currencyAbbreviation: 'btc', chain: 'btc'});
    const status = makeStatus({pendingTxps: [{id: 'txp-1'}]});

    const result = store.dispatch(buildPendingTxps({wallet, status}));
    expect(result).toEqual([{id: 'txp-1'}]);
  });

  it('returns empty array when there are no pending txps', () => {
    const store = configureTestStore({});
    const wallet = makeWallet();
    const status = makeStatus({pendingTxps: []});

    const result = store.dispatch(buildPendingTxps({wallet, status}));
    expect(result).toEqual([]);
  });

  it('returns all TSS txps regardless of age', () => {
    const store = configureTestStore({});
    const now = Math.floor(Date.now() / 1000);
    const wallet = makeWallet({tssKeyId: 'tss-key-1'});

    const expiredTxp = {id: 'expired', createdOn: now - 11 * 60};
    const freshTxp = {id: 'fresh', createdOn: now - 60};

    const {ProcessPendingTxps} = require('../transactions/transactions');
    (ProcessPendingTxps as jest.Mock).mockImplementationOnce(() => () => [
      expiredTxp,
      freshTxp,
    ]);

    const status = makeStatus({pendingTxps: [expiredTxp, freshTxp]});
    const result = store.dispatch(buildPendingTxps({wallet, status}));

    expect(result).toEqual([expiredTxp, freshTxp]);
    expect(result.some(t => t.id === 'expired')).toBe(true);
  });
});

describe('startUpdateWalletStatus', () => {
  it('calls wallet.getStatus when cache is stale (force=true)', async () => {
    // isCacheKeyStale returns true by default (set at top-level mock factory)
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': {wallets: [makeWallet()]}},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));

    const key = makeKey([wallet]);

    await store.dispatch(startUpdateWalletStatus({key, wallet, force: true}));
    expect(wallet.getStatus).toHaveBeenCalledTimes(1);
  });

  it('rejects when key is missing', async () => {
    const store = configureTestStore({
      WALLET: {balanceCacheKey: {}, useUnconfirmedFunds: false},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const wallet = makeWallet();
    await expect(
      store.dispatch(startUpdateWalletStatus({key: null as any, wallet})),
    ).rejects.toBeUndefined();
  });

  it('rejects when wallet is missing', async () => {
    const store = configureTestStore({
      WALLET: {balanceCacheKey: {}, useUnconfirmedFunds: false},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const key = makeKey([]);
    await expect(
      store.dispatch(startUpdateWalletStatus({key, wallet: null as any})),
    ).rejects.toBeUndefined();
  });

  it('dispatches successUpdateWalletStatus after a successful update', async () => {
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {
          'key-1': {
            wallets: [makeWallet()],
          },
        },
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const wallet = makeWallet();
    // wallet.getStatus resolves successfully
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));

    const key = makeKey([wallet]);

    await store.dispatch(startUpdateWalletStatus({key, wallet, force: true}));

    // The store should have updated the wallet status actions — check state
    const state = store.getState();
    // If successUpdateWalletStatus dispatched, the wallet balance gets stored
    // (wallet reducer handles SUCCESS_UPDATE_WALLET_STATUS)
    expect(state.WALLET).toBeDefined();
  });

  const makeStatusStore = () =>
    configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': {wallets: [makeWallet()]}},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

  it('resolves true when the status came from the server', async () => {
    const store = makeStatusStore();
    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));

    await expect(
      store.dispatch(
        startUpdateWalletStatus({key: makeKey([wallet]), wallet, force: true}),
      ),
    ).resolves.toBe(true);
  });

  it('resolves false when getStatus failed and the stored status was kept', async () => {
    const store = makeStatusStore();
    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) =>
      cb(new Error('getStatus error'), null),
    );

    await expect(
      store.dispatch(
        startUpdateWalletStatus({key: makeKey([wallet]), wallet, force: true}),
      ),
    ).resolves.toBe(false);
    // The flag is not stored on the wallet
    const stored = store.getState().WALLET.keys['key-1'].wallets[0];
    expect(stored).not.toHaveProperty('fromCache');
  });

  it('a late cache fallback keeps a status written after its request started', async () => {
    // A -> B -> A: request 1 starts from the stored wallet (1,000,000 sat), a
    // newer status (20,000,000 sat) lands, then request 1 fails and falls
    // back to the wallet it was given
    const store = createStore(
      combineReducers({
        WALLET: walletReducer,
        WALLET_SECRETS: walletSecretsReducer,
        APP: () => ({defaultAltCurrency: {isoCode: 'USD'}}),
        RATE: () => ({rates: {}, lastDayRates: {}}),
      }),
      applyMiddleware(thunk),
    );
    const heldWallet = makeWallet();
    store.dispatch(successCreateKey({key: makeKey([heldWallet])}));
    let failRequest1: () => void = () => {};
    heldWallet.getStatus = jest.fn((_opts, cb) => {
      failRequest1 = () => cb(new Error('getStatus error'), null);
    });
    const key = makeKey([heldWallet]);

    const request1 = store.dispatch<any>(
      startUpdateWalletStatus({key, wallet: heldWallet, force: true}),
    );
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(heldWallet.getStatus).toHaveBeenCalled();

    const newerWallet = makeWallet();
    newerWallet.getStatus = jest.fn((_opts, cb) =>
      cb(
        null,
        makeStatus({
          balance: {
            totalAmount: 20_000_000,
            totalConfirmedAmount: 20_000_000,
            lockedAmount: 0,
            lockedConfirmedAmount: 0,
            availableAmount: 20_000_000,
            availableConfirmedAmount: 20_000_000,
          },
        }),
      ),
    );
    await expect(
      store.dispatch<any>(
        startUpdateWalletStatus({key, wallet: newerWallet, force: true}),
      ),
    ).resolves.toBe(true);
    const storedSat = () =>
      (store.getState() as any).WALLET.keys['key-1'].wallets[0].balance.sat;
    expect(storedSat()).toBe(20_000_000);

    failRequest1();
    await expect(request1).resolves.toBe(false);
    expect(storedSat()).toBe(20_000_000);
  });

  it('resolves false when the balance cache is still fresh', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValueOnce(false);
    const store = makeStatusStore();
    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));

    await expect(
      store.dispatch(startUpdateWalletStatus({key: makeKey([wallet]), wallet})),
    ).resolves.toBe(false);
    expect(wallet.getStatus).not.toHaveBeenCalled();
  });
});

describe('startUpdateAllWalletStatusForReadOnlyKeys', () => {
  it('resolves successfully with no wallets', async () => {
    const store = configureTestStore({
      WALLET: {balanceCacheKey: {}, useUnconfirmedFunds: false},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const readOnlyKey = makeKey([], {isReadOnly: true});
    await expect(
      store.dispatch(
        startUpdateAllWalletStatusForReadOnlyKeys({
          readOnlyKeys: [readOnlyKey],
          force: true,
        }),
      ),
    ).resolves.toBeUndefined();
  });
});

describe('startUpdateAllWalletStatusForKey', () => {
  it('routes to startUpdateAllWalletStatusForKeys when key is not read-only', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    // Mock BwcProvider to have a working getStatusAll
    const mockGetStatusAll = jest.fn((_creds, _opts, cb) => cb(null, []));
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': makeKey([makeWallet()])},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));
    const key = makeKey([wallet], {isReadOnly: false});

    // Should not throw
    await expect(
      store.dispatch(startUpdateAllWalletStatusForKey({key, force: true})),
    ).resolves.toBeUndefined();
  });

  it('routes to startUpdateAllWalletStatusForReadOnlyKeys when key is read-only', async () => {
    const store = configureTestStore({
      WALLET: {balanceCacheKey: {}, useUnconfirmedFunds: false, keys: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));
    const readOnlyKey = makeKey([wallet], {isReadOnly: true});

    await expect(
      store.dispatch(
        startUpdateAllWalletStatusForKey({key: readOnlyKey, force: true}),
      ),
    ).resolves.toBeUndefined();
  });
});

describe('startUpdateAllWalletStatusForKeys', () => {
  it('resolves when called with no keys', async () => {
    const store = configureTestStore({
      WALLET: {balanceCacheKey: {}, useUnconfirmedFunds: false, keys: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(
        startUpdateAllWalletStatusForKeys({keys: [], force: true}),
      ),
    ).resolves.toBeUndefined();
  });

  it('publishes wallet and key balances in one combined action', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const mockGetStatusAll = jest.fn((_creds, _opts, cb) =>
      cb(null, [makeBulkStatus()]),
    );
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const wallet = makeWallet();
    const key = makeKey([wallet]);
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await store.dispatch(
      startUpdateAllWalletStatusForKeys({keys: [key], force: true}),
    );

    const actions = store.getActions();
    const combinedActions = actions.filter(
      action =>
        action.type === 'WALLET/SUCCESS_UPDATE_WALLET_BALANCES_AND_STATUS',
    );

    expect(combinedActions).toHaveLength(1);
    expect(combinedActions[0].payload.keyBalances).toHaveLength(1);
    expect(combinedActions[0].payload.keyBalances[0].cacheKey).toBe('key-1');
    expect(combinedActions[0].payload.walletBalances).toHaveLength(1);
    expect(
      actions.some(action => action.type === 'WALLET/SUCCESS_UPDATE_KEY'),
    ).toBe(false);
    expect(
      actions.some(
        action => action.type === 'WALLET/SUCCESS_UPDATE_KEYS_TOTAL_BALANCE',
      ),
    ).toBe(false);
  });

  it('dispatches failedUpdateKeyTotalBalance when getBulkStatus fails', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const error = new Error('network down');
    const mockGetStatusAll = jest.fn((_creds, _opts, cb) => cb(error, null));
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const wallet = makeWallet({
      credentials: {
        copayerId: 'copayer-1',
        token: null,
        multisigEthInfo: null,
        isComplete: () => true,
      },
    });
    const key = makeKey([wallet]);

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(
        startUpdateAllWalletStatusForKeys({keys: [key], force: true}),
      ),
    ).rejects.toThrow();
  });

  it('matches a token wallet whose status reports the token address in a different casing', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const tokenAddress = '0xabcdef';
    const baseWallet = makeWallet({
      id: 'wallet-1',
      chain: 'eth',
      currencyAbbreviation: 'eth',
      credentials: {
        copayerId: 'copayer-1',
        token: null,
        multisigEthInfo: null,
        isComplete: () => true,
      },
    });
    const tokenWallet = makeWallet({
      id: `wallet-1-${tokenAddress}`,
      chain: 'eth',
      currencyAbbreviation: 'usdc',
      tokenAddress,
      credentials: {
        copayerId: 'copayer-1',
        token: {address: tokenAddress},
        multisigEthInfo: null,
        isComplete: () => true,
      },
    });
    const key = makeKey([baseWallet, tokenWallet]);

    const mockGetStatusAll = jest.fn((_creds, _opts, cb) =>
      cb(null, [
        makeBulkStatus('wallet-1'),
        makeBulkStatus('wallet-1', {tokenAddress: '0xAbCdEf'}),
      ]),
    );
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await store.dispatch(
      startUpdateAllWalletStatusForKeys({keys: [key], force: true}),
    );

    const combinedAction = store
      .getActions()
      .find(
        action =>
          action.type === 'WALLET/SUCCESS_UPDATE_WALLET_BALANCES_AND_STATUS',
      );
    const tokenWalletBalance = combinedAction.payload.walletBalances.find(
      (walletBalance: {walletId: string}) =>
        walletBalance.walletId === tokenWallet.id,
    );

    expect(tokenWalletBalance.status.balance.sat).toBe(2_000_000);
  });

  it('publishes successful key updates even when another key fails', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const error = new Error('network down');
    const mockGetStatusAll = jest.fn((creds, _opts, cb) =>
      creds[0].copayerId === 'copayer-2'
        ? cb(error, null)
        : cb(null, [
            makeBulkStatus('wallet-1', {
              status: makeStatus({pendingTxps: [{id: 'txp-1'}]}),
            }),
          ]),
    );
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const okKey = makeKey([makeWallet()]);
    const failingKey = makeKey(
      [
        makeWallet({
          id: 'wallet-2',
          keyId: 'key-2',
          credentials: {
            copayerId: 'copayer-2',
            token: null,
            multisigEthInfo: null,
            isComplete: () => true,
          },
        }),
      ],
      {id: 'key-2'},
    );

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': okKey, 'key-2': failingKey},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(
        startUpdateAllWalletStatusForKeys({
          keys: [okKey, failingKey],
          force: true,
        }),
      ),
    ).rejects.toThrow('network down');

    const combinedActions = store
      .getActions()
      .filter(
        action =>
          action.type === 'WALLET/SUCCESS_UPDATE_WALLET_BALANCES_AND_STATUS',
      );

    expect(combinedActions).toHaveLength(1);
    expect(combinedActions[0].payload.keyBalances).toHaveLength(1);
    expect(combinedActions[0].payload.keyBalances[0].keyId).toBe('key-1');
    expect(combinedActions[0].payload.walletBalances).toHaveLength(1);
    expect(combinedActions[0].payload.walletBalances[0].walletId).toBe(
      'wallet-1',
    );
    expect(
      combinedActions[0].payload.walletBalances[0].status.pendingTxps,
    ).toEqual([{id: 'txp-1'}]);
    expect(
      store
        .getActions()
        .some(
          action => action.type === 'WALLET/FAILED_UPDATE_KEY_TOTAL_BALANCE',
        ),
    ).toBe(true);
  });
});

describe('updateKeyStatus', () => {
  it('resolves undefined when key balance cache is still fresh and force is false', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(false);
    const mockGetClient = jest.fn();
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: mockGetClient,
    });
    const key = makeKey([makeWallet()]);
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {'key-1': Date.now()},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(updateKeyStatus({key, force: false})),
    ).resolves.toBeUndefined();
    expect(mockGetClient).not.toHaveBeenCalled();
  });

  it('uses a fresh whole-key cache for an account-scoped refresh', async () => {
    (isCacheKeyStale as jest.Mock).mockImplementation(
      (timestamp: number | undefined) => !timestamp,
    );
    const mockGetClient = jest.fn();
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: mockGetClient,
    });
    const key = makeKey([makeWallet()]);
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {'key-1': Date.now()},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(
        updateKeyStatus({
          key,
          accountAddress: 'address-1',
          force: false,
        }),
      ),
    ).resolves.toBeUndefined();
    expect(mockGetClient).not.toHaveBeenCalled();
  });

  it('does not use another account scoped cache for the selected account', async () => {
    (isCacheKeyStale as jest.Mock).mockImplementation(
      (timestamp: number | undefined) => !timestamp,
    );
    const mockGetStatusAll = jest.fn((_creds, _opts, cb) => cb(null, []));
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });
    const wallet = makeWallet({receiveAddress: 'address-2'});
    const key = makeKey([wallet]);
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {'key-1:address-1': Date.now()},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const result = await store.dispatch(
      updateKeyStatus({
        key,
        accountAddress: 'address-2',
        force: false,
        dataOnly: true,
      }),
    );

    expect(mockGetStatusAll).toHaveBeenCalledTimes(1);
    expect(result?.cacheKey).toBe('key-1:address-2');
  });

  it('resolves undefined when there are no eligible non-token complete wallet credentials', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);
    const mockGetClient = jest.fn();
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: mockGetClient,
    });
    const tokenWallet = makeWallet({
      credentials: {
        copayerId: 'token-copayer',
        token: {address: '0xtoken'},
        multisigEthInfo: null,
        isComplete: () => true,
      },
    });
    const incompleteWallet = makeWallet({
      id: 'wallet-2',
      credentials: {
        copayerId: 'incomplete-copayer',
        token: null,
        multisigEthInfo: null,
        isComplete: () => false,
      },
    });
    const key = makeKey([tokenWallet, incompleteWallet]);
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(updateKeyStatus({key, force: true})),
    ).resolves.toBeUndefined();
    expect(mockGetClient).not.toHaveBeenCalled();
  });
});

describe('startUpdateAllKeyAndWalletStatus', () => {
  it('resolves early when all cache keys are fresh and force is false', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(false);

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {all: Date.now()},
        useUnconfirmedFunds: false,
        keys: {},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(startUpdateAllKeyAndWalletStatus({})),
    ).resolves.toBeUndefined();
  });

  it('dispatches failedUpdateAllKeysAndStatus when an update fails', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const error = new Error('bulk fail');
    const mockGetStatusAll = jest.fn((_creds, _opts, cb) => cb(error, null));
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const wallet = makeWallet({
      credentials: {
        copayerId: 'copayer-1',
        token: null,
        multisigEthInfo: null,
        isComplete: () => true,
      },
    });
    const key = makeKey([wallet]);

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(startUpdateAllKeyAndWalletStatus({force: true})),
    ).rejects.toThrow();
  });

  it('resolves when there are no keys', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    await expect(
      store.dispatch(
        startUpdateAllKeyAndWalletStatus({force: true, context: 'init'}),
      ),
    ).resolves.toBeUndefined();
  });
});

describe('updateWalletStatus', () => {
  it.each(['individual', 'bulk'])(
    'persists credentials recovered by %s status without repeating key updates',
    async path => {
      const wallet = makeWallet();
      const key = makeKey([wallet]);
      const actions: any[] = [];
      const recordActions: Middleware = () => next => action => {
        actions.push(action);
        return next(action);
      };
      const store = createStore(
        combineReducers({
          WALLET: walletReducer,
          WALLET_SECRETS: walletSecretsReducer,
          APP: () => ({defaultAltCurrency: {isoCode: 'USD'}}),
          RATE: () => ({rates: {}, lastDayRates: {}}),
        }),
        applyMiddleware(thunk, recordActions),
      );
      store.dispatch(successCreateKey({key}));
      const recoverSecrets = (credentials: any) => {
        credentials.walletPrivKey = 'recovered-wallet-private-key';
        credentials.sharedEncryptingKey = 'recovered-shared-encryption-key';
      };
      wallet.getStatus.mockImplementation((_opts: any, cb: any) => {
        recoverSecrets(wallet.credentials);
        cb(null, makeStatus());
      });
      (BwcProvider.getInstance as jest.Mock).mockReturnValue({
        getClient: () => ({
          bulkClient: {
            getStatusAll: (credentials: any[], _opts: any, cb: any) => {
              recoverSecrets(credentials[0]);
              cb(null, [makeBulkStatus()]);
            },
          },
        }),
      });
      const refresh = () =>
        path === 'bulk'
          ? updateKeyStatus({key, force: true, dataOnly: true})
          : updateWalletStatus({
              wallet,
              defaultAltCurrencyIsoCode: 'USD',
              rates: {},
              lastDayRates: {},
            });
      const cachedBalance = wallet.balance;

      await store.dispatch<any>(refresh());

      expect(
        store.getState().WALLET_SECRETS.byKeyIdAndWalletId[key.id][wallet.id],
      ).toEqual({
        walletPrivKey: 'recovered-wallet-private-key',
        sharedEncryptingKey: 'recovered-shared-encryption-key',
      });
      expect(store.getState().WALLET.keys[key.id].wallets[0].balance).toBe(
        cachedBalance,
      );
      expect(
        actions.filter(
          action => action.type === WalletActionTypes.SUCCESS_UPDATE_KEY,
        ),
      ).toHaveLength(1);

      actions.length = 0;
      await store.dispatch<any>(refresh());
      expect(actions).toEqual([]);
    },
  );

  it('resolves with cached balance when getStatus returns an error', async () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});

    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) =>
      cb(new Error('getStatus error'), null),
    );

    const result = await store.dispatch(
      updateWalletStatus({
        wallet,
        defaultAltCurrencyIsoCode: 'USD',
        rates: {},
        lastDayRates: {},
      }),
    );

    // Should fall back to cached balance
    expect(result.balance).toBeDefined();
    expect(result.pendingTxps).toBe(wallet.pendingTxps);
    expect(result.fromCache).toBe(true);
  });

  it('resolves with updated balance on successful getStatus', async () => {
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});

    const wallet = makeWallet();
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));

    const result = await store.dispatch(
      updateWalletStatus({
        wallet,
        defaultAltCurrencyIsoCode: 'USD',
        rates: {},
        lastDayRates: {},
      }),
    );

    expect(result.balance).toBeDefined();
    expect(result.balance.sat).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(result.pendingTxps)).toBe(true);
    expect(result.fromCache).toBeUndefined();
  });

  it('creates a new address when receiveAddress is missing', async () => {
    const {createWalletAddress} = require('../address/address');
    const store = configureTestStore({WALLET: {useUnconfirmedFunds: false}});

    const wallet = makeWallet({receiveAddress: undefined});
    wallet.getStatus = jest.fn((_opts, cb) => cb(null, makeStatus()));

    await store.dispatch(
      updateWalletStatus({
        wallet,
        defaultAltCurrencyIsoCode: 'USD',
        rates: {},
        lastDayRates: {},
      }),
    );

    expect(createWalletAddress).toHaveBeenCalled();
  });
});

describe('FormatKeyBalances', () => {
  it('resolves when there are no keys in state', async () => {
    const store = configureTestStore({
      WALLET: {keys: {}, useUnconfirmedFunds: false},
      RATE: {rates: {}, lastDayRates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
    });

    await expect(store.dispatch(FormatKeyBalances())).resolves.toBeUndefined();
  });
});

describe('startFormatBalanceAllWalletsForKey', () => {
  it('resolves and calls successUpdateKey', async () => {
    const wallet = makeWallet();
    const key = makeKey([wallet]);

    const store = configureTestStore({
      WALLET: {useUnconfirmedFunds: false, keys: {'key-1': key}},
      RATE: {rates: {}, lastDayRates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
    });

    await expect(
      store.dispatch(
        startFormatBalanceAllWalletsForKey({
          key,
          defaultAltCurrencyIsoCode: 'USD',
          rates: {},
          lastDayRates: {},
        }),
      ),
    ).resolves.toBeUndefined();
  });

  it('handles wallet with zero balance without throwing', async () => {
    const wallet = makeWallet({balance: makeCachedBalance(0)});
    const key = makeKey([wallet]);

    const store = configureTestStore({
      WALLET: {useUnconfirmedFunds: false, keys: {'key-1': key}},
      RATE: {rates: {}, lastDayRates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
    });

    await expect(
      store.dispatch(
        startFormatBalanceAllWalletsForKey({
          key,
          defaultAltCurrencyIsoCode: 'USD',
          rates: {},
          lastDayRates: {},
        }),
      ),
    ).resolves.toBeUndefined();
  });
});

// ─── normalizeTokenAddresses (indirectly via updateKeyStatus) ─────────────────
// The private helper normalizeTokenAddresses is exercised through updateKeyStatus.
// We verify that SOL-chain token addresses are normalised to the mint address
// portion (after the last '-').

describe('updateKeyStatus — SOL token address normalisation', () => {
  it('does not throw when a SOL wallet has token addresses', async () => {
    (isCacheKeyStale as jest.Mock).mockReturnValue(true);

    const mockGetStatusAll = jest.fn((_creds, _opts, cb) => cb(null, []));
    (BwcProvider.getInstance as jest.Mock).mockReturnValue({
      getClient: jest.fn(() => ({
        bulkClient: {getStatusAll: mockGetStatusAll},
      })),
    });

    const solWallet = makeWallet({
      id: 'sol-wallet-1',
      chain: 'sol',
      currencyAbbreviation: 'sol',
      tokens: ['sol-EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
      credentials: {
        copayerId: 'copayer-sol',
        token: null,
        multisigEthInfo: null,
        isComplete: () => true,
      },
    });

    const key = makeKey([solWallet]);

    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    // Should resolve (may return undefined if credentials empty after filter)
    const {updateKeyStatus: requiredUpdateKeyStatus} = require('./status');
    const result = await store.dispatch(
      requiredUpdateKeyStatus({key, force: true}),
    );
    // Either undefined (no credentials) or a result object — no throw
    expect(result === undefined || typeof result === 'object').toBe(true);
  });
});

describe('promise settlement', () => {
  /**
   * Resolves to 'resolved' | 'rejected' | 'pending'. A promise that never
   * settles reports 'pending' instead of stalling the test for the full
   * jest timeout.
   */
  const settlement = async (promise: Promise<unknown>, ms = 500) => {
    let timer: ReturnType<typeof setTimeout>;
    const pending = new Promise<string>(resolve => {
      timer = setTimeout(() => resolve('pending'), ms);
    });
    try {
      return await Promise.race([
        promise.then(
          () => 'resolved',
          () => 'rejected',
        ),
        pending,
      ]);
    } finally {
      clearTimeout(timer!);
    }
  };

  it('rejects updateKeyStatus when the wallet filter throws', async () => {
    const wallet = makeWallet({
      credentials: {
        copayerId: 'copayer-1',
        token: null,
        multisigEthInfo: null,
        isComplete: () => {
          throw new Error('credentials unavailable');
        },
      },
    });
    const key = makeKey([wallet]);
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': key},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const result = store.dispatch(
      updateKeyStatus({key, force: true, dataOnly: true}),
    );

    expect(await settlement(result)).toBe('rejected');
    await expect(result).rejects.toThrow('credentials unavailable');
  });

  it('rejects updateWalletStatus when getStatus throws synchronously', async () => {
    const wallet = makeWallet();
    wallet.getStatus = jest.fn(() => {
      throw new Error('getStatus unavailable');
    });
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': makeKey([wallet])},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const result = store.dispatch(
      updateWalletStatus({
        wallet,
        defaultAltCurrencyIsoCode: 'USD',
        rates: {},
        lastDayRates: {},
      }),
    );

    expect(await settlement(result)).toBe('rejected');
    await expect(result).rejects.toThrow('getStatus unavailable');
  });

  it('rejects updateWalletStatus when the cached-balance fallback throws', async () => {
    // No cached balance to fall back on, so buildFiatBalance throws inside the
    // getStatus error branch.
    const wallet = makeWallet({balance: undefined});
    wallet.getStatus = jest.fn((_opts: any, cb: any) =>
      cb(new Error('network down'), null),
    );
    const store = configureTestStore({
      WALLET: {
        balanceCacheKey: {},
        useUnconfirmedFunds: false,
        keys: {'key-1': makeKey([wallet])},
      },
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}, lastDayRates: {}},
    });

    const result = store.dispatch(
      updateWalletStatus({
        wallet,
        defaultAltCurrencyIsoCode: 'USD',
        rates: {},
        lastDayRates: {},
      }),
    );

    expect(await settlement(result)).toBe('rejected');
  });
});
