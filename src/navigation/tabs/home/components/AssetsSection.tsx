import {usePortfolioMarketKey} from '../../../../store/watchlist/coin-registry';
import React, {useMemo, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import SkeletonPlaceholder from 'react-native-skeleton-placeholder';
import {useTheme} from '../../../../contexts';
import {NavigationProp, useNavigation} from '@react-navigation/native';
import {useTranslation} from 'react-i18next';
import type {RootStackParamList} from '../../../../Root';
import {ScreenGutter} from '../../../../components/styled/Containers';
import Button from '../../../../components/button/Button';
import {HomeSectionTitle} from './Styled';
import AssetsList from './AssetsList';
import {
  AssetRowItem,
  GainLossMode,
  buildLegacyLastDayRateRequestsForAssetRows,
  buildAssetPreviewRowItemsFromWallets,
  getVisibleWalletsFromKeys,
  walletsHaveNonZeroLiveBalance,
} from '../../../../utils/portfolio/assets';
import AssetsGainLossDropdown from './AssetsGainLossDropdown';
import {useAppSelector} from '../../../../utils/hooks';
import {selectShowPortfolioValue} from '../../../../store/app/app.selectors';
import {
  CharcoalBlack,
  GhostWhite,
  LightBlack,
  NeutralSlate,
} from '../../../../styles/colors';
import usePortfolioAssetRows from '../../../../portfolio/ui/hooks/usePortfolioAssetRows';
import useScreenFocusRefreshToken from '../hooks/useScreenFocusRefreshToken';
import {
  buildAllocationDataFromWalletRows,
  toAllocationWallet,
} from '../../../../utils/portfolio/allocation';
import type {Key} from '../../../../store/wallet/wallet.models';
import type {Rates} from '../../../../store/rate/rate.models';
import useRuntimeFiatRateSeriesCache from '../../../../portfolio/ui/hooks/useRuntimeFiatRateSeriesCache';
import {HISTORIC_RATES_CACHE_DURATION} from '../../../../constants/wallet';
import {getLastDayTimestampStartOfHourMs} from '../../../../utils/helper-methods';

const styles = StyleSheet.create({
  container: {
    marginTop: 5,
    marginBottom: 25,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 0,
    marginRight: parseInt(ScreenGutter, 10),
    marginBottom: 0,
    marginLeft: 16,
  },
  buttonContainer: {
    marginTop: 0,
    marginHorizontal: parseInt(ScreenGutter, 10),
    marginBottom: 0,
  },
  placeholderButtonShell: {
    height: 50,
    borderRadius: 999,
  },
});

const Container: React.FC<{children?: React.ReactNode}> = ({children}) => (
  <View style={styles.container}>{children}</View>
);

const Header: React.FC<{children?: React.ReactNode}> = ({children}) => (
  <View style={styles.header}>{children}</View>
);

const ButtonContainer: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => <View style={styles.buttonContainer}>{children}</View>;

const PlaceholderButtonContainer: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => <View style={styles.buttonContainer}>{children}</View>;

const PlaceholderButtonShell: React.FC = () => (
  <View style={styles.placeholderButtonShell} />
);

const SKELETON_ASSET_ITEMS: AssetRowItem[] = Array.from(
  {length: 4},
  (_value, index) => ({
    key: `asset-skeleton-${index}`,
    currencyAbbreviation: 'btc',
    chain: 'btc',
    name: 'Loading',
    cryptoAmount: '',
    fiatAmount: '',
    deltaFiat: '',
    deltaPercent: '',
    isPositive: true,
    hasRate: true,
    hasPnl: true,
  }),
);
const EMPTY_ASSET_SECTION_RATES: Rates = {};
const EMPTY_ASSET_SECTION_KEYS: Record<string, Key> = {};
const EMPTY_ASSET_SECTION_CAROUSEL_CONFIG: [] = [];

type AssetsSectionProps = {
  active?: boolean;
  enabled?: boolean;
};

const AssetsSection: React.FC<AssetsSectionProps> = ({
  active = true,
  enabled = true,
}) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const [gainLossMode, setGainLossMode] = useState<GainLossMode>('1D');
  const subscribedPortfolioPopulateInProgress = useAppSelector(({PORTFOLIO}) =>
    active ? !!PORTFOLIO.populateStatus?.inProgress : false,
  );
  const subscribedRates = useAppSelector(({RATE}) =>
    active ? RATE.rates : EMPTY_ASSET_SECTION_RATES,
  );
  const subscribedDefaultAltCurrency = useAppSelector(({APP}) =>
    active ? APP.defaultAltCurrency : undefined,
  );
  const subscribedShowPortfolioValue = useAppSelector(state =>
    active ? selectShowPortfolioValue(state) : false,
  );
  const subscribedHomeCarouselConfig = useAppSelector(({APP}) =>
    active ? APP.homeCarouselConfig : EMPTY_ASSET_SECTION_CAROUSEL_CONFIG,
  );
  const subscribedKeys = useAppSelector(({WALLET}) =>
    active ? WALLET.keys : EMPTY_ASSET_SECTION_KEYS,
  ) as Record<string, Key>;
  const lastActiveInputsRef = useRef({
    portfolioPopulateInProgress: subscribedPortfolioPopulateInProgress,
    rates: subscribedRates,
    defaultAltCurrency: subscribedDefaultAltCurrency,
    showPortfolioValue: subscribedShowPortfolioValue,
    homeCarouselConfig: subscribedHomeCarouselConfig,
    keys: subscribedKeys,
  });
  if (active) {
    lastActiveInputsRef.current = {
      portfolioPopulateInProgress: subscribedPortfolioPopulateInProgress,
      rates: subscribedRates,
      defaultAltCurrency: subscribedDefaultAltCurrency,
      showPortfolioValue: subscribedShowPortfolioValue,
      homeCarouselConfig: subscribedHomeCarouselConfig,
      keys: subscribedKeys,
    };
  }
  const {
    portfolioPopulateInProgress,
    rates,
    defaultAltCurrency,
    showPortfolioValue,
    homeCarouselConfig,
    keys,
  } = lastActiveInputsRef.current;
  const quoteCurrency = defaultAltCurrency?.isoCode || 'USD';
  const focusRefreshToken = useScreenFocusRefreshToken();
  const portfolioChartsEnabled = showPortfolioValue === true;
  const visibleWallets = useMemo(() => {
    return getVisibleWalletsFromKeys(keys, homeCarouselConfig);
  }, [homeCarouselConfig, keys]);
  const hasAnyVisibleWalletBalance = useMemo(() => {
    return walletsHaveNonZeroLiveBalance(visibleWallets);
  }, [visibleWallets]);
  const marketKey = usePortfolioMarketKey();
  const topAssetKeys = useMemo(() => {
    const allocationData = buildAllocationDataFromWalletRows(
      visibleWallets.map(toAllocationWallet),
      quoteCurrency,
      {marketKey},
    );

    return allocationData.rows.slice(0, 4).map(row => row.key);
  }, [marketKey, quoteCurrency, visibleWallets]);
  const legacyAssetRowsEnabled = !portfolioChartsEnabled;
  const legacyAssetRateRequests = useMemo(() => {
    if (!legacyAssetRowsEnabled) {
      return [];
    }

    return buildLegacyLastDayRateRequestsForAssetRows({
      marketKey,
      wallets: visibleWallets,
      orderedAssetKeys: topAssetKeys,
    });
  }, [marketKey, legacyAssetRowsEnabled, topAssetKeys, visibleWallets]);
  const legacyAssetBaselineRef = useRef({
    focusRefreshToken,
    quoteCurrency,
    value: getLastDayTimestampStartOfHourMs(),
  });
  if (
    active &&
    (legacyAssetBaselineRef.current.focusRefreshToken !== focusRefreshToken ||
      legacyAssetBaselineRef.current.quoteCurrency !== quoteCurrency)
  ) {
    legacyAssetBaselineRef.current = {
      focusRefreshToken,
      quoteCurrency,
      value: getLastDayTimestampStartOfHourMs(),
    };
  }
  const legacyAssetBaselineTimestampMs = legacyAssetBaselineRef.current.value;
  const {cache: legacyAssetFiatRateSeriesCache} = useRuntimeFiatRateSeriesCache(
    {
      quoteCurrency,
      requests: legacyAssetRateRequests,
      maxAgeMs: HISTORIC_RATES_CACHE_DURATION * 1000,
      enabled:
        active && legacyAssetRowsEnabled && legacyAssetRateRequests.length > 0,
      clearOnRequestChange: true,
      retainCacheWhenDisabled: true,
    },
  );
  const previewItems = useMemo(() => {
    return buildAssetPreviewRowItemsFromWallets({
      marketKey,
      wallets: visibleWallets,
      quoteCurrency,
      orderedAssetKeys: topAssetKeys,
      showScopedPnlLoading: portfolioChartsEnabled && topAssetKeys.length > 0,
      includeLegacyLastDayPnl: !portfolioChartsEnabled,
      rates,
      fiatRateSeriesCache: legacyAssetFiatRateSeriesCache,
      baselineTimestampMs: legacyAssetBaselineTimestampMs,
    });
  }, [
    marketKey,
    legacyAssetBaselineTimestampMs,
    legacyAssetFiatRateSeriesCache,
    portfolioChartsEnabled,
    quoteCurrency,
    rates,
    topAssetKeys,
    visibleWallets,
  ]);
  const {
    visibleItems,
    isFiatLoading: isPnlLoading,
    isPopulateLoadingByKey,
    hasAnyPortfolioData,
    presentationResetToken,
  } = usePortfolioAssetRows({
    marketKey,
    gainLossMode,
    enabled: active && enabled && portfolioChartsEnabled,
    assetKeys: topAssetKeys,
    externalRefreshToken: focusRefreshToken,
  });

  const items = useMemo(() => {
    if (!previewItems.length) {
      return visibleItems.slice(0, 4);
    }

    const previewItemsByKey = new Map(
      previewItems.map(item => [item.key, item]),
    );
    const visibleItemsByKey = new Map(
      visibleItems.map(item => [item.key, item]),
    );
    const nextItems: AssetRowItem[] = [];
    const seenKeys = new Set<string>();
    const shouldUsePreviewFallback =
      !portfolioChartsEnabled ||
      !enabled ||
      !!isPnlLoading ||
      !visibleItems.length;
    const resolveDisplayItem = (key: string): AssetRowItem | undefined => {
      const previewItem = previewItemsByKey.get(key);
      const visibleItem = visibleItemsByKey.get(key);

      if (!visibleItem) {
        return shouldUsePreviewFallback ? previewItem : undefined;
      }

      // Keep the wallet-derived preview row on screen if the scoped portfolio
      // analysis only has a placeholder row for this asset so we do not flicker
      // from a stable preview into a weaker intermediate presentation.
      const shouldPreferPreviewItem =
        !!previewItem &&
        (visibleItem.showPnlPlaceholder ||
          (!visibleItem.hasRate &&
            !visibleItem.hasPnl &&
            !visibleItem.showScopedPnlLoading));

      return shouldPreferPreviewItem ? previewItem : visibleItem;
    };

    for (const key of topAssetKeys) {
      const item = resolveDisplayItem(key);
      if (!item) {
        continue;
      }

      nextItems.push(item);
      seenKeys.add(key);
    }

    for (const item of visibleItems) {
      if (seenKeys.has(item.key)) {
        continue;
      }

      nextItems.push(item);
      if (nextItems.length >= 4) {
        break;
      }
    }

    return nextItems.slice(0, 4);
  }, [
    enabled,
    isPnlLoading,
    portfolioChartsEnabled,
    previewItems,
    topAssetKeys,
    visibleItems,
  ]);
  const shouldShowActivationPlaceholder =
    portfolioChartsEnabled &&
    hasAnyVisibleWalletBalance &&
    !items.length &&
    (!!visibleWallets.length || portfolioPopulateInProgress);

  if (shouldShowActivationPlaceholder) {
    return (
      <Container>
        <Header>
          <HomeSectionTitle>{t('Assets')}</HomeSectionTitle>
          {portfolioChartsEnabled ? (
            <AssetsGainLossDropdown
              value={gainLossMode}
              onChange={setGainLossMode}
            />
          ) : null}
        </Header>

        <AssetsList items={SKELETON_ASSET_ITEMS} forceSkeleton />

        <PlaceholderButtonContainer>
          <SkeletonPlaceholder
            backgroundColor={theme.dark ? CharcoalBlack : NeutralSlate}
            highlightColor={theme.dark ? LightBlack : GhostWhite}>
            <PlaceholderButtonShell />
          </SkeletonPlaceholder>
        </PlaceholderButtonContainer>
      </Container>
    );
  }

  if (
    !portfolioPopulateInProgress &&
    !hasAnyPortfolioData &&
    !previewItems.length
  ) {
    return null;
  }

  if (!items.length) {
    return null;
  }

  return (
    <Container>
      <Header>
        <HomeSectionTitle>{t('Assets')}</HomeSectionTitle>
        {portfolioChartsEnabled ? (
          <AssetsGainLossDropdown
            value={gainLossMode}
            onChange={setGainLossMode}
          />
        ) : null}
      </Header>

      <AssetsList
        items={items}
        isPnlLoading={isPnlLoading}
        populateInProgress={
          portfolioChartsEnabled && portfolioPopulateInProgress
        }
        isPopulateLoadingByKey={isPopulateLoadingByKey}
        presentationResetToken={presentationResetToken}
      />

      <ButtonContainer>
        <Button
          buttonStyle="secondary"
          height={50}
          buttonOutline
          testID="home-see-all-assets-button"
          accessibilityLabel={t('See All Assets')}
          onPress={() => navigation.navigate('AllAssets')}>
          {t('See All Assets')}
        </Button>
      </ButtonContainer>
    </Container>
  );
};

export default React.memo(AssetsSection);
