import type {Rate, Rates} from '../../store/rate/rate.models';
import {getRateByCurrencyName} from '../helper-methods';
import {
  CANONICAL_FIAT_QUOTE,
  FX_BRIDGE_COIN,
} from '../../portfolio/core/fiatRatesShared';

function normalizeQuoteCurrency(value: unknown): string {
  return String(value || '')
    .trim()
    .toUpperCase();
}

function getDirectSpotRate(args: {
  rates?: Rates;
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string | null;
  quoteCurrency: string;
}): Rate | undefined {
  const walletRates = getRateByCurrencyName(
    args.rates || {},
    args.currencyAbbreviation,
    args.chain,
    args.tokenAddress,
  );
  const currentRate = walletRates?.find(
    rate =>
      normalizeQuoteCurrency(rate?.code) ===
      normalizeQuoteCurrency(args.quoteCurrency),
  );

  return currentRate &&
    Number.isFinite(currentRate.rate) &&
    currentRate.rate > 0
    ? currentRate
    : undefined;
}

export function resolveActivePortfolioDisplayQuoteCurrency(args: {
  quoteCurrency?: string;
  defaultAltCurrencyIsoCode?: string;
}): string {
  const explicitQuote = normalizeQuoteCurrency(args.quoteCurrency);
  if (explicitQuote) {
    return explicitQuote;
  }

  const defaultAlt = normalizeQuoteCurrency(args.defaultAltCurrencyIsoCode);
  return defaultAlt || CANONICAL_FIAT_QUOTE;
}

export function buildCommittedPortfolioHoldingsRevisionToken(args: {
  lastPopulatedAt?: number;
}): string {
  return typeof args.lastPopulatedAt === 'number' &&
    Number.isFinite(args.lastPopulatedAt)
    ? String(args.lastPopulatedAt)
    : 'uncommitted';
}

type FxArgs = {rates?: Rates; quoteCurrency: string; bridgeCoin?: string};

function getUsdConversion(args: FxArgs) {
  const quoteCurrency =
    normalizeQuoteCurrency(args.quoteCurrency) || CANONICAL_FIAT_QUOTE;
  if (quoteCurrency === CANONICAL_FIAT_QUOTE) return {rate: 1};

  const bridge = (args.bridgeCoin || FX_BRIDGE_COIN).trim().toLowerCase();
  if (!bridge) return;
  const asset = {
    rates: args.rates,
    currencyAbbreviation: bridge,
    chain: bridge,
  };
  const usd = getDirectSpotRate({
    ...asset,
    quoteCurrency: CANONICAL_FIAT_QUOTE,
  });
  const target = getDirectSpotRate({...asset, quoteCurrency});
  if (!usd || !target) return;
  return {
    rate: target.rate / usd.rate,
    ts: Math.min(usd.fetchedOn ?? usd.ts, target.fetchedOn ?? target.ts),
  };
}

export function getUsdToTargetSpotFxRate(args: FxArgs): number | undefined {
  return getUsdConversion(args)?.rate;
}

type DisplayQuoteArgs = {
  rates?: Rates;
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string | null;
  quoteCurrency: string;
};

export function getAssetCurrentDisplayQuote(args: DisplayQuoteArgs) {
  const usd = getDirectSpotRate({...args, quoteCurrency: CANONICAL_FIAT_QUOTE});
  if (!usd) return;
  const fx = getUsdConversion(args);
  if (!fx) return;
  const rate = usd.rate * fx.rate;
  if (!Number.isFinite(rate) || rate <= 0) return;
  // A converted quote is only as current as its oldest input.
  const ts = usd.fetchedOn ?? usd.ts;
  return {rate, ts: Math.min(ts, fx.ts ?? ts)};
}

export function getAssetCurrentDisplayQuoteRate(
  args: DisplayQuoteArgs,
): number | undefined {
  return getAssetCurrentDisplayQuote(args)?.rate;
}
