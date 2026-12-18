import React from 'react';
import {act, render} from '@testing-library/react-native';
import useExchangeRateSharedModel from '../wallet/screens/exchange-rate/useExchangeRateSharedModel';
import ExchangeRateScreen from '../wallet/screens/exchange-rate/ExchangeRateScreen';
import {getFiatRateSeriesCacheKey} from '../../store/rate/rate.models';
import {buildWatchlistRows} from './watchlistRows';
import AssetDetails from '../wallet/screens/AssetDetails';

const mockNavigation = {setOptions: jest.fn()};
const mockRoute: any = {
  params: {
    currencyAbbreviation: 'btc',
    chain: 'btc',
    currencyName: 'Bitcoin',
    tradeSource: 'Watchlist',
  },
};
let mockState: any;
const mockDispatch = jest.fn();
let mockLayout: any;
let mockCache: any;
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => mockRoute,
}));
jest.mock('../../utils/hooks', () => ({
  ...jest.requireActual('../../utils/hooks'),
  useAppSelector: (select: any) => select(mockState),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../contexts', () => ({
  ...jest.requireActual('../../contexts'),
  useTheme: () => ({dark: false, colors: {text: '#111111'}}),
}));
jest.mock(
  '../../portfolio/ui/hooks/usePortfolioWalletSnapshotPresence',
  () => () => ({checked: true, hasSnapshotsByWalletId: {}}),
);
jest.mock(
  '../../portfolio/ui/hooks/useRuntimeFiatRateSeriesCache',
  () => () => ({
    cache: mockCache,
    loading: false,
    reload: jest.fn(),
  }),
);
jest.mock(
  '../wallet/screens/exchange-rate/useAssetScreenRefresh',
  () => () => ({isRefreshing: false, onRefresh: jest.fn()}),
);
jest.mock(
  '../wallet/screens/exchange-rate/ExchangeRateScreenLayout',
  () => (props: any) => {
    mockLayout = props;
    return null;
  },
);
jest.mock('../../store/market-stats', () => ({
  getMarketStatsCacheKey: () => '',
  fetchMarketStats: () => ({type: 'FETCH'}),
}));
jest.mock('../../portfolio/ui/hooks/usePortfolioAnalysis', () => ({
  usePortfolioAnalysis: () => ({storedWallets: [], quoteCurrency: 'USD'}),
}));
jest.mock(
  '../../components/charts/useLegacyLastDayChangeRowData',
  () => () => undefined,
);

const Probe = () => (
  <ExchangeRateScreen shared={useExchangeRateSharedModel()} />
);

it('keeps the fresh Watchlist price on the detail screen despite a stale retained spot price', () => {
  const now = Date.now();
  const day = 86400000;
  const rates = {
    btc: [
      {
        rate: 6,
        ts: now - day * 2,
        fetchedOn: now - day * 2,
        code: 'USD',
        name: 'US Dollar',
      },
    ],
  };
  mockCache = {
    [getFiatRateSeriesCacheKey('USD', 'btc', '1D')]: {
      fetchedOn: now,
      points: [
        {ts: now - day, rate: 4},
        {ts: now - 30000, rate: 5},
      ],
    },
  };
  mockState = {
    APP: {
      defaultAltCurrency: {isoCode: 'USD'},
      showPortfolioValue: true,
      identity: {},
      network: 'livenet',
    },
    PORTFOLIO: {quoteCurrency: 'USD'},
    MARKET_STATS: {itemsByKey: {}},
    WALLET: {keys: {}},
    WATCHLIST: {items: [], contexts: {}},
    RATE: {rates, ratesUpdatedAt: now},
  };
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
    rates,
    {},
    'USD',
    mockCache,
  );

  const view = render(<Probe />);
  expect([row.currentPrice, mockLayout.topValue]).toEqual([5, '$5']);
  expect(mockLayout.marketPriceDisplay).toBe('$5');
  expect(mockLayout.changeRow.percent).toBe(25);
  expect(
    mockLayout.chartSection.props.children[0].props.points.at(-1).value,
  ).toBe(5);

  mockState.RATE.rates = {
    btc: [{...rates.btc[0], rate: 7, ts: now, fetchedOn: now}],
  };
  view.rerender(<Probe />);
  expect(mockLayout.topValue).toBe('$7');
  expect(
    mockLayout.chartSection.props.children[0].props.points.at(-1).value,
  ).toBe(7);
});

jest.mock('../../store/watchlist/asset-metadata', () => ({
  ...jest.requireActual('../../store/watchlist/asset-metadata'),
  fetchAssetMetadata: jest.fn().mockResolvedValue(undefined),
}));

it('renders a nonzero maximum label on a low-price token chart', () => {
  const now = Date.now();
  const identity = {
    chain: 'eth',
    tokenAddress: '0x1111111111111111111111111111111111111111',
  };
  const original = mockRoute.params;
  try {
    mockRoute.params = {
      ...original,
      ...identity,
      currencyAbbreviation: 'tkn',
      currencyName: 'Token',
    };
    const rates = {
      [identity.tokenAddress + '_e']: [
        {
          rate: 0.000012,
          ts: now,
          fetchedOn: now,
          code: 'USD',
          name: 'US Dollar',
        },
      ],
    };
    mockCache = {
      [getFiatRateSeriesCacheKey('USD', 'tkn', '1D', identity)]: {
        fetchedOn: now,
        points: [
          {ts: now - 86400000, rate: 0.00001},
          {ts: now - 30000, rate: 0.000012},
        ],
      },
    };
    mockState = {
      APP: {
        defaultAltCurrency: {isoCode: 'USD'},
        showPortfolioValue: true,
        identity: {},
        network: 'livenet',
      },
      PORTFOLIO: {quoteCurrency: 'USD'},
      MARKET_STATS: {itemsByKey: {}},
      WALLET: {keys: {}},
      WATCHLIST: {items: [], contexts: {}},
      RATE: {rates, ratesUpdatedAt: now},
    };
    render(<Probe />);
    const chart = mockLayout.chartSection.props.children[0];
    const Max = chart.props.TopAxisLabel;
    const axis = render(<Max width={360} />);
    const label = axis.getByText(/^\$/).props.children;
    expect([mockLayout.topValue, label]).toEqual(['$0.000012', '$0.000012']);
    const Min = chart.props.BottomAxisLabel;
    expect(render(<Min width={360} />).getByText('$0.00001')).toBeTruthy();
  } finally {
    mockRoute.params = original;
  }
});

it('prefers fresh EUR history to a stale FX bridge and expires its chart price on screen', async () => {
  jest.useFakeTimers();
  const original = mockRoute.params;
  try {
    const now = Date.UTC(2026, 0, 5, 12, 30);
    jest.setSystemTime(now);
    mockRoute.params = {
      currencyAbbreviation: 'eth',
      chain: 'eth',
      currencyName: 'Ethereum',
      tradeSource: 'Watchlist',
    };
    const history = (rate: number, age = 0) => ({
      fetchedOn: now,
      points: [
        {ts: now - 86400000, rate},
        {ts: now - age, rate},
      ],
    });
    mockCache = {
      'EUR:eth:1D': history(5),
      'USD:eth:1D': history(10),
      'USD:btc:1D': history(100),
      'EUR:btc:1D': history(60, 3600000),
    };
    mockState = {
      APP: {
        defaultAltCurrency: {isoCode: 'EUR'},
        showPortfolioValue: true,
        identity: {},
        network: 'livenet',
      },
      PORTFOLIO: {quoteCurrency: 'EUR'},
      MARKET_STATS: {itemsByKey: {}},
      WALLET: {keys: {}},
      WATCHLIST: {items: [], contexts: {}},
      RATE: {rates: {}, lastDayRates: {}, ratesUpdatedAt: now},
    };
    const view = render(<Probe />);
    expect(mockLayout.topValue).toBe('€5');
    expect(mockLayout.changeRow.percent).toBe(0);
    expect(
      mockLayout.chartSection.props.children[0].props.points.at(-1).value,
    ).toBe(5);
    await act(async () => {
      jest.advanceTimersByTime(600001);
    });
    expect(mockLayout.topValue).toBe('--');
    expect(mockLayout.marketPriceDisplay).toBe('--');
    expect(mockLayout.changeRow.percent).toBeNaN();
    view.unmount();
  } finally {
    mockRoute.params = original;
    jest.useRealTimers();
  }
});

describe('consistency across market price views', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 5, 12, 30));
  });
  afterEach(() => jest.restoreAllMocks());

  const quoteEntry = (ts: number, rate: number, fetchedOn = ts) => [
    {rate, ts, fetchedOn, code: 'USD', name: 'US Dollar'},
  ];
  function usdChartState(rates: object, lastDayRates: object) {
    return {
      APP: {
        defaultAltCurrency: {isoCode: 'USD'},
        showPortfolioValue: true,
        identity: {},
        network: 'livenet',
      },
      PORTFOLIO: {quoteCurrency: 'USD'},
      MARKET_STATS: {itemsByKey: {}},
      WALLET: {keys: {}},
      WATCHLIST: {items: [], contexts: {}},
      RATE: {rates, lastDayRates, ratesUpdatedAt: Date.now()},
    };
  }

  it('keeps the chart endpoint and headline consistent when history is newer than the spot quote', () => {
    const now = Date.now();
    mockState = usdChartState({btc: quoteEntry(now, 4, now - 5 * 60000)}, {});
    mockCache = {
      'USD:btc:1D': {
        fetchedOn: now,
        points: [
          {ts: now - 86400000, rate: 5},
          {ts: now - 30000, rate: 6},
        ],
      },
    };
    const view = render(<Probe />);
    const lastPoint =
      mockLayout.chartSection.props.children[0].props.points.at(-1).value;
    expect(lastPoint).toBe(6);
    expect(mockLayout.topValue).toBe('$6');
    expect(mockLayout.changeRow.percent).toBe(20);
    view.unmount();
  });

  it('uses the newest price for the endpoint, headline and percentage after switching timeframes', () => {
    const now = Date.now();
    mockState = usdChartState({btc: quoteEntry(now, 4, now - 5 * 60000)}, {});
    mockCache = {
      'USD:btc:1D': {
        fetchedOn: now,
        points: [
          {ts: now - 86400000, rate: 5},
          {ts: now - 60000, rate: 6},
        ],
      },
      'USD:btc:1W': {
        fetchedOn: now,
        points: [
          {ts: now - 7 * 86400000, rate: 5},
          {ts: now - 10000, rate: 7},
        ],
      },
    };
    const view = render(<Probe />);
    const switchTo = (period: string) =>
      act(() =>
        mockLayout.chartSection.props.children.at(-1).props.onSelect(period),
      );
    expect(mockLayout.topValue).toBe('$6');
    switchTo('1W');
    expect(mockLayout.topValue).toBe('$7');
    expect(mockLayout.marketPriceDisplay).toBe('$7');
    expect(mockLayout.changeRow.percent).toBeCloseTo(40);
    expect(
      mockLayout.chartSection.props.children[0].props.points.at(-1).value,
    ).toBe(7);
    switchTo('1D');
    expect(mockLayout.topValue).toBe('$6');
    expect(mockLayout.changeRow.percent).toBe(20);
    view.unmount();
  });

  it.each([
    [60, '€5', 25, 5],
    [1, '€6', 50, 6],
  ] as const)(
    'keeps the weekly chart and headline aligned when FX is %s minutes old',
    (minutes, headline, percent, endpoint) => {
      const original = mockRoute.params;
      const now = Date.now();
      const pair = (
        days: number,
        first: number,
        last: number,
        age: number,
      ) => ({
        fetchedOn: now,
        points: [
          {ts: now - days * 86400000, rate: first},
          {ts: now - age * 60000, rate: last},
        ],
      });
      try {
        mockRoute.params = {
          currencyAbbreviation: 'eth',
          chain: 'eth',
          currencyName: 'Ethereum',
          tradeSource: 'Watchlist',
        };
        mockCache = {
          'EUR:eth:1D': pair(1, 4, 5, 2),
          'USD:eth:1W': pair(7, 8, 10, 1),
          'USD:btc:1W': pair(7, 100, 100, 1),
          'EUR:btc:1W': pair(7, 50, 60, minutes),
        };
        mockState = usdChartState({}, {});
        mockState.APP.defaultAltCurrency.isoCode = 'EUR';
        const view = render(<Probe />);
        act(() =>
          mockLayout.chartSection.props.children.at(-1).props.onSelect('1W'),
        );
        expect(mockLayout.topValue).toBe(headline);
        expect(mockLayout.changeRow.percent).toBeCloseTo(percent);
        expect(
          mockLayout.chartSection.props.children[0].props.points.at(-1).value,
        ).toBe(endpoint);
        view.unmount();
      } finally {
        mockRoute.params = original;
      }
    },
  );
  it('keeps the same 24-hour change for built-in USDC on the Watchlist and its chart', () => {
    const original = mockRoute.params;
    const now = Date.now();
    const yesterday = now - 86400000;
    const hourly = Math.floor(yesterday / 3600000) * 3600000;
    const selector = {
      chain: 'eth',
      tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    };
    const asset = {...selector, currencyAbbreviation: 'usdc'};
    const coin = {
      id: 'token:eth:' + selector.tokenAddress,
      selector,
      name: 'USD Coin',
      symbol: 'USDC',
      image: {builtin: 'usdc'},
    };
    const key = selector.tokenAddress + '_e';
    const rates = {usdc: quoteEntry(now, 1), [key]: quoteEntry(now, 1)};
    const previous = {
      usdc: quoteEntry(hourly, 1),
      [key]: quoteEntry(yesterday, 1.01),
    };
    try {
      mockRoute.params = {
        ...asset,
        currencyName: 'USD Coin',
        tradeSource: 'Watchlist',
      };
      mockState = usdChartState(rates, previous);
      mockCache = {
        [getFiatRateSeriesCacheKey('USD', 'usdc', '1D', selector)]: {
          fetchedOn: now,
          points: [
            {ts: yesterday, rate: 0.99},
            {ts: now - 30000, rate: 1},
          ],
        },
      };
      const [row] = buildWatchlistRows(
        [coin],
        rates,
        previous,
        'USD',
        mockCache,
      );
      const view = render(<Probe />);
      expect(row.average).toBe(-0.99);
      expect(mockLayout.changeRow.percent).toBeCloseTo(row.average!, 2);
      view.unmount();
    } finally {
      mockRoute.params = original;
    }
  });

  it('hides a retained spot price on the balance-history Market Price card', () => {
    const original = mockRoute.params;
    const old = Date.now() - 2 * 86400000;
    try {
      mockRoute.params = {...original, chartType: 'assetBalanceHistory'};
      mockState = usdChartState({btc: quoteEntry(old, 6)}, {});
      mockCache = {};
      const view = render(<AssetDetails />);
      expect(mockLayout.shared.isAssetBalanceHistoryMode).toBe(true);
      expect(mockLayout.marketPriceDisplay).toBe('--');
      mockState.RATE.rates = {btc: quoteEntry(Date.now(), 7)};
      view.rerender(<AssetDetails />);
      expect(mockLayout.marketPriceDisplay).toBe('$7');
      view.unmount();
    } finally {
      mockRoute.params = original;
    }
  });
});
