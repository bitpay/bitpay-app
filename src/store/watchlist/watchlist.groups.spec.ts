import {
  selectWatchlistItems,
  moveWatchlistItem,
  addWatchlistItem,
} from './watchlist.groups';
import {buildCoinCatalog, selectorKey} from './coins';
import {initialWatchlistState} from './watchlist.reducer';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';

const eth = {
  chain: 'eth',
  tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
};
const polygon = {
  chain: 'matic',
  tokenAddress: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
};
const usd = {marketId: 'usd-coin', marketCapUsd: 100, isStableCoin: true};
const data = {tokenOptionsByAddress: {}, tokenDataByAddress: {}};
const merged = buildCoinCatalog(SupportedCurrencyOptions, data, {
  [selectorKey(eth)]: usd,
  [selectorKey(polygon)]: usd,
});
const a = merged.fromSelector(eth)!,
  b = merged.fromSelector(polygon)!,
  btc = initialWatchlistState.items[0];
const items = [a, btc, b];
it('keeps independent rows in their original order regardless of market changes', () => {
  const state = {...initialWatchlistState, items};
  expect(selectWatchlistItems({WATCHLIST: state})).toBe(items);
  expect(merged.groupKey(a.selector)).toBe(merged.groupKey(b.selector));
  expect(moveWatchlistItem(state, b.id, 1)?.items).toEqual([a, b, btc]);
  expect(items).toEqual([a, btc, b]);
});
it('reorders a single contract and reports its actual one-based positions', () => {
  const move = moveWatchlistItem({...initialWatchlistState, items}, a.id, 1)!;
  expect(move.items).toEqual([btc, a, b]);
  expect(move.event).toMatchObject({from_position: 1, to_position: 2});
});
it('prevents a new duplicate addition to a confirmed market', () => {
  expect(() =>
    addWatchlistItem({...initialWatchlistState, items: [a]}, merged, b),
  ).toThrow();
  expect(
    addWatchlistItem({...initialWatchlistState, items: [a]}, merged, a),
  ).toBeUndefined();
});

it('never frees a slot when two separately saved contracts start sharing a market', () => {
  const extra = Array.from({length: 19}, (_, i) => ({
    ...btc,
    id: 'coin:test' + i,
    selector: {coin: 'test' + i},
  }));
  const state = {
    ...initialWatchlistState,
    items: [a, b, ...extra.slice(0, 18)],
  };
  expect(() => addWatchlistItem(state, merged, extra[18])).toThrow();
  expect(state.items).toHaveLength(20);
});
