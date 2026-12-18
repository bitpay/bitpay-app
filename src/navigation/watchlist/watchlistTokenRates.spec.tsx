import React from 'react';
import {render} from '@test/render';
import ExchangeRateItem from '../tabs/home/components/exchange-rates/ExchangeRateItem';
import axios from 'axios';
import {startGetRates} from '../../store/wallet/effects/rates/rates';
import {rateReducer} from '../../store/rate/rate.reducer';
import {getFiatRateSeriesCacheKey} from '../../store/rate/rate.models';
import {getCurrencyAbbreviation} from '../../utils/helper-methods';
import {buildWatchlistRows} from './watchlistRows';
import {
  refreshTokenPriceReferences,
  resetTokenPriceReferenceCacheForTests,
} from '../../store/wallet/effects/rates/tokenPriceGuard';

const mockPrices = jest.fn();
jest.mock('../../components/currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));
jest.mock('../../portfolio/ui/fiatRateSeries', () => ({
  ...jest.requireActual('../../portfolio/ui/fiatRateSeries'),
  loadRuntimeFiatRateSeriesCache: async () => ({}),
}));
const selector = {
  chain: 'eth',
  tokenAddress: '0x1111111111111111111111111111111111111111',
};
const coin = {
  id: 'token:eth:' + selector.tokenAddress,
  symbol: 'TKN',
  name: 'Token',
  selector,
  image: {uri: ''},
};
const day = 86400000;
const key = getCurrencyAbbreviation(selector.tokenAddress, 'eth');
const now = Date.UTC(2026, 0, 5, 12, 0);
const bridge = (ts: number, eur: number) => [
  {code: 'USD', name: 'US Dollar', rate: 100, ts, fetchedOn: ts},
  {code: 'EUR', name: 'Euro', rate: eur, ts, fetchedOn: ts},
];
const series = (code: string, points: {rate: number; ts: number}[]) => ({
  [getFiatRateSeriesCacheKey(code, 'tkn', '1D', selector)]: {
    fetchedOn: now,
    points,
  },
});
beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(now);
  resetTokenPriceReferenceCacheForTests();
  mockPrices.mockReset();
});
afterEach(() => {
  jest.restoreAllMocks();
  resetTokenPriceReferenceCacheForTests();
});

const refresh = async (
  price: number,
  oldEur = 80,
  previousEur = 80,
  previousFxAge = 0,
) => {
  const state: any = {
    APP: {
      altCurrencyList: [
        {isoCode: 'USD', name: 'US Dollar'},
        {isoCode: 'EUR', name: 'Euro'},
      ],
    },
    WALLET: {
      keys: {
        key: {
          wallets: [
            {
              id: 'wallet',
              chain: 'eth',
              currencyAbbreviation: 'eth',
              tokens: [],
              moralisGetMultipleERC20TokenPrices: mockPrices,
            },
          ],
        },
      },
      customTokenOptionsByAddress: {
        [key]: {symbol: 'TKN', address: selector.tokenAddress, decimals: 18},
      },
    },
    RATE: {
      rates: {btc: bridge(now - 3 * day, oldEur)},
      lastDayRates: {[key]: bridge(now - day, oldEur)},
      ratesCacheKey: {},
    },
    WATCHLIST: {items: [coin]},
  };
  jest
    .spyOn(axios, 'get')
    .mockResolvedValueOnce({data: {btc: bridge(now, 80)}})
    .mockResolvedValueOnce({
      data: {
        btc: bridge(now - day, previousEur).map(quote => ({
          ...quote,
          fetchedOn: quote.ts - previousFxAge,
        })),
      },
    });
  mockPrices.mockResolvedValue([
    {
      tokenAddress: selector.tokenAddress,
      usdPrice: price,
      usdPrice24hrPercentChange: 0,
    },
  ]);
  const dispatch = (op: any): any => {
    if (typeof op === 'function') return op(dispatch, () => state, undefined);
    state.RATE = rateReducer(state.RATE, op);
    return op;
  };
  await dispatch(startGetRates({force: true}));
  expect(mockPrices).toHaveBeenCalled();
  expect(state.RATE.rates[key]?.[0]?.ts).toBe(now);
  return state.RATE;
};

it.each([
  [0.00000034, '$0.00000034'],
  [0.00000051, '$0.00000051'],
  [0.00001234, '$0.00001234'],
  [5, '$5'],
] as const)(
  'preserves a provider quote of %s through conversion and rendering',
  async (price, expected) => {
    const {rates, lastDayRates} = await refresh(price);
    const [row] = buildWatchlistRows([coin], rates, lastDayRates, 'USD', {});
    const view = render(
      <ExchangeRateItem
        item={row}
        defaultAltCurrencyIsoCode="USD"
        onPress={jest.fn()}
      />,
    );
    const displayed = view.getAllByText(/^(?:\$|<\$|--)/)[0].props.children;
    expect(displayed).toBe(expected);
  },
);
it('does not use a three-day-old conversion for a newly generated token comparison', async () => {
  const {rates, lastDayRates} = await refresh(10, 50);
  const [row] = buildWatchlistRows(
    [coin],
    rates,
    lastDayRates,
    'EUR',
    series('EUR', [
      {ts: now - day, rate: 8},
      {ts: now, rate: 8},
    ]),
  );
  expect(row.currentPrice).toBe(8);
  expect(row.average).toBe(0);
});

it('does not report a 15-minute price guard reference as a full day of history', async () => {
  const points = [
    {ts: now - 15 * 60000, rate: 4},
    {ts: now, rate: 5},
  ];
  await refreshTokenPriceReferences({
    tokens: [{...selector, symbol: 'TKN'}],
    loadSeries: async () => series('USD', points),
  });
  const {rates, lastDayRates} = await refresh(10);
  const [row] = buildWatchlistRows(
    [coin],
    rates,
    lastDayRates,
    'USD',
    series('USD', points),
  );
  expect(lastDayRates[key]).toEqual([]);
  expect(row.currentPrice).toBe(5);
  expect(row.average).toBeUndefined();
});

it('measures the age of a substituted token quote from the source observation', async () => {
  const points = [
    {ts: now - day, rate: 4},
    {ts: now - 9 * 60000, rate: 5},
  ];
  await refreshTokenPriceReferences({
    tokens: [{...selector, symbol: 'TKN'}],
    loadSeries: async () => series('USD', points),
  });
  const {rates, lastDayRates} = await refresh(10);
  expect(rates[key][0].fetchedOn).toBe(points[1].ts);
  expect(lastDayRates[key][0].fetchedOn).toBe(points[0].ts);
  const cache = series('USD', points);
  expect(
    buildWatchlistRows([coin], rates, lastDayRates, 'USD', cache)[0]
      .currentPrice,
  ).toBe(5);
  jest.mocked(Date.now).mockReturnValue(now + 2 * 60000);
  const [row] = buildWatchlistRows([coin], rates, lastDayRates, 'USD', cache);
  expect(row.currentPrice).toBeUndefined();
});

it('uses the previous day’s FX for the comparison even when today’s FX differs', async () => {
  const {rates, lastDayRates} = await refresh(10, 50, 64);
  const [row] = buildWatchlistRows([coin], rates, lastDayRates, 'EUR', {});
  expect(row).toMatchObject({currentPrice: 8, average: 25});
  expect(rates[key].find(({code}: {code: string}) => code === 'EUR').rate).toBe(
    8,
  );
});

it('drops a token comparison if the prior BTC conversion was already stale at the requested time', async () => {
  const {rates, lastDayRates} = await refresh(10, 80, 50, 30 * 60000);
  const [row] = buildWatchlistRows([coin], rates, lastDayRates, 'EUR', {});
  expect(row.currentPrice).toBe(8);
  expect(row.average).toBeUndefined();
});
