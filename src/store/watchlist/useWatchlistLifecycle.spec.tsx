import {selectAlertsDeliverable} from './watchlist.selectors';
import {Analytics} from '../analytics/analytics.effects';
import React from 'react';
import {act, render} from '@testing-library/react-native';
import {AppState} from 'react-native';
import {checkNotifications, RESULTS} from 'react-native-permissions';
import {BrazeWrapper} from '../../lib/Braze';
import {useWatchlistLifecycle} from './useWatchlistLifecycle';
import {
  initialWatchlistState,
  updateWatchlist,
  watchlistReducer,
} from './watchlist.reducer';
import {fetchAssetMetadata} from './asset-metadata';
import {loadCoinMarkets} from './coin-registry';
import {emptyAlertContext} from './watchlist.models';
import {
  alertsFor,
  savePriceAlert,
  priceAlertsContextKey,
  refreshAlertPreferences,
} from './watchlist.effects';
import {buildCoinCatalog, selectorKey} from './coins';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';

const mockCatalog = buildCoinCatalog(SupportedCurrencyOptions, {
  tokenOptionsByAddress: {},
  tokenDataByAddress: {},
});
const btc = mockCatalog.fromSelector({coin: 'btc'})!;
const LifecycleProbe = () => {
  useWatchlistLifecycle();
  return null;
};
let mockStore: any;
let mockState: any;
const mockAcknowledged = {
  registered: true,
  externalUserId: 'A',
  brazeDeviceId: 'da85e543-cfc3-4abe-a118-06c389bcca37',
  pushEnabled: true,
  priceAlertsEnabled: true,
};
const mockApi = {
  list: jest.fn(),
  register: jest.fn(),
  save: jest.fn(),
  remove: jest.fn(),
};
jest.mock('react-redux', () => ({useStore: () => mockStore}));
jest.mock('./asset-metadata', () => ({
  ...jest.requireActual('./asset-metadata'),
  fetchAssetMetadata: jest.fn(),
}));
jest.mock('../../lib/Braze', () => ({
  BrazeWrapper: {getDeviceId: jest.fn()},
}));
jest.mock('./coin-registry', () => ({
  loadCoinMarkets: jest.fn(),
  getCoinCatalog: () => mockCatalog,
  subscribeCoinCatalog: () => () => {},
}));
jest.mock('../../constants/config', () => ({
  ...jest.requireActual('../../constants/config'),
  BASE_PRICE_ALERTS_URL: 'https://test.example',
  APP_ANALYTICS_ENABLED: true,
}));
jest.mock('../../api/price-alerts', () => ({
  ...jest.requireActual('../../api/price-alerts'),
  PriceAlertsApi: jest.fn(() => mockApi),
}));
const tick = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const pending = () => {
  let resolve!: (value: any) => void, reject!: (reason: any) => void;
  const promise = new Promise<any>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return {promise, resolve, reject};
};
let publish: () => void;
let foreground: (state: string) => void;
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(fetchAssetMetadata).mockResolvedValue(undefined);
  jest
    .mocked(BrazeWrapper.getDeviceId)
    .mockResolvedValue(mockAcknowledged.brazeDeviceId);
  mockApi.list.mockResolvedValue({registration: mockAcknowledged, alerts: []});
  mockApi.register.mockImplementation(async changes => ({
    ...mockAcknowledged,
    ...changes,
  }));
  mockApi.save.mockImplementation(async (selector, thresholdPct, code) => ({
    ...selector,
    assetKey: selectorKey(selector),
    thresholdPct,
    code,
  }));
  const key = priceAlertsContextKey('aa');
  mockState = {
    APP: {
      network: 'livenet',
      identity: {livenet: {pub: 'aa', priv: 'bb'}},
      appWasInit: true,
      brazeEid: 'A',
      notificationsAccepted: true,
      defaultAltCurrency: {isoCode: 'USD'},
    },
    BITPAY_ID: {
      user: {livenet: {eid: 'A'}},
      apiToken: {livenet: 'token-A'},
    },
    WATCHLIST: {
      ...initialWatchlistState,
      contexts: {
        [key]: {
          ...emptyAlertContext(),
          registration: {...mockAcknowledged},
        },
      },
    },
  };
  const listeners = new Set<() => void>();
  publish = () => listeners.forEach(fn => fn());
  mockStore = {
    getState: () => mockState,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    dispatch: (action: any): any => {
      if (typeof action === 'function')
        return action(mockStore.dispatch, mockStore.getState, undefined);
      if (action.type === 'WATCHLIST/UPDATE') {
        mockState = {
          ...mockState,
          WATCHLIST: watchlistReducer(mockState.WATCHLIST, action),
        };
        publish();
      }
      return action;
    },
  };
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _event: string,
    listener: (state: string) => void,
  ) => {
    foreground = listener;
    return {remove: jest.fn()};
  }) as any);
});
afterEach(() => jest.restoreAllMocks());

it('preloads markets after startup and checks again on foreground without blocking initialization', async () => {
  jest.useFakeTimers();
  try {
    const view = render(<LifecycleProbe />);
    expect(loadCoinMarkets).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(0);
      await tick();
    });
    expect(loadCoinMarkets).toHaveBeenCalledTimes(1);
    await act(async () => {
      foreground('active');
      await tick();
    });
    expect(loadCoinMarkets).toHaveBeenCalledTimes(2);
    view.unmount();
  } finally {
    jest.useRealTimers();
  }
});

describe('initial watchlist order', () => {
  const initial = initialWatchlistState.items;
  const metadata = Object.fromEntries(
    initial.map((item, i) => [
      selectorKey(item.selector),
      {marketCapUsd: i + 1, isStableCoin: false},
    ]),
  );
  beforeEach(() => {
    (checkNotifications as jest.Mock).mockResolvedValue({
      status: RESULTS.GRANTED,
    });
  });
  it('seeds the eight defaults once, after an unavailable or incomplete response', async () => {
    jest
      .mocked(fetchAssetMetadata)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({'native:btc': metadata['native:btc']})
      .mockResolvedValueOnce(metadata);
    render(<LifecycleProbe />);
    await act(tick);
    expect(fetchAssetMetadata).toHaveBeenCalledWith('native');
    expect(mockState.WATCHLIST.items).toEqual(initial);
    const resume = () =>
      act(async () => {
        foreground('active');
        await tick();
      });
    await resume();
    expect(mockState.WATCHLIST.items).toEqual(initial);
    await resume();
    expect(mockState.WATCHLIST.items).toEqual([...initial].reverse());
    expect(mockState.WATCHLIST.defaultOrderSet).toBe(true);
    await resume();
    expect(fetchAssetMetadata).toHaveBeenCalledTimes(3);
  });

  it('preserves edits made while the native response is in flight', async () => {
    const slow = pending();
    jest.mocked(fetchAssetMetadata).mockReturnValueOnce(slow.promise);
    render(<LifecycleProbe />);
    await act(tick);
    const items = [...initial.slice(1), initial[0]];
    mockStore.dispatch(updateWatchlist({...mockState.WATCHLIST, items}));
    await act(async () => {
      slow.resolve(metadata);
      await tick();
    });
    expect(mockState.WATCHLIST.items).toEqual(items);
    // Returning to the original sequence manually must not opt back in.
    mockStore.dispatch(
      updateWatchlist({...mockState.WATCHLIST, items: initial}),
    );
    await act(async () => {
      foreground('active');
      await tick();
    });
    expect(fetchAssetMetadata).toHaveBeenCalledTimes(1);
  });

  it('leaves an existing custom list alone, including an empty list', async () => {
    mockState.WATCHLIST.items = [];
    render(<LifecycleProbe />);
    await act(tick);
    expect(fetchAssetMetadata).not.toHaveBeenCalled();
    expect(mockState.WATCHLIST.items).toEqual([]);
  });
});

describe('repair 2.5: permission initialization', () => {
  it('probes while permission is pending without sending guessed registration preferences', async () => {
    const check = pending();
    (checkNotifications as jest.Mock).mockReturnValue(check.promise);
    render(<LifecycleProbe />);
    await act(tick);
    expect(mockApi.list).toHaveBeenCalledTimes(1);
    expect(mockApi.register).not.toHaveBeenCalled();
    await act(async () => {
      check.resolve({status: RESULTS.GRANTED});
      await tick();
    });
    expect(mockState.WATCHLIST.permissionAllowed).toBe(true);
    expect(mockApi.register).not.toHaveBeenCalled();
  });
  it('does not update matching preferences when permission resolves before app initialization', async () => {
    mockState.APP.appWasInit = false;
    (checkNotifications as jest.Mock).mockResolvedValue({
      status: RESULTS.GRANTED,
    });
    render(<LifecycleProbe />);
    await act(tick);
    expect(mockApi.list).not.toHaveBeenCalled();
    await act(async () => {
      mockState.APP.appWasInit = true;
      publish();
      await tick();
    });
    expect(mockApi.list).toHaveBeenCalledTimes(1);
    expect(mockApi.register).not.toHaveBeenCalled();
  });
  it('does not block the launch probe when the check never completes', async () => {
    (checkNotifications as jest.Mock).mockReturnValue(new Promise(() => {}));
    render(<LifecycleProbe />);
    await act(tick);
    expect(mockApi.list).toHaveBeenCalledTimes(1);
    expect(mockApi.register).not.toHaveBeenCalled();
  });
  it.each(['granted', 'failed'])(
    'a Save requires an explicit retry after the permission check, including %s',
    async result => {
      const check = pending();
      (checkNotifications as jest.Mock).mockReturnValue(check.promise);
      render(<LifecycleProbe />);
      await act(tick);
      await expect(
        mockStore.dispatch(savePriceAlert(btc, 20)),
      ).rejects.toMatchObject({code: 'NOT_READY'});
      expect(mockApi.save).not.toHaveBeenCalled();
      expect(mockApi.list).toHaveBeenCalledTimes(1);
      await act(async () => {
        if (result === 'failed')
          check.reject(new Error('permission lookup failed'));
        else check.resolve({status: RESULTS.GRANTED});
        await tick();
      });
      expect(mockApi.save).not.toHaveBeenCalled();
      await mockStore.dispatch(savePriceAlert(btc, 20));
      expect(mockApi.save).toHaveBeenCalledTimes(1);
      expect(mockState.WATCHLIST.permissionAllowed).toBe(result === 'granted');
      if (result === 'failed')
        expect(mockApi.register).toHaveBeenCalledWith({pushEnabled: false});
      else expect(mockApi.register).not.toHaveBeenCalled();
    },
  );
  it('keeps a known permission after a later foreground check fails', async () => {
    (checkNotifications as jest.Mock)
      .mockResolvedValueOnce({status: RESULTS.GRANTED})
      .mockRejectedValueOnce(new Error('lookup failed'));
    render(<LifecycleProbe />);
    await act(tick);
    await act(async () => {
      foreground('active');
      await tick();
    });
    expect(mockState.WATCHLIST.permissionAllowed).toBe(true);
  });
});

it('upgrades a registration on launch and rechecks the device on foreground during the list cooldown', async () => {
  (checkNotifications as jest.Mock).mockResolvedValue({
    status: RESULTS.GRANTED,
  });
  mockApi.list.mockResolvedValueOnce({
    registration: {...mockAcknowledged, brazeDeviceId: undefined},
    alerts: [],
  });
  render(<LifecycleProbe />);
  await act(tick);
  expect(mockApi.register).toHaveBeenCalledWith({
    brazeDeviceId: mockAcknowledged.brazeDeviceId,
  });
  const replacement = '3473d5ee-b69f-45c8-905c-b33397b3958e';
  jest.mocked(BrazeWrapper.getDeviceId).mockResolvedValue(replacement);
  await act(async () => {
    foreground('active');
    await tick();
  });
  expect(mockApi.list).toHaveBeenCalledTimes(1);
  expect(mockApi.register).toHaveBeenCalledTimes(2);
  expect(mockApi.register).toHaveBeenLastCalledWith({
    brazeDeviceId: replacement,
  });
});

it('retries a failed initial permission check on the next foreground', async () => {
  (checkNotifications as jest.Mock)
    .mockRejectedValueOnce(new Error('lookup failed'))
    .mockResolvedValueOnce({status: RESULTS.GRANTED});
  render(<LifecycleProbe />);
  await act(tick);
  expect(mockState.WATCHLIST.permissionAllowed).toBe(false);
  await act(async () => {
    foreground('active');
    await tick();
  });
  expect(checkNotifications).toHaveBeenCalledTimes(2);
  expect(mockState.WATCHLIST.permissionAllowed).toBe(true);
});

describe('Watchlist profile ownership', () => {
  beforeEach(() => {
    jest.mocked(checkNotifications).mockResolvedValue({
      status: RESULTS.GRANTED,
      settings: {},
    });
  });

  it('keeps the local list across logout and publishes the latest edits only after logging back in', async () => {
    const profile = jest.spyOn(Analytics, 'watchlistProfile');
    mockState.WATCHLIST.items = [btc];
    render(<LifecycleProbe />);
    await act(tick);
    expect(profile).toHaveBeenCalledWith('A', expect.anything());
    profile.mockClear();

    const account = mockState.BITPAY_ID;
    mockState.BITPAY_ID = {user: {livenet: null}, apiToken: {livenet: null}};
    publish();
    expect(mockState.WATCHLIST.items).toEqual([btc]);
    mockStore.dispatch(updateWatchlist({...mockState.WATCHLIST, items: []}));
    expect(profile).not.toHaveBeenCalledWith('A', expect.anything());

    // The retained push EID and the local list don't change on re-login.
    mockState.BITPAY_ID = account;
    publish();
    expect(profile).toHaveBeenLastCalledWith(
      'A',
      expect.objectContaining({
        watchlist_assets: [],
        watchlist_count: 0,
      }),
    );
  });

  it.each([
    ['logged out', null, null],
    ['switching accounts', {eid: 'B'}, 'token-B'],
    ['missing pairing token', {eid: 'A'}, null],
  ])(
    'does not publish to the retained EID on launch when %s',
    async (_, user, token) => {
      mockState.BITPAY_ID = {user: {livenet: user}, apiToken: {livenet: token}};
      const profile = jest.spyOn(Analytics, 'watchlistProfile');
      render(<LifecycleProbe />);
      await act(tick);
      expect(profile).not.toHaveBeenCalledWith('A', expect.anything());
      expect(mockApi.list).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['symbol', 'unresolved'])(
    'continues startup without publishing an invalid %s snapshot',
    async field => {
      const profile = jest.spyOn(Analytics, 'watchlistProfile');
      if (field === 'symbol') {
        mockState.WATCHLIST.items = [{...btc, symbol: 123}];
      } else {
        mockState.WATCHLIST.contexts[priceAlertsContextKey('aa')].unresolved = [
          {},
        ];
      }
      const response = pending();
      mockApi.list.mockReturnValueOnce(response.promise);
      render(<LifecycleProbe />);
      await act(tick);
      expect(mockApi.list).toHaveBeenCalledTimes(1);
      expect(profile).not.toHaveBeenCalledWith('A', expect.anything());
      await act(async () => {
        response.resolve({registration: mockAcknowledged, alerts: []});
        await tick();
      });
    },
  );

  it('still publishes to a device-generated anonymous EID', async () => {
    const anonymous = '7b0be6d3-ff64-49eb-a541-0fc671453121';
    mockState.APP.brazeEid = anonymous;
    mockState.BITPAY_ID = {user: {livenet: null}, apiToken: {livenet: null}};
    const profile = jest.spyOn(Analytics, 'watchlistProfile');
    render(<LifecycleProbe />);
    await act(tick);
    expect(profile).toHaveBeenCalledWith(anonymous, expect.anything());
  });
});

it('updates the active user’s ordered Watchlist and alert properties after hydration and changes', async () => {
  const profile = jest.spyOn(Analytics, 'watchlistProfile');
  mockState.APP.appWasInit = false;
  jest
    .mocked(checkNotifications)
    .mockResolvedValue({status: RESULTS.GRANTED, settings: {}});
  render(<LifecycleProbe />);
  await act(tick);
  expect(profile).not.toHaveBeenCalled();
  mockState.APP.appWasInit = true;
  await act(async () => {
    publish();
    await tick();
  });
  const initial = initialWatchlistState.items.map(item =>
    item.symbol.toLowerCase(),
  );
  expect(profile).toHaveBeenLastCalledWith('A', {
    watchlist_assets: initial,
    watchlist_count: 8,
    price_alert_count: 0,
    price_alerts_enabled: true,
  });
  const key = priceAlertsContextKey('aa');
  const restored = {
    coin: 'sol',
    assetKey: 'native:sol',
    thresholdPct: 10,
    code: 'USD',
  };
  const context = mockState.WATCHLIST.contexts[key];
  const items = [...mockState.WATCHLIST.items].reverse().slice(1);
  await act(async () => {
    mockStore.dispatch(
      updateWatchlist({
        ...mockState.WATCHLIST,
        items,
        priceAlertsEnabled: false,
        contexts: {
          [key]: {
            ...context,
            alerts: {
              'coin:btc': {
                alert: {
                  coin: 'btc',
                  thresholdPct: 10,
                  code: 'USD',
                  assetKey: 'native:btc',
                },
              },
            },
            unresolved: [restored, restored],
          },
          inactive: {...emptyAlertContext(), unresolved: [{coin: 'ltc'}]},
        },
      }),
    );
    await tick();
  });
  expect(profile).toHaveBeenLastCalledWith('A', {
    watchlist_assets: initial.reverse().slice(1),
    watchlist_count: 7,
    price_alert_count: 2,
    price_alerts_enabled: false,
  });
  profile.mockClear();
  publish();
  expect(profile).not.toHaveBeenCalled();
});

it('shares registration ownership across dispatches and coalesces profile changes on the same identity', async () => {
  mockState.WATCHLIST.permissionAllowed = true;
  const request = pending();
  let server = {...mockAcknowledged};
  mockApi.list.mockImplementation(async () => ({
    registration: server,
    alerts: [],
  }));
  mockApi.register.mockImplementation(async changes => {
    if (changes.externalUserId === 'B') await request.promise;
    server = {...server, ...changes};
    return server;
  });
  const refresh = () =>
    alertsFor(mockStore.dispatch, mockStore.getState).sync();
  await refresh();
  mockState.APP.brazeEid = 'B';
  const b = refresh();
  await tick();
  mockState.APP.brazeEid = 'C';
  const c = refresh();
  await tick();
  mockState.APP.brazeEid = 'A';
  const a = refresh();
  await tick();
  expect(mockApi.register.mock.calls).toEqual([[{externalUserId: 'B'}]]);
  request.resolve(undefined);
  await Promise.all([b, c, a]);
  expect(mockApi.register.mock.calls).toEqual([
    [{externalUserId: 'B'}],
    [{externalUserId: 'A'}],
  ]);
  expect(server.externalUserId).toBe('A');
});

it('requires a live device match and allows retry without resaving the rule', async () => {
  mockState.WATCHLIST.permissionAllowed = true;
  expect(selectAlertsDeliverable(mockState)).toBe(false);
  const service = alertsFor(mockStore.dispatch, mockStore.getState);
  await service.sync();
  await service.save(btc, 10);
  expect(selectAlertsDeliverable(mockState)).toBe(true);
  jest.mocked(BrazeWrapper.getDeviceId).mockResolvedValueOnce(null);
  await mockStore.dispatch(refreshAlertPreferences());
  expect(selectAlertsDeliverable(mockState)).toBe(false);
  expect(mockApi.register).toHaveBeenLastCalledWith({brazeDeviceId: null});
  await mockStore.dispatch(refreshAlertPreferences());
  expect(selectAlertsDeliverable(mockState)).toBe(true);
  expect(mockApi.save).toHaveBeenCalledTimes(1);
  mockState.APP.brazeEid = 'other';
  expect(selectAlertsDeliverable(mockState)).toBe(false);
});

it('keeps delivery pending on a rejected push opt-in until BWS confirms it', async () => {
  mockState.WATCHLIST.permissionAllowed = true;
  mockState.APP.notificationsAccepted = false;
  const service = alertsFor(mockStore.dispatch, mockStore.getState);
  await service.sync();
  mockApi.register.mockRejectedValueOnce({response: {status: 429}});
  mockState.APP.notificationsAccepted = true;
  await mockStore.dispatch(refreshAlertPreferences());
  expect(selectAlertsDeliverable(mockState)).toBe(false);
  await mockStore.dispatch(refreshAlertPreferences());
  expect(mockApi.register).toHaveBeenLastCalledWith({pushEnabled: true});
  expect(selectAlertsDeliverable(mockState)).toBe(true);
});

it('does not trust an old acknowledged device after a rejected replacement', async () => {
  mockState.WATCHLIST.permissionAllowed = true;
  await alertsFor(mockStore.dispatch, mockStore.getState).sync();
  expect(selectAlertsDeliverable(mockState)).toBe(true);
  jest
    .mocked(BrazeWrapper.getDeviceId)
    .mockResolvedValue('3473d5ee-b69f-45c8-905c-b33397b3958e');
  mockApi.register.mockRejectedValueOnce({response: {status: 429}});
  await mockStore.dispatch(refreshAlertPreferences());
  expect(selectAlertsDeliverable(mockState)).toBe(false);
  await mockStore.dispatch(refreshAlertPreferences());
  expect(selectAlertsDeliverable(mockState)).toBe(true);
});
