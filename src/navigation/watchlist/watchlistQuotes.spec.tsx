import React from 'react';
import {render} from '@test/render';
import {buildWatchlistRows} from './watchlistRows';
import {getCurrencyAbbreviation} from '../../utils/helper-methods';
import {getFiatRateSeriesCacheKey} from '../../store/rate/rate.models';

import ExchangeRateItem from '../tabs/home/components/exchange-rates/ExchangeRateItem';

jest.mock('../../components/currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));

const selector = {
  chain: 'eth',
  tokenAddress: '0x1111111111111111111111111111111111111111',
};
const coin = {
  id: 'token:eth:' + selector.tokenAddress,
  symbol: 'TKN',
  name: 'Token',
  image: {uri: ''},
  selector,
};
const key = getCurrencyAbbreviation(selector.tokenAddress, selector.chain);
const day = 24 * 60 * 60 * 1000;
const spot = (rate: number, ts: number) => ({
  [key]: [{code: 'USD', name: 'US Dollar', rate, ts, fetchedOn: ts}],
});

it('prefers fresh token history when a spot refresh leaves old quotes in the store', () => {
  const now = Date.now();
  const series = {
    [getFiatRateSeriesCacheKey('USD', 'tkn', '1D', selector)]: {
      fetchedOn: now,
      points: [
        {ts: now - day, rate: 4},
        {ts: now - 30000, rate: 5},
      ],
    },
  };
  const [control] = buildWatchlistRows([coin], {}, {}, 'USD', series);
  expect(control).toMatchObject({currentPrice: 5, average: 25});
  const [row] = buildWatchlistRows(
    [coin],
    spot(6, now - 2 * day),
    spot(8, now - 3 * day),
    'USD',
    series,
  );
  expect(row).toMatchObject({currentPrice: 5, average: 25});
});

it('uses fresh history for a stale comparison without replacing a fresh spot', () => {
  const now = Date.now();
  const [row] = buildWatchlistRows(
    [coin],
    spot(5, now),
    spot(8, now - 2 * day),
    'USD',
    {
      [getFiatRateSeriesCacheKey('USD', 'tkn', '1D', selector)]: {
        fetchedOn: now,
        points: [
          {ts: now - day, rate: 4},
          {ts: now - 30000, rate: 6},
        ],
      },
    },
  );
  expect(row).toMatchObject({currentPrice: 5, average: 25});
});

it('does not present an old observation as fresh just because its request is recent', () => {
  const now = Date.now();
  const rates = spot(6, now);
  rates[key][0].fetchedOn = now - day;
  const [row] = buildWatchlistRows(
    [coin],
    rates,
    spot(8, now - day),
    'USD',
    {},
  );
  expect(row.currentPrice).toBeUndefined();
  expect(row.average).toBeUndefined();
});

it.each([false, true])(
  'preserves the hourly BWS comparison for a native asset (stale chart: %s)',
  staleChart => {
    const now = Date.now();
    const baseline = Math.floor((now - day) / 3600000) * 3600000;
    const [row] = buildWatchlistRows(
      [
        {
          id: 'coin:btc',
          symbol: 'BTC',
          name: 'Bitcoin',
          selector: {coin: 'btc'},
          image: {builtin: 'btc'},
        },
      ],
      {btc: spot(5, now)[key]},
      {btc: spot(4, baseline)[key]},
      'USD',
      staleChart
        ? {
            [getFiatRateSeriesCacheKey('USD', 'btc', '1D')]: {
              fetchedOn: now,
              points: [
                {ts: now - 3 * day, rate: 9},
                {ts: now - 2 * day, rate: 8},
              ],
            },
          }
        : {},
    );
    expect(row).toMatchObject({currentPrice: 5, average: 25});
  },
);

it('falls back to exact fiat history when the conversion rate is stale', () => {
  const now = Date.now();
  const [row] = buildWatchlistRows(
    [coin],
    {
      ...spot(5, now),
      btc: [
        ...spot(100, now)[key],
        {...spot(80, now - day)[key][0], code: 'EUR'},
      ],
    },
    {},
    'EUR',
    {
      [getFiatRateSeriesCacheKey('EUR', 'tkn', '1D', selector)]: {
        fetchedOn: now,
        points: [
          {ts: now - day, rate: 8},
          {ts: now - 30000, rate: 6},
        ],
      },
    },
  );
  expect(row).toMatchObject({currentPrice: 6, average: -25});
});

it('distinguishes positive sub-cent watchlist quotes from zero', () => {
  const now = Date.now();
  const [row] = buildWatchlistRows(
    [coin],
    spot(0.000012, now),
    spot(0.00001, now - day),
    'USD',
    {},
  );
  expect(row.currentPrice).toBe(0.000012);
  const view = render(
    <ExchangeRateItem
      item={row}
      defaultAltCurrencyIsoCode="USD"
      onPress={jest.fn()}
    />,
  );
  expect(view.queryByText('$0.00')).toBeNull();
  expect(view.getByText('$0.000012')).toBeTruthy();
});
