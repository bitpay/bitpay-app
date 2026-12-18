import {useEffect, useMemo, useReducer} from 'react';
import {AppState} from 'react-native';
import {
  getFiatRateSeriesCacheKey,
  type FiatRateSeriesCache,
  type CachedFiatRateInterval,
  type Rates,
} from '../../store/rate/rate.models';
import type {WatchlistAsset} from '../../store/watchlist/watchlist.models';
import {MARKET_QUOTE_MAX_AGE_MS as MAX_AGE} from '../../portfolio/core/fiatRatesShared';
import {
  getRateByCurrencyName,
  getLastDayTimestampStartOfHourMs,
  calculatePercentageDifference,
} from '../../utils/helper-methods';
import {getFiatRateSeriesFromCacheWithFx} from '../../portfolio/core/pnl/fxRates';
import {getAssetCurrentDisplayQuote} from '../../utils/portfolio/displayCurrency';
import {getFiatRateFromSeriesCacheAtTimestamp} from '../../utils/portfolio/rate';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const EMPTY_RATES: Rates = {};
const EMPTY_CACHE: FiatRateSeriesCache = {};

export function marketQuotes(
  current: Rates,
  previous: Rates,
  cache: FiatRateSeriesCache,
) {
  const now = Date.now();
  const baselineTimestampMs = getLastDayTimestampStartOfHourMs(now);
  let expiresAt = Infinity;
  const fresh = (
    rate: number,
    observed: number,
    target: number,
    hourly = false,
  ) => {
    const age = target - observed;
    if (!Number.isFinite(rate) || rate <= 0 || !(age >= 0 && age <= MAX_AGE))
      return false;
    // The BWS hourly baseline changes on the hour. Rolling quotes expire
    // relative to the observation, even if the cache was just refreshed.
    expiresAt = Math.min(
      expiresAt,
      hourly ? baselineTimestampMs + DAY + HOUR : now + MAX_AGE - age + 1,
    );
    return true;
  };
  const ratesAt = (input: Rates, yesterday: boolean) => {
    const result: Rates = {};
    for (const [key, entries] of Object.entries(input)) {
      const valid = entries.filter(({rate, fetchedOn, ts}) => {
        const hourly = yesterday && ts === baselineTimestampMs;
        const target = hourly
          ? baselineTimestampMs
          : yesterday
          ? now - DAY
          : now;
        return fresh(rate, fetchedOn ?? ts, target, hourly);
      });
      if (valid.length) result[key] = valid;
    }
    return result;
  };

  const recent: FiatRateSeriesCache = {};
  const fullDay: FiatRateSeriesCache = {};
  for (const [key, series] of Object.entries(cache)) {
    const points = series?.points;
    if (!points?.length) continue;
    const last = points[points.length - 1];
    if (!fresh(last.rate, last.ts, now)) continue;
    recent[key] = series;
    // Interpolation clamps to the first point for an incomplete series.
    if (points[0].ts <= now - DAY + MAX_AGE) fullDay[key] = series;
  }
  const rates = ratesAt(current, false);
  const lastDayRates = ratesAt(previous, true);
  return {
    rates,
    lastDayRates,
    cache,
    fullDay,
    recent,
    baselineTimestampMs,
    now,
    expiresAt,
  };
}

export type MarketQuotes = ReturnType<typeof marketQuotes>;

export function useMarketQuotes(
  rates: Rates,
  previous: Rates = EMPTY_RATES,
  cache: FiatRateSeriesCache = EMPTY_CACHE,
  active = true,
) {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const quotes = useMemo(
    () => marketQuotes(rates, previous, cache),
    // Recheck wall-clock age even when the store and cache keep their identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rates, previous, cache, revision, active],
  );
  const {expiresAt} = quotes;
  useEffect(() => {
    if (!active || !Number.isFinite(expiresAt)) return;
    const timer = setTimeout(refresh, Math.max(0, expiresAt - Date.now()));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && Date.now() >= expiresAt) refresh();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [active, expiresAt]);
  return quotes;
}

export function selectMarketQuote(
  quotes: MarketQuotes,
  asset: WatchlistAsset,
  quoteCurrency: string,
  interval: CachedFiatRateInterval = '1D',
) {
  const {rates, lastDayRates, fullDay, recent, baselineTimestampMs} = quotes;
  const coin = asset.currencyAbbreviation;
  const historyKey = getFiatRateSeriesCacheKey(
    quoteCurrency,
    coin,
    '1D',
    asset,
  );
  const spot = getAssetCurrentDisplayQuote({...asset, rates, quoteCurrency});
  // Filter the source observations before converting. A stale FX series
  // must never inherit the timestamp of a fresh USD point.
  const readSeries = (
    fiatRateSeriesCache: FiatRateSeriesCache,
    range: CachedFiatRateInterval = '1D',
  ) =>
    getFiatRateSeriesFromCacheWithFx({
      fiatRateSeriesCache,
      quoteCurrency,
      coin,
      interval: range,
      chain: asset.chain,
      tokenAddress: asset.tokenAddress,
      preferDirectTargetSeries: true,
      maxPointSkewMs: MAX_AGE,
    });
  const day = readSeries(fullDay);
  const daily = recent[historyKey] ?? day ?? readSeries(recent);
  const series = interval === '1D' ? daily : readSeries(recent, interval);
  // A different chart interval may have a newer endpoint. Select the whole
  // observation, preferring spot on ties, for the header and the chart.
  let current = spot;
  for (const source of [daily, series]) {
    const last = source?.points[source.points.length - 1];
    if (
      last &&
      quotes.now - last.ts <= MAX_AGE &&
      (!current || last.ts > current.ts)
    )
      current = last;
  }
  const previous = getRateByCurrencyName(
    lastDayRates,
    coin,
    asset.chain,
    asset.tokenAddress,
  )?.find(
    rate => rate.code.toUpperCase() === quoteCurrency.toUpperCase(),
  )?.rate;
  // A complete exact-currency series avoids mixing conversion sources.
  const historyBaseline =
    day && day.points[0].ts <= quotes.now - DAY + MAX_AGE
      ? getFiatRateFromSeriesCacheAtTimestamp({
          fiatRateSeriesCache: {[historyKey]: day},
          fiatCode: quoteCurrency,
          currencyAbbreviation: coin,
          interval: '1D',
          identity: asset,
          timestampMs: baselineTimestampMs,
          method: 'linear',
        })
      : undefined;
  // A live USD token quote comes with its own rolling comparison. For
  // history and converted prices prefer the matching full-day series.
  const baselineRate =
    current === spot &&
    asset.tokenAddress &&
    quoteCurrency.toUpperCase() === 'USD'
      ? previous ?? historyBaseline
      : historyBaseline ?? previous;
  return {
    currentPrice: current?.rate,
    asOfMs: current?.ts ?? quotes.now,
    average:
      current && baselineRate && baselineRate > 0
        ? calculatePercentageDifference(current.rate, baselineRate)
        : undefined,
    baselineRate,
    // Retain older samples for plotting, subject to the same FX alignment
    // limits. They never participate in the live price selection above.
    series: series ?? readSeries(quotes.cache, interval),
  };
}
