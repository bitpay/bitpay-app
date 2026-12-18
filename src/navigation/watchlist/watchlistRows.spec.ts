import {
  buildWatchlistRows,
  watchlistImage,
  watchlistAsset,
} from './watchlistRows';
import {getCurrencyAbbreviation} from '../../utils/helper-methods';
import {buildCoinCatalog} from '../../store/watchlist/coins';
import {
  initialWatchlistState,
  resetLegacyWatchlistState,
} from '../../store/watchlist/watchlist.reducer';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import {
  getFiatRateSeriesCacheKey,
  type FiatRateSeriesCache,
  type Rates,
} from '../../store/rate/rate.models';
import {TOKEN_PRICE_REFERENCE_MAX_AGE_MS} from '../../store/wallet/effects/rates/tokenPriceGuard';
const rate = (value: number, ts = Date.now()) => [
  {code: 'USD', rate: value, name: 'US Dollar', ts, fetchedOn: ts},
];
const previousRate = (value: number) => rate(value, Date.now() - 86400000);

it('renders the Home row when only Bitcoin’s ID and selector survived persistence', () => {
  const {items} = resetLegacyWatchlistState({
    ...initialWatchlistState,
    items: [{id: 'coin:btc', selector: {coin: 'btc'}}],
  });
  const rows = buildWatchlistRows(items, {}, {}, 'USD', {});
  expect(rows[0]).toMatchObject({
    id: 'coin:btc',
    currencyName: 'Bitcoin',
    currencyAbbreviation: 'BTC',
    img: watchlistImage(initialWatchlistState.items[0]),
  });
});

it.each([undefined, null, 42, 'bad', {uri: 42}])(
  'falls back to an empty image if a runtime row has invalid image data %p',
  image => {
    expect(watchlistImage({image} as any)).toBe('');
  },
);

it('preserves the app’s built-in price and change calculation', () => {
  const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenOptionsByAddress: {},
    tokenDataByAddress: {},
  });
  const rows = buildWatchlistRows(
    [catalog.fromSelector({coin: 'btc'})!],
    {btc: rate(104.5)},
    {btc: previousRate(100)},
    'USD',
    {},
  );
  expect(rows[0]).toMatchObject({
    currentPrice: 104.5,
    average: 4.5,
    currencyName: 'Bitcoin',
  });
});

describe('exact-asset built-in row prices', () => {
  const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenOptionsByAddress: {},
    tokenDataByAddress: {},
  });
  const usdc = catalog.fromSelector({coin: 'usdc'})!;
  const eth = catalog.fromSelector({coin: 'eth'})!;
  const polygon = SupportedCurrencyOptions.find(
    option =>
      option.currencyAbbreviation === 'usdc.e' && option.chain === 'matic',
  )!;
  const solana = SupportedCurrencyOptions.find(
    option => option.currencyAbbreviation === 'usdc' && option.chain === 'sol',
  )!;
  const assetKey = (asset: ReturnType<typeof watchlistAsset>) =>
    getCurrencyAbbreviation(
      asset.tokenAddress || asset.currencyAbbreviation,
      asset.chain,
    );

  it.each([true, false])(
    'prices restored Polygon USDC.e independently of the Ethereum contract (Polygon price present: %s)',
    hasPrice => {
      const coin = catalog.fromSelector({
        chain: 'matic',
        tokenAddress: polygon.tokenAddress!,
      })!;
      const ethereum = assetKey(watchlistAsset(usdc));
      const poly = assetKey(watchlistAsset(coin));
      const [row] = buildWatchlistRows(
        [coin],
        {[ethereum]: rate(1.2), ...(hasPrice ? {[poly]: rate(0.9)} : {})},
        {[ethereum]: previousRate(1), [poly]: previousRate(1)},
        'USD',
        {},
      );
      expect(row.currentPrice).toBe(hasPrice ? 0.9 : undefined);
      expect(row.average).toBe(hasPrice ? -10 : undefined);
    },
  );

  it.each([usdc, eth])('uses the exact market for $symbol', coin => {
    const key = assetKey(watchlistAsset(coin));
    const [row] = buildWatchlistRows(
      [coin],
      {[key]: rate(4)},
      {[key]: previousRate(2)},
      'USD',
      {},
    );
    expect(row).toMatchObject({currentPrice: 4, average: 100});
  });

  it.each([
    [
      'same address on a different chain',
      usdc,
      {...watchlistAsset(usdc), chain: 'matic'},
      false,
    ],
    [
      'EVM address case',
      usdc,
      {
        ...watchlistAsset(usdc),
        tokenAddress: watchlistAsset(usdc).tokenAddress!.toUpperCase(),
      },
      true,
    ],
    [
      'same Solana address case',
      catalog.fromSelector({chain: 'sol', tokenAddress: solana.tokenAddress!})!,
      {...solana},
      true,
    ],
    [
      'different Solana address case',
      catalog.fromSelector({chain: 'sol', tokenAddress: solana.tokenAddress!})!,
      {...solana, tokenAddress: solana.tokenAddress!.toLowerCase()},
      false,
    ],
    [
      'token versus main coin',
      eth,
      {...watchlistAsset(eth), tokenAddress: '0xlookalike'},
      false,
    ],
    [
      'ETH on Base uses the canonical native ETH quote',
      eth,
      {...watchlistAsset(eth), chain: 'base'},
      true,
    ],
    [
      'unrelated native assets',
      eth,
      {currencyAbbreviation: 'btc', chain: 'btc'},
      false,
    ],
    [
      'main coin versus token',
      usdc,
      {...watchlistAsset(usdc), tokenAddress: undefined},
      false,
    ],
  ] as const)('matches exact identity: %s', (_, coin, candidate, matches) => {
    const key = assetKey(candidate);
    const [row] = buildWatchlistRows(
      [coin],
      {[key]: rate(4)},
      {[key]: previousRate(2)},
      'USD',
      {},
    );
    expect(row.currentPrice).toBe(matches ? 4 : undefined);
    expect(row.average).toBe(matches ? 100 : undefined);
  });

  it.each([true, false])(
    'does not invent a missing half of a quote (current: %s)',
    current => {
      const key = assetKey(watchlistAsset(usdc));
      const [row] = buildWatchlistRows(
        [usdc],
        current ? {[key]: rate(4)} : {},
        current ? {} : {[key]: previousRate(2)},
        'USD',
        {},
      );
      expect(row.currentPrice).toBe(current ? 4 : undefined);
      expect(row.average).toBeUndefined();
    },
  );
});
it('keeps stablecoins, and listed unheld tokens with their own images and missing-price placeholders', () => {
  const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xabc_e': {
        name: 'Listed token',
        symbol: 'LIST',
        address: '0xabc',
        decimals: 18,
        logoURI: 'https://example.test/list.png',
      },
    },
  });
  const coin = catalog.fromSelector({chain: 'eth', tokenAddress: '0xabc'})!;
  const rows = buildWatchlistRows(
    [catalog.fromSelector({coin: 'usdc'})!, coin],
    {},
    {},
    'USD',
    {},
  );
  expect(rows).toHaveLength(2);
  expect(rows[1]).toMatchObject({
    currencyName: 'Listed token',
    currencyAbbreviation: 'LIST',
    tokenAddress: '0xabc',
    img: 'https://example.test/list.png',
  });
  expect(rows[1].currentPrice).toBeUndefined();
  expect(rows[1].average).toBeUndefined();
  expect(watchlistImage(coin)).toBe('https://example.test/list.png');
});

describe('watchlist chart-price fallback', () => {
  const now = Date.UTC(2026, 11, 16, 19, 45);
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const recent = now - 3 * 60 * 1000;
  const ape = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenOptionsByAddress: {},
    tokenDataByAddress: {},
  }).fromSelector({coin: 'ape'})!;
  const token = {
    id: 'coin:sample',
    name: 'Sample',
    symbol: 'SAMPLE',
    image: {uri: ''},
    selector: {chain: 'eth', tokenAddress: '0xAbC'},
  };
  const series = (start: number, end: number) => ({
    fetchedOn: now,
    points: [
      {ts: dayAgo, rate: start},
      {ts: recent, rate: end},
    ],
  });
  const row = (
    history: FiatRateSeriesCache,
    rates: Rates = {},
    previous: Rates = {},
  ) => buildWatchlistRows([token], rates, previous, 'USD', history)[0];
  const key = getFiatRateSeriesCacheKey('USD', 'sample', '1D', token.selector);
  const spot = (value: number, ts = now) => ({
    [getCurrencyAbbreviation('0xAbC', 'eth')]: [
      {code: 'USD', rate: value, name: 'US Dollar', ts, fetchedOn: ts},
    ],
  });

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
  });
  afterEach(() => jest.restoreAllMocks());

  it('prices built-in and listed tokens without wallet quotes in the requested fiat currency', () => {
    const cache = {
      [getFiatRateSeriesCacheKey('EUR', 'ape', '1D', watchlistAsset(ape))]:
        series(4, 5),
      'EUR:sample:1D:eth:0xabc': series(8, 6),
      [key]: series(20, 30),
    };
    const rows = buildWatchlistRows([ape, token], {}, {}, 'EUR', cache);
    expect(rows[0]).toMatchObject({currentPrice: 5, average: 25});
    expect(rows[1]).toMatchObject({currentPrice: 6, average: -25});
  });

  it('keeps live values and uses the live price when only the 24h change is missing', () => {
    const cache = {[key]: series(4, 5)};
    expect(row(cache, spot(6), spot(8, dayAgo))).toMatchObject({
      currentPrice: 6,
      average: -25,
    });
    expect(row(cache, spot(6))).toMatchObject({currentPrice: 6, average: 50});
  });

  it('shows a price without inventing a change from a single point or short history', () => {
    const latest = {ts: recent, rate: 5};
    for (const points of [[latest], [{ts: now - 3600000, rate: 4}, latest]]) {
      const result = row({[key]: {fetchedOn: now, points}});
      expect(result.currentPrice).toBe(5);
      expect(result.average).toBeUndefined();
    }
    expect(row({[key]: series(5, 5)}).average).toBe(0);
  });

  it('ignores stale or invalid quotes even when the history was just fetched', () => {
    for (const last of [
      {ts: now - TOKEN_PRICE_REFERENCE_MAX_AGE_MS - 1, rate: 9},
      {ts: now + 60000, rate: 9},
      {ts: recent, rate: 0},
      {ts: recent, rate: NaN},
      {ts: recent, rate: Infinity},
    ]) {
      const result = row({
        [key]: {fetchedOn: now, points: [{ts: dayAgo, rate: 4}, last]},
      });
      expect(result.currentPrice).toBeUndefined();
      expect(result.average).toBeUndefined();
    }
  });

  it('allows one missed sample at the boundaries and rounds the change like other watchlist rows', () => {
    const points = [
      {ts: dayAgo + 5 * 60 * 1000, rate: 3},
      {ts: now - TOKEN_PRICE_REFERENCE_MAX_AGE_MS, rate: 4},
    ];
    expect(row({[key]: {fetchedOn: now, points}})).toMatchObject({
      currentPrice: 4,
      average: 33.33,
    });
  });

  it('never borrows rates from another contract, chain, fiat currency or ticker-only entry', () => {
    const result = row({
      'USD:sample:1D:eth:0xdef': series(1, 2),
      'USD:sample:1D:base:0xabc': series(1, 3),
      'EUR:sample:1D:eth:0xabc': series(1, 4),
      'USD:sample:1D': series(1, 5),
    });
    expect(result.currentPrice).toBeUndefined();
    expect(result.average).toBeUndefined();
  });

  it('keeps case-sensitive Solana mints separate', () => {
    const sol = {...token, selector: {chain: 'sol', tokenAddress: 'MintAb'}};
    const [result] = buildWatchlistRows([sol], {}, {}, 'USD', {
      'USD:sample:1D:sol:MintAb': series(2, 3),
      'USD:sample:1D:sol:mintab': series(1, 4),
    });
    expect(result).toMatchObject({currentPrice: 3, average: 50});
  });
});

it('prices the chosen exact token even when another contract shares its ticker', () => {
  const row = {
    id: 'coin:shared',
    name: 'Token A',
    symbol: 'SHARED',
    image: {uri: 'a.png'},
    selector: {chain: 'matic', tokenAddress: '0xb'},
  };
  const rows = buildWatchlistRows(
    [row],
    {
      [getCurrencyAbbreviation('0xb', 'matic')]: rate(4),
      [getCurrencyAbbreviation('0xa', 'matic')]: rate(99),
    },
    {[getCurrencyAbbreviation('0xb', 'matic')]: previousRate(2)},
    'USD',
    {},
  );
  expect(rows[0]).toMatchObject({
    tokenAddress: '0xb',
    chain: 'matic',
    currentPrice: 4,
    average: 100,
  });
});

it('opens the EURC row asset with the application abbreviation euroc', () => {
  const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenDataByAddress: {},
    tokenOptionsByAddress: {},
  });
  const row = catalog.fromSelector({coin: 'eurc'})!;
  expect(watchlistAsset(row, catalog)).toMatchObject({
    currencyAbbreviation: 'euroc',
    chain: 'eth',
    tokenAddress:
      row.selector && 'tokenAddress' in row.selector
        ? row.selector.tokenAddress
        : undefined,
  });
});
