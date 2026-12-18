import {daiWallets, daiMarkets} from '@test/portfolioTokens';
import {
  buildAssetPreviewRowItemsFromWallets,
  getWalletsMatchingExchangeRateAsset,
} from '../../utils/portfolio/assets';
import axios from 'axios';
import {cachedAssetMetadata, fetchAssetMetadata} from './asset-metadata';
import {addWatchlistItem} from './watchlist.groups';
import {PriceAlerts} from './price-alerts';
import {
  initialWatchlistState,
  resetLegacyWatchlistState,
} from './watchlist.reducer';
import {selectorKey} from './coins';
import type {WatchlistState} from './watchlist.models';

jest.mock('axios');
const mockDisk = new Map<string, string | number>();
const mockTrim = jest.fn();
const mockWrite = jest.fn((key: string, value: string | number) =>
  mockDisk.set(key, value),
);
jest.mock('react-native-mmkv', () => ({
  MMKV: jest.fn(() => ({
    getString: (key: string) => mockDisk.get(key),
    getNumber: (key: string) => mockDisk.get(key),
    set: mockWrite,
    trim: mockTrim,
  })),
}));
jest.mock('../../constants/config', () => ({
  ...jest.requireActual('../../constants/config'),
  BASE_MARKET_DATA_URL: 'https://test.example/bws/api',
}));

const endpoint = 'https://test.example/bws/api/v1/assetmetadata/';
const btc = {marketCapUsd: 200, isStableCoin: false};
const full = {
  'native:btc': btc,
  'token:eth:0xabc': {marketCapUsd: null, isStableCoin: true},
};
const get = jest.mocked(axios.get);
beforeEach(() => {
  mockDisk.clear();
  mockWrite.mockClear();
  mockTrim.mockClear();
  get.mockReset();
});

// Start a new JS session without clearing the simulated MMKV files.
const restart = () => {
  let cache!: typeof import('./asset-metadata');
  let registry!: typeof import('./coin-registry');
  jest.isolateModules(() => {
    cache = require('./asset-metadata');
    registry = require('./coin-registry');
  });
  return {...cache, ...registry};
};

it('rehydrates full metadata on restart and keeps the same catalog when the BWS version is unchanged', async () => {
  jest.useFakeTimers();
  try {
    get.mockResolvedValueOnce({data: {updatedAt: 12, assets: full}});
    await restart().loadCoinMarkets();
    const next = restart();
    await next.loadCoinMarkets();
    const catalog = next.getCoinCatalog();
    expect(catalog.metadata).toEqual(full);
    expect(next.isAssetMetadataFresh(catalog.metadata)).toBe(true);
    expect(catalog.isMetadataConfirmed()).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(300001);
    expect(next.isAssetMetadataFresh(catalog.metadata)).toBe(false);
    get.mockResolvedValueOnce({
      data: {updatedAt: 12, assets: {'native:btc': btc}},
    });
    await Promise.all([next.loadCoinMarkets(), next.loadCoinMarkets()]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(
      endpoint + '?scope=native',
      expect.anything(),
    );
    expect(next.getCoinCatalog()).toBe(catalog);
    expect(
      mockWrite.mock.calls.filter(([key]) => key === endpoint),
    ).toHaveLength(1);
    expect(mockTrim).toHaveBeenCalledTimes(1);
    expect(await restart().fetchAssetMetadata('all')).toEqual(full);
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

it('publishes stale disk data immediately, then replaces it only after the newer full response arrives', async () => {
  mockDisk.set(endpoint, JSON.stringify({updatedAt: 1, assets: full}));
  const newer = {...full, 'native:eth': {...btc, marketCapUsd: 999}};
  let finish!: (value: any) => void;
  const delayed = new Promise(resolve => {
    finish = resolve;
  });
  get
    .mockResolvedValueOnce({data: {updatedAt: 2, assets: {'native:btc': btc}}})
    .mockReturnValueOnce(delayed as any);
  const session = restart();
  session.getCoinCatalog();
  const changed = jest.fn();
  const unsubscribe = session.subscribeCoinCatalog(changed);
  const refresh = session.loadCoinMarkets();
  expect(session.getCoinCatalog().metadata).toEqual(full);
  expect(changed).toHaveBeenCalledTimes(1);
  finish({data: {updatedAt: 2, assets: newer}});
  await refresh;
  expect(get.mock.calls.map(([path]) => path)).toEqual([
    endpoint + '?scope=native',
    endpoint,
  ]);
  expect(session.getCoinCatalog().metadata).toBe(newer);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(mockTrim).toHaveBeenCalledTimes(1);
  expect(restart().cachedAssetMetadata()).toEqual(newer);
  unsubscribe();
});

it('retains the last snapshot on offline, invalid or outdated refreshes', async () => {
  mockDisk.set(endpoint, JSON.stringify({updatedAt: 3, assets: full}));
  const session = restart();
  const saved = session.cachedAssetMetadata();
  expect(saved).toEqual(full);
  get.mockRejectedValueOnce(new Error('offline'));
  expect(await session.fetchAssetMetadata('all')).toBe(saved);
  for (const data of [
    {assets: []},
    {updatedAt: 4, assets: {'native:btc': null}},
    {updatedAt: 2, assets: {'native:btc': btc}},
  ]) {
    get
      .mockResolvedValueOnce({
        data: {updatedAt: 4, assets: {'native:btc': btc}},
      })
      .mockResolvedValueOnce({data});
    expect(await session.fetchAssetMetadata('all')).toBe(saved);
  }
  expect(mockWrite).not.toHaveBeenCalled();
  expect(mockTrim).not.toHaveBeenCalled();
});

it('recovers from damaged MMKV data and keeps working if storage is unavailable', async () => {
  mockDisk.set(endpoint, '{broken');
  mockWrite.mockImplementationOnce(() => {
    throw new Error('full');
  });
  get.mockResolvedValueOnce({data: {updatedAt: 1, assets: full}});
  const session = restart();
  expect(session.cachedAssetMetadata()).toBeUndefined();
  expect(await session.fetchAssetMetadata('all')).toBe(full);
  expect(await session.fetchAssetMetadata('all')).toBe(full);
  expect(get).toHaveBeenCalledTimes(1);
});

it('requests only native coins when seeding and leaves the full catalog unloaded', async () => {
  get.mockResolvedValueOnce({data: {assets: {'native:btc': btc}}});
  expect(await fetchAssetMetadata('native')).toEqual({'native:btc': btc});
  expect(get).toHaveBeenCalledWith(
    endpoint + '?scope=native',
    expect.anything(),
  );
  expect(cachedAssetMetadata()).toBeUndefined();
});

it('allows retries after an unavailable or malformed response', async () => {
  get
    .mockRejectedValueOnce({response: {status: 503}})
    .mockResolvedValueOnce({data: {assets: []}});
  expect(await fetchAssetMetadata('all')).toBeUndefined();
  expect(await fetchAssetMetadata('all')).toBeUndefined();
  expect(get).toHaveBeenCalledTimes(2);
  expect(cachedAssetMetadata()).toBeUndefined();
});

it('shares a full request across mounts and keeps the last good snapshot while offline', async () => {
  jest.useFakeTimers();
  try {
    get.mockResolvedValueOnce({data: {assets: full}});
    const first = fetchAssetMetadata('all');
    expect(await fetchAssetMetadata('all')).toBe(full);
    expect(await first).toBe(full);
    expect(await fetchAssetMetadata('all')).toBe(full);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(endpoint, expect.anything());
    jest.advanceTimersByTime(5 * 60 * 1000);
    get.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchAssetMetadata('all')).toBe(full);
    expect(get).toHaveBeenCalledTimes(2);
    expect(cachedAssetMetadata()).toBe(full);
  } finally {
    jest.useRealTimers();
  }
});

it('retries a failed snapshot write even if the next native check confirms the same version', async () => {
  jest.useFakeTimers();
  try {
    const old = {updatedAt: 10, assets: full};
    const newer = {...full, 'native:btc': {...btc, marketCapUsd: 300}};
    const native = {updatedAt: 20, assets: {'native:btc': newer['native:btc']}};
    mockDisk.set(endpoint, JSON.stringify(old));
    mockWrite.mockImplementationOnce(() => {
      throw new Error('MMKV write failed');
    });
    get
      .mockResolvedValueOnce({data: native})
      .mockResolvedValueOnce({data: {updatedAt: 20, assets: newer}})
      .mockResolvedValueOnce({data: native});

    const session = restart();
    expect(await session.fetchAssetMetadata('all')).toBe(newer);
    expect(mockDisk.get(endpoint)).toBe(JSON.stringify(old));
    jest.advanceTimersByTime(300001);
    expect(await session.fetchAssetMetadata('all')).toBe(newer);
    expect(await restart().fetchAssetMetadata('all')).toEqual(newer);
    expect(get).toHaveBeenCalledTimes(3);
  } finally {
    jest.useRealTimers();
  }
});

it('revalidates a disk snapshot whose version disagrees with its last freshness check', async () => {
  get.mockResolvedValueOnce({data: {updatedAt: 20, assets: full}});
  await restart().loadCoinMarkets();
  mockDisk.set(
    endpoint,
    JSON.stringify({updatedAt: 10, assets: {'native:btc': btc}}),
  );
  get
    .mockResolvedValueOnce({data: {updatedAt: 20, assets: {'native:btc': btc}}})
    .mockResolvedValueOnce({data: {updatedAt: 20, assets: full}});
  expect(await restart().fetchAssetMetadata('all')).toEqual(full);
  expect(get).toHaveBeenCalledTimes(3);
});

it.each([10, 15, undefined])(
  'retries a full snapshot at version %s after seeing a newer native version',
  async updatedAt => {
    mockDisk.set(endpoint, JSON.stringify({updatedAt: 10, assets: full}));
    const session = restart();
    const native = {updatedAt: 20, assets: {'native:btc': btc}};
    const saved = session.cachedAssetMetadata();
    get
      .mockResolvedValueOnce({data: native})
      .mockResolvedValueOnce({data: {updatedAt, assets: {'native:btc': btc}}})
      .mockResolvedValueOnce({data: native})
      .mockResolvedValueOnce({data: {updatedAt: 21, assets: full}});
    expect(await session.fetchAssetMetadata('all')).toBe(saved);
    expect(mockWrite).not.toHaveBeenCalled();
    expect(await session.fetchAssetMetadata('all')).toBe(full);
    expect(get).toHaveBeenCalledTimes(4);
  },
);

it('respects the native version observed during initial seeding before the full request', async () => {
  const session = restart();
  const native = {updatedAt: 20, assets: {'native:btc': btc}};
  get
    .mockResolvedValueOnce({data: native})
    .mockResolvedValueOnce({data: {updatedAt: 10, assets: full}})
    .mockResolvedValueOnce({data: {updatedAt: 20, assets: full}});
  expect(await session.fetchAssetMetadata('native')).toBe(native.assets);
  expect(await session.fetchAssetMetadata('all')).toBeUndefined();
  expect(mockWrite).not.toHaveBeenCalled();
  expect(await session.fetchAssetMetadata('all')).toBe(full);
});

it.each([10, undefined])(
  'uses newer persisted caps when native version %s arrives before hydration',
  async updatedAt => {
    const {items} = initialWatchlistState;
    const defaults = Object.fromEntries(
      items.map(item => [selectorKey(item.selector), btc]),
    );
    defaults['native:eth'] = {...btc, marketCapUsd: 300};
    const assets = {...defaults, 'native:btc': {...btc, marketCapUsd: 500}};
    mockDisk.set(endpoint, JSON.stringify({updatedAt: 20, assets}));
    const session = restart();
    get.mockResolvedValueOnce({data: {updatedAt, assets: defaults}});
    const seeded = await session.fetchAssetMetadata('native');
    expect(session.orderByMarketCap(items, seeded)[0].id).toBe('coin:btc');
    expect(get).toHaveBeenCalledTimes(1);
  },
);

it('seeds native defaults offline even if the request starts before deferred hydration', async () => {
  mockDisk.set(endpoint, JSON.stringify({updatedAt: 10, assets: full}));
  get.mockRejectedValue(new Error('offline'));
  const session = restart();
  const seed = session.fetchAssetMetadata('native');
  await session.loadCoinMarkets();
  expect((await seed)?.['native:btc']).toEqual(btc);
  expect(mockWrite).not.toHaveBeenCalled();
});

describe('reconciling watched contracts against cached markets', () => {
  const ethereum = {
    chain: 'eth',
    tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  };
  const polygon = {
    chain: 'matic',
    tokenAddress: '0x2791bca1f2de4661ed88a30c99a7a9449aa84174',
  };
  const usdc = {marketId: 'usd-coin', marketCapUsd: 300, isStableCoin: true};
  const markets = (polygonMarket: string) => ({
    'native:btc': btc,
    ['token:eth:' + ethereum.tokenAddress]: usdc,
    ['token:matic:' + polygon.tokenAddress]: {...usdc, marketId: polygonMarket},
  });
  const merged = {updatedAt: 10, assets: markets('usd-coin')};
  const split = {updatedAt: 20, assets: markets('bridged-usdc')};
  const native = (updatedAt: number) => ({
    data: {updatedAt, assets: {'native:btc': btc}},
  });
  const watchlist = (
    session: ReturnType<typeof restart>,
    items: WatchlistState['items'] = [],
  ) => {
    let state: WatchlistState = {...initialWatchlistState, items, contexts: {}};
    const list = jest.fn(async () => ({
      registration: {registered: false as const},
      alerts: [],
    }));
    const remove = jest.fn();
    const service = new PriceAlerts({
      catalog: session.getCoinCatalog,
      read: () => state,
      write: value => {
        state = value;
      },
      environment: () => ({context: 'a', pushEnabled: false, currency: 'USD'}),
      getBrazeDeviceId: async () => null,
      api: () => ({list, remove, register: jest.fn(), save: jest.fn()}),
    });
    return {
      service,
      add(coin: WatchlistState['items'][number]) {
        const added = addWatchlistItem(state, session.getCoinCatalog(), coin);
        if (added) state = {...state, items: added};
        return !!added;
      },
      list,
      remove,
      get items() {
        return state.items;
      },
    };
  };

  beforeEach(() => {
    mockDisk.set(endpoint, JSON.stringify(merged));
  });

  const saveWithFailedCacheWrite = async (
    first: ReturnType<typeof restart>,
  ) => {
    mockWrite.mockImplementationOnce(() => {
      throw new Error('MMKV write failed');
    });
    get.mockResolvedValueOnce(native(20)).mockResolvedValueOnce({data: split});
    await first.loadCoinMarkets();
    const original = watchlist(first);
    for (const selector of [ethereum, polygon]) {
      expect(original.add(first.getCoinCatalog().fromSelector(selector)!)).toBe(
        true,
      );
    }
    expect(original.items).toHaveLength(2);
    return JSON.parse(
      JSON.stringify(original.items),
    ) as WatchlistState['items'];
  };

  it('preserves both contracts across a restart after the split could not be persisted', async () => {
    const saved = await saveWithFailedCacheWrite(restart());
    const session = restart();
    const restored = watchlist(session, saved);
    const unsubscribe = session.subscribeCoinCatalog(() =>
      restored.service.catalogChanged(),
    );
    get.mockResolvedValueOnce(native(20)).mockResolvedValueOnce({data: split});
    const refresh = session.loadCoinMarkets();
    expect(session.getCoinCatalog().metadata).toEqual(merged.assets);
    expect(restored.items).toEqual(saved);
    await refresh;
    unsubscribe();
    expect(session.getCoinCatalog().metadata).toEqual(split.assets);
    expect(restored.items).toEqual(saved);
  });

  it('treats a stale market merge as reversible even if both the disk and native response lag', async () => {
    const saved = await saveWithFailedCacheWrite(restart());
    const next = restart();
    const restored = watchlist(next, saved);
    const stop = next.subscribeCoinCatalog(() =>
      restored.service.catalogChanged(),
    );
    try {
      get.mockResolvedValueOnce(native(10));
      await next.loadCoinMarkets();
      expect(next.getCoinCatalog().groupKey(ethereum)).toBe(
        next.getCoinCatalog().groupKey(polygon),
      );
      expect(restored.items).toEqual(saved);
      expect(restored.items.every(item => !('marketVersion' in item))).toBe(
        true,
      );
      mockDisk.set(endpoint, JSON.stringify(split));
      const newer = restart();
      get.mockResolvedValueOnce(native(20));
      await newer.loadCoinMarkets();
      expect(newer.getCoinCatalog().groupKey(ethereum)).not.toBe(
        newer.getCoinCatalog().groupKey(polygon),
      );
      expect(restored.items).toEqual(saved);
    } finally {
      stop();
    }
  });

  it('keeps both contracts if a failed write leaves the previous version inside its cache window', async () => {
    get.mockResolvedValueOnce(native(10));
    await restart().loadCoinMarkets();

    // A new launch sees the split during native seeding before reading the full cache.
    const first = restart();
    get.mockResolvedValueOnce(native(20));
    await first.fetchAssetMetadata('native');
    const saved = await saveWithFailedCacheWrite(first);

    const session = restart();
    const restored = watchlist(session, saved);
    const unsubscribe = session.subscribeCoinCatalog(() =>
      restored.service.catalogChanged(),
    );
    get.mockClear();
    await session.loadCoinMarkets();
    unsubscribe();
    expect(get).not.toHaveBeenCalled();
    expect(session.getCoinCatalog().metadata).toEqual(merged.assets);
    expect(restored.items).toEqual(saved);
  });

  it('keeps both contracts when alert sync finishes before the version check, without a catalog listener', async () => {
    const session = restart();
    const saved = [ethereum, polygon].map(
      s => session.getCoinCatalog().fromSelector(s)!,
    );
    const restored = watchlist(session, saved);
    let finish!: (value: ReturnType<typeof native>) => void;
    get
      .mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce({data: split});
    const refresh = session.loadCoinMarkets();
    await restored.service.sync();
    expect(restored.list).toHaveBeenCalledTimes(1);
    expect(restored.remove).not.toHaveBeenCalled();
    const afterSync = restored.items;
    finish(native(20));
    await refresh;
    expect(afterSync).toEqual(saved);
    expect(restored.items).toEqual(saved);
  });

  it('stops merging as soon as a confirmed version expires, even before the next refresh starts', async () => {
    jest.useFakeTimers();
    try {
      const session = restart();
      get.mockResolvedValueOnce(native(10));
      await session.loadCoinMarkets();
      const catalog = session.getCoinCatalog();
      const saved = [ethereum, polygon].map(
        selector => catalog.fromSelector(selector)!,
      );
      const restored = watchlist(session, saved);
      jest.advanceTimersByTime(300001);
      await restored.service.sync();
      expect(restored.list).toHaveBeenCalledTimes(1);
      expect(restored.items).toEqual(saved);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps exact membership offline and notifies once when the same version is confirmed without rebuilding', async () => {
    const session = restart();
    const saved = [ethereum, polygon].map(
      s => session.getCoinCatalog().fromSelector(s)!,
    );
    const restored = watchlist(session, saved);
    const changed = jest.fn(() => restored.service.catalogChanged());
    const unsubscribe = session.subscribeCoinCatalog(changed);
    get.mockRejectedValueOnce(new Error('offline'));
    await session.loadCoinMarkets();
    const catalog = session.getCoinCatalog();
    expect(restored.items).toEqual(saved);
    changed.mockClear();
    get.mockResolvedValueOnce(native(10));
    await Promise.all([session.loadCoinMarkets(), session.loadCoinMarkets()]);
    unsubscribe();
    expect(session.getCoinCatalog()).toBe(catalog);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(restored.items).toEqual(saved);
    expect(restored.items).toHaveLength(2);
  });

  it('retains contracts added before a newer market split arrives and fails to persist', async () => {
    const first = restart();
    const original = watchlist(first);
    const unsubscribe = first.subscribeCoinCatalog(() =>
      original.service.catalogChanged(),
    );
    try {
      let finish!: (response: ReturnType<typeof native>) => void;
      get
        .mockReturnValueOnce(
          new Promise(resolve => {
            finish = resolve;
          }),
        )
        .mockResolvedValueOnce({data: split});
      const refresh = first.loadCoinMarkets();
      const catalog = first.getCoinCatalog();
      expect(catalog.isMetadataConfirmed()).toBe(false);
      for (const selector of [ethereum, polygon]) {
        expect(original.add(catalog.fromSelector(selector)!)).toBe(true);
      }
      mockWrite.mockImplementationOnce(() => {
        throw new Error('MMKV write failed');
      });
      finish(native(20));
      await refresh;
      expect(first.getCoinCatalog().metadata).toEqual(split.assets);
      expect(original.items.map(item => item.selector)).toEqual([
        ethereum,
        polygon,
      ]);
    } finally {
      unsubscribe();
    }

    const saved = resetLegacyWatchlistState(
      JSON.parse(
        JSON.stringify({
          ...initialWatchlistState,
          items: original.items,
        }),
      ),
    );
    const next = restart();
    const restored = watchlist(next, saved.items);
    const stop = next.subscribeCoinCatalog(() =>
      restored.service.catalogChanged(),
    );
    try {
      get
        .mockResolvedValueOnce(native(10))
        .mockResolvedValueOnce({data: split});
      await next.loadCoinMarkets();
      expect(restored.items.map(item => item.selector)).toEqual([
        ethereum,
        polygon,
      ]);
      expect(restored.items).toEqual(saved.items);
    } finally {
      stop();
    }
  });

  it('does not delete another saved contract when an old native probe agrees with a stale disk snapshot', async () => {
    const saved = await saveWithFailedCacheWrite(restart());
    const session = restart();
    const restored = watchlist(session, saved);
    get.mockResolvedValueOnce(native(10));
    await session.loadCoinMarkets();
    await restored.service.sync();
    const [first] = restored.items;
    expect(first.selector).toEqual(ethereum);
    await restored.service.remove(first);
    expect(restored.items.map(item => item.selector)).toEqual([polygon]);
  });
});

describe('portfolio market grouping', () => {
  const snapshot = {updatedAt: 10, assets: daiMarkets};
  const assertBalances = (session: ReturnType<typeof restart>) => {
    const marketKey = session.getPortfolioMarketKey();
    const rows = buildAssetPreviewRowItemsFromWallets({
      wallets: daiWallets,
      quoteCurrency: 'USD',
      marketKey,
    });
    expect(rows.map(row => [row.chain, row.fiatAmount])).toEqual([
      ['matic', '$20'],
      ['eth', '$10'],
    ]);
    for (const row of rows) {
      const chart = getWalletsMatchingExchangeRateAsset({
        ...row,
        wallets: daiWallets,
        confirmedMarketKey: marketKey,
        includeZeroBalance: true,
      });
      expect(chart.map(w => w.chain)).toEqual([row.chain]);
      expect(chart.reduce((sum, w) => sum + Number(w.balance.fiat), 0)).toBe(
        row.chain === 'matic' ? 20 : 10,
      );
    }
  };
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps both DAI positions through expiry, failed refresh and offline restart', async () => {
    get
      .mockResolvedValueOnce({data: snapshot})
      .mockRejectedValue(new Error('offline'));
    const live = restart();
    await live.loadCoinMarkets();
    const first = live.getPortfolioMarketKey();
    assertBalances(live);
    jest.advanceTimersByTime(300001);
    expect(live.getPortfolioMarketKey()).toBe(first);
    await live.loadCoinMarkets();
    expect(live.getPortfolioMarketKey()).toBe(first);
    expect(live.getCoinCatalog().isMetadataConfirmed()).toBe(false);
    assertBalances(live);
    const offline = restart();
    await offline.loadCoinMarkets();
    expect(
      offline.isAssetMetadataFresh(offline.getCoinCatalog().metadata),
    ).toBe(false);
    expect(offline.getCoinCatalog().isMetadataConfirmed()).toBe(false);
    assertBalances(offline);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('publishes one new grouping to all observers only after the newer full response succeeds', async () => {
    const session = restart();
    get.mockResolvedValueOnce({data: snapshot});
    await session.loadCoinMarkets();
    const first = session.getPortfolioMarketKey();
    const portfolio = jest.fn(() => session.getPortfolioMarketKey());
    const chart = jest.fn(() => session.getPortfolioMarketKey());
    const stopPortfolio = session.subscribeCoinCatalog(portfolio);
    const stopChart = session.subscribeCoinCatalog(chart);
    try {
      jest.advanceTimersByTime(300001);
      const native = {data: {updatedAt: 20, assets: {'native:btc': btc}}};
      get
        .mockResolvedValueOnce(native)
        .mockRejectedValueOnce(new Error('offline'));
      await session.loadCoinMarkets();
      expect(session.getPortfolioMarketKey()).toBe(first);
      assertBalances(session);
      expect(portfolio).not.toHaveBeenCalled();
      expect(chart).not.toHaveBeenCalled();
      const combined = Object.fromEntries(
        Object.entries(daiMarkets).map(([key, value]) => [
          key,
          {...value, marketId: 'dai'},
        ]),
      );
      get
        .mockResolvedValueOnce(native)
        .mockResolvedValueOnce({data: {updatedAt: 20, assets: combined}});
      await session.loadCoinMarkets();
      const next = session.getPortfolioMarketKey();
      expect(next).toBeDefined();
      expect(next).not.toBe(first);
      for (const subscriber of [portfolio, chart]) {
        expect(subscriber).toHaveBeenCalledTimes(1);
        expect(subscriber.mock.results[0].value).toBe(next);
      }
      const rows = buildAssetPreviewRowItemsFromWallets({
        wallets: daiWallets,
        quoteCurrency: 'USD',
        marketKey: next,
      });
      expect(rows.map(row => row.fiatAmount)).toEqual(['$30']);
      expect(
        getWalletsMatchingExchangeRateAsset({
          ...rows[0],
          wallets: daiWallets,
          confirmedMarketKey: next,
        }),
      ).toEqual(daiWallets);
    } finally {
      stopPortfolio();
      stopChart();
    }
  });

  it.each([
    ['invalid JSON', '{bad', 10],
    [
      'malformed markets',
      JSON.stringify({updatedAt: 10, assets: {bad: null}}),
      10,
    ],
    [
      'invalid market ID',
      JSON.stringify({updatedAt: 10, assets: {bad: {...btc, marketId: 42}}}),
      10,
    ],
    ['missing stamp', JSON.stringify(snapshot), undefined],
    ['mismatched stamp', JSON.stringify(snapshot), 11],
  ] as const)(
    'rejects %s for offline grouping',
    async (_reason, raw, version) => {
      mockDisk.set(endpoint, raw);
      if (version !== undefined)
        mockDisk.set(
          endpoint + ':validation',
          JSON.stringify({updatedAt: version, checkedAt: Date.now() - 300001}),
        );
      get.mockRejectedValue(new Error('offline'));
      const offline = restart();
      await offline.loadCoinMarkets();
      expect(offline.getPortfolioMarketKey()).toBeUndefined();
      expect(offline.getCoinCatalog().isMetadataConfirmed()).toBe(false);
    },
  );

  it.each([0, 300001])(
    'keeps the validated disk grouping if a newer native seed finishes before catalog preload (age %i ms)',
    async age => {
      // First launch saves a full, validated version with separate DAI markets.
      const nativeAssets = Object.fromEntries(
        initialWatchlistState.items.map(item => [
          selectorKey(item.selector),
          btc,
        ]),
      );
      const saved = {...nativeAssets, ...daiMarkets};
      get.mockResolvedValueOnce({data: {updatedAt: 10, assets: saved}});
      await restart().loadCoinMarkets();
      jest.advanceTimersByTime(age);

      // A later launch still needs to seed the default Watchlist. The small
      // native read can finish before the deferred full catalog preload.
      const session = restart();
      const native = {data: {updatedAt: 20, assets: nativeAssets}};
      get
        .mockResolvedValueOnce(native)
        .mockResolvedValueOnce(native)
        .mockRejectedValueOnce(new Error('full download interrupted'));
      expect(await session.fetchAssetMetadata('native')).toEqual(nativeAssets);
      await session.loadCoinMarkets();

      expect(session.getCoinCatalog().metadata).toEqual(saved);
      expect(session.getCoinCatalog().isMetadataConfirmed()).toBe(false);
      expect(
        session.isAssetMetadataFresh(session.getCoinCatalog().metadata),
      ).toBe(false);
      assertBalances(session);

      // The next successful refresh still needs to publish the newer version.
      get
        .mockResolvedValueOnce(native)
        .mockResolvedValueOnce({data: {updatedAt: 20, assets: saved}});
      await session.loadCoinMarkets();
      expect(session.getCoinCatalog().isMetadataConfirmed()).toBe(true);
      assertBalances(session);
    },
  );
});
