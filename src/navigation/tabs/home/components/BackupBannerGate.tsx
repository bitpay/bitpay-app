import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {useTranslation} from 'react-i18next';
import Banner from '../../../../components/banner/Banner';
import {AppActions, AppEffects} from '../../../../store/app';
import {showBottomNotificationModal} from '../../../../store/app/app.actions';
import {Analytics} from '../../../../store/analytics/analytics.effects';
import {isTSSKey} from '../../../../store/wallet/effects/tss-send/tss-send';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import type {Effect} from '../../../../store';
import {ongoingProcessManager} from '../../../../managers/OngoingProcessManager';
import {isTransactMenuOpen} from '../../../../components/modal/transact-menu/TransactMenu';
import {isModalLayoutSheetOpen} from '../../../../components/modal/base/sheet/SheetModal';
import {KeysToBackUpSheet} from './KeysToBackUpSheet';

export const BACKUP_NUDGE_DELAY_MS = 2500;

const isAnotherSurfaceOpen = (): Effect<boolean> => (_dispatch, getState) => {
  const {
    showBottomNotificationModal: bottomNotificationVisible,
    activeModalId,
    showPinModal,
    showBiometricModal,
    showKycGetVerifiedModal,
    showKeyMigrationFailureModal,
  } = getState().APP;
  return (
    bottomNotificationVisible ||
    !!activeModalId ||
    showPinModal ||
    showBiometricModal ||
    showKycGetVerifiedModal ||
    showKeyMigrationFailureModal ||
    ongoingProcessManager.getState().isVisible ||
    isTransactMenuOpen() ||
    isModalLayoutSheetOpen()
  );
};

const styles = StyleSheet.create({
  banner: {marginHorizontal: 12, marginTop: -10, marginBottom: 10},
});

const BackupBannerGate = ({active}: {active: boolean}) => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const navigation = useNavigation();
  const keys = useAppSelector(({WALLET}) => WALLET.keys);
  const onboardingKeyStatus = useAppSelector(
    ({APP}) => APP.onboardingKeyStatus,
  );
  const notificationsInteractionDone = useAppSelector(
    ({APP}) => APP.notificationsInteractionDone,
  );
  const backupNudgeShown = useAppSelector(({APP}) => APP.backupNudgeShown);
  const askingNotificationsRef = useRef(false);
  const nudgePendingRef = useRef(false);

  const readyKeys = Object.values(keys).filter(key =>
    key.wallets.some(
      wallet => !wallet.pendingTssSession && wallet.isComplete(),
    ),
  );
  const keyReady = onboardingKeyStatus === 'idle' && readyKeys.length > 0;
  const keysToBackUp = readyKeys.filter(
    key =>
      !key.backupComplete &&
      !key.isReadOnly &&
      !isTSSKey(key) &&
      !key.wallets.some(wallet => wallet.pendingTssSession) &&
      (key.properties?.mnemonic || key.properties?.mnemonicEncrypted),
  );
  const keyToBackUpId = keysToBackUp[0]?.id;
  const [choosingKey, setChoosingKey] = useState(false);

  useEffect(() => {
    if (
      !active ||
      !keyReady ||
      notificationsInteractionDone ||
      askingNotificationsRef.current
    ) {
      return;
    }
    askingNotificationsRef.current = true;
    dispatch(AppEffects.requestNotificationsPermissions()).then(accepted => {
      dispatch(AppActions.setNotificationsInteractionDone());
      dispatch(AppEffects.setNotifications(accepted));
      dispatch(
        Analytics.track(
          accepted
            ? 'Clicked Allow Notifications'
            : 'Clicked Deny Notifications',
          {context: 'onboarding'},
        ),
      );
    });
  }, [active, dispatch, keyReady, notificationsInteractionDone]);

  useEffect(() => {
    if (
      !keyReady ||
      !notificationsInteractionDone ||
      backupNudgeShown ||
      !keyToBackUpId
    ) {
      nudgePendingRef.current = false;
      return;
    }
    if (!active) {
      return;
    }
    nudgePendingRef.current = true;
    const timer = setTimeout(() => {
      nudgePendingRef.current = false;
      dispatch(AppActions.setBackupNudgeShown());
      if (dispatch(isAnotherSurfaceOpen())) {
        return;
      }
      dispatch(
        Analytics.track('Viewed Backup Prompt', {context: 'onboarding'}),
      );
      dispatch(
        showBottomNotificationModal({
          type: 'info',
          title: t('Back up your recovery phrase'),
          message: t(
            'If you lose this phone, it’s the only way to get your funds back. It only takes a minute.',
          ),
          enableBackdropDismiss: true,
          actions: [
            {
              text: t('Back Up Now'),
              action: () => {
                dispatch(
                  Analytics.track('Clicked Back Up Now', {
                    context: 'onboarding',
                  }),
                );
                navigation.navigate('BackupOnboarding', {
                  keyId: keyToBackUpId,
                  context: 'home',
                });
              },
              primary: true,
            },
            {
              text: t('Not Now'),
              action: () =>
                dispatch(
                  Analytics.track('Dismissed Backup Prompt', {
                    context: 'onboarding',
                  }),
                ),
            },
          ],
        }),
      );
    }, BACKUP_NUDGE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    active,
    backupNudgeShown,
    dispatch,
    keyReady,
    keyToBackUpId,
    navigation,
    notificationsInteractionDone,
    t,
  ]);

  useEffect(() => {
    if (!active && nudgePendingRef.current) {
      nudgePendingRef.current = false;
      dispatch(AppActions.setBackupNudgeShown());
    }
  }, [active, dispatch]);

  if (!keyReady || !backupNudgeShown || !keyToBackUpId) {
    return null;
  }

  const openBackup = (keyId: string) =>
    navigation.navigate('BackupOnboarding', {keyId, context: 'home'});

  return (
    <View style={styles.banner}>
      <Banner
        type={'info'}
        title={t('Back up your recovery phrase')}
        description={
          keysToBackUp.length > 1
            ? t(
                'Some of your keys aren’t backed up yet. Back them up before you buy, send or receive with them.',
              )
            : t(
                'Back up the recovery phrase for {{keyName}} before you buy, send or receive with it. It only takes a few seconds.',
                {keyName: keysToBackUp[0].keyName},
              )
        }
        link={{
          text: t('Back Up Now'),
          onPress: () => {
            dispatch(
              Analytics.track('Clicked Back Up Now', {context: 'banner'}),
            );
            if (keysToBackUp.length > 1) {
              setChoosingKey(true);
              return;
            }
            openBackup(keyToBackUpId);
          },
        }}
      />
      <KeysToBackUpSheet
        isVisible={choosingKey}
        keys={keysToBackUp}
        onClose={() => setChoosingKey(false)}
        onSelectKey={key => openBackup(key.id)}
      />
    </View>
  );
};

export default React.memo(BackupBannerGate);
