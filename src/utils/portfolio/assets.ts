import {matchesTokenContract} from '../../store/watchlist/coins';
import {
  addPortfolioAmount,
  portfolioAssetKey,
  type PortfolioMarketKey,
} from './assetGroup';
import {Network} from '../../constants';
import type {HomeCarouselConfig} from '../../store/app/app.models';
import type {
  PortfolioPopulateStatus,
  WalletPopulateState,
} from '../../store/portfolio/portfolio.models';
import type {
  FiatRateInterval,
  FiatRateSeriesCache,
  FiatRateSeriesReaderIdentity,
  Rates,
} from '../../store/rate/rate.models';
import type {Key, Wallet} from '../../store/wallet/wallet.models';
import type {SupportedCurrencyOption} from '../../constants/SupportedCurrencyOptions';
import {
  getWalletStableDeduplicationId,
  isWalletVisibleForKey,
} from '../../store/wallet/utils/wallet';
import {isKeyVisibleForTestnetMode} from '../../store/wallet/utils/testnet';
import {
  BitpaySupportedCoins,
  BitpaySupportedTokens,
  BitpaySupportedUtxoCoins,
} from '../../constants/currencies';
import {tokenManager} from '../../managers/TokenManager';
import {
  formatCurrencyAbbreviation,
  formatFiatAmount,
  getCurrencyAbbreviation,
  calculatePercentageDifference,
  getLastDayTimestampStartOfHourMs,
  unitStringToAtomicBigInt,
} from '../helper-methods';
import {
  createSupportedCurrencyOptionLookup,
  type SupportedCurrencyOptionLookup,
} from './supportedCurrencyOptionsLookup';
import {atomicToUnitNumber} from './core/pnl/atomic';
import {toStringOrEmpty} from '../text';
import {
  getAssetCurrentDisplayQuoteRate,
  resolveActivePortfolioDisplayQuoteCurrency,
} from './displayCurrency';
import {
  formatBigIntDecimal,
  parseAtomicToBigint,
} from '../../portfolio/core/format';
import type {FiatRateCacheRequest} from '../../portfolio/core/fiatRatesShared';
import {
  getFiatRateAssetRef,
  getFiatRateAssetRequestKey,
} from '../../portfolio/core/fiatRateIdentity';
import {getFiatRateFromSeriesCacheAtTimestamp} from './rate';

export type GainLossMode = FiatRateInterval;

export type AssetRowItem = {
  key: string;
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string;
  name: string;
  cryptoAmount: string;
  fiatAmount: string;
  deltaFiat: string;
  deltaPercent: string;
  isPositive: boolean;
  hasRate: boolean;
  hasPnl: boolean;
  showPnlPlaceholder?: boolean;
  showScopedPnlLoading?: boolean;
  pnlScopeKey?: string;
};

export type PortfolioGainLossSummary = {
  quoteCurrency: string;
  total: {
    deltaFiat: number;
    percentRatio: number;
    available: boolean;
    error?: string;
  };
  today: {
    deltaFiat: number;
    percentRatio: number;
    available: boolean;
    error?: string;
  };
};

export type LegacyLastDayPnl = {
  deltaFiat: number;
  percent: number;
  isPositive: boolean;
};

export type LegacyLastDayPnlMode = 'representativeAsset' | 'walletLevel';

export type LegacyLastDayAssetIdentity = {
  currencyAbbreviation?: string;
  chain?: string;
  tokenAddress?: string;
};

export const UNAVAILABLE_ASSET_ROW_DELTA_FIAT = '—     ';
export const UNAVAILABLE_ASSET_ROW_DELTA_PERCENT = '  —  %';

export const formatAssetRowDeltaFiat = (
  delta: number,
  quoteCurrency: string,
): string => {
  const abs = Math.abs(delta);
  const prefix = delta >= 0 ? '+' : '-';
  return `${prefix}${formatFiatAmount(abs, quoteCurrency, {
    customPrecision: 'minimal',
  })}`;
};

export const formatAssetRowDeltaPercent = (percent: number): string => {
  const normalized = Number.isFinite(percent) ? percent : 0;
  const abs = Math.abs(normalized);
  const prefix = normalized >= 0 ? '+' : '-';
  return `${prefix}${abs.toFixed(2)}%`;
};

const isPositiveFiniteNumber = (value: number): boolean =>
  Number.isFinite(value) && value > 0;

const getLegacyLastDayPnlFromBalances = (args: {
  currentFiatBalance: number | undefined;
  previousFiatBalance: number | undefined;
}): LegacyLastDayPnl | undefined => {
  const currentFiatBalance = toNumber(args.currentFiatBalance);
  const previousFiatBalance = toNumber(args.previousFiatBalance);

  if (
    !isPositiveFiniteNumber(currentFiatBalance) ||
    !isPositiveFiniteNumber(previousFiatBalance)
  ) {
    return undefined;
  }

  const deltaFiat = currentFiatBalance - previousFiatBalance;
  const percent = calculatePercentageDifference(
    currentFiatBalance,
    previousFiatBalance,
  );

  if (!Number.isFinite(deltaFiat) || !Number.isFinite(percent)) {
    return undefined;
  }

  return {
    deltaFiat,
    percent,
    isPositive: deltaFiat >= 0,
  };
};

export const getLegacyLastDayPnlFromTotals = (args: {
  currentFiatBalance: number | undefined;
  lastDayFiatBalance: number | undefined;
}): LegacyLastDayPnl | undefined =>
  getLegacyLastDayPnlFromBalances({
    currentFiatBalance: args.currentFiatBalance,
    previousFiatBalance: args.lastDayFiatBalance,
  });

const normalizeLegacyLastDayAssetIdentity = (
  identity: LegacyLastDayAssetIdentity | undefined,
):
  | {
      coin: string;
      chain?: string;
      tokenAddress?: string;
    }
  | undefined => {
  const asset = getFiatRateAssetRef({
    currencyAbbreviation: identity?.currencyAbbreviation,
    chain: identity?.chain,
    tokenAddress: identity?.tokenAddress,
  });

  return asset.coin ? asset : undefined;
};

export const getLegacyLastDayRateRequestForAsset = (
  identity: LegacyLastDayAssetIdentity | undefined,
): FiatRateCacheRequest | undefined => {
  const asset = normalizeLegacyLastDayAssetIdentity(identity);
  if (!asset?.coin) {
    return undefined;
  }

  return {
    coin: asset.coin,
    chain: asset.chain,
    tokenAddress: asset.tokenAddress,
    intervals: ['1D'],
  };
};

const dedupeLegacyLastDayRateRequests = (
  requests: Array<FiatRateCacheRequest | undefined>,
): FiatRateCacheRequest[] => {
  const out: FiatRateCacheRequest[] = [];
  const seen = new Set<string>();

  for (const request of requests) {
    if (!request?.coin) {
      continue;
    }

    const key = getFiatRateAssetRequestKey({
      coin: request.coin,
      chain: request.chain,
      tokenAddress: request.tokenAddress,
    });
    if (!key || seen.has(key)) {
      continue;
    }

    seen.add(key);
    out.push(request);
  }

  return out;
};

const buildLegacyLastDayRateRequestsForAssetIdentities = (
  identities: LegacyLastDayAssetIdentity[],
): FiatRateCacheRequest[] =>
  dedupeLegacyLastDayRateRequests(
    identities.map(getLegacyLastDayRateRequestForAsset),
  );

const getV4PreviousFiatForAsset = (args: {
  currentFiatBalance: number | undefined;
  rates?: Rates;
  fiatRateSeriesCache?: FiatRateSeriesCache;
  quoteCurrency?: string;
  baselineTimestampMs?: number;
  identity: LegacyLastDayAssetIdentity;
}): number | undefined => {
  const currentFiatBalance = toNumber(args.currentFiatBalance);
  if (!isPositiveFiniteNumber(currentFiatBalance)) {
    return undefined;
  }

  const quoteCurrency = resolveActivePortfolioDisplayQuoteCurrency({
    quoteCurrency: args.quoteCurrency,
  });
  const asset = normalizeLegacyLastDayAssetIdentity(args.identity);
  if (!asset?.coin) {
    return undefined;
  }

  const currentRate = getAssetCurrentDisplayQuoteRate({
    rates: args.rates,
    currencyAbbreviation: asset.coin,
    chain: asset.chain || asset.coin,
    tokenAddress: asset.tokenAddress,
    quoteCurrency,
  });
  if (typeof currentRate !== 'number' || !isPositiveFiniteNumber(currentRate)) {
    return undefined;
  }

  const identity: FiatRateSeriesReaderIdentity | undefined = asset.tokenAddress
    ? {chain: asset.chain, tokenAddress: asset.tokenAddress}
    : undefined;
  const previousRate = getFiatRateFromSeriesCacheAtTimestamp({
    fiatRateSeriesCache: args.fiatRateSeriesCache,
    fiatCode: quoteCurrency,
    currencyAbbreviation: asset.coin,
    interval: '1D',
    timestampMs:
      typeof args.baselineTimestampMs === 'number'
        ? args.baselineTimestampMs
        : getLastDayTimestampStartOfHourMs(),
    method: 'linear',
    identity,
  });
  if (
    typeof previousRate !== 'number' ||
    !isPositiveFiniteNumber(previousRate)
  ) {
    return undefined;
  }

  const previousFiatBalance = currentFiatBalance * (previousRate / currentRate);
  return isPositiveFiniteNumber(previousFiatBalance)
    ? previousFiatBalance
    : undefined;
};

export const getLegacyLastDayPnlForRepresentativeAsset = (args: {
  currentFiatBalance: number | undefined;
  fallbackLastDayFiatBalance?: number | undefined;
  rates?: Rates;
  fiatRateSeriesCache?: FiatRateSeriesCache;
  quoteCurrency?: string;
  baselineTimestampMs?: number;
  identity: LegacyLastDayAssetIdentity;
}): LegacyLastDayPnl | undefined => {
  const previousFiatFromV4 = getV4PreviousFiatForAsset(args);
  const v4Pnl = getLegacyLastDayPnlFromBalances({
    currentFiatBalance: args.currentFiatBalance,
    previousFiatBalance: previousFiatFromV4,
  });

  return (
    v4Pnl ??
    getLegacyLastDayPnlFromTotals({
      currentFiatBalance: args.currentFiatBalance,
      lastDayFiatBalance: args.fallbackLastDayFiatBalance,
    })
  );
};

export const buildLegacyLastDayRateRequestsForWallets = (args: {
  wallets: Wallet[] | undefined;
}): FiatRateCacheRequest[] => {
  return buildLegacyLastDayRateRequestsForAssetIdentities(
    (args.wallets || []).filter(wallet => toNumber(wallet?.balance?.fiat) > 0),
  );
};

export const getLegacyLastDayPnlForWallets = (args: {
  wallets: Wallet[] | undefined;
  currentFiatBalance: number | undefined;
  rates?: Rates;
  fiatRateSeriesCache?: FiatRateSeriesCache;
  quoteCurrency?: string;
  baselineTimestampMs?: number;
}): LegacyLastDayPnl | undefined => {
  const wallets = args.wallets || [];
  const currentFiatBalance = toNumber(args.currentFiatBalance);
  if (!isPositiveFiniteNumber(currentFiatBalance)) {
    return undefined;
  }

  let previousFiatTotal = 0;
  for (const wallet of wallets) {
    const walletCurrentFiat = toNumber(wallet?.balance?.fiat);
    if (!isPositiveFiniteNumber(walletCurrentFiat)) {
      continue;
    }

    const previousFiatFromV4 = getV4PreviousFiatForAsset({
      currentFiatBalance: walletCurrentFiat,
      rates: args.rates,
      fiatRateSeriesCache: args.fiatRateSeriesCache,
      quoteCurrency: args.quoteCurrency,
      baselineTimestampMs: args.baselineTimestampMs,
      identity: {
        currencyAbbreviation: wallet.currencyAbbreviation,
        chain: wallet.chain,
        tokenAddress: wallet.tokenAddress,
      },
    });
    const fallbackLastDayFiat = toNumber(wallet?.balance?.fiatLastDay);
    const previousFiat =
      previousFiatFromV4 ??
      (isPositiveFiniteNumber(fallbackLastDayFiat) ? fallbackLastDayFiat : 0);

    if (isPositiveFiniteNumber(previousFiat)) {
      previousFiatTotal += previousFiat;
    }
  }

  return getLegacyLastDayPnlFromBalances({
    currentFiatBalance,
    previousFiatBalance: previousFiatTotal,
  });
};

export const sortAssetRowItemsByHasRate = (
  items: AssetRowItem[],
): AssetRowItem[] => {
  const arr = items || [];
  if (arr.length < 2) {
    return arr.slice();
  }
  const withRate: AssetRowItem[] = [];
  const withoutRate: AssetRowItem[] = [];
  for (const item of arr) {
    if (item?.hasRate) {
      withRate.push(item);
      continue;
    }
    withoutRate.push(item);
  }
  return withRate.concat(withoutRate);
};

const buildAssetFiatPriorityEntries = (
  wallets: Wallet[] | undefined,
  marketKey?: PortfolioMarketKey,
): Array<{
  wallet: Wallet;
  index: number;
  groupKey: string;
  fiatBalance: number;
}> => {
  return (wallets || []).map((wallet, index) => ({
    wallet,
    index,
    groupKey: portfolioAssetKey(wallet, marketKey),
    fiatBalance: Math.max(0, toNumber(wallet.balance?.fiat)),
  }));
};

export const buildAssetFiatPriorityByKey = (
  wallets: Wallet[] | undefined,
  marketKey?: PortfolioMarketKey,
): Record<string, {fiatBalance: number; firstIndex: number}> => {
  const out: Record<string, {fiatBalance: number; firstIndex: number}> = {};

  for (const item of buildAssetFiatPriorityEntries(wallets, marketKey)) {
    if (!item.groupKey) {
      continue;
    }

    const existing = out[item.groupKey];
    if (!existing) {
      out[item.groupKey] = {
        fiatBalance: item.fiatBalance,
        firstIndex: item.index,
      };
      continue;
    }

    existing.fiatBalance += item.fiatBalance;
    existing.firstIndex = Math.min(existing.firstIndex, item.index);
  }

  return out;
};

export const sortAssetRowItemsByAssetFiatPriority = (args: {
  marketKey?: PortfolioMarketKey;
  items: AssetRowItem[];
  wallets: Wallet[] | undefined;
}): AssetRowItem[] => {
  const priorityByKey = buildAssetFiatPriorityByKey(
    args.wallets,
    args.marketKey,
  );
  const indexedItems = (args.items || []).map((item, index) => ({
    item,
    index,
    priority: priorityByKey[item.key],
  }));

  return indexedItems
    .slice()
    .sort((a, b) => {
      const fiatDiff =
        (b.priority?.fiatBalance || 0) - (a.priority?.fiatBalance || 0);
      if (fiatDiff !== 0) {
        return fiatDiff;
      }

      const priorityIndexDiff =
        (a.priority?.firstIndex ?? Number.MAX_SAFE_INTEGER) -
        (b.priority?.firstIndex ?? Number.MAX_SAFE_INTEGER);
      if (priorityIndexDiff !== 0) {
        return priorityIndexDiff;
      }

      return a.index - b.index;
    })
    .map(entry => entry.item);
};

type AssetPreviewGroup = {
  key: string;
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string;
  representativeWallet: Wallet;
  decimals: number;
  fiatValue: number;
  lastDayFiatValue: number;
  totalAtomic: bigint;
  firstIndex: number;
};

const buildAssetPreviewGroupsFromWallets = (args: {
  wallets: Wallet[] | undefined;
  orderedAssetKeys?: string[];
  marketKey?: PortfolioMarketKey;
}): AssetPreviewGroup[] => {
  const groupByKey = new Map<string, AssetPreviewGroup>();

  for (const [index, wallet] of (args.wallets || []).entries()) {
    const key = portfolioAssetKey(wallet, args.marketKey);
    if (!key) {
      continue;
    }

    const {unitDecimals} = getWalletUnitInfo(wallet);
    const atomicBalance = getWalletLiveAtomicBalance({
      wallet,
      unitDecimals,
    });
    const fiatValue = Math.max(0, toNumber(wallet.balance?.fiat));
    const lastDayFiatValue = Math.max(0, toNumber(wallet.balance?.fiatLastDay));
    const existing = groupByKey.get(key);

    if (!existing) {
      groupByKey.set(key, {
        key,
        currencyAbbreviation:
          getPortfolioWalletCurrencyAbbreviationLower(wallet),
        chain: getPortfolioWalletChain(wallet),
        tokenAddress: getPortfolioWalletTokenAddress(wallet),
        representativeWallet: wallet,
        decimals: unitDecimals,
        fiatValue,
        lastDayFiatValue,
        totalAtomic: atomicBalance,
        firstIndex: index,
      });
      continue;
    }

    existing.fiatValue += fiatValue;
    existing.lastDayFiatValue += lastDayFiatValue;
    addPortfolioAmount(existing, atomicBalance, unitDecimals);
    existing.firstIndex = Math.min(existing.firstIndex, index);

    const shouldPromoteRepresentative =
      !existing.tokenAddress && (existing.chain || '').toLowerCase() === key
        ? false
        : !getPortfolioWalletTokenAddress(wallet) &&
          getPortfolioWalletChainLower(wallet) === key;

    if (shouldPromoteRepresentative) {
      existing.chain = getPortfolioWalletChain(wallet);
      existing.tokenAddress = getPortfolioWalletTokenAddress(wallet);
      existing.representativeWallet = wallet;
    }
  }

  const groups = Array.from(groupByKey.values());
  const groupsByKey = new Map(groups.map(group => [group.key, group]));
  const orderedGroups = Array.isArray(args.orderedAssetKeys)
    ? args.orderedAssetKeys
        ?.map(key =>
          groupsByKey.get(
            key?.includes(':') ? key : String(key || '').toLowerCase(),
          ),
        )
        .filter(
          (group): group is NonNullable<typeof group> =>
            !!group && group.fiatValue > 0,
        ) || []
    : groups
        .filter(group => group.fiatValue > 0)
        .sort((left, right) => {
          const fiatDiff = right.fiatValue - left.fiatValue;
          if (fiatDiff !== 0) {
            return fiatDiff;
          }

          return left.firstIndex - right.firstIndex;
        });

  return orderedGroups;
};

export const buildLegacyLastDayRateRequestsForAssetRows = (args: {
  wallets: Wallet[] | undefined;
  orderedAssetKeys?: string[];
  marketKey?: PortfolioMarketKey;
}): FiatRateCacheRequest[] => {
  return buildLegacyLastDayRateRequestsForAssetIdentities(
    buildAssetPreviewGroupsFromWallets({
      wallets: args.wallets,
      orderedAssetKeys: args.orderedAssetKeys,
      marketKey: args.marketKey,
    }).filter(group => group.fiatValue > 0),
  );
};

export const buildAssetPreviewRowItemsFromWallets = (args: {
  wallets: Wallet[] | undefined;
  quoteCurrency?: string;
  orderedAssetKeys?: string[];
  marketKey?: PortfolioMarketKey;
  showScopedPnlLoading?: boolean;
  includeLegacyLastDayPnl?: boolean;
  rates?: Rates;
  fiatRateSeriesCache?: FiatRateSeriesCache;
  baselineTimestampMs?: number;
}): AssetRowItem[] => {
  const quoteCurrency = resolveActivePortfolioDisplayQuoteCurrency({
    quoteCurrency: args.quoteCurrency,
  });
  const orderedGroups = buildAssetPreviewGroupsFromWallets({
    wallets: args.wallets,
    orderedAssetKeys: args.orderedAssetKeys,
    marketKey: args.marketKey,
  });

  return orderedGroups.map(group => {
    const legacyPnl = args.includeLegacyLastDayPnl
      ? getLegacyLastDayPnlForRepresentativeAsset({
          currentFiatBalance: group.fiatValue,
          fallbackLastDayFiatBalance: group.lastDayFiatValue,
          rates: args.rates,
          fiatRateSeriesCache: args.fiatRateSeriesCache,
          quoteCurrency,
          baselineTimestampMs: args.baselineTimestampMs,
          identity: {
            currencyAbbreviation: group.currencyAbbreviation,
            chain: group.chain,
            tokenAddress: group.tokenAddress,
          },
        })
      : undefined;
    const showPnlPlaceholder = args.includeLegacyLastDayPnl && !legacyPnl;

    return {
      key: group.key,
      currencyAbbreviation: group.currencyAbbreviation,
      chain: group.chain,
      tokenAddress: group.tokenAddress,
      name: formatCurrencyAbbreviation(group.currencyAbbreviation),
      cryptoAmount: formatBigIntDecimal(
        group.totalAtomic,
        group.decimals,
        Math.min(group.decimals, 8),
      ),
      fiatAmount: formatFiatAmount(group.fiatValue, quoteCurrency, {
        customPrecision: 'minimal',
      }),
      deltaFiat: legacyPnl
        ? formatAssetRowDeltaFiat(legacyPnl.deltaFiat, quoteCurrency)
        : showPnlPlaceholder
        ? UNAVAILABLE_ASSET_ROW_DELTA_FIAT
        : '',
      deltaPercent: legacyPnl
        ? formatAssetRowDeltaPercent(legacyPnl.percent)
        : showPnlPlaceholder
        ? UNAVAILABLE_ASSET_ROW_DELTA_PERCENT
        : '',
      isPositive: legacyPnl?.isPositive ?? true,
      hasRate: group.fiatValue > 0,
      hasPnl: !!legacyPnl,
      showPnlPlaceholder,
      showScopedPnlLoading:
        !legacyPnl && !showPnlPlaceholder && !!args.showScopedPnlLoading,
    };
  });
};

type AssetRowItemSupportInfo = {
  option: SupportedCurrencyOption | undefined;
  isExactMatch: boolean;
  isStable: boolean;
};

const isExactSupportedOptionMatchForAssetRowItem = (args: {
  item: AssetRowItem;
  option: SupportedCurrencyOption;
}): boolean => {
  return (
    (args.option.currencyAbbreviation || '').toLowerCase() ===
      (args.item.currencyAbbreviation || '').toLowerCase() &&
    (args.option.chain || '').toLowerCase() ===
      (args.item.chain || '').toLowerCase() &&
    (args.option.tokenAddress || '').toLowerCase() ===
      (args.item.tokenAddress || '').toLowerCase()
  );
};

const canNavigateToExchangeRateForAssetRowItemWithSupportInfo = (args: {
  item: AssetRowItem;
  supportInfo: AssetRowItemSupportInfo;
}): boolean => {
  return (
    !!args.item.hasRate &&
    !!args.supportInfo.option &&
    args.supportInfo.isExactMatch // &&
    // !args.supportInfo.isStable
  );
};

export const canNavigateToExchangeRateForAssetRowItem = (args: {
  item: AssetRowItem;
  options: SupportedCurrencyOption[];
}): boolean => {
  return canNavigateToExchangeRateForAssetRowItemWithSupportInfo({
    item: args.item,
    supportInfo: getAssetRowItemSupportInfo(args),
  });
};

export const getDisplayAssetRowItems = (
  items: AssetRowItem[],
): AssetRowItem[] => {
  return sortAssetRowItemsByHasRate(items || []);
};

const getAssetRowItemSupportInfo = (args: {
  item: AssetRowItem;
  options: SupportedCurrencyOption[];
}): AssetRowItemSupportInfo => {
  const option = findSupportedCurrencyOptionForAsset({
    options: args.options,
    currencyAbbreviation: args.item.currencyAbbreviation,
    chain: args.item.chain,
    tokenAddress: args.item.tokenAddress,
  });

  if (!option) {
    return {option: undefined, isExactMatch: false, isStable: false};
  }

  const isExactMatch = isExactSupportedOptionMatchForAssetRowItem({
    item: args.item,
    option,
  });
  if (!isExactMatch) {
    return {option, isExactMatch: false, isStable: false};
  }

  const currencyName = getCurrencyAbbreviation(
    option.tokenAddress ? option.tokenAddress : option.currencyAbbreviation,
    option.chain,
  );

  const isStable =
    BitpaySupportedCoins[currencyName]?.properties?.isStableCoin ||
    BitpaySupportedTokens[currencyName]?.properties?.isStableCoin;

  return {option, isExactMatch: true, isStable: !!isStable};
};

const toNumber = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

const toOptionalString = (value: unknown): string | undefined => {
  const normalized = toStringOrEmpty(value);
  return normalized === '' ? undefined : normalized;
};

type WalletWithTokenCredentials = Wallet & {
  credentials?: {
    token?: {
      decimals?: unknown;
    };
  };
};

export const getPortfolioWalletId = (wallet: Wallet | undefined): string => {
  return toStringOrEmpty(wallet?.id);
};

export const getPortfolioWalletCurrencyAbbreviation = (
  wallet: Wallet | undefined,
): string => {
  return toStringOrEmpty(wallet?.currencyAbbreviation);
};

export const getPortfolioWalletCurrencyAbbreviationLower = (
  wallet: Wallet | undefined,
): string => {
  return getPortfolioWalletCurrencyAbbreviation(wallet).toLowerCase();
};

export const getPortfolioWalletChain = (
  wallet: Wallet | undefined,
  fallback = '',
): string => {
  return toStringOrEmpty(wallet?.chain || fallback);
};

export const getPortfolioWalletChainLower = (
  wallet: Wallet | undefined,
  fallback = '',
): string => {
  return getPortfolioWalletChain(wallet, fallback).toLowerCase();
};

export const getPortfolioWalletTokenAddress = (
  wallet: Wallet | undefined,
): string | undefined => {
  return toOptionalString(wallet?.tokenAddress);
};

export const isPortfolioWalletOnMainnet = (
  wallet: Wallet | undefined,
): boolean => {
  return wallet?.network === Network.mainnet;
};

const getPortfolioWalletTokenDecimals = (
  wallet: Wallet | undefined,
): number | undefined => {
  const decimals = (wallet as WalletWithTokenCredentials | undefined)
    ?.credentials?.token?.decimals;
  return typeof decimals === 'number' && Number.isFinite(decimals)
    ? decimals
    : undefined;
};

export const getQuoteCurrency = (args: {
  quoteCurrency?: string;
  portfolioQuoteCurrency?: string;
  defaultAltCurrencyIsoCode?: string;
}): string => {
  const defaultAltCurrencyIsoCode =
    toStringOrEmpty(args.defaultAltCurrencyIsoCode).trim() ||
    toStringOrEmpty(args.portfolioQuoteCurrency).trim();

  return resolveActivePortfolioDisplayQuoteCurrency({
    quoteCurrency: args.quoteCurrency,
    defaultAltCurrencyIsoCode,
  });
};

const isTerminalWalletPopulateState = (
  state: WalletPopulateState | undefined,
): boolean => state === 'done' || state === 'error';

const getUniquePopulateWalletIds = (walletIds: string[]): string[] => {
  return Array.from(
    new Set(
      (walletIds || []).filter(
        (walletId): walletId is string =>
          typeof walletId === 'string' && walletId.length > 0,
      ),
    ),
  );
};

const getActivePopulateScopeWalletIds = (
  populateStatus: PortfolioPopulateStatus,
): Set<string> => {
  const statusById = populateStatus.walletStatusById || {};
  return new Set<string>([
    ...Object.keys(statusById),
    ...(populateStatus.currentWalletId ? [populateStatus.currentWalletId] : []),
  ]);
};

export const isPopulateLoadingForWallets = (args: {
  populateStatus: PortfolioPopulateStatus | undefined;
  wallets: Wallet[] | undefined;
}): boolean => {
  const populateStatus = args.populateStatus;
  if (!populateStatus?.inProgress) {
    return false;
  }

  const inScopeWalletIds = getActivePopulateScopeWalletIds(populateStatus);
  const relevantWalletIds = getUniquePopulateWalletIds(
    (args.wallets || []).map(getPortfolioWalletId),
  ).filter(wid => inScopeWalletIds.has(wid));
  if (!relevantWalletIds.length) {
    return false;
  }

  const statusById = populateStatus.walletStatusById || {};
  return relevantWalletIds.some(wid => {
    if (
      populateStatus.currentWalletId &&
      wid === populateStatus.currentWalletId
    ) {
      return true;
    }
    return statusById[wid] === 'in_progress';
  });
};

export type PortfolioPopulateProgress = {
  completed: number;
  total: number;
};

/**
 * Progress of the running populate restricted to the given wallets (e.g. a
 * chart's scope). Returns undefined when no populate is running for them, so
 * callers can fall back to an uncaptioned loading state.
 */
export const getPopulateProgressForWallets = (args: {
  populateStatus: PortfolioPopulateStatus | undefined;
  wallets: Wallet[] | undefined;
}): PortfolioPopulateProgress | undefined => {
  const populateStatus = args.populateStatus;
  if (!populateStatus?.inProgress) {
    return undefined;
  }

  const inScopeWalletIds = getActivePopulateScopeWalletIds(populateStatus);
  const relevantWalletIds = getUniquePopulateWalletIds(
    (args.wallets || []).map(getPortfolioWalletId),
  ).filter(wid => inScopeWalletIds.has(wid));
  if (!relevantWalletIds.length) {
    return undefined;
  }

  const statusById = populateStatus.walletStatusById || {};
  const completed = relevantWalletIds.filter(wid =>
    isTerminalWalletPopulateState(statusById[wid]),
  ).length;

  return {completed, total: relevantWalletIds.length};
};

const arePopulateWalletIdsComplete = (args: {
  populateStatus: PortfolioPopulateStatus | undefined;
  walletIds: string[];
  requireAllWalletsInScope?: boolean;
}): boolean => {
  const populateStatus = args.populateStatus;
  if (!populateStatus?.inProgress) {
    return false;
  }

  const walletIds = getUniquePopulateWalletIds(args.walletIds || []);
  if (!walletIds.length) {
    return false;
  }

  const inScopeWalletIds = getActivePopulateScopeWalletIds(populateStatus);
  const scopedWalletIds = walletIds.filter(walletId =>
    inScopeWalletIds.has(walletId),
  );
  if (!scopedWalletIds.length) {
    return false;
  }

  if (
    args.requireAllWalletsInScope &&
    scopedWalletIds.length !== walletIds.length
  ) {
    return false;
  }

  const statusById = populateStatus.walletStatusById || {};
  return scopedWalletIds.every(walletId =>
    isTerminalWalletPopulateState(statusById[walletId]),
  );
};

export const hasCompletedPopulateForWalletIds = arePopulateWalletIdsComplete;

export const hasCompletedPopulateForWallets = (args: {
  populateStatus: PortfolioPopulateStatus | undefined;
  wallets: Wallet[] | undefined;
  requireAllWalletsInScope?: boolean;
}): boolean => {
  return hasCompletedPopulateForWalletIds({
    populateStatus: args.populateStatus,
    walletIds: (args.wallets || []).map(getPortfolioWalletId),
    requireAllWalletsInScope: !!args.requireAllWalletsInScope,
  });
};

export const getPercentageDifferenceFromPercentRatio = (
  percentRatio: number,
): number | null => {
  const pct = percentRatio * 100;
  if (!Number.isFinite(pct)) {
    return null;
  }

  return Number(pct.toFixed(2));
};

export const getLegacyPercentageDifferenceFromTotals = (args: {
  totalBalance: number;
  totalBalanceLastDay: number | undefined;
}): number | null => {
  return (
    getLegacyLastDayPnlFromTotals({
      currentFiatBalance: args.totalBalance,
      lastDayFiatBalance: args.totalBalanceLastDay,
    })?.percent ?? null
  );
};

export const getKeyLastDayPercentageDifference = (args: {
  totalBalance: number;
  hasSnapshots: boolean;
  hasSnapshotsBeforePopulateStarted: boolean;
  isPopulateLoading: boolean;
  legacyPercentageDifference: number | null;
  portfolioPercentageDifference: number | null;
}): number | null => {
  if (!(args.totalBalance > 0)) {
    return null;
  }
  if (!args.hasSnapshots) {
    return args.legacyPercentageDifference;
  }

  if (args.isPopulateLoading && !args.hasSnapshotsBeforePopulateStarted) {
    return args.legacyPercentageDifference;
  }

  if (args.portfolioPercentageDifference === null) {
    return args.legacyPercentageDifference;
  }

  return args.portfolioPercentageDifference;
};

export const getHiddenKeyIdsFromHomeCarouselConfig = (args: {
  keys: Record<string, Key> | undefined;
  homeCarouselConfig: HomeCarouselConfig[] | undefined;
}): Set<string> => {
  const hidden = new Set<string>();
  const cfg = Array.isArray(args.homeCarouselConfig)
    ? args.homeCarouselConfig
    : [];
  for (const item of cfg) {
    const id = item?.id;
    if (!id) {
      continue;
    }
    if (item?.show === false && !!args.keys?.[id]) {
      hidden.add(id);
    }
  }
  return hidden;
};

export const getVisibleKeysFromKeys = (
  keys: Record<string, Key> | undefined,
  homeCarouselConfig?: HomeCarouselConfig[] | undefined,
): Key[] => {
  const all = (Object.values(keys || {}) as Key[]).filter(key =>
    isKeyVisibleForTestnetMode(key),
  );
  if (!homeCarouselConfig?.length) {
    return all;
  }
  const hiddenKeyIds = getHiddenKeyIdsFromHomeCarouselConfig({
    keys,
    homeCarouselConfig,
  });
  if (!hiddenKeyIds.size) {
    return all;
  }
  return all.filter(k => !hiddenKeyIds.has(k.id));
};

const getUniqueWalletsByStableDeduplicationId = (
  wallets: Wallet[] | undefined,
): Wallet[] => {
  const seenWalletIds = new Set<string>();
  const uniqueWallets: Wallet[] = [];

  for (const wallet of wallets || []) {
    const stableWalletId = getWalletStableDeduplicationId(wallet);
    if (stableWalletId && seenWalletIds.has(stableWalletId)) {
      continue;
    }

    if (stableWalletId) {
      seenWalletIds.add(stableWalletId);
    }
    uniqueWallets.push(wallet);
  }

  return uniqueWallets;
};

export const getVisibleWalletsForKey = (key: Key | undefined): Wallet[] =>
  getUniqueWalletsByStableDeduplicationId(key?.wallets).filter(wallet =>
    isWalletVisibleForKey(key, wallet),
  );

export const getVisibleWalletsFromKeys = (
  keys: Record<string, Key> | undefined,
  homeCarouselConfig?: HomeCarouselConfig[] | undefined,
): Wallet[] => {
  return getUniqueWalletsByStableDeduplicationId(
    getVisibleKeysFromKeys(keys, homeCarouselConfig).flatMap(
      getVisibleWalletsForKey,
    ),
  );
};

export const buildWalletIdsByAssetGroupKey = (
  wallets: Wallet[] | undefined,
  marketKey?: PortfolioMarketKey,
): Record<string, string[]> => {
  const map: Record<string, string[]> = {};
  for (const w of wallets || []) {
    const id = getPortfolioWalletId(w);
    if (!isPortfolioWalletOnMainnet(w)) {
      continue;
    }

    const groupKey = portfolioAssetKey(w, marketKey);
    if (!id || !groupKey) {
      continue;
    }

    if (!map[groupKey]) {
      map[groupKey] = [];
    }
    map[groupKey].push(id);
  }
  return map;
};

export const sortWalletsByAssetFiatPriority = (
  wallets: Wallet[] | undefined,
): Wallet[] => {
  const indexedWallets = buildAssetFiatPriorityEntries(wallets);
  const priorityByKey = buildAssetFiatPriorityByKey(wallets);

  return indexedWallets
    .slice()
    .sort((a, b) => {
      const groupFiatDiff =
        (priorityByKey[b.groupKey]?.fiatBalance || 0) -
        (priorityByKey[a.groupKey]?.fiatBalance || 0);
      if (groupFiatDiff !== 0) {
        return groupFiatDiff;
      }

      const walletFiatDiff = b.fiatBalance - a.fiatBalance;
      if (walletFiatDiff !== 0) {
        return walletFiatDiff;
      }

      return a.index - b.index;
    })
    .map(item => item.wallet);
};

const EMPTY_SUPPORTED_CURRENCY_OPTIONS: SupportedCurrencyOption[] = [];
const supportedCurrencyOptionLookupCache = new WeakMap<
  SupportedCurrencyOption[],
  SupportedCurrencyOptionLookup
>();

const getSupportedCurrencyOptionLookup = (
  options: SupportedCurrencyOption[] | undefined,
): SupportedCurrencyOptionLookup => {
  const optionsRef = options || EMPTY_SUPPORTED_CURRENCY_OPTIONS;
  const cached = supportedCurrencyOptionLookupCache.get(optionsRef);
  if (cached) {
    return cached;
  }

  const lookup = createSupportedCurrencyOptionLookup(optionsRef);
  supportedCurrencyOptionLookupCache.set(optionsRef, lookup);
  return lookup;
};

export const findSupportedCurrencyOptionForAsset = (args: {
  options: SupportedCurrencyOption[];
  currencyAbbreviation?: string;
  chain?: string;
  tokenAddress?: string;
}): SupportedCurrencyOption | undefined => {
  return getSupportedCurrencyOptionLookup(args.options).getOption({
    currencyAbbreviation: args.currencyAbbreviation,
    chain: args.chain,
    tokenAddress: args.tokenAddress,
  });
};

const getWalletUnitInfo = (
  wallet: Wallet,
): {
  unitDecimals: number;
  unitToSatoshi: number;
} => {
  const chain = getPortfolioWalletChainLower(wallet);
  const tokenAddress = getPortfolioWalletTokenAddress(wallet);

  const inferUnitToSatoshiFromLiveBalance = (): number | undefined => {
    const sat = toNumber(wallet.balance?.sat);
    const cryptoStr = wallet.balance?.crypto;
    const crypto = toNumber(
      typeof cryptoStr === 'string' ? cryptoStr.replace(/,/g, '') : cryptoStr,
    );

    if (!(sat > 0) || !(crypto > 0)) {
      return undefined;
    }

    const inferred = sat / crypto;
    if (!Number.isFinite(inferred) || !(inferred > 0)) {
      return undefined;
    }

    const pow10 = Math.pow(10, Math.round(Math.log10(inferred)));
    const nearPow10 =
      Number.isFinite(pow10) && pow10 > 0
        ? Math.abs(inferred - pow10) / pow10 < 0.05
        : false;

    return nearPow10 ? pow10 : inferred;
  };

  if (tokenAddress) {
    const currencyName = getCurrencyAbbreviation(tokenAddress, chain);
    const credentialsTokenDecimals = getPortfolioWalletTokenDecimals(wallet);

    const supportedUnitDecimals =
      BitpaySupportedTokens[currencyName]?.unitInfo?.unitDecimals;
    const supportedUnitToSatoshi =
      BitpaySupportedTokens[currencyName]?.unitInfo?.unitToSatoshi;

    if (
      typeof supportedUnitDecimals === 'number' &&
      typeof supportedUnitToSatoshi === 'number' &&
      supportedUnitToSatoshi > 0
    ) {
      return {
        unitDecimals: supportedUnitDecimals,
        unitToSatoshi: supportedUnitToSatoshi,
      };
    }

    const tokenDataByAddress =
      tokenManager.getTokenOptions().tokenDataByAddress;
    const tokenDataUnitDecimals =
      tokenDataByAddress?.[currencyName]?.unitInfo?.unitDecimals;
    const tokenDataUnitToSatoshi =
      tokenDataByAddress?.[currencyName]?.unitInfo?.unitToSatoshi;

    return {
      unitDecimals:
        typeof credentialsTokenDecimals === 'number'
          ? credentialsTokenDecimals
          : typeof tokenDataUnitDecimals === 'number'
          ? tokenDataUnitDecimals
          : typeof supportedUnitDecimals === 'number'
          ? supportedUnitDecimals
          : 0,
      unitToSatoshi:
        typeof credentialsTokenDecimals === 'number' &&
        credentialsTokenDecimals >= 0
          ? Math.pow(10, credentialsTokenDecimals)
          : typeof tokenDataUnitToSatoshi === 'number' &&
            tokenDataUnitToSatoshi > 0
          ? tokenDataUnitToSatoshi
          : typeof supportedUnitToSatoshi === 'number' &&
            supportedUnitToSatoshi > 0
          ? supportedUnitToSatoshi
          : inferUnitToSatoshiFromLiveBalance() || 1,
    };
  }

  const unitDecimals = BitpaySupportedCoins[chain]?.unitInfo?.unitDecimals;
  const unitToSatoshi = BitpaySupportedCoins[chain]?.unitInfo?.unitToSatoshi;
  return {
    unitDecimals: typeof unitDecimals === 'number' ? unitDecimals : 0,
    unitToSatoshi:
      typeof unitToSatoshi === 'number' && unitToSatoshi > 0
        ? unitToSatoshi
        : 1,
  };
};

const getWalletAtomicBalanceFromCryptoBalance = (args: {
  wallet: Wallet;
  unitDecimals: number;
}): bigint => {
  const crypto = args.wallet.balance?.crypto;
  const unitString =
    typeof crypto === 'string' ? crypto.replace(/,/g, '') : '0';
  return unitStringToAtomicBigInt(unitString, args.unitDecimals);
};

export const getWalletLiveAtomicBalance = (args: {
  wallet: Wallet;
  unitDecimals: number;
}): bigint => {
  const chain = getPortfolioWalletChainLower(args.wallet);
  const sat = args.wallet.balance?.sat;
  const satConfirmedLocked = args.wallet.balance?.satConfirmedLocked;
  const satConfirmed = args.wallet.balance?.satConfirmed;
  const satPending = args.wallet.balance?.satPending;

  if (
    typeof sat === 'number' &&
    Number.isFinite(sat) &&
    sat >= 0 &&
    Math.trunc(sat) === sat
  ) {
    // parseAtomicToBigint reads the number's decimal form, as the snapshot
    // balances parsed from history strings are: BigInt(n) would give the
    // IEEE-754 value, a few units off above MAX_SAFE_INTEGER (any EVM balance
    // over ~0.009 ETH), and read as balance drift. Unlike BigInt(toString()),
    // it also takes the exponent form toString() uses at >= 1e21.
    const includeConfirmedLocked =
      (chain === 'xrp' || chain === 'sol') &&
      typeof satConfirmedLocked === 'number' &&
      Number.isFinite(satConfirmedLocked) &&
      satConfirmedLocked >= 0 &&
      Math.trunc(satConfirmedLocked) === satConfirmedLocked;
    try {
      const satAtomicBase = parseAtomicToBigint(sat);
      const satAtomic = includeConfirmedLocked
        ? satAtomicBase + parseAtomicToBigint(satConfirmedLocked)
        : satAtomicBase;
      const shouldTreatPendingAsAvailable =
        !!BitpaySupportedUtxoCoins[chain] &&
        typeof satPending === 'number' &&
        Number.isFinite(satPending) &&
        satPending > 0 &&
        Math.trunc(satPending) === satPending &&
        typeof satConfirmed === 'number' &&
        Number.isFinite(satConfirmed) &&
        satConfirmed >= 0 &&
        Math.trunc(satConfirmed) === satConfirmed &&
        satAtomicBase === parseAtomicToBigint(satConfirmed);

      const satWithPendingAtomic = shouldTreatPendingAsAvailable
        ? satAtomic + parseAtomicToBigint(satPending)
        : satAtomic;

      if (satWithPendingAtomic > 0n) {
        return satWithPendingAtomic;
      }

      const cryptoAtomic = getWalletAtomicBalanceFromCryptoBalance(args);
      return cryptoAtomic > 0n ? cryptoAtomic : satWithPendingAtomic;
    } catch {}
  }

  return getWalletAtomicBalanceFromCryptoBalance(args);
};

export const getWalletLiveFiatBalance = (args: {
  wallet: Wallet;
  rates?: Rates;
  quoteCurrency?: string;
}): number => {
  const quoteCurrency = resolveActivePortfolioDisplayQuoteCurrency({
    quoteCurrency: args.quoteCurrency,
  });
  const wallet = args.wallet;
  const currentRate = getAssetCurrentDisplayQuoteRate({
    rates: args.rates,
    currencyAbbreviation: wallet.currencyAbbreviation,
    chain: wallet.chain,
    tokenAddress: wallet.tokenAddress,
    quoteCurrency,
  });

  if (
    typeof currentRate !== 'number' ||
    !Number.isFinite(currentRate) ||
    currentRate <= 0
  ) {
    return 0;
  }

  const {unitDecimals} = getWalletUnitInfo(wallet);
  const liveAtomicBalance = getWalletLiveAtomicBalance({
    wallet,
    unitDecimals,
  });

  return atomicToUnitNumber(liveAtomicBalance, unitDecimals) * currentRate;
};

export const walletHasNonZeroLiveBalance = (wallet: Wallet): boolean => {
  const {unitDecimals} = getWalletUnitInfo(wallet);
  const liveAtomicBalance = getWalletLiveAtomicBalance({
    wallet,
    unitDecimals,
  });
  return liveAtomicBalance > 0n;
};

export const walletsHaveNonZeroLiveBalance = (
  wallets: Wallet[] | undefined,
): boolean => {
  return (wallets || []).some(walletHasNonZeroLiveBalance);
};

export const getWalletsMatchingExchangeRateAsset = (args: {
  wallets: Wallet[] | undefined;
  currencyAbbreviation?: string;
  chain?: string;
  tokenAddress?: string;
  confirmedMarketKey?: PortfolioMarketKey;
  includeZeroBalance?: boolean;
}): Wallet[] => {
  if (!args.currencyAbbreviation || (args.tokenAddress && !args.chain))
    return [];
  const group = portfolioAssetKey(args, args.confirmedMarketKey);
  return (args.wallets || [])
    .filter(w => w.network !== Network.testnet)
    .filter(wallet =>
      args.includeZeroBalance ? true : walletHasNonZeroLiveBalance(wallet),
    )
    .filter(
      wallet =>
        (args.tokenAddress &&
          args.chain &&
          matchesTokenContract(args.chain, args.tokenAddress, wallet)) ||
        portfolioAssetKey(wallet, args.confirmedMarketKey) === group,
    );
};

export const getPopulateLoadingByAssetKey = (args: {
  items: Array<{key: string}>;
  walletIdsByAssetKey: Record<string, string[]>;
  populateStatus: PortfolioPopulateStatus;
  prev?: Record<string, boolean>;
}): Record<string, boolean> | undefined => {
  if (!args.populateStatus?.inProgress) {
    return undefined;
  }

  const prevMap = args.prev || {};
  const mainnetWalletsTotal = Object.values(args.walletIdsByAssetKey).reduce(
    (sum, ids) => sum + (Array.isArray(ids) ? ids.length : 0),
    0,
  );
  const isFullPopulate =
    mainnetWalletsTotal > 0 &&
    args.populateStatus.walletsTotal === mainnetWalletsTotal;
  const inScopeWalletIds = getActivePopulateScopeWalletIds(args.populateStatus);

  const next: Record<string, boolean> = {};

  for (const item of args.items) {
    const assetWalletIdsAll = args.walletIdsByAssetKey[item.key] || [];
    const assetWalletIds = isFullPopulate
      ? assetWalletIdsAll
      : assetWalletIdsAll.filter(wid => inScopeWalletIds.has(wid));

    if (!assetWalletIds.length) {
      next[item.key] = !!prevMap[item.key];
      continue;
    }

    const allFinished = arePopulateWalletIdsComplete({
      populateStatus: args.populateStatus,
      walletIds: assetWalletIds,
      requireAllWalletsInScope: true,
    });

    next[item.key] = !allFinished;
  }

  for (const k of Object.keys(prevMap)) {
    if (!(k in next)) {
      next[k] = prevMap[k];
    }
  }

  const prevKeys = Object.keys(prevMap);
  const nextKeys = Object.keys(next);
  if (prevKeys.length === nextKeys.length) {
    let same = true;
    for (const k of nextKeys) {
      if (prevMap[k] !== next[k]) {
        same = false;
        break;
      }
    }
    if (same) {
      return args.prev;
    }
  }

  return next;
};
