import type {RootState} from '..';
import type {CoinCatalog} from './coins';
import {watchlistCoin} from './coins';
import {WATCHLIST_MAX_ASSETS} from '../../constants/watchlist';
import {PriceAlertsError} from '../../api/price-alerts';
import type {WatchlistCoin, WatchlistState} from './watchlist.models';

// Market changes never alter the user's list, its order or its capacity.
export const selectWatchlistItems = (state: Pick<RootState, 'WATCHLIST'>) =>
  state.WATCHLIST.items;

// Only use a confirmed market to avoid adding a second representation.
// Never substitute this match as the target of a user action.
export function watchedEquivalent(
  items: WatchlistCoin[],
  catalog: CoinCatalog,
  coin: WatchlistCoin,
) {
  if (!catalog.isMetadataConfirmed() || items.some(item => item.id === coin.id))
    return;
  const key = catalog.groupKey(coin.selector);
  return items.find(item => catalog.groupKey(item.selector) === key);
}

export function checkWatchlistCapacity(
  items: WatchlistCoin[],
  catalog: CoinCatalog,
  coin: WatchlistCoin,
) {
  if (items.some(item => item.id === coin.id)) return;
  if (items.length >= WATCHLIST_MAX_ASSETS)
    throw new PriceAlertsError('WATCHLIST_FULL');
  if (watchedEquivalent(items, catalog, coin))
    throw new PriceAlertsError('WATCHLIST_DUPLICATE');
}

export function addWatchlistItem(
  state: WatchlistState,
  catalog: CoinCatalog,
  coin: WatchlistCoin,
) {
  if (
    state.request?.status === 'saving' ||
    state.request?.status === 'deleting' ||
    state.items.some(item => item.id === coin.id)
  )
    return;
  checkWatchlistCapacity(state.items, catalog, coin);
  return [...state.items, watchlistCoin(coin)];
}

export function moveWatchlistItem(
  state: WatchlistState,
  id: string,
  to: number,
) {
  const items = [...state.items];
  const from = items.findIndex(item => item.id === id);
  const target = Math.max(0, Math.min(to, items.length - 1));
  if (from < 0 || target === from) return;
  const [item] = items.splice(from, 1);
  items.splice(target, 0, item);
  return {
    items,
    event: {
      coin: item.symbol.toLowerCase(),
      from_position: from + 1,
      to_position: target + 1,
      moved_into_top_5: from >= 5 && target < 5,
    },
  };
}
