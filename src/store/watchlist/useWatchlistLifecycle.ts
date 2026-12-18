import {watchlistProperties} from './watchlist.analytics';
import {Analytics} from '../analytics/analytics.effects';
import {selectMixpanelEid} from '../app/app.selectors';
import {APP_ANALYTICS_ENABLED} from '../../constants/config';
import {useEffect} from 'react';
import {AppState} from 'react-native';
import {checkNotifications, RESULTS} from 'react-native-permissions';
import {useStore} from 'react-redux';
import type {RootState} from '..';
import type {AppDispatch} from '../../utils/hooks';
import {loadCoinMarkets, subscribeCoinCatalog} from './coin-registry';
import {
  seedDefaultWatchlist,
  syncPriceAlerts,
  refreshAlertPreferences,
  reconcileWatchlistCatalog,
  setAlertPermission,
  priceAlertsContextKey,
} from './watchlist.effects';

// The root mounts after persistence has restored the local Watchlist.
export const useWatchlistLifecycle = () => {
  const store = useStore<RootState>();
  useEffect(() => {
    const dispatch = store.dispatch as AppDispatch;
    let disposed = false;
    let fingerprint = '';
    let profileState: RootState['WATCHLIST'] | undefined;
    let profileEid: string | undefined;
    const refresh = async () => {
      void dispatch(seedDefaultWatchlist());
      const previous = store.getState().WATCHLIST.permissionAllowed;
      try {
        const {status} = await checkNotifications();
        if (disposed) {
          return;
        }
        dispatch(
          setAlertPermission(
            status === RESULTS.GRANTED || status === RESULTS.LIMITED,
          ),
        );
      } catch {
        if (
          !disposed &&
          store.getState().WATCHLIST.permissionAllowed === undefined
        ) {
          dispatch(setAlertPermission(false));
        }
      }
      if (!disposed) {
        // An unchanged permission won't fire the subscription. Recheck the
        // native device ID even when the full list sync is throttled.
        if (previous === store.getState().WATCHLIST.permissionAllowed) {
          dispatch(refreshAlertPreferences());
        }
      }
    };
    const changed = () => {
      const state = store.getState();
      const {APP, WATCHLIST} = state;
      const pub = APP.identity[APP.network]?.pub;
      const context = pub ? priceAlertsContextKey(pub) : '';
      const next = JSON.stringify([
        APP.appWasInit,
        !!APP.identity[APP.network]?.priv,
        context,
        APP.brazeEid,
        APP.notificationsAccepted,
        WATCHLIST.permissionAllowed,
        APP.defaultAltCurrency.isoCode,
      ]);
      const eid =
        APP_ANALYTICS_ENABLED && APP.appWasInit && context
          ? selectMixpanelEid(state)
          : undefined;
      if (
        eid !== profileEid ||
        (eid && (WATCHLIST !== profileState || next !== fingerprint))
      ) {
        profileEid = eid;
        profileState = WATCHLIST;
        Analytics.watchlistProfile(
          eid,
          eid ? watchlistProperties(WATCHLIST, context) : undefined,
        );
      }
      if (next === fingerprint) {
        return;
      }
      fingerprint = next;
      // Invalidate a previous signing identity immediately, even on a rapid switch back.
      if (
        WATCHLIST.request?.key !== context ||
        WATCHLIST.request?.user !== APP.brazeEid
      ) {
        void dispatch(syncPriceAlerts());
        return;
      }
      // Let an explicit toggle in the same event take precedence over a passive refresh.
      void Promise.resolve().then(() => {
        if (!disposed && next === fingerprint)
          dispatch(refreshAlertPreferences());
      });
    };
    const unsubscribe = store.subscribe(changed);
    const unsubscribeCoins = subscribeCoinCatalog(() =>
      dispatch(reconcileWatchlistCatalog()),
    );
    // Yield before reading the full MMKV snapshot during startup.
    const preload = setTimeout(() => {
      void loadCoinMarkets();
    }, 0);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void loadCoinMarkets();
        void refresh();
      }
    });
    changed();
    void refresh();
    return () => {
      disposed = true;
      clearTimeout(preload);
      unsubscribe();
      unsubscribeCoins();
      subscription.remove();
    };
  }, [store]);
};
