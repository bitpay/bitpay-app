import {createFakeWorkletStorage} from '../../portfolio/runtime/worklet/workletTestUtils';
import {getWorkletRateSeriesCache} from '../../portfolio/runtime/worklet/portfolioWorkletRates';
import {buildWatchlistRows} from './watchlistRows';

it.each([
  [1, 60, 5],
  [60, 60, undefined],
  [60, 1, 6],
  [1, 1, 5],
] as const)(
  'EUR asset %s minutes old + bridge %s minutes old',
  async (directAge, bridgeAge, expected) => {
    const now = Date.now();
    const storage = createFakeWorkletStorage();
    const write = (currency: string, coin: string, price: number, age = 0) => {
      const ts = now - age;
      storage.set(
        'rate:v1:' + currency + ':' + coin + ':1D',
        JSON.stringify({
          v: 3,
          f: now,
          p: [
            [now - 86400000, price],
            [ts, price],
          ],
        }),
      );
    };
    write('USD', 'eth', 10);
    write('USD', 'btc', 100);
    write('EUR', 'btc', 60, bridgeAge * 60000);
    write('EUR', 'eth', 5, directAge * 60000);
    const cache = await getWorkletRateSeriesCache({
      storage,
      registryKey: '__registry__',
      cfg: {baseUrl: 'https://test.example'},
      quoteCurrency: 'EUR',
      requests: [{coin: 'eth', intervals: ['1D']}],
      maxAgeMs: 300000,
    });
    const [row] = buildWatchlistRows(
      [
        {
          id: 'coin:eth',
          symbol: 'ETH',
          name: 'Ethereum',
          selector: {coin: 'eth'},
          image: {builtin: 'eth'},
        },
      ],
      {},
      {},
      'EUR',
      cache,
    );
    expect(row.currentPrice).toBe(expected);
    if (expected === 6) {
      expect(cache['EUR:eth:1D']?.points.at(-1)?.ts).toBe(
        now - bridgeAge * 60000,
      );
    }
  },
);
