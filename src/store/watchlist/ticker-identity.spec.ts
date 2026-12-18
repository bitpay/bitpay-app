import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import {
  buildCoinCatalog,
  findWatchlistRow,
  selectorKey,
  watchlistCoin,
} from './coins';

const a = {chain: 'eth', tokenAddress: '0xaaa'};
const b = {chain: 'eth', tokenAddress: '0xbbb'};
const c = {chain: 'matic', tokenAddress: '0xccc'};
const token = (address: string, name: string, symbol = 'UNI') => ({
  name,
  symbol,
  address,
  decimals: 18,
  logoURI: 'same.png',
});
const data = {
  tokenOptionsByAddress: {
    '0xccc_m': token(c.tokenAddress, 'Polygon UNI', 'UNI-M'),
    '0xaaa_e': token(a.tokenAddress, 'Uniswap'),
    '0xbbb_e': token(b.tokenAddress, 'UNICORN'),
  },
  tokenDataByAddress: {},
};
const market = (marketId?: string) => ({
  marketId,
  marketCapUsd: null,
  isStableCoin: false,
});
const metadata = {
  [selectorKey(a)]: market('uniswap'),
  [selectorKey(b)]: market('unicorn-token'),
  [selectorKey(c)]: market('uniswap'),
};

it('groups by market across chains while keeping the selected contract as the permanent row ID', () => {
  const catalog = buildCoinCatalog([], data, metadata);
  expect(catalog.coins).toHaveLength(2);
  const chosen = catalog.fromSelector(c)!;
  expect(chosen.id).toBe('token:matic:0xccc');
  expect(chosen.selector).toEqual(c);
  expect(catalog.coins.map(x => x.selector)).toEqual([a, b]);
  expect(findWatchlistRow(catalog, [chosen], a)).toBeUndefined();
  expect(findWatchlistRow(catalog, [chosen], c)).toBe(chosen);
  expect(findWatchlistRow(catalog, [chosen], b)).toBeUndefined();
  expect(
    catalog.match({...c, currencyAbbreviation: 'uni-m'})?.selector,
  ).toEqual(c);
  expect(watchlistCoin(catalog.coins[0])).not.toHaveProperty('marketId');
});

it('keeps same-ticker contracts separate for membership and on deep links', () => {
  const catalog = buildCoinCatalog([], data, metadata);
  const uni = catalog.fromSelector(a)!;
  expect(catalog.fromSelector(b)).toMatchObject({
    id: selectorKey(b),
    name: 'UNICORN',
    selector: b,
  });
  expect(findWatchlistRow(catalog, [uni], b)).toBeUndefined();
  expect(
    findWatchlistRow(catalog, [uni], {chain: 'ETH', tokenAddress: '0xAAA'}),
  ).toBe(uni);
  expect(
    catalog.resolveAsset({chain: 'eth', currencyAbbreviation: 'uni'}),
  ).toBeUndefined();
});

it.each([undefined, '', '   ', null, 12])(
  'never groups by identical name, ticker or logo with marketId %p',
  marketId => {
    const identical = {
      ...data,
      tokenOptionsByAddress: {
        '0xaaa_e': token(a.tokenAddress, 'Same'),
        '0xbbb_e': token(b.tokenAddress, 'Same'),
      },
    };
    const catalog = buildCoinCatalog([], identical, {
      [selectorKey(a)]: market(marketId as string),
      [selectorKey(b)]: market(marketId as string),
    });
    expect(catalog.coins.map(x => x.id)).toEqual([
      selectorKey(a),
      selectorKey(b),
    ]);
    expect(
      findWatchlistRow(catalog, [catalog.fromSelector(a)!], b),
    ).toBeUndefined();
  },
);

it('does not merge a listed USDC with a different market into the built-in USDC', () => {
  const catalog = buildCoinCatalog(
    SupportedCurrencyOptions,
    {
      ...data,
      tokenOptionsByAddress: {
        '0xaaa_e': token(a.tokenAddress, 'Unrelated', 'USDC'),
      },
    },
    {[selectorKey(a)]: market('unrelated')},
  );
  const original = catalog.fromSelector({coin: 'usdc'})!;
  expect(catalog.fromSelector(a)?.id).toEqual(selectorKey(a));
  expect(findWatchlistRow(catalog, [original], a)).toBeUndefined();
  expect(
    findWatchlistRow(catalog, [original], {
      ...a,
      currencyAbbreviation: 'usdc',
      network: 'testnet',
    }),
  ).toBeUndefined();
});

it('matches exact addresses across ticker changes and rejects ineligible networks', () => {
  const previous = buildCoinCatalog([], data, metadata).fromSelector(a)!;
  const renamed = buildCoinCatalog([], {
    ...data,
    tokenOptionsByAddress: {'0xaaa_e': token(a.tokenAddress, 'New', 'NEW')},
  });
  expect(findWatchlistRow(renamed, [previous], a)).toBe(previous);
  expect(
    findWatchlistRow(renamed, [previous], {
      ...a,
      currencyAbbreviation: 'NEW',
      network: 'testnet',
    }),
  ).toBeUndefined();
});
