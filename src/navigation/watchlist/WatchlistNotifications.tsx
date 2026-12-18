import React, {useEffect, useState} from 'react';
import {View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {useTranslation} from 'react-i18next';
import Banner from '../../components/banner/Banner';
import {useAppDispatch, useAppSelector} from '../../utils/hooks';
import {
  selectAlertContext,
  selectAlertsAvailable,
  selectAlertPreferencesEnabled,
  selectAlertsDeliverable,
} from '../../store/watchlist/watchlist.selectors';
import {refreshAlertPreferences} from '../../store/watchlist/watchlist.effects';
import {
  consumeAlertNotificationPrompt,
  fixAlertNotifications,
} from './notificationPrompts.effects';

export const WatchlistNotificationsBanner = () => {
  const {t} = useTranslation();
  const navigation = useNavigation<any>();
  const dispatch = useAppDispatch();
  const [retrying, setRetrying] = useState(false);
  const status = useAppSelector(state => {
    const context = selectAlertContext(state);
    if (
      !context ||
      state.WATCHLIST.permissionAllowed === undefined ||
      !selectAlertsAvailable(state) ||
      (!Object.keys(context.alerts).length && !context.unresolved?.length)
    )
      return;
    if (!selectAlertPreferencesEnabled(state)) return 'off';
    if (!selectAlertsDeliverable(state)) return 'pending';
  });
  if (!status) return null;
  return (
    <View style={{marginHorizontal: 12, marginTop: 8, marginBottom: 12}}>
      {status === 'pending' ? (
        <Banner
          type="info"
          title={t('Price alert delivery pending')}
          description={t(
            'Your alerts are saved. Retry to receive notifications on this device.',
          )}
          link={
            retrying
              ? undefined
              : {
                  text: t('Retry'),
                  onPress: async () => {
                    setRetrying(true);
                    try {
                      await dispatch(refreshAlertPreferences());
                    } finally {
                      setRetrying(false);
                    }
                  },
                }
          }
        />
      ) : (
        <Banner
          type="info"
          title={t('Price alerts are off')}
          description={t(
            'Turn on notifications to get an alert when a coin on your watchlist moves.',
          )}
          link={{
            text: t('Turn On Notifications'),
            onPress: () => {
              void dispatch(
                fixAlertNotifications('Watchlist', false, () =>
                  navigation.navigate('PushNotifications'),
                ),
              );
            },
          }}
        />
      )}
    </View>
  );
};
export const AlertNotificationPrompt = () => {
  const dispatch = useAppDispatch();
  const navigation = useNavigation<any>();
  const context = useAppSelector(
    state => state.WATCHLIST.pendingNotificationPrompt,
  );
  useEffect(() => {
    if (!context) {
      return;
    }
    const pending = dispatch(consumeAlertNotificationPrompt());
    if (pending) {
      void dispatch(
        fixAlertNotifications(pending, true, () =>
          navigation.navigate('PushNotifications'),
        ),
      );
    }
  }, [context, dispatch, navigation]);
  return null;
};
