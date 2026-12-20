import axios from 'axios';
import {Effect} from '../index';
import {BASE_MARKET_DATA_URL} from '../../constants/config';
import {logManager} from '../../managers/LogManager';
import {updateMarketStats} from './market-stats.actions';
import {selectorKey} from '../watchlist/coins';
import {MarketStatsItem} from './market-stats.models';

const MARKET_STATS_BASE_URL = `${BASE_MARKET_DATA_URL}/v1/marketstats`;

const asRecord = (value: unknown): Record<string, unknown> | undefined => {
  return value != null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : undefined;
};

type MarketStatsParams = {
  fiatCode: string;
  coin: string;
  chain?: string;
  tokenAddress?: string;
};

export const getMarketStatsCacheKey = (params: MarketStatsParams): string => {
  const {fiatCode, coin, chain, tokenAddress} = params;
  const asset =
    chain && tokenAddress
      ? selectorKey({chain, tokenAddress})
      : (coin || '').toLowerCase();
  return `${(fiatCode || '').toUpperCase()}:${asset}`;
};

export const fetchMarketStats =
  (params: MarketStatsParams): Effect<Promise<MarketStatsItem | null>> =>
  async dispatch => {
    const fiatCode = (params.fiatCode || '').toUpperCase();
    const coin = (params.coin || '').toLowerCase();
    const chain = (params.chain || '').toLowerCase();
    const tokenAddress = params.tokenAddress || '';
    const key = getMarketStatsCacheKey(params);

    try {
      const chainQuery = chain ? `&chain=${encodeURIComponent(chain)}` : '';
      const tokenAddressQuery = tokenAddress
        ? `&tokenAddress=${encodeURIComponent(tokenAddress)}`
        : '';
      const query =
        tokenAddress && chain
          ? `chain=${encodeURIComponent(chain)}${tokenAddressQuery}`
          : `coin=${encodeURIComponent(coin)}${chainQuery}${tokenAddressQuery}`;
      const url = `${MARKET_STATS_BASE_URL}/${fiatCode}?${query}`;
      logManager.info(`fetchMarketStats: get request to: ${url}`);
      const {data} = await axios.get(url);
      const payloadArray = Array.isArray(data) ? data : [];
      const payload = asRecord(payloadArray[0]);

      if (!payload) {
        logManager.warn(
          `fetchMarketStats: empty payload for ${fiatCode}/${coin}`,
        );
        return null;
      }

      dispatch(updateMarketStats({key, data: payload}));
      return payload;
    } catch (err) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.warn(`fetchMarketStats: failed - ${errStr}`);
      return null;
    }
  };
