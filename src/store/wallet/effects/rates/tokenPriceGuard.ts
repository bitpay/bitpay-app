import type {FiatRateSeries} from '../../../rate/rate.models';
import {
  getFiatRateSeriesCacheKey,
  MARKET_QUOTE_MAX_AGE_MS,
} from '../../../../portfolio/core/fiatRatesShared';
import type {FiatRateCacheRequest} from '../../../../portfolio/core/fiatRatesShared';

/**
 * Live token prices come from a third-party price API (Moralis). For some
 * tokens it disagrees badly with the rate-series reference the portfolio
 * history already uses (BWS /v4/fiatrates, sourced upstream from CoinGecko):
 * Aave v3 aUSDC on Arbitrum priced at $0.6165 while the reference has it at
 * $0.9999. The wrong price flowed into every balance (header, asset rows) and
 * made the balance chart end in a cliff.
 *
 * When the reference has a recent price for the same token and the live price
 * is further than this from it, the reference price is used instead.
 */
export const TOKEN_PRICE_MAX_DEVIATION = 0.2;

/**
 * A reference older than this is not trusted to overrule a live price: a
 * token can legitimately move more than the deviation (a depeg, an exploit)
 * and the stale price would then win. The 1D series has 5-minute points, so
 * this allows one missed point. The cache reuse below is shorter still, so
 * the reference is never older than this in total.
 *
 * The overridden rate is what every balance and Send's fiat-to-crypto amount
 * entry use, which is why the window is kept tight.
 */
export const TOKEN_PRICE_REFERENCE_MAX_AGE_MS = MARKET_QUOTE_MAX_AGE_MS;

/** Rate-series cache entries younger than this are reused, not refetched. */
export const TOKEN_PRICE_REFERENCE_CACHE_MAX_AGE_MS = 5 * 60 * 1000;

/** Never hold up a rates refresh for longer than this waiting on BWS. */
export const TOKEN_PRICE_REFERENCE_TIMEOUT_MS = 2500;

export type TokenPriceReference = {
  usdPrice: number;
  /** % change over the reference series (about 24 h for 1D). */
  percentChange?: number;
  /**
   * Timestamp of the series point the price comes from. The age limit is
   * measured from here, not from when the reference was cached: a series can
   * already be minutes old when it is loaded from the rate-series cache.
   */
  asOfMs?: number;
  previousAsOfMs?: number;
};

export type TokenPriceRef = {
  chain: string;
  tokenAddress: string;
  symbol: string;
};

const getTokenPriceReferenceKey = (token: TokenPriceRef): string =>
  getFiatRateSeriesCacheKey('USD', token.symbol, '1D', {
    chain: token.chain,
    tokenAddress: token.tokenAddress,
  });

export const getTokenPriceReferenceFromSeries = (
  series: FiatRateSeries | undefined,
  nowMs: number,
): TokenPriceReference | undefined => {
  const points = (series?.points || []).filter(
    point =>
      Number.isFinite(point?.ts) &&
      Number.isFinite(point?.rate) &&
      point.rate > 0,
  );
  const last = points[points.length - 1];
  if (
    !last ||
    last.ts > nowMs ||
    nowMs - last.ts > TOKEN_PRICE_REFERENCE_MAX_AGE_MS
  ) {
    return undefined;
  }
  // A partial 1D series can provide a price without a 24-hour comparison.
  const yesterday = nowMs - 24 * 60 * 60 * 1000;
  const first = points.find(
    point => Math.abs(point.ts - yesterday) <= TOKEN_PRICE_REFERENCE_MAX_AGE_MS,
  );
  return {
    usdPrice: last.rate,
    asOfMs: last.ts,
    previousAsOfMs: first?.ts,
    percentChange: first
      ? ((last.rate - first.rate) / first.rate) * 100
      : undefined,
  };
};

/**
 * The live price, unless a recent BWS reference says it is off by more than
 * TOKEN_PRICE_MAX_DEVIATION.
 */
export const guardTokenUsdPrice = (args: {
  usdPrice: number;
  percentChange?: number;
  reference?: TokenPriceReference;
}): TokenPriceReference & {replaced: boolean} => {
  const {reference} = args;
  const deviation =
    reference && reference.usdPrice > 0
      ? Math.abs(args.usdPrice / reference.usdPrice - 1)
      : 0;
  if (!reference || !(deviation > TOKEN_PRICE_MAX_DEVIATION)) {
    return {
      usdPrice: args.usdPrice,
      percentChange: args.percentChange,
      replaced: false,
    };
  }
  // The live change belongs to the rejected price. Keep the reference's
  // timestamps and leave an unknown comparison missing.
  return {...reference, replaced: true};
};

/**
 * Reference prices for the given tokens, from the portfolio's rate-series
 * cache (the Home chart reads the same 1D series, so this is usually a cache
 * hit). Tokens without a recent reference are left out. Resolves to whatever
 * is available — possibly nothing — and never rejects or waits past the
 * timeout.
 *
 * Meant to run off the rates critical path (see refreshTokenPriceReferences):
 * requests on the rate runtime are serialized, so awaiting this on every
 * startGetRates would stall the refresh by up to the timeout whenever a token
 * series is not already cached.
 */
export const loadTokenPriceReferences = async (args: {
  tokens: TokenPriceRef[];
  loadSeries: (args: {
    quoteCurrency: string;
    requests: FiatRateCacheRequest[];
    maxAgeMs?: number;
  }) => Promise<{[key in string]?: FiatRateSeries}>;
  nowMs?: () => number;
  timeoutMs?: number;
}): Promise<Map<TokenPriceRef, TokenPriceReference>> => {
  const references = new Map<TokenPriceRef, TokenPriceReference>();
  if (!args.tokens.length) {
    return references;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const cache = await Promise.race([
      args.loadSeries({
        quoteCurrency: 'USD',
        requests: args.tokens.map(token => ({
          coin: token.symbol,
          chain: token.chain,
          tokenAddress: token.tokenAddress,
          intervals: ['1D'],
        })),
        maxAgeMs: TOKEN_PRICE_REFERENCE_CACHE_MAX_AGE_MS,
      }),
      new Promise<undefined>(resolve => {
        timer = setTimeout(
          () => resolve(undefined),
          args.timeoutMs ?? TOKEN_PRICE_REFERENCE_TIMEOUT_MS,
        );
      }),
    ]);
    const now = (args.nowMs ?? Date.now)();
    for (const token of args.tokens) {
      const reference = getTokenPriceReferenceFromSeries(
        cache?.[getTokenPriceReferenceKey(token)],
        now,
      );
      if (reference) {
        references.set(token, reference);
      }
    }
  } catch {
    // No reference: live prices are used as they are.
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
  return references;
};

/**
 * References held between rates passes so the guard can run synchronously
 * without awaiting BWS on the critical path. A reference survives across
 * refreshes even when a later refresh can't reach its series, so a single slow
 * or missing load never drops the ones already known (the all-or-nothing the
 * batched load has on its own is absorbed here).
 */
const referenceCache = new Map<
  string,
  {reference: TokenPriceReference; at: number}
>();
let refreshInFlight = false;

/** A cached reference for the token, or undefined if none is recent enough. */
export const getCachedTokenPriceReference = (
  token: TokenPriceRef,
  nowMs: number = Date.now(),
): TokenPriceReference | undefined => {
  const entry = referenceCache.get(getTokenPriceReferenceKey(token));
  const asOfMs = entry?.reference.asOfMs ?? entry?.at;
  if (
    !entry ||
    asOfMs === undefined ||
    asOfMs > nowMs ||
    nowMs - asOfMs > TOKEN_PRICE_REFERENCE_MAX_AGE_MS
  ) {
    return undefined;
  }
  return entry.reference;
};

/**
 * Loads references for the given tokens and stores them for
 * getCachedTokenPriceReference to read. Fire-and-forget from the rates path: a
 * rates refresh guards against whatever is already cached and calls this to
 * converge, so a slow or missing BWS series never stalls the refresh. At most
 * one load runs at a time.
 */
export const refreshTokenPriceReferences = async (args: {
  tokens: TokenPriceRef[];
  loadSeries: (args: {
    quoteCurrency: string;
    requests: FiatRateCacheRequest[];
    maxAgeMs?: number;
  }) => Promise<{[key in string]?: FiatRateSeries}>;
  nowMs?: () => number;
  timeoutMs?: number;
}): Promise<void> => {
  if (refreshInFlight || !args.tokens.length) {
    return;
  }
  refreshInFlight = true;
  try {
    const references = await loadTokenPriceReferences(args);
    const at = (args.nowMs ?? Date.now)();
    for (const [token, reference] of references) {
      referenceCache.set(getTokenPriceReferenceKey(token), {reference, at});
    }
  } finally {
    refreshInFlight = false;
  }
};

export const resetTokenPriceReferenceCacheForTests = (): void => {
  referenceCache.clear();
  refreshInFlight = false;
};
