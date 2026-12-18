import {
  coinSymbol,
  contractLabel,
  selectorKey,
  type CoinCatalog,
} from '../../store/watchlist/coins';
import {
  orderByMarketCap,
  type AssetMetadata,
} from '../../store/watchlist/asset-metadata';
import type {WatchlistCoin} from '../../store/watchlist/watchlist.models';

const BROWSE_PRIORITY_COUNT = 20;

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, '');

const labelFor = (coin: WatchlistCoin, ambiguous: boolean) => {
  const detail = ambiguous && contractLabel(coin);
  return detail ? coin.symbol + ' · ' + detail : coin.symbol;
};

const buildIndex = (catalog: CoinCatalog) => {
  const coins = orderByMarketCap(catalog.coins, catalog.metadata);
  const symbols = new Set<string>();
  const ambiguous = new Set<string>();
  for (const {symbol} of coins) {
    if (symbols.has(symbol)) ambiguous.add(symbol);
    symbols.add(symbol);
  }
  return coins.map(coin => ({
    coin,
    watched: false,
    label: labelFor(coin, ambiguous.has(coin.symbol)),
    terms: [coin, ...(coin.aliases || [])].map(({name, symbol}) => ({
      name: normalize(name),
      symbol: normalize(symbol),
    })),
  }));
};

// Keep the base index and just the last set of watched markets per catalog.
type Rows = ReturnType<typeof buildIndex>;
const indexes = new WeakMap<
  CoinCatalog,
  {
    rows: Rows;
    selection?: {markets: Set<string>; rows: Rows};
  }
>();

export const indexWatchlistCoins = (
  catalog: CoinCatalog,
  items: WatchlistCoin[],
) => {
  let index = indexes.get(catalog);
  if (!index) {
    index = {rows: buildIndex(catalog)};
    indexes.set(catalog, index);
  }
  if (!items.length) return index.rows;
  // Alert sync can replace or reorder items without changing the picker's results.
  const markets = new Set(items.map(item => catalog.groupKey(item.selector)));
  const previous = index.selection;
  if (
    previous &&
    previous.markets.size === markets.size &&
    [...markets].every(key => previous.markets.has(key))
  ) {
    return previous.rows;
  }
  const rows = index.rows.map(row =>
    markets.has(row.coin.displayKey) ? {...row, watched: true} : row,
  );
  index.selection = {markets, rows};
  return rows;
};

export const searchWatchlistCoins = (
  rows: ReturnType<typeof indexWatchlistCoins>,
  query: string,
  metadata?: AssetMetadata,
) => {
  const text = normalize(query);
  if (!text) {
    // Count visible rows only. Keep every remaining row in its original market order.
    const top: typeof rows = [];
    const rest: typeof rows = [];
    for (const row of rows) {
      if (row.watched) continue;
      if (
        top.length < BROWSE_PRIORITY_COUNT &&
        metadata?.[selectorKey(row.coin.selector)]?.isRehypothecated !== true
      ) {
        top.push(row);
      } else {
        rest.push(row);
      }
    }
    return top.length === BROWSE_PRIORITY_COUNT ? top.concat(rest) : top;
  }
  const alias = coinSymbol(text);
  const exact: typeof rows = [];
  const matches: typeof rows = [];
  for (const row of rows) {
    if (
      row.terms.some(
        ({name, symbol}) =>
          symbol === text || symbol === alias || name === text,
      )
    ) {
      exact.push(row);
    } else if (
      row.terms.some(
        ({name, symbol}) => name.includes(text) || symbol.includes(text),
      )
    ) {
      matches.push(row);
    }
  }
  return exact.concat(matches);
};
