import {initialWatchlistState} from '../../store/watchlist/watchlist.reducer';
import {Analytics} from '../../store/analytics/analytics.effects';
import {savePriceAlert} from '../../store/watchlist/watchlist.effects';
import {
  addCoinFromUi,
  finishPriceAlert,
  saveAlertFromUi,
  removeCoinFromUi,
  reorderFromUi,
  skipPriceAlert,
  canAddWatchlistCoin,
} from './watchlistUi.effects';
import type {WatchlistCoin} from '../../store/watchlist/watchlist.models';
jest.mock('../../constants/watchlist', () => ({WATCHLIST_MAX_ASSETS: 2}));
jest.mock('i18next', () => ({
  t: (key: string, options?: {limit: number}) =>
    key.replace('{{limit}}', String(options?.limit)),
}));
const coin = {
  id: 'coin:btc',
  name: 'Bitcoin',
  symbol: 'BTC',
  selector: {coin: 'btc'},
} as unknown as WatchlistCoin;
const existing = {coin: 'btc', thresholdPct: 10, code: 'USD'};
jest.mock('../../store/analytics/analytics.effects', () => ({
  Analytics: {
    track: jest.fn((event, properties) => ({
      type: 'ANALYTICS',
      event,
      properties,
    })),
  },
}));
jest.mock('../../store/app/app.actions', () => ({
  showBottomNotificationModal: (payload: unknown) => ({type: 'SHEET', payload}),
}));
jest.mock('../../store/watchlist/watchlist.selectors', () => ({
  selectAlertContext: (state: any) => state.context,
  selectAlertsAvailable: () => true,
}));
jest.mock('../../store/watchlist/watchlist.effects', () => ({
  addWatchlistCoin: () => () => true,
  savePriceAlert: jest.fn(),
  removeWatchlistCoin: () => () => ({coin: 'btc', thresholdPct: 10}),
  reorderWatchlist: () => () => ({
    coin: 'btc',
    from_position: 8,
    to_position: 2,
    moved_into_top_5: true,
  }),
}));
const create = () => {
  const state = {
    WATCHLIST: {items: [coin], alertSheet: {open: true}},
    context: {alerts: {'coin:btc': {alert: existing}}},
  };
  const dispatch = (action: any): any =>
    typeof action === 'function'
      ? action(dispatch, () => state, undefined)
      : action;
  return {state, dispatch};
};
beforeEach(() => jest.clearAllMocks());
it('waits for the alert sheet to finish dismissing before opening another native picker', () => {
  const state: any = {WATCHLIST: {items: [], alertSheet: {open: false}}};
  const dispatch = jest.fn();
  const canOpen = () => (canAddWatchlistCoin() as any)(dispatch, () => state);
  expect(canOpen()).toBe(false);
  expect(dispatch).not.toHaveBeenCalled();
  state.WATCHLIST.alertSheet = undefined;
  expect(canOpen()).toBe(true);
});
it('ignores a Save callback from a replaced or dismissed sheet', async () => {
  const h = create();
  Object.assign(h.state.WATCHLIST.alertSheet, {nonce: 43});
  await h.dispatch(saveAlertFromUi(coin, 10, 'PriceChart', 42));
  h.state.WATCHLIST.alertSheet.open = false;
  await h.dispatch(saveAlertFromUi(coin, 10, 'PriceChart', 43));
  expect(savePriceAlert).not.toHaveBeenCalled();
  expect(Analytics.track).not.toHaveBeenCalled();
});

it('emits exact edit properties only after a confirmed save, and nothing on failure', async () => {
  const h = create();
  let resolve!: (value: any) => void;
  (savePriceAlert as jest.Mock).mockReturnValue(
    () =>
      new Promise(done => {
        resolve = done;
      }),
  );
  const saving = h.dispatch(saveAlertFromUi(coin, 20, 'PriceChart'));
  expect(Analytics.track).not.toHaveBeenCalled();
  resolve({...existing, thresholdPct: 20});
  await saving;
  expect(Analytics.track).toHaveBeenCalledWith('Price Alert Saved', {
    coin: 'btc',
    threshold_pct: 20,
    is_edit: true,
    previous_threshold_pct: 10,
    context: 'PriceChart',
  });
  jest.clearAllMocks();
  (savePriceAlert as jest.Mock).mockReturnValue(() =>
    Promise.reject(new Error('offline')),
  );
  await expect(
    h.dispatch(saveAlertFromUi(coin, 20, 'PriceChart')),
  ).rejects.toThrow();
  expect(Analytics.track).not.toHaveBeenCalled();
});
it('records removal with its alert and one-based reorder positions', async () => {
  const h = create();
  await h.dispatch(removeCoinFromUi(coin, 'HomeRoot'));
  expect(Analytics.track).toHaveBeenCalledWith('Watchlist Asset Removed', {
    coin: 'btc',
    context: 'HomeRoot',
    had_alert: true,
  });
  expect(Analytics.track).toHaveBeenCalledWith('Price Alert Turned Off', {
    coin: 'btc',
    threshold_pct: 10,
    method: 'removed_from_watchlist',
    context: 'HomeRoot',
  });
  h.dispatch(reorderFromUi('btc', 1));
  expect(Analytics.track).toHaveBeenCalledWith('Watchlist Reordered', {
    coin: 'btc',
    from_position: 8,
    to_position: 2,
    moved_into_top_5: true,
  });
  h.dispatch(skipPriceAlert(coin));
  expect(Analytics.track).toHaveBeenCalledWith('Price Alert Skipped', {
    coin: 'btc',
  });
});

it('uses the token symbol returned by BWS in saved alert analytics', async () => {
  const h = create();
  const token = {
    ...coin,
    id: 'token:eth:0xabc',
    symbol: 'IETHV2',
    selector: {chain: 'eth', tokenAddress: '0xabc'},
  };
  (savePriceAlert as jest.Mock).mockReturnValue(async () => ({
    ...token.selector,
    thresholdPct: 10,
    symbol: 'IETH V2',
    code: 'USD',
  }));
  await h.dispatch(saveAlertFromUi(token, 10, 'WalletDetails'));
  expect(Analytics.track).toHaveBeenCalledWith(
    'Price Alert Saved',
    expect.objectContaining({
      coin: 'ieth v2',
      is_edit: false,
      context: 'WalletDetails',
      threshold_pct: 10,
    }),
  );
});

it('uses the configured maximum in both the add guard and the full sheet', () => {
  expect(initialWatchlistState.items).toHaveLength(2);
  const state = {WATCHLIST: {items: [coin]}};
  const dispatch = jest.fn((action: any): any =>
    typeof action === 'function' ? action(dispatch, () => state) : action,
  );
  expect(dispatch(canAddWatchlistCoin())).toBe(true);
  state.WATCHLIST.items.push({...coin, id: 'coin:eth'});
  expect(dispatch(canAddWatchlistCoin())).toBe(false);
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'SHEET',
      payload: expect.objectContaining({
        message: 'You can watch up to 2 coins. Remove one to add another.',
      }),
    }),
  );
  expect(Analytics.track).toHaveBeenCalledWith('Watchlist Limit Reached', {
    context: 'Watchlist',
  });
});

it('queues the highlight on picker selection and never replays it after the alert sheet closes', () => {
  const state: any = {WATCHLIST: {items: [coin]}};
  const dispatch = (action: any): any => {
    if (typeof action === 'function') return action(dispatch, () => state);
    if (action.type === 'WATCHLIST/UPDATE') state.WATCHLIST = action.payload;
    return action;
  };
  dispatch(addCoinFromUi(coin, 'PriceChart'));
  expect(state.WATCHLIST.lastAdded).toBeUndefined();
  dispatch(addCoinFromUi(coin, 'GlobalSelect'));
  expect(state.WATCHLIST.lastAdded?.id).toBe(coin.id);
  state.WATCHLIST.lastAdded = undefined;
  state.WATCHLIST.alertSheet = {
    coin,
    open: false,
    afterAdd: true,
    context: 'Watchlist',
    saved: true,
  };
  dispatch(finishPriceAlert());
  expect(state.WATCHLIST.lastAdded).toBeUndefined();
  expect(state.WATCHLIST.pendingNotificationPrompt).toBe('Watchlist');
});
