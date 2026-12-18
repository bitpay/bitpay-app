import {
  NavigationContainer,
  NavigationState,
  NavigatorScreenParams,
  useNavigation,
} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {debounce} from './utils/debounce';
import Braze from '@braze/react-native-sdk';
import React, {useEffect, useMemo, useRef} from 'react';
import {useWatchlistLifecycle} from './store/watchlist/useWatchlistLifecycle';
import {useStore} from 'react-redux';
import {
  Appearance,
  AppState,
  AppStateStatus,
  DeviceEventEmitter,
  Linking,
  NativeEventEmitter,
  NativeModules,
  View,
} from 'react-native';
import 'react-native-gesture-handler';
import {SafeAreaView} from 'react-native-safe-area-context';
import BottomNotificationModal from './components/modal/bottom-notification/BottomNotification';
import OnGoingProcessModal from './components/modal/ongoing-process/OngoingProcess';
import CloudflareChallengeModal from './components/modal/cloudflare-challenge/CloudflareChallenge';
import FocusGatedReduxScreen from './components/focus-gated-redux-screen/FocusGatedReduxScreen';
import {DeviceEmitterEvents} from './constants/device-emitter-events';
import {baseNavigatorOptions} from './constants/NavigationOptions';
import {LOCK_AUTHORIZED_TIME} from './constants/Lock';
import BiometricModal from './components/modal/biometric/BiometricModal';
import ArchaxBanner from './components/archax/archax-banner';
import {AppEffects, AppActions} from './store/app';
import type {RootState} from './store';
import {BitPayDarkTheme, BitPayLightTheme} from './themes/bitpay';
import {LogActions} from './store/log';
import {
  useAppDispatch,
  useAppSelector,
  useDeeplinks,
  useUrlEventHandler,
} from './utils/hooks';
import i18n from 'i18next';
import {useTranslation} from 'react-i18next';

import BitpayIdGroup, {
  BitpayIdGroupParamList,
} from './navigation/bitpay-id/BitpayIdGroup';
import OnboardingGroup, {
  OnboardingGroupParamList,
  OnboardingScreens,
} from './navigation/onboarding/OnboardingGroup';
import TabsStack, {
  TabsScreens,
  TabsStackParamList,
} from './navigation/tabs/TabsStack';
import WalletGroup, {
  WalletGroupParamList,
  WalletScreens,
} from './navigation/wallet/WalletGroup';
import ScanGroup, {ScanGroupParamList} from './navigation/scan/ScanGroup';
import GeneralSettingsGroup, {
  GeneralSettingsGroupParamList,
} from './navigation/tabs/settings/general/GeneralGroup';
import ContactsGroup, {
  ContactsGroupParamList,
} from './navigation/tabs/contacts/ContactsGroup';
import ExternalServicesSettingsGroup, {
  ExternalServicesSettingsGroupParamList,
} from './navigation/tabs/settings/external-services/ExternalServicesGroup';
import AboutGroup, {
  AboutGroupParamList,
} from './navigation/tabs/settings/about/AboutGroup';
import SecurityGroup, {
  SecurityGroupParamList,
} from './navigation/tabs/settings/security/SecurityGroup';
import AuthGroup, {
  AuthGroupParamList,
  AuthScreens,
} from './navigation/auth/AuthGroup';
import ExternalServicesGroup, {
  ExternalServicesGroupParamList,
} from './navigation/services/ExternalServicesGroup';
import SwapCryptoGroup, {
  SwapCryptoGroupParamList,
} from './navigation/services/swap-crypto/SwapCryptoGroup';
import WalletConnectGroup, {
  WalletConnectGroupParamList,
} from './navigation/wallet-connect/WalletConnectGroup';
import GiftCardGroup, {
  GiftCardGroupParamList,
} from './navigation/tabs/shop/gift-card/GiftCardGroup';
import ChainSelectorModal from './components/modal/chain-selector/ChainSelector';
import DecryptEnterPasswordModal from './navigation/wallet/components/DecryptEnterPasswordModal';
import MerchantGroup, {
  MerchantGroupParamList,
} from './navigation/tabs/shop/merchant/MerchantGroup';
import PinModal from './components/modal/pin/PinModal';
import {APP_ANALYTICS_ENABLED} from './constants/config';
import {BlurContainer} from './components/blur/Blur';
import DebugScreen, {
  DebugScreenParamList,
  DebugScreens,
} from './navigation/Debug';
import {
  createWalletsForAccounts,
  fixWalletAddresses,
  getEvmGasWallets,
  sleep,
} from './utils/helper-methods';
import {Analytics} from './store/analytics/analytics.effects';
import {
  checkNotificationsPermissions,
  handleBwsEvent,
  shortcutListener,
} from './store/app/app.effects';
import NotificationsSettingsGroup, {
  NotificationsSettingsGroupParamsList,
} from './navigation/tabs/settings/notifications/NotificationsGroup';
import QuickActions, {ShortcutItem} from 'react-native-quick-actions';
import ZenLedgerGroup, {
  ZenLedgerGroupParamsList,
} from './navigation/zenledger/ZenLedgerGroup';
import NetworkFeePolicySettingsGroup, {
  NetworkFeePolicySettingsGroupParamsList,
} from './navigation/tabs/settings/NetworkFeePolicy/NetworkFeePolicyGroup';
import BillGroup, {
  BillGroupParamList,
} from './navigation/tabs/shop/bill/BillGroup';
import InAppNotification from './components/modal/in-app-notification/InAppNotification';
import RNBootSplash from 'react-native-bootsplash';
import {
  mark as perfMark,
  flushStartup as perfFlushStartup,
  scheduleLoadProfile as perfScheduleLoadProfile,
  onNavigationStateChange as perfOnNavigationStateChange,
  startNavigationReporting as perfStartNavigationReporting,
} from './perf/PerfMonitor';
import {reportFullyDrawn} from './perf/fullyDrawn';
import {markFirstScreenShown} from './utils/startupSignals';
import {isPasswordAutofillWindowOpen} from './utils/passwordAutofillWindow';
import {showBlur} from './store/app/app.actions';
import SettingsGroup, {
  SettingsGroupParamList,
} from './navigation/tabs/settings/SettingsGroup';
import {WalletConnectStartModal} from './components/modal/wallet-connect/WalletConnectStartModal';
import {KeyMethods} from './store/wallet/wallet.models';
import {
  setAccountEVMCreationMigrationComplete,
  setAccountSVMCreationMigrationComplete,
  setSvmAddressCreationFixComplete,
  successAddWallet,
  successGetReceiveAddress,
} from './store/wallet/wallet.actions';
import {selectSettingsNotificationState} from './store/app/app.selectors';
import {getReduxPerformanceSnapshot} from './store/performanceDiagnostics';
import {logReactProfiler} from './utils/reactPerformanceProfiler';
import {PERF_DEBUG, performanceLog} from './utils/performanceDebug';
import PerformanceProfiler from './components/performance/PerformanceProfiler';
import {HeaderShownContext} from '@react-navigation/elements';
import PaymentSent from './navigation/wallet/components/PaymentSent';
import {TopToast} from './components/backup/TopToast';
import AllAssets from './navigation/tabs/home/screens/AllAssets';
import Allocation from './navigation/tabs/home/screens/Allocation';
import WatchlistScreen from './navigation/watchlist/WatchlistScreen';
import SelectWatchlistCrypto from './navigation/watchlist/SelectCrypto';
import PriceAlertSheet from './navigation/watchlist/PriceAlertSheet';
import {AlertNotificationPrompt} from './navigation/watchlist/WatchlistNotifications';
import {
  getBaseEVMAccountCreationCoinsAndTokens,
  getBaseSVMAccountCreationCoinsAndTokens,
} from './constants/currencies';
import {BwcProvider} from './lib/bwc';
import {isNarrowHeight} from './components/styled/Containers';
import {useOngoingProcess} from './contexts';
import {Keys} from './store/wallet/wallet.reducer';
import {logManager} from './managers/LogManager';
import {isBwcPayProVerificationFailureLog} from './store/wallet/effects/paypro/paypro';
import * as Sentry from '@sentry/react-native';
import {navigationRef} from './navigation/NavigationService';
import {
  runPortfolioPopulateOnAppLaunch,
  runPostUnlockStartupWork,
} from './Root.helpers';
import {maybePopulatePortfolioOnAppLaunch} from './store/portfolio';
import {MoonpayEmbeddedCredentialManager} from './navigation/services/components/MoonpayEmbeddedCredentialManager';
import {isUnitedKingdomCountry} from './store/location/location.effects';

const BWC = BwcProvider.getInstance();
const Logger = BWC.getLogger();

const {Timer, SilentPushEvent, InAppMessageModule} = NativeModules;

// ROOT NAVIGATION CONFIG
export type RootStackParamList = {
  StartupGate: undefined;
  Watchlist: undefined;
  WatchlistSelectCrypto: undefined;
  Tabs: NavigatorScreenParams<TabsStackParamList>;
  AllAssets: {keyId?: string} | undefined;
  Allocation:
    | {
        keyId?: string;
        accountAddress?: string;
      }
    | undefined;
} & DebugScreenParamList &
  MerchantGroupParamList &
  BitpayIdGroupParamList &
  ScanGroupParamList &
  ExternalServicesGroupParamList &
  SwapCryptoGroupParamList &
  OnboardingGroupParamList &
  AuthGroupParamList &
  GiftCardGroupParamList &
  AboutGroupParamList &
  NetworkFeePolicySettingsGroupParamsList &
  NotificationsSettingsGroupParamsList &
  ExternalServicesSettingsGroupParamList &
  ContactsGroupParamList &
  GeneralSettingsGroupParamList &
  WalletConnectGroupParamList &
  BillGroupParamList &
  WalletGroupParamList &
  ZenLedgerGroupParamsList &
  SettingsGroupParamList &
  SecurityGroupParamList;

// ROOT NAVIGATION CONFIG
export enum RootStacks {
  TABS = 'Tabs',
}

// ROOT NAVIGATION CONFIG
export type NavScreenParams = NavigatorScreenParams<
  DebugScreenParamList &
    AuthGroupParamList &
    OnboardingGroupParamList &
    BitpayIdGroupParamList &
    WalletGroupParamList &
    GiftCardGroupParamList &
    MerchantGroupParamList &
    BillGroupParamList &
    GeneralSettingsGroupParamList &
    ContactsGroupParamList &
    ExternalServicesSettingsGroupParamList &
    AboutGroupParamList &
    ExternalServicesGroupParamList &
    SwapCryptoGroupParamList &
    ScanGroupParamList &
    WalletConnectGroupParamList &
    NotificationsSettingsGroupParamsList &
    ZenLedgerGroupParamsList &
    NetworkFeePolicySettingsGroupParamsList &
    SettingsGroupParamList &
    SecurityGroupParamList
>;

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}

export type SilentPushEventObj = {
  b_use_webview?: number;
  multisigContractAddress?: string | null;
  ab_uri?: string;
  walletId?: string;
  copayerId?: string;
  aps?: any;
  notification_type?: string;
  ab?: any;
  tokenAddress?: string | null;
  chain?: string;
  coin?: string;
  network?: string;
};

export {navigationRef};
export const navigate = (
  name: keyof RootStackParamList,
  params: NavScreenParams,
) => {
  if (navigationRef.isReady()) {
    navigationRef.navigate(name, params);
  }
};

export const getNavigationTabName = () => {
  const tabNames = [
    TabsScreens.HOME,
    TabsScreens.SHOP,
    TabsScreens.TRANSACT_BUTTON,
    TabsScreens.BILLS,
    TabsScreens.SETTINGS,
  ];
  const navigationState = navigationRef.getState();
  const navigationTabIndex = navigationState?.routes?.[0]?.state?.index;
  if (typeof navigationTabIndex !== 'number') {
    return TabsScreens.HOME;
  }
  return tabNames[navigationTabIndex] || TabsScreens.HOME;
};

export const Root = createNativeStackNavigator<RootStackParamList>();

const focusGatedScreenLayout = ({
  children,
  route,
}: {
  children: React.ReactElement;
  route: {name: string; params?: {_preloadContent?: boolean}};
}) => (
  <FocusGatedReduxScreen
    renderWhenUnfocused={route.params?._preloadContent === true}>
    <PerformanceProfiler
      id={`screen:${route.name}`}
      onRender={logReactProfiler}>
      {children}
    </PerformanceProfiler>
  </FocusGatedReduxScreen>
);

const StartupGate = () => {
  const navigation = useNavigation<any>();
  const onboardingCompleted = useAppSelector(
    ({APP}) => APP.onboardingCompleted,
  );
  const appWasInit = useAppSelector(({APP}) => APP.appWasInit);
  const appColorScheme = useAppSelector(({APP}) => APP.colorScheme);
  const hasRoutedRef = useRef(false);

  const scheme =
    !appColorScheme || appColorScheme === 'unspecified'
      ? Appearance.getColorScheme()
      : appColorScheme;
  const theme = scheme === 'dark' ? BitPayDarkTheme : BitPayLightTheme;

  useEffect(() => {
    if (!appWasInit || hasRoutedRef.current) {
      return;
    }

    hasRoutedRef.current = true;
    perfMark('bp_startup_route');

    navigation.reset({
      index: 0,
      routes: [
        {
          name: onboardingCompleted
            ? RootStacks.TABS
            : OnboardingScreens.ONBOARDING_START,
        },
      ],
    });
  }, [appWasInit, onboardingCompleted, navigation]);

  return <View style={{flex: 1, backgroundColor: theme.colors.background}} />;
};

export default () => {
  useTranslation();
  useWatchlistLifecycle();
  const dispatch = useAppDispatch();
  const reduxStore = useStore();
  const linking = useDeeplinks();
  const urlEventHandler = useUrlEventHandler();
  const {showOngoingProcess, hideOngoingProcess} = useOngoingProcess();
  const lastSystemEnabledRef = useRef<boolean | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const splashHiddenRef = useRef(false);
  const lastNavStartTsRef = useRef<number | null>(null);
  const lastTransitionStartTsRef = useRef<number | null>(null);
  const launchPopulateStartedRef = useRef(false);
  const onboardingCompleted = useAppSelector(
    ({APP}) => APP.onboardingCompleted,
  );
  const checkingBiometricForSending = useAppSelector(
    ({APP}) => APP.checkingBiometricForSending,
  );
  const appColorScheme = useAppSelector(({APP}) => APP.colorScheme);
  const appLanguage = useAppSelector(({APP}) => APP.defaultLanguage);
  const pinLockActive = useAppSelector(({APP}) => APP.pinLockActive);
  const failedAppInit = useAppSelector(({APP}) => APP.failedAppInit);
  const biometricLockActive = useAppSelector(
    ({APP}) => APP.biometricLockActive,
  );
  const lockAuthorizedUntil = useAppSelector(
    ({APP}) => APP.lockAuthorizedUntil,
  );
  // keys is only used in one-time migration effects
  // avoid Root re-rendering on every wallet balance update.
  const getKeys = () => (reduxStore.getState() as any).WALLET.keys as Keys;
  const accountEvmCreationMigrationComplete = useAppSelector(
    ({WALLET}) => WALLET.accountEvmCreationMigrationComplete,
  );
  const accountSvmCreationMigrationComplete = useAppSelector(
    ({WALLET}) => WALLET.accountSvmCreationMigrationComplete,
  );
  const svmAddressFixComplete = useAppSelector(
    ({WALLET}) => WALLET.svmAddressFixComplete,
  );
  const notificationsState = useAppSelector(selectSettingsNotificationState);
  const pushNotificationsRef = useRef(notificationsState.pushNotifications);
  const currentLocation = useAppSelector(({LOCATION}) => LOCATION.locationData);
  const showArchaxBanner = useAppSelector(({APP}) => APP.showArchaxBanner);

  useEffect(() => {
    if (!PERF_DEBUG) {
      return;
    }
    const snapshot = getReduxPerformanceSnapshot();

    performanceLog(
      `[PERF-ROOT] render action:${
        snapshot?.actionType ?? 'unknown'
      } dispatchMs:${snapshot?.dispatchDurationMs ?? -1} changedSlices:${
        snapshot?.changedSlices.join(',') || 'none'
      }`,
    );
  });

  const blurScreenList: string[] = [
    OnboardingScreens.IMPORT,
    OnboardingScreens.RECOVERY_PHRASE,
    OnboardingScreens.VERIFY_PHRASE,
    TabsScreens.HOME,
    WalletScreens.ADDRESSES,
    WalletScreens.ALL_ADDRESSES,
    WalletScreens.COPAYERS,
    WalletScreens.INVITE_COSIGNERS,
    WalletScreens.EXPORT_KEY,
    WalletScreens.EXPORT_WALLET,
    WalletScreens.JOIN_MULTISIG,
    WalletScreens.KEY_OVERVIEW,
    WalletScreens.ACCOUNT_DETAILS,
    WalletScreens.TRANSACTION_PROPOSAL_NOTIFICATIONS,
    WalletScreens.WALLET_DETAILS,
    WalletScreens.VERIFY_PHRASE,
    WalletScreens.EXTENDED_PRIVATE_KEY,
    WalletScreens.CLOUD_BACKUP_PASSWORD,
    WalletScreens.RESTORE_FROM_CLOUD_PASSWORD,
    AuthScreens.LOGIN,
    AuthScreens.CREATE_ACCOUNT,
    AuthScreens.SECURE_ACCOUNT,
  ];

  const debouncedOnStateChange = useMemo(
    () =>
      debounce((state: NavigationState | undefined) => {
        // storing current route
        if (state) {
          const parentRoute = state.routes[state.index];

          if (parentRoute.state) {
            const childRoute =
              parentRoute.state.routes[parentRoute.state.index || 0];

            logManager.info(`Navigation event... ${parentRoute.name}`);

            if (APP_ANALYTICS_ENABLED) {
              let stackName;
              let screenName;

              if (parentRoute.name === RootStacks.TABS) {
                const tabStack =
                  parentRoute.state.routes[parentRoute.state.index || 0];

                stackName = tabStack.name + ' Tab';
              } else {
                stackName = parentRoute.name;
                screenName = childRoute.name;
              }

              dispatch(Analytics.screen(stackName, {screen: screenName || ''}));
            }
          }
        }
      }, 300),
    [dispatch],
  );

  const runLaunchPortfolioPopulate = () => {
    const currentAppState = (reduxStore.getState() as any).APP || {};

    runPortfolioPopulateOnAppLaunch({
      dispatch,
      failedAppInit: !!currentAppState.failedAppInit,
      launchPopulateStartedRef,
      onboardingCompleted: !!currentAppState.onboardingCompleted,
      populatePortfolioActionCreator: maybePopulatePortfolioOnAppLaunch,
    });
  };

  // MAIN APP INIT
  useEffect(() => {
    if (!failedAppInit) {
      dispatch(AppEffects.startAppInit());
    } else {
      navigationRef.navigate(DebugScreens.DEBUG, {name: 'Failed app init'});
    }
  }, [dispatch, failedAppInit]);

  // LANGUAGE
  useEffect(() => {
    if (appLanguage && appLanguage !== i18n.language) {
      i18n.changeLanguage(appLanguage);
    }
  }, [appLanguage]);

  // LOCATION
  useEffect(() => {
    if (currentLocation) {
      if (isUnitedKingdomCountry(currentLocation.countryShortCode)) {
        dispatch(AppActions.showArchaxBanner(true));
      } else {
        dispatch(AppActions.showArchaxBanner(false));
      }
    }
  }, [dispatch, currentLocation]);

  useEffect(() => {
    pushNotificationsRef.current = notificationsState.pushNotifications;
  }, [notificationsState.pushNotifications]);

  // CHECK NOTIFICATIONS SETTINGS
  useEffect(() => {
    let isMounted = true;

    const startSilentInterval = () => {
      if (intervalRef.current) return;
      intervalRef.current = setInterval(() => {
        dispatch(AppEffects.renewSubscription());
      }, 10 * 60 * 1000);
    };

    const stopSilentInterval = () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };

    const _checkNotificationsPermissions = async () => {
      const appToggleOn = pushNotificationsRef.current;
      const systemEnabled = await checkNotificationsPermissions();
      if (!isMounted) return;

      const prev = lastSystemEnabledRef.current;

      if (prev === null) {
        lastSystemEnabledRef.current = systemEnabled;

        if (!systemEnabled && appToggleOn) {
          dispatch(AppEffects.setNotifications(false));
          stopSilentInterval();
        } else if (systemEnabled && appToggleOn) {
          dispatch(AppEffects.renewSubscription());
          // Subscribe for silent push notifications
          startSilentInterval();
        }
        return;
      }

      if (prev !== systemEnabled) {
        lastSystemEnabledRef.current = systemEnabled;
        if (systemEnabled) {
          //  changed from off->on in phone Settings
          if (appToggleOn) {
            dispatch(AppEffects.renewSubscription());
            startSilentInterval();
          }
        } else {
          // changed from on->off in phone Settings
          if (appToggleOn) {
            dispatch(AppEffects.setNotifications(false));
          }
          stopSilentInterval();
        }
      }
    };

    const onAppStateChange = (status: AppStateStatus) => {
      if (status === 'active') {
        _checkNotificationsPermissions();
      }
    };

    _checkNotificationsPermissions();
    const subscriptionAppStateChange = AppState.addEventListener(
      'change',
      onAppStateChange,
    );

    return () => {
      isMounted = false;
      subscriptionAppStateChange.remove();
      stopSilentInterval();
    };
  }, [dispatch]);

  // CHECK PIN || BIOMETRIC
  useEffect(() => {
    async function onAppStateChange(status: AppStateStatus) {
      // status === 'active' when the app goes from background to foreground,

      const showLockOption = () => {
        if (biometricLockActive) {
          dispatch(AppActions.showBiometricModal({}));
        } else if (pinLockActive) {
          const {pinModalConfig} = (reduxStore.getState() as RootState).APP;
          if (pinModalConfig?.type !== 'check' || pinModalConfig.onClose) {
            dispatch(AppActions.showPinModal({type: 'check'}));
            pinModalConfig?.onClose?.(false);
          }
        } else {
          dispatch(AppActions.showBlur(false));
        }
      };

      if (onboardingCompleted && navigationRef.isReady()) {
        if (status === 'active' && checkingBiometricForSending) {
          dispatch(AppActions.checkingBiometricForSending(false));
          dispatch(AppActions.showBlur(false));
        } else if (status === 'inactive' && checkingBiometricForSending) {
          dispatch(AppActions.showBlur(false));
        } else if (status === 'active' && !failedAppInit) {
          if (lockAuthorizedUntil) {
            const timeSinceBoot = await Timer.getRelativeTime();
            const totalSecs =
              Number(lockAuthorizedUntil) - Number(timeSinceBoot);
            if (totalSecs < 0) {
              dispatch(AppActions.lockAuthorizedUntil(undefined));
              showLockOption();
            } else {
              const currentTimeSinceBoot = await Timer.getRelativeTime();
              const authorizedUntil =
                Number(currentTimeSinceBoot) + LOCK_AUTHORIZED_TIME;
              dispatch(AppActions.lockAuthorizedUntil(authorizedUntil));
              dispatch(AppActions.showBlur(false));
            }
          } else {
            showLockOption();
          }
        } else if (failedAppInit) {
          dispatch(AppActions.showBlur(false));
        } else {
          const currentNavState = navigationRef
            .getState()
            ?.routes?.slice(-1)[0];
          const currentScreen: string | undefined =
            currentNavState?.name ?? navigationRef.getCurrentRoute()?.name;
          const currentTab: number | undefined = currentNavState?.state?.index;
          if (
            (currentScreen && blurScreenList.includes(currentScreen)) ||
            (currentScreen === 'Tabs' && (!currentTab || currentTab === 0))
          ) {
            dispatch(AppActions.showBlur(true));
          } else {
            dispatch(AppActions.showBlur(false));
          }
          if (status === 'inactive' && isPasswordAutofillWindowOpen()) {
            const timeSinceBoot = await Timer.getRelativeTime();
            dispatch(
              AppActions.lockAuthorizedUntil(
                Number(timeSinceBoot) + LOCK_AUTHORIZED_TIME,
              ),
            );
          }
        }
      }
    }

    const subscriptionAppStateChange = AppState.addEventListener(
      'change',
      onAppStateChange,
    );
    return () => subscriptionAppStateChange.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- blurScreenList is a constant array rebuilt every render; listing it would re-subscribe on every render
  }, [
    dispatch,
    onboardingCompleted,
    pinLockActive,
    lockAuthorizedUntil,
    biometricLockActive,
    checkingBiometricForSending,
    failedAppInit,
    reduxStore,
  ]);

  // Silent Push Notifications
  useEffect(() => {
    function onMessageReceived(response: SilentPushEventObj) {
      logManager.debug(
        '[Root] Silent Push Notification',
        JSON.stringify(response),
      );
      dispatch(handleBwsEvent(response));
    }

    const eventEmitter = new NativeEventEmitter(SilentPushEvent);
    eventEmitter.addListener('SilentPushNotification', onMessageReceived);
    return () =>
      DeviceEventEmitter.removeAllListeners('SilentPushNotification');
  }, [dispatch]);

  // IAM handler
  useEffect(() => {
    function onAppStateChange(status: AppStateStatus) {
      // App should be ready to show IAM (after PIN or Biometric)
      if (status === 'active') {
        if (pinLockActive || biometricLockActive) {
          const _subscriptionToPinModalDismissed =
            DeviceEventEmitter.addListener(
              DeviceEmitterEvents.APP_LOCK_MODAL_DISMISSED,
              async () => {
                _subscriptionToPinModalDismissed.remove();
                InAppMessageModule.notifyReactNativeAppLoaded();
              },
            );
        } else if (!onboardingCompleted) {
          const _subscriptionToOnboardingCompleted =
            DeviceEventEmitter.addListener(
              DeviceEmitterEvents.APP_ONBOARDING_COMPLETED,
              async () => {
                _subscriptionToOnboardingCompleted.remove();
                InAppMessageModule.notifyReactNativeAppLoaded();
              },
            );
        } else {
          InAppMessageModule.notifyReactNativeAppLoaded();
        }
      } else {
        InAppMessageModule.notifyReactNativeAppPaused();
      }
    }

    const subscriptionAppStateChange = AppState.addEventListener(
      'change',
      onAppStateChange,
    );

    return () => subscriptionAppStateChange.remove();
  }, [pinLockActive, biometricLockActive, onboardingCompleted]);

  // Patch BWC logger to forward logs to the debug screen.
  // Note: BWC logs full request bodies — we filter long messages to avoid clutter.
  useEffect(() => {
    const patchLogger = (loggerInstance: Record<string, any>) => {
      ['debug', 'info', 'log', 'warn', 'error', 'fatal'].forEach(level => {
        loggerInstance[level] = (...args: any[]) => {
          try {
            const message = args
              .map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
              .join(' ');
            if (message.length < 800) {
              console.debug(`[BWC] ${message}`);
            }
            if (
              level === 'warn' &&
              isBwcPayProVerificationFailureLog(message)
            ) {
              logManager.warn(`[BWC] ${message.slice(0, 300)}`);
            }
          } catch {}
        };
      });
    };
    patchLogger(Logger);
  }, []);

  const scheme =
    !appColorScheme || appColorScheme === 'unspecified'
      ? Appearance.getColorScheme()
      : appColorScheme;
  const theme = scheme === 'dark' ? BitPayDarkTheme : BitPayLightTheme;

  return (
    <SafeAreaView
      style={{flex: 1, backgroundColor: theme.colors.background}}
      edges={['left', 'right']}>
      {showArchaxBanner && <ArchaxBanner isSmallScreen={isNarrowHeight} />}
      {/* https://github.com/react-navigation/react-navigation/issues/11353#issuecomment-1548114655 */}
      <HeaderShownContext.Provider value>
        <NavigationContainer
          ref={navigationRef}
          theme={theme}
          linking={linking}
          onReady={async () => {
            perfMark('bp_nav_ready');
            perfStartNavigationReporting();
            DeviceEventEmitter.emit(DeviceEmitterEvents.APP_NAVIGATION_READY);

            dispatch(showBlur(pinLockActive || biometricLockActive));
            logManager.debug(
              `Biometric Lock Active: ${biometricLockActive} | Pin Lock Active: ${pinLockActive}`,
            );
            if (pinLockActive) {
              await sleep(500);
              dispatch(AppActions.showPinModal({type: 'check'}));
            } else if (biometricLockActive) {
              await sleep(500);
              dispatch(AppActions.showBiometricModal({}));
            }

            const urlHandler = async () => {
              if (onboardingCompleted) {
                const getBrazeInitialUrl = async (): Promise<string> =>
                  new Promise(resolve =>
                    Braze.getInitialURL(deepLink => resolve(deepLink)),
                  );
                const waitForStartupGateRouting = () =>
                  new Promise<void>(resolve => {
                    const isRouted = () =>
                      navigationRef.getCurrentRoute()?.name !== 'StartupGate';
                    if (isRouted()) {
                      resolve();
                      return;
                    }
                    const unsubscribe = navigationRef.addListener(
                      'state',
                      () => {
                        if (isRouted()) {
                          unsubscribe();
                          resolve();
                        }
                      },
                    );
                  });
                const [url, brazeUrl] = await Promise.all([
                  Linking.getInitialURL(),
                  getBrazeInitialUrl(),
                ]);
                await waitForStartupGateRouting();
                await sleep(10);
                urlEventHandler({url: url || brazeUrl});
              }
            };

            // we need to ensure that each wallet has a receive address before we can create the account list.
            const runAddressFix = async () => {
              const walletsToFix = Object.values(getKeys()).flatMap(key =>
                key.wallets.filter(
                  wallet =>
                    !wallet.receiveAddress &&
                    wallet?.credentials?.isComplete() &&
                    !wallet.pendingTssSession,
                ),
              );
              if (walletsToFix.length > 0) {
                showOngoingProcess('GENERAL_AWAITING');
                await sleep(1000); // give the modal time to show
                await fixWalletAddresses({
                  appDispatch: dispatch,
                  wallets: walletsToFix,
                  skipDispatch: false,
                });
                logManager.info('success [runAddressFix]');
                hideOngoingProcess();
              }
            };

            // we need to ensure that each evm account has all supported wallets attached.
            const runCompleteEvmWalletsAccountFix = async () => {
              try {
                if (Object.keys(getKeys()).length === 0) {
                  dispatch(setAccountEVMCreationMigrationComplete());
                  return;
                }
                showOngoingProcess('GENERAL_AWAITING');
                await sleep(1000); // give the modal time to show
                await Promise.all(
                  Object.values(getKeys()).map(async key => {
                    const evmWallets = getEvmGasWallets(key.wallets);
                    const accountsArray = [
                      ...new Set(
                        evmWallets.map(wallet => wallet.credentials.account),
                      ),
                    ];
                    const wallets = await createWalletsForAccounts(
                      dispatch,
                      accountsArray,
                      key.methods as KeyMethods,
                      getBaseEVMAccountCreationCoinsAndTokens(),
                      key.wallets,
                    );
                    key.wallets.push(...wallets);
                    dispatch(successAddWallet({key}));
                  }),
                );
                logManager.info('success [runCompleteEvmWalletsAccountFix]');
                dispatch(setAccountEVMCreationMigrationComplete());
                hideOngoingProcess();
              } catch (error) {
                const errMsg =
                  error instanceof Error
                    ? error.message
                    : JSON.stringify(error);
                logManager.error(
                  `Error in [runCompleteEvmWalletsAccountFix]: ${errMsg}`,
                );
                dispatch(setAccountEVMCreationMigrationComplete());
                hideOngoingProcess();
              }
            };

            // we need to ensure that for each key we have equal svm wallets attached.
            const runCompleteSvmWalletsAccountFix = async () => {
              try {
                if (Object.keys(getKeys()).length === 0) {
                  dispatch(setAccountSVMCreationMigrationComplete());
                  return;
                }
                showOngoingProcess('GENERAL_AWAITING');
                await sleep(1000); // give the modal time to show
                await Promise.all(
                  Object.values(getKeys()).map(async key => {
                    if (!key?.properties?.xPrivKeyEDDSA) {
                      logManager.info(
                        'skipping SVM creation — private key is encrypted',
                      );
                      return;
                    }
                    const wallets = await createWalletsForAccounts(
                      dispatch,
                      [0],
                      key.methods as KeyMethods,
                      getBaseSVMAccountCreationCoinsAndTokens(),
                      key.wallets,
                    );
                    key.wallets.push(...wallets);
                    logManager.info(
                      `success adding SVM account for key: ${key?.id}`,
                    );
                    dispatch(successAddWallet({key}));
                  }),
                );
                logManager.info('success [runCompleteSvmWalletsAccountFix]');
                dispatch(setAccountSVMCreationMigrationComplete());
                hideOngoingProcess();
              } catch (error) {
                const errMsg =
                  error instanceof Error
                    ? error.message
                    : JSON.stringify(error);
                logManager.error(
                  `Error in [runCompleteSvmWalletsAccountFix]: ${errMsg}`,
                );
                dispatch(setAccountSVMCreationMigrationComplete());
                hideOngoingProcess();
              }
            };

            const runSvmAddressCreationFix = async () => {
              dispatch(
                LogActions.persistLog(
                  LogActions.info('start [runSvmAddressCreationFix]'),
                ),
              );
              try {
                if (Object.keys(getKeys()).length === 0) {
                  dispatch(setSvmAddressCreationFixComplete());
                  return;
                }
                showOngoingProcess('GENERAL_AWAITING');
                await sleep(1000);
                await Promise.all(
                  Object.values(getKeys()).map(async key => {
                    if (!key?.properties?.xPrivKeyEDDSA) {
                      dispatch(
                        LogActions.persistLog(
                          LogActions.info(
                            'skipping SVM address fix — private key is encrypted',
                          ),
                        ),
                      );
                      return;
                    }
                    for (const wallet of key.wallets) {
                      if (
                        wallet.chain?.toLowerCase() !== 'sol' ||
                        !wallet.credentials.isComplete() ||
                        wallet.pendingTssSession ||
                        !wallet.receiveAddress
                      ) {
                        continue;
                      }
                      const xPrivKeyHex = key.properties!.xPrivKeyEDDSA;
                      const derivedAddress =
                        BWC.getCore().Deriver.derivePrivateKeyWithPath(
                          'SOL',
                          wallet.network,
                          xPrivKeyHex,
                          wallet.credentials.rootPath,
                          null,
                        );
                      if (
                        derivedAddress &&
                        derivedAddress?.address !== wallet.receiveAddress
                      ) {
                        dispatch(
                          LogActions.persistLog(
                            LogActions.debug(
                              `Invalidating receive address ${wallet.receiveAddress} for wallet ${wallet.id} of key ${key.id} - replacing for correct one: ${derivedAddress.address}`,
                            ),
                          ),
                        );
                        dispatch(
                          Analytics.track('Solana Address Creation Fix', {
                            invalidAddress: wallet.receiveAddress,
                            validAddress: derivedAddress.address,
                            walletId: wallet.id,
                            context: 'solanaAddressCreationFix',
                          }),
                        );
                        dispatch(
                          successGetReceiveAddress({
                            keyId: key.id,
                            walletId: wallet.id,
                            receiveAddress: derivedAddress.address,
                          }),
                        );
                      }
                    }
                  }),
                );
                dispatch(
                  LogActions.persistLog(
                    LogActions.info('success [runSvmAddressCreationFix]'),
                  ),
                );
                dispatch(setSvmAddressCreationFixComplete());
                hideOngoingProcess();
              } catch (error) {
                const errMsg =
                  error instanceof Error
                    ? error.message
                    : JSON.stringify(error);
                dispatch(
                  LogActions.persistLog(
                    LogActions.error(
                      `Error in [runSvmAddressCreationFix]: ${errMsg}`,
                    ),
                  ),
                );
                Sentry.captureException(error, {level: 'error'});
                dispatch(setSvmAddressCreationFixComplete());
                hideOngoingProcess();
              }
            };

            const runPostUnlockStartupWorkForLaunch = () =>
              runPostUnlockStartupWork({
                accountEvmCreationMigrationComplete,
                accountSvmCreationMigrationComplete,
                runAddressFix,
                runCompleteEvmWalletsAccountFix,
                runCompleteSvmWalletsAccountFix,
                runPortfolioPopulateOnAppLaunch: runLaunchPortfolioPopulate,
                runSvmAddressCreationFix,
                sleep,
                svmAddressFixComplete,
                urlHandler,
              });

            if (pinLockActive || biometricLockActive) {
              const subscriptionToPinModalDismissed =
                DeviceEventEmitter.addListener(
                  DeviceEmitterEvents.APP_LOCK_MODAL_DISMISSED,
                  async () => {
                    subscriptionToPinModalDismissed.remove();
                    await runPostUnlockStartupWorkForLaunch();
                  },
                );
            } else {
              await runPostUnlockStartupWorkForLaunch();
            }

            logManager.info('QuickActions Initialized');
            QuickActions.popInitialAction()
              .then(item =>
                dispatch(shortcutListener(item, navigationRef as any)),
              )
              .catch(err =>
                logManager.error(
                  'Error initializing QuickActions: ',
                  err instanceof Error ? err.message : JSON.stringify(err),
                ),
              );
            DeviceEventEmitter.addListener(
              'quickActionShortcut',
              (item: ShortcutItem) => {
                dispatch(shortcutListener(item, navigationRef as any));
              },
            );
          }}
          onStateChange={state => {
            debouncedOnStateChange(state);

            if (PERF_DEBUG) {
              lastNavStartTsRef.current = Date.now();
            }

            const currentRoute = navigationRef.getCurrentRoute()?.name;

            // Deliberately NOT debounced: the analytics listener above can
            // afford to coalesce events, but a transition timer that waits
            // 300ms would measure the debounce instead of the navigation.
            perfOnNavigationStateChange(currentRoute);

            if (splashHiddenRef.current) {
              return;
            }

            if (currentRoute && currentRoute !== 'StartupGate') {
              splashHiddenRef.current = true;

              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  RNBootSplash.hide({fade: true}).catch(err => {
                    logManager.error(
                      `RNBootSplash.hide failed: ${
                        err instanceof Error ? err.message : JSON.stringify(err)
                      }`,
                    );
                  });

                  // This is the app's real time-to-interactive: the splash is
                  // gone and a navigable screen is on-screen. Everything the
                  // harness reports as TTFD is anchored here.
                  perfMark('bp_splash_hidden');
                  markFirstScreenShown();
                  reportFullyDrawn();
                  perfFlushStartup();
                  perfScheduleLoadProfile();
                });
              });
            }
          }}>
          <Root.Navigator
            screenLayout={focusGatedScreenLayout}
            screenListeners={{
              transitionStart: e => {
                if (!PERF_DEBUG || e.data.closing) {
                  return;
                }
                lastTransitionStartTsRef.current = performance.now();
                const routeName = navigationRef.getCurrentRoute()?.name;

                performanceLog(`[PERF-NAV] ${routeName} transitionStart`);
              },
              transitionEnd: e => {
                if (!PERF_DEBUG || e.data.closing) {
                  return;
                }
                const startTs = lastNavStartTsRef.current;
                if (startTs === null) {
                  return;
                }
                const deltaMs = Date.now() - startTs;
                const transitionStartTs = lastTransitionStartTsRef.current;
                const transitionDeltaMs =
                  transitionStartTs === null
                    ? -1
                    : Math.round((performance.now() - transitionStartTs) * 10) /
                      10;
                const routeName = navigationRef.getCurrentRoute()?.name;

                performanceLog(
                  `[PERF-NAV] ${routeName} transitionEnd stateDeltaMs:${deltaMs} transitionDeltaMs:${transitionDeltaMs}`,
                );
              },
            }}
            screenOptions={{
              ...baseNavigatorOptions,
              headerShown: false,
              contentStyle: {backgroundColor: theme.colors.background},
              headerStyle: {
                backgroundColor: theme.colors.background,
              },
            }}
            initialRouteName="StartupGate">
            <Root.Screen
              name="StartupGate"
              component={StartupGate}
              options={{
                animation: 'none',
                gestureEnabled: false,
              }}
            />
            <Root.Screen
              name={DebugScreens.DEBUG}
              component={DebugScreen}
              options={{
                ...baseNavigatorOptions,
                gestureEnabled: false,
              }}
            />
            <Root.Screen
              name={RootStacks.TABS}
              component={TabsStack}
              options={{
                gestureEnabled: false,
                animation: 'none',
              }}
            />
            <Root.Screen
              name="WatchlistSelectCrypto"
              component={SelectWatchlistCrypto}
              options={{
                ...baseNavigatorOptions,
                headerShown: false,
                presentation: 'fullScreenModal',
                animation: 'slide_from_bottom',
              }}
            />
            <Root.Screen
              name="Watchlist"
              component={WatchlistScreen}
              options={{...baseNavigatorOptions, headerShown: true}}
            />
            <Root.Screen
              name={'AllAssets'}
              component={AllAssets}
              options={{
                ...baseNavigatorOptions,
                headerShown: true,
              }}
            />
            <Root.Screen
              name={'Allocation'}
              component={Allocation}
              options={{
                ...baseNavigatorOptions,
                headerShown: true,
              }}
            />
            {AuthGroup({Auth: Root, theme})}
            {OnboardingGroup({Onboarding: Root, theme})}
            {SettingsGroup({Settings: Root})}
            {BitpayIdGroup({BitpayId: Root, theme})}
            {WalletGroup({Wallet: Root, theme})}
            {ScanGroup({Scan: Root, theme})}
            {GiftCardGroup({GiftCard: Root, theme})}
            {MerchantGroup({Merchant: Root, theme})}
            {BillGroup({Bill: Root, theme})}
            {GeneralSettingsGroup({GeneralSettings: Root})}
            {ContactsGroup({Contacts: Root, theme})}
            {ExternalServicesSettingsGroup({
              ExternalServicesSettings: Root,
              theme,
            })}
            {NotificationsSettingsGroup({Notifications: Root, theme})}
            {NetworkFeePolicySettingsGroup({
              NetworkFeePolicySettings: Root,
              theme,
            })}
            {AboutGroup({About: Root, theme})}
            {ExternalServicesGroup({ExternalServices: Root, theme})}
            {SwapCryptoGroup({SwapCrypto: Root, theme})}
            {WalletConnectGroup({WalletConnect: Root, theme})}
            {ZenLedgerGroup({ZenLedger: Root, theme})}
            {SecurityGroup({Security: Root, theme})}
          </Root.Navigator>
          <PerformanceProfiler
            id="overlay:ongoing-process"
            onRender={logReactProfiler}>
            <OnGoingProcessModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:in-app-notification"
            onRender={logReactProfiler}>
            <InAppNotification />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:bottom-notification"
            onRender={logReactProfiler}>
            <BottomNotificationModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:cloudflare-challenge"
            onRender={logReactProfiler}>
            <CloudflareChallengeModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:decrypt-password"
            onRender={logReactProfiler}>
            <DecryptEnterPasswordModal />
          </PerformanceProfiler>
          <PerformanceProfiler id="overlay:blur" onRender={logReactProfiler}>
            <BlurContainer />
          </PerformanceProfiler>
          <PerformanceProfiler id="overlay:pin" onRender={logReactProfiler}>
            <PinModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:biometric"
            onRender={logReactProfiler}>
            <BiometricModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:wallet-connect"
            onRender={logReactProfiler}>
            <WalletConnectStartModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:chain-selector"
            onRender={logReactProfiler}>
            <ChainSelectorModal />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:payment-sent"
            onRender={logReactProfiler}>
            <PaymentSent />
          </PerformanceProfiler>
          <PerformanceProfiler
            id="overlay:moonpay-credentials"
            onRender={logReactProfiler}>
            <MoonpayEmbeddedCredentialManager />
            <PriceAlertSheet />
            <AlertNotificationPrompt />
          </PerformanceProfiler>
          <TopToast />
        </NavigationContainer>
      </HeaderShownContext.Provider>
    </SafeAreaView>
  );
};
