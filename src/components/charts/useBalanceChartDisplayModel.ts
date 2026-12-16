import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {GraphPoint} from 'react-native-graph';
import type {FiatRateInterval} from '../../store/rate/rate.models';
import {FIAT_RATE_SERIES_TARGET_POINTS} from '../../store/rate/rate.models';
import {HISTORIC_RATES_CACHE_DURATION} from '../../constants/wallet';
import type {HydratedBalanceChartSeries} from '../../utils/portfolio/chartCache';
import {
  buildBalanceHistoryChartChangeRowData,
  getDisplayedBalanceHistoryAnalysisPoint,
  getSelectedBalanceHistoryValue,
  type ChangeRowData,
} from './balanceHistoryChartSelection';
import {
  formatRangeOrSelectedPointLabel,
  getRangeLabelForFiatTimeframe,
} from './fiatTimeframes';
import {getFiatTimeframeWindowMs} from '../../utils/fiatTimeframes';
import {runPortfolioBalanceChartViewModelQuery} from '../../portfolio/ui/common';
import type {PortfolioBalanceChartScope} from '../../portfolio/ui/hooks/usePortfolioBalanceChartScope';
import usePortfolioHistoricalRateDepsCache from '../../portfolio/ui/hooks/usePortfolioHistoricalRateDepsCache';
import haptic from '../haptic-feedback/haptic';
import {buildHydratedSeriesFromBalanceChartViewModel} from '../../utils/portfolio/balanceChartData';
import type {PnlAnalysisPoint} from '../../portfolio/core/pnl/analysisStreaming';
import {scheduleAfterInteractionsAndFrames} from '../../utils/scheduleAfterInteractionsAndFrames';
import {
  cacheBalanceHistoryChartSeries,
  useCachedBalanceHistoryChartSeries,
  type CachedBalanceChartSeriesState,
} from './balanceHistoryChartSeriesCache';

type VisibleSeriesState = CachedBalanceChartSeriesState;

type VisibleSeriesCandidate = Omit<VisibleSeriesState, 'seriesSignature'>;

export type BalanceChartCallbackAnalysisPoint = {
  timestamp?: number;
  totalFiatBalance?: number;
  totalPnlChange?: number;
  totalPnlPercent?: number;
  totalCryptoBalanceFormatted?: string;
};

type BalanceChartCallbackChangeRowData = ChangeRowData;

export type UseBalanceChartDisplayModelArgs = {
  enabled?: boolean;
  scope: PortfolioBalanceChartScope;
  initialSelectedTimeframe: FiatRateInterval;
  balanceOffset: number;
  showLoaderWhenNoSnapshots: boolean;
  renderZeroBalanceWhenNoSnapshots: boolean;
  isBalanceChartDataReadyToQuery?: boolean;
  preserveVisibleSeriesWhileNotReady?: boolean;
  t: (key: string) => string;
  onSelectedBalanceChange?: (balance?: number) => void;
  onChangeRowData?: (data?: BalanceChartCallbackChangeRowData) => void;
  onDisplayedAnalysisPointChange?: (
    point?: BalanceChartCallbackAnalysisPoint,
  ) => void;
  onSelectedTimeframeChange?: (timeframe: FiatRateInterval) => void;
  onSelectionActiveChange?: (active: boolean) => void;
};

export type BalanceChartDisplayModel = {
  selectedTimeframe: FiatRateInterval;
  onTimeframeSelect: (timeframe: FiatRateInterval) => void;
  visibleSeries?: HydratedBalanceChartSeries;
  visibleTimeframe: FiatRateInterval;
  visibleQuoteCurrency: string;
  isLoading: boolean;
  /**
   * No line can be shown yet and data is still on its way: render the ghost
   * line skeleton in place of the chart.
   */
  showSkeleton: boolean;
  /**
   * A previous line is on screen while a different series is pending (after
   * PENDING_CHART_OVERLAY_DELAY_MS, so quick cached switches do not flicker):
   * dim the existing line and block gestures, no overlay.
   */
  isRefreshing: boolean;
  /** The chart query failed and there is no line to fall back to. */
  showErrorState: boolean;
  /** Re-runs the chart query for the current scope/timeframe. */
  retry: () => void;
  error?: Error;
  selectedPoint?: GraphPoint;
  displayedAnalysisPoint?: PnlAnalysisPoint;
  displayedChangeRowData?: ChangeRowData;
  hasRenderableSeries: boolean;
  hasAnyWallets: boolean;
  queryRevisionKey: string;
  onGestureStarted: () => void;
  onGestureEnded: () => void;
  onPointSelected: (point: GraphPoint) => void;
};

const PENDING_CHART_OVERLAY_DELAY_MS = 120;
const ZERO_BALANCE_ALL_TIME_WINDOW_MS = 5 * 365 * 24 * 60 * 60 * 1000;

const getFinitePointTimestamp = (point: GraphPoint | undefined): number => {
  const timestamp = point?.date?.getTime?.();
  return typeof timestamp === 'number' && Number.isFinite(timestamp)
    ? timestamp
    : 0;
};

const getFinitePointValue = (point: GraphPoint | undefined): number => {
  const value = point?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
};

export const getBalanceChartSeriesSignature = ({
  series,
  timeframe,
  quoteCurrency,
  queryRevisionKey,
  scopeId,
}: {
  series: HydratedBalanceChartSeries;
  timeframe: FiatRateInterval;
  quoteCurrency: string;
  queryRevisionKey: string;
  scopeId: string;
}): string => {
  const points = series.graphPoints || [];
  const firstPoint = points[0];
  const lastPoint = points.length ? points[points.length - 1] : undefined;

  return [
    scopeId,
    timeframe,
    quoteCurrency,
    queryRevisionKey,
    String(points.length),
    String(getFinitePointTimestamp(firstPoint)),
    String(getFinitePointValue(firstPoint)),
    String(getFinitePointTimestamp(lastPoint)),
    String(getFinitePointValue(lastPoint)),
  ].join('|');
};

export const areGraphPointsEquivalent = (
  left?: GraphPoint[],
  right?: GraphPoint[],
): boolean => {
  if (left === right) {
    return true;
  }
  if (!left || !right || left.length !== right.length) {
    return false;
  }

  return left.every(
    (point, index) =>
      point?.date?.getTime?.() === right[index]?.date?.getTime?.() &&
      point?.value === right[index]?.value,
  );
};

const preserveGraphPointsWhenEquivalent = (
  previous: HydratedBalanceChartSeries | undefined,
  next: HydratedBalanceChartSeries,
): HydratedBalanceChartSeries => {
  return !previous ||
    !areGraphPointsEquivalent(previous.graphPoints, next.graphPoints)
    ? next
    : {
        ...next,
        graphPoints: previous.graphPoints,
        minPoint: previous.minPoint,
        maxPoint: previous.maxPoint,
      };
};

const buildZeroBalanceSeries = (args: {
  asOfMs?: number;
  timeframe: FiatRateInterval;
  walletIds?: string[];
}): HydratedBalanceChartSeries => {
  const endMs =
    typeof args.asOfMs === 'number' && Number.isFinite(args.asOfMs)
      ? args.asOfMs
      : Date.now();
  const windowMs =
    getFiatTimeframeWindowMs(args.timeframe) || ZERO_BALANCE_ALL_TIME_WINDOW_MS;
  const pointCount = Math.max(2, FIAT_RATE_SERIES_TARGET_POINTS);
  const startMs = endMs - windowMs;
  const stepMs = windowMs / (pointCount - 1);
  const graphPoints = Array.from({length: pointCount}, (_, index) => ({
    date: new Date(Math.round(startMs + stepMs * index)),
    value: 0,
  }));
  const analysisPoints = graphPoints.map(point => ({
    timestamp: point.date.getTime(),
    totalCryptoBalanceAtomic: '0',
    totalCryptoBalanceFormatted: '0',
    totalFiatBalance: 0,
    totalRemainingCostBasisFiat: 0,
    totalUnrealizedPnlFiat: 0,
    totalPnlChange: 0,
    totalPnlPercent: 0,
    byWalletId: {},
  }));
  const pointByTimestamp = new Map<number, PnlAnalysisPoint>(
    analysisPoints.map(point => [point.timestamp, point]),
  );
  const walletIds = Array.from(new Set(args.walletIds || []));
  const walletFiatBalanceByWalletId =
    walletIds.length > 1
      ? Object.fromEntries(
          walletIds.map(walletId => [
            walletId,
            new Array<number>(pointCount).fill(0),
          ]),
        )
      : undefined;
  const walletRemainingCostBasisFiatByWalletId =
    walletIds.length > 1
      ? Object.fromEntries(
          walletIds.map(walletId => [
            walletId,
            new Array<number>(pointCount).fill(0),
          ]),
        )
      : undefined;

  return {
    graphPoints,
    analysisPoints,
    pointByTimestamp,
    minIndex: 0,
    maxIndex: 0,
    minPoint: graphPoints[0],
    maxPoint: graphPoints[0],
    walletFiatBalanceByWalletId,
    walletRemainingCostBasisFiatByWalletId,
  };
};

export function useBalanceChartDisplayModel({
  enabled = true,
  scope,
  initialSelectedTimeframe,
  balanceOffset,
  showLoaderWhenNoSnapshots,
  renderZeroBalanceWhenNoSnapshots,
  isBalanceChartDataReadyToQuery = true,
  preserveVisibleSeriesWhileNotReady = false,
  t,
  onSelectedBalanceChange,
  onChangeRowData,
  onDisplayedAnalysisPointChange,
  onSelectedTimeframeChange,
  onSelectionActiveChange,
}: UseBalanceChartDisplayModelArgs): BalanceChartDisplayModel {
  const {
    asOfMs,
    chartDataRevisionSig,
    currentRatesByAssetId,
    currentRatesSignature,
    currentSpotRatesSignature,
    quoteCurrency: committedQueryQuoteCurrency,
    scopeId,
    sortedWalletIds,
    storedWalletRequestSig,
    storedWallets,
  } = scope;
  const hasAnyWallets = storedWallets.some(wallet => {
    const walletId = String(
      wallet?.walletId || wallet?.summary?.walletId || '',
    );
    return !!walletId && !!wallet;
  });

  const [selectedTimeframe, setSelectedTimeframe] = useState<FiatRateInterval>(
    initialSelectedTimeframe,
  );
  const cachedVisibleState = useCachedBalanceHistoryChartSeries({
    walletIds: sortedWalletIds,
    quoteCurrency: committedQueryQuoteCurrency,
    balanceOffset,
    timeframe: selectedTimeframe,
  });
  const [visibleState, setVisibleState] = useState<
    VisibleSeriesState | undefined
  >(cachedVisibleState);
  const [selectedPoint, setSelectedPoint] = useState<GraphPoint | undefined>();
  const [loading, setLoading] = useState(
    hasAnyWallets && !renderZeroBalanceWhenNoSnapshots && !cachedVisibleState,
  );
  const [pendingOverlayVisible, setPendingOverlayVisible] = useState(false);
  // Errors are tagged with the scope/quote they were raised for, so a stale
  // refresh error can never surface for a different scope (e.g. in the render
  // where the scope changes, before the query effect clears it).
  const [errorState, setErrorState] = useState<
    {error: Error; ownerKey: string} | undefined
  >();
  const setError = useCallback(
    (nextError: Error | undefined, ownerKey?: string) => {
      setErrorState(
        nextError && ownerKey ? {error: nextError, ownerKey} : undefined,
      );
    },
    [],
  );
  const [retryNonce, setRetryNonce] = useState(0);

  const activeRequestIdRef = useRef(0);
  const gestureStartedRef = useRef(false);
  const lastHapticPointTsRef = useRef<number | undefined>(undefined);
  const pendingSelectedTimestampRef = useRef<number | undefined>(undefined);
  const shouldPreserveSelectionOnQueryRef = useRef(true);
  const selectedPointRef = useRef<GraphPoint | undefined>(undefined);
  const visibleStateRef = useRef<VisibleSeriesState | undefined>(
    cachedVisibleState,
  );
  const cachedVisibleStateRef = useRef(cachedVisibleState);
  cachedVisibleStateRef.current = cachedVisibleState;
  const onSelectedBalanceChangeRef = useRef(onSelectedBalanceChange);
  const onSelectionActiveChangeRef = useRef(onSelectionActiveChange);
  const animateNextSeriesCommitRef = useRef(false);
  const activeScopeIdentityRef = useRef(
    `${scopeId}|${committedQueryQuoteCurrency}|${selectedTimeframe}`,
  );

  useEffect(() => {
    onSelectedBalanceChangeRef.current = onSelectedBalanceChange;
  }, [onSelectedBalanceChange]);

  useEffect(() => {
    onSelectionActiveChangeRef.current = onSelectionActiveChange;
  }, [onSelectionActiveChange]);

  useEffect(() => {
    selectedPointRef.current = selectedPoint;
  }, [selectedPoint]);

  useEffect(() => {
    visibleStateRef.current = visibleState;
  }, [visibleState]);

  useEffect(() => {
    if (visibleState) {
      cacheBalanceHistoryChartSeries({state: visibleState});
    }
  }, [visibleState]);

  useEffect(() => {
    setSelectedTimeframe(initialSelectedTimeframe);
  }, [initialSelectedTimeframe]);

  useEffect(() => {
    const nextScopeIdentity = `${scopeId}|${committedQueryQuoteCurrency}|${selectedTimeframe}`;
    const scopeIdentityChanged =
      activeScopeIdentityRef.current !== nextScopeIdentity;
    activeScopeIdentityRef.current = nextScopeIdentity;
    let shouldResetSelection = scopeIdentityChanged;
    if (scopeIdentityChanged) {
      if (cachedVisibleState) {
        visibleStateRef.current = cachedVisibleState;
        setVisibleState(cachedVisibleState);
      } else if (
        visibleStateRef.current?.scopeId !== scopeId ||
        visibleStateRef.current?.quoteCurrency !== committedQueryQuoteCurrency
      ) {
        visibleStateRef.current = undefined;
        setVisibleState(undefined);
      }
    } else if (
      cachedVisibleState &&
      (visibleStateRef.current?.scopeId !== scopeId ||
        visibleStateRef.current?.quoteCurrency !==
          committedQueryQuoteCurrency ||
        visibleStateRef.current?.timeframe !== selectedTimeframe)
    ) {
      visibleStateRef.current = cachedVisibleState;
      setVisibleState(cachedVisibleState);
      shouldResetSelection = true;
    }
    if (!shouldResetSelection) {
      return;
    }
    pendingSelectedTimestampRef.current = undefined;
    gestureStartedRef.current = false;
    lastHapticPointTsRef.current = undefined;
    setSelectedPoint(undefined);
    onSelectedBalanceChangeRef.current?.(undefined);
  }, [
    cachedVisibleState,
    committedQueryQuoteCurrency,
    scopeId,
    selectedTimeframe,
  ]);

  const commitVisibleSeries = useCallback(
    (candidate: VisibleSeriesCandidate) => {
      setVisibleState(prev => {
        const candidateSignature = getBalanceChartSeriesSignature(candidate);
        const sameVisibleOwner =
          prev?.scopeId === candidate.scopeId &&
          prev?.quoteCurrency === candidate.quoteCurrency &&
          prev?.timeframe === candidate.timeframe;
        if (
          prev &&
          sameVisibleOwner &&
          areGraphPointsEquivalent(
            prev.series.graphPoints,
            candidate.series.graphPoints,
          ) &&
          prev.seriesSignature === candidateSignature
        ) {
          animateNextSeriesCommitRef.current = false;
          const nextCachedAt =
            typeof candidate.cachedAt === 'number' &&
            Number.isFinite(candidate.cachedAt)
              ? candidate.cachedAt
              : prev.cachedAt;
          const nextPersistable =
            typeof candidate.persistable === 'boolean'
              ? candidate.persistable
              : prev.persistable;
          return nextCachedAt === prev.cachedAt &&
            nextPersistable === prev.persistable
            ? prev
            : {
                ...prev,
                cachedAt: nextCachedAt,
                persistable: nextPersistable,
              };
        }

        const animated =
          animateNextSeriesCommitRef.current &&
          prev?.timeframe !== candidate.timeframe;
        animateNextSeriesCommitRef.current = false;
        const series = animated
          ? candidate.series
          : preserveGraphPointsWhenEquivalent(prev?.series, candidate.series);

        const nextState = {
          ...candidate,
          series,
          seriesSignature: getBalanceChartSeriesSignature({
            ...candidate,
            series,
          }),
        };
        return nextState;
      });
    },
    [],
  );

  const {
    revision: historicalRateCacheRevision,
    shouldWaitForReady: shouldWaitForHistoricalRates,
  } = usePortfolioHistoricalRateDepsCache({
    wallets: storedWallets,
    quoteCurrency: committedQueryQuoteCurrency,
    timeframes: [selectedTimeframe],
    maxAgeMs: HISTORIC_RATES_CACHE_DURATION * 1000,
    enabled:
      enabled &&
      !!committedQueryQuoteCurrency &&
      !renderZeroBalanceWhenNoSnapshots,
  });

  const queryRevisionKey = [
    scopeId,
    selectedTimeframe,
    chartDataRevisionSig,
    storedWalletRequestSig,
    currentRatesSignature,
    currentSpotRatesSignature,
    historicalRateCacheRevision,
  ].join('|');

  const chartQueryArgs = {
    wallets: storedWallets,
    quoteCurrency: committedQueryQuoteCurrency,
    timeframe: selectedTimeframe,
    maxPoints: FIAT_RATE_SERIES_TARGET_POINTS,
    currentRatesByAssetId,
    dataRevisionSig: chartDataRevisionSig,
    walletIds: sortedWalletIds,
    balanceOffset,
    asOfMs,
    summaryCacheRevisionSig: [
      currentSpotRatesSignature,
      historicalRateCacheRevision,
    ].join('|'),
  };
  const chartQueryArgsRef = useRef(chartQueryArgs);
  chartQueryArgsRef.current = chartQueryArgs;

  useEffect(() => {
    if (!enabled) {
      activeRequestIdRef.current += 1;
      return;
    }

    if (!isBalanceChartDataReadyToQuery) {
      const currentCachedVisibleState = cachedVisibleStateRef.current;
      const visibleOwner = currentCachedVisibleState ?? visibleStateRef.current;
      const visibleOwnerMatchesScope =
        visibleOwner?.scopeId === scopeId &&
        visibleOwner?.quoteCurrency === committedQueryQuoteCurrency;
      const selectedTimeframeIsVisible =
        visibleOwnerMatchesScope &&
        visibleOwner?.timeframe === selectedTimeframe;
      const canPreserveVisibleSeries =
        selectedTimeframeIsVisible ||
        (preserveVisibleSeriesWhileNotReady && visibleOwnerMatchesScope);

      activeRequestIdRef.current += 1;
      pendingSelectedTimestampRef.current = undefined;
      gestureStartedRef.current = false;
      lastHapticPointTsRef.current = undefined;
      setSelectedPoint(undefined);
      if (!canPreserveVisibleSeries && !preserveVisibleSeriesWhileNotReady) {
        setVisibleState(undefined);
      } else if (currentCachedVisibleState) {
        setVisibleState(currentCachedVisibleState);
      }
      setLoading(!selectedTimeframeIsVisible);
      setError(undefined);
      onSelectedBalanceChangeRef.current?.(undefined);
      return;
    }

    if (renderZeroBalanceWhenNoSnapshots) {
      commitVisibleSeries({
        series: buildZeroBalanceSeries({
          asOfMs,
          timeframe: selectedTimeframe,
          walletIds: sortedWalletIds,
        }),
        timeframe: selectedTimeframe,
        queryRevisionKey,
        quoteCurrency: committedQueryQuoteCurrency,
        scopeId,
        walletIds: sortedWalletIds,
        balanceOffset,
        persistable: false,
      });
      setLoading(false);
      setError(undefined);
      return;
    }

    if (shouldWaitForHistoricalRates) {
      setLoading(true);
      setError(undefined);
      return;
    }

    const latestChartQueryArgs = chartQueryArgsRef.current;

    if (!latestChartQueryArgs.wallets.length) {
      setLoading(false);
      setError(undefined);
      setVisibleState(undefined);
      return;
    }

    let cancelled = false;
    const requestId = activeRequestIdRef.current + 1;
    activeRequestIdRef.current = requestId;
    setLoading(true);
    setError(undefined);

    const visibleOwner =
      cachedVisibleStateRef.current ?? visibleStateRef.current;
    const shouldDeferQueryStart =
      !visibleOwner ||
      visibleOwner.scopeId !== scopeId ||
      visibleOwner.quoteCurrency !== committedQueryQuoteCurrency;

    const runChartQuery = () => {
      if (cancelled || activeRequestIdRef.current !== requestId) {
        return;
      }

      runPortfolioBalanceChartViewModelQuery(latestChartQueryArgs)
        .then(viewModel => {
          if (cancelled || activeRequestIdRef.current !== requestId) {
            return;
          }

          const hydratedSeries =
            buildHydratedSeriesFromBalanceChartViewModel(viewModel);

          if (!hydratedSeries) {
            setLoading(false);
            return;
          }

          commitVisibleSeries({
            series: hydratedSeries,
            timeframe: latestChartQueryArgs.timeframe,
            queryRevisionKey,
            quoteCurrency: latestChartQueryArgs.quoteCurrency,
            scopeId,
            walletIds: latestChartQueryArgs.walletIds,
            balanceOffset: latestChartQueryArgs.balanceOffset,
            cachedAt: Date.now(),
            persistable: true,
          });
          setLoading(false);
        })
        .catch(err => {
          if (cancelled || activeRequestIdRef.current !== requestId) {
            return;
          }

          setLoading(false);
          setError(
            err instanceof Error ? err : new Error(String(err)),
            `${scopeId}|${latestChartQueryArgs.quoteCurrency}`,
          );
        });
    };

    const scheduledQuery = shouldDeferQueryStart
      ? scheduleAfterInteractionsAndFrames({
          callback: runChartQuery,
          onError: err => {
            if (cancelled || activeRequestIdRef.current !== requestId) {
              return;
            }

            setLoading(false);
            setError(
              err instanceof Error ? err : new Error(String(err)),
              `${scopeId}|${latestChartQueryArgs.quoteCurrency}`,
            );
          },
        })
      : undefined;

    if (!scheduledQuery) {
      runChartQuery();
    }

    return () => {
      cancelled = true;
      scheduledQuery?.cancel();
    };
  }, [
    balanceOffset,
    commitVisibleSeries,
    chartDataRevisionSig,
    committedQueryQuoteCurrency,
    enabled,
    isBalanceChartDataReadyToQuery,
    preserveVisibleSeriesWhileNotReady,
    queryRevisionKey,
    renderZeroBalanceWhenNoSnapshots,
    retryNonce,
    setError,
    shouldWaitForHistoricalRates,
    scopeId,
    sortedWalletIds,
    asOfMs,
    selectedTimeframe,
  ]);

  useEffect(() => {
    shouldPreserveSelectionOnQueryRef.current = false;
    gestureStartedRef.current = false;
    lastHapticPointTsRef.current = undefined;
    pendingSelectedTimestampRef.current = undefined;
    setSelectedPoint(undefined);
    onSelectedBalanceChangeRef.current?.(undefined);
  }, [selectedTimeframe]);

  useEffect(() => {
    const activeSelectedPoint = selectedPointRef.current;
    const visibleOwner = visibleStateRef.current;
    const canPreserveSelection =
      shouldPreserveSelectionOnQueryRef.current &&
      activeSelectedPoint &&
      visibleOwner?.scopeId === scopeId &&
      visibleOwner?.quoteCurrency === committedQueryQuoteCurrency;

    if (canPreserveSelection) {
      pendingSelectedTimestampRef.current = activeSelectedPoint.date.getTime();
    }

    shouldPreserveSelectionOnQueryRef.current = true;
    gestureStartedRef.current = false;
    lastHapticPointTsRef.current = undefined;
    setSelectedPoint(undefined);
    onSelectedBalanceChangeRef.current?.(undefined);
  }, [committedQueryQuoteCurrency, queryRevisionKey, scopeId]);

  const ownedVisibleState =
    visibleState?.scopeId === scopeId &&
    visibleState?.quoteCurrency === committedQueryQuoteCurrency
      ? visibleState
      : undefined;
  const selectedVisibleState =
    ownedVisibleState?.timeframe === selectedTimeframe
      ? ownedVisibleState
      : cachedVisibleState;
  const selectedTimeframeIsVisible =
    selectedVisibleState?.timeframe === selectedTimeframe;
  const canDisplayVisibleState =
    isBalanceChartDataReadyToQuery ||
    preserveVisibleSeriesWhileNotReady ||
    selectedTimeframeIsVisible;
  const activeVisibleState = canDisplayVisibleState
    ? (selectedVisibleState ?? ownedVisibleState)
    : undefined;
  const visibleSeries = activeVisibleState?.series;
  const visibleTimeframe = activeVisibleState?.timeframe ?? selectedTimeframe;
  const visibleQuoteCurrency =
    activeVisibleState?.quoteCurrency ?? committedQueryQuoteCurrency;
  const canInteractWithVisibleSeries =
    isBalanceChartDataReadyToQuery ||
    (!!activeVisibleState &&
      (preserveVisibleSeriesWhileNotReady || selectedTimeframeIsVisible) &&
      activeVisibleState.timeframe === selectedTimeframe);
  const displayedSelectedPoint = canInteractWithVisibleSeries
    ? selectedPoint
    : undefined;

  useEffect(() => {
    onSelectionActiveChangeRef.current?.(!!displayedSelectedPoint);
  }, [displayedSelectedPoint]);

  useEffect(() => {
    const pendingTimestamp = pendingSelectedTimestampRef.current;
    if (
      typeof pendingTimestamp !== 'number' ||
      !Number.isFinite(pendingTimestamp)
    ) {
      return;
    }
    if (!visibleSeries?.graphPoints?.length) {
      return;
    }
    if (!visibleSeries.pointByTimestamp.has(pendingTimestamp)) {
      pendingSelectedTimestampRef.current = undefined;
      return;
    }

    const matchingPoint = visibleSeries.graphPoints.find(
      point => point.date.getTime() === pendingTimestamp,
    );
    if (!matchingPoint) {
      pendingSelectedTimestampRef.current = undefined;
      return;
    }

    pendingSelectedTimestampRef.current = undefined;
    setSelectedPoint(matchingPoint);
    onSelectedBalanceChangeRef.current?.(
      getSelectedBalanceHistoryValue({
        point: matchingPoint,
        activeSeries: visibleSeries,
        balanceOffset,
      }),
    );
  }, [balanceOffset, queryRevisionKey, visibleSeries]);

  const rangeLabel = getRangeLabelForFiatTimeframe(t, visibleTimeframe);

  const firstVisibleTimestamp = visibleSeries?.analysisPoints?.[0]?.timestamp;
  const lastVisibleTimestamp =
    visibleSeries?.analysisPoints?.[
      (visibleSeries.analysisPoints?.length || 1) - 1
    ]?.timestamp;
  const displayedRangeMs =
    typeof firstVisibleTimestamp === 'number' &&
    typeof lastVisibleTimestamp === 'number'
      ? Math.max(0, lastVisibleTimestamp - firstVisibleTimestamp)
      : undefined;

  const displayedAnalysisPoint = getDisplayedBalanceHistoryAnalysisPoint({
    selectedPoint: displayedSelectedPoint,
    activeSeries: visibleSeries,
  });

  const displayedChangeRowData = useMemo<ChangeRowData | undefined>(() => {
    return buildBalanceHistoryChartChangeRowData({
      displayedAnalysisPoint,
      quoteCurrency: visibleQuoteCurrency,
      label: formatRangeOrSelectedPointLabel({
        rangeLabel,
        selectedTimeframe: visibleTimeframe,
        selectedDate: displayedSelectedPoint?.date,
        displayedRangeMs,
      }),
    });
  }, [
    displayedAnalysisPoint,
    displayedRangeMs,
    rangeLabel,
    displayedSelectedPoint?.date,
    visibleQuoteCurrency,
    visibleTimeframe,
  ]);

  useEffect(() => {
    onChangeRowData?.(
      displayedChangeRowData
        ? {
            percent: displayedChangeRowData.percent,
            deltaFiatFormatted: displayedChangeRowData.deltaFiatFormatted,
            rangeLabel: displayedChangeRowData.rangeLabel,
          }
        : undefined,
    );
  }, [displayedChangeRowData, onChangeRowData]);

  useEffect(() => {
    onDisplayedAnalysisPointChange?.(
      displayedAnalysisPoint
        ? {
            timestamp: displayedAnalysisPoint.timestamp,
            totalFiatBalance: displayedAnalysisPoint.totalFiatBalance,
            totalPnlChange: displayedAnalysisPoint.totalPnlChange,
            totalPnlPercent: displayedAnalysisPoint.totalPnlPercent,
            totalCryptoBalanceFormatted:
              displayedAnalysisPoint.totalCryptoBalanceFormatted,
          }
        : undefined,
    );
  }, [displayedAnalysisPoint, onDisplayedAnalysisPointChange]);

  const hasRenderableSeries = (visibleSeries?.graphPoints?.length || 0) >= 2;
  const isDisplayingRequestedSeries =
    hasRenderableSeries && activeVisibleState?.timeframe === selectedTimeframe;
  const shouldDelayPendingOverlay =
    enabled && loading && hasRenderableSeries && !isDisplayingRequestedSeries;

  useEffect(() => {
    if (!shouldDelayPendingOverlay) {
      setPendingOverlayVisible(false);
      return;
    }

    const timeout = setTimeout(() => {
      setPendingOverlayVisible(true);
    }, PENDING_CHART_OVERLAY_DELAY_MS);

    return () => {
      clearTimeout(timeout);
    };
  }, [shouldDelayPendingOverlay]);

  const visibleError =
    isBalanceChartDataReadyToQuery &&
    errorState?.ownerKey === `${scopeId}|${committedQueryQuoteCurrency}`
      ? errorState.error
      : undefined;
  const showErrorState = !hasRenderableSeries && !!visibleError;
  const showSkeleton =
    !hasRenderableSeries &&
    !showErrorState &&
    (!isBalanceChartDataReadyToQuery ||
      loading ||
      (showLoaderWhenNoSnapshots && hasAnyWallets));
  const isRefreshing = hasRenderableSeries && pendingOverlayVisible;

  const retry = useCallback(() => {
    setRetryNonce(nonce => nonce + 1);
  }, []);

  const onGestureStarted = useCallback(() => {
    if (!hasRenderableSeries) {
      return;
    }

    gestureStartedRef.current = true;
    lastHapticPointTsRef.current = undefined;
    haptic('impactLight');
  }, [hasRenderableSeries]);

  const onGestureEnded = useCallback(() => {
    if (!gestureStartedRef.current && !selectedPoint) {
      return;
    }

    gestureStartedRef.current = false;
    lastHapticPointTsRef.current = undefined;
    setSelectedPoint(undefined);
    onSelectedBalanceChangeRef.current?.(undefined);
    haptic('impactLight');
  }, [selectedPoint]);

  const onPointSelected = useCallback(
    (point: GraphPoint) => {
      if (
        !canInteractWithVisibleSeries ||
        !visibleSeries ||
        !gestureStartedRef.current
      ) {
        return;
      }

      const pointTs = point.date.getTime();

      setSelectedPoint(point);
      onSelectedBalanceChangeRef.current?.(
        getSelectedBalanceHistoryValue({
          point,
          activeSeries: visibleSeries,
          balanceOffset,
        }),
      );

      if (lastHapticPointTsRef.current !== pointTs) {
        haptic('impactLight');
        lastHapticPointTsRef.current = pointTs;
      }
    },
    [balanceOffset, canInteractWithVisibleSeries, visibleSeries],
  );

  const onTimeframeSelect = useCallback(
    (timeframe: FiatRateInterval) => {
      if (timeframe === selectedTimeframe) {
        return;
      }

      setSelectedPoint(undefined);
      onSelectedBalanceChangeRef.current?.(undefined);
      onSelectionActiveChangeRef.current?.(false);
      animateNextSeriesCommitRef.current = true;
      onSelectedTimeframeChange?.(timeframe);
      setSelectedTimeframe(timeframe);
    },
    [onSelectedTimeframeChange, selectedTimeframe],
  );

  return {
    selectedTimeframe,
    onTimeframeSelect,
    visibleSeries,
    visibleTimeframe,
    visibleQuoteCurrency,
    isLoading:
      (loading && !isDisplayingRequestedSeries) ||
      (!hasRenderableSeries &&
        !isBalanceChartDataReadyToQuery &&
        !canInteractWithVisibleSeries),
    showSkeleton,
    isRefreshing,
    showErrorState,
    retry,
    error: visibleError,
    selectedPoint: displayedSelectedPoint,
    displayedAnalysisPoint,
    displayedChangeRowData,
    hasRenderableSeries,
    hasAnyWallets,
    queryRevisionKey,
    onGestureStarted,
    onGestureEnded,
    onPointSelected,
  };
}

export default useBalanceChartDisplayModel;
