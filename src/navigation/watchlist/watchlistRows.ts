import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import type {WatchlistCoin} from '../../store/watchlist/watchlist.models';
import {isWatchlistImage, type CoinCatalog} from '../../store/watchlist/coins';
import {getCoinCatalog} from '../../store/watchlist/coin-registry';
import type {Rates, FiatRateSeriesCache} from '../../store/rate/rate.models';
import {
  marketQuotes,
  selectMarketQuote,
  type MarketQuotes,
} from './marketQuotes';
import type {ExchangeRateItemProps} from '../tabs/home/components/exchange-rates/ExchangeRateItem';

export const watchlistImage = ({image}: Pick<WatchlistCoin, 'image'>) => {
  if (!isWatchlistImage(image)) return '';
  if ('uri' in image) return image.uri;
  return (
    SupportedCurrencyOptions.find(
      option => option.currencyAbbreviation === image.builtin,
    )?.img || ''
  );
};
export const watchlistAsset = (
  coin: WatchlistCoin,
  catalog: CoinCatalog = getCoinCatalog(),
) => {
  const resolved = catalog.resolveAsset(coin.selector);
  if (resolved) return resolved.asset;
  const selector = coin.selector;
  return 'coin' in selector
    ? {
        currencyAbbreviation: selector.coin,
        chain: selector.coin === 'pol' ? 'matic' : selector.coin,
      }
    : {currencyAbbreviation: coin.symbol.toLowerCase(), ...selector};
};

export const buildWatchlistRows = (
  items: WatchlistCoin[],
  rates: Rates,
  lastDayRates: Rates,
  quoteCurrency: string,
  cache: FiatRateSeriesCache,
) =>
  watchlistRowsForQuotes(
    items,
    quoteCurrency,
    marketQuotes(rates, lastDayRates, cache),
  );

export const watchlistRowsForQuotes = (
  items: WatchlistCoin[],
  quoteCurrency: string,
  quotes: MarketQuotes,
): ExchangeRateItemProps[] => {
  return items.map(coin => {
    const asset = watchlistAsset(coin);
    const {currentPrice, average} = selectMarketQuote(
      quotes,
      asset,
      quoteCurrency,
    );
    return {
      ...asset,
      id: coin.id,
      currencyName: coin.name,
      currencyAbbreviation: coin.symbol,
      img: watchlistImage(coin),
      currentPrice,
      average,
    };
  });
};
