import {
  chainSuffixMap,
  getCoinAndChainFromCurrencyCode,
} from '../bitpay-id/utils/bitpay-id-utils';
import type {CoinCatalog} from '../../store/watchlist/coins';
import {coinSymbol} from '../../store/watchlist/coins';
import type {
  WatchlistAsset,
  WatchlistCoin,
} from '../../store/watchlist/watchlist.models';
export type ExchangeRateLink = {
  currencyAbbreviation?: string;
  chain?: string;
  tokenAddress?: string;
  notification_type?: string;
  thresholdPct?: string;
  direction?: string;
  sentAt?: string;
  openedAt?: number;
  code?: string;
  nonce?: number;
};
const decode = (value?: string) => {
  try {
    return value ? decodeURIComponent(value) : undefined;
  } catch {
    return undefined;
  }
};
export const parseExchangeRateLink = (
  params: ExchangeRateLink,
): ExchangeRateLink => ({
  // BWS builds this query using URLSearchParams, which encodes spaces as +.
  currencyAbbreviation: decode(
    params.currencyAbbreviation?.replace(/\+/g, ' '),
  )?.toLowerCase(),
  chain: decode(params.chain)?.toLowerCase(),
  tokenAddress: decode(params.tokenAddress),
  notification_type: decode(params.notification_type),
  thresholdPct: decode(params.thresholdPct),
  direction: decode(params.direction),
  sentAt: decode(params.sentAt),
  openedAt: params.openedAt,
  code: decode(params.code),
  nonce: params.nonce,
});
export const priceAlertOpenProperties = (link: ExchangeRateLink) => {
  const {direction, openedAt = Date.now()} = link;
  const threshold = Number(link.thresholdPct);
  const sentAt = Number(link.sentAt);
  return {
    ...(Number.isFinite(threshold) &&
      threshold > 0 && {threshold_pct: threshold}),
    ...((direction === 'up' || direction === 'down') && {direction}),
    // BWS sends a Unix timestamp in milliseconds.
    ...(/^\d{13}$/.test(link.sentAt || '') &&
      sentAt <= openedAt && {
        minutes_since_sent: (openedAt - sentAt) / 60000,
      }),
  };
};

export const resolveExchangeRateLink = (
  params: ExchangeRateLink,
  catalog: CoinCatalog,
  tokensReady: boolean,
):
  | {status: 'waiting' | 'unknown'}
  | {
      status: 'resolved';
      link: ExchangeRateLink;
      coin: WatchlistCoin;
      asset: WatchlistAsset;
    } => {
  const link = parseExchangeRateLink(params);
  if (!link.currencyAbbreviation) {
    return {status: 'unknown'};
  }
  // Only legacy, addressless currency codes encode the network in the ticker.
  const code = link.currencyAbbreviation;
  const suffix = code.slice(code.lastIndexOf('_') + 1);
  const legacy =
    !link.tokenAddress && code.includes('_') && chainSuffixMap[suffix]
      ? getCoinAndChainFromCurrencyCode(code)
      : undefined;
  const symbol = coinSymbol(legacy?.coin ?? code);
  const chain = link.chain || legacy?.chain;
  const resolved =
    chain || link.tokenAddress
      ? catalog.resolveAsset({
          currencyAbbreviation: symbol,
          chain: chain || (symbol === 'pol' ? 'matic' : symbol),
          tokenAddress: link.tokenAddress,
        })
      : catalog.resolveAsset({coin: symbol});
  if (!resolved)
    return {status: link.tokenAddress && !tokensReady ? 'waiting' : 'unknown'};
  const selector = resolved.asset.tokenAddress
    ? {chain: resolved.asset.chain, tokenAddress: resolved.asset.tokenAddress}
    : {coin: coinSymbol(resolved.asset.currencyAbbreviation)};
  return {
    status: 'resolved',
    link,
    coin: catalog.fromSelector(selector)!,
    asset: resolved.asset,
  };
};
