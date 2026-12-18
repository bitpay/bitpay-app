import type {PortfolioMarketKey} from '../../../../utils/portfolio/assetGroup';
import {type TradeSource} from '../../../../store/analytics/trade-source';
import React from 'react';
import {useWindowDimensions} from 'react-native';
import {
  useWatchlistCoin,
  WatchlistHeaderActions,
} from '../../../watchlist/WatchlistAssetActions';
import {watchlistImage} from '../../../watchlist/watchlistRows';
import {
  type NavigationProp,
  RouteProp,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import {useCallback, useEffect, useLayoutEffect, useMemo} from 'react';
import {useTheme} from '../../../../contexts';
import HeaderBackButton from '../../../../components/back/HeaderBackButton';
import {HeaderTitle} from '../../../../components/styled/Text';
import {BitpaySupportedCoins} from '../../../../constants/currencies';
import {SupportedCurrencyOptions} from '../../../../constants/SupportedCurrencyOptions';
import {Black, ProgressBlue, White} from '../../../../styles/colors';
import type {RootState} from '../../../../store';
import {
  fetchMarketStats,
  getMarketStatsCacheKey,
} from '../../../../store/market-stats';
import type {WalletGroupParamList} from '../../WalletGroup';
import {buildUIFormattedWallet} from '../../../../store/wallet/utils/wallet';
import type {Wallet} from '../../../../store/wallet/wallet.models';
import {
  formatCurrencyAbbreviation,
  formatFiat,
  formatMarketPrice,
} from '../../../../utils/helper-methods';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import {selectShowPortfolioValue} from '../../../../store/app/app.selectors';
import {getAssetTheme} from '../../../../utils/portfolio/assetTheme';
import {resolveActivePortfolioDisplayQuoteCurrency} from '../../../../utils/portfolio/displayCurrency';
import usePortfolioWalletSnapshotPresence from '../../../../portfolio/ui/hooks/usePortfolioWalletSnapshotPresence';
import {
  findSupportedCurrencyOptionForAsset,
  getWalletLiveFiatBalance,
  getWalletsMatchingExchangeRateAsset,
  getVisibleWalletsForKey,
  getVisibleWalletsFromKeys,
} from '../../../../utils/portfolio/assets';
import {normalizeFiatRateSeriesCoin} from '../../../../utils/portfolio/core/pnl/rates';
import {IsSVMChain} from '../../../../store/wallet/utils/currency';
import {
  formatCompactCurrency,
  formatSupply,
  POLYGON_ABOUT_FALLBACK,
} from '../ExchangeRate.utils';

export type ExchangeRateAssetContext = {
  currencyAbbreviation: string;
  chain: string;
  network?: string;
  tokenAddress?: string;
};

export type ExchangeRateWalletWithUi = {
  wallet: Wallet;
  ui: ReturnType<typeof buildUIFormattedWallet>;
};

export type ExchangeRateSharedModel = {
  tradeSource?: TradeSource;
  assetContext: ExchangeRateAssetContext;
  marketKey?: PortfolioMarketKey;
  assetTotalFiatBalance: number;
  assetWallets: Wallet[];
  chartLineColor: string;
  currencyAbbreviation: string;
  currencyImageSource: any;
  currencyName: string;
  formatDisplayPrice: (value?: number) => string;
  gradientBackgroundColor: string;
  hasValidNormalizedCoin: boolean;
  hasWalletsForAsset: boolean;
  hideAllBalances: boolean;
  showPortfolioValue: boolean;
  historicalRateIdentity: {
    chain?: string;
    tokenAddress?: string;
  };
  isAssetBalanceHistoryMode: boolean;
  keys: RootState['WALLET']['keys'];
  marketCapToDisplay: string;
  marketHigh52wToDisplay: string;
  marketLow52wToDisplay: string;
  marketVolume24hToDisplay: string;
  normalizedCoin: string;
  aboutToDisplay: string;
  rates: RootState['RATE']['rates'];
  resolvedQuoteCurrency: string;
  walletsForAsset: ExchangeRateWalletWithUi[];
  circulatingSupplyToDisplay: string;
};

const ZERO_ASSET_WALLET_CRYPTO_BALANCE = '0.000000';

const formatAssetWalletCryptoBalance = (value: unknown): string => {
  if (value == null) {
    return '';
  }

  const text = String(value);
  const trimmedText = text.trim();
  if (!trimmedText) {
    return '';
  }

  const numericValue = Number(trimmedText.replace(/,/g, ''));

  return Number.isFinite(numericValue) && numericValue === 0
    ? ZERO_ASSET_WALLET_CRYPTO_BALANCE
    : text;
};

const useExchangeRateSharedModel = (): ExchangeRateSharedModel => {
  const {width: windowWidth} = useWindowDimensions();
  const theme = useTheme();
  const navigation = useNavigation<NavigationProp<any>>();
  const dispatch = useAppDispatch();
  const keys = useAppSelector(({WALLET}: RootState) => WALLET.keys);
  const homeCarouselConfig = useAppSelector(
    ({APP}: RootState) => APP.homeCarouselConfig,
  );
  const rates = useAppSelector(({RATE}: RootState) => RATE.rates);
  const defaultAltCurrency = useAppSelector(
    ({APP}: RootState) => APP.defaultAltCurrency,
  );
  const hideAllBalances = useAppSelector(
    ({APP}: RootState) => APP.hideAllBalances,
  );
  const showPortfolioValue = useAppSelector(selectShowPortfolioValue);
  const portfolioChartsEnabled = showPortfolioValue === true;
  const {params} = useRoute<RouteProp<WalletGroupParamList, 'ExchangeRate'>>();
  const isAssetBalanceHistoryMode = params?.chartType === 'assetBalanceHistory';
  const scopeKeyId = params?.keyId;

  const currencyAbbreviation = formatCurrencyAbbreviation(
    params?.currencyAbbreviation || 'BTC',
  );
  const coinKey = (
    params?.chain ||
    params?.currencyAbbreviation ||
    'btc'
  ).toLowerCase();
  const coin = BitpaySupportedCoins[coinKey] ?? BitpaySupportedCoins.btc;

  const assetContext = useMemo<ExchangeRateAssetContext>(() => {
    const chain = (
      params?.chain ||
      params?.currencyAbbreviation ||
      'btc'
    ).toLowerCase();
    const rawTokenAddress = params?.tokenAddress?.trim();

    return {
      currencyAbbreviation: (
        params?.currencyAbbreviation || 'btc'
      ).toLowerCase(),
      chain,
      network: params?.network?.toLowerCase(),
      tokenAddress: rawTokenAddress
        ? IsSVMChain(chain)
          ? rawTokenAddress
          : rawTokenAddress.toLowerCase()
        : undefined,
    };
  }, [
    params?.chain,
    params?.currencyAbbreviation,
    params?.network,
    params?.tokenAddress,
  ]);

  const {
    coin: watchlistCoin,
    asset: catalogAsset,
    confirmedMarketKey,
  } = useWatchlistCoin(assetContext);
  const currencyName =
    (!catalogAsset?.builtIn && catalogAsset?.name) ||
    params?.currencyName ||
    coin.name ||
    'Bitcoin';

  const assetCurrencyOption = useMemo(
    () =>
      findSupportedCurrencyOptionForAsset({
        options: SupportedCurrencyOptions,
        currencyAbbreviation: assetContext.currencyAbbreviation,
        chain: assetContext.chain,
        tokenAddress: assetContext.tokenAddress,
      }),
    [
      assetContext.chain,
      assetContext.currencyAbbreviation,
      assetContext.tokenAddress,
    ],
  );

  // Memoized so React Compiler can treat the (pure, string) result as
  // immutable when it is used as a dependency of the manual memos below.
  const resolvedQuoteCurrency = useMemo(
    () =>
      resolveActivePortfolioDisplayQuoteCurrency({
        defaultAltCurrencyIsoCode: defaultAltCurrency.isoCode,
      }).toUpperCase(),
    [defaultAltCurrency.isoCode],
  );

  const normalizedCoin = normalizeFiatRateSeriesCoin(
    assetContext.currencyAbbreviation,
  ).trim();
  const hasValidNormalizedCoin = normalizedCoin.length > 0;

  const historicalRateIdentity = useMemo(
    () => ({
      chain: assetContext.tokenAddress ? assetContext.chain : undefined,
      tokenAddress: assetContext.tokenAddress || undefined,
    }),
    [assetContext.chain, assetContext.tokenAddress],
  );

  const formatDisplayPrice = useCallback(
    (value?: number) => {
      if (value == null) {
        return '--';
      }

      return formatMarketPrice(
        value,
        resolvedQuoteCurrency,
        assetContext.currencyAbbreviation,
      );
    },
    [assetContext.currencyAbbreviation, resolvedQuoteCurrency],
  );

  const visibleWallets = useMemo(() => {
    if (scopeKeyId) {
      return getVisibleWalletsForKey(keys?.[scopeKeyId]);
    }

    return getVisibleWalletsFromKeys(keys, homeCarouselConfig);
  }, [homeCarouselConfig, keys, scopeKeyId]);

  const assetWallets = useMemo(() => {
    // Asset balance history needs the full historical wallet scope so ALL-time
    // PnL matches the asset list even after some wallets reach zero balance.
    return getWalletsMatchingExchangeRateAsset({
      wallets: visibleWallets,
      chain: assetContext.chain,
      confirmedMarketKey,
      currencyAbbreviation: assetContext.currencyAbbreviation,
      tokenAddress: assetContext.tokenAddress,
      includeZeroBalance: isAssetBalanceHistoryMode,
    });
  }, [
    assetContext.chain,
    confirmedMarketKey,
    assetContext.currencyAbbreviation,
    assetContext.tokenAddress,
    isAssetBalanceHistoryMode,
    visibleWallets,
  ]);

  const historicalAssetWallets = useMemo(() => {
    return getWalletsMatchingExchangeRateAsset({
      wallets: visibleWallets,
      chain: assetContext.chain,
      confirmedMarketKey,
      currencyAbbreviation: assetContext.currencyAbbreviation,
      tokenAddress: assetContext.tokenAddress,
      includeZeroBalance: true,
    });
  }, [
    assetContext.chain,
    confirmedMarketKey,
    assetContext.currencyAbbreviation,
    assetContext.tokenAddress,
    visibleWallets,
  ]);

  const assetWalletSnapshotPresence = usePortfolioWalletSnapshotPresence({
    wallets: historicalAssetWallets,
    enabled: portfolioChartsEnabled && historicalAssetWallets.length > 0,
  });

  const walletsForAssetDisplay = useMemo(() => {
    const liveBalanceWallets = getWalletsMatchingExchangeRateAsset({
      wallets: visibleWallets,
      chain: assetContext.chain,
      confirmedMarketKey,
      currencyAbbreviation: assetContext.currencyAbbreviation,
      tokenAddress: assetContext.tokenAddress,
    });

    if (!portfolioChartsEnabled || !assetWalletSnapshotPresence.checked) {
      return liveBalanceWallets;
    }

    const liveBalanceWalletIds = new Set(
      liveBalanceWallets
        .map(wallet => String(wallet?.id || '').trim())
        .filter(Boolean),
    );
    const historicalZeroBalanceWallets = historicalAssetWallets.filter(
      wallet => {
        const walletId = String(wallet?.id || '').trim();
        return (
          walletId &&
          !liveBalanceWalletIds.has(walletId) &&
          assetWalletSnapshotPresence.hasSnapshotsByWalletId[walletId] === true
        );
      },
    );

    return [...liveBalanceWallets, ...historicalZeroBalanceWallets];
  }, [
    assetContext.chain,
    confirmedMarketKey,
    assetContext.currencyAbbreviation,
    assetContext.tokenAddress,
    assetWalletSnapshotPresence.checked,
    assetWalletSnapshotPresence.hasSnapshotsByWalletId,
    historicalAssetWallets,
    portfolioChartsEnabled,
    visibleWallets,
  ]);

  const walletsForAsset = useMemo<ExchangeRateWalletWithUi[]>(() => {
    return walletsForAssetDisplay
      .map(wallet => {
        const baseUi = buildUIFormattedWallet(
          wallet,
          resolvedQuoteCurrency,
          rates,
          dispatch,
          'symbol',
        );
        const liveFiatBalance = getWalletLiveFiatBalance({
          wallet,
          rates,
          quoteCurrency: resolvedQuoteCurrency,
        });
        const ui = {
          ...baseUi,
          cryptoBalance: formatAssetWalletCryptoBalance(baseUi.cryptoBalance),
          fiatBalance: liveFiatBalance,
          fiatBalanceFormat: formatFiat({
            fiatAmount: liveFiatBalance,
            defaultAltCurrencyIsoCode: resolvedQuoteCurrency,
            currencyDisplay: 'symbol',
          }),
        };

        return {wallet, ui};
      })
      .sort((a, b) => (b.ui.fiatBalance || 0) - (a.ui.fiatBalance || 0));
  }, [dispatch, rates, resolvedQuoteCurrency, walletsForAssetDisplay]);

  const hasWalletsForAsset = assetWallets.length > 0;

  const assetTotalFiatBalance = walletsForAsset.reduce((total, {ui}) => {
    return total + (ui.fiatBalance || 0);
  }, 0);

  const marketStatsCacheKey = getMarketStatsCacheKey({
    fiatCode: resolvedQuoteCurrency,
    coin: normalizedCoin,
    ...historicalRateIdentity,
  });

  const marketStats = useAppSelector(
    ({MARKET_STATS}: RootState) => MARKET_STATS.itemsByKey[marketStatsCacheKey],
  );

  useEffect(() => {
    if (!resolvedQuoteCurrency || !normalizedCoin) {
      return;
    }

    dispatch(
      fetchMarketStats({
        fiatCode: resolvedQuoteCurrency,
        coin: normalizedCoin,
        ...historicalRateIdentity,
      }),
    );
  }, [dispatch, historicalRateIdentity, normalizedCoin, resolvedQuoteCurrency]);

  const marketHigh52wToDisplay =
    marketStats?.high52w == null
      ? '--'
      : formatCompactCurrency(marketStats.high52w, resolvedQuoteCurrency);

  const marketLow52wToDisplay =
    marketStats?.low52w == null
      ? '--'
      : formatCompactCurrency(marketStats.low52w, resolvedQuoteCurrency);

  const marketVolume24hToDisplay =
    marketStats?.volume24h == null
      ? '--'
      : formatCompactCurrency(marketStats.volume24h, resolvedQuoteCurrency);

  const marketCapToDisplay =
    marketStats?.marketCap == null
      ? '--'
      : formatCompactCurrency(marketStats.marketCap, resolvedQuoteCurrency);

  const circulatingSupplyToDisplay =
    marketStats?.circulatingSupply == null
      ? '--'
      : `${formatSupply(
          marketStats.circulatingSupply,
        )} ${currencyAbbreviation}`;

  const aboutToDisplay = useMemo(() => {
    const about =
      marketStats?.about ||
      (normalizedCoin === 'pol' ? POLYGON_ABOUT_FALLBACK : '');
    return about.replace(/\r\n/g, '\n').trim();
  }, [marketStats?.about, normalizedCoin]);

  const assetTheme = useMemo(
    () =>
      getAssetTheme({
        currencyAbbreviation: params?.currencyAbbreviation,
        chain: params?.chain,
        tokenAddress: params?.tokenAddress,
      }),
    [params?.chain, params?.currencyAbbreviation, params?.tokenAddress],
  );

  const {coinColor: rawCoinColor, gradientBackgroundColor} = assetTheme ??
    coin.theme ?? {
      coinColor: ProgressBlue,
      gradientBackgroundColor: theme.dark ? 'transparent' : White,
    };
  const chartLineColor =
    theme.dark && rawCoinColor === Black ? White : rawCoinColor;

  const hasWatchlistActions = !isAssetBalanceHistoryMode && !!watchlistCoin;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () =>
        React.createElement(
          HeaderTitle,
          {
            numberOfLines: 1,
            ellipsizeMode: 'tail',
            style: {
              fontSize: 20,
              // Mirror the 92pt actions, 16pt header gutter and 8pt gap on
              // both sides so the title stays centered without overlapping.
              ...(hasWatchlistActions && {
                maxWidth: Math.max(0, windowWidth - 2 * (92 + 16 + 8)),
              }),
            },
          },
          currencyName,
        ),
      headerLeft: () => React.createElement(HeaderBackButton),
      headerRight: hasWatchlistActions
        ? () =>
            React.createElement(WatchlistHeaderActions, {asset: assetContext})
        : undefined,
    });
  }, [
    currencyName,
    navigation,
    hasWatchlistActions,
    assetContext,
    windowWidth,
  ]);

  return {
    tradeSource: params?.tradeSource,
    marketKey: confirmedMarketKey,
    aboutToDisplay,
    assetContext,
    assetTotalFiatBalance,
    assetWallets,
    chartLineColor,
    circulatingSupplyToDisplay,
    currencyAbbreviation:
      catalogAsset && !catalogAsset.builtIn
        ? catalogAsset.symbol
        : currencyAbbreviation,
    currencyImageSource:
      catalogAsset && !catalogAsset.builtIn
        ? watchlistImage(catalogAsset)
        : assetCurrencyOption?.img || coin.img,
    currencyName,
    formatDisplayPrice,
    gradientBackgroundColor,
    hasValidNormalizedCoin,
    hasWalletsForAsset,
    hideAllBalances,
    showPortfolioValue,
    historicalRateIdentity,
    isAssetBalanceHistoryMode,
    keys,
    marketCapToDisplay,
    marketHigh52wToDisplay,
    marketLow52wToDisplay,
    marketVolume24hToDisplay,
    normalizedCoin,
    rates,
    resolvedQuoteCurrency,
    walletsForAsset,
  };
};

export default useExchangeRateSharedModel;
