import {Effect} from '../../../index';
import axios from 'axios';
import {BASE_BWS_URL} from '../../../../constants/config';
import {SUPPORTED_VM_TOKENS} from '../../../../constants/currencies';
import {HistoricRate, Rate, Rates} from '../../../rate/rate.models';
import {isCacheKeyStale} from '../../utils/wallet';
import {getTokenAddressFromTokenWalletId} from '../../utils/token-wallet-id';
import {
  RATES_CACHE_DURATION,
  WALLET_REQUEST_CONCURRENCY,
} from '../../../../constants/wallet';
import {DEFAULT_DATE_RANGE} from '../../../../constants/rate';
import {failedGetRates, successGetRates} from '../../../rate/rate.actions';
import {addAltCurrencyList} from '../../../app/app.actions';
import {AltCurrenciesRowProps} from '../../../../components/list/AltCurrenciesRow';
import {BitpaySupportedTokenOptsByAddress} from '../../../../constants/tokens';
import {
  addTokenChainSuffix,
  getLastDayTimestampStartOfHourMs,
  getErrorString,
} from '../../../../utils/helper-methods';
import {mapWithConcurrency} from '../../../../utils/concurrency';
import {
  getMultipleTokenPrices,
  UnifiedTokenPriceObj,
} from '../../../../store/moralis/moralis.effects';
import {
  FX_BRIDGE_COIN,
  MARKET_QUOTE_MAX_AGE_MS,
} from '../../../../portfolio/core/fiatRatesShared';
import {getUsdToTargetSpotFxRate} from '../../../../utils/portfolio/displayCurrency';
import {IsERCToken} from '../../utils/currency';
import {UpdateAllKeyAndWalletStatusContext} from '../status/status';
import {tokenManager} from '../../../../managers/TokenManager';
import {logManager} from '../../../../managers/LogManager';
import {loadRuntimeFiatRateSeriesCache} from '../../../../portfolio/ui/fiatRateSeries';
import {
  getCachedTokenPriceReference,
  guardTokenUsdPrice,
  refreshTokenPriceReferences,
  type TokenPriceRef,
} from './tokenPriceGuard';
import type {Key, Wallet} from '../../wallet.models';
import {watchedTokenAddresses} from '../../../watchlist/watched-token-rates';

const ratesRequestsInFlight = new WeakMap<object, Promise<Rates>>();

export const startGetRates =
  ({
    context,
    force,
  }: {
    context?: UpdateAllKeyAndWalletStatusContext;
    force?: boolean;
  }): Effect<Promise<Rates>> =>
  async (dispatch, getState) => {
    logManager.info('startGetRates: starting...');

    const requestKey = dispatch as object;
    const activeRequest = ratesRequestsInFlight.get(requestKey);
    if (activeRequest) {
      logManager.info('startGetRates: joining active request');
      return activeRequest;
    }

    const {
      RATE: {ratesCacheKey, rates: cachedRates},
      APP: {altCurrencyList},
    } = getState();
    if (
      !isCacheKeyStale(
        ratesCacheKey[DEFAULT_DATE_RANGE],
        RATES_CACHE_DURATION,
      ) &&
      !force &&
      altCurrencyList.length > 0
    ) {
      logManager.info('startGetRates: success (using cached rates)');
      return cachedRates;
    }

    const request = Promise.resolve().then(async (): Promise<Rates> => {
      try {
        logManager.info('startGetRates: fetching new rates...');
        const yesterday = getLastDayTimestampStartOfHourMs();

        logManager.info(
          `startGetRates: get requests to: ${BASE_BWS_URL}/v3/fiatrates/ (today + ts=${yesterday})`,
        );
        const [{data: rates}, {data: lastDayRates}] = await Promise.all([
          axios.get(`${BASE_BWS_URL}/v3/fiatrates/`),
          axios.get(`${BASE_BWS_URL}/v3/fiatrates?ts=${yesterday}`),
        ]);
        logManager.info(
          'startGetRates: success get requests (today + yesterday)',
        );

        if (context === 'init' || altCurrencyList.length === 0) {
          logManager.info('startGetRates: setting alternative currency list');
          // set alternative currency list
          const alternatives: Array<AltCurrenciesRowProps> = [];
          rates.btc.forEach((r: Rate) => {
            if (r.code && r.name) {
              alternatives.push({isoCode: r.code, name: r.name});
            }
          });
          alternatives.sort((a, b) => (a.name < b.name ? -1 : 1));
          dispatch(addAltCurrencyList(alternatives));
          logManager.info(
            'startGetRates: success set alternative currency list',
          );
        }

        // needs alt currency list set on init
        const {tokenRates, tokenLastDayRates} = (await dispatch<any>(
          getTokenRates(rates, lastDayRates, yesterday),
        )) as any;

        const previousRates = getState().RATE.rates;
        const previousLastDayRates = getState().RATE.lastDayRates;
        const allRates: Rates = {...rates, ...tokenRates};
        const allLastDayRates: Rates = {
          ...lastDayRates,
          ...tokenLastDayRates,
        };
        Object.keys(previousRates).forEach(key => {
          if (!allRates[key]?.length) {
            allRates[key] = previousRates[key];
          }
        });
        Object.keys(previousLastDayRates).forEach(key => {
          // Keep an old pair only on a failed refresh. A new price without
          // a baseline must not inherit a previous comparison.
          if (!allLastDayRates[key]?.length && !tokenRates[key]?.length) {
            allLastDayRates[key] = previousLastDayRates[key];
          }
        });

        dispatch(
          successGetRates({
            rates: allRates,
            lastDayRates: allLastDayRates,
          }),
        );
        logManager.info('startGetRates: success');
        return allRates;
      } catch (err) {
        const errorStr = getErrorString(err);
        dispatch(failedGetRates());
        logManager.error(`startGetRates: failed ${errorStr}`);
        return getState().RATE.rates; // Return cached rates
      }
    });

    ratesRequestsInFlight.set(requestKey, request);

    try {
      return await request;
    } finally {
      if (ratesRequestsInFlight.get(requestKey) === request) {
        ratesRequestsInFlight.delete(requestKey);
      }
    }
  };

export const refreshRatesForPortfolioPnl =
  ({
    context,
  }: {
    context?: UpdateAllKeyAndWalletStatusContext;
  } = {}): Effect<Promise<void>> =>
  async dispatch => {
    await dispatch(
      startGetRates({
        context,
        force: true,
      }) as any,
    );
  };

export const getContractAddresses =
  (chain: string): Effect<Array<string>> =>
  (dispatch, getState) => {
    logManager.info(`getContractAddresses ${chain}: starting...`);
    const {
      WALLET: {keys},
    } = getState();
    let allTokenAddresses: string[] = [];

    (Object.values(keys) as Key[]).forEach((key: Key) => {
      key.wallets.forEach((wallet: Wallet) => {
        if (
          chain === wallet.chain &&
          !IsERCToken(wallet.currencyAbbreviation, wallet.chain) &&
          wallet.tokens
        ) {
          const tokenAddresses = wallet.tokens
            .map((t: string) => getTokenAddressFromTokenWalletId(wallet.id, t))
            .filter((t): t is string => !!t);
          allTokenAddresses.push(...tokenAddresses);
        }
      });
    });
    logManager.info('getContractAddresses: success');
    const uniqueTokenAddresses = [...new Set(allTokenAddresses)];
    return uniqueTokenAddresses;
  };

export const getTokenRates =
  (
    rates: Rates,
    lastDayRates: Rates,
    historicalTimestamp = getLastDayTimestampStartOfHourMs(),
  ): Effect<
    Promise<{tokenRates: Rates; tokenLastDayRates: Rates} | undefined>
  > =>
  (dispatch, getState) => {
    return new Promise(async resolve => {
      logManager.info('getTokenRates: starting...');

      const tokenRates: Rates = {};
      const tokenLastDayRates: Rates = {};

      try {
        const {
          APP: {altCurrencyList},
          WALLET: {customTokenOptionsByAddress},
        } = getState();
        const {tokenOptionsByAddress} = tokenManager.getTokenOptions();

        const tokensOptsByAddress = {
          ...BitpaySupportedTokenOptsByAddress,
          ...tokenOptionsByAddress,
          ...customTokenOptionsByAddress,
        };

        logManager.info('getTokenRates: selecting alternative currencies');
        // Use both FX snapshots from this request, before Redux is updated.
        // Unit prices keep their precision until display.
        // Validate both FX legs at the hour BWS was asked for, before
        // applying a rolling token percentage to a previous-day price.
        const historicalFx = {
          [FX_BRIDGE_COIN]: (lastDayRates[FX_BRIDGE_COIN] ?? []).filter(
            ({fetchedOn, ts}) => {
              const age = historicalTimestamp - (fetchedOn ?? ts);
              return age >= 0 && age <= MARKET_QUOTE_MAX_AGE_MS;
            },
          ),
        };
        const conversions = altCurrencyList.map(({isoCode}) => ({
          code: isoCode.toUpperCase(),
          current: getUsdToTargetSpotFxRate({rates, quoteCurrency: isoCode}),
          previous: getUsdToTargetSpotFxRate({
            rates: historicalFx,
            quoteCurrency: isoCode,
          }),
        }));
        const chunkArray = (array: string[], size: number) => {
          const chunked_arr = [];
          for (let i = 0; i < array.length; i += size) {
            chunked_arr.push(array.slice(i, i + size));
          }
          return chunked_arr;
        };

        const priceTasks: {chain: string; chunk: string[]}[] = [];
        const watchedPriceTasks: {chain: string; chunk: string[]}[] = [];
        for (const chain of SUPPORTED_VM_TOKENS) {
          const contractAddresses = dispatch(getContractAddresses(chain));
          const watched = watchedTokenAddresses(
            chain,
            contractAddresses || [],
            getState().WATCHLIST?.items || [],
          );
          for (const chunk of chunkArray(watched, 25)) {
            watchedPriceTasks.push({chain, chunk});
          }
          if (contractAddresses?.length > 0) {
            for (const chunk of chunkArray(contractAddresses, 25)) {
              priceTasks.push({chain, chunk});
            }
          } else {
            logManager.info(
              `No tokens wallets for ${chain} found. Skipping getTokenRates...`,
            );
          }
        }
        priceTasks.push(...watchedPriceTasks);

        const priceResults = await mapWithConcurrency(
          priceTasks,
          WALLET_REQUEST_CONCURRENCY,
          async ({chain, chunk}) => {
            try {
              return {
                chain,
                data: (await dispatch(
                  getMultipleTokenPrices({addresses: chunk, chain}),
                )) as UnifiedTokenPriceObj[],
              };
            } catch (err) {
              const errStr = err instanceof Error ? err.message : String(err);
              logManager.error(
                `getTokenRates: token price chunk failed for ${chain} (continue anyway): ${errStr}`,
              );
              return {chain, data: [] as UnifiedTokenPriceObj[]};
            }
          },
        );

        const pricedTokens: Array<
          TokenPriceRef & {tokenInfo: UnifiedTokenPriceObj; key: string}
        > = [];
        for (const {chain, data} of priceResults) {
          data.forEach((tokenInfo: UnifiedTokenPriceObj) => {
            const {usdPrice, tokenAddress} = tokenInfo;
            if (
              !Number.isFinite(Number(usdPrice)) ||
              Number(usdPrice) <= 0 ||
              !tokenAddress
            ) {
              return;
            }
            const key = addTokenChainSuffix(tokenAddress, chain);
            const opt = tokensOptsByAddress[key];
            // only save token rates if the token is in the tokens list
            if (opt) {
              pricedTokens.push({
                chain,
                tokenAddress,
                symbol: opt.symbol ?? '',
                tokenInfo,
                key,
              });
            }
          });
        }

        // The deviation guard needs a symbol to look up the reference series;
        // tokens in the list without one still get their live rate, just
        // unguarded.
        const referenceTokens = pricedTokens.filter(token => !!token.symbol);
        // Guard against already-cached references, and refresh them in the
        // background. Kept off the await path: rate-runtime requests are
        // serialized, so awaiting a cold token's series would stall the whole
        // rates refresh. A token is guarded from the pass after its reference
        // first lands.
        refreshTokenPriceReferences({
          tokens: referenceTokens,
          loadSeries: loadRuntimeFiatRateSeriesCache,
        }).catch(() => {});

        for (const token of pricedTokens) {
          const change = token.tokenInfo['24hrPercentChange'];
          const guarded = guardTokenUsdPrice({
            usdPrice: Number(token.tokenInfo.usdPrice),
            percentChange: change == null ? undefined : Number(change),
            reference: getCachedTokenPriceReference(token),
          });
          if (guarded.replaced) {
            logManager.warn(
              `getTokenRates: ${token.key} live price ${token.tokenInfo.usdPrice} USD is far from the reference ${guarded.usdPrice} USD; using the reference`,
            );
          }
          const {usdPrice, percentChange} = guarded;
          const previousUsd =
            percentChange != null &&
            Number.isFinite(percentChange) &&
            percentChange > -100
              ? usdPrice / (1 + percentChange / 100)
              : undefined;
          const now = Date.now();
          const yesterday = now - 24 * 60 * 60 * 1000;
          const name = token.symbol;
          tokenRates[token.key] = [];
          tokenLastDayRates[token.key] = [];
          for (const {code, current, previous} of conversions) {
            if (current) {
              tokenRates[token.key].push({
                code,
                name,
                rate: usdPrice * current,
                ts: now,
                fetchedOn: guarded.asOfMs ?? now,
              });
            }
            if (previous && previousUsd != null) {
              tokenLastDayRates[token.key].push({
                code,
                name,
                rate: previousUsd * previous,
                ts: yesterday,
                fetchedOn: guarded.previousAsOfMs ?? yesterday,
              });
            }
          }
        }

        logManager.info('getTokenRates: success');
        resolve({tokenRates, tokenLastDayRates});
      } catch (e) {
        let errorStr;
        if (e instanceof Error) {
          errorStr = e.message;
        } else {
          errorStr = JSON.stringify(e);
        }
        logManager.error(`getTokenRates: failed (continue anyway) ${errorStr}`);
        resolve({tokenRates, tokenLastDayRates}); // prevent the app from crashing if coingecko fails
      }
    });
  };

export const getHistoricFiatRate = (
  fiatCode: string,
  currencyAbbreviation: string,
  ts: string,
): Promise<HistoricRate> => {
  return new Promise(async (resolve, reject) => {
    try {
      const url = `${BASE_BWS_URL}/v1/fiatrates/${fiatCode}?coin=${currencyAbbreviation}&ts=${ts}`;
      const {data} = await axios.get(url);
      resolve(data);
    } catch (e) {
      reject(e);
    }
  });
};
