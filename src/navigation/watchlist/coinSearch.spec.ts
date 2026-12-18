import {indexWatchlistCoins, searchWatchlistCoins} from './coinSearch';
import {buildCoinCatalog} from '../../store/watchlist/coins';
import {
  orderByMarketCap,
  type AssetMetadata,
} from '../../store/watchlist/asset-metadata';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';

const token = (symbol: string, address: string, name = symbol) => ({
  name,
  symbol,
  address,
  decimals: 18,
  logoURI: name + '.png',
});
const market = (marketCapUsd: number | null, isStableCoin = false) => ({
  marketCapUsd,
  isStableCoin,
});
const assets: AssetMetadata = {
  'native:btc': market(100),
  'token:eth:0xabc': {...market(80), marketId: 'meta'},
  'token:matic:0xabc': market(200, true),
  'token:matic:0xdef': {...market(80), marketId: 'meta'},
  'token:sol:MintAb': market(50),
  'token:sol:Mintab': market(null),
  'token:eth:0xunknown': market(5000),
};
const catalog = buildCoinCatalog(
  SupportedCurrencyOptions,
  {
    tokenOptionsByAddress: {
      '0xabc_e': token('MET', '0xABC', 'Meta Coin'),
      '0xdef_m': token('MET', '0xDEF', 'Meta Coin'),
      '0xabc_m': token('MET', '0xABC', 'Another'),
      '0xfee_e': token('XUSDT', '0xFEE', 'Wrapped USDT'),
      MintAb_sol: token('SO', 'MintAb'),
      Mintab_sol: token('SO2', 'Mintab'),
      '0xabc_unknown': token('UNSUPPORTED', '0xABC'),
    },
    tokenDataByAddress: {},
  },
  assets,
);
const coins = orderByMarketCap(catalog.coins, assets);
const rows = indexWatchlistCoins(catalog, []);
const find = (name: string) => coins.find(coin => coin.name === name)!;

it('orders the verified catalog using exact selectors and keeps unmapped and unpriced coins', () => {
  expect(coins.slice(0, 3).map(c => c.symbol)).toEqual(['BTC', 'MET', 'SO']);
  expect(coins[1].selector).toEqual({chain: 'eth', tokenAddress: '0xabc'});
  expect(coins.filter(c => c.name === 'Meta Coin')).toHaveLength(1);
  expect(coins).toHaveLength(catalog.coins.length);
  expect(find('UNSUPPORTED')).toBeUndefined();
  expect(coins.indexOf(find('SO2'))).toBeLessThan(
    coins.indexOf(find('Another')),
  );
  expect(coins.indexOf(find('Another'))).toBeLessThan(
    coins.indexOf(find('USD Coin')),
  );
  expect(catalog.coins.map(c => c.displayKey)).not.toEqual(
    coins.map(c => c.displayKey),
  );
});

it('retains verified assets and puts known stablecoins last without BWS metadata', () => {
  const fallback = orderByMarketCap(catalog.coins);
  expect(fallback).toHaveLength(catalog.coins.length);
  expect(fallback.indexOf(find('USD Coin'))).toBeGreaterThan(
    fallback.indexOf(find('Meta Coin')),
  );
  expect(fallback.indexOf(find('Tether USD'))).toBeGreaterThan(
    fallback.indexOf(find('Wrapped USDT')),
  );
  expect(fallback[0].symbol).toEqual('BTC');
});

it('hides watched assets in browse and includes them in case- and whitespace-insensitive search', () => {
  const watched = indexWatchlistCoins(catalog, [
    catalog.fromSelector({chain: 'matic', tokenAddress: '0xdef'})!,
    catalog.fromSelector({coin: 'btc'})!,
  ]);
  const browse = searchWatchlistCoins(watched, '  ');
  expect(browse.map(({coin}) => coin.name)).toContain('Another');
  expect(
    browse.some(({coin}) => ['Meta Coin', 'Bitcoin'].includes(coin.name)),
  ).toBe(false);
  expect(searchWatchlistCoins(watched, 'mETa cOIn')).toEqual([
    expect.objectContaining({coin: find('Meta Coin'), watched: true}),
  ]);
  expect(searchWatchlistCoins(watched, 'btc')[0].watched).toBe(true);
  expect(searchWatchlistCoins(rows, 'no-such-coin')).toEqual([]);
  expect(searchWatchlistCoins(rows, 'euroc')[0].coin.id).toBe(
    'token:eth:0x1abaea1f7c830bd89acc67ec4af516284b1bc33c',
  );
  expect(searchWatchlistCoins(rows, 'matic')[0].coin.id).toBe('coin:pol');
  expect(
    searchWatchlistCoins(rows, 'usdt').map(row => row.coin.symbol),
  ).toEqual(expect.arrayContaining(['USDT', 'XUSDT']));
});

it('reuses rows across reordered or equivalent contracts and updates them when markets change', () => {
  const btc = catalog.fromSelector({coin: 'btc'})!;
  const eth = catalog.fromSelector({chain: 'eth', tokenAddress: '0xabc'})!;
  const polygon = catalog.fromSelector({
    chain: 'matic',
    tokenAddress: '0xdef',
  })!;
  const other = catalog.fromSelector({chain: 'matic', tokenAddress: '0xabc'})!;
  const before = indexWatchlistCoins(catalog, [btc, eth]);
  expect(indexWatchlistCoins(catalog, [polygon, {...btc}])).toBe(before);
  expect(indexWatchlistCoins(catalog, [eth, btc, polygon])).toBe(before);
  const changed = indexWatchlistCoins(catalog, [btc, other]);
  expect(changed).not.toBe(before);
  expect(searchWatchlistCoins(changed, 'another')[0].watched).toBe(true);
  expect(searchWatchlistCoins(changed, 'meta coin')[0].watched).toBe(false);
  expect(indexWatchlistCoins(catalog, [])).toBe(rows);
});

it('reserves the first 20 visible browse rows and keeps the rest in market order', () => {
  const tokens = Array.from({length: 26}, (_, i) => token('CAT' + i, '0x' + i));
  const metadata: AssetMetadata = Object.fromEntries(
    tokens.map(({address}, i) => [
      'token:eth:' + address,
      {
        ...market(i === 25 ? 1000 : 100 - i, i === 25),
        isRehypothecated: [0, 20, 24].includes(i),
      },
    ]),
  );
  const listed = buildCoinCatalog(
    [],
    {
      tokenOptionsByAddress: Object.fromEntries(
        tokens.map(t => [t.address + '_e', t]),
      ),
      tokenDataByAddress: {},
    },
    metadata,
  );
  const ordered = orderByMarketCap(listed.coins, metadata);
  const entries = indexWatchlistCoins(listed, [ordered[1]]);
  const browse = searchWatchlistCoins(entries, '  ', metadata);
  expect(browse.slice(0, 20).map(row => row.coin)).toEqual([
    ...ordered.slice(2, 20),
    ordered[21],
    ordered[22],
  ]);
  expect(browse.slice(20).map(row => row.coin.symbol)).toEqual([
    'CAT0',
    'CAT20',
    'CAT23',
    'CAT24',
    'CAT25',
  ]);
  expect(searchWatchlistCoins(entries, 'cat', metadata)).toEqual(entries);
  expect(searchWatchlistCoins(entries, '', metadata)).toEqual(browse);
});

it('makes every result beyond the old browse and search limits available to FlatList', () => {
  const tokens = Array.from({length: 130}, (_, i) =>
    token('AAA' + i, '0x' + i),
  );
  const listed = buildCoinCatalog([], {
    tokenOptionsByAddress: Object.fromEntries(
      tokens.map(t => [t.address + '_e', t]),
    ),
    tokenDataByAddress: {},
  });
  const entries = indexWatchlistCoins(listed, []);
  expect(searchWatchlistCoins(entries, '')).toHaveLength(130);
  expect(searchWatchlistCoins(entries, 'aaa')).toHaveLength(130);
  expect(searchWatchlistCoins(entries, 'aaa129')[0].coin.symbol).toBe('AAA129');
});
