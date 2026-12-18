import type {Effect, RootState} from '..';
import type {AppDispatch} from '../../utils/hooks';
import {PriceAlertsApi, identityHex} from '../../api/price-alerts';
import {BASE_PRICE_ALERTS_URL} from '../../constants/config';
import {BrazeWrapper} from '../../lib/Braze';
import type {PriceAlertThreshold} from '../../api/price-alerts/price-alerts.types';
import {getCoinCatalog} from './coin-registry';
import {PriceAlerts} from './price-alerts';
import {addWatchlistItem, moveWatchlistItem} from './watchlist.groups';
import {needsDefaultOrder, updateWatchlist} from './watchlist.reducer';
import {fetchAssetMetadata, orderByMarketCap} from './asset-metadata';
import {selectorKey} from './coins';
import type {WatchlistCoin} from './watchlist.models';

export const priceAlertsContextKey = (
  pub: string | Uint8Array,
  baseUrl = BASE_PRICE_ALERTS_URL,
) => JSON.stringify([identityHex(pub), baseUrl.replace(/\/+$/, '')]);

// One owner per Redux store. Registration writers within it are scoped by
// the signing public key and BWS endpoint, even as the Braze account changes.
const services = new WeakMap<AppDispatch, PriceAlerts>();
export const alertsFor = (dispatch: AppDispatch, getState: () => RootState) => {
  const existing = services.get(dispatch);
  if (existing) return existing;
  const service = new PriceAlerts({
    read: () => getState().WATCHLIST,
    write: state => {
      dispatch(updateWatchlist(state));
    },
    catalog: getCoinCatalog,
    getBrazeDeviceId: () => BrazeWrapper.getDeviceId(),
    api: () => {
      const {APP} = getState();
      return new PriceAlertsApi(
        BASE_PRICE_ALERTS_URL,
        APP.identity[APP.network],
      );
    },
    environment: () => {
      const {APP, WATCHLIST} = getState();
      const identity = APP.identity[APP.network];
      return {
        context:
          APP.appWasInit && identity?.pub && identity?.priv
            ? priceAlertsContextKey(identity.pub)
            : undefined,
        externalUserId: APP.brazeEid,
        pushEnabled: APP.notificationsAccepted && WATCHLIST.permissionAllowed,
        currency: APP.defaultAltCurrency.isoCode,
      };
    },
  });
  services.set(dispatch, service);
  return service;
};

export const seedDefaultWatchlist =
  (): Effect<Promise<void>> => async (dispatch, getState) => {
    if (!needsDefaultOrder(getState().WATCHLIST)) return;
    const assets = await fetchAssetMetadata('native');
    const current = getState().WATCHLIST;
    if (!assets || !needsDefaultOrder(current)) return;
    // Retry an incomplete first snapshot on the next foreground.
    if (
      !current.items.every(item =>
        Number.isFinite(assets[selectorKey(item.selector)]?.marketCapUsd),
      )
    ) {
      return;
    }
    dispatch(
      updateWatchlist({
        ...current,
        items: orderByMarketCap(current.items, assets),
        defaultOrderSet: true,
      }),
    );
  };

export const syncPriceAlerts =
  (): Effect<Promise<void>> => (dispatch, getState) =>
    alertsFor(dispatch, getState).sync();
export const refreshAlertPreferences =
  (): Effect<Promise<void>> => (dispatch, getState) =>
    alertsFor(dispatch, getState).sync('preferences');
export const reconcileWatchlistCatalog = (): Effect => (dispatch, getState) =>
  alertsFor(dispatch, getState).catalogChanged();
export const addWatchlistCoin =
  (coin: WatchlistCoin): Effect<boolean> =>
  (dispatch, getState) => {
    const state = getState().WATCHLIST;
    const items = addWatchlistItem(state, getCoinCatalog(), coin);
    if (!items) return false;
    dispatch(updateWatchlist({...state, items}));
    return true;
  };
export const removeWatchlistCoin =
  (coin: WatchlistCoin): Effect<ReturnType<PriceAlerts['remove']>> =>
  (dispatch, getState) =>
    alertsFor(dispatch, getState).remove(coin);
export const reorderWatchlist =
  (
    id: string,
    to: number,
  ): Effect<
    NonNullable<ReturnType<typeof moveWatchlistItem>>['event'] | undefined
  > =>
  (dispatch, getState) => {
    const state = getState().WATCHLIST;
    const move = moveWatchlistItem(state, id, to);
    if (!move) return;
    dispatch(updateWatchlist({...state, items: move.items}));
    return move.event;
  };
export const savePriceAlert =
  (
    coin: WatchlistCoin,
    threshold: PriceAlertThreshold,
  ): Effect<ReturnType<PriceAlerts['save']>> =>
  (dispatch, getState) =>
    alertsFor(dispatch, getState).save(coin, threshold);
export const turnOffPriceAlert =
  (coin: WatchlistCoin): Effect<ReturnType<PriceAlerts['turnOff']>> =>
  (dispatch, getState) =>
    alertsFor(dispatch, getState).turnOff(coin);
export const setPriceAlertsEnabled =
  (enabled: boolean): Effect<Promise<void>> =>
  (dispatch, getState) =>
    alertsFor(dispatch, getState).setEnabled(enabled);
export const setAlertPermission =
  (allowed: boolean): Effect =>
  (dispatch, getState) => {
    if (getState().WATCHLIST.permissionAllowed !== allowed) {
      dispatch(
        updateWatchlist({...getState().WATCHLIST, permissionAllowed: allowed}),
      );
    }
  };
export const markAlertPermissionPromptShown =
  (): Effect => (dispatch, getState) =>
    dispatch(
      updateWatchlist({...getState().WATCHLIST, permissionPromptShown: true}),
    );
