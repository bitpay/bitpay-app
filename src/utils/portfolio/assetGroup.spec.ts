import {daiWallets, daiMarkets} from '@test/portfolioTokens';
import {buildAccountList} from '../../store/wallet/utils/wallet';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import {buildCoinCatalog, selectorKey} from '../../store/watchlist/coins';
import {
  buildAllocationDataFromWalletRows,
  toAllocationWallet,
} from './allocation';
import {
  buildAssetPreviewRowItemsFromWallets,
  buildWalletIdsByAssetGroupKey,
  getWalletsMatchingExchangeRateAsset,
} from './assets';
import {buildAssetRowMetricsFromAnalysis} from '../../portfolio/ui/selectors/buildAssetRowsFromAnalysis';
import type {Wallet} from '../../store/wallet/wallet.models';

const wallets = ['eth', 'sol'].map((chain, i) => {
  const currency = SupportedCurrencyOptions.find(
    c => c.currencyAbbreviation === 'usdc' && c.chain === chain,
  )!;
  return {
    id: chain,
    chain,
    network: 'livenet',
    currencyAbbreviation: 'usdc',
    tokenAddress: currency.tokenAddress!,
    balance: {fiat: (i + 1) * 10, sat: (i + 1) * 10000000},
  } as Wallet;
});
const makeKey = (ids: string[]) =>
  buildCoinCatalog(
    [],
    {tokenOptionsByAddress: {}, tokenDataByAddress: {}},
    Object.fromEntries(
      wallets.map((wallet, i) => [
        selectorKey({chain: wallet.chain, tokenAddress: wallet.tokenAddress!}),
        {marketId: ids[i], marketCapUsd: 1, isStableCoin: true},
      ]),
    ),
  ).groupKey;

it.each([
  {
    scenario: 'offline built-ins',
    marketKey: undefined,
    expected: [['eth', 'sol']],
  },
  {
    scenario: 'one validated market',
    marketKey: makeKey(['usd-coin', 'usd-coin']),
    expected: [['eth', 'sol']],
  },
  {
    scenario: 'distinct markets sharing a ticker',
    marketKey: makeKey(['usd-coin', 'other']),
    expected: [['sol'], ['eth']],
  },
])(
  'keeps preview, allocation, history and chart groups consistent for $scenario',
  ({marketKey, expected}) => {
    const allocation = buildAllocationDataFromWalletRows(
      wallets.map(toAllocationWallet),
      'USD',
      {marketKey},
    );
    const keys = allocation.rows.map(row => row.key);
    const rows = buildAssetPreviewRowItemsFromWallets({
      wallets,
      marketKey,
      orderedAssetKeys: keys,
      quoteCurrency: 'USD',
    });
    const ids = buildWalletIdsByAssetGroupKey(wallets, marketKey);
    expect(rows.map(row => row.key)).toEqual(keys);
    expect(rows.map(row => ids[row.key])).toEqual(expected);
    expect(rows.map(row => row.fiatAmount)).toEqual(
      expected.length === 1 ? ['$30'] : ['$20', '$10'],
    );
    for (const [index, row] of rows.entries()) {
      expect(
        getWalletsMatchingExchangeRateAsset({
          ...row,
          wallets,
          confirmedMarketKey: marketKey,
        }).map(w => w.id),
      ).toEqual(expected[index]);
    }
    const metrics = buildAssetRowMetricsFromAnalysis({
      storedWallets: wallets.map(w => ({
        walletId: w.id,
        credentials: {},
        addedAt: 0,
        summary: {
          network: 'livenet',
          chain: w.chain,
          currencyAbbreviation: 'usdc',
          tokenAddress: w.tokenAddress,
          walletId: w.id,
          walletName: w.id,
          unitDecimals: 6,
          balanceAtomic: String(w.balance.sat),
          balanceFormatted: '',
        },
      })),
      gainLossMode: '1D',
      marketKey,
    });
    expect(metrics.map(metric => metric.key).sort()).toEqual([...keys].sort());
  },
);

it('keeps an unrelated namesake separate without a trusted mapping and preserves Solana case', () => {
  const mint = wallets[1].tokenAddress!;
  const other = {
    ...wallets[1],
    id: 'different',
    tokenAddress: mint.slice(0, -1) + mint.slice(-1).toUpperCase(),
  } as Wallet;
  const all = [...wallets, other];
  const rows = buildAssetPreviewRowItemsFromWallets({
    wallets: all,
    quoteCurrency: 'USD',
  });
  expect(rows).toHaveLength(2);
  expect(
    getWalletsMatchingExchangeRateAsset({...other, wallets: all}).map(
      w => w.id,
    ),
  ).toEqual(['different']);
});

it('adds quantities in the same market at their respective network precision', () => {
  const metrics = buildAssetRowMetricsFromAnalysis({
    storedWallets: wallets.map((w, index) => ({
      walletId: w.id,
      credentials: {},
      addedAt: 0,
      summary: {
        network: 'livenet',
        chain: w.chain,
        currencyAbbreviation: 'usdc',
        tokenAddress: w.tokenAddress,
        walletId: w.id,
        walletName: w.id,
        balanceFormatted: '',
        unitDecimals: index ? 8 : 6,
        balanceAtomic: index ? '2000000000' : '10000000',
      },
    })),
    marketKey: makeKey(['usd-coin', 'usd-coin']),
    gainLossMode: '1D',
  });
  expect(metrics).toHaveLength(1);
  expect(metrics[0].cryptoAmount).toBe('30');
});

it('keeps distinct DAI markets separate after formatting the account wallets', () => {
  const marketKey = buildCoinCatalog(
    [],
    {tokenOptionsByAddress: {}, tokenDataByAddress: {}},
    daiMarkets,
  ).groupKey;
  const [account] = buildAccountList(
    {id: 'key', backupComplete: true, wallets: daiWallets} as any,
    'USD',
    {},
    jest.fn(() => 1e-18) as any,
    {filterByHideWallet: true},
  );
  const home = buildAllocationDataFromWalletRows(
    daiWallets.map(toAllocationWallet),
    'USD',
    {marketKey},
  );
  const accountRows = buildAllocationDataFromWalletRows(
    account.wallets,
    'USD',
    {marketKey},
  );
  expect(accountRows.totalFiat).toBe(30);
  expect(accountRows.rows).toEqual(home.rows);
  expect(accountRows.rows.map(row => row.key)).toEqual([
    'market:polygon-pos-bridged-dai-polygon-pos',
    'market:dai',
  ]);
});
