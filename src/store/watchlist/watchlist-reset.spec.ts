import {combineReducers, createStore} from 'redux';
import {persistReducer, persistStore} from 'redux-persist';
import {
  initialWatchlistState,
  resetLegacyWatchlistState,
  watchlistPersistTransform,
  watchlistReducer,
  updateWatchlist,
} from './watchlist.reducer';
import {emptyAlertContext, type WatchlistState} from './watchlist.models';
import {PriceAlerts} from './price-alerts';
import {buildCoinCatalog, selectorKey} from './coins';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';

const btc = initialWatchlistState.items[0];
const old = () => ({
  ...initialWatchlistState,
  items: [{...btc}],
  contexts: {identity: emptyAlertContext()},
  order: 24,
  priceAlertsEnabled: false,
  permissionPromptShown: true,
});

const without = (value: object, key: string) => {
  const copy: Record<string, unknown> = {...value};
  delete copy[key];
  return copy;
};
const validSavedState = {
  ...initialWatchlistState,
  contexts: {identity: emptyAlertContext()},
};
const withContext = (context: unknown) => ({
  ...validSavedState,
  contexts: {identity: context},
});
const malformedStates: Array<[string, unknown]> = [
  ['items missing', without(validSavedState, 'items')],
  ['items is an object', {...validSavedState, items: {}}],
  ['items is null', {...validSavedState, items: null}],
  ['row has no id', {...validSavedState, items: [{}]}],
  ['row is null', {...validSavedState, items: [null]}],
  ['row id is a number', {...validSavedState, items: [{id: 3}]}],
  ['sparse items', {...validSavedState, items: new Array(1)}],
  ['contexts missing', without(validSavedState, 'contexts')],
  ['contexts is an array', {...validSavedState, contexts: []}],
  ['contexts is a primitive', {...validSavedState, contexts: 'bad'}],
  ['context is null', withContext(null)],
  ['context is an array', withContext([])],
  ...['alerts'].flatMap(
    (field): Array<[string, unknown]> => [
      [
        `context missing ${field}`,
        withContext(without(emptyAlertContext(), field)),
      ],
      [
        `context ${field} is an array`,
        withContext({...emptyAlertContext(), [field]: []}),
      ],
      [
        `context ${field} is a primitive`,
        withContext({...emptyAlertContext(), [field]: 4}),
      ],
    ],
  ),
  ['whole input is null', null],
  ['whole input is undefined', undefined],
  ['whole input is a string', 'bad'],
  ['whole input is a number', 2],
  ['whole input is a boolean', false],
  ['whole input is an array', []],
];

it.each(malformedStates)(
  'returns fresh defaults without throwing when %s',
  (_, input) => {
    let restored: WatchlistState | undefined;
    expect(() => {
      restored = resetLegacyWatchlistState(input);
    }).not.toThrow();
    expect(restored).toEqual(initialWatchlistState);
    expect(restored).not.toBe(initialWatchlistState);
    expect(restored!.items).not.toBe(initialWatchlistState.items);
    expect(restored!.contexts).not.toBe(initialWatchlistState.contexts);
  },
);

it.each([
  {id: btc.id, selector: btc.selector},
  {...btc, image: undefined},
  {...btc, image: null, name: 'Old'},
  {...btc, image: {uri: 42}},
  {...btc, image: {builtin: ''}},
  {...btc, name: 42},
  {...btc, name: ' ', symbol: 'Old'},
])(
  'rehydrates a complete catalog row from damaged display data %p',
  damaged => {
    const saved = old();
    saved.contexts.identity.alerts[btc.id] = {
      alert: {
        coin: 'btc',
        assetKey: 'native:btc',
        thresholdPct: 10,
        code: 'USD',
      },
    };
    const eth = initialWatchlistState.items[1];
    const restored = resetLegacyWatchlistState({
      ...saved,
      items: [eth, damaged],
    });
    expect(restored.items).toEqual([eth, btc]);
    expect(restored.contexts).toEqual(saved.contexts);
    expect(restored).not.toHaveProperty('order');
    expect(resetLegacyWatchlistState(restored)).toEqual(restored);
  },
);

it('keeps a listed token with a usable symbol until its catalog metadata loads', () => {
  const selector = {chain: 'sol', tokenAddress: 'MintAbC'};
  const id = selectorKey(selector);
  const restored = resetLegacyWatchlistState({
    ...old(),
    items: [{id, selector, symbol: 'TOK', image: 42}],
  });
  expect(restored.items).toEqual([
    {id, selector, symbol: 'TOK', name: 'TOK', image: {uri: ''}},
  ]);
});

it.each([undefined, 7, '', '  '])(
  'repairs or skips only rows with invalid symbol %p, preserving confirmed data',
  symbol => {
    const saved = old();
    const token = {chain: 'eth', tokenAddress: '0xunlisted'};
    const eth = initialWatchlistState.items[1];
    const restored = resetLegacyWatchlistState({
      ...saved,
      items: [
        eth,
        {...btc, symbol, id: selectorKey(token), selector: token},
        {...btc, symbol},
      ],
    });
    expect(restored.items).toEqual([eth, btc]);
    expect(restored.contexts).toEqual(saved.contexts);
    expect(restored).not.toHaveProperty('order');
    expect(restored.priceAlertsEnabled).toBe(false);
  },
);

it.each([
  ['a non-array', {}],
  ['null', null],
  ['a missing selector', [null]],
  ['a partial selector', [{chain: 'eth'}]],
  ['a numeric coin', [{coin: 4}]],
])(
  'discards malformed unresolved data (%s) without losing local edits',
  (_, unresolved) => {
    const saved = old();
    const restored = resetLegacyWatchlistState({
      ...saved,
      contexts: {identity: {...emptyAlertContext(), unresolved}},
    });
    expect(restored.contexts.identity.unresolved).toEqual([]);
    expect(restored.items).toEqual(saved.items);
    expect(restored).not.toHaveProperty('order');
  },
);

it.each([
  [false, true, false, true],
  [true, false, true, false],
  [false, 'yes', false, false],
  ['false', true, true, true],
  [null, undefined, true, false],
])(
  'preserves only boolean settings on reset: %j / %j',
  (enabled, prompted, expectedEnabled, expectedPrompted) => {
    const state = {
      ...old(),
      items: [{...btc, id: 'listed:old'}],
      priceAlertsEnabled: enabled,
      permissionPromptShown: prompted,
    };
    const restored = resetLegacyWatchlistState(state);
    expect(restored).toEqual({
      ...initialWatchlistState,
      priceAlertsEnabled: expectedEnabled,
      permissionPromptShown: expectedPrompted,
    });
  },
);

it.each(['row', 'alert'] as const)(
  'resets saved state when an old-form ID is present in a %s, preserving only the two settings',
  place => {
    const state: WatchlistState = old();
    if (place === 'row') state.items[0].id = 'listed:old';
    if (place === 'alert')
      state.contexts.identity.alerts['listed:old'] = {
        alert: {
          coin: 'btc',
          assetKey: 'native:btc',
          thresholdPct: 10,
          code: 'USD',
        },
      };
    const snapshot = JSON.parse(JSON.stringify(state));
    const restored = resetLegacyWatchlistState(state);
    expect(restored).toEqual({
      ...initialWatchlistState,
      priceAlertsEnabled: false,
      permissionPromptShown: true,
    });
    expect(state).toEqual(snapshot);
    expect(restored.items.every(row => row.id.startsWith('coin:'))).toBe(true);
  },
);

it('does not restore queued operations, stale market versions or in-flight requests', () => {
  const saved = old();
  const next = resetLegacyWatchlistState({
    ...saved,
    request: {status: 'saving'},
    items: [{...btc, marketVersion: {source: 'old', updatedAt: 20}}],
    contexts: {
      identity: {
        ...emptyAlertContext(),
        intents: {},
        pendingRemovals: {bad: null},
      },
    },
  });
  expect(next.items).toEqual([btc]);
  expect(next.request).toBeUndefined();
  expect(next.contexts.identity).toEqual(emptyAlertContext());
});

it('rehydrates before requests, then restores backend-held alerts and registration under the same signing identity without replaying legacy requests', async () => {
  const selector = {chain: 'eth', tokenAddress: '0xrestored'};
  const alert = {
    ...selector,
    assetKey: selectorKey(selector),
    thresholdPct: 10 as const,
    code: 'USD',
  };
  const saved: WatchlistState = {
    ...old(),
    priceAlertsEnabled: true,
    items: [{...btc, id: 'listed:old'}],
  };
  const identity = {
    pub: 'same-signing-public-key',
    priv: 'test-only-signing-key',
  };
  const storage = {
    getItem: jest.fn(async () =>
      JSON.stringify({
        WATCHLIST: JSON.stringify(saved),
        APP: JSON.stringify({identity}),
      }),
    ),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  };
  const reducer = persistReducer(
    {key: 'root', storage, transforms: [watchlistPersistTransform], timeout: 0},
    combineReducers({
      WATCHLIST: watchlistReducer,
      APP: (state = {identity}) => state,
    }),
  );
  const store = createStore(reducer);
  let persistor: ReturnType<typeof persistStore>;
  await new Promise<void>(resolve => {
    persistor = persistStore(store, undefined, resolve);
  });
  expect(store.getState().WATCHLIST).toEqual({
    ...initialWatchlistState,
    permissionPromptShown: true,
  });
  expect(store.getState().APP.identity).toEqual(identity);
  const registration = {
    registered: true as const,
    externalUserId: 'same-braze',
    brazeDeviceId: 'da85e543-cfc3-4abe-a118-06c389bcca37',
    pushEnabled: true,
    priceAlertsEnabled: true,
  };
  const api = {
    list: jest.fn(async () => ({registration, alerts: [alert]})),
    register: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xrestored_e': {
        name: 'Restored Token',
        symbol: 'REST',
        address: '0xrestored',
        decimals: 18,
      },
    },
  });
  const service = new PriceAlerts({
    getBrazeDeviceId: async () => registration.brazeDeviceId,
    read: () => store.getState().WATCHLIST,
    write: state => {
      store.dispatch(updateWatchlist(state));
    },
    catalog: () => catalog,
    environment: () => ({
      context: store.getState().APP.identity.pub,
      externalUserId: 'same-braze',
      pushEnabled: true,
      currency: 'USD',
    }),
    api: () => api,
  });
  await service.sync();
  const current = store.getState().WATCHLIST;
  expect(api.list).toHaveBeenCalledTimes(1);
  expect(api.remove).not.toHaveBeenCalled();
  expect(api.register).not.toHaveBeenCalled();
  expect(current.items.at(-1)).toMatchObject({
    id: selectorKey(selector),
    selector,
    name: 'Restored Token',
  });
  expect(
    current.contexts[identity.pub].alerts[selectorKey(selector)].alert,
  ).toEqual(alert);
  expect(current.contexts[identity.pub].registration).toEqual(registration);
  expect(store.getState().APP.identity).toEqual(identity);
  persistor!.pause();
  await persistor!.flush();
});

it('upgrades ticker IDs without losing order, distinct contracts or confirmed alerts', () => {
  const a = {chain: 'eth', tokenAddress: '0xAbC'};
  const b = {chain: 'sol', tokenAddress: 'MintAbC'};
  const pending = {chain: 'matic', tokenAddress: '0xAaA'};
  const item = {
    id: 'coin:uni',
    name: 'Original',
    symbol: 'UNI',
    image: {uri: ''},
    selector: a,
  };
  const context = (selector: typeof a) => ({
    ...emptyAlertContext(),
    alerts: {
      [item.id]: {
        alert: {
          ...selector,
          assetKey: selectorKey(selector),
          thresholdPct: 10 as const,
          code: 'USD',
        },
      },
    },
    intents: {[item.id]: {kind: 'save' as const, order: 6}},
  });
  const state = {
    ...old(),
    items: [item, btc],
    defaultOrderSet: true,
    contexts: {
      first: {
        ...context(a),
        pendingRemovals: {
          [selectorKey(pending)]: {
            selector: pending,
            itemId: 'coin:old',
            order: 3,
            scope: 'coin',
          },
        },
      },
      second: context(b),
    },
  };
  const restored = resetLegacyWatchlistState(state);
  expect(restored.items.map(i => i.id)).toEqual([selectorKey(a), btc.id]);
  expect(restored.items[0].selector).toEqual(a);
  expect(restored).not.toHaveProperty('order');
  expect(restored.defaultOrderSet).toBe(true);
  for (const [key, selector] of [
    ['first', a],
    ['second', b],
  ] as const) {
    const current = restored.contexts[key];
    expect(Object.keys(current.alerts)).toEqual([selectorKey(selector)]);
    expect(current.alerts[selectorKey(selector)].alert).toEqual(
      state.contexts[key].alerts[item.id].alert,
    );
    expect(current).not.toHaveProperty('intents');
  }
  expect(restored.contexts.first).not.toHaveProperty('pendingRemovals');
  expect(state.items[0].id).toBe('coin:uni');
  expect(resetLegacyWatchlistState(restored)).toEqual(restored);
});
