import React from 'react';
import {View} from 'react-native';
import TestRenderer, {act} from 'react-test-renderer';
import BalanceHistoryChart from './BalanceHistoryChart';
import BalanceChartSkeleton, {
  BalanceChartErrorCaption,
  BalanceChartPopulateCaption,
} from './BalanceChartSkeleton';
import {useAppDispatch, useAppSelector} from '../../utils/hooks';
import {usePortfolioBalanceChartScope} from '../../portfolio/ui/hooks/usePortfolioBalanceChartScope';
import usePortfolioHistoricalRateDepsCache from '../../portfolio/ui/hooks/usePortfolioHistoricalRateDepsCache';
import {runPortfolioBalanceChartViewModelQuery} from '../../portfolio/ui/common';
import {
  BALANCE_HISTORY_CHART_SERIES_CACHE_TTL_MS,
  cacheBalanceHistoryChartSeries,
  clearBalanceHistoryChartSeriesCache,
  getCachedBalanceHistoryChartSeries,
} from './balanceHistoryChartSeriesCache';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRenderers = new Set<TestRenderer.ReactTestRenderer>();
const originalTestRendererCreate = TestRenderer.create;
jest.spyOn(TestRenderer, 'create').mockImplementation((...args) => {
  const renderer = originalTestRendererCreate(...args);
  mountedRenderers.add(renderer);
  return renderer;
});

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return {promise, resolve};
}

let latestInteractiveLineChartProps: any;
let latestTimeframeSelectorProps: any;
let mockHistoricalRatesReady = true;
let mockHistoricalRateCacheLoading: boolean | undefined;
let mockHistoricalRateRequests: any[] = [];
let mockHistoricalRateCacheKeys: any[] = [];
let mockScheduleImmediately = true;
let mockScheduledChartQueryRuns: Array<() => Promise<void>> = [];
const mockReadyHistoricalRateCache = {
  ready: {
    points: [],
  },
};
const mockPendingHistoricalRateCache = {};

const mockOneDayPoint = {date: new Date(1_000), value: 100};
const mockOneDayEndPoint = {date: new Date(1_500), value: 110};
const mockOneWeekPoint = {date: new Date(2_000), value: 150};
const mockOneWeekEndPoint = {date: new Date(2_500), value: 155};
const mockUpdatedOneDayPoint = {date: new Date(3_000), value: 115};
const mockUpdatedOneDayEndPoint = {date: new Date(3_500), value: 125};
const mockZeroBalancePoint = {date: new Date(4_000), value: 0};
const mockZeroBalanceEndPoint = {date: new Date(4_500), value: 0};
const mockWallets = (id = 'wallet-1') => [{id} as any];
const balanceHistoryChart = (
  props: Partial<React.ComponentProps<typeof BalanceHistoryChart>> = {},
) => (
  <BalanceHistoryChart wallets={mockWallets()} quoteCurrency="USD" {...props} />
);
const mockChartScope = (overrides: Record<string, any> = {}) => ({
  asOfMs: 1234,
  chartDataRevisionSig: 'chart-rev',
  currentRatesByAssetId: {},
  currentRatesSignature: 'rates-rev',
  currentSpotRatesByRateKey: {},
  currentSpotRatesSignature: 'spot-rev',
  quoteCurrency: 'USD',
  scopeId: 'balance_history_chart:89|USD|0|wallet-1',
  sortedWalletIds: ['wallet-1'],
  storedWalletRequestSig: 'wallet-req',
  storedWallets: [
    {
      summary: {
        walletId: 'wallet-1',
      },
    },
  ],
  ...overrides,
});

type MockSeriesPoint = {
  point: {date: Date; value: number};
  totalFiatBalance: number;
  totalPnlChange: number;
  totalPnlPercent: number;
  totalCryptoBalanceFormatted?: string;
  byWalletId?: Record<string, any>;
};

const buildMockSeries = (points: MockSeriesPoint[]) => {
  const toAnalysisPoint = ({point, ...analysis}: MockSeriesPoint) => ({
    timestamp: point.date.getTime(),
    ...analysis,
  });
  const graphPoints = points.map(({point}) => point);
  const analysisPoints = points.map(toAnalysisPoint);

  return {
    graphPoints,
    analysisPoints,
    pointByTimestamp: new Map(
      analysisPoints.map(point => [point.timestamp, point]),
    ),
    maxPoint: graphPoints[graphPoints.length - 1],
    minPoint: graphPoints[0],
    maxIndex: graphPoints.length - 1,
    minIndex: 0,
  };
};

const mockOneDaySeries = buildMockSeries([
  {
    point: mockOneDayPoint,
    totalFiatBalance: 100,
    totalPnlChange: 10,
    totalPnlPercent: 10,
  },
  {
    point: mockOneDayEndPoint,
    totalFiatBalance: 110,
    totalPnlChange: 12,
    totalPnlPercent: 11,
  },
]);

const mockOneWeekSeries = buildMockSeries([
  {
    point: mockOneWeekPoint,
    totalFiatBalance: 150,
    totalPnlChange: 20,
    totalPnlPercent: 15,
    totalCryptoBalanceFormatted: '1.5',
  },
  {
    point: mockOneWeekEndPoint,
    totalFiatBalance: 155,
    totalPnlChange: 25,
    totalPnlPercent: 16,
    totalCryptoBalanceFormatted: '1.55',
  },
]);

const mockUpdatedOneDaySeries = buildMockSeries([
  {
    point: mockUpdatedOneDayPoint,
    totalFiatBalance: 115,
    totalPnlChange: 15,
    totalPnlPercent: 12,
  },
  {
    point: mockUpdatedOneDayEndPoint,
    totalFiatBalance: 125,
    totalPnlChange: 18,
    totalPnlPercent: 14,
  },
]);

const mockZeroBalanceSeries = buildMockSeries([
  {
    point: mockZeroBalancePoint,
    totalFiatBalance: 0,
    totalPnlChange: 0,
    totalPnlPercent: 0,
  },
  {
    point: mockZeroBalanceEndPoint,
    totalFiatBalance: 0,
    totalPnlChange: 0,
    totalPnlPercent: 0,
  },
]);

const buildEquivalentSeries = <T extends typeof mockOneDaySeries>(
  series: T,
): T => {
  const graphPoints = series.graphPoints.map(point => ({
    date: new Date(point.date.getTime()),
    value: point.value,
  }));
  const analysisPoints = series.analysisPoints.map(point => ({...point}));

  return {
    ...series,
    graphPoints,
    analysisPoints,
    pointByTimestamp: new Map(
      analysisPoints.map(point => [point.timestamp, point]),
    ),
    maxPoint: graphPoints[series.maxIndex],
    minPoint: graphPoints[series.minIndex],
  } as T;
};

const mockEquivalentOneDaySeries = buildEquivalentSeries(mockOneDaySeries);
const mockEquivalentUpdatedOneDaySeries = buildEquivalentSeries(
  mockUpdatedOneDaySeries,
);

jest.mock('react-native-reanimated', () => {
  const ReactLib = require('react');
  const {View: RNView} = require('react-native');
  return {
    __esModule: true,
    default: {
      View: ({children, ...props}: any) =>
        ReactLib.createElement(RNView, props, children),
      createAnimatedComponent: (component: unknown) => component,
    },
    // Match the native hook contract, not the web-only dependency argument.
    useAnimatedStyle: (factory: () => any, ...dependencies: unknown[]) => {
      expect(dependencies).toHaveLength(0);
      return factory();
    },
    useDerivedValue: (factory: () => number, ...dependencies: unknown[]) => {
      expect(dependencies).toHaveLength(0);
      const value = factory();
      return {value, get: () => value};
    },
    withTiming: (value: number) => value,
  };
});

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (value: string) => value,
  }),
}));

jest.mock('../../contexts', () => ({
  useTheme: () => ({
    dark: false,
    colors: {
      text: 'black',
    },
  }),
}));

jest.mock('../../store/portfolio', () => ({
  maybePopulatePortfolioForWallets: jest.fn((args: unknown) => ({
    type: 'mockMaybePopulatePortfolioForWallets',
    args,
  })),
}));

jest.mock('../../managers/LogManager', () => ({
  logManager: {warn: jest.fn()},
}));

jest.mock('../../utils/hooks', () => ({
  useAppDispatch: jest.fn(),
  useAppSelector: jest.fn(),
}));

jest.mock('./InteractiveLineChart', () => {
  return (props: any) => {
    latestInteractiveLineChartProps = props;
    return null;
  };
});

jest.mock('./TimeframeSelector', () => {
  return (props: any) => {
    latestTimeframeSelectorProps = props;
    return null;
  };
});

jest.mock('./ChartSelectionDot', () => () => null);
jest.mock('./ChartChangeRow', () => () => null);

jest.mock('./useStableBalanceHistoryChartAxisLabels', () => ({
  useStableBalanceHistoryChartAxisLabels: () => ({
    MaxAxisLabel: () => null,
    MinAxisLabel: () => null,
  }),
}));

jest.mock('../../utils/errors/formatUnknownError', () => ({
  formatUnknownError: (err: unknown) => String(err),
}));

jest.mock('../haptic-feedback/haptic', () => jest.fn());

jest.mock('../../portfolio/ui/hooks/usePortfolioBalanceChartScope', () => ({
  usePortfolioBalanceChartScope: jest.fn(),
}));

jest.mock('../../portfolio/ui/hooks/usePortfolioHistoricalRateDepsCache', () =>
  jest.fn(),
);

jest.mock('../../portfolio/ui/common', () => ({
  runPortfolioBalanceChartViewModelQuery: jest.fn(),
}));

jest.mock('../../utils/scheduleAfterInteractionsAndFrames', () => ({
  scheduleAfterInteractionsAndFrames: jest.fn(
    ({callback}: {callback: (signal: AbortSignal) => void | Promise<void>}) => {
      const controller = new AbortController();
      const run = () =>
        controller.signal.aborted
          ? Promise.resolve()
          : Promise.resolve(callback(controller.signal));

      if (mockScheduleImmediately) {
        void run();
      } else {
        mockScheduledChartQueryRuns.push(run);
      }

      return {
        cancel: () => controller.abort(),
        done: Promise.resolve(),
        signal: controller.signal,
      };
    },
  ),
}));

jest.mock('../../utils/portfolio/chartCache', () => ({
  BALANCE_HISTORY_CHART_SCOPE_IDENTITY_KEY: 'balance_history_chart:89',
  getSortedUniqueWalletIds: (walletIds: string[]) =>
    Array.from(new Set(walletIds.filter(Boolean))).sort(),
  normalizeBalanceChartOffset: (value: unknown) => {
    const normalized = Number(value);
    return Number.isFinite(normalized) ? normalized : 0;
  },
  buildBalanceChartScopeId: ({
    walletIds,
    quoteCurrency,
    balanceOffset = 0,
    scopeIdentityKey,
  }: {
    walletIds: string[];
    quoteCurrency: string;
    balanceOffset?: number;
    scopeIdentityKey?: string;
  }) =>
    `${scopeIdentityKey}|${quoteCurrency}|${balanceOffset}|${[...walletIds]
      .sort()
      .join(',')}`,
}));

jest.mock('../../utils/portfolio/balanceChartData', () => ({
  areBalanceChartHistoricalRatesReady: jest.fn(() => mockHistoricalRatesReady),
  buildBalanceChartHistoricalRateRequests: jest.fn(
    () => mockHistoricalRateRequests,
  ),
  buildHydratedSeriesFromBalanceChartViewModel: jest.fn(
    (viewModel: {__series: any}) => {
      return viewModel.__series;
    },
  ),
  getBalanceChartHistoricalRateCacheKeys: jest.fn(
    () => mockHistoricalRateCacheKeys,
  ),
  getBalanceChartHistoricalRateCacheRevision: jest.fn(() => 'hist-rev'),
}));

jest.mock('./balanceHistoryChartSelection', () => ({
  buildBalanceHistoryChartChangeRowData: jest.fn(
    ({
      displayedAnalysisPoint,
      label,
    }: {
      displayedAnalysisPoint?: {
        totalPnlChange?: number;
        totalPnlPercent?: number;
      };
      label?: string;
    }) =>
      displayedAnalysisPoint
        ? {
            percent: displayedAnalysisPoint.totalPnlPercent ?? 0,
            deltaFiatFormatted: String(
              displayedAnalysisPoint.totalPnlChange ?? 0,
            ),
            rangeLabel: label,
          }
        : undefined,
  ),
  getDisplayedBalanceHistoryAnalysisPoint: jest.fn(
    ({activeSeries}: {activeSeries?: {analysisPoints?: any[]}}) =>
      activeSeries?.analysisPoints?.[activeSeries.analysisPoints.length - 1],
  ),
  getSelectedBalanceHistoryValue: jest.fn(
    ({point}: {point: {value: number}}) => point.value,
  ),
}));

jest.mock('./fiatTimeframes', () => ({
  DEFAULT_BALANCE_CHART_TIMEFRAME: '1D',
  getFiatChartTimeframeOptions: jest.fn(() => [
    {value: '1D', label: '1D'},
    {value: '1W', label: '1W'},
  ]),
  getRangeLabelForFiatTimeframe: jest.fn(
    (_t: unknown, timeframe: string) => timeframe,
  ),
  formatRangeOrSelectedPointLabel: jest.fn(
    ({rangeLabel}: {rangeLabel?: string}) => rangeLabel,
  ),
}));

const mockUseAppDispatch = useAppDispatch as jest.Mock;
const mockUseAppSelector = useAppSelector as jest.Mock;
const mockUsePortfolioBalanceChartScope =
  usePortfolioBalanceChartScope as jest.Mock;
const mockUsePortfolioHistoricalRateDepsCache =
  usePortfolioHistoricalRateDepsCache as jest.Mock;
const mockRunPortfolioBalanceChartViewModelQuery =
  runPortfolioBalanceChartViewModelQuery as jest.Mock;
let mockDispatch: jest.Mock;

const renderAxisLabelOpacity = (
  propName: 'TopAxisLabel' | 'BottomAxisLabel',
) => {
  const AxisLabel = latestInteractiveLineChartProps?.[propName];
  expect(AxisLabel).toBeDefined();

  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<AxisLabel width={300} />);
  });

  const style = renderer.root.findByType(View).props.style;
  const opacityStyle = Array.isArray(style)
    ? style.find(
        styleItem =>
          styleItem && typeof styleItem === 'object' && 'opacity' in styleItem,
      )
    : style;

  return opacityStyle?.opacity;
};

describe('BalanceHistoryChart', () => {
  beforeEach(() => {
    clearBalanceHistoryChartSeriesCache();
    jest.useRealTimers();
    latestInteractiveLineChartProps = undefined;
    latestTimeframeSelectorProps = undefined;
    mockHistoricalRatesReady = true;
    mockHistoricalRateCacheLoading = undefined;
    mockHistoricalRateRequests = [];
    mockHistoricalRateCacheKeys = [];
    mockScheduleImmediately = true;
    mockScheduledChartQueryRuns = [];
    mockUseAppDispatch.mockReset();
    mockDispatch = jest.fn();
    mockUseAppDispatch.mockReturnValue(mockDispatch);
    mockUseAppSelector.mockReset();
    mockUseAppSelector.mockImplementation(selector =>
      selector({
        PORTFOLIO: {
          populateStatus: {
            inProgress: false,
          },
        },
      }),
    );
    mockUsePortfolioHistoricalRateDepsCache.mockReset();
    mockUsePortfolioHistoricalRateDepsCache.mockImplementation(() => {
      const loading =
        mockHistoricalRateCacheLoading ?? !mockHistoricalRatesReady;
      const hasRequests = mockHistoricalRateRequests.some(
        group => group.requests.length > 0,
      );

      return {
        cache: mockHistoricalRatesReady
          ? mockReadyHistoricalRateCache
          : mockPendingHistoricalRateCache,
        depKeys: mockHistoricalRateCacheKeys,
        error: undefined,
        hasRequests,
        loading,
        ready: mockHistoricalRatesReady,
        requestGroups: mockHistoricalRateRequests,
        revision: 'hist-rev',
        shouldWaitForReady: hasRequests && !mockHistoricalRatesReady && loading,
      };
    });
    mockUsePortfolioBalanceChartScope.mockReset();
    mockUsePortfolioBalanceChartScope.mockReturnValue(mockChartScope());
    mockRunPortfolioBalanceChartViewModelQuery.mockReset();
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValue({
      __series: mockOneDaySeries,
    });
  });

  afterEach(() => {
    act(() => {
      for (const renderer of mountedRenderers) {
        renderer.unmount();
      }
      mountedRenderers.clear();
    });
    jest.useRealTimers();
  });

  it('uses the animated graph renderer on the initial render', async () => {
    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.animated).toBe(true);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
  });

  it('reuses an aggregate and its derived wallet series without showing a loader', async () => {
    const aggregateSeries = {
      ...buildMockSeries([
        {
          point: {date: new Date(1_000), value: 100},
          totalFiatBalance: 100,
          totalPnlChange: 0,
          totalPnlPercent: 0,
          byWalletId: {
            'wallet-1': {
              balanceAtomic: '1',
              formattedCryptoBalance: '1',
              fiatBalance: 40,
              remainingCostBasisFiat: 30,
              unrealizedPnlFiat: 10,
              markRate: 40,
              ratePercentChange: 0,
              pnlPercent: 33.33,
            },
            'wallet-2': {
              balanceAtomic: '2',
              formattedCryptoBalance: '2',
              fiatBalance: 60,
              remainingCostBasisFiat: 50,
              unrealizedPnlFiat: 10,
              markRate: 30,
              ratePercentChange: 0,
              pnlPercent: 20,
            },
          },
        },
        {
          point: {date: new Date(1_500), value: 110},
          totalFiatBalance: 110,
          totalPnlChange: 10,
          totalPnlPercent: 10,
          byWalletId: {
            'wallet-1': {
              balanceAtomic: '1',
              formattedCryptoBalance: '1',
              fiatBalance: 45,
              remainingCostBasisFiat: 30,
              unrealizedPnlFiat: 15,
              markRate: 45,
              ratePercentChange: 12.5,
              pnlPercent: 50,
            },
            'wallet-2': {
              balanceAtomic: '2',
              formattedCryptoBalance: '2',
              fiatBalance: 65,
              remainingCostBasisFiat: 50,
              unrealizedPnlFiat: 15,
              markRate: 32.5,
              ratePercentChange: 8.33,
              pnlPercent: 30,
            },
          },
        },
      ]),
      walletFiatBalanceByWalletId: {
        'wallet-1': [40, 45],
        'wallet-2': [60, 65],
      },
      walletRemainingCostBasisFiatByWalletId: {
        'wallet-1': [30, 30],
        'wallet-2': [50, 50],
      },
    };
    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        scopeId: 'aggregate-scope',
        sortedWalletIds: ['wallet-1', 'wallet-2'],
      }),
    );
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
      __series: aggregateSeries,
    });

    let aggregateRenderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      aggregateRenderer = TestRenderer.create(
        <BalanceHistoryChart
          wallets={mockWallets('wallet-1')}
          quoteCurrency="USD"
        />,
      );
    });
    act(() => {
      aggregateRenderer.unmount();
    });

    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        scopeId: 'balance_history_chart:89|USD|0|wallet-1,wallet-2',
        sortedWalletIds: ['wallet-1', 'wallet-2'],
      }),
    );
    let composedRenderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      composedRenderer = TestRenderer.create(
        <BalanceHistoryChart
          wallets={mockWallets('wallet-1')}
          quoteCurrency="USD"
          isBalanceChartDataReadyToQuery={false}
        />,
      );
    });
    expect(
      latestInteractiveLineChartProps.points.map((point: any) => point.value),
    ).toEqual([100, 110]);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    act(() => {
      composedRenderer.unmount();
    });

    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        scopeId: 'balance_history_chart:89|USD|0|wallet-1',
        sortedWalletIds: ['wallet-1'],
      }),
    );

    let walletRenderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      walletRenderer = TestRenderer.create(
        <BalanceHistoryChart
          wallets={mockWallets('wallet-1')}
          quoteCurrency="USD"
          isBalanceChartDataReadyToQuery={false}
        />,
      );
    });

    expect(
      latestInteractiveLineChartProps.points.map((point: any) => point.value),
    ).toEqual([40, 45]);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    act(() => {
      walletRenderer.unmount();
    });
  });

  it('renders a synthetic zero series when requested for an empty history scope', async () => {
    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({renderZeroBalanceWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).not.toHaveBeenCalled();
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points.length).toBeGreaterThan(1);
    expect(
      latestInteractiveLineChartProps.points.every(
        (point: {value: number}) => point.value === 0,
      ),
    ).toBe(true);
  });

  it('keeps the loader up and skips chart queries until chart data is ready to query', async () => {
    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({
          showLoaderWhenNoSnapshots: true,
          isBalanceChartDataReadyToQuery: false,
        }),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).not.toHaveBeenCalled();
    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
    expect(latestInteractiveLineChartProps.points).toEqual([]);
  });

  it('keeps a cached visible series while chart data readiness revalidates', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          showLoaderWhenNoSnapshots: true,
          isBalanceChartDataReadyToQuery: false,
        }),
      );
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.hideLineWhileLoading).toBe(false);
  });

  it('does not show an expired cached series while starting a refresh', async () => {
    jest.useFakeTimers();
    const now = 1_700_000_000_000;
    jest.setSystemTime(now);
    expect(BALANCE_HISTORY_CHART_SERIES_CACHE_TTL_MS).toBe(48 * 60 * 60 * 1000);
    cacheBalanceHistoryChartSeries({
      state: {
        balanceOffset: 0,
        cachedAt: now - BALANCE_HISTORY_CHART_SERIES_CACHE_TTL_MS - 1,
        persistable: true,
        queryRevisionKey: 'expired-revision',
        quoteCurrency: 'USD',
        scopeId: 'balance_history_chart:89|USD|0|wallet-1',
        series: mockOneDaySeries as any,
        seriesSignature: 'expired-series',
        timeframe: '1D',
        walletIds: ['wallet-1'],
      },
    });
    const deferred = createDeferred<{
      __series: typeof mockUpdatedOneDaySeries;
    }>();
    mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
      deferred.promise,
    );

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toEqual([]);
    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
  });

  it('shows a fresh cached series while refreshing it in the background', async () => {
    jest.useFakeTimers();
    const now = 1_700_000_000_000;
    jest.setSystemTime(now);
    cacheBalanceHistoryChartSeries({
      state: {
        balanceOffset: 0,
        cachedAt: now - BALANCE_HISTORY_CHART_SERIES_CACHE_TTL_MS + 1,
        persistable: true,
        queryRevisionKey: 'cached-revision',
        quoteCurrency: 'USD',
        scopeId: 'balance_history_chart:89|USD|0|wallet-1',
        series: mockOneDaySeries as any,
        seriesSignature: 'cached-series',
        timeframe: '1D',
        walletIds: ['wallet-1'],
      },
    });
    const deferred = createDeferred<{
      __series: typeof mockUpdatedOneDaySeries;
    }>();
    mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
      deferred.promise,
    );
    let renderer!: TestRenderer.ReactTestRenderer;

    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    await act(async () => {
      deferred.resolve({__series: mockUpdatedOneDaySeries});
      await deferred.promise;
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockUpdatedOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          isBalanceChartDataReadyToQuery: false,
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockUpdatedOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
  });

  it('renews cache freshness after an equivalent background refresh without replacing graph points', async () => {
    jest.useFakeTimers();
    const initialNow = 1_700_000_000_000;
    const refreshNow = initialNow + 60_000;
    jest.setSystemTime(initialNow);
    cacheBalanceHistoryChartSeries({
      state: {
        balanceOffset: 0,
        cachedAt: initialNow,
        persistable: true,
        queryRevisionKey: 'cached-revision',
        quoteCurrency: 'USD',
        scopeId: 'balance_history_chart:89|USD|0|wallet-1',
        series: mockOneDaySeries as any,
        seriesSignature: 'cached-series',
        timeframe: '1D',
        walletIds: ['wallet-1'],
      },
    });
    const lookup = {
      walletIds: ['wallet-1'],
      quoteCurrency: 'USD',
      balanceOffset: 0,
      timeframe: '1D' as const,
    };
    const initialCachedState = getCachedBalanceHistoryChartSeries(lookup);
    const initialGraphPoints = initialCachedState?.series.graphPoints;
    expect(initialCachedState?.cachedAt).toBe(initialNow);
    expect(initialGraphPoints).toBe(mockOneDaySeries.graphPoints);

    jest.setSystemTime(refreshNow);
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
      __series: mockEquivalentOneDaySeries,
    });

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    const refreshedCachedState = getCachedBalanceHistoryChartSeries(lookup);
    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toBe(initialGraphPoints);
    expect(refreshedCachedState?.series.graphPoints).toBe(initialGraphPoints);
    expect(refreshedCachedState?.cachedAt).toBe(refreshNow);
  });

  it('preserves an already visible series while chart data is not ready when requested', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    const onSelectedBalanceChange = jest.fn();

    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({
          showLoaderWhenNoSnapshots: true,
          onSelectedBalanceChange,
        }),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          showLoaderWhenNoSnapshots: false,
          isBalanceChartDataReadyToQuery: false,
          preserveVisibleSeriesWhileNotReady: true,
          onSelectedBalanceChange,
        }),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.hideLineWhileLoading).toBe(false);
    expect(latestInteractiveLineChartProps.enablePanGesture).toBe(true);

    await act(async () => {
      latestInteractiveLineChartProps.onGestureStart();
      latestInteractiveLineChartProps.onPointSelected(mockOneDayPoint);
    });

    expect(onSelectedBalanceChange).toHaveBeenLastCalledWith(100);
  });

  it('defers a stale-preserved timeframe switch until chart data is ready', async () => {
    jest.useFakeTimers();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockResolvedValueOnce({__series: mockOneWeekSeries});
    let renderer!: TestRenderer.ReactTestRenderer;

    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          showLoaderWhenNoSnapshots: false,
          isBalanceChartDataReadyToQuery: false,
          preserveVisibleSeriesWhileNotReady: true,
        }),
      );
    });

    expect(latestInteractiveLineChartProps.enablePanGesture).toBe(true);

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('1W');
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestTimeframeSelectorProps.selected).toBe('1W');
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.enablePanGesture).toBe(false);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(119);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(true);

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          showLoaderWhenNoSnapshots: true,
          isBalanceChartDataReadyToQuery: true,
        }),
      );
      await Promise.resolve();
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(
      mockRunPortfolioBalanceChartViewModelQuery.mock.calls[1][0].timeframe,
    ).toBe('1W');
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.enablePanGesture).toBe(true);
  });

  it('fades out the axis labels for a zero balance interval', async () => {
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValue({
      __series: mockZeroBalanceSeries,
    });

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockZeroBalanceSeries.graphPoints,
    );
    expect(
      latestInteractiveLineChartProps.firstPointGuideLineOpacity.value,
    ).toBe(0);
    expect(renderAxisLabelOpacity('TopAxisLabel')).toBe(0);
    expect(renderAxisLabelOpacity('BottomAxisLabel')).toBe(0);
  });

  it('fades the axis labels back in when the visible interval is non-zero', async () => {
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockZeroBalanceSeries})
      .mockResolvedValueOnce({__series: mockOneWeekSeries});

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(renderAxisLabelOpacity('TopAxisLabel')).toBe(0);
    expect(renderAxisLabelOpacity('BottomAxisLabel')).toBe(0);
    expect(
      latestInteractiveLineChartProps.firstPointGuideLineOpacity.value,
    ).toBe(0);

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('1W');
      await Promise.resolve();
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );
    expect(
      latestInteractiveLineChartProps.firstPointGuideLineOpacity.value,
    ).toBe(1);
    expect(renderAxisLabelOpacity('TopAxisLabel')).toBe(1);
    expect(renderAxisLabelOpacity('BottomAxisLabel')).toBe(1);
  });

  it('defers the initial chart query until after the first visible render window', async () => {
    mockScheduleImmediately = false;

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).not.toHaveBeenCalled();
    expect(latestInteractiveLineChartProps.points).toEqual([]);
    expect(latestInteractiveLineChartProps.isLoading).toBe(true);

    await act(async () => {
      await mockScheduledChartQueryRuns.shift()?.();
      await Promise.resolve();
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
  });

  it('pauses chart work while disabled and preserves the visible series', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    const pendingQuery = createDeferred<{
      __series: typeof mockUpdatedOneDaySeries;
    }>();
    mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
      pendingQuery.promise,
    );
    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({chartDataRevisionSig: 'chart-rev-2'}),
    );

    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          enabled: false,
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    expect(mockUsePortfolioBalanceChartScope).toHaveBeenLastCalledWith(
      expect.objectContaining({enabled: false}),
    );
    expect(mockUsePortfolioHistoricalRateDepsCache).toHaveBeenLastCalledWith(
      expect.objectContaining({enabled: false}),
    );

    await act(async () => {
      pendingQuery.resolve({__series: mockUpdatedOneDaySeries});
      await pendingQuery.promise;
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
  });

  it('commits a runtime series without dispatching chart state updates', async () => {
    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('renders a runtime series for default no-loader callers', async () => {
    await act(async () => {
      TestRenderer.create(balanceHistoryChart());
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps).toBeDefined();
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
  });

  it('avoids flashing the loader when an uncached timeframe switch resolves before the pending overlay delay', async () => {
    jest.useFakeTimers();
    const deferred = createDeferred<{__series: typeof mockOneWeekSeries}>();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockReturnValue(deferred.promise);

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('1W');
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.animated).toBe(true);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      jest.advanceTimersByTime(100);
      deferred.resolve({__series: mockOneWeekSeries});
      await deferred.promise;
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.animated).toBe(true);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );
  });

  it('shows the delayed loader over the previous series during a slow uncached timeframe switch', async () => {
    jest.useFakeTimers();
    const deferred = createDeferred<{__series: typeof mockOneWeekSeries}>();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockReturnValue(deferred.promise);

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('1W');
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      jest.advanceTimersByTime(119);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
    expect(latestInteractiveLineChartProps.animated).toBe(true);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      deferred.resolve({__series: mockOneWeekSeries});
      await deferred.promise;
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );
  });

  it('keeps the previous series visible and shows the delayed loader while a pending historical timeframe hydrates', async () => {
    jest.useFakeTimers();

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    mockHistoricalRatesReady = false;
    mockHistoricalRateRequests = [
      {
        quoteCurrency: 'USD',
        requests: [{coin: 'btc', intervals: ['1W']}],
      },
    ];
    mockHistoricalRateCacheKeys = ['USD:BTC:1W'];

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('1W');
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(1);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      jest.advanceTimersByTime(119);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    mockHistoricalRatesReady = true;
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
      __series: mockOneWeekSeries,
    });

    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );
  });

  it('does not rerun or flash the loader for a ready ALL-backed timeframe when rate loading pulses', async () => {
    jest.useFakeTimers();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockResolvedValueOnce({__series: mockOneWeekSeries});
    mockHistoricalRateRequests = [
      {
        quoteCurrency: 'USD',
        requests: [{coin: 'btc', intervals: ['3M']}],
      },
    ];
    mockHistoricalRateCacheKeys = ['USD:btc:ALL'];

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('3M');
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );

    mockHistoricalRateCacheLoading = true;
    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    await act(async () => {
      jest.advanceTimersByTime(120);
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );

    mockHistoricalRateCacheLoading = false;
    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
  });

  it('keeps the current same-quote timeframe series visible while a new query revision hydrates', async () => {
    jest.useFakeTimers();
    const deferred = createDeferred<{
      __series: typeof mockUpdatedOneDaySeries;
    }>();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockReturnValue(deferred.promise);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        asOfMs: 1235,
        chartDataRevisionSig: 'chart-rev-2',
        currentRatesSignature: 'rates-rev-2',
        currentSpotRatesSignature: 'spot-rev-2',
      }),
    );

    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );
    expect(latestInteractiveLineChartProps.isLoading).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(120);
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    await act(async () => {
      deferred.resolve({__series: mockUpdatedOneDaySeries});
      await deferred.promise;
    });

    expect(latestInteractiveLineChartProps.isLoading).toBe(false);
    expect(latestInteractiveLineChartProps.points).toBe(
      mockUpdatedOneDaySeries.graphPoints,
    );
  });

  it('does not keep the previous series visible across a quote change while the new quote hydrates', async () => {
    const deferred = createDeferred<{__series: typeof mockOneWeekSeries}>();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockReturnValue(deferred.promise);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        asOfMs: 1235,
        chartDataRevisionSig: 'chart-rev-eur',
        currentRatesSignature: 'rates-rev-eur',
        currentSpotRatesSignature: 'spot-rev-eur',
        quoteCurrency: 'EUR',
        scopeId: 'balance_history_chart:89|EUR|0|wallet-1',
      }),
    );

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          quoteCurrency: 'EUR',
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
    expect(latestInteractiveLineChartProps.points).toEqual([]);

    await act(async () => {
      deferred.resolve({__series: mockOneWeekSeries});
      await deferred.promise;
    });
  });

  it('does not keep the previous series visible across a scope change while the new scope hydrates', async () => {
    const deferred = createDeferred<{__series: typeof mockOneWeekSeries}>();
    mockRunPortfolioBalanceChartViewModelQuery
      .mockResolvedValueOnce({__series: mockOneDaySeries})
      .mockReturnValue(deferred.promise);

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneDaySeries.graphPoints,
    );

    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        asOfMs: 1235,
        chartDataRevisionSig: 'chart-rev-wallet-2',
        currentRatesSignature: 'rates-rev-wallet-2',
        currentSpotRatesSignature: 'spot-rev-wallet-2',
        scopeId: 'balance_history_chart:89|USD|0|wallet-2',
        sortedWalletIds: ['wallet-2'],
        storedWalletRequestSig: 'wallet-req-2',
        storedWallets: [
          {
            summary: {
              walletId: 'wallet-2',
            },
          },
        ],
      }),
    );

    await act(async () => {
      renderer.update(
        balanceHistoryChart({
          wallets: mockWallets('wallet-2'),
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(2);
    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
    expect(latestInteractiveLineChartProps.points).toEqual([]);

    await act(async () => {
      deferred.resolve({__series: mockOneWeekSeries});
      await deferred.promise;
    });
  });

  it('updates points, change row, and displayed balance from a completed view model', async () => {
    const deferred = createDeferred<{__series: typeof mockOneWeekSeries}>();
    const onChangeRowData = jest.fn();
    const onDisplayedAnalysisPointChange = jest.fn();
    mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
      deferred.promise,
    );

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({
          initialSelectedTimeframe: '1W',
          onChangeRowData,
          onDisplayedAnalysisPointChange,
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    expect(latestInteractiveLineChartProps.points).toEqual([]);

    await act(async () => {
      deferred.resolve({__series: mockOneWeekSeries});
      await deferred.promise;
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockOneWeekSeries.graphPoints,
    );
    expect(onDisplayedAnalysisPointChange).toHaveBeenLastCalledWith({
      timestamp: mockOneWeekEndPoint.date.getTime(),
      totalFiatBalance: 155,
      totalPnlChange: 25,
      totalPnlPercent: 16,
      totalCryptoBalanceFormatted: '1.55',
    });
    expect(onChangeRowData).toHaveBeenLastCalledWith({
      percent: 16,
      deltaFiatFormatted: '25',
      rangeLabel: '1W',
    });
  });

  it('reports which wallets the visible series has data for', async () => {
    const onChartedWalletIdsChange = jest.fn();
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
      __series: {
        ...mockOneWeekSeries,
        walletFiatBalanceByWalletId: {
          'wallet-2': [60, 65],
          'wallet-1': [40, 45],
          'wallet-empty': [0, 0],
        },
      },
    });

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({
          initialSelectedTimeframe: '1W',
          onChartedWalletIdsChange,
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    expect(onChartedWalletIdsChange).toHaveBeenLastCalledWith([
      'wallet-1',
      'wallet-2',
    ]);
  });

  it('preserves graph points reference after a runtime refresh with equivalent points', async () => {
    const deferred = createDeferred<{
      __series: typeof mockUpdatedOneDaySeries;
    }>();
    mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
      deferred.promise,
    );

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    await act(async () => {
      deferred.resolve({__series: mockUpdatedOneDaySeries});
      await deferred.promise;
    });

    const runtimeGraphPoints = latestInteractiveLineChartProps.points;
    expect(runtimeGraphPoints).toBe(mockUpdatedOneDaySeries.graphPoints);
    expect(mockDispatch).not.toHaveBeenCalled();

    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
      __series: mockEquivalentUpdatedOneDaySeries,
    });
    mockUsePortfolioBalanceChartScope.mockReturnValue(mockChartScope());

    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    expect(latestInteractiveLineChartProps.points).toBe(runtimeGraphPoints);
  });

  it('preserves the graph points reference for equivalent runtime candidates', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    const initialGraphPoints = latestInteractiveLineChartProps.points;

    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
      __series: mockEquivalentOneDaySeries,
    });
    mockUsePortfolioBalanceChartScope.mockReturnValue(
      mockChartScope({
        asOfMs: 1235,
        chartDataRevisionSig: 'chart-rev-2',
        currentRatesSignature: 'rates-rev-2',
        currentSpotRatesSignature: 'spot-rev-2',
      }),
    );

    await act(async () => {
      renderer.update(balanceHistoryChart({showLoaderWhenNoSnapshots: true}));
    });

    expect(latestInteractiveLineChartProps.points).toBe(initialGraphPoints);
  });

  it('clears selection and reports timeframe changes from the display model', async () => {
    const onSelectedBalanceChange = jest.fn();
    const onSelectedTimeframeChange = jest.fn();
    const onSelectionActiveChange = jest.fn();

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({
          onSelectedBalanceChange,
          onSelectedTimeframeChange,
          onSelectionActiveChange,
          showLoaderWhenNoSnapshots: true,
        }),
      );
    });

    await act(async () => {
      latestInteractiveLineChartProps.onGestureStart();
      latestInteractiveLineChartProps.onPointSelected(mockOneDayPoint);
    });

    expect(onSelectedBalanceChange).toHaveBeenLastCalledWith(
      mockOneDayPoint.value,
    );
    expect(onSelectionActiveChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      latestTimeframeSelectorProps.onSelect('1W');
    });

    expect(onSelectedTimeframeChange).toHaveBeenCalledWith('1W');
    expect(onSelectedBalanceChange).toHaveBeenLastCalledWith(undefined);
    expect(onSelectionActiveChange).toHaveBeenCalledWith(false);
  });

  it('keeps the chart shell mounted with a loader when wallets exist but no series is ready', async () => {
    const deferred = createDeferred<{
      __series: typeof mockUpdatedOneDaySeries;
    }>();
    mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
      deferred.promise,
    );

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps).toBeDefined();
    expect(latestInteractiveLineChartProps.points).toEqual([]);
    expect(latestInteractiveLineChartProps.isLoading).toBe(true);
    expect(latestInteractiveLineChartProps.hideLineWhileLoading).toBe(true);
  });

  it('displays view models started during populate', async () => {
    mockUseAppSelector.mockImplementation(selector =>
      selector({
        PORTFOLIO: {
          populateStatus: {
            inProgress: true,
          },
        },
      }),
    );
    mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValue({
      __series: mockUpdatedOneDaySeries,
    });

    await act(async () => {
      TestRenderer.create(
        balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
      );
    });

    expect(latestInteractiveLineChartProps.points).toBe(
      mockUpdatedOneDaySeries.graphPoints,
    );
    expect(mockDispatch).not.toHaveBeenCalled();
  });
  describe('ghost line loading states', () => {
    it('renders the drawing skeleton with populate counts in place of the chart until the first line arrives', async () => {
      const deferred = createDeferred<{__series: typeof mockOneDaySeries}>();
      mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
        deferred.promise,
      );

      await act(async () => {
        TestRenderer.create(
          balanceHistoryChart({
            showLoaderWhenNoSnapshots: true,
            populateProgress: {completed: 2, total: 7},
          }),
        );
      });

      const placeholder = latestInteractiveLineChartProps.placeholder;
      expect(placeholder?.type).toBe(BalanceChartSkeleton);
      expect(placeholder.props.variant).toBe('drawing');
      expect(placeholder.props.caption.type).toBe(BalanceChartPopulateCaption);
      expect(placeholder.props.caption.props).toEqual({
        completed: 2,
        total: 7,
      });
      expect(latestInteractiveLineChartProps.isLoading).toBe(true);
      expect(latestInteractiveLineChartProps.hideLineWhileLoading).toBe(true);

      await act(async () => {
        deferred.resolve({__series: mockOneDaySeries});
        await deferred.promise;
      });

      expect(latestInteractiveLineChartProps.placeholder).toBeNull();
      expect(latestInteractiveLineChartProps.isLoading).toBe(false);
      expect(latestInteractiveLineChartProps.points).toBe(
        mockOneDaySeries.graphPoints,
      );
    });

    it('falls back to the bare skeleton when populate counts are unknown', async () => {
      mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
        createDeferred().promise,
      );

      await act(async () => {
        TestRenderer.create(
          balanceHistoryChart({showLoaderWhenNoSnapshots: true}),
        );
      });

      const placeholder = latestInteractiveLineChartProps.placeholder;
      expect(placeholder?.type).toBe(BalanceChartSkeleton);
      expect(placeholder.props.caption).toBeUndefined();
    });

    it('keeps the previous line dimmed with no skeleton or overlay while a slow range switch loads', async () => {
      jest.useFakeTimers();
      const deferred = createDeferred<{__series: typeof mockOneWeekSeries}>();
      mockRunPortfolioBalanceChartViewModelQuery
        .mockResolvedValueOnce({__series: mockOneDaySeries})
        .mockReturnValue(deferred.promise);

      await act(async () => {
        TestRenderer.create(
          balanceHistoryChart({
            showLoaderWhenNoSnapshots: true,
            populateProgress: {completed: 1, total: 3},
          }),
        );
      });
      await act(async () => {
        latestTimeframeSelectorProps.onSelect('1W');
      });
      await act(async () => {
        jest.advanceTimersByTime(120);
      });

      expect(latestInteractiveLineChartProps.isLoading).toBe(true);
      expect(latestInteractiveLineChartProps.hideLineWhileLoading).toBe(false);
      expect(latestInteractiveLineChartProps.placeholder).toBeNull();
      expect(latestInteractiveLineChartProps.points).toBe(
        mockOneDaySeries.graphPoints,
      );
    });

    it('shows the static error state with Retry instead of disappearing when the first query fails', async () => {
      const onErrorStateChange = jest.fn();
      mockRunPortfolioBalanceChartViewModelQuery.mockRejectedValueOnce(
        new Error('history unavailable'),
      );

      await act(async () => {
        TestRenderer.create(
          // Default props: before this change the chart returned null here.
          balanceHistoryChart({onErrorStateChange}),
        );
      });

      const placeholder = latestInteractiveLineChartProps?.placeholder;
      expect(placeholder?.type).toBe(BalanceChartSkeleton);
      expect(placeholder.props.variant).toBe('static');
      expect(placeholder.props.isLoading).toBe(false);
      expect(placeholder.props.caption.type).toBe(BalanceChartErrorCaption);
      expect(latestInteractiveLineChartProps.isLoading).toBe(false);
      expect(onErrorStateChange).toHaveBeenLastCalledWith(true);

      mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValue({
        __series: mockOneDaySeries,
      });
      await act(async () => {
        placeholder.props.caption.props.onRetry();
      });

      expect(mockDispatch).toHaveBeenCalledWith({
        type: 'mockMaybePopulatePortfolioForWallets',
        args: {
          walletIds: ['wallet-1'],
          quoteCurrency: 'USD',
          forceRetryQuarantined: true,
        },
      });
      expect(mockRunPortfolioBalanceChartViewModelQuery).toHaveBeenCalledTimes(
        2,
      );
      expect(latestInteractiveLineChartProps.placeholder).toBeNull();
      expect(latestInteractiveLineChartProps.points).toBe(
        mockOneDaySeries.graphPoints,
      );
      expect(onErrorStateChange).toHaveBeenLastCalledWith(false);
    });

    it('never surfaces a stale refresh error for a new scope while its first query is pending', async () => {
      const onErrorStateChange = jest.fn();
      const placeholderVariants: unknown[] = [];
      mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
        __series: mockOneDaySeries,
      });
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(
          balanceHistoryChart({onErrorStateChange}),
        );
      });

      // A background refresh of scope A fails while its line stays visible.
      mockRunPortfolioBalanceChartViewModelQuery.mockRejectedValueOnce(
        new Error('refresh failed'),
      );
      mockUsePortfolioBalanceChartScope.mockReturnValue(
        mockChartScope({chartDataRevisionSig: 'chart-rev-2'}),
      );
      await act(async () => {
        renderer.update(balanceHistoryChart({onErrorStateChange}));
      });
      expect(latestInteractiveLineChartProps.points).toBe(
        mockOneDaySeries.graphPoints,
      );

      // Switch to scope B, which has no line yet and a pending first query.
      mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
        createDeferred().promise,
      );
      mockUsePortfolioBalanceChartScope.mockReturnValue(
        mockChartScope({
          scopeId: 'balance_history_chart:89|USD|0|wallet-2',
          sortedWalletIds: ['wallet-2'],
          storedWallets: [{summary: {walletId: 'wallet-2'}}],
        }),
      );
      await act(async () => {
        renderer.update(
          balanceHistoryChart({
            wallets: mockWallets('wallet-2'),
            onErrorStateChange: (value: boolean) => {
              placeholderVariants.push(
                latestInteractiveLineChartProps?.placeholder?.props?.variant,
              );
              onErrorStateChange(value);
            },
          }),
        );
      });

      expect(onErrorStateChange).not.toHaveBeenCalledWith(true);
      expect(placeholderVariants).not.toContain('static');
      expect(latestInteractiveLineChartProps.placeholder?.props.variant).toBe(
        'drawing',
      );
    });

    it('masks the error state while chart data is not ready to query', async () => {
      const onErrorStateChange = jest.fn();
      mockRunPortfolioBalanceChartViewModelQuery.mockRejectedValueOnce(
        new Error('history unavailable'),
      );
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(
          balanceHistoryChart({onErrorStateChange}),
        );
      });
      expect(
        latestInteractiveLineChartProps.placeholder?.props.caption.type,
      ).toBe(BalanceChartErrorCaption);

      await act(async () => {
        renderer.update(
          balanceHistoryChart({
            onErrorStateChange,
            isBalanceChartDataReadyToQuery: false,
          }),
        );
      });

      const placeholder = latestInteractiveLineChartProps.placeholder;
      expect(placeholder?.type).toBe(BalanceChartSkeleton);
      expect(placeholder.props.variant).toBe('drawing');
      expect(placeholder.props.isLoading).toBeUndefined();
      expect(onErrorStateChange).toHaveBeenLastCalledWith(false);
    });

    it('uses a static loading skeleton when the screen asks for one', async () => {
      mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
        createDeferred().promise,
      );

      await act(async () => {
        TestRenderer.create(
          balanceHistoryChart({
            showLoaderWhenNoSnapshots: true,
            skeletonVariant: 'static',
          }),
        );
      });

      const placeholder = latestInteractiveLineChartProps.placeholder;
      expect(placeholder?.type).toBe(BalanceChartSkeleton);
      expect(placeholder.props.variant).toBe('static');
      // Still a loading skeleton (announced as progress), not the error one.
      expect(placeholder.props.isLoading).toBeUndefined();
    });

    it('hides the populate and error captions when hideSkeletonCaption is set', async () => {
      mockRunPortfolioBalanceChartViewModelQuery.mockReturnValue(
        createDeferred().promise,
      );
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(
          balanceHistoryChart({
            showLoaderWhenNoSnapshots: true,
            populateProgress: {completed: 1, total: 4},
            hideSkeletonCaption: true,
          }),
        );
      });
      expect(
        latestInteractiveLineChartProps.placeholder?.props.caption,
      ).toBeUndefined();
      act(() => renderer.unmount());
      mountedRenderers.delete(renderer);

      mockRunPortfolioBalanceChartViewModelQuery.mockRejectedValueOnce(
        new Error('history unavailable'),
      );
      await act(async () => {
        TestRenderer.create(balanceHistoryChart({hideSkeletonCaption: true}));
      });
      const placeholder = latestInteractiveLineChartProps.placeholder;
      expect(placeholder?.props.variant).toBe('static');
      expect(placeholder.props.caption).toBeUndefined();
    });

    it('keeps the existing line instead of the error state when a refresh fails', async () => {
      mockRunPortfolioBalanceChartViewModelQuery.mockResolvedValueOnce({
        __series: mockOneDaySeries,
      });
      let renderer!: TestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = TestRenderer.create(balanceHistoryChart());
      });

      mockRunPortfolioBalanceChartViewModelQuery.mockRejectedValueOnce(
        new Error('refresh failed'),
      );
      mockUsePortfolioBalanceChartScope.mockReturnValue(
        mockChartScope({chartDataRevisionSig: 'chart-rev-2'}),
      );
      await act(async () => {
        renderer.update(balanceHistoryChart());
      });

      expect(latestInteractiveLineChartProps.placeholder).toBeNull();
      expect(latestInteractiveLineChartProps.points).toBe(
        mockOneDaySeries.graphPoints,
      );
    });
  });
});
