import type {RootState} from '..';
import {priceAlertsContextKey} from './watchlist.effects';
import {alertsDeliverable} from './coins';

export const selectAlertContext = ({APP, WATCHLIST}: RootState) => {
  const pub = APP.identity[APP.network]?.pub;
  return pub ? WATCHLIST.contexts[priceAlertsContextKey(pub)] : undefined;
};
export const selectAlertsAvailable = (state: RootState) =>
  state.WATCHLIST.request?.status !== 'disabled';
export const selectAlertPreferencesEnabled = ({APP, WATCHLIST}: RootState) =>
  alertsDeliverable(
    WATCHLIST.permissionAllowed === true,
    APP.notificationsAccepted,
    WATCHLIST.priceAlertsEnabled,
  );

export const selectAlertsDeliverable = (state: RootState) => {
  const registration = selectAlertContext(state)?.registration;
  return (
    selectAlertPreferencesEnabled(state) &&
    !!registration?.registered &&
    registration.priceAlertsEnabled &&
    registration.pushEnabled &&
    !!state.APP.brazeEid &&
    registration.externalUserId === state.APP.brazeEid &&
    !!state.WATCHLIST.confirmedDeviceId &&
    state.WATCHLIST.confirmedDeviceId === registration.brazeDeviceId
  );
};
