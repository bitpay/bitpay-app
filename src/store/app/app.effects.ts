import {mark as perfMark} from '../../perf/PerfMonitor';
import {whenStartupSettled} from '../../utils/startupSignals';
import BitAuth from 'bitauth';
import i18n, {t} from 'i18next';
import {debounce, throttle} from '../../utils/debounce';
import {
  DeviceEventEmitter,
  EmitterSubscription,
  Linking,
  NativeModules,
  Platform,
} from 'react-native';
import {shareNative} from '../../utils/share';
import Braze from '@braze/react-native-sdk';
import RNBootSplash from 'react-native-bootsplash';
import InAppReview from 'react-native-in-app-review';
import InAppBrowser, {
  InAppBrowserOptions,
} from 'react-native-inappbrowser-reborn';
import {
  checkNotifications,
  requestNotifications,
  check,
  request,
  RESULTS,
  PERMISSIONS,
} from 'react-native-permissions';
import uuid from 'react-native-uuid';
import * as AppActions from './app.actions';
import BitPayApi from '../../api/bitpay';
import GraphQlApi from '../../api/graphql';
import UserApi from '../../api/user';
import {Network} from '../../constants';
import {TabsScreens} from '../../navigation/tabs/TabsStack';
import {WalletScreens} from '../../navigation/wallet/WalletGroup';
import {IsSVMChain} from '../wallet/utils/currency';
import {
  buildTokenWalletId,
  findByTokenWalletId,
} from '../wallet/utils/token-wallet-id';
import {isAxiosError} from '../../utils/axios';
import {sleep} from '../../utils/helper-methods';
import {
  getDeviceIntegrity,
  reportDeviceIntegrityToSentry,
} from '../../utils/deviceIntegrity';
import {Analytics} from '../analytics/analytics.effects';
import {reportVaultMigrationStatus} from '../vault-telemetry';
import {BitPayIdEffects} from '../bitpay-id';
import {SumSubEffects} from '../sumsub';
import {zenledgerInitialize} from '../zenledger';
import {Effect, RootState} from '../index';
import {
  submitDeviceEvent as submitFishermanDeviceEvent,
  type DeviceEventParams,
} from '../../lib/sumsub/deviceIntelligence';
import {LocationEffects} from '../location';
import {WalletActions} from '../wallet';
import {
  startMigration,
  startAddEDDSAKey,
  startGetRates,
} from '../wallet/effects';
import {startWalletStoreInit} from '../wallet/effects/init/init';
import {migrateWalletSecrets} from '../wallet-secrets/wallet-secrets.effects';
import {flushPersistor} from '../persistor';
import {
  removePersistRootBackups,
  resumePersistRootBackups,
} from '../backup/fs-backup';
import {
  setAnnouncementsAccepted,
  setAppFirstOpenEventComplete,
  setAppFirstOpenEventDate,
  setAppInstalled,
  setBrazeEid,
  setConfirmedTxAccepted,
  setEmailNotificationsAccepted,
  setMigrationComplete,
  setEDDSAKeyMigrationComplete,
  setNotificationsAccepted,
  setUserFeedback,
  showBlur,
} from './app.actions';
import {AppIdentity, InAppNotificationContextType} from './app.models';
import {
  findKeyByKeyId,
  findWalletByIdHashed,
  getAllWalletClients,
} from '../wallet/utils/wallet';
import {navigationRef, RootStacks, SilentPushEventObj} from '../../Root';
import {
  startUpdateWalletStatus,
  FormatKeyBalances,
} from '../wallet/effects/status/status';
import {createWalletAddress} from '../wallet/effects/address/address';
import {DeviceEmitterEvents} from '../../constants/device-emitter-events';
import {LOCK_AUTHORIZED_TIME} from '../../constants/Lock';
import {
  APP_DEEPLINK_PREFIX,
  APP_NAME,
  APP_VERSION,
  BASE_BITPAY_URLS,
  DOWNLOAD_BITPAY_URL,
} from '../../constants/config';
import {
  updatePortfolioBalance,
  setCustomTokensMigrationComplete,
  setWalletScanning,
  setPolygonMigrationComplete,
} from '../wallet/wallet.actions';
import {
  setContactMigrationComplete,
  setContactTokenAddressMigrationComplete,
  setContactBridgeUsdcMigrationComplete,
  setContactMigrationCompleteV2,
} from '../contact/contact.actions';
import {
  startContactBridgeUsdcMigration,
  startContactMigration,
  startContactPolMigration,
  startContactTokenAddressMigration,
  startContactV2Migration,
} from '../contact/contact.effects';
import {getStateFromPath, NavigationProp} from '@react-navigation/native';
import {
  getAvailableGiftCards,
  getCategoriesWithIntegrations,
} from '../shop-catalog';
import {MerchantScreens} from '../../navigation/tabs/shop/merchant/MerchantGroup';
import {ShopTabs} from '../../navigation/tabs/shop/ShopHome';
import {ShopScreens} from '../../navigation/tabs/shop/ShopStack';
import QuickActions, {ShortcutItem} from 'react-native-quick-actions';
import {getShortcutList} from '../../constants/shortcuts';
import {goToBuyCrypto} from '../buy-crypto/buy-crypto.effects';
import {goToSellCrypto} from '../sell-crypto/sell-crypto.effects';
import {goToSwapCrypto} from '../swap-crypto/swap-crypto.effects';
import {prefetchExternalServicesData} from '../external-services/external-services.effects';
import {receiveCrypto, sendCrypto} from '../wallet/effects/send/send';
import moment from 'moment';
import {FeedbackRateType} from '../../navigation/tabs/settings/about/screens/SendFeedback';
import {walletConnectV2Init} from '../wallet-connect-v2/wallet-connect-v2.effects';
import {InAppNotificationMessages} from '../../components/modal/in-app-notification/InAppNotification';
import axios from 'axios';
import AuthApi from '../../api/auth';
import {ShopActions} from '../shop';
import {
  successFetchCatalog,
  setShopMigrationComplete,
} from '../shop-catalog/shop-catalog.actions';
import {clearedShopCatalogFields} from '../shop/shop.actions';
import {
  startCustomTokensMigration,
  startPolMigration,
} from '../wallet/effects/currencies/currencies';
import {WalletKitTypes} from '@reown/walletkit';
import {Key, Wallet} from '../wallet/wallet.models';
import {isTSSKey} from '../wallet/effects/tss-send/tss-send';
import {AppDispatch} from '../../utils/hooks';
import {isNotMobile} from '../../components/styled/Containers';
import {SettingsScreens} from '../../navigation/tabs/settings/SettingsGroup';
import {NotificationsSettingsScreens} from '../../navigation/tabs/settings/notifications/NotificationsGroup';
import {logManager} from '../../managers/LogManager';
import {
  cleanupDisabledSessionLogs,
  hasSessionLogsCleanupRun,
} from '../../utils/sessionLogs';
import {
  initializeSslPinning,
  isSslPinningAvailable,
} from 'react-native-ssl-public-key-pinning';
import {DirectIntegrationApiObject} from '../shop/shop.models';
import {setShowPortfolioValueWithRuntimeReset} from './showPortfolio.effects';

export {setShowPortfolioValueWithRuntimeReset} from './showPortfolio.effects';
export {setHomeCarouselConfigAndPopulateNewlyVisibleKeys} from './homeCarousel.effects';

// Subscription groups (Braze)
const PRODUCTS_UPDATES_GROUP_ID = __DEV__
  ? '27c86a0b-2a91-4383-b05b-5e671554f186'
  : 'fe2146a6-f5ed-4df7-81de-7ed9cd019d23';
const OFFERS_AND_PROMOTIONS_GROUP_ID = __DEV__
  ? '6be103aa-4df0-46f6-a3fa-438e61aadced'
  : '1d1db929-909d-40e0-93ec-34106ea576b4';

// SSL Certificate Pinning - 2 hashes as iOS requires a backup pin
const SSL_PINS = {
  BITPAY_LEAF: 'rzdmyE917c+jbCmzOE3GN6bqXznLJW/LOYvG/+PxwvA=',
  GOOGLE_WE1: 'kIdp6NNEd8wsugYyyIYFsi1ylMCED3hZbSR8ZFsa/A4=',
};

// Silent-tier root/jailbreak telemetry: tag Sentry + analytics on detection.
export const reportDeviceIntegrity = (): Effect => dispatch => {
  try {
    const result = getDeviceIntegrity();
    reportDeviceIntegrityToSentry(result);

    if (result.isCompromised) {
      logManager.warn(
        `[deviceIntegrity] compromised device detected (reason: ${result.reason})`,
      );
      dispatch(
        Analytics.track('Device Integrity Compromised', {
          hookDetected: result.hookDetected,
          mockLocationEnabled: result.mockLocationEnabled,
          reason: result.reason ?? 'unknown',
        }),
      );
    }
  } catch (err) {
    logManager.error(
      '[deviceIntegrity] failed to report: ' +
        (err instanceof Error ? err.message : JSON.stringify(err)),
    );
  }
};

/** Delay after startup settles before the external-services prefetch. */
const EXTERNAL_SERVICES_PREFETCH_DELAY_MS = 3000;

export const startAppInit = (): Effect => async (dispatch, getState) => {
  try {
    perfMark('bp_app_init_start');
    logManager.info(
      `Initializing app (${__DEV__ ? 'Development' : 'Production'})...`,
    );
    logManager.info(`Current App Version: ${APP_VERSION}`);

    if (isSslPinningAvailable()) {
      try {
        await initializeSslPinning({
          'bitpay.com': {
            includeSubdomains: true,
            publicKeyHashes: [SSL_PINS.BITPAY_LEAF, SSL_PINS.GOOGLE_WE1],
          },
        });
        logManager.info('SSL certificate pinning initialized successfully');
      } catch (sslError) {
        logManager.error(
          'Failed to initialize SSL pinning: ' +
            (sslError instanceof Error
              ? sslError.message
              : JSON.stringify(sslError)),
        );
      }
    } else {
      logManager.warn('SSL pinning is not available on this device');
    }
    perfMark('bp_ssl_pinning_done');

    dispatch(deferDeeplinksUntilAppIsReady());

    const {APP, CONTACT, WALLET} = getState();
    const {network, colorScheme} = APP;

    logManager.debug(`Network: ${network}`);
    logManager.debug(`Theme: ${colorScheme || 'system'}`);

    const {migrationComplete, EDDSAKeyMigrationCompleteV2} = APP;
    const {customTokensMigrationComplete, polygonMigrationComplete} = WALLET;
    // init analytics -> post onboarding or migration
    dispatch(initAnalytics());

    // Root / hook detection runs synchronous native checks on the JS thread
    // (filesystem probes, a hooking-framework scan). This call only reports
    // the result (Sentry tags, analytics), so it waits until the first screen
    // is up. Sensitive actions re-check on their own, every time
    // (assertDeviceIntegrityForSensitiveAction), so protection is unchanged.
    whenStartupSettled(() => dispatch(reportDeviceIntegrity()));

    await dispatch(
      migrateWalletSecrets(
        flushPersistor,
        removePersistRootBackups,
        resumePersistRootBackups,
      ),
    );
    perfMark('bp_wallet_secrets_done');

    try {
      const walletStoreInitResult = dispatch(startWalletStoreInit());
      void Promise.resolve(walletStoreInitResult).catch(error => {
        logManager.error(
          'Failed background wallet store init: ' +
            (error instanceof Error ? error.message : JSON.stringify(error)),
        );
      });
    } catch (error: unknown) {
      logManager.error(
        'Failed starting background wallet store init: ' +
          (error instanceof Error ? error.message : JSON.stringify(error)),
      );
    }

    const {
      contactMigrationComplete,
      contactMigrationCompleteV2,
      contactTokenAddressMigrationComplete,
      contactBridgeUsdcMigrationComplete,
    } = CONTACT;

    if (!contactMigrationComplete) {
      await dispatch(startContactMigration());
      dispatch(setContactMigrationComplete());
      logManager.info('success [setContactMigrationComplete]');
    }
    if (!contactTokenAddressMigrationComplete) {
      await dispatch(startContactTokenAddressMigration());
      dispatch(setContactTokenAddressMigrationComplete());
      logManager.info('success [setContactTokenAddressMigrationComplete]');
    }
    if (!contactBridgeUsdcMigrationComplete) {
      await dispatch(startContactBridgeUsdcMigration());
      dispatch(setContactBridgeUsdcMigrationComplete());
      logManager.info('success [setContactBridgeUsdcMigrationComplete]');
    }
    if (!customTokensMigrationComplete) {
      await dispatch(startCustomTokensMigration());
      dispatch(setCustomTokensMigrationComplete());
      logManager.info('success [setCustomTokensMigrationComplete]');
    }

    if (!contactMigrationCompleteV2) {
      await dispatch(startContactV2Migration());
      dispatch(setContactMigrationCompleteV2());
      logManager.info('success [setContactMigrationCompleteV2]');
    }

    if (!migrationComplete) {
      await dispatch(startMigration());
      dispatch(setMigrationComplete());
      logManager.info('success [setMigrationComplete]');
    }

    if (!EDDSAKeyMigrationCompleteV2) {
      await dispatch(startAddEDDSAKey());
      dispatch(setEDDSAKeyMigrationComplete());
      logManager.info('success [setEDDSAKeyMigrationComplete]');
    }

    if (!polygonMigrationComplete) {
      await dispatch(startPolMigration());
      await dispatch(startContactPolMigration());
      dispatch(setPolygonMigrationComplete());
      logManager.info('success [setPolygonMigrationComplete]');
    }

    if (!__DEV__ && !hasSessionLogsCleanupRun()) {
      await cleanupDisabledSessionLogs();
    }

    dispatch(migrateShopCatalog());

    const identity = dispatch(initializeAppIdentity());

    dispatch(initializeApi(network, identity));

    const locationDataPromise = dispatch(LocationEffects.getLocationData());

    dispatch(fetchInitialUserData());

    // splitting inits into store specific ones as to keep it cleaner in the main init here
    // Only init WalletConnect at startup if the user has active sessions — avoids starting
    // the heartbeat loop for users who never use WC.
    if (getState().WALLET_CONNECT_V2?.sessions?.length > 0) {
      dispatch(walletConnectV2Init());
    }

    // Initialize Zenledger
    dispatch(zenledgerInitialize());

    perfMark('bp_app_init_success');
    dispatch(AppActions.successAppInit());
    DeviceEventEmitter.emit(DeviceEmitterEvents.APP_DATA_INITIALIZED);
    logManager.info('Initialized app successfully.');

    dispatch(AppActions.appInitCompleted());
    DeviceEventEmitter.emit(DeviceEmitterEvents.APP_INIT_COMPLETED);

    // Pre-fetch external services config and swap crypto currencies in
    // background — once startup has settled. The swap currency lists are
    // ~0.5 MB of JSON fetched and parsed on every launch; none of it is needed
    // for the first screen, and swap screens fetch on their own if they open
    // first.
    await locationDataPromise;
    whenStartupSettled(() => {
      setTimeout(
        () => dispatch(prefetchExternalServicesData()),
        EXTERNAL_SERVICES_PREFETCH_DELAY_MS,
      );
    });
  } catch (err: unknown) {
    let errorStr;
    if (err instanceof Error) {
      errorStr = err.message;
    } else {
      errorStr = JSON.stringify(err);
    }
    // wait for navigationRef
    await sleep(2000);
    if (errorStr !== 'Network Error') {
      // Avoid lock the app in Debug view
      dispatch(AppActions.failedAppInit());
    }
    logManager.error('Failed to initialize app: ' + errorStr);
    await sleep(500);
    dispatch(showBlur(false));
    RNBootSplash.hide();
  }
};

const initAnalytics = (): Effect<void> => async (dispatch, getState) => {
  const {APP} = getState();
  const {appFirstOpenData, appInstalled, onboardingCompleted} = APP;
  logManager.info('[initAnalytics] Starting...');

  if (onboardingCompleted) {
    QuickActions.clearShortcutItems();
    QuickActions.setShortcutItems(getShortcutList());
  }
  await dispatch(Analytics.initialize());

  // Create a Braze EID for all users
  let eid = APP.brazeEid;
  if (!eid) {
    eid = dispatch(createBrazeEid());
  }
  logManager.debug('[initAnalytics] Braze EID: ', eid);
  await dispatch(Analytics.identify(eid));
  dispatch(reportVaultMigrationStatus());

  if (!appInstalled) {
    dispatch(trackAppInstalled(Math.floor(Date.now() / 1000)));
  }

  if (!appFirstOpenData?.firstOpenDate) {
    const firstOpen = Math.floor(Date.now() / 1000);

    dispatch(setAppFirstOpenEventDate(firstOpen));
    dispatch(trackFirstOpenEvent(firstOpen));
  } else {
    dispatch(Analytics.track('Last Opened App'));

    if (!appFirstOpenData?.firstOpenEventComplete) {
      dispatch(trackFirstOpenEvent(appFirstOpenData.firstOpenDate));
    }
  }
  dispatch(initializeBrazeContentCards());
  logManager.info('[initAnalytics] Finished successfully.');
};

const fetchInitialUserData = (): Effect<void> => async (dispatch, getState) => {
  const {APP, BITPAY_ID} = getState();
  const {network} = APP;

  const token = BITPAY_ID.apiToken[network];

  if (!token) {
    return;
  }

  try {
    logManager.info('App is paired with BitPayID, refreshing user data...');

    const {errors, data} = await UserApi.fetchInitialUserData(token);

    // handle partial errors
    if (errors) {
      const msg = errors
        .map(e => `${e.path.join('.')}: ${e.message}`)
        .join(',\n');

      logManager.error(
        'One or more errors occurred while fetching initial user data:\n' + msg,
      );
    }
    dispatch(BitPayIdEffects.startBitPayIdStoreInit(data.user));
    dispatch(SumSubEffects.startGetKycStatus());
  } catch (err: any) {
    if (isAxiosError(err)) {
      logManager.error(`${err.name}: ${err.message}`);
      logManager.error(err.config.url);
      logManager.error(JSON.stringify(err.config.data || {}));
    } else if (err instanceof Error) {
      logManager.error(`${err.name}: ${err.message}`);
    } else {
      logManager.error(JSON.stringify(err));
    }

    logManager.info('Failed to refresh user data. Continuing initialization.');
  }
};

const deferDeeplinksUntilAppIsReady =
  (): Effect<void> => (dispatch, getState) => {
    const {APP} = getState();
    let subscriptions: EmitterSubscription[] = [];

    const emitIfReady = () => {
      if (!subscriptions.length) {
        dispatch(AppActions.appIsReadyForDeeplinking());
        DeviceEventEmitter.emit(DeviceEmitterEvents.APP_READY_FOR_DEEPLINKS);
      }
    };

    const waitForEvent = (e: DeviceEmitterEvents) => {
      const sub = DeviceEventEmitter.addListener(e, () => {
        sub.remove();
        subscriptions = subscriptions.filter(s => s !== sub);

        emitIfReady();
      });

      subscriptions.push(sub);
    };

    if (!navigationRef.isReady()) {
      waitForEvent(DeviceEmitterEvents.APP_NAVIGATION_READY);
    }

    if (APP.appIsLoading) {
      waitForEvent(DeviceEmitterEvents.APP_DATA_INITIALIZED);
    }

    if (!APP.onboardingCompleted) {
      waitForEvent(DeviceEmitterEvents.APP_ONBOARDING_COMPLETED);
    }

    emitIfReady();
  };

/**
 * Checks to ensure that the App Identity is defined, else generates a new one.
 * @returns The App Identity.
 */
const initializeAppIdentity =
  (): Effect<AppIdentity> => (dispatch, getState) => {
    const {APP} = getState();
    let identity = APP.identity[APP.network];

    logManager.info('Initializing App Identity...');

    if (!identity || !Object.keys(identity).length || !identity.priv) {
      try {
        logManager.info('Generating new App Identity...');

        identity = BitAuth.generateSin();

        dispatch(AppActions.successGenerateAppIdentity(APP.network, identity));
      } catch (error) {
        logManager.error(
          'Error generating App Identity: ' + JSON.stringify(error),
        );
        dispatch(AppActions.failedGenerateAppIdentity());
      }
    }

    logManager.info('Initialized App Identity successfully.');

    return identity;
  };

/**
 * Initializes APIs for the given network and identity.
 * @param network
 * @param identity
 * @returns void
 */
const initializeApi =
  (network: Network, identity: AppIdentity): Effect =>
  () => {
    BitPayApi.init(network, identity);
    GraphQlApi.init(network, identity);
  };

/**
 * Initializes Braze content by setting up an event subscription for content
 * changes, checking for a paired user, then requesting a Braze refresh.
 *
 * The subscription will fetch latest content when it receives an update event.
 * @returns void
 */
const initializeBrazeContentCards = (): Effect => dispatch => {
  try {
    logManager.info('[Braze Content Cards] Initializing...');

    // tiny cooldown to avoid bursty repeats
    let __lastHandledAt = 0;
    const DEDUPE_MS = 2000;

    Braze.addListener(
      Braze.Events.CONTENT_CARDS_UPDATED,
      async (update: Braze.ContentCardsUpdatedEvent) => {
        // --- dedupe first (so logs stop spamming) ---
        const now = Date.now();
        if (now - __lastHandledAt < DEDUPE_MS) {
          return;
        }
        __lastHandledAt = now;

        if (Analytics.isMergingUser()) {
          logManager.debug(
            '[Braze Content Cards] Skipping Braze content cards update during user merge.',
          );
          return;
        }
        const contentCards = update.cards;

        logManager.info(
          `[Braze Content Cards] ${contentCards.length} content ${
            contentCards.length === 1 ? 'card' : 'cards'
          } fetched from Braze.`,
        );
        dispatch(AppActions.brazeContentCardsFetched(contentCards));
      },
    );

    Braze.requestContentCardsRefresh();
    logManager.info('[Braze Content Cards] Successfully initialized .');
  } catch (err) {
    const errMsg = '[Braze Content Cards] Something went wrong';

    logManager.error(errMsg);
    logManager.error(err instanceof Error ? err.message : JSON.stringify(err));
  }
};

export const isAnonymousBrazeEid = (str: string): boolean => {
  const uuidV4Regex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidV4Regex.test(str);
};

const createBrazeEid = (): Effect<string | undefined> => dispatch => {
  try {
    logManager.info('[Braze] Generating EID for BWS user...');

    const eid = uuid.v4().toString();
    dispatch(setBrazeEid(eid));

    logManager.info('[Braze] Generated EID for BWS user.');
    return eid;
  } catch (err) {
    const errMsg =
      '[Braze] Something went wrong while generating EID for BWS user.';

    logManager.error(errMsg);
    logManager.error(err instanceof Error ? err.message : JSON.stringify(err));
  }
};

/**
 * Requests a refresh for Braze content.
 * @returns void
 */
export const requestBrazeContentRefresh = (): Effect => async () => {
  if (Analytics.isMergingUser()) {
    logManager.debug('Skipping Braze content refresh during user merge.');
    return;
  }
  try {
    logManager.info('Refreshing Braze content...');

    Braze.requestContentCardsRefresh();
  } catch (err) {
    const errMsg = 'Something went wrong while refreshing Braze content.';

    logManager.error(errMsg);
    logManager.error(err instanceof Error ? err.message : JSON.stringify(err));
  }
};

export const startInAppNotification =
  (
    key: InAppNotificationMessages,
    sessionRequest: WalletKitTypes.EventArguments['session_request'],
    context: InAppNotificationContextType,
  ): Effect<Promise<void>> =>
  async (dispatch, getState: () => RootState) => {
    const store: RootState = getState();

    const _InAppNotificationMessages = {
      NEW_PENDING_REQUEST: i18n.t('New Pending Request'),
    };

    // if modal currently active dismiss and sleep to allow animation to complete before showing next
    if (store.APP.showInAppNotification) {
      dispatch(AppActions.dismissInAppNotification());
      await sleep(500);
    }

    // Translate message before show message
    const _message = _InAppNotificationMessages[key];

    dispatch(
      AppActions.showInAppNotification(context, _message, sessionRequest),
    );
  };

/**
 * Dismiss the native InAppBrowser, but only if we actually opened one via
 * openUrlWithInAppBrowser (tracked in APP.inAppBrowserOpen). Some flows (e.g.
 * Buy/Sell) render their own in-app WebView modal
 * instead of the native IAB. Calling InAppBrowser.close() unconditionally
 * (e.g. whenever a bitpay:// deep link is received) can dismiss whatever modal happens to be
 * presented at that moment - including that unrelated WebView modal - since
 * the underlying native module simply dismisses the topmost presented
 * screen rather than a specific tracked IAB session.
 */
export const dismissInAppBrowserIfOpen =
  (): Effect<void> => async (dispatch, getState) => {
    const {APP} = getState();
    if (!APP.inAppBrowserOpen) {
      logManager.debug(
        '[dismissInAppBrowserIfOpen] IAB not open, skipping close',
      );
      return;
    }
    logManager.debug(
      '[dismissInAppBrowserIfOpen] IAB is open, attempting close...',
    );
    try {
      const isAvailable = await InAppBrowser.isAvailable();
      if (isAvailable) {
        await InAppBrowser.close();
      }
    } catch (err) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        '[dismissInAppBrowserIfOpen] Error closing IAB: ' + errStr,
      );
    } finally {
      dispatch(AppActions.setInAppBrowserOpen(false));
    }
  };

const getUrlProtocolForLogs = (url: string): string => {
  try {
    return new URL(url).protocol.replace(':', '');
  } catch {
    return 'unknown';
  }
};

/**
 * Open a URL with the InAppBrowser if available, else lets the device handle the URL.
 * @param url
 * @param options
 * @returns True after the InAppBrowser session ends without error or an
 * external handler accepts the URL. False when all available handlers fail.
 */
export const openUrlWithInAppBrowser =
  (url: string, options: InAppBrowserOptions = {}): Effect<Promise<boolean>> =>
  async dispatch => {
    const urlProtocol = getUrlProtocolForLogs(url);
    let isIabAvailable = false;

    try {
      isIabAvailable = await InAppBrowser.isAvailable();
    } catch (err) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.debug('[openUrlWithInAppBrowser] Error isAvailable', errStr);
    }

    const handler = isIabAvailable ? 'InAppBrowser' : 'external app';

    try {
      logManager.info(`Opening ${urlProtocol} URL with ${handler}`);

      if (isIabAvailable) {
        try {
          dispatch(AppActions.setInAppBrowserOpen(true));
          // successfully resolves after IAB is cancelled or dismissed
          const result = await InAppBrowser.open(url, {
            // iOS options
            animated: true,
            modalEnabled: true,
            modalPresentationStyle: 'pageSheet',

            // android options
            forceCloseOnRedirection: false,
            hasBackButton: true,
            showInRecents: true,

            ...options,
          });

          dispatch(AppActions.setInAppBrowserOpen(false));
          logManager.info(`InAppBrowser closed with type: ${result.type}`);
        } catch {
          const logMsg = `Error opening ${urlProtocol} URL with ${handler}. Trying external browser.`;
          dispatch(AppActions.setInAppBrowserOpen(false));
          logManager.error(logMsg);
          // if InAppBrowser is available but InAppBrowser.open fails, will try to open an external browser
          await Linking.openURL(url);
        }
      } else {
        // successfully resolves if an installed app handles the URL,
        // or the user confirms any presented 'open' dialog
        dispatch(AppActions.setInAppBrowserOpen(false));
        await Linking.openURL(url);
      }

      return true;
    } catch {
      const logMsg = `Error opening ${urlProtocol} URL with ${handler}.`;

      dispatch(AppActions.setInAppBrowserOpen(false));
      logManager.error(logMsg);
      return false;
    }
  };

/** Returns true only when Linking.openURL succeeds. */
export const openExternalUrl =
  (url: string, fallbackToInAppBrowser = true): Effect<Promise<boolean>> =>
  async dispatch => {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      logManager.error(`Error opening ${getUrlProtocolForLogs(url)} URL.`);

      if (fallbackToInAppBrowser) {
        dispatch(openUrlWithInAppBrowser(url));
      }

      return false;
    }
  };

const trackFirstOpenEvent =
  (date: number): Effect =>
  dispatch => {
    dispatch(
      Analytics.track('First Opened App', {date}, () => {
        dispatch(setAppFirstOpenEventComplete());
      }),
    );
  };

const trackAppInstalled =
  (date: number): Effect =>
  dispatch => {
    dispatch(
      Analytics.installedApp({date}, () => {
        dispatch(setAppInstalled());
      }),
    );
  };

export const subscribePushNotifications =
  (walletClient: any, eid: string): Effect =>
  () => {
    const opts = {
      externalUserId: eid,
      platform: Platform.OS,
      packageName: 'BitPay',
      walletId: walletClient.credentials.walletId,
    };
    walletClient.pushNotificationsSubscribe(opts, (err: any) => {
      if (err) {
        logManager.error(
          'Push Notifications error subscribing: ' + JSON.stringify(err),
        );
      } else {
        logManager.info(
          'Push Notifications success subscribing: ' +
            walletClient.credentials.walletName,
        );
      }
    });
  };

export const unSubscribePushNotifications =
  (walletClient: any, eid: string): Effect =>
  () => {
    walletClient.pushNotificationsUnsubscribe(eid, (err: any) => {
      if (err) {
        logManager.error(
          'Push Notifications error unsubscribing: ' + JSON.stringify(err),
        );
      } else {
        logManager.info(
          'Push Notifications success unsubscribing: ' +
            walletClient.credentials.walletName,
        );
      }
    });
  };

export const subscribeEmailNotifications =
  (
    walletClient: any,
    prefs: {email: string; language: string; unit: string},
  ): Effect<Promise<void>> =>
  async () => {
    walletClient.savePreferences(prefs, (err: any) => {
      if (err) {
        logManager.error(
          'Email Notifications error subscribing: ' + JSON.stringify(err),
        );
      } else {
        logManager.info(
          'Email Notifications success subscribing: ' +
            walletClient.credentials.walletName,
        );
      }
    });
  };

export const unSubscribeEmailNotifications =
  (walletClient: any): Effect<Promise<void>> =>
  async () => {
    walletClient.savePreferences({email: ''}, (err: any) => {
      if (err) {
        logManager.error(
          'Email Notifications error unsubscribing: ' + JSON.stringify(err),
        );
      } else {
        logManager.info(
          'Email Notifications success unsubscribing: ' +
            walletClient.credentials.walletName,
        );
      }
    });
  };

export const checkNotificationsPermissions = async (): Promise<boolean> => {
  const {status} = await checkNotifications().catch(() => ({status: null}));
  const normalized = status?.toLowerCase?.();
  const granted =
    normalized === RESULTS.GRANTED || normalized === RESULTS.LIMITED;
  return granted;
};

export const renewSubscription = (): Effect => (dispatch, getState) => {
  const {
    WALLET: {keys},
    APP,
  } = getState();

  if (!APP.notificationsAccepted) {
    return;
  }

  logManager.debug('Renewing Push Notifications...');

  let eid = APP.brazeEid;
  if (!eid) {
    eid = dispatch(createBrazeEid());
  }

  if (eid) {
    getAllWalletClients(keys).then(walletClients => {
      walletClients.forEach(walletClient => {
        dispatch(subscribePushNotifications(walletClient, eid!));
      });
    });
  }
};

export const requestNotificationsPermissions =
  (): Effect<Promise<boolean>> => async dispatch => {
    const timeSinceBoot = await NativeModules.Timer.getRelativeTime();
    dispatch(
      AppActions.lockAuthorizedUntil(
        Number(timeSinceBoot) + LOCK_AUTHORIZED_TIME,
      ),
    );
    const {status} = await requestNotifications([
      'alert',
      'badge',
      'sound',
    ]).catch(() => ({
      status: null,
    }));

    return status?.toLowerCase() === RESULTS.GRANTED;
  };

export const setNotifications =
  (accepted: boolean): Effect =>
  (dispatch, getState) => {
    dispatch(setNotificationsAccepted(accepted));
    const value = accepted
      ? Braze.NotificationSubscriptionTypes.OPTED_IN
      : Braze.NotificationSubscriptionTypes.UNSUBSCRIBED;

    Braze.setPushNotificationSubscriptionType(value);
    const {
      WALLET: {keys},
      APP,
    } = getState();

    let eid = APP.brazeEid;
    if (eid) {
      getAllWalletClients(keys).then(walletClients => {
        if (accepted) {
          walletClients.forEach(walletClient => {
            dispatch(subscribePushNotifications(walletClient, eid!));
          });
        } else {
          walletClients.forEach(walletClient => {
            dispatch(unSubscribePushNotifications(walletClient, eid!));
          });
        }
        logManager.info('Push Notifications: ' + value);
      });
    }
  };

/**
 * Moves the BWS push notification subscriptions of every wallet from one Braze
 * EID to another (e.g. from the anonymous EID to the BitPay ID EID after
 * login). The new EID is subscribed first, only if push notifications are
 * enabled, and the old one is always unsubscribed, so BWS stops sending to a
 * Braze user that no longer exists after the merge.
 */
export const movePushNotificationsSubscription =
  (oldEid: string, newEid: string): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    if (!oldEid || !newEid || oldEid === newEid) {
      return;
    }

    try {
      const {
        WALLET: {keys},
        APP,
      } = getState();
      const walletClients = await getAllWalletClients(keys);

      walletClients.forEach(walletClient => {
        if (APP.notificationsAccepted) {
          dispatch(subscribePushNotifications(walletClient, newEid));
        }
        dispatch(unSubscribePushNotifications(walletClient, oldEid));
      });

      logManager.info(
        `[movePushNotificationsSubscription] Moved ${walletClients.length} wallet subscriptions to the new EID.`,
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        '[movePushNotificationsSubscription] Failed to move push subscriptions.',
        errMsg,
      );
    }
  };

export const setConfirmTxNotifications =
  (accepted: boolean): Effect =>
  async dispatch => {
    dispatch(setConfirmedTxAccepted(accepted));
  };

export const setAnnouncementsNotifications =
  (accepted: boolean): Effect =>
  async dispatch => {
    dispatch(setAnnouncementsAccepted(accepted));
    if (accepted) {
      Braze.addToSubscriptionGroup(OFFERS_AND_PROMOTIONS_GROUP_ID);
      Braze.addToSubscriptionGroup(PRODUCTS_UPDATES_GROUP_ID);
    } else {
      Braze.removeFromSubscriptionGroup(PRODUCTS_UPDATES_GROUP_ID);
      Braze.removeFromSubscriptionGroup(OFFERS_AND_PROMOTIONS_GROUP_ID);
    }
  };

export const setEmailNotifications =
  (accepted: boolean, email: string | null): Effect =>
  (dispatch, getState) => {
    const {
      WALLET: {keys},
      APP,
      BITPAY_ID,
    } = getState();
    const bitpayUser = BITPAY_ID.user[APP.network];

    if (accepted) {
      // When logged out from a BitPay account, but it keeps BrazeEID
      // Do not overwrite the email for the BitPay user
      if (email && !bitpayUser && isAnonymousBrazeEid(APP.brazeEid)) {
        // Only set email for anonymous users
        Braze.setEmail(email);
      }
      Braze.setEmailNotificationSubscriptionType(
        bitpayUser && bitpayUser?.verified && bitpayUser?.optInEmailMarketing
          ? Braze.NotificationSubscriptionTypes.OPTED_IN
          : Braze.NotificationSubscriptionTypes.SUBSCRIBED,
      );
      Braze.addToSubscriptionGroup(OFFERS_AND_PROMOTIONS_GROUP_ID);
      Braze.addToSubscriptionGroup(PRODUCTS_UPDATES_GROUP_ID);
    } else {
      Braze.setEmailNotificationSubscriptionType(
        Braze.NotificationSubscriptionTypes.UNSUBSCRIBED,
      );
      Braze.removeFromSubscriptionGroup(PRODUCTS_UPDATES_GROUP_ID);
      Braze.removeFromSubscriptionGroup(OFFERS_AND_PROMOTIONS_GROUP_ID);
    }

    const _email = accepted ? email : null;
    dispatch(setEmailNotificationsAccepted(accepted, _email));

    // Subscribe to incoming transaction notifications
    getAllWalletClients(keys).then(walletClients => {
      if (accepted && email) {
        const prefs = {
          email,
          language: APP.defaultLanguage,
          unit: 'btc', // deprecated
        };
        walletClients.forEach(walletClient => {
          dispatch(subscribeEmailNotifications(walletClient, prefs));
        });
      } else {
        walletClients.forEach(walletClient => {
          dispatch(unSubscribeEmailNotifications(walletClient));
        });
      }
    });
  };

const _createWalletAddress = debounce(
  async (dispatch, wallet) => {
    dispatch(createWalletAddress({wallet, newAddress: true}));
  },
  5000,
  {leading: true, trailing: false},
);

const createWalletStatusUpdate = () =>
  throttle(async (dispatch, keyObj, wallet) => {
    await dispatch(startUpdateWalletStatus({key: keyObj, wallet, force: true}));
    dispatch(updatePortfolioBalance());
    DeviceEventEmitter.emit(DeviceEmitterEvents.WALLET_LOAD_HISTORY);
  }, 5000);

const walletStatusUpdates: {
  [walletId: string]: ReturnType<typeof createWalletStatusUpdate>;
} = {};

const _startUpdateWalletStatus = (
  dispatch: AppDispatch,
  keyObj: Key,
  wallet: Wallet,
) => {
  walletStatusUpdates[wallet.id] ??= createWalletStatusUpdate();
  walletStatusUpdates[wallet.id](dispatch, keyObj, wallet);
};

const _setScanFinishedForWallet = async (
  dispatch: AppDispatch,
  key: Key,
  wallet: Wallet,
) => {
  dispatch(
    setWalletScanning({
      keyId: key.id,
      walletId: wallet.credentials.walletId,
      isScanning: false,
    }),
  );
  await dispatch(startGetRates({force: true}));
  await dispatch(startUpdateWalletStatus({key, wallet, force: true}));
  await sleep(1000);
  await dispatch(updatePortfolioBalance());
};

export const handleBwsEvent =
  (response: SilentPushEventObj): Effect =>
  async (dispatch, getState) => {
    const {
      WALLET: {keys},
    } = getState();
    if (response && response.walletId) {
      const {wallet, keyId} = await findWalletByIdHashed(
        keys,
        response.walletId,
        response.tokenAddress,
      );
      if (!wallet || !keyId) {
        return;
      }

      if (!wallet.credentials.walletId) {
        return;
      }

      // TODO showInappNotification(data);

      const keyObj = await findKeyByKeyId(keyId, keys);

      switch (response.notification_type) {
        case 'ScanFinished':
          _setScanFinishedForWallet(dispatch, keyObj, wallet);
          break;
        case 'NewAddress':
          _createWalletAddress(dispatch, wallet);
          break;
        case 'TxProposalAcceptedBy':
        case 'TxProposalRejectedBy':
        case 'TxProposalRemoved':
        case 'NewOutgoingTx':
        case 'NewTxProposal':
        case 'TxConfirmation':
        case 'IncomingTxConfirmed':
          _startUpdateWalletStatus(dispatch, keyObj, wallet);
          break;
        case 'NewIncomingTx':
          Analytics.track('Funded Wallet', {
            walletType: wallet.credentials.addressType,
            cryptoType: wallet.credentials.coin,
            cryptoAmount: true,
          });
          _startUpdateWalletStatus(dispatch, keyObj, wallet);
          break;
      }
    }
  };

export const resetAllSettings = (): Effect<Promise<void>> => async dispatch => {
  try {
    await dispatch(AppActions.setColorScheme('unspecified'));
    await dispatch(AppActions.toggleHideAllBalances(false));
    // Reset AltCurrency before Show Portfolio repopulates so the fresh run uses USD.
    await dispatch(
      AppActions.setDefaultAltCurrency({isoCode: 'USD', name: 'US Dollar'}),
    );
    await dispatch(
      setShowPortfolioValueWithRuntimeReset(true, {
        throwOnRuntimeClearFailure: true,
      }),
    );
    dispatch(FormatKeyBalances());
    await dispatch(updatePortfolioBalance());
    // Reset Default Language
    await dispatch(AppActions.setDefaultLanguage('en'));
    await dispatch(WalletActions.setUseUnconfirmedFunds(false));
    await dispatch(WalletActions.setCustomizeNonce(false));
    await dispatch(WalletActions.setQueuedTransactions(false));
    await dispatch(WalletActions.setEnableReplaceByFee(false));
    logManager.info('Reset all settings');
    return Promise.resolve();
  } catch (error) {
    return Promise.reject(error);
  }
};

export const getRouteParam = (url: string, param: string) => {
  const path = url.replace(APP_DEEPLINK_PREFIX, '');
  const state = getStateFromPath(path);
  if (!state?.routes.length) {
    return undefined;
  }
  const route = state.routes[0];
  const routeParam = (((route.params as any) || {})[param] || '').toLowerCase();
  return routeParam;
};

export const incomingShopLink =
  (url: string): Effect<{merchantName: string} | undefined> =>
  (_, getState) => {
    const {SHOP_CATALOG} = getState();
    const availableGiftCards = getAvailableGiftCards(
      SHOP_CATALOG.availableCardMap,
    );
    const integrations = Object.values(
      SHOP_CATALOG.integrations,
    ) as DirectIntegrationApiObject[];
    const categories = getCategoriesWithIntegrations(
      Object.values(SHOP_CATALOG.categoriesAndCurations.categories),
      integrations,
    );

    const path = url.replace(APP_DEEPLINK_PREFIX, '');
    const state = getStateFromPath(path);
    if (!state?.routes.length) {
      return undefined;
    }
    const route = state.routes[0];
    const merchantName = getRouteParam(url, 'merchant');
    const categoryName = getRouteParam(url, 'category');

    if (!['giftcard', 'shoponline', 'billpay'].includes(route.name)) {
      return undefined;
    }

    if (route.name === 'giftcard') {
      const cardConfig = availableGiftCards.find(
        gc => gc.name.toLowerCase() === merchantName,
      );

      if (cardConfig) {
        navigationRef.navigate('BuyGiftCard', {
          cardConfig,
        });
      } else {
        navigationRef.navigate('Tabs', {
          screen: 'Shop',
          params: {
            screen: ShopScreens.HOME,
            params: {
              screen: ShopTabs.GIFT_CARDS,
            },
          },
        });
      }
    } else if (route.name === 'shoponline') {
      const directIntegration = integrations.find(
        i => i.displayName.toLowerCase() === merchantName,
      );
      const category = categories.find(
        c => c.displayName.toLowerCase() === categoryName,
      );

      if (category) {
        navigationRef.navigate(MerchantScreens.MERCHANT_CATEGORY, {
          category,
          integrations: category.integrations,
        });
      } else if (directIntegration) {
        navigationRef.navigate(MerchantScreens.MERCHANT_DETAILS, {
          directIntegration,
        });
      } else {
        navigationRef.navigate('Tabs', {
          screen: 'Shop',
          params: {
            screen: ShopScreens.HOME,
            params: {
              screen: ShopTabs.SHOP_ONLINE,
            },
          },
        });
      }
    } else if (route.name === 'billpay') {
      navigationRef.navigate('Tabs', {
        screen: 'Bills',
      });
    }
    return {merchantName};
  };

export const TOKEN_WALLET_LOOKUP_TIMEOUT = 3000;
export const TOKEN_WALLET_LOOKUP_INTERVAL = 500;

export const getCloudBackupKeys = (keys: Record<string, Key>): Key[] =>
  Object.values(keys)
    .filter(
      key =>
        !key.isReadOnly &&
        !key.wallets.some(wallet => wallet.pendingTssSession) &&
        (isTSSKey(key) ||
          !!(key.properties?.mnemonic || key.properties?.mnemonicEncrypted)),
    )
    .sort(
      (a, b) =>
        Number(!!a.cloudBackupTimestamp) - Number(!!b.cloudBackupTimestamp),
    );

export const openKeyBackup = (key: Key) => {
  if (isTSSKey(key)) {
    navigationRef.navigate(WalletScreens.BACKUP_SHARED_KEY, {
      context: 'backupExistingTSSKey',
      key,
    });
    return;
  }
  navigationRef.navigate(WalletScreens.BACKUP_ONBOARDING, {
    keyId: key.id,
    context: 'home',
  });
};

export const incomingLink =
  (url: string): Effect<boolean> =>
  (dispatch, getState) => {
    const [fullPath, fullParams] = url
      .replace(APP_DEEPLINK_PREFIX, '')
      .split('?');
    const pathSegments = (fullPath || '').split('/');
    const params = (fullParams || '').split('&').reduce((paramMap, kvp) => {
      const [k, v] = kvp.split('=');
      paramMap[k] = v;
      return paramMap;
    }, {} as Record<string, string | undefined>) as any;

    const pathInfo = dispatch(incomingShopLink(url));

    if (pathInfo) {
      return true;
    }

    let handler: (() => void) | null = null;

    if (pathSegments[0] === 'feedback') {
      if (pathSegments[1] === 'rate') {
        handler = () => {
          setTimeout(() => {
            dispatch(requestInAppReview());
          }, 500);
        };
      }
    } else if (pathSegments[0] === 'connections') {
      const redirectTo = pathSegments[1];

      handler = async () => {
        navigationRef.navigate(RootStacks.TABS, {
          screen: TabsScreens.SETTINGS,
        });
        await sleep(800);
        navigationRef.navigate(SettingsScreens.SETTINGS_DETAILS, {
          initialRoute: 'Connections',
          redirectTo,
        });
      };
    } else if (pathSegments[0] === 'wallet') {
      if (pathSegments[1] === 'create') {
        handler = () => {
          navigationRef.navigate(WalletScreens.CREATION_OPTIONS, params);
        };
      } else if (params.walletId) {
        handler = async () => {
          const {
            WALLET: {keys},
          } = getState();
          const {wallet, keyId} = await findWalletByIdHashed(
            keys,
            params.walletId,
            null,
          );

          if (!wallet || !keyId) {
            return;
          }

          const tokenAddress =
            params.tokenAddress && params.tokenAddress !== 'null'
              ? params.tokenAddress
              : undefined;
          const txid =
            params.txid && params.txid !== 'null' ? params.txid : undefined;

          let targetWallet = wallet;

          if (tokenAddress) {
            const tokenWalletId = buildTokenWalletId(
              wallet.credentials.walletId,
              tokenAddress,
            );
            const findTokenWallet = () =>
              findByTokenWalletId(
                getState().WALLET.keys[keyId]?.wallets,
                tokenWalletId,
                (w: Wallet) => w.credentials.walletId,
              );

            let tokenWallet = findTokenWallet();

            for (
              let waited = 0;
              !tokenWallet && waited < TOKEN_WALLET_LOOKUP_TIMEOUT;
              waited += TOKEN_WALLET_LOOKUP_INTERVAL
            ) {
              await sleep(TOKEN_WALLET_LOOKUP_INTERVAL);
              tokenWallet = findTokenWallet();
            }

            if (!tokenWallet) {
              const selectedAccountAddress = wallet.receiveAddress;

              if (selectedAccountAddress) {
                logManager.info(
                  'Deeplink: token wallet not found. Opening the account.',
                );
                navigationRef.navigate(WalletScreens.ACCOUNT_DETAILS, {
                  keyId,
                  selectedAccountAddress,
                  isSvmAccount: IsSVMChain(wallet.credentials.chain),
                });
                return;
              }

              logManager.info(
                'Deeplink: token wallet not found and the wallet has no receive address. Opening the wallet.',
              );
            } else {
              targetWallet = tokenWallet;
            }
          }

          navigationRef.navigate(WalletScreens.WALLET_DETAILS, {
            key: getState().WALLET.keys[keyId] || keys[keyId],
            walletId: targetWallet.credentials.walletId,
            copayerId: targetWallet.credentials.copayerId,
            txid,
          });
        };
      }
    } else if (pathSegments[0] === 'exchange-rate') {
      handler = () => {
        navigationRef.navigate(RootStacks.TABS, {
          screen: TabsScreens.HOME,
          params,
        });
      };
    } else if (pathSegments[0] === 'email-opt-in') {
      handler = () => {
        navigationRef.navigate(
          NotificationsSettingsScreens.EMAIL_NOTIFICATIONS,
        );
      };
    } else if (pathSegments[0] === 'push-opt-in') {
      handler = () => {
        navigationRef.navigate(NotificationsSettingsScreens.PUSH_NOTIFICATIONS);
      };
    } else if (pathSegments[0] === 'cloud-backup') {
      handler = () => {
        const keys = getCloudBackupKeys(getState().WALLET.keys);
        if (keys.length > 1) {
          navigationRef.navigate(
            RootStacks.TABS,
            {
              screen: TabsScreens.HOME,
              params: {chooseCloudBackupKey: true},
            },
            {pop: true},
          );
        } else if (keys.length === 1) {
          openKeyBackup(keys[0]);
        }
      };
    }

    if (handler) {
      const {APP} = getState();
      const {appIsReadyForDeeplinking} = APP;

      if (appIsReadyForDeeplinking) {
        handler();
      } else {
        const subscription = DeviceEventEmitter.addListener(
          DeviceEmitterEvents.APP_READY_FOR_DEEPLINKS,
          () => {
            subscription.remove();
            handler?.();
          },
        );
      }

      return true;
    }

    return false;
  };

export const shareApp = (): Effect<Promise<void>> => async dispatch => {
  try {
    let message = t(
      'Spend and control your cryptocurrency by downloading the app.',
      {APP_NAME},
    );

    if (Platform.OS !== 'ios') {
      message = `${message} ${DOWNLOAD_BITPAY_URL}`;
    }
    await dispatch(shareNative({message, url: DOWNLOAD_BITPAY_URL}));
  } catch (err) {
    let errorStr;
    if (err instanceof Error) {
      errorStr = err.message;
    } else {
      errorStr = JSON.stringify(err);
    }
    logManager.error(`failed [shareApp]: ${errorStr}`);
  }
};

export const checkFaceIdPermissions = async () => {
  // only supported by iOS
  if (Platform.OS !== 'ios') {
    return;
  }
  // Workaround for Desktop App (Apple Silicon)
  if (isNotMobile) {
    return;
  }
  const status = await check(PERMISSIONS.IOS.FACE_ID).catch(() => ({
    status: null,
  }));

  if (status === RESULTS.GRANTED) {
    return;
  }
  const requestStatus = await request(PERMISSIONS.IOS.FACE_ID).catch(() => ({
    status: null,
  }));
  switch (requestStatus) {
    case RESULTS.UNAVAILABLE:
      throw new Error('Biometric is not available on this device');
    case RESULTS.BLOCKED:
      throw new Error('Biometric is blocked on this device');
    case RESULTS.LIMITED:
      throw new Error('Biometric is limited on this device');
    case RESULTS.DENIED:
      throw new Error('Biometric is denied on this device');
    case RESULTS.GRANTED:
    default:
      return;
  }
};

export const isVersionUpdated =
  (currentVersion: string, savedVersion: string): Effect<Promise<boolean>> =>
  async () => {
    const verifyTagFormat = (tag: string) => {
      const regex = /^v?\d+\.\d+\.\d+$/i;
      return regex.exec(tag);
    };

    const formatTagNumber = (tag: string) => {
      const formattedNumber = tag.replace(/^v/i, '').split('.');
      return {
        major: +formattedNumber[0],
        minor: +formattedNumber[1],
        patch: +formattedNumber[2],
      };
    };

    if (!verifyTagFormat(currentVersion)) {
      logManager.error(
        'Cannot verify the format of version tag: ' + currentVersion,
      );
    }
    if (!verifyTagFormat(savedVersion)) {
      logManager.error(
        'Cannot verify the format of the saved version tag: ' + savedVersion,
      );
    }

    const current = formatTagNumber(currentVersion);
    const saved = formatTagNumber(savedVersion);
    if (saved.major === current.major && saved.minor === current.minor) {
      return true;
    }

    return false;
  };

export const saveUserFeedback =
  (rate: FeedbackRateType, version: string, sent: boolean): Effect<any> =>
  dispatch => {
    dispatch(
      setUserFeedback({
        time: moment().unix(),
        version,
        sent,
        rate,
      }),
    );
  };

export const shortcutListener =
  (item: ShortcutItem, navigation: NavigationProp<any>): Effect<void> =>
  dispatch => {
    const {type} = item || {};
    switch (type) {
      case 'buy':
        dispatch(goToBuyCrypto());
        return;
      case 'sell':
        dispatch(goToSellCrypto());
        return;
      case 'swap':
        dispatch(goToSwapCrypto());
        return;
      case 'send':
        dispatch(sendCrypto('Shortcut'));
        return;
      case 'receive':
        dispatch(receiveCrypto(navigation, 'Shortcut'));
        return;
      case 'share':
        dispatch(shareApp());
        return;
    }
  };

/**
 * Requests an in-app review UI from the device. Due to review quotas set by
 * Apple/Google, request is not guaranteed to be granted and it is possible
 * that nothing will be presented to the user.
 *
 * @returns
 */
export const requestInAppReview = (): Effect<Promise<void>> => async () => {
  try {
    // Whether the device supports app ratings
    const isAvailable = InAppReview.isAvailable();

    if (!isAvailable) {
      logManager.debug('In-app review not available.');
      return;
    }

    logManager.debug('Requesting in-app review...');

    // Android - true means the user finished or closed the review flow successfully, but does not indicate if the user left a review
    // iOS - true means the rating flow was launched successfully, but does not indicate if the user left a review
    const hasFlowFinishedSuccessfully = await InAppReview.RequestInAppReview();

    logManager.debug(
      `In-app review completed successfully: ${!!hasFlowFinishedSuccessfully}`,
    );
  } catch (e: any) {
    logManager.debug(
      `Failed to request in-app review: ${e?.message || JSON.stringify(e)}`,
    );
  }
};

export const joinWaitlist =
  (email: string, attribute: string, context: 'bill-pay'): Effect =>
  async (dispatch, getState) => {
    try {
      const {APP} = getState();
      const network = APP.network as Network;
      const session = await AuthApi.fetchSession(network);
      const baseUrl = BASE_BITPAY_URLS[network];

      const config = {
        headers: {
          'x-csrf-token': session.csrfToken,
        },
      };
      const data = {
        email,
        attribute,
      };

      await axios.post(`${baseUrl}/marketing/marketingOptIn`, data, config);
      switch (context) {
        case 'bill-pay':
          dispatch(ShopActions.isJoinedWaitlist(true));
          break;
      }
    } catch (err) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(`Error joining waitlist: ${errStr}`);
      throw err;
    }
  };

export const migrateShopCatalog = (): Effect => (dispatch, getState) => {
  try {
    const {SHOP_CATALOG, SHOP} = getState();
    if (!SHOP_CATALOG.shopMigrationComplete && SHOP.supportedCardMap) {
      dispatch(
        successFetchCatalog({
          availableCardMap: SHOP.availableCardMap,
          supportedCardMap: SHOP.supportedCardMap,
          categoriesAndCurations: SHOP.categoriesAndCurations,
          integrations: SHOP.integrations,
        }),
      );
      dispatch(clearedShopCatalogFields());
      dispatch(setShopMigrationComplete());
      logManager.info(
        'Migrated shop tab catalog fields from SHOP store to SHOP_CATALOG store.',
      );
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : JSON.stringify(err);
    logManager.error(
      `Error migrating shop tab catalog fields from SHOP store to SHOP_CATALOG store: ${errorMsg}`,
    );
  }
};

// Fingerprints the device and submits the event to SumSub. Network and the BitPay ID token
// come from state; callers pass only the event fields.
export const submitDeviceEvent =
  (
    params: Omit<DeviceEventParams, 'network' | 'apiToken'>,
  ): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    const {APP, BITPAY_ID} = getState();
    const authenticated = !!BITPAY_ID.apiToken[APP.network];
    try {
      const visitorId = await submitFishermanDeviceEvent({
        ...params,
        network: APP.network,
        // Undefined before login, which routes to the public (rate limited) variant.
        apiToken: BITPAY_ID.apiToken[APP.network],
      });
      console.log(`[SumSub DI] '${params.event}' visitorId:`, visitorId);
      dispatch(
        Analytics.track('SumSub DI', {
          deviceEvent: params.event,
          authenticated,
          success: true,
          hasVisitorId: !!visitorId,
        }),
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        `[SumSub] Device Intelligence event '${params.event}' failed: ${errorMsg}`,
      );
      dispatch(
        Analytics.track('SumSub DI', {
          deviceEvent: params.event,
          authenticated,
          success: false,
        }),
      );
    }
  };
