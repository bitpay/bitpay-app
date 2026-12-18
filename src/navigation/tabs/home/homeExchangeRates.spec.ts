import {buildWatchlistRows} from '../../watchlist/watchlistRows';
import {getFiatRateSeriesCacheKey} from '../../../store/rate/rate.models';

describe('Home watchlist pricing', () => {
  it.each([
    ['EUR', 1800, 12.5],
    ['USD', 2000, 25],
  ] as const)(
    'uses fresh USD and the BTC conversion for %s with a matching baseline',
    (code, currentPrice, average) => {
      const now = Date.now();
      const yesterday = now - 86400000;
      const quote = (currency: string, rate: number, ts = now) => ({
        code: currency,
        name: currency,
        rate,
        ts,
        fetchedOn: ts,
      });
      const [row] = buildWatchlistRows(
        [
          {
            id: 'coin:eth',
            name: 'Ethereum',
            symbol: 'ETH',
            image: {builtin: 'eth'},
            selector: {coin: 'eth'},
          },
        ],
        {
          eth: [quote('USD', 2000), quote('EUR', 1701, yesterday)],
          btc: [quote('USD', 40000), quote('EUR', 36000)],
        },
        {eth: [quote(code, 1500, yesterday)]},
        code,
        {
          [getFiatRateSeriesCacheKey(code, 'eth', '1D')]: {
            fetchedOn: now,
            points: [
              {ts: yesterday, rate: 1600},
              {ts: now - 60000, rate: 1650},
            ],
          },
        },
      );
      expect(row).toMatchObject({currentPrice, average});
    },
  );
});
