import {
  flattenGlobalSelectData,
  preloadCustomGlobalSelectList,
  resolveCustomGlobalSelectList,
  shouldShowGlobalSelectEmptyState,
} from './GlobalSelect';
import {syncTestnetWalletsVisibility} from '../../../store/wallet/utils/testnet';

describe('flattenGlobalSelectData', () => {
  it('preserves key/account order with stable semantic row ids', () => {
    const rows = flattenGlobalSelectData([
      {
        key: 'key-1',
        keyName: 'Primary',
        accounts: [{id: 'account-1'}, {id: 'account-2'}],
      } as any,
    ]);

    expect(rows).toEqual([
      {
        __row: 'keyHeader',
        id: 'header-key-1',
        keyName: 'Primary',
      },
      {
        __row: 'account',
        id: 'account-key-1-account-1',
        account: {id: 'account-1'},
        keyId: 'key-1',
      },
      {
        __row: 'account',
        id: 'account-key-1-account-2',
        account: {id: 'account-2'},
        keyId: 'key-1',
      },
    ]);
  });

  it('does not reinterpret stale account-asset search results as currencies', () => {
    const currency = {
      id: 'btc',
      currencyAbbreviation: 'btc',
    };
    const staleAccountAssetResult = {
      id: 'asset-sol',
      chain: 'sol',
      chainAssetsList: [],
    };

    expect(
      flattenGlobalSelectData([
        staleAccountAssetResult as any,
        currency as any,
      ]),
    ).toEqual([
      {
        __row: 'currency',
        id: 'currency-btc',
        item: currency,
      },
    ]);
  });
});

describe('custom modal list preloading', () => {
  const btc = {
    currencyAbbreviation: 'btc',
    chain: 'btc',
    name: 'Bitcoin',
    logoUri: 'btc.svg',
  } as any;
  const makeWallet = (overrides: Record<string, unknown> = {}) =>
    ({
      id: 'wallet-1',
      keyId: 'key-1',
      currencyAbbreviation: 'btc',
      chain: 'btc',
      network: 'livenet',
      receiveAddress: 'btc-address',
      balance: {sat: 100},
      isComplete: () => true,
      ...overrides,
    } as any);

  it('reuses a warm list while its currencies and wallets are unchanged', () => {
    const wallet = makeWallet();
    const first = resolveCustomGlobalSelectList({
      customToSelectCurrencies: [btc],
      wallets: [wallet],
    });
    const second = resolveCustomGlobalSelectList({
      customToSelectCurrencies: [btc],
      wallets: [wallet],
      previous: first,
    });

    expect(second).toBe(first);
    expect(second.data).toHaveLength(1);
    expect(second.data[0].availableWallets).toEqual([wallet]);
  });

  it('excludes same-ticker wallets for a different contract in the manual picker', () => {
    const asset = {
      currencyAbbreviation: 'usdc',
      chain: 'sol',
      tokenAddress: 'Mint',
    };
    const expected = makeWallet(asset);
    const other = makeWallet({...asset, id: 'other', tokenAddress: 'mint'});
    const list = resolveCustomGlobalSelectList({
      customToSelectCurrencies: [{...asset, name: 'USD Coin'}],
      wallets: [other, expected],
    });
    expect(list.data[0].availableWallets).toEqual([expected]);
  });

  it('invalidates the warm list when a displayed balance changes', () => {
    const first = resolveCustomGlobalSelectList({
      customToSelectCurrencies: [btc],
      wallets: [makeWallet()],
    });
    const second = resolveCustomGlobalSelectList({
      customToSelectCurrencies: [btc],
      wallets: [makeWallet({balance: {sat: 200}})],
      previous: first,
    });

    expect(second).not.toBe(first);
    expect(second.signature).not.toBe(first.signature);
  });

  it('preloads only visible livenet wallets for the Swap To modal', () => {
    const visibleWallet = makeWallet();
    const preloaded = preloadCustomGlobalSelectList({
      keys: {
        'key-1': {
          wallets: [
            visibleWallet,
            makeWallet({id: 'hidden-wallet', hideWallet: true}),
            makeWallet({id: 'testnet-wallet', network: 'testnet'}),
          ],
        },
      } as any,
      customToSelectCurrencies: [btc],
    });

    expect(preloaded.data[0].availableWallets).toEqual([visibleWallet]);
  });

  const setTestnetMode = (showTestnetWallets: boolean) =>
    syncTestnetWalletsVisibility({
      APP: {network: 'livenet'},
      WALLET: {keys: {}, showTestnetWallets},
    } as any);

  afterEach(() => setTestnetMode(false));

  it('leaves testnet wallets out while testnet mode is off', () => {
    setTestnetMode(false);
    const visibleWallet = makeWallet();
    const preloaded = preloadCustomGlobalSelectList({
      keys: {
        'key-1': {
          wallets: [
            visibleWallet,
            makeWallet({id: 'testnet-wallet', network: 'testnet'}),
          ],
        },
      } as any,
      customToSelectCurrencies: [btc],
      livenetOnly: false,
    });

    expect(preloaded.data[0].availableWallets).toEqual([visibleWallet]);
  });

  it('includes visible testnet wallets when the modal allows them', () => {
    setTestnetMode(true);
    const visibleWallet = makeWallet();
    const testnetWallet = makeWallet({
      id: 'testnet-wallet',
      network: 'testnet',
    });
    const preloaded = preloadCustomGlobalSelectList({
      keys: {
        'key-1': {
          wallets: [
            visibleWallet,
            testnetWallet,
            makeWallet({id: 'hidden-wallet', hideWallet: true}),
          ],
        },
      } as any,
      customToSelectCurrencies: [btc],
      livenetOnly: false,
    });

    expect(preloaded.data[0].availableWallets).toEqual([
      visibleWallet,
      testnetWallet,
    ]);
  });
});

describe('custom modal rendering readiness', () => {
  it('does not expose the empty state before content is ready', () => {
    expect(
      shouldShowGlobalSelectEmptyState({
        isContentReady: false,
        currenciesSupportedCount: 0,
        customCurrenciesSupportedCount: 0,
      }),
    ).toBe(false);
    expect(
      shouldShowGlobalSelectEmptyState({
        isContentReady: true,
        currenciesSupportedCount: 0,
        customCurrenciesSupportedCount: 0,
      }),
    ).toBe(true);
  });
});
