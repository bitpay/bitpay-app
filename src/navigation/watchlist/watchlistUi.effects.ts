import {priceAlertCoin} from '../../store/watchlist/watchlist.analytics';
import {Analytics} from '../../store/analytics/analytics.effects';
import type {
  PriceAlert,
  PriceAlertThreshold,
} from '../../api/price-alerts/price-alerts.types';
import {t} from 'i18next';
import {WATCHLIST_MAX_ASSETS} from '../../constants/watchlist';
import type {Effect} from '../../store';
import type {
  WatchlistCoin,
  WatchlistState,
} from '../../store/watchlist/watchlist.models';
import {contractLabel} from '../../store/watchlist/coins';
import {getCoinCatalog} from '../../store/watchlist/coin-registry';
import {
  bindAlertSheet,
  reviewSheet,
  sameRule,
} from '../../store/watchlist/alert-form';
import {
  watchedEquivalent,
  selectWatchlistItems,
} from '../../store/watchlist/watchlist.groups';
import {updateWatchlist} from '../../store/watchlist/watchlist.reducer';
import {showBottomNotificationModal} from '../../store/app/app.actions';
import {selectAlertsAvailable} from '../../store/watchlist/watchlist.selectors';
import {selectAlertContext} from '../../store/watchlist/watchlist.selectors';
import {
  addWatchlistCoin,
  syncPriceAlerts,
  removeWatchlistCoin,
  reorderWatchlist,
  savePriceAlert,
  turnOffPriceAlert,
  setPriceAlertsEnabled,
} from '../../store/watchlist/watchlist.effects';

export type AlertScreenContext = NonNullable<
  WatchlistState['alertSheet']
>['context'];

export const showWatchlistFull =
  (context: AlertScreenContext = 'Watchlist'): Effect =>
  dispatch => {
    dispatch(Analytics.track('Watchlist Limit Reached', {context}));
    dispatch(
      showBottomNotificationModal({
        type: 'info',
        title: t('Watchlist is full'),
        message: t(
          'You can watch up to {{limit}} coins. Remove one to add another.',
          {limit: WATCHLIST_MAX_ASSETS},
        ),
        modalLibrary: 'bottom-sheet',
        enableBackdropDismiss: true,
        actions: [{text: t('OK'), primary: true, action: () => {}}],
      }),
    );
  };
export const canAddWatchlistCoin =
  (): Effect<boolean> => (dispatch, getState) => {
    // Do not present a native picker until the previous alert sheet's native
    // dismissal has completed (finishPriceAlert clears it in onModalHide).
    if (getState().WATCHLIST.alertSheet) {
      return false;
    }
    if (selectWatchlistItems(getState()).length >= WATCHLIST_MAX_ASSETS) {
      dispatch(showWatchlistFull());
      return false;
    }
    return true;
  };
const assetName = (coin: WatchlistCoin) => {
  const label = contractLabel(coin);
  return label ? coin.name + ' (' + label + ')' : coin.name;
};

export const showWatchedEquivalent =
  (coin: WatchlistCoin): Effect =>
  (dispatch, getState) => {
    const existing = watchedEquivalent(
      getState().WATCHLIST.items,
      getCoinCatalog(),
      coin,
    );
    if (existing)
      dispatch(
        showBottomNotificationModal({
          type: 'info',
          title: t('On Watchlist'),
          message: assetName(existing),
          modalLibrary: 'bottom-sheet',
          enableBackdropDismiss: true,
          actions: [{text: t('OK'), primary: true, action: () => {}}],
        }),
      );
  };

export const addCoinFromUi =
  (
    coin: WatchlistCoin,
    context: 'GlobalSelect' | 'PriceChart' | 'WalletDetails',
  ): Effect<boolean> =>
  (dispatch, getState) => {
    try {
      const added = dispatch(addWatchlistCoin(coin));
      if (added) {
        if (context === 'GlobalSelect') {
          dispatch(
            updateWatchlist({
              ...getState().WATCHLIST,
              lastAdded: {id: coin.id, nonce: Date.now()},
            }),
          );
        }
        dispatch(
          Analytics.track('Watchlist Asset Added', {
            coin: coin.symbol.toLowerCase(),
            context,
            watchlist_count: selectWatchlistItems(getState()).length,
          }),
        );
      }
      return added;
    } catch (error) {
      if ((error as {code?: string}).code === 'WATCHLIST_DUPLICATE')
        dispatch(showWatchedEquivalent(coin));
      else
        dispatch(
          showWatchlistFull(context === 'GlobalSelect' ? 'Watchlist' : context),
        );
      return false;
    }
  };
export const confirmRemoveWatchlistCoin =
  (coin: WatchlistCoin, context: 'PriceChart' | 'WalletDetails'): Effect =>
  (dispatch, getState) => {
    const state = getState();
    const expected = selectAlertContext(state)?.alerts[coin.id]?.alert;
    dispatch(
      showBottomNotificationModal({
        type: 'warning',
        title: t('Remove from watchlist?'),
        message: expected
          ? t('{{coin}} and its price alert will be removed.', {
              coin: assetName(coin),
            })
          : t('{{coin}} will be removed from your watchlist.', {
              coin: assetName(coin),
            }),
        modalLibrary: 'bottom-sheet',
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('Remove'),
            primary: true,
            action: () => {
              const current = getState();
              if (
                current.WATCHLIST.activeContext !==
                  state.WATCHLIST.activeContext ||
                !sameRule(
                  expected,
                  selectAlertContext(current)?.alerts[coin.id]?.alert,
                )
              )
                return;
              return dispatch(removeCoinFromUi(coin, context));
            },
          },
          {text: t('Cancel'), action: () => {}},
        ],
      }),
    );
  };
export const showPriceAlertError = (): Effect => (dispatch, getState) =>
  dispatch(
    showBottomNotificationModal({
      type: 'error',
      title: t('Something went wrong'),
      message: t('Unable to update price alerts. Please try again.'),
      modalLibrary: 'bottom-sheet',
      enableBackdropDismiss: true,
      actions:
        getState().WATCHLIST.request?.status === 'error'
          ? [
              {
                text: t('Retry'),
                primary: true,
                action: () => dispatch(syncPriceAlerts()),
              },
              {text: t('Cancel'), action: () => {}},
            ]
          : [{text: t('OK'), primary: true, action: () => {}}],
    }),
  );

export const openPriceAlert =
  (
    coin: WatchlistCoin,
    context: AlertScreenContext,
    afterAdd = false,
  ): Effect =>
  (dispatch, getState) => {
    const state = getState();
    if (!selectAlertsAvailable(state)) return;
    if (
      afterAdd &&
      (state.WATCHLIST.alertSheet ||
        !state.WATCHLIST.items.some(item => item.id === coin.id))
    )
      return;
    dispatch(
      updateWatchlist({
        ...state.WATCHLIST,
        alertSheet: bindAlertSheet(state.WATCHLIST, coin, context, afterAdd),
      }),
    );
  };
export const closePriceAlert =
  (saved = false, nonce?: number): Effect =>
  (dispatch, getState) => {
    const state = getState().WATCHLIST;
    if (
      state.alertSheet &&
      (nonce === undefined || state.alertSheet.nonce === nonce)
    ) {
      dispatch(
        updateWatchlist({
          ...state,
          alertSheet: {
            ...state.alertSheet,
            open: false,
            saved: state.alertSheet.saved || saved,
          },
        }),
      );
    }
  };
export const finishPriceAlert = (): Effect => (dispatch, getState) => {
  const state = getState().WATCHLIST;
  if (!state.alertSheet || state.alertSheet.open) {
    return;
  }
  const {saved, context} = state.alertSheet;
  dispatch(
    updateWatchlist({
      ...state,
      alertSheet: undefined,
      ...(saved ? {pendingNotificationPrompt: context} : {}),
    }),
  );
};

export const consumeWatchlistAddition =
  (): Effect<WatchlistCoin | undefined> => (dispatch, getState) => {
    const state = getState().WATCHLIST;
    const addition = state.lastAdded;
    if (!addition) return;
    dispatch(updateWatchlist({...state, lastAdded: undefined}));
    return state.items.find(item => item.id === addition.id);
  };

export const removeCoinFromUi =
  (
    coin: WatchlistCoin,
    context: 'HomeRoot' | AlertScreenContext,
  ): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    if (!getState().WATCHLIST.items.some(item => item.id === coin.id)) {
      return;
    }
    const identity = getState().WATCHLIST.activeContext;
    const expected = selectAlertContext(getState())?.alerts[coin.id];
    let alert;
    try {
      alert = await dispatch(removeWatchlistCoin(coin));
      if (
        identity !== getState().WATCHLIST.activeContext ||
        (expected && !alert)
      )
        return;
    } catch {
      dispatch(showPriceAlertError());
      return;
    }

    dispatch(
      Analytics.track('Watchlist Asset Removed', {
        coin: coin.symbol.toLowerCase(),
        context,
        had_alert: !!alert,
      }),
    );
    if (alert) {
      dispatch(
        Analytics.track('Price Alert Turned Off', {
          coin: priceAlertCoin(coin, alert.symbol),
          threshold_pct: alert.thresholdPct,
          method: 'removed_from_watchlist',
          context,
        }),
      );
    }
  };
export const reorderFromUi =
  (id: string, to: number): Effect =>
  dispatch => {
    const properties = dispatch(reorderWatchlist(id, to));
    if (properties) {
      dispatch(Analytics.track('Watchlist Reordered', properties));
    }
  };
export const saveAlertFromUi =
  (
    coin: WatchlistCoin,
    threshold: PriceAlertThreshold,
    context: AlertScreenContext,
    nonce?: number,
  ): Effect<Promise<PriceAlert | undefined>> =>
  async (dispatch, getState) => {
    const state = getState();
    const sheet = state.WATCHLIST.alertSheet;
    if (nonce !== undefined && (!sheet?.open || sheet.nonce !== nonce)) return;
    const previous = selectAlertContext(state)?.alerts[coin.id]?.alert;
    const watched = state.WATCHLIST.items.some(item => item.id === coin.id);
    const saved = await dispatch(savePriceAlert(coin, threshold));
    if (saved) {
      if (!watched) {
        dispatch(
          Analytics.track('Watchlist Asset Added', {
            coin: coin.symbol.toLowerCase(),
            context,
            watchlist_count: selectWatchlistItems(getState()).length,
          }),
        );
      }
      dispatch(
        Analytics.track('Price Alert Saved', {
          coin: priceAlertCoin(coin, saved.symbol),
          threshold_pct: saved.thresholdPct,
          is_edit: !!previous,
          ...(previous ? {previous_threshold_pct: previous.thresholdPct} : {}),
          context,
        }),
      );
      if (!getState().WATCHLIST.alertSheet) {
        dispatch(
          updateWatchlist({
            ...getState().WATCHLIST,
            pendingNotificationPrompt: context,
          }),
        );
      }
    }
    return saved;
  };
export const turnOffAlertFromUi =
  (
    coin: WatchlistCoin,
    context: AlertScreenContext,
    nonce: number,
  ): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    const state = getState().WATCHLIST;
    const sheet = state.alertSheet;
    if (
      !sheet?.open ||
      !sheet.isEdit ||
      sheet.saved ||
      sheet.nonce !== nonce ||
      sheet.coin.id !== coin.id ||
      sheet.identity !== state.activeContext
    )
      return false;
    const reviewed = reviewSheet(state);
    if (reviewed !== state) {
      dispatch(updateWatchlist(reviewed));
      return false;
    }
    const alert = await dispatch(turnOffPriceAlert(coin));
    if (alert) {
      dispatch(
        Analytics.track('Price Alert Turned Off', {
          coin: priceAlertCoin(coin, alert.symbol),
          threshold_pct: alert.thresholdPct,
          method: 'turn_off',
          context,
        }),
      );
    }
    return !!alert;
  };
export const skipPriceAlert =
  (coin: WatchlistCoin): Effect =>
  dispatch => {
    dispatch(
      Analytics.track('Price Alert Skipped', {coin: coin.symbol.toLowerCase()}),
    );
    dispatch(closePriceAlert());
  };
export const changePriceAlertsFromUi =
  (enabled: boolean): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    const previous = getState().WATCHLIST.priceAlertsEnabled;
    await dispatch(setPriceAlertsEnabled(enabled));
    if (
      previous !== enabled &&
      getState().WATCHLIST.priceAlertsEnabled === enabled
    ) {
      dispatch(Analytics.track('Price Alerts Setting Changed', {enabled}));
    }
  };
