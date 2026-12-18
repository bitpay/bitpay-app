import {bindAlertSheet} from './alert-form';
import {addWatchlistItem, moveWatchlistItem} from './watchlist.groups';
import {WATCHLIST_MAX_ASSETS} from '../../constants/watchlist';
import {PriceAlerts, AlertEnvironment} from './price-alerts';
import {PriceAlertsError} from '../../api/price-alerts';
import {selectorKey, DEFAULT_WATCHLIST, buildCoinCatalog} from './coins';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import type {
  PriceAlert,
  PriceAlertRegistration,
  PriceAlertSelector,
  PriceAlertThreshold,
} from '../../api/price-alerts/price-alerts.types';
import type {WatchlistState} from './watchlist.models';

// Exercise every capacity check with a non-default limit.
jest.mock('../../constants/watchlist', () => ({WATCHLIST_MAX_ASSETS: 12}));

const usdCoinMarket = {
  marketId: 'usd-coin',
  marketCapUsd: 1,
  isStableCoin: true,
};
const catalog = buildCoinCatalog(
  SupportedCurrencyOptions,
  {
    tokenOptionsByAddress: {},
    tokenDataByAddress: {},
  },
  {
    'token:eth:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': usdCoinMarket,
    'token:matic:0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': usdCoinMarket,
  },
);
const btc = catalog.fromSelector({coin: 'btc'})!;
const usdc = catalog.fromSelector({coin: 'usdc'})!;
const device = 'da85e543-cfc3-4abe-a118-06c389bcca37';
const otherDevice = '3473d5ee-b69f-45c8-905c-b33397b3958e';
const tick = async () => {
  for (let n = 0; n < 20; n++) {
    await Promise.resolve();
  }
};
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return {promise, resolve, reject};
};
const alert = (
  selector: PriceAlertSelector = {coin: 'btc'},
  thresholdPct: PriceAlertThreshold = 10,
  code = 'USD',
): PriceAlert => ({
  ...selector,
  assetKey: selectorKey(selector),
  thresholdPct,
  code,
});

const harness = () => {
  let state: WatchlistState = {
    items: DEFAULT_WATCHLIST.map(
      symbol => catalog.fromSelector({coin: symbol})!,
    ),
    contexts: {},
    priceAlertsEnabled: true,
    permissionPromptShown: false,
    permissionAllowed: true,
  };
  let env: AlertEnvironment = {
    context: 'public-key-A|url-A',
    externalUserId: 'braze-A',
    pushEnabled: false,
    currency: 'USD',
  };
  let coins = catalog;
  let registration: PriceAlertRegistration = {registered: false};
  const held = new Map<string, PriceAlert>();
  const calls: string[] = [];
  const api = {
    list: jest.fn(async () => {
      calls.push('list');
      return {registration, alerts: [...held.values()]};
    }),
    register: jest.fn(async values => {
      calls.push('register');
      registration = {...registration, ...values, registered: true};
      return registration;
    }),
    save: jest.fn(async (selector, thresholdPct, code) => {
      calls.push('save:' + selectorKey(selector));
      const saved = alert(selector, thresholdPct, code);
      held.set(selectorKey(selector), saved);
      return saved;
    }),
    remove: jest.fn(async selector => {
      calls.push('remove:' + selectorKey(selector));
      held.delete(selectorKey(selector));
      return {disabled: true as const};
    }),
  };
  const getBrazeDeviceId = jest.fn(async (): Promise<string | null> => device);
  const service = new PriceAlerts({
    getBrazeDeviceId,
    read: () => state,
    write: value => {
      state = value;
    },
    environment: () => env,
    api: () => api,
    catalog: () => coins,
  });
  return {
    service,
    add(coin: WatchlistState['items'][number]) {
      const items = addWatchlistItem(state, coins, coin);
      if (items) state = {...state, items};
      return !!items;
    },
    getBrazeDeviceId,
    api,
    held,
    calls,
    get state() {
      return state;
    },
    set state(value) {
      state = value;
    },
    get env() {
      return env;
    },
    set env(value) {
      env = value;
    },
    get context() {
      return state.contexts[env.context!];
    },
    advance: () => {
      jest.advanceTimersByTime(60001);
    },
    setCatalog: (value: typeof catalog) => {
      coins = value;
    },
    register: () => {
      registration = {
        registered: true,
        externalUserId: env.externalUserId!,
        brazeDeviceId: device,
        priceAlertsEnabled: state.priceAlertsEnabled,
        pushEnabled: env.pushEnabled ?? false,
      };
    },
  };
};

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());
const polygonUsdc = {
  chain: 'matic',
  tokenAddress: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
};
const pol = catalog.fromSelector(polygonUsdc)!;
const ready = async () => {
  const h = harness();
  await h.service.sync();
  return h;
};
it('uses defaults, adds at the bottom, refuses over-limit adds and reorders with one-based analytics', async () => {
  const h = await ready();
  expect(h.state.items.map(item => item.symbol.toLowerCase())).toEqual(
    DEFAULT_WATCHLIST,
  );
  h.add(usdc);
  expect(h.state.items.at(-1)?.id).toBe(usdc.id);
  expect(moveWatchlistItem(h.state, usdc.id, 0)?.event).toEqual({
    coin: 'usdc',
    from_position: 9,
    to_position: 1,
    moved_into_top_5: true,
  });
  h.state = {
    ...h.state,
    items: Array.from({length: WATCHLIST_MAX_ASSETS + 1}, (_, i) => ({
      ...btc,
      id: `coin:unknown-${i}`,
      selector: {coin: `unknown-${i}`},
    })),
  };
  expect(() => h.add(usdc)).toThrow(PriceAlertsError);
});

it('blocks new rows and alerts at the configured limit but allows alerts on watched coins', async () => {
  const h = await ready();
  h.state = {
    ...h.state,
    items: [
      ...h.state.items,
      ...Array.from(
        {length: WATCHLIST_MAX_ASSETS - h.state.items.length},
        (_, i) => ({
          ...btc,
          id: 'coin:extra' + i,
          selector: {coin: 'extra' + i},
        }),
      ),
    ],
  };
  expect(() => h.add(usdc)).toThrow(PriceAlertsError);
  await expect(h.service.save(usdc, 10)).rejects.toMatchObject({
    code: 'WATCHLIST_FULL',
  });
  expect(h.api.register).not.toHaveBeenCalled();
  expect(h.api.save).not.toHaveBeenCalled();
  await h.service.save(btc, 10);
  await h.service.save(btc, 15);
  expect(h.state.items).toHaveLength(WATCHLIST_MAX_ASSETS);
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(15);
  await h.service.remove(h.state.items.at(-1)!);
  expect(h.add(usdc)).toBe(true);
});

it('loads once per identity, without automatically registering a new user', async () => {
  const h = harness();
  h.env = {...h.env, context: undefined};
  await h.service.sync();
  expect(h.calls).toEqual([]);
  h.env = {...h.env, context: 'A'};
  await h.service.sync();
  await h.service.sync();
  expect(h.calls).toEqual(['list']);
  h.advance();
  await h.service.sync();
  expect(h.calls).toEqual(['list', 'list']);
});

it('never queues a draft behind the initial list or overwrites the returned threshold', async () => {
  const h = harness();
  const gate = deferred<Awaited<ReturnType<typeof h.api.list>>>();
  h.api.list.mockReturnValueOnce(gate.promise);
  const load = h.service.sync();
  await expect(h.service.save(btc, 10)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  expect(h.state.request?.status).toBe('loading');
  gate.resolve({
    registration: {registered: false},
    alerts: [alert(btc.selector, 20)],
  });
  await load;
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(20);
  expect(h.api.save).not.toHaveBeenCalled();
});

it('commits a new row and threshold only after the signed save succeeds', async () => {
  const h = await ready();
  const gate = deferred<PriceAlert>();
  h.api.save.mockReturnValueOnce(gate.promise);
  const saving = h.service.save(usdc, 0.1);
  await tick();
  expect(h.api.register).toHaveBeenCalledWith({
    externalUserId: 'braze-A',
    brazeDeviceId: device,
    pushEnabled: false,
    priceAlertsEnabled: true,
  });
  expect(h.api.save).toHaveBeenCalledWith(usdc.selector, 0.1, 'USD');
  expect(h.state.items).not.toContainEqual(usdc);
  expect(h.state.request?.status).toBe('saving');
  await expect(h.service.save(usdc, 20)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  h.advance();
  await h.service.sync();
  expect(h.api.list).toHaveBeenCalledTimes(1);
  gate.resolve(alert(usdc.selector, 0.1));
  await saving;
  expect(h.api.save).toHaveBeenCalledTimes(1);
  expect(h.state.items.at(-1)).toMatchObject({id: usdc.id});
  expect(h.context.alerts[usdc.id].alert.thresholdPct).toBe(0.1);
  expect(h.state.request?.status).toBe('ready');
});

it('keeps confirmed edits on a rejected PUT and reuses registration', async () => {
  const h = await ready();
  await h.service.save(btc, 15);
  h.api.save.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_LIMIT', 400),
  );
  await expect(h.service.save(btc, 20)).rejects.toThrow();
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(15);
  expect(h.state.request?.status).toBe('ready');
  await h.service.save(btc, 5);
  expect(h.api.register).toHaveBeenCalledTimes(1);
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(5);
});

it('removing an alerted asset waits for DELETE and does not replay a rejected removal', async () => {
  const h = await ready();
  await h.service.save(btc, 20);
  const gate = deferred<{disabled: true}>();
  h.api.remove.mockReturnValueOnce(gate.promise);
  const pending = h.service.remove(btc);
  expect(h.state.request?.status).toBe('deleting');
  expect(h.state.items).toContainEqual(btc);
  expect(h.context.alerts[btc.id]).toBeDefined();
  await expect(h.service.remove(btc)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  await expect(h.service.save(btc, 10)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  gate.reject(new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 400));
  await expect(pending).rejects.toThrow();
  expect(h.state.items).toContainEqual(btc);
  expect(h.context.alerts[btc.id]).toBeDefined();
  h.advance();
  await h.service.sync();
  expect(h.api.remove).toHaveBeenCalledTimes(1);
  await h.service.remove(btc);
  expect(h.api.remove).toHaveBeenCalledTimes(2);
  expect(h.state.items).not.toContainEqual(btc);
  expect(h.context.alerts[btc.id]).toBeUndefined();
});

it('allows offline changes to known unalerted assets but preserves alert rows and never schedules a deletion', async () => {
  const h = await ready();
  await h.service.save(btc, 20);
  h.advance();
  h.api.list.mockRejectedValueOnce(new Error('offline'));
  await h.service.sync();
  expect(h.state.request?.status).toBe('error');
  h.add(usdc);
  await h.service.remove(usdc);
  expect(h.state.items).not.toContainEqual(usdc);
  await expect(h.service.remove(btc)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  expect(h.state.items).toContainEqual(btc);
  await h.service.sync();
  expect(h.api.remove).not.toHaveBeenCalled();
});

it('does not treat a failed initial read as evidence that an asset has no alert', async () => {
  const h = harness();
  h.api.list.mockRejectedValueOnce(new Error('offline'));
  await h.service.sync();
  await expect(h.service.remove(btc)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  expect(h.state.items).toContainEqual(btc);
});

it('can turn an alert off while leaving the watched contract intact', async () => {
  const h = await ready();
  await h.service.save(usdc, 10);
  await h.service.turnOff(usdc);
  expect(h.api.remove.mock.calls[0][0]).toMatchObject(usdc.selector);
  expect(h.context.alerts[usdc.id]).toBeUndefined();
  expect(h.state.items.some(item => item.id === usdc.id)).toBe(true);
});

it('refreshes a timed-out PUT before any retry and never automatically resubmits it', async () => {
  const h = await ready();
  h.api.save.mockImplementationOnce(async selector => {
    h.held.set(selectorKey(selector), alert(selector, 15));
    throw new Error('timeout');
  });
  await expect(h.service.save(btc, 15)).rejects.toThrow();
  await tick();
  expect(h.api.list).toHaveBeenCalledTimes(2);
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(15);
  expect(h.api.save).toHaveBeenCalledTimes(1);
});

it('keeps an ambiguous failed delete visible through an outage and never retries it automatically', async () => {
  const h = await ready();
  await h.service.save(btc, 20);
  h.api.remove.mockRejectedValueOnce(new Error('timeout'));
  h.api.list.mockRejectedValueOnce(new Error('offline'));
  await expect(h.service.remove(btc)).rejects.toThrow();
  await tick();
  expect(h.state.items).toContainEqual(btc);
  expect(h.context.alerts[btc.id]).toBeDefined();
  expect(h.state.request?.uncertain).toBe(true);
  await h.service.sync();
  expect(h.api.remove).toHaveBeenCalledTimes(1);
});

it('ignores a stale read after switching identities and back', async () => {
  const h = harness();
  const first = deferred<Awaited<ReturnType<typeof h.api.list>>>();
  h.api.list.mockReturnValueOnce(first.promise);
  const start = h.service.sync();
  const initial = h.env;
  h.env = {...initial, context: 'B'};
  h.held.set('native:btc', alert(btc.selector, 10));
  await h.service.sync();
  h.env = initial;
  h.held.set('native:btc', alert(btc.selector, 15));
  await h.service.sync();
  first.resolve({
    registration: {registered: false},
    alerts: [alert(btc.selector, 20)],
  });
  await start;
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(15);
  expect(h.state.contexts.B.alerts[btc.id].alert.thresholdPct).toBe(10);
});

it('drops delayed device lookups when the account changes', async () => {
  const h = await ready();
  const wait = deferred<string>();
  h.getBrazeDeviceId.mockReturnValueOnce(wait.promise);
  const first = h.service.save(btc, 10);
  h.env = {...h.env, externalUserId: 'B'};
  await h.service.sync();
  wait.resolve(device);
  await first;
  expect(h.api.register).not.toHaveBeenCalled();
  expect(h.api.save).not.toHaveBeenCalled();
});

it('a late PUT cannot modify the current identity', async () => {
  const h = await ready();
  const wait = deferred<PriceAlert>();
  h.api.save.mockReturnValueOnce(wait.promise);
  const first = h.service.save(usdc, 10);
  await tick();
  expect(h.api.save).toHaveBeenCalledTimes(1);
  h.env = {...h.env, context: 'B'};
  await h.service.sync();
  wait.resolve(alert(usdc.selector));
  await first;
  expect(h.state.items.some(item => item.id === usdc.id)).toBe(false);
  expect(h.context.alerts).toEqual({});
});

it('does not carry over explicit service disablement across identities', async () => {
  const h = harness();
  h.api.list.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_DISABLED', 404),
  );
  await h.service.sync();
  expect(h.state.request?.status).toBe('disabled');
  h.env = {...h.env, context: 'B'};
  await h.service.sync();
  expect(h.state.request?.status).toBe('ready');
});

it('updates device and preference fields only when needed, including an explicit null device', async () => {
  const h = await ready();
  await h.service.save(btc, 5);
  h.getBrazeDeviceId.mockResolvedValueOnce(otherDevice);
  await h.service.preferencesChanged();
  expect(h.api.register).toHaveBeenLastCalledWith({brazeDeviceId: otherDevice});
  h.getBrazeDeviceId.mockResolvedValueOnce(null);
  await h.service.preferencesChanged();
  expect(h.api.register).toHaveBeenLastCalledWith({brazeDeviceId: null});
  expect(h.api.save).toHaveBeenCalledTimes(1);
});

it('does not commit a price alert preference when registration fails', async () => {
  const h = await ready();
  await h.service.save(btc, 20);
  h.api.register.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 400),
  );
  await expect(h.service.setEnabled(false)).rejects.toThrow();
  expect(h.state.priceAlertsEnabled).toBe(true);
  await h.service.setEnabled(false);
  expect(h.api.register).toHaveBeenLastCalledWith({priceAlertsEnabled: false});
  expect(h.state.priceAlertsEnabled).toBe(false);
});
it('updates currencies on exact contracts only, using the last server threshold', async () => {
  const h = await ready();
  await h.service.save(pol, 15);
  h.env = {...h.env, currency: 'EUR'};
  await h.service.preferencesChanged();
  expect(h.api.save).toHaveBeenLastCalledWith(
    expect.objectContaining(polygonUsdc),
    15,
    'EUR',
  );
  expect(h.context.alerts[pol.id].alert.code).toBe('EUR');
});
it('resolves server rules when token lists arrive without performing any alert writes', async () => {
  const h = harness();
  const token = {chain: 'sol', tokenAddress: 'MintAbC'};
  h.held.set(selectorKey(token), alert(token));
  await h.service.sync();
  expect(h.context.unresolved).toHaveLength(1);
  h.setCatalog(
    buildCoinCatalog(SupportedCurrencyOptions, {
      tokenDataByAddress: {},
      tokenOptionsByAddress: {
        MintAbC_sol: {
          address: 'MintAbC',
          symbol: 'SOLX',
          name: 'Example',
          decimals: 6,
        },
      },
    }),
  );
  h.service.catalogChanged();
  expect(h.context.unresolved).toHaveLength(0);
  expect(h.state.items.at(-1)?.selector).toEqual(token);
  expect(h.api.save).not.toHaveBeenCalled();
  expect(h.api.remove).not.toHaveBeenCalled();
});
it('keeps separately alerted market members accessible and deletes only the chosen exact rule', async () => {
  const h = harness();
  h.register();
  h.held.set(selectorKey(usdc.selector), alert(usdc.selector, 20));
  h.held.set(selectorKey(polygonUsdc), alert(polygonUsdc, 5));
  await h.service.sync();
  await h.service.remove(pol);
  expect(h.api.remove).toHaveBeenCalledTimes(1);
  expect(h.api.remove.mock.calls[0][0]).toMatchObject(polygonUsdc);
  expect(h.context.alerts[usdc.id].alert.thresholdPct).toBe(20);
  expect(h.state.items.some(i => i.id === usdc.id)).toBe(true);
});

it('preserves remaining contracts when a confirmed group splits during DELETE', async () => {
  const h = await ready();
  const split = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenDataByAddress: {},
    tokenOptionsByAddress: {},
  });
  h.setCatalog(split);
  h.add(usdc);
  await h.service.save(pol, 15);
  h.setCatalog(catalog);
  h.service.catalogChanged();
  const gate = deferred<{disabled: true}>();
  h.api.remove.mockReturnValueOnce(gate.promise);
  const removing = h.service.remove(pol);
  expect(h.state.request?.targetId).toBe(pol.id);
  h.setCatalog(split);
  h.service.catalogChanged();
  gate.resolve({disabled: true});
  await removing;
  expect(h.state.items.some(item => item.id === pol.id)).toBe(false);
  expect(h.state.items.some(item => item.id === usdc.id)).toBe(true);
});
it.each([true, false])(
  'removes only the selected watched contract (metadata confirmed: %s)',
  async confirmed => {
    const h = await ready();
    h.state = {...h.state, items: [usdc, pol]};
    h.setCatalog({...catalog, isMetadataConfirmed: () => confirmed});
    await h.service.remove(usdc);
    expect(h.state.items).toEqual([pol]);
    expect(h.api.remove).not.toHaveBeenCalled();
  },
);
it('does not perform a local removal when the server acknowledgement is inconclusive', async () => {
  const h = await ready();
  await h.service.save(btc, 15);
  h.api.remove.mockResolvedValueOnce({disabled: false} as any);
  await expect(h.service.remove(btc)).rejects.toThrow();
  await tick();
  expect(h.state.items).toContainEqual(btc);
  expect(h.api.remove).toHaveBeenCalledTimes(1);
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(15);
});
it('does not apply a delayed delete to a different account', async () => {
  const h = await ready();
  await h.service.save(usdc, 15);
  const gate = deferred<{disabled: true}>();
  h.api.remove.mockReturnValueOnce(gate.promise);
  const deleting = h.service.remove(usdc);
  h.env = {...h.env, context: 'B'};
  h.held.set(selectorKey(usdc.selector), alert(usdc.selector, 20));
  await h.service.sync();
  gate.resolve({disabled: true});
  await deleting;
  expect(h.context.alerts[usdc.id].alert.thresholdPct).toBe(20);
  expect(h.state.items.some(item => item.id === usdc.id)).toBe(true);
});
it('keeps the last slot available for the submitted save while awaiting an acknowledgement', async () => {
  const h = await ready();
  const gate = deferred<PriceAlert>();
  h.api.save.mockReturnValueOnce(gate.promise);
  const saving = h.service.save(usdc, 15);
  await tick();
  expect(h.add(pol)).toBe(false);
  gate.resolve(alert(usdc.selector, 15));
  await saving;
  expect(h.state.items.at(-1)?.id).toBe(usdc.id);
});
it('can still manage unalerted local rows when BWS disables the feature', async () => {
  const h = harness();
  h.api.list.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_DISABLED', 404),
  );
  await h.service.sync();
  await h.service.remove(btc);
  expect(h.state.items).not.toContainEqual(btc);
  expect(h.api.remove).not.toHaveBeenCalled();
});
it('does not write to an alias if the metadata changes while an alert is being registered', async () => {
  const h = await ready();
  h.add(usdc);
  const split = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenOptionsByAddress: {},
    tokenDataByAddress: {},
  });
  h.setCatalog(split);
  h.add(pol);
  h.setCatalog(catalog);
  const sheet = bindAlertSheet(h.state, pol, 'PriceChart');
  h.state = {...h.state, alertSheet: {...sheet, draftThreshold: 15}};
  const gate = deferred<string>();
  h.getBrazeDeviceId.mockReturnValueOnce(gate.promise);
  const saving = h.service.save(sheet.coin, 15);
  expect(sheet.coin.id).toBe(pol.id);
  h.setCatalog(split);
  gate.resolve(device);
  await saving;
  expect(h.api.save).toHaveBeenCalledWith(polygonUsdc, 15, 'USD');
  expect(h.held.has(usdc.id)).toBe(false);
  expect(h.state.alertSheet).toMatchObject({
    coin: {id: pol.id},
    open: true,
    draftThreshold: 15,
  });
});
it('does not post a new registration or an alert before an app identity is ready', async () => {
  const h = harness();
  h.env = {...h.env, context: undefined};
  await expect(h.service.save(btc, 5)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  expect(h.calls).toEqual([]);
});

it('keeps a recovered opt-out when the registration write succeeded but its response timed out', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const write = h.api.register.getMockImplementation()!;
  h.api.register.mockImplementationOnce(async changes => {
    await write(changes);
    throw new Error('lost response');
  });
  await h.service.setEnabled(false).catch(() => undefined);
  await tick();
  expect(h.context.registration).toMatchObject({priceAlertsEnabled: false});
  expect(h.state.request?.status).toBe('ready');
  await h.service.sync('preferences');
  expect(h.api.register).not.toHaveBeenCalledWith({priceAlertsEnabled: true});
  expect(h.state.priceAlertsEnabled).toBe(false);
});

it('restores the active Braze destination after a registration finishes late on the same signing identity', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const write = h.api.register.getMockImplementation()!;
  const gate = deferred<void>();
  h.api.register.mockImplementationOnce(async changes => {
    await gate.promise;
    return write(changes);
  });

  const account = h.env;
  h.env = {...account, externalUserId: 'braze-B'};
  const toB = h.service.sync();
  await tick();
  expect(h.api.register).toHaveBeenCalledWith({externalUserId: 'braze-B'});
  h.env = account;
  const back = h.service.sync();
  await tick();
  gate.resolve();
  await Promise.all([toB, back]);
  await tick();
  expect((await h.api.list()).registration).toMatchObject({
    externalUserId: account.externalUserId,
  });
  await h.service.sync('preferences');
  expect(h.context.registration).toMatchObject({
    externalUserId: account.externalUserId,
  });
  const server = await h.api.list();
  expect(server.registration).toMatchObject({
    externalUserId: account.externalUserId,
  });
});

it.each(['rejection', 'timeout'])(
  'propagates a push opt-out that arrives during an unrelated DELETE %s',
  async failure => {
    const h = harness();
    h.env = {...h.env, pushEnabled: true};
    h.register();
    h.held.set(selectorKey(btc.selector), alert(btc.selector, 5));
    h.held.set(usdc.id, alert(usdc.selector, 10));
    await h.service.sync();
    const gate = deferred<{disabled: true}>();
    h.api.remove.mockReturnValueOnce(gate.promise);
    const deleting = h.service.remove(btc);
    h.env = {...h.env, pushEnabled: false};
    await h.service.sync('preferences');
    gate.reject(
      failure === 'timeout'
        ? new Error('timeout')
        : new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 400),
    );
    await expect(deleting).rejects.toThrow();
    await tick();
    expect(h.api.remove).toHaveBeenCalledTimes(1);
    expect(h.api.register).toHaveBeenCalledWith({pushEnabled: false});
  },
);

it('never changes the existing alert toggle while repairing a registration or adding a rule', async () => {
  const h = harness();
  h.state = {...h.state, priceAlertsEnabled: false};
  h.register();
  h.state = {...h.state, priceAlertsEnabled: true};
  h.env = {...h.env, pushEnabled: true};
  await h.service.sync();
  expect(h.api.register).toHaveBeenCalledWith({pushEnabled: true});
  expect(h.state.priceAlertsEnabled).toBe(false);
  await h.service.save(btc, 15);
  expect(h.api.register).toHaveBeenCalledTimes(1);
  expect((await h.api.list()).registration).toMatchObject({
    priceAlertsEnabled: false,
  });
});
it('does not let a stale list restore an opt-in after a confirmed opt-out', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const before = await h.api.list();
  h.advance();
  const gate = deferred<typeof before>();
  h.api.list.mockReturnValueOnce(gate.promise);
  const loading = h.service.sync();
  await h.service.setEnabled(false);
  gate.resolve(before);
  await loading;
  expect(h.state.priceAlertsEnabled).toBe(false);
  expect(h.context.registration).toMatchObject({priceAlertsEnabled: false});
  expect(h.api.register).toHaveBeenCalledTimes(1);
});
it('does not save a first rule until registration has succeeded', async () => {
  const h = await ready();
  const gate = deferred<PriceAlertRegistration>();
  h.api.register.mockReturnValueOnce(gate.promise);
  const pending = h.service.save(btc, 20);
  await tick();
  expect(h.api.save).not.toHaveBeenCalled();
  gate.reject(new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 400));
  await expect(pending).rejects.toThrow();
  expect(h.api.save).not.toHaveBeenCalled();
});

it('retargets a first registration that completes after another profile loaded an unregistered snapshot', async () => {
  const h = await ready();
  const write = h.api.register.getMockImplementation()!;
  const gate = deferred<void>();
  h.api.register.mockImplementationOnce(async changes => {
    await gate.promise;
    return write(changes);
  });
  const saving = h.service.save(btc, 5);
  await tick();
  expect(h.api.register).toHaveBeenCalledTimes(1);
  h.env = {...h.env, externalUserId: 'braze-B'};
  const switched = h.service.sync();
  await tick();
  gate.resolve();
  await Promise.all([saving, switched]);
  expect(h.api.save).not.toHaveBeenCalled();
  expect((await h.api.list()).registration).toMatchObject({
    externalUserId: 'braze-B',
  });
});
it('allows an explicit opt-out while a delete is active without changing its result', async () => {
  const h = await ready();
  await h.service.save(btc, 10);
  const gate = deferred<{disabled: true}>();
  h.api.remove.mockReturnValueOnce(gate.promise);
  const removing = h.service.remove(btc);
  await h.service.setEnabled(false);
  expect(h.state.priceAlertsEnabled).toBe(false);
  expect(h.state.request?.status).toBe('deleting');
  gate.resolve({disabled: true});
  await removing;
  expect(h.context.registration).toMatchObject({priceAlertsEnabled: false});
  expect(h.context.alerts[btc.id]).toBeUndefined();
});

it('keeps an unalerted sibling in the same market after an explicit DELETE', async () => {
  const h = await ready();
  h.state = {...h.state, items: [usdc, pol]};
  await h.service.save(usdc, 10);
  await h.service.remove(usdc);
  expect(h.state.items).toEqual([pol]);
  expect(h.api.remove).toHaveBeenCalledTimes(1);
  expect(h.api.remove.mock.calls[0][0]).toMatchObject(usdc.selector);
});
it('applies the limit to saved assets for new alerts even when two rows share a market', async () => {
  const h = await ready();
  const extra = Array.from({length: WATCHLIST_MAX_ASSETS - 2}, (_, i) => ({
    ...btc,
    id: 'coin:test' + i,
    selector: {coin: 'test' + i},
  }));
  h.state = {...h.state, items: [usdc, pol, ...extra]};
  await expect(h.service.save(btc, 10)).rejects.toMatchObject({
    code: 'WATCHLIST_FULL',
  });
  expect(h.api.register).not.toHaveBeenCalled();
  expect(h.api.save).not.toHaveBeenCalled();
  await h.service.save(pol, 20);
  expect(h.api.save).toHaveBeenCalledWith(polygonUsdc, 20, 'USD');
});
it('a rejected legacy threshold does not block fiat updates for all the following rules', async () => {
  const h = harness();
  h.register();
  h.held.set(selectorKey(btc.selector), alert(btc.selector, 0.1));
  h.held.set(usdc.id, alert(usdc.selector, 10));
  await h.service.sync();
  h.env = {...h.env, currency: 'EUR'};
  const save = h.api.save.getMockImplementation()!;
  h.api.save.mockImplementation(async (selector, threshold, code) => {
    if (threshold === 0.1)
      throw new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 400);
    return save(selector, threshold, code);
  });
  await h.service.preferencesChanged();
  expect(h.held.get('native:btc')?.code).toBe('USD');
  expect(h.context.alerts[btc.id].alert.code).toBe('USD');
  expect(h.context.alerts[usdc.id].alert.code).toBe('EUR');
  expect(h.api.save).toHaveBeenCalledTimes(2);
  h.advance();
  await h.service.sync();
  expect(h.held.get(usdc.id)?.code).toBe('EUR');
  expect(h.context.alerts[usdc.id].alert.code).toBe('EUR');
});

it.each([
  new PriceAlertsError('NOT_AUTHORIZED', 400),
  new PriceAlertsError('PRICE_ALERTS_UNREGISTERED', 400),
  new PriceAlertsError('PRICE_ALERTS_DISABLED', 400),
  new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 401),
  new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 403),
  new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 429),
  new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 500, true),
  new Error('connection lost'),
])(
  'stops the currency pass on a shared or uncertain failure %#',
  async failure => {
    const h = harness();
    h.register();
    h.held.set('native:btc', alert());
    h.held.set(usdc.id, alert(usdc.selector));
    await h.service.sync();
    h.api.save.mockRejectedValueOnce(failure);
    h.env = {...h.env, currency: 'EUR'};
    await h.service.preferencesChanged();
    await tick();
    expect(h.api.save).toHaveBeenCalledTimes(1);
    expect(h.held.get(usdc.id)?.code).toBe('USD');
  },
);
it('does not overlap a currency PUT with a foreground edit or deletion', async () => {
  const h = await ready();
  await h.service.save(btc, 15);
  const gate = deferred<PriceAlert>();
  h.api.save.mockReturnValueOnce(gate.promise);
  h.env = {...h.env, currency: 'EUR'};
  const changing = h.service.preferencesChanged();
  await tick();
  expect(h.state.request?.status).toBe('preferences');
  await expect(h.service.turnOff(btc)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  await expect(h.service.save(btc, 5)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  expect(h.api.remove).not.toHaveBeenCalled();
  gate.resolve(alert(btc.selector, 15, 'EUR'));
  await changing;
  expect(h.context.alerts[btc.id].alert.code).toBe('EUR');
  await h.service.turnOff(btc);
  expect(h.context.alerts[btc.id]).toBeUndefined();
});
it('does not recreate an alert removed while a currency refresh is checking the native device', async () => {
  const h = await ready();
  await h.service.save(btc, 15);
  h.api.save.mockClear();
  const gate = deferred<string>();
  h.getBrazeDeviceId.mockReturnValueOnce(gate.promise);
  h.env = {...h.env, currency: 'EUR'};
  const refresh = h.service.preferencesChanged();
  await tick();
  await h.service.remove(btc);
  gate.resolve(device);
  await refresh;
  expect(h.api.save).not.toHaveBeenCalled();
  expect(h.held.size).toBe(0);
});
it('reconciles an uncertain device write before suppressing the next push opt-out', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const write = h.api.register.getMockImplementation()!;
  h.env = {...h.env, pushEnabled: true};
  h.api.register.mockImplementationOnce(async changes => {
    await write(changes);
    throw new Error('response lost after commit');
  });
  h.api.list.mockRejectedValueOnce(new Error('recovery read unavailable'));
  await h.service.sync('preferences');
  expect(h.api.register).toHaveBeenCalledWith({pushEnabled: true});
  expect(h.api.list).toHaveBeenCalledTimes(2);
  // BWS applied the first write before the response failed. Nothing is still in flight.
  h.env = {...h.env, pushEnabled: false};
  await h.service.sync('preferences');
  await tick();
  expect((await h.api.list()).registration).toMatchObject({pushEnabled: false});
});

it('keeps an acknowledged explicit opt-out successful if a later device repair fails', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const write = h.api.register.getMockImplementation()!;
  const gate = deferred<void>();
  h.api.register.mockImplementationOnce(async changes => {
    await gate.promise;
    return write(changes);
  });
  const toggle = h.service.setEnabled(false);
  await tick();
  h.env = {...h.env, pushEnabled: true};
  h.api.register.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 429),
  );
  const pref = h.service.sync('preferences');
  gate.resolve();
  await pref;
  expect(h.state.priceAlertsEnabled).toBe(false);
  await expect(toggle).resolves.toBeUndefined();
  await tick();
  expect(h.api.register).toHaveBeenCalledTimes(2);
});

it.each([otherDevice, null])(
  'does not create a new alert if the recovered registration still targets an old device (current %s)',
  async current => {
    const h = harness();
    h.env = {...h.env, pushEnabled: true};
    h.register();
    await h.service.sync();
    const read = h.api.list.getMockImplementation()!;
    h.api.list.mockImplementation(async () => {
      const response = await read();
      return {...response, registration: {...response.registration}};
    });
    h.getBrazeDeviceId.mockResolvedValue(current);
    h.api.register.mockRejectedValueOnce(new Error('lost device update'));
    await h.service.save(btc, 15).catch(() => undefined);
    await tick();
    expect(h.api.register).toHaveBeenCalledWith({brazeDeviceId: current});
    expect((await h.api.list()).registration).toMatchObject({
      brazeDeviceId: device,
      pushEnabled: true,
    });
    expect(h.api.save).not.toHaveBeenCalled();
    expect(h.held.size).toBe(0);
  },
);

it('resolves an acknowledged toggle while a subsequent device repair is still pending', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const write = h.api.register.getMockImplementation()!;
  const ack = deferred<void>(),
    repair = deferred<void>();
  h.api.register
    .mockImplementationOnce(async changes => {
      await ack.promise;
      return write(changes);
    })
    .mockImplementationOnce(async changes => {
      await repair.promise;
      return write(changes);
    });
  let finished = false;
  const toggle = h.service.setEnabled(false).then(() => {
    finished = true;
  });
  await tick();
  h.env = {...h.env, pushEnabled: true};
  const background = h.service.sync('preferences');
  ack.resolve();
  await tick();
  expect(h.api.register).toHaveBeenCalledTimes(2);
  expect(h.state.priceAlertsEnabled).toBe(false);
  expect(finished).toBe(true);
  repair.resolve();
  await Promise.all([toggle, background]);
});

it.each([true, false])(
  'saves with an explicitly acknowledged null device and pushEnabled=%s',
  async pushEnabled => {
    const h = harness();
    h.env = {...h.env, pushEnabled};
    h.register();
    await h.service.sync();
    h.getBrazeDeviceId.mockResolvedValue(null);
    await h.service.save(btc, 15);
    expect(h.api.register).toHaveBeenLastCalledWith({brazeDeviceId: null});
    expect(h.api.save).toHaveBeenCalledTimes(1);
    expect(h.context.registration).toMatchObject({
      brazeDeviceId: null,
      pushEnabled,
    });
  },
);

it('rejects a registration acknowledgement with an unexpected push setting before saving', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  h.env = {...h.env, pushEnabled: true};
  const old = (await h.api.list()).registration;
  h.api.register.mockResolvedValueOnce({...old});
  await expect(h.service.save(btc, 15)).rejects.toThrow();
  expect(h.api.save).not.toHaveBeenCalled();
});

it('accepts recovery only when the new device and current permission were applied', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  h.getBrazeDeviceId.mockResolvedValue(otherDevice);
  const write = h.api.register.getMockImplementation()!;
  h.api.register.mockImplementationOnce(async changes => {
    await write(changes);
    throw new Error('response lost');
  });
  await h.service.save(btc, 15);
  expect(h.context.registration).toMatchObject({
    brazeDeviceId: otherDevice,
    pushEnabled: false,
  });
  expect(h.api.save).toHaveBeenCalledTimes(1);
});

it('does not mark alert CRUD uncertain when only registration recovery failed', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  h.getBrazeDeviceId.mockResolvedValue(otherDevice);
  h.api.register.mockRejectedValueOnce(new Error('registration response lost'));
  h.api.list.mockRejectedValueOnce(new Error('recovery read unavailable'));
  await expect(h.service.save(btc, 10)).rejects.toThrow();
  expect(h.api.list).toHaveBeenCalledTimes(2);
  expect(h.api.save).not.toHaveBeenCalled();
  expect(h.state.request).toMatchObject({status: 'ready', uncertain: false});
  await h.service.save(btc, 10);
  expect(h.api.register).toHaveBeenCalledTimes(2);
  expect(h.api.save).toHaveBeenCalledTimes(1);
});

it('does not hold an explicit opt-out behind a recovery read or let the old read overwrite it', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const stale = await h.api.list();
  const read = deferred<typeof stale>();
  h.api.list.mockReturnValueOnce(read.promise);
  h.api.register.mockRejectedValueOnce(new Error('lost response'));
  h.env = {...h.env, pushEnabled: true};
  const first = h.service.preferencesChanged();
  await tick();
  expect(h.api.list).toHaveBeenCalledTimes(3);
  await h.service.setEnabled(false);
  expect(h.state.priceAlertsEnabled).toBe(false);
  read.resolve(stale);
  await first;
  expect(h.context.registration).toMatchObject({priceAlertsEnabled: false});
  expect(h.state.priceAlertsEnabled).toBe(false);
});

it('applies a push opt-out even when the routine alert-list refresh fails', async () => {
  const h = harness();
  h.env = {...h.env, pushEnabled: true};
  h.register();
  await h.service.sync();
  h.advance();
  h.env = {...h.env, pushEnabled: false};
  h.api.list.mockRejectedValueOnce(new Error('list unavailable'));
  await h.service.sync('preferences');
  await tick();
  expect((await h.api.list()).registration).toMatchObject({pushEnabled: false});
});

it('stops the currency pass on a rate limit during the registration update', async () => {
  const h = harness();
  h.register();
  h.held.set(selectorKey(btc.selector), alert(btc.selector, 5));
  await h.service.sync();
  h.env = {...h.env, pushEnabled: true, currency: 'EUR'};
  h.api.register.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 429),
  );
  await h.service.sync('preferences');
  expect(h.api.register).toHaveBeenCalledWith({pushEnabled: true});
  expect(h.api.save).not.toHaveBeenCalled();
});

it('submits both opt-outs as independent partial updates with no SDK or list dependency', async () => {
  const h = harness();
  h.env = {...h.env, pushEnabled: true};
  h.register();
  await h.service.sync();
  const blocked = deferred<string>();
  h.getBrazeDeviceId.mockClear().mockReturnValue(blocked.promise);
  h.env = {...h.env, pushEnabled: false};
  const push = h.service.sync('preferences');
  const toggle = h.service.setEnabled(false);
  await tick();
  expect(h.getBrazeDeviceId).not.toHaveBeenCalled();
  expect(h.api.list).toHaveBeenCalledTimes(1);
  expect(h.api.register.mock.calls).toEqual([
    [{pushEnabled: false}],
    [{priceAlertsEnabled: false}],
  ]);
  expect(h.context.registration).toMatchObject({
    pushEnabled: false,
    priceAlertsEnabled: false,
  });
  blocked.resolve(device);
  await Promise.all([toggle, push]);
});

it('sends a push opt-out while a routine GET is still pending and ignores the older response', async () => {
  const h = harness();
  h.env = {...h.env, pushEnabled: true};
  h.register();
  await h.service.sync();
  const old = await h.api.list();
  const gate = deferred<typeof old>();
  h.api.list.mockReturnValueOnce(gate.promise);
  h.advance();
  h.env = {...h.env, pushEnabled: false};
  let finished = false;
  const off = h.service.sync('preferences').then(() => {
    finished = true;
  });
  await tick();
  expect(h.api.register).toHaveBeenCalledWith({pushEnabled: false});
  expect(finished).toBe(true);
  gate.resolve(old);
  await off;
  await tick();
  expect(h.context.registration).toMatchObject({pushEnabled: false});
});

it('a slow lookup cannot block or undo either opt-out', async () => {
  const h = harness();
  h.env = {...h.env, pushEnabled: true};
  h.register();
  await h.service.sync();
  const gate = deferred<string>();
  h.getBrazeDeviceId.mockReturnValue(gate.promise);
  const background = h.service.preferencesChanged();
  await tick();
  h.env = {...h.env, pushEnabled: false};
  const push = h.service.sync('preferences');
  const toggle = h.service.setEnabled(false);
  await tick();
  expect(h.context.registration).toMatchObject({
    pushEnabled: false,
    priceAlertsEnabled: false,
  });
  gate.resolve(otherDevice);
  await Promise.all([background, push, toggle]);
  expect((await h.api.list()).registration).toMatchObject({
    brazeDeviceId: otherDevice,
    pushEnabled: false,
    priceAlertsEnabled: false,
  });
  expect(h.api.register.mock.calls).toEqual([
    [{pushEnabled: false}],
    [{priceAlertsEnabled: false}],
    [{brazeDeviceId: otherDevice}],
  ]);
});

it('discards an old device lookup that resolves after a newer repair', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const gate = deferred<string>();
  h.getBrazeDeviceId
    .mockReturnValueOnce(gate.promise)
    .mockResolvedValueOnce(otherDevice);
  const early = h.service.preferencesChanged();
  await h.service.preferencesChanged();
  gate.resolve(device);
  await early;
  expect(h.api.register).toHaveBeenCalledTimes(1);
  expect((await h.api.list()).registration).toMatchObject({
    brazeDeviceId: otherDevice,
  });
});

it('applies an opt-out after an in-flight push enable even if the last confirmed state was disabled', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  const gate = deferred<void>();
  const write = h.api.register.getMockImplementation()!;
  h.api.register.mockImplementationOnce(async changes => {
    await gate.promise;
    return write(changes);
  });
  h.env = {...h.env, pushEnabled: true};
  const enable = h.service.sync('preferences');
  await tick();
  h.env = {...h.env, pushEnabled: false};
  const off = h.service.sync('preferences');
  gate.resolve();
  await Promise.all([enable, off]);
  expect(h.api.register.mock.calls).toEqual([
    [{pushEnabled: true}],
    [{pushEnabled: false}],
  ]);
});

it('still sends opt-outs after an unacknowledged first registration and a failed recovery read', async () => {
  const h = await ready();
  const write = h.api.register.getMockImplementation()!;
  h.env = {...h.env, pushEnabled: true};
  h.api.register.mockImplementationOnce(async fields => {
    await write(fields);
    throw new Error('lost first registration response');
  });
  h.api.list.mockRejectedValueOnce(new Error('offline'));
  await expect(h.service.save(btc, 10)).rejects.toThrow();
  h.env = {...h.env, pushEnabled: false};
  await h.service.sync('preferences');
  await h.service.setEnabled(false);
  expect(h.api.register.mock.calls.slice(1)).toEqual([
    [{pushEnabled: false}],
    [{priceAlertsEnabled: false}],
  ]);
  expect((await h.api.list()).registration).toMatchObject({
    pushEnabled: false,
    priceAlertsEnabled: false,
  });
  expect(h.api.save).not.toHaveBeenCalled();
});

it('does not turn a registration rate limit into a currency update when the alert list is stale', async () => {
  const h = harness();
  h.register();
  h.held.set('native:btc', alert());
  await h.service.sync();
  h.advance();
  h.env = {...h.env, pushEnabled: true, currency: 'EUR'};
  h.api.register.mockRejectedValueOnce(
    new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 429),
  );
  await h.service.sync('preferences');
  await tick();
  expect(h.api.list).toHaveBeenCalledTimes(2);
  expect(h.api.save).not.toHaveBeenCalled();
});

it('preserves an applied opt-out when retrying a first save after two lost registration responses', async () => {
  const h = await ready();
  h.env = {...h.env, pushEnabled: true};
  const write = h.api.register.getMockImplementation()!;
  const lostResponse: typeof write = async fields => {
    await write(fields);
    throw new Error('response lost after commit');
  };
  // BWS commits both requests in order. Neither recovery GET completes.
  h.api.register
    .mockImplementationOnce(lostResponse)
    .mockImplementationOnce(lostResponse);
  h.api.list
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'));
  await expect(h.service.save(btc, 10)).rejects.toThrow();
  await expect(h.service.setEnabled(false)).rejects.toThrow();
  expect(h.api.save).not.toHaveBeenCalled();
  expect((await h.api.list()).registration).toMatchObject({
    registered: true,
    priceAlertsEnabled: false,
  });

  // The user retries the rule only. Explicit opt-in has never been requested.
  await h.service.save(btc, 10);
  expect(h.api.save).toHaveBeenCalledTimes(1);
  expect(h.api.register).toHaveBeenCalledTimes(2);
  expect(h.state.priceAlertsEnabled).toBe(false);
  expect((await h.api.list()).registration).toMatchObject({
    priceAlertsEnabled: false,
  });
});

it('waits for confirmed absence before resending first registration defaults', async () => {
  const h = await ready();
  h.api.register.mockRejectedValueOnce(new Error('timeout'));
  h.api.list
    .mockRejectedValueOnce(new Error('recovery failed'))
    .mockRejectedValueOnce(new Error('still offline'));

  await expect(h.service.save(btc, 10)).rejects.toThrow();
  await expect(h.service.save(btc, 10)).rejects.toThrow();
  expect(h.api.register).toHaveBeenCalledTimes(1);
  expect(h.api.save).not.toHaveBeenCalled();
  expect(h.state.request).toMatchObject({status: 'ready', uncertain: false});

  await h.service.save(btc, 10);
  expect(h.calls.slice(-3)).toEqual(['list', 'register', 'save:native:btc']);
  expect(h.api.register).toHaveBeenCalledTimes(2);
});

it('repairs the active profile when the first registration is confirmed by recovery after an account switch', async () => {
  const h = await ready();
  h.env = {...h.env, pushEnabled: true};
  const write = h.api.register.getMockImplementation()!;
  const commit = deferred<void>();
  const recovery = deferred<void>();
  h.api.register.mockImplementationOnce(async fields => {
    await commit.promise;
    await write(fields);
    throw new Error('response lost after commit');
  });
  const saving = h.service.save(btc, 5);
  await tick();
  expect(h.api.register).toHaveBeenCalledWith(
    expect.objectContaining({externalUserId: 'braze-A'}),
  );
  h.env = {...h.env, externalUserId: 'braze-B'};
  const switched = h.service.sync();
  await tick();
  expect(h.context.registration).toMatchObject({registered: false});

  // The recovery GET is the first read to see the registration for A.
  const read = h.api.list.getMockImplementation()!;
  h.api.list.mockImplementationOnce(async () => {
    await recovery.promise;
    return read();
  });
  commit.resolve();
  await tick();
  recovery.resolve();
  await Promise.all([saving.catch(() => undefined), switched]);
  await tick();
  expect(h.api.save).not.toHaveBeenCalled();
  expect(h.api.register.mock.calls.slice(1)).toEqual([
    [{externalUserId: 'braze-B'}],
  ]);
  expect((await h.api.list()).registration).toMatchObject({
    externalUserId: 'braze-B',
  });
});

it('repairs a push mismatch first discovered by the parallel list after the device check finished', async () => {
  const h = harness();
  h.register();
  await h.service.sync();
  expect(h.context.registration).toMatchObject({pushEnabled: false});
  // Simulate drift between the last verified registration and the server.
  await h.api.register({pushEnabled: true, priceAlertsEnabled: false});
  const response = await h.api.list();
  h.api.register.mockClear();
  const gate = deferred<typeof response>();
  h.api.list.mockReturnValueOnce(gate.promise);
  h.advance();
  const refresh = h.service.sync('preferences');
  await tick();
  gate.resolve(response);
  await refresh;
  await tick();
  expect(h.env.pushEnabled).toBe(false);
  expect(h.api.register.mock.calls).toEqual([[{pushEnabled: false}]]);
  expect(h.state.priceAlertsEnabled).toBe(false);
  expect((await h.api.list()).registration).toMatchObject({pushEnabled: false});
});

it('disables push immediately and repairs the account with the current device', async () => {
  const h = harness();
  h.env = {...h.env, pushEnabled: true};
  h.register();
  h.env = {...h.env, externalUserId: 'braze-B', pushEnabled: false};
  const lookup = deferred<string>();
  h.getBrazeDeviceId.mockReturnValueOnce(lookup.promise);
  await h.service.sync();
  expect(h.api.register.mock.calls).toEqual([[{pushEnabled: false}]]);

  lookup.resolve(otherDevice);
  await tick();
  expect(h.api.register.mock.calls.slice(1)).toEqual([
    [{externalUserId: 'braze-B', brazeDeviceId: otherDevice}],
  ]);
});

it.each([
  new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 429),
  new Error('timeout'),
])(
  'defers a failed correction (%s) until the next preference sync',
  async error => {
    const h = harness();
    h.register();
    h.held.set('native:btc', alert());
    await h.service.sync();
    await h.api.register({pushEnabled: true});
    const response = await h.api.list();
    const gate = deferred<typeof response>();
    h.api.list.mockReturnValueOnce(gate.promise);
    h.api.register.mockClear().mockRejectedValueOnce(error);
    h.env = {...h.env, currency: 'EUR'};
    h.advance();
    await h.service.sync('preferences');
    gate.resolve(response);
    await tick();
    expect(h.api.register.mock.calls).toEqual([[{pushEnabled: false}]]);
    expect(h.api.save).not.toHaveBeenCalled();

    await h.service.sync('preferences');
    expect(h.api.register).toHaveBeenCalledTimes(2);
    expect(h.context.registration).toMatchObject({pushEnabled: false});
    expect(h.api.save).toHaveBeenCalledTimes(1);
  },
);

it.each([false, true])(
  'keeps a failed correction bounded after a direct push opt-out (delayed list: %s)',
  async delayedList => {
    const h = harness();
    h.env = {...h.env, pushEnabled: true};
    h.register();
    h.held.set('native:btc', alert());
    await h.service.sync();

    // The partial opt-out response will be the first local observation of a different device.
    await h.api.register({brazeDeviceId: otherDevice});
    const snapshot = await h.api.list();
    const gate = deferred<typeof snapshot>();
    if (delayedList) {
      h.advance();
      h.api.list.mockReturnValueOnce(gate.promise);
    }
    const write = h.api.register.getMockImplementation()!;
    h.api.register
      .mockClear()
      .mockImplementationOnce(write)
      .mockRejectedValueOnce(
        new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 429),
      );

    h.env = {...h.env, pushEnabled: false, currency: 'EUR'};
    const refresh = h.service.sync('preferences');
    await tick();
    await tick();
    expect(h.api.register.mock.calls).toEqual([
      [{pushEnabled: false}],
      [{brazeDeviceId: device}],
    ]);
    expect(h.context.registration).toMatchObject({pushEnabled: false});
    gate.resolve(snapshot);
    await refresh;
    await tick();
    await tick();

    // The list completing is part of this same sync. A 429 applies to both endpoints.
    expect(h.api.register).toHaveBeenCalledTimes(2);
    expect(h.api.save).not.toHaveBeenCalled();
    expect(h.held.get('native:btc')?.code).toBe('USD');

    await h.service.sync('preferences');
    await tick();
    expect(h.api.register).toHaveBeenCalledTimes(3);
    expect(h.context.registration).toMatchObject({
      pushEnabled: false,
      brazeDeviceId: device,
    });
    expect(h.api.save).toHaveBeenCalledTimes(1);
    expect(h.held.get('native:btc')?.code).toBe('EUR');
  },
);

it('refreshes a delayed save under the same app key after the Braze profile changes', async () => {
  const h = await ready();
  const gate = deferred<void>();
  const save = h.api.save.getMockImplementation()!;
  h.api.save.mockImplementationOnce(async (...args) => {
    await gate.promise;
    return save(...args);
  });
  const saving = h.service.save(btc, 5);
  await tick();
  expect(h.api.save).toHaveBeenCalledTimes(1);
  h.env = {...h.env, externalUserId: 'B'};
  await h.service.sync();
  expect(h.api.list).toHaveBeenCalledTimes(1);
  await expect(h.service.save(btc, 15)).rejects.toMatchObject({
    code: 'NOT_READY',
  });
  gate.resolve();
  await saving;
  await tick();
  expect(h.api.list).toHaveBeenCalledTimes(2);
  expect(h.api.save).toHaveBeenCalledTimes(1);
  expect(h.context.alerts[btc.id].alert.thresholdPct).toBe(5);
});

it.each(['success', 'response lost'])(
  'never republishes a deleted alert on currency change during a profile switch (%s)',
  async outcome => {
    const h = await ready();
    await h.service.save(btc, 5);
    h.api.save.mockClear();
    const gate = deferred<void>();
    const remove = h.api.remove.getMockImplementation()!;
    h.api.remove.mockImplementationOnce(async selector => {
      await gate.promise;
      const result = await remove(selector);
      if (outcome === 'response lost') throw new Error('timeout');
      return result;
    });
    const deleting = h.service.turnOff(btc);
    await tick();
    h.env = {...h.env, externalUserId: 'B'};
    await h.service.sync();
    h.env = {...h.env, currency: 'EUR'};
    await h.service.sync('preferences');
    expect(h.api.save).not.toHaveBeenCalled();
    gate.resolve();
    await deleting;
    await tick();
    await h.service.sync('preferences');
    expect(h.api.remove).toHaveBeenCalledTimes(1);
    expect(h.api.save).not.toHaveBeenCalled();
    expect(h.held.size).toBe(0);
    expect(h.context.alerts[btc.id]).toBeUndefined();
    expect(h.state.items).toContainEqual(btc);
  },
);

it('blocks currency writes until the superseded mutation is reconciled after a failed read', async () => {
  const h = await ready();
  await h.service.save(btc, 5);
  const gate = deferred<PriceAlert>();
  h.api.save.mockReturnValueOnce(gate.promise);
  h.env = {...h.env, currency: 'EUR'};
  const updating = h.service.sync('preferences');
  await tick();
  h.env = {...h.env, externalUserId: 'B'};
  h.api.list.mockRejectedValueOnce(new Error('offline'));
  await h.service.sync();
  gate.resolve(alert(btc.selector, 5, 'EUR'));
  await updating;
  await tick();
  expect(h.state.request).toMatchObject({status: 'error', uncertain: true});
  await h.service.preferencesChanged();
  expect(h.api.save).toHaveBeenCalledTimes(2);
  await h.service.sync();
  expect(h.state.request?.status).toBe('ready');
  expect(h.context.alerts[btc.id].alert.code).toBe('EUR');
});

describe('removing a watched asset across a Braze profile change', () => {
  const beginRemoval = async () => {
    const h = await ready();
    await h.service.save(btc, 5);
    const gate = deferred<void>();
    const remove = h.api.remove.getMockImplementation()!;
    h.api.remove.mockImplementationOnce(async selector => {
      await gate.promise;
      return remove(selector);
    });
    const pending = h.service.remove(btc);
    await tick();
    expect(h.api.remove).toHaveBeenCalledTimes(1);
    h.env = {...h.env, externalUserId: 'braze-B'};
    await h.service.sync();
    return {h, gate, pending};
  };

  it('commits only the acknowledged removal, even after a catalog refresh', async () => {
    const {h, gate, pending} = await beginRemoval();
    h.service.catalogChanged();
    expect(h.state.items).toContainEqual(btc);
    gate.resolve();
    await pending;
    await tick();
    expect(h.held.size).toBe(0);
    expect(h.context.alerts[btc.id]).toBeUndefined();
    expect(h.state.items.map(item => item.id)).toEqual(
      DEFAULT_WATCHLIST.slice(1).map(coin => catalog.fromSelector({coin})!.id),
    );
    expect(h.state.request).toMatchObject({user: 'braze-B', status: 'ready'});
  });

  it('does not drop the row when the server rejects the deletion', async () => {
    const {h, gate, pending} = await beginRemoval();
    gate.reject(new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED', 400));
    await pending;
    await tick();
    expect(h.held.size).toBe(1);
    expect(h.state.items).toContainEqual(btc);
    expect(h.context.alerts[btc.id]).toBeDefined();
  });

  it('does not remove a newly added copy of the same coin', async () => {
    const {h, gate, pending} = await beginRemoval();
    const original = h.state.items.find(item => item.id === btc.id)!;
    h.state = {
      ...h.state,
      items: h.state.items.filter(item => item.id !== btc.id),
    };
    expect(h.add(original)).toBe(true);
    gate.resolve();
    await pending;
    await tick();
    expect(h.context.alerts[btc.id]).toBeUndefined();
    expect(h.state.items.at(-1)).toEqual(btc);
  });
});
