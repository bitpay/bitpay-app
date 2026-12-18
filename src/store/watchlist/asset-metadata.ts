import axios from 'axios';
import {MMKV} from 'react-native-mmkv';
import {BASE_MARKET_DATA_URL} from '../../constants/config';
import {BitpaySupportedTokens} from '../../constants/currencies';
import {coinSymbol, selectorKey} from './coins';
import type {WatchlistCoin} from './watchlist.models';

export type AssetMetadata = Record<
  string,
  {
    marketId?: string;
    marketCapUsd: number | null;
    isStableCoin: boolean;
    isRehypothecated?: boolean;
  }
>;

const url = `${BASE_MARKET_DATA_URL}/v1/assetmetadata/`;
const validationKey = url + ':validation';
const cacheMs = 5 * 60 * 1000;
type Snapshot = {assets: AssetMetadata; updatedAt?: number};
let storage: MMKV | undefined;
const marketStorage = () =>
  (storage ??= new MMKV({id: 'bitpay.asset-metadata.v1'}));
let hydrated = false;
let cached: Snapshot | undefined;
let diskVersion: number | undefined;
let latestVersion: number | undefined;
let checkedAt = 0;
let confirmedThisSession = false;
let pending: Promise<AssetMetadata | undefined> | undefined;

const validSnapshot = (data: Snapshot | undefined): data is Snapshot => {
  const assets = data?.assets;
  if (
    !assets ||
    typeof assets !== 'object' ||
    Array.isArray(assets) ||
    (data.updatedAt !== undefined && !Number.isFinite(data.updatedAt))
  )
    return false;
  const entries = Object.values(assets);
  return (
    entries.length > 0 &&
    entries.every(
      entry =>
        typeof entry?.isStableCoin === 'boolean' &&
        (entry.marketId === undefined ||
          (typeof entry.marketId === 'string' &&
            entry.marketId.trim().length > 0)) &&
        (entry.marketCapUsd === null || Number.isFinite(entry.marketCapUsd)),
    )
  );
};

// Native seeding and the full catalog can finish in either order.
function observeVersion({updatedAt}: Snapshot) {
  if (
    updatedAt !== undefined &&
    (latestVersion === undefined || updatedAt > latestVersion)
  )
    latestVersion = updatedAt;
}

async function requestMetadata(path: string) {
  try {
    const {data} = await axios.get<Snapshot>(path, {timeout: 10000});
    if (validSnapshot(data)) {
      observeVersion(data);
      return data;
    }
  } catch {
    // A cold or older BWS can still serve the verified token lists.
  }
}

// Only public market data lives here. Keep local and production BWS snapshots separate.
export const cachedAssetMetadata = () => {
  if (!hydrated) {
    hydrated = true;
    try {
      const disk = marketStorage();
      const raw = disk.getString(url);
      const snapshot = raw && JSON.parse(raw);
      if (validSnapshot(snapshot)) {
        cached = snapshot;
        observeVersion(snapshot);
        diskVersion = snapshot.updatedAt;
        const stamp = disk.getString(validationKey);
        const validation = stamp && JSON.parse(stamp);
        if (
          diskVersion !== undefined &&
          validation?.updatedAt === diskVersion &&
          Number.isFinite(validation.checkedAt) &&
          validation.checkedAt <= Date.now()
        )
          checkedAt = validation.checkedAt;
      }
    } catch {
      // An unreadable cache must not prevent a network refresh.
    }
  }
  return cached?.assets;
};

async function refreshMetadata() {
  // Both scopes share a publication timestamp. Check the small native response
  // before downloading the full catalog again.
  let current: Snapshot | undefined;
  if (cached?.updatedAt !== undefined) {
    const latest = await requestMetadata(url + '?scope=native');
    if (!latest) return cached.assets;
    if (latest.updatedAt === cached.updatedAt) current = cached;
  }

  const next = current ?? (await requestMetadata(url));
  if (!next || next.updatedAt !== latestVersion) return cached?.assets;
  if (next.updatedAt === undefined || next.updatedAt !== cached?.updatedAt)
    cached = next;
  checkedAt = Date.now();
  confirmedThisSession = true;
  try {
    const disk = marketStorage();
    // Retry failed writes even when the server confirms the in-memory version.
    const changed =
      next.updatedAt === undefined || next.updatedAt !== diskVersion;
    if (changed) {
      disk.set(url, JSON.stringify(next));
      diskVersion = next.updatedAt;
    }
    disk.set(
      validationKey,
      JSON.stringify({updatedAt: diskVersion, checkedAt}),
    );
    // MMKV reserves several times the snapshot size on large writes.
    if (changed) disk.trim();
  } catch {
    // Keep the in-memory snapshot even if persistence fails.
  }
  return cached?.assets;
}

// A checked full snapshot remains usable for display until a replacement arrives.
export const isAssetMetadataValidated = (assets?: AssetMetadata) =>
  !!cached && cached.assets === assets && checkedAt > 0;

const isFresh = (snapshot: Snapshot) => {
  const age = Date.now() - checkedAt;
  return (
    snapshot.updatedAt === latestVersion &&
    isAssetMetadataValidated(snapshot.assets) &&
    age >= 0 &&
    age < cacheMs
  );
};

// Cross-contract watchlist decisions still require a fresh check in this session.
export const isAssetMetadataFresh = (assets?: AssetMetadata) =>
  !!cached && cached.assets === assets && isFresh(cached);

export const isAssetMetadataConfirmed = (assets?: AssetMetadata) =>
  confirmedThisSession && isAssetMetadataFresh(assets);

export const fetchAssetMetadata = async (scope: 'native' | 'all') => {
  if (scope === 'all') cachedAssetMetadata();
  if (cached && isFresh(cached)) return cached.assets;
  if (scope === 'native') {
    const native = await requestMetadata(url + '?scope=native');
    // Seeding may finish before the deferred preload has observed the disk version.
    const saved = cachedAssetMetadata();
    return native && native.updatedAt === latestVersion ? native.assets : saved;
  }

  pending ??= refreshMetadata().finally(() => {
    pending = undefined;
  });
  return pending;
};

// Rank the exact contract used by the watchlist. A ticker can identify unrelated assets.
export const orderByMarketCap = <T extends WatchlistCoin>(
  coins: T[],
  assets?: AssetMetadata,
): T[] => {
  // A built-in row can span chains, including contracts absent from the wallet defaults.
  const builtInStablecoins = new Set(
    Object.values(BitpaySupportedTokens)
      .filter(token => token.properties.isStableCoin)
      .map(token => coinSymbol(token.coin)),
  );
  return coins
    .map(coin => {
      const key = selectorKey(coin.selector);
      const market = assets?.[key];
      const cap = market?.marketCapUsd;
      return {
        coin,
        stable:
          market?.isStableCoin ??
          ('builtin' in coin.image &&
            builtInStablecoins.has(coinSymbol(coin.symbol))),
        cap:
          typeof cap === 'number' && Number.isFinite(cap) && cap >= 0
            ? cap
            : -1,
      };
    })
    .sort((a, b) => Number(a.stable) - Number(b.stable) || b.cap - a.cap)
    .map(row => row.coin);
};
