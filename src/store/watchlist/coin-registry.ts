import {useSyncExternalStore} from 'react';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import {tokenManager, type TokenData} from '../../managers/TokenManager';
import {
  cachedAssetMetadata,
  fetchAssetMetadata,
  isAssetMetadataConfirmed,
  isAssetMetadataValidated,
} from './asset-metadata';
import {buildCoinCatalog} from './coins';

let source: TokenData = {tokenOptionsByAddress: {}, tokenDataByAddress: {}};
let catalog = buildCoinCatalog(SupportedCurrencyOptions, source);
const listeners = new Set<() => void>();
let unsubscribe: (() => void) | undefined;
let wasConfirmed = false;
let portfolioMarketKey: typeof catalog.groupKey | undefined;
const rebuild = (data: TokenData, metadata = catalog.metadata) => {
  const changed =
    metadata !== catalog.metadata ||
    data.tokenOptionsByAddress !== source.tokenOptionsByAddress ||
    data.tokenDataByAddress !== source.tokenDataByAddress;
  if (changed) {
    source = data;
    catalog = buildCoinCatalog(SupportedCurrencyOptions, data, metadata, () =>
      isAssetMetadataConfirmed(metadata),
    );
  }
  // Confirming the same version enables alias selection without rebuilding the search index.
  const confirmed = catalog.isMetadataConfirmed();
  // All portfolio readers keep the same mapping until a validated replacement
  // is available, even if a newer version was announced but failed to download.
  const nextKey = isAssetMetadataValidated(catalog.metadata)
    ? catalog.groupKey
    : portfolioMarketKey;
  const shouldNotify =
    changed || (confirmed && !wasConfirmed) || nextKey !== portfolioMarketKey;
  portfolioMarketKey = nextKey;
  wasConfirmed = confirmed;
  if (shouldNotify) listeners.forEach(listener => listener());
};
export const getCoinCatalog = () => {
  rebuild(tokenManager.getTokenOptions());
  return catalog;
};
export const subscribeCoinCatalog = (listener: () => void) => {
  if (!unsubscribe) {
    unsubscribe = tokenManager.subscribe(rebuild);
  }
  listeners.add(listener);
  rebuild(tokenManager.getTokenOptions());
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
  };
};

// Publish the disk snapshot before waiting for a stale check. Token lists may
// finish loading on either side of the request.
export const loadCoinMarkets = async () => {
  const saved = cachedAssetMetadata();
  if (saved) rebuild(tokenManager.getTokenOptions(), saved);
  const metadata = await fetchAssetMetadata('all');
  if (metadata) rebuild(tokenManager.getTokenOptions(), metadata);
};

export const getPortfolioMarketKey = () => portfolioMarketKey;

export const usePortfolioMarketKey = () =>
  useSyncExternalStore(subscribeCoinCatalog, getPortfolioMarketKey);
