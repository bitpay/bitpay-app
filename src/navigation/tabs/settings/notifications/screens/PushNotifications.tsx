import React, {useCallback, useLayoutEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {selectNotificationsAccepted} from '../../../../../store/app/app.selectors';
import {View, ScrollView, StyleSheet} from 'react-native';
import {Hr, SettingTitle} from '../../../../../components/styled/Containers';
import ToggleSwitch from '../../../../../components/toggle-switch/ToggleSwitch';
import {SettingsContainer} from '../../SettingsRoot';
import {useAppDispatch, useAppSelector} from '../../../../../utils/hooks';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {AppEffects} from '../../../../../store/app';
import {
  showNotificationsDisabled,
  type PermissionPromptResult,
} from '../notificationPermission';
import {permissionPromptResult} from '../../../../watchlist/notificationPrompts.effects';
import {
  selectAlertsAvailable,
  selectAlertContext,
} from '../../../../../store/watchlist/watchlist.selectors';
import {
  showPriceAlertError,
  changePriceAlertsFromUi,
} from '../../../../watchlist/watchlistUi.effects';

const styles = StyleSheet.create({
  settingsComponent: {
    flex: 1,
    marginTop: 10,
  },
  settingRow: {
    flexGrow: 1,
    justifyContent: 'center',
    flexDirection: 'column',
    paddingVertical: 8,
  },
  settingRowContainer: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 58,
    paddingHorizontal: 15,
  },
  settingRowContent: {
    flex: 1,
  },
  settingTitle: {
    flexGrow: 0,
  },
});

const SettingsComponent = ({
  style,
  ...rest
}: React.ComponentProps<typeof ScrollView>) => (
  <ScrollView style={[styles.settingsComponent, style]} {...rest} />
);

const SettingRow = ({style, ...rest}: React.ComponentProps<typeof View>) => (
  <View style={[styles.settingRow, style]} {...rest} />
);

const SettingRowContainer = ({
  style,
  ...rest
}: React.ComponentProps<typeof TouchableOpacity>) => (
  <TouchableOpacity style={[styles.settingRowContainer, style]} {...rest} />
);

const PushNotifications = () => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const notificationsAccepted = useAppSelector(selectNotificationsAccepted);
  const [pendingPreference, setPendingPreference] = useState<boolean | null>(
    null,
  );
  const isUpdatingRef = useRef(false);
  const pushAttempt = useRef(0);
  // A trip to OS Settings can outlive both the toggle and this screen.
  useLayoutEffect(() => {
    return () => {
      pushAttempt.current += 1;
    };
  }, [notificationsAccepted]);
  const pushNotifications = pendingPreference ?? notificationsAccepted;

  const priceAlertsEnabled = useAppSelector(
    state => state.WATCHLIST.priceAlertsEnabled,
  );
  const alertsAvailable = useAppSelector(selectAlertsAvailable);
  const [updatingAlerts, setUpdatingAlerts] = useState(false);
  const status = useAppSelector(state => state.WATCHLIST.request?.status);
  const registered = useAppSelector(
    state => selectAlertContext(state)?.registration?.registered,
  );
  const alertsDisabled =
    !pushNotifications ||
    updatingAlerts ||
    (!registered && (status === 'loading' || status === 'saving'));
  const alertBusy = useRef(false);
  const reportPermission = useCallback(
    (result: PermissionPromptResult) => {
      dispatch(permissionPromptResult(result, 'PushNotifications'));
    },
    [dispatch],
  );
  const changeAlerts = async () => {
    if (alertBusy.current || alertsDisabled) {
      return;
    }
    alertBusy.current = true;
    setUpdatingAlerts(true);
    try {
      await dispatch(changePriceAlertsFromUi(!priceAlertsEnabled));
    } catch {
      dispatch(showPriceAlertError());
    } finally {
      alertBusy.current = false;
      setUpdatingAlerts(false);
    }
  };

  const onPress = useCallback(async () => {
    if (isUpdatingRef.current) {
      return;
    }

    const attempt = ++pushAttempt.current;
    const nextPreference = !pushNotifications;
    isUpdatingRef.current = true;
    setPendingPreference(nextPreference);

    try {
      const systemEnabled = nextPreference
        ? await AppEffects.checkNotificationsPermissions()
        : true;
      if (attempt !== pushAttempt.current) return;
      const permissionGranted =
        systemEnabled ||
        (nextPreference
          ? await dispatch(AppEffects.requestNotificationsPermissions())
          : true);

      if (attempt !== pushAttempt.current) return;
      if (permissionGranted) {
        if (!systemEnabled) reportPermission('allowed');
        dispatch(AppEffects.setNotifications(nextPreference));
      } else {
        showNotificationsDisabled(result => {
          if (attempt !== pushAttempt.current) return;
          reportPermission(result);
          if (result === 'allowed') dispatch(AppEffects.setNotifications(true));
        });
      }
    } finally {
      isUpdatingRef.current = false;
      setPendingPreference(null);
    }
  }, [dispatch, reportPermission, pushNotifications]);

  return (
    <SettingsContainer>
      <SettingsComponent>
        <View>
          <SettingRowContainer
            disabled={pendingPreference !== null}
            onPress={onPress}>
            <SettingRow style={styles.settingRowContent}>
              <SettingTitle style={styles.settingTitle}>
                {t('Push Notifications')}
              </SettingTitle>
            </SettingRow>
            <ToggleSwitch onChange={onPress} isEnabled={pushNotifications} />
          </SettingRowContainer>
          <Hr />
          {alertsAvailable ? (
            <>
              <SettingRowContainer
                accessibilityRole="switch"
                accessibilityState={{
                  checked: pushNotifications && priceAlertsEnabled,
                  disabled: alertsDisabled,
                }}
                accessibilityLabel={t('Price Alerts')}
                disabled={alertsDisabled}
                onPress={changeAlerts}>
                <SettingRow style={styles.settingRowContent}>
                  <SettingTitle style={styles.settingTitle}>
                    {t('Price Alerts')}
                  </SettingTitle>
                </SettingRow>
                <ToggleSwitch
                  onChange={changeAlerts}
                  isEnabled={pushNotifications && priceAlertsEnabled}
                  isDisabled={alertsDisabled}
                />
              </SettingRowContainer>
              <Hr />
            </>
          ) : null}
        </View>
      </SettingsComponent>
    </SettingsContainer>
  );
};

export default React.memo(PushNotifications);
