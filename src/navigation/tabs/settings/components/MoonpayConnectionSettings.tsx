import React, {useState, useSyncExternalStore} from 'react';
import {ActivityIndicator} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {useTranslation} from 'react-i18next';
import {SettingsComponent} from '../SettingsRoot';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import {
  clearMoonpayEmbeddedCredentials,
  getMoonpayEmbeddedAnonymousCredentials,
  getMoonpayEmbeddedStatus,
  isMoonpayEmbeddedCredentialsValid,
  MoonpayEmbeddedCheckStatus,
  requestMoonpayEmbeddedRecheck,
  setMoonpayEmbeddedAnonymousCredentials,
  setMoonpayEmbeddedCredentials,
  setMoonpayEmbeddedStatus,
  subscribeMoonpayEmbeddedStatus,
  waitForMoonpayEmbeddedCheck,
} from '../../../../store/buy-crypto/buy-crypto.effects';
import {
  dismissBottomNotificationModal,
  showBottomNotificationModal,
} from '../../../../store/app/app.actions';
import {White} from '../../../../styles/colors';
import {MoonPayResetFrame} from '../../../services/components/MoonPayResetFrame';
import {MoonpayClientCredentials} from '../../../services/utils/moonpayFrameCrypto';
import {useTheme} from '../../../../contexts';
import haptic from '../../../../components/haptic-feedback/haptic';
import {SettingsScreens} from '../SettingsGroup';
import {
  AccountCard,
  AccountEmail,
  AccountInfo,
  AccountName,
  ConnectButton,
  ConnectButtonText,
  Container,
  NotConnectedText,
  UnlinkButton,
  UnlinkText,
} from './ConnectionSettingsComponents';

const MOONPAY_EMBEDDED_CHECK_WAIT_MS = 12 * 1000;

const MoonpayConnectionSettings = () => {
  const {t} = useTranslation();
  const navigation = useNavigation();
  const theme = useTheme();
  const dispatch = useAppDispatch();

  const network = useAppSelector(({APP}) => APP.network);
  const user = useAppSelector(({BITPAY_ID}) => BITPAY_ID.user[network]);
  const anonymousEid = useAppSelector(({APP}) => APP.brazeEid);

  const [runReset, setRunReset] = useState(false);
  const [unlinked, setUnlinked] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);

  const moonpayEmbeddedStatus = useSyncExternalStore(
    subscribeMoonpayEmbeddedStatus,
    getMoonpayEmbeddedStatus,
  );

  // Read connection status from module cache
  const isConnected = !unlinked && isMoonpayEmbeddedCredentialsValid();
  const termsAcceptanceRequired =
    moonpayEmbeddedStatus === 'termsAcceptanceRequired';
  const displayName =
    [user?.givenName, user?.familyName].filter(Boolean).join(' ') ||
    user?.email ||
    '';

  const handleUnlink = () => {
    haptic('impactLight');
    setRunReset(true);
  };

  const showConnectUnavailable = (
    status: MoonpayEmbeddedCheckStatus | undefined,
  ) => {
    const termsRequired = status === 'termsAcceptanceRequired';
    dispatch(
      showBottomNotificationModal({
        type: 'warning',
        title: termsRequired ? t('Terms of Use') : t('Connect MoonPay Account'),
        message: termsRequired
          ? t(
              'MoonPay needs you to accept its updated Terms of Use before your account can be connected in the app. You can still buy with MoonPay through its standard checkout in the app.',
            )
          : t(
              'Our partner Moonpay is not currently available. Please try again later.',
            ),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('OK'),
            action: () => dispatch(dismissBottomNotificationModal()),
            primary: true,
          },
        ],
      }),
    );
  };

  const handleConnect = async () => {
    haptic('impactLight');
    if (checkingConnection) {
      return;
    }
    let anonymousCreds = getMoonpayEmbeddedAnonymousCredentials();
    if (!anonymousCreds) {
      setCheckingConnection(true);
      const status = await waitForMoonpayEmbeddedCheck(
        MOONPAY_EMBEDDED_CHECK_WAIT_MS,
      );
      setCheckingConnection(false);
      if (!navigation.isFocused()) {
        return;
      }
      if (status === 'active' && isMoonpayEmbeddedCredentialsValid()) {
        setUnlinked(false);
        return;
      }
      anonymousCreds = getMoonpayEmbeddedAnonymousCredentials();
      if (!anonymousCreds) {
        showConnectUnavailable(status);
        return;
      }
    }
    (navigation as any).navigate('MoonpayBuyEmbeddedOnboarding', {
      user,
      anonymousCredentials: anonymousCreds,
      onConnectAccount: (newCredentials: MoonpayClientCredentials) => {
        setMoonpayEmbeddedCredentials(newCredentials);
        setMoonpayEmbeddedStatus('active');
        setUnlinked(false);
        navigation.goBack();
      },
      onSkipConnection: () => {
        navigation.reset({
          index: 1,
          routes: [
            {
              name: 'Tabs',
              params: {screen: 'Settings'},
            },
            {
              name: SettingsScreens.SETTINGS_DETAILS,
              params: {
                initialRoute: 'Connections',
              },
            },
          ],
        });
      },
    });
  };

  return (
    <SettingsComponent>
      <Container>
        {isConnected ? (
          <AccountCard>
            <AccountInfo>
              {!displayName && !user?.email && anonymousEid ? (
                <>
                  <AccountName>{t('User ID')}</AccountName>
                  <AccountEmail>{anonymousEid}</AccountEmail>
                </>
              ) : null}
              {!!displayName && <AccountName>{displayName}</AccountName>}
              {!!user?.email && <AccountEmail>{user.email}</AccountEmail>}
            </AccountInfo>
            <UnlinkButton onPress={handleUnlink} disabled={runReset}>
              <UnlinkText>{t('Unlink Account')}</UnlinkText>
            </UnlinkButton>
          </AccountCard>
        ) : termsAcceptanceRequired ? (
          <NotConnectedText>
            {t(
              'MoonPay needs you to accept its updated Terms of Use before your account can be connected in the app. You can still buy with MoonPay through its standard checkout in the app.',
            )}
          </NotConnectedText>
        ) : (
          <>
            <NotConnectedText>
              {t(
                'Connect your MoonPay account to use your saved payment methods and verified identity.',
              )}
            </NotConnectedText>
            <ConnectButton
              onPress={handleConnect}
              disabled={checkingConnection}>
              {checkingConnection ? (
                <ActivityIndicator color={White} />
              ) : (
                <ConnectButtonText>
                  {t('Connect MoonPay Account')}
                </ConnectButtonText>
              )}
            </ConnectButton>
          </>
        )}
      </Container>

      {/* Headless reset frame — runs when user taps "Unlink Account" */}
      {runReset && (
        <MoonPayResetFrame
          theme={theme.dark ? 'dark' : 'light'}
          onComplete={() => {
            clearMoonpayEmbeddedCredentials();
            setMoonpayEmbeddedAnonymousCredentials(undefined);
            setMoonpayEmbeddedStatus(undefined);
            setRunReset(false);
            setUnlinked(true);
            // Ask MoonpayEmbeddedCredentialManager to run a new check so
            // anonymous credentials are ready if the user wants to reconnect.
            requestMoonpayEmbeddedRecheck();

            // if (user?.eid) {
            //   try {
            //     await moonpayRevokeActiveSession({
            //       env: moonpayEnv,
            //       externalCustomerId: user.eid,
            //     });
            //   } catch (err) {
            //     logger.debug(
            //       `Moonpay could not revoke active connection. ${
            //         err instanceof Error ? err.message : JSON.stringify(err)
            //       }`,
            //     );
            //   }
            // }
            navigation.goBack();
          }}
          onError={() => {
            // Even if reset fails, clear credentials so the UI reflects unlinked state.
            clearMoonpayEmbeddedCredentials();
            setMoonpayEmbeddedAnonymousCredentials(undefined);
            setMoonpayEmbeddedStatus(undefined);
            setRunReset(false);
            setUnlinked(true);
            requestMoonpayEmbeddedRecheck();
          }}
        />
      )}
    </SettingsComponent>
  );
};

export default MoonpayConnectionSettings;
