import React from 'react';
import {AppState} from 'react-native';
import {act, render} from '@testing-library/react-native';
import {useWatchlistRows} from './useWatchlistRows';
import {buildWatchlistRows} from './watchlistRows';
import {getFiatRateSeriesCacheKey} from '../../store/rate/rate.models';
import {TOKEN_PRICE_REFERENCE_MAX_AGE_MS} from '../../store/wallet/effects/rates/tokenPriceGuard';
const mockCache: Record<string, any> = {};
let mockState: any;
jest.mock('../../utils/hooks', () => ({
  ...jest.requireActual('../../utils/hooks'),
  useAppSelector: (select: any) => select(mockState),
}));
jest.mock(
  '../../portfolio/ui/hooks/useRuntimeFiatRateSeriesCache',
  () => () => ({
    cache: mockCache,
  }),
);
const btc = {
  id: 'coin:btc',
  symbol: 'BTC',
  name: 'Bitcoin',
  selector: {coin: 'btc'},
  image: {builtin: 'btc'},
};
const spot = (ts: number, rate: number) => ({
  btc: [{code: 'USD', name: 'US Dollar', rate, ts, fetchedOn: ts}],
});
it.each(['spot', 'history'])(
  'expires %s prices on a mounted Watchlist when the store is unchanged',
  async source => {
    for (const key of Object.keys(mockCache)) delete mockCache[key];
    jest.useFakeTimers();
    try {
      const now = Date.UTC(2026, 0, 5, 12, 0);
      jest.setSystemTime(now);
      const rates = source === 'spot' ? spot(now, 5) : {};
      const lastDayRates = source === 'spot' ? spot(now - 86400000, 4) : {};
      if (source === 'history')
        mockCache[getFiatRateSeriesCacheKey('USD', 'btc', '1D')] = {
          fetchedOn: now,
          points: [
            {ts: now - 86400000, rate: 4},
            {ts: now, rate: 5},
          ],
        };
      const items = [btc];
      mockState = {
        WATCHLIST: {items},
        RATE: {rates, lastDayRates},
        APP: {defaultAltCurrency: {isoCode: 'USD'}},
      };
      let row: ReturnType<typeof useWatchlistRows>[number] | undefined;
      function Probe() {
        [row] = useWatchlistRows();
        return null;
      }
      const view = render(<Probe />);
      expect(row).toMatchObject({currentPrice: 5, average: 25});
      await act(async () =>
        jest.advanceTimersByTime(TOKEN_PRICE_REFERENCE_MAX_AGE_MS + 1),
      );
      // Expiration itself must wake the screen, without a parent render.
      expect(row?.currentPrice).toBeUndefined();
      view.rerender(<Probe />);
      const [freshBuild] = buildWatchlistRows(
        items,
        rates,
        lastDayRates,
        'USD',
        mockCache,
      );
      expect([freshBuild.currentPrice, row?.currentPrice]).toEqual([
        undefined,
        undefined,
      ]);
      expect(row?.average).toBeUndefined();
      view.unmount();
    } finally {
      jest.useRealTimers();
    }
  },
);

it('rechecks expiry on resume and accepts a later refresh with the same assets', () => {
  jest.useFakeTimers();
  const appState = jest.spyOn(AppState, 'addEventListener').mockClear();
  try {
    const start = Date.UTC(2026, 0, 5, 12, 5);
    jest.setSystemTime(start);
    for (const key of Object.keys(mockCache)) delete mockCache[key];
    mockState = {
      WATCHLIST: {items: [btc]},
      RATE: {rates: spot(start, 5), lastDayRates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
    };
    let row: ReturnType<typeof useWatchlistRows>[number] | undefined;
    function Probe() {
      [row] = useWatchlistRows();
      return null;
    }
    const view = render(<Probe />);
    expect(row?.currentPrice).toBe(5);
    const onState = appState.mock.calls.find(
      ([event]) => event === 'change',
    )![1];
    const now = start + TOKEN_PRICE_REFERENCE_MAX_AGE_MS + 1;
    // No timer can fire while the process is suspended.
    jest.setSystemTime(now);
    act(() => onState('active'));
    expect(row?.currentPrice).toBeUndefined();
    mockState.RATE = {
      rates: spot(now, 6),
      lastDayRates: spot(now - 86400000, 5),
    };
    view.rerender(<Probe />);
    expect(row).toMatchObject({currentPrice: 6, average: 20});
    view.unmount();
  } finally {
    appState.mockRestore();
    jest.useRealTimers();
  }
});
