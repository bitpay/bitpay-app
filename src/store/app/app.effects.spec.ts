const mockStartWalletStoreInit = jest.fn();
const mockGetLocationData = jest.fn();
const mockCleanupDisabledSessionLogs = jest.fn(() => Promise.resolve());
const mockHasSessionLogsCleanupRun = jest.fn(() => false);

jest.mock('react-native', () => ({
  DeviceEventEmitter: {
    addListener: jest.fn(() => ({remove: jest.fn()})),
    emit: jest.fn(),
  },
  Linking: {
    addEventListener: jest.fn(() => ({remove: jest.fn()})),
    getInitialURL: jest.fn(() => Promise.resolve(null)),
    openURL: jest.fn(),
  },
  NativeModules: {
    Timer: {getRelativeTime: jest.fn(() => Promise.resolve('1000'))},
  },
  Platform: {OS: 'ios', select: jest.fn(options => options?.ios)},
  Share: {share: jest.fn()},
}));

jest.mock('@braze/react-native-sdk', () => ({
  addListener: jest.fn(),
  Events: {CONTENT_CARDS_UPDATED: 'CONTENT_CARDS_UPDATED'},
  requestContentCardsRefresh: jest.fn(),
  NotificationSubscriptionTypes: {SUBSCRIBED: 'subscribed'},
  setPushNotificationSubscriptionType: jest.fn(),
  setEmailNotificationSubscriptionType: jest.fn(),
  addToSubscriptionGroup: jest.fn(),
}));

jest.mock('react-native-bootsplash', () => ({hide: jest.fn()}));
jest.mock('../../utils/deviceIntegrity', () => ({
  getDeviceIntegrity: jest.fn(() => ({
    isCompromised: false,
    hookDetected: false,
    mockLocationEnabled: false,
    reason: null,
  })),
  reportDeviceIntegrityToSentry: jest.fn(),
}));
jest.mock('../wallet-secrets/wallet-secrets.effects', () => ({
  migrateWalletSecrets: jest.fn(() => async () => {}),
}));
jest.mock('../persistor', () => ({flushPersistor: jest.fn()}));
jest.mock('../backup/fs-backup', () => ({
  removePersistRootBackups: jest.fn(() => Promise.resolve()),
  resumePersistRootBackups: jest.fn(() => Promise.resolve()),
}));
jest.mock('react-native-in-app-review', () => ({}));
jest.mock('react-native-inappbrowser-reborn', () => ({
  __esModule: true,
  default: {
    isAvailable: jest.fn(),
    open: jest.fn(),
  },
}));
jest.mock('react-native-permissions', () => ({
  check: jest.fn(),
  checkNotifications: jest.fn(),
  PERMISSIONS: {},
  request: jest.fn(),
  requestNotifications: jest.fn(),
  RESULTS: {GRANTED: 'granted', DENIED: 'denied', BLOCKED: 'blocked'},
}));
jest.mock('react-native-quick-actions', () => ({
  clearShortcutItems: jest.fn(),
  popInitialAction: jest.fn(() => Promise.resolve(null)),
  setShortcutItems: jest.fn(),
}));
jest.mock('react-native-uuid', () => ({v4: jest.fn(() => 'uuid')}));
jest.mock('react-native-ssl-public-key-pinning', () => ({
  initializeSslPinning: jest.fn(() => Promise.resolve()),
  isSslPinningAvailable: jest.fn(() => false),
}));
jest.mock('@reown/walletkit', () => ({WalletKitTypes: {}}));
jest.mock('i18next', () => ({
  default: {t: jest.fn((value: string) => value)},
  t: jest.fn((value: string) => value),
}));

jest.mock('bitauth', () => ({generateSin: jest.fn(() => ({priv: 'priv'}))}));
jest.mock('axios', () => ({}));
jest.mock('../../api/bitpay', () => ({init: jest.fn()}));
jest.mock('../../api/graphql', () => ({init: jest.fn()}));
jest.mock('../../api/user', () => ({}));
jest.mock('../../api/auth', () => ({}));

jest.mock('../../constants', () => ({
  Network: {mainnet: 'livenet', testnet: 'testnet'},
}));
jest.mock('../../constants/config', () => ({
  APP_DEEPLINK_PREFIX: 'bitpay://',
  APP_NAME: 'BitPay',
  APP_VERSION: 'test',
  BASE_BITPAY_URLS: {},
  DOWNLOAD_BITPAY_URL: 'https://example.test',
}));
jest.mock('../../constants/device-emitter-events', () => ({
  DeviceEmitterEvents: {
    APP_DATA_INITIALIZED: 'APP_DATA_INITIALIZED',
    APP_INIT_COMPLETED: 'APP_INIT_COMPLETED',
    APP_NAVIGATION_READY: 'APP_NAVIGATION_READY',
    APP_ONBOARDING_COMPLETED: 'APP_ONBOARDING_COMPLETED',
    APP_READY_FOR_DEEPLINKS: 'APP_READY_FOR_DEEPLINKS',
  },
}));
jest.mock('../../constants/shortcuts', () => ({getShortcutList: () => []}));
jest.mock('../../constants/currencies', () => ({
  getBaseEVMAccountCreationCoinsAndTokens: jest.fn(() => []),
  getBaseSVMAccountCreationCoinsAndTokens: jest.fn(() => []),
}));

jest.mock('@react-navigation/native', () => ({
  getStateFromPath: jest.fn(),
}));
jest.mock('../../navigation/tabs/TabsStack', () => ({
  TabsScreens: {HOME: 'Home'},
}));
jest.mock('../../navigation/wallet/WalletGroup', () => ({
  WalletScreens: {
    ACCOUNT_DETAILS: 'AccountDetails',
    WALLET_DETAILS: 'WalletDetails',
  },
}));
jest.mock('../../navigation/tabs/shop/merchant/MerchantGroup', () => ({
  MerchantScreens: {},
}));
jest.mock('../../navigation/tabs/shop/ShopHome', () => ({ShopTabs: {}}));
jest.mock('../../navigation/tabs/shop/ShopStack', () => ({ShopScreens: {}}));
jest.mock('../../navigation/tabs/settings/SettingsGroup', () => ({
  SettingsScreens: {},
}));
jest.mock(
  '../../navigation/tabs/settings/notifications/NotificationsGroup',
  () => ({
    NotificationsSettingsScreens: {},
  }),
);
jest.mock(
  '../../components/modal/in-app-notification/InAppNotification',
  () => ({InAppNotificationMessages: {}}),
);
jest.mock('../../components/styled/Containers', () => ({isNotMobile: false}));

jest.mock('../../Root', () => ({
  navigationRef: {isReady: jest.fn(() => true), navigate: jest.fn()},
  RootStacks: {TABS: 'Tabs'},
}));
jest.mock('../../navigation/NavigationService', () => ({
  navigationRef: {isReady: jest.fn(() => true), navigate: jest.fn()},
}));

jest.mock('../../utils/axios', () => ({isAxiosError: jest.fn(() => false)}));
jest.mock('../../utils/helper-methods', () => ({
  sleep: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../utils/hooks', () => ({}));
jest.mock('../wallet/utils/currency', () => ({
  IsSVMChain: jest.fn(() => false),
}));

jest.mock('../wallet/effects', () => ({
  startAddEDDSAKey: jest.fn(() => ({type: 'START_ADD_EDDSA_KEY'})),
  startGetRates: jest.fn(() => ({type: 'START_GET_RATES'})),
  startMigration: jest.fn(() => ({type: 'START_MIGRATION'})),
}));
jest.mock('../wallet/effects/init/init', () => ({
  startWalletStoreInit: (...args: any[]) => mockStartWalletStoreInit(...args),
}));
jest.mock('../wallet/effects/status/status', () => ({
  FormatKeyBalances: jest.fn(() => ({type: 'FORMAT_KEY_BALANCES'})),
  startUpdateAllKeyAndWalletStatus: jest.fn(() => ({
    type: 'START_UPDATE_ALL_KEY_AND_WALLET_STATUS',
  })),
  startUpdateWalletStatus: jest.fn(() => ({
    type: 'START_UPDATE_WALLET_STATUS',
  })),
}));
jest.mock('../wallet/effects/address/address', () => ({
  createWalletAddress: jest.fn(() => ({type: 'CREATE_WALLET_ADDRESS'})),
}));
jest.mock('../wallet/effects/currencies/currencies', () => ({
  startCustomTokensMigration: jest.fn(() => ({
    type: 'START_CUSTOM_TOKENS_MIGRATION',
  })),
  startPolMigration: jest.fn(() => ({type: 'START_POL_MIGRATION'})),
}));
jest.mock('../wallet/utils/wallet', () => ({
  findKeyByKeyId: jest.fn(),
  findWalletByIdHashed: jest.fn(),
  getAllWalletClients: jest.fn(() => []),
}));
jest.mock('../wallet/wallet.actions', () => ({
  setCustomTokensMigrationComplete: jest.fn(() => ({
    type: 'SET_CUSTOM_TOKENS_MIGRATION_COMPLETE',
  })),
  setPolygonMigrationComplete: jest.fn(() => ({
    type: 'SET_POLYGON_MIGRATION_COMPLETE',
  })),
  setWalletScanning: jest.fn(() => ({type: 'SET_WALLET_SCANNING'})),
  updatePortfolioBalance: jest.fn(() => ({type: 'UPDATE_PORTFOLIO_BALANCE'})),
}));
jest.mock('../wallet', () => ({WalletActions: {}}));

jest.mock('../vault-runtime', () => ({
  readVaultTransferRecord: jest.fn(() => null),
  vaultLegacySourceExists: jest.fn(),
}));

jest.mock('../analytics/analytics.effects', () => ({
  Analytics: {
    initialize: jest.fn(() => ({type: 'ANALYTICS_INITIALIZE'})),
    identify: jest.fn(() => ({type: 'ANALYTICS_IDENTIFY'})),
    isMergingUser: jest.fn(() => false),
    track: jest.fn(() => ({type: 'ANALYTICS_TRACK'})),
  },
}));
jest.mock('../bitpay-id', () => ({BitPayIdEffects: {}}));
jest.mock('../sumsub', () => ({
  SumSubEffects: {startGetKycStatus: jest.fn(() => ({type: 'GET_KYC_STATUS'}))},
}));
jest.mock('../zenledger', () => ({
  zenledgerInitialize: jest.fn(() => ({type: 'ZENLEDGER_INITIALIZE'})),
}));
jest.mock('../location', () => ({
  LocationEffects: {
    getLocationData: (...args: any[]) => mockGetLocationData(...args),
  },
}));
jest.mock('../wallet-connect-v2/wallet-connect-v2.effects', () => ({
  walletConnectV2Init: jest.fn(() => ({type: 'WALLET_CONNECT_INIT'})),
}));
jest.mock('../external-services/external-services.effects', () => ({
  prefetchExternalServicesData: jest.fn(() => ({
    type: 'PREFETCH_EXTERNAL_SERVICES',
  })),
}));
jest.mock('../buy-crypto/buy-crypto.effects', () => ({
  goToBuyCrypto: jest.fn(),
}));
jest.mock('../sell-crypto/sell-crypto.effects', () => ({
  goToSellCrypto: jest.fn(),
}));
jest.mock('../swap-crypto/swap-crypto.effects', () => ({
  goToSwapCrypto: jest.fn(),
}));
jest.mock('../wallet/effects/send/send', () => ({
  receiveCrypto: jest.fn(),
  sendCrypto: jest.fn(),
}));

jest.mock('../contact/contact.actions', () => ({
  setContactBridgeUsdcMigrationComplete: jest.fn(() => ({
    type: 'SET_CONTACT_BRIDGE_USDC_MIGRATION_COMPLETE',
  })),
  setContactMigrationComplete: jest.fn(() => ({
    type: 'SET_CONTACT_MIGRATION_COMPLETE',
  })),
  setContactMigrationCompleteV2: jest.fn(() => ({
    type: 'SET_CONTACT_MIGRATION_COMPLETE_V2',
  })),
  setContactTokenAddressMigrationComplete: jest.fn(() => ({
    type: 'SET_CONTACT_TOKEN_ADDRESS_MIGRATION_COMPLETE',
  })),
}));
jest.mock('../contact/contact.effects', () => ({
  startContactBridgeUsdcMigration: jest.fn(() => ({
    type: 'START_CONTACT_BRIDGE_USDC_MIGRATION',
  })),
  startContactMigration: jest.fn(() => ({type: 'START_CONTACT_MIGRATION'})),
  startContactPolMigration: jest.fn(() => ({
    type: 'START_CONTACT_POL_MIGRATION',
  })),
  startContactTokenAddressMigration: jest.fn(() => ({
    type: 'START_CONTACT_TOKEN_ADDRESS_MIGRATION',
  })),
  startContactV2Migration: jest.fn(() => ({
    type: 'START_CONTACT_V2_MIGRATION',
  })),
}));
jest.mock('../shop-catalog', () => ({
  getAvailableGiftCards: jest.fn(),
  getCategoriesWithIntegrations: jest.fn(),
}));
jest.mock('../shop-catalog/shop-catalog.actions', () => ({
  setShopMigrationComplete: jest.fn(() => ({type: 'SET_SHOP_MIGRATION'})),
  successFetchCatalog: jest.fn(payload => ({
    payload,
    type: 'SUCCESS_FETCH_CATALOG',
  })),
}));
jest.mock('../shop/shop.actions', () => ({
  clearedShopCatalogFields: jest.fn(() => ({type: 'CLEARED_SHOP_CATALOG'})),
}));
jest.mock('./showPortfolio.effects', () => ({
  setShowPortfolioValueWithRuntimeReset: jest.fn(),
}));

jest.mock('./app.actions', () => ({
  appInitCompleted: jest.fn(() => ({type: 'APP_INIT_COMPLETED'})),
  appIsReadyForDeeplinking: jest.fn(() => ({type: 'APP_READY'})),
  failedAppInit: jest.fn(() => ({type: 'FAILED_APP_INIT'})),
  failedGenerateAppIdentity: jest.fn(() => ({type: 'FAILED_IDENTITY'})),
  lockAuthorizedUntil: jest.fn(payload => ({
    payload,
    type: 'LOCK_AUTHORIZED_UNTIL',
  })),
  setAnnouncementsAccepted: jest.fn(() => ({type: 'SET_ANNOUNCEMENTS'})),
  setAppFirstOpenEventComplete: jest.fn(() => ({type: 'SET_FIRST_OPEN_DONE'})),
  setAppFirstOpenEventDate: jest.fn(date => ({
    date,
    type: 'SET_FIRST_OPEN_DATE',
  })),
  setAppInstalled: jest.fn(() => ({type: 'SET_APP_INSTALLED'})),
  pushSubscriptionsSynced: jest.fn(eid => ({type: 'PUSH_SYNCED', eid})),
  setBrazeEid: jest.fn(eid => ({eid, type: 'SET_BRAZE_EID'})),
  setConfirmedTxAccepted: jest.fn(() => ({type: 'SET_CONFIRMED_TX'})),
  setEDDSAKeyMigrationComplete: jest.fn(() => ({type: 'SET_EDDSA_DONE'})),
  setEmailNotificationsAccepted: jest.fn(() => ({type: 'SET_EMAIL_NOTIFS'})),
  setInAppBrowserOpen: jest.fn(payload => ({
    payload,
    type: 'SET_IN_APP_BROWSER_OPEN',
  })),
  setMigrationComplete: jest.fn(() => ({type: 'SET_MIGRATION_DONE'})),
  setNotificationsAccepted: jest.fn(() => ({type: 'SET_NOTIFS'})),
  setUserFeedback: jest.fn(() => ({type: 'SET_USER_FEEDBACK'})),
  showBlur: jest.fn(value => ({payload: value, type: 'SHOW_BLUR'})),
  successAppInit: jest.fn(() => ({type: 'SUCCESS_APP_INIT'})),
  successGenerateAppIdentity: jest.fn((network, identity) => ({
    identity,
    network,
    type: 'SUCCESS_IDENTITY',
  })),
}));

jest.mock('../../managers/LogManager', () => ({
  logManager: {
    debug: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  },
}));
jest.mock('../../utils/sessionLogs', () => ({
  cleanupDisabledSessionLogs: (...args: any[]) =>
    mockCleanupDisabledSessionLogs(...args),
  hasSessionLogsCleanupRun: (...args: any[]) =>
    mockHasSessionLogsCleanupRun(...args),
}));

import {
  handleBwsEvent,
  incomingLink,
  syncWalletPushSubscriptions,
  renewSubscription,
  openExternalUrl,
  openUrlWithInAppBrowser,
  requestNotificationsPermissions,
  setNotifications,
  setEmailNotifications,
  startAppInit,
  TOKEN_WALLET_LOOKUP_INTERVAL,
  TOKEN_WALLET_LOOKUP_TIMEOUT,
} from './app.effects';
import {logManager} from '../../managers/LogManager';
import {sleep} from '../../utils/helper-methods';
import {DeviceEventEmitter, Linking} from 'react-native';
import {requestNotifications, RESULTS} from 'react-native-permissions';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import {navigationRef} from '../../Root';
import {
  findKeyByKeyId,
  findWalletByIdHashed,
  getAllWalletClients,
} from '../wallet/utils/wallet';
import {startUpdateWalletStatus} from '../wallet/effects/status/status';
import {migrateWalletSecrets} from '../wallet-secrets/wallet-secrets.effects';
import {flushPersistor} from '../persistor';
import {
  removePersistRootBackups,
  resumePersistRootBackups,
} from '../backup/fs-backup';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, reject, resolve};
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const makeState = () =>
  ({
    APP: {
      appFirstOpenData: {
        firstOpenDate: 1,
        firstOpenEventComplete: true,
      },
      appInstalled: true,
      appIsLoading: true,
      brazeEid: 'eid',
      colorScheme: 'light',
      defaultAltCurrency: {isoCode: 'USD'},
      EDDSAKeyMigrationCompleteV2: true,
      identity: {livenet: {priv: 'priv'}},
      migrationComplete: true,
      network: 'livenet',
      onboardingCompleted: true,
    },
    BITPAY_ID: {apiToken: {livenet: undefined}},
    CONTACT: {
      contactBridgeUsdcMigrationComplete: true,
      contactMigrationComplete: true,
      contactMigrationCompleteV2: true,
      contactTokenAddressMigrationComplete: true,
    },
    SHOP: {},
    SHOP_CATALOG: {shopMigrationComplete: true},
    WALLET: {
      customTokensMigrationComplete: true,
      keys: {},
      polygonMigrationComplete: true,
    },
  } as any);

describe('requestNotificationsPermissions', () => {
  const request = (dispatch = jest.fn()) =>
    requestNotificationsPermissions()(dispatch, jest.fn(), undefined as any);

  beforeEach(() => {
    (requestNotifications as jest.Mock).mockReset();
  });

  it('extends the lock window before the system prompt makes the app inactive', async () => {
    const dispatch = jest.fn();
    (requestNotifications as jest.Mock).mockResolvedValueOnce({
      status: RESULTS.GRANTED,
    });

    await request(dispatch);

    expect(dispatch).toHaveBeenCalledWith({
      payload: 1020,
      type: 'LOCK_AUTHORIZED_UNTIL',
    });
    expect(dispatch.mock.invocationCallOrder[0]).toBeLessThan(
      (requestNotifications as jest.Mock).mock.invocationCallOrder[0],
    );
  });

  it.each([
    [RESULTS.GRANTED, true],
    [RESULTS.DENIED, false],
    [RESULTS.BLOCKED, false],
  ])('resolves %s notifications as %s', async (status, accepted) => {
    (requestNotifications as jest.Mock).mockResolvedValueOnce({status});

    await expect(request()).resolves.toBe(accepted);

    expect(requestNotifications).toHaveBeenCalledWith([
      'alert',
      'badge',
      'sound',
    ]);
  });

  it('resolves false when the native notification request rejects', async () => {
    (requestNotifications as jest.Mock).mockRejectedValueOnce(
      new Error('Native notification request failed'),
    );

    await expect(request()).resolves.toBe(false);

    expect(requestNotifications).toHaveBeenCalledWith([
      'alert',
      'badge',
      'sound',
    ]);
  });
});

describe('startAppInit', () => {
  const originalDev = global.__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    global.__DEV__ = false;
    mockHasSessionLogsCleanupRun.mockReturnValue(false);
    mockStartWalletStoreInit.mockResolvedValue({walletInitSuccess: true});
    mockGetLocationData.mockResolvedValue(undefined);
  });

  afterEach(() => {
    global.__DEV__ = originalDev;
  });

  it('does not wait for wallet store init before completing app init', async () => {
    const walletInit = deferred<{walletInitSuccess: boolean}>();
    const locationData = deferred<void>();
    mockStartWalletStoreInit.mockReturnValue(walletInit.promise);
    mockGetLocationData.mockReturnValue(locationData.promise);

    const actions: any[] = [];
    const dispatch = jest.fn(action => {
      actions.push(action);
      return action;
    });
    const getState = jest.fn(makeState);

    const initPromise = startAppInit()(dispatch, getState, undefined as any);
    await flushMicrotasks();

    expect(mockStartWalletStoreInit).toHaveBeenCalledTimes(1);
    expect(actions).toContainEqual({type: 'SUCCESS_APP_INIT'});
    expect(actions).toContainEqual({type: 'APP_INIT_COMPLETED'});

    walletInit.resolve({walletInitSuccess: true});
    locationData.resolve();
    await initPromise;

    expect(mockCleanupDisabledSessionLogs).toHaveBeenCalledTimes(1);
  });

  it('retries persisted push cleanup after wallet initialization even with push disabled', async () => {
    const state = makeState();
    state.APP.pendingPushEids = ['old'];
    state.APP.notificationsAccepted = false;
    const walletInit = deferred<{walletInitSuccess: boolean}>();
    mockStartWalletStoreInit.mockReturnValue(walletInit.promise);
    const wallet = {
      pushNotificationsUnsubscribe: jest.fn((_eid, done) => done()),
    };
    (getAllWalletClients as jest.Mock).mockResolvedValueOnce([wallet]);
    const getState = () => state;
    const dispatch: any = (action: any) =>
      typeof action === 'function'
        ? action(dispatch, getState, undefined)
        : action;
    await startAppInit()(dispatch, getState, undefined);
    expect(wallet.pushNotificationsUnsubscribe).not.toHaveBeenCalled();
    walletInit.resolve({walletInitSuccess: true});
    await new Promise(resolve => setImmediate(resolve));
    expect(wallet.pushNotificationsUnsubscribe).toHaveBeenCalledWith(
      'old',
      expect.any(Function),
    );
  });

  it('runs the startup device-integrity report only once startup has settled', async () => {
    const {getDeviceIntegrity} = jest.requireMock(
      '../../utils/deviceIntegrity',
    );
    const startupSignals = jest.requireActual('../../utils/startupSignals');
    startupSignals.resetStartupSignalsForTests();
    const dispatch = jest.fn(action =>
      typeof action === 'function'
        ? action(dispatch, jest.fn(makeState), undefined)
        : action,
    );

    await startAppInit()(dispatch, jest.fn(makeState), undefined as any);
    expect(getDeviceIntegrity).not.toHaveBeenCalled();

    startupSignals.markFirstScreenShown();
    await new Promise(resolve => setTimeout(resolve, 10));
    await flushMicrotasks();

    expect(getDeviceIntegrity).toHaveBeenCalledTimes(1);
  });

  it('does not clean session logs again after the production cleanup has run', async () => {
    mockHasSessionLogsCleanupRun.mockReturnValue(true);
    const dispatch = jest.fn(action => action);

    await startAppInit()(dispatch, jest.fn(makeState), undefined as any);

    expect(mockCleanupDisabledSessionLogs).not.toHaveBeenCalled();
  });

  it('does not run the production session log cleanup in DEV', async () => {
    global.__DEV__ = true;
    const dispatch = jest.fn(action => action);

    await startAppInit()(dispatch, jest.fn(makeState), undefined as any);

    expect(mockHasSessionLogsCleanupRun).not.toHaveBeenCalled();
    expect(mockCleanupDisabledSessionLogs).not.toHaveBeenCalled();
  });

  it('migrates the wallet secrets before starting the wallet store', async () => {
    const migration = deferred<void>();
    const walletInit = deferred<{walletInitSuccess: boolean}>();
    const locationData = deferred<void>();
    mockStartWalletStoreInit.mockReturnValue(walletInit.promise);
    mockGetLocationData.mockReturnValue(locationData.promise);
    (migrateWalletSecrets as jest.Mock).mockReturnValueOnce(migration.promise);

    const initPromise = startAppInit()(
      jest.fn(action => action) as any,
      jest.fn(makeState),
      undefined as any,
    );
    await flushMicrotasks();

    expect(mockStartWalletStoreInit).not.toHaveBeenCalled();
    migration.resolve();
    await flushMicrotasks();
    expect(mockStartWalletStoreInit).toHaveBeenCalledTimes(1);
    expect(migrateWalletSecrets).toHaveBeenCalledWith(
      flushPersistor,
      removePersistRootBackups,
      resumePersistRootBackups,
    );
    expect(
      (migrateWalletSecrets as jest.Mock).mock.invocationCallOrder[0],
    ).toBeLessThan(mockStartWalletStoreInit.mock.invocationCallOrder[0]);

    walletInit.resolve({walletInitSuccess: true});
    locationData.resolve();
    await initPromise;
  });
});

const resetUrlMocks = () => {
  jest.clearAllMocks();
  (Linking.openURL as jest.Mock).mockReset();
  (InAppBrowser.isAvailable as jest.Mock).mockReset();
  (InAppBrowser.open as jest.Mock).mockReset();
};

describe('openUrlWithInAppBrowser', () => {
  beforeEach(resetUrlMocks);

  it('resolves true after the in app browser session ends', async () => {
    const browserSession = deferred<{type: string}>();
    const onOpen = jest.fn();
    (InAppBrowser.isAvailable as jest.Mock).mockResolvedValue(true);
    (InAppBrowser.open as jest.Mock).mockReturnValue(browserSession.promise);

    const didOpenPromise = openUrlWithInAppBrowser('https://bitpay.com')(
      jest.fn(),
      jest.fn(),
      undefined as any,
    );
    didOpenPromise.then(onOpen);
    await flushMicrotasks();

    expect(onOpen).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();

    browserSession.resolve({type: 'dismiss'});

    await expect(didOpenPromise).resolves.toBe(true);
  });

  it('returns true when the in app browser fails but the external handler opens the url', async () => {
    (InAppBrowser.isAvailable as jest.Mock).mockResolvedValue(true);
    (InAppBrowser.open as jest.Mock).mockRejectedValue(
      new Error('No activity'),
    );
    (Linking.openURL as jest.Mock).mockResolvedValue(true);

    const didOpen = await openUrlWithInAppBrowser('https://bitpay.com')(
      jest.fn(),
      jest.fn(),
      undefined as any,
    );

    expect(didOpen).toBe(true);
    expect(InAppBrowser.open).toHaveBeenCalledWith(
      'https://bitpay.com',
      expect.any(Object),
    );
    expect(Linking.openURL).toHaveBeenCalledWith('https://bitpay.com');
  });

  it('returns false when the in app browser and external handler fail without exposing the url', async () => {
    const url =
      'https://CLAIM-CODE.merchant.example/redeem/SIGNED-TOKEN?signature=SECRET';
    const openError = new Error(`Unable to open URL: ${url}`);
    (InAppBrowser.isAvailable as jest.Mock).mockResolvedValue(true);
    (InAppBrowser.open as jest.Mock).mockRejectedValue(openError);
    (Linking.openURL as jest.Mock).mockRejectedValue(openError);

    const didOpen = await openUrlWithInAppBrowser(url)(
      jest.fn(),
      jest.fn(),
      undefined as any,
    );

    const logs = [
      ...(logManager.info as jest.Mock).mock.calls,
      ...(logManager.error as jest.Mock).mock.calls,
    ]
      .flat()
      .join(' ')
      .toLowerCase();
    expect(didOpen).toBe(false);
    expect(InAppBrowser.open).toHaveBeenCalledWith(url, expect.any(Object));
    expect(logs).toContain('https');
    expect(logs).not.toContain('claim-code');
    expect(logs).not.toContain('signed-token');
    expect(logs).not.toContain('secret');
  });

  it('returns false when only the external handler is available and it fails', async () => {
    (InAppBrowser.isAvailable as jest.Mock).mockResolvedValue(false);
    (Linking.openURL as jest.Mock).mockRejectedValue(
      new Error('Unable to open URL: https://bitpay.com'),
    );

    const didOpen = await openUrlWithInAppBrowser('https://bitpay.com')(
      jest.fn(),
      jest.fn(),
      undefined as any,
    );

    expect(didOpen).toBe(false);
    expect(InAppBrowser.open).not.toHaveBeenCalled();
  });
});

describe('openExternalUrl', () => {
  beforeEach(resetUrlMocks);

  it('does not fall back when the device opens the url', async () => {
    (Linking.openURL as jest.Mock).mockResolvedValue(true);
    const dispatch = jest.fn();

    const didOpen = await openExternalUrl('https://bitpay.com')(
      dispatch,
      jest.fn(),
      undefined as any,
    );

    expect(didOpen).toBe(true);
    expect(Linking.openURL).toHaveBeenCalledWith('https://bitpay.com');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('falls back to the in app browser when the device rejects', async () => {
    (Linking.openURL as jest.Mock).mockRejectedValue(
      new Error('Unable to open URL: https://bitpay.com'),
    );
    const dispatch = jest.fn();

    const didOpen = await openExternalUrl('https://bitpay.com')(
      dispatch,
      jest.fn(),
      undefined as any,
    );

    expect(didOpen).toBe(false);
    expect(dispatch).toHaveBeenCalledWith(expect.any(Function));
  });

  it('returns false without falling back and redacts sensitive url data', async () => {
    const url =
      'https://CLAIM-CODE.merchant.example/redeem/SIGNED-TOKEN?signature=SECRET';
    (Linking.openURL as jest.Mock).mockRejectedValue(
      new Error(`Unable to open URL: ${url}`),
    );
    const dispatch = jest.fn();

    const didOpen = await openExternalUrl(url, false)(
      dispatch,
      jest.fn(),
      undefined as any,
    );

    expect(didOpen).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
    expect(logManager.error).toHaveBeenCalledWith('Error opening https URL.');

    const logs = [
      ...(logManager.info as jest.Mock).mock.calls,
      ...(logManager.error as jest.Mock).mock.calls,
    ]
      .flat()
      .join(' ')
      .toLowerCase();
    expect(logs).toContain('https');
    expect(logs).not.toContain('claim-code');
    expect(logs).not.toContain('signed-token');
    expect(logs).not.toContain('secret');
  });
});

describe('incomingLink', () => {
  const walletId = 'wallet-1';
  const baseWallet = {
    credentials: {walletId, copayerId: 'copayer-1', chain: 'eth'},
    receiveAddress: '0xBaseAddress',
  };
  const tokenWallet = {
    credentials: {walletId: `${walletId}-0xtoken`, copayerId: 'copayer-1'},
  };
  const key = {id: 'key-1', wallets: [baseWallet, tokenWallet]};

  const makeDeeplinkState = () =>
    ({
      ...makeState(),
      APP: {...makeState().APP, appIsReadyForDeeplinking: true},
      SHOP_CATALOG: {
        availableCardMap: {},
        categoriesAndCurations: {categories: {}},
        integrations: {},
      },
      WALLET: {keys: {'key-1': key}},
    } as any);

  const runIncomingLink = async (
    url: string,
    stateFactory = makeDeeplinkState,
  ) => {
    const getState = jest.fn(stateFactory);
    const dispatch: any = jest.fn(action =>
      typeof action === 'function' ? action(dispatch, getState) : action,
    );
    const handled = incomingLink(url)(dispatch, getState, undefined as any);
    await flushMicrotasks();
    return handled;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (findWalletByIdHashed as jest.Mock).mockResolvedValue({
      wallet: baseWallet,
      keyId: 'key-1',
    });
  });

  it('timestamps an alert locally before waiting for navigation', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1700000090000);
    try {
      const state = makeDeeplinkState();
      state.APP.appIsReadyForDeeplinking = false;
      await runIncomingLink(
        'bitpay://exchange-rate?currencyAbbreviation=btc&notification_type=price_alert&thresholdPct=0.1&direction=down&sentAt=1700000000000&openedAt=1',
        () => state,
      );
      expect(navigationRef.navigate).not.toHaveBeenCalled();
      now.mockReturnValue(1700000150000);
      const [, ready] = (
        DeviceEventEmitter.addListener as jest.Mock
      ).mock.calls.find(([event]) => event === 'APP_READY_FOR_DEEPLINKS')!;
      ready();
      expect(navigationRef.navigate).toHaveBeenCalledWith('Tabs', {
        screen: 'Home',
        params: {
          exchangeRateLink: expect.objectContaining({
            thresholdPct: '0.1',
            direction: 'down',
            sentAt: '1700000000000',
            openedAt: 1700000090000,
          }),
        },
      });
    } finally {
      now.mockRestore();
    }
  });

  it('opens the wallet on the transaction the notification refers to', async () => {
    const handled = await runIncomingLink(
      'bitpay://wallet?walletId=hashed&tokenAddress=null&multisigContractAddress=null&copayerId=hashedCopayer&notification_type=NewIncomingTx&txid=tx-1&title=Funds received&body=You received 0.1 BTC',
    );

    expect(handled).toBe(true);
    expect(navigationRef.navigate).toHaveBeenCalledWith('WalletDetails', {
      key,
      walletId,
      copayerId: 'copayer-1',
      txid: 'tx-1',
    });
  });

  it('opens the token wallet when the notification carries a tokenAddress', async () => {
    await runIncomingLink(
      'bitpay://wallet?walletId=hashed&tokenAddress=0xTokEn&copayerId=hashedCopayer&notification_type=NewIncomingTx&txid=tx-2',
    );

    expect(navigationRef.navigate).toHaveBeenCalledWith('WalletDetails', {
      key,
      walletId: tokenWallet.credentials.walletId,
      copayerId: 'copayer-1',
      txid: 'tx-2',
    });
  });

  it('opens the token wallet whose mint casing matches the notification', async () => {
    const mint = 'So11111111111111111111111111111111111111112';
    const lookalikeTokenWallet = {
      credentials: {
        walletId: `${walletId}-${mint.toLowerCase()}`,
        copayerId: 'copayer-1',
      },
    };
    const svmTokenWallet = {
      credentials: {walletId: `${walletId}-${mint}`, copayerId: 'copayer-1'},
    };
    const svmKey = {
      id: 'key-1',
      wallets: [baseWallet, lookalikeTokenWallet, svmTokenWallet],
    };

    await runIncomingLink(
      `bitpay://wallet?walletId=hashed&tokenAddress=${mint}&copayerId=hashedCopayer&notification_type=NewIncomingTx&txid=tx-7`,
      () =>
        ({
          ...makeDeeplinkState(),
          WALLET: {keys: {'key-1': svmKey}},
        } as any),
    );

    expect(navigationRef.navigate).toHaveBeenCalledWith('WalletDetails', {
      key: svmKey,
      walletId: svmTokenWallet.credentials.walletId,
      copayerId: 'copayer-1',
      txid: 'tx-7',
    });
  });

  it('opens the wallet details with no transaction when the notification carries no txid', async () => {
    await runIncomingLink(
      'bitpay://wallet?walletId=hashed&tokenAddress=null&copayerId=hashedCopayer&notification_type=NewOutgoingTx&txid=null',
    );

    expect(navigationRef.navigate).toHaveBeenCalledWith('WalletDetails', {
      key,
      walletId,
      copayerId: 'copayer-1',
      txid: undefined,
    });
  });

  it('does not navigate when the wallet is not found', async () => {
    (findWalletByIdHashed as jest.Mock).mockResolvedValue({
      wallet: undefined,
      keyId: undefined,
    });

    await runIncomingLink('bitpay://wallet?walletId=hashed&txid=tx-3');

    expect(navigationRef.navigate).not.toHaveBeenCalled();
  });

  describe('when the token wallet has not been created yet', () => {
    const baseOnlyKey = {id: 'key-1', wallets: [baseWallet]};
    const maxLookups =
      TOKEN_WALLET_LOOKUP_TIMEOUT / TOKEN_WALLET_LOOKUP_INTERVAL;

    const flushLookups = async () => {
      for (let i = 0; i <= maxLookups * 4; i++) {
        await flushMicrotasks();
      }
    };

    it('waits for the token wallet to be created and then opens it', async () => {
      let stateReads = 0;

      const handled = await runIncomingLink(
        'bitpay://wallet?walletId=hashed&tokenAddress=0xTokEn&copayerId=hashedCopayer&notification_type=NewIncomingTx&txid=tx-4',
        () => {
          stateReads += 1;
          return {
            ...makeDeeplinkState(),
            WALLET: {keys: {'key-1': stateReads > 6 ? key : baseOnlyKey}},
          } as any;
        },
      );
      await flushLookups();

      expect(handled).toBe(true);
      expect(sleep).toHaveBeenCalledWith(TOKEN_WALLET_LOOKUP_INTERVAL);
      expect(navigationRef.navigate).toHaveBeenCalledWith('WalletDetails', {
        key,
        walletId: tokenWallet.credentials.walletId,
        copayerId: 'copayer-1',
        txid: 'tx-4',
      });
    });

    it('opens the account instead of the base wallet when the token wallet never shows up', async () => {
      await runIncomingLink(
        'bitpay://wallet?walletId=hashed&tokenAddress=0xTokEn&copayerId=hashedCopayer&notification_type=NewIncomingTx&txid=tx-5',
        () =>
          ({
            ...makeDeeplinkState(),
            WALLET: {keys: {'key-1': baseOnlyKey}},
          } as any),
      );
      await flushLookups();

      expect(sleep).toHaveBeenCalledTimes(maxLookups);
      expect(navigationRef.navigate).toHaveBeenCalledWith('AccountDetails', {
        keyId: 'key-1',
        selectedAccountAddress: '0xBaseAddress',
        isSvmAccount: false,
      });
    });

    it('opens the base wallet when the account has no receive address yet', async () => {
      const addressLessWallet = {credentials: baseWallet.credentials};
      const addressLessKey = {id: 'key-1', wallets: [addressLessWallet]};
      (findWalletByIdHashed as jest.Mock).mockResolvedValue({
        wallet: addressLessWallet,
        keyId: 'key-1',
      });

      await runIncomingLink(
        'bitpay://wallet?walletId=hashed&tokenAddress=0xTokEn&copayerId=hashedCopayer&notification_type=NewIncomingTx&txid=tx-6',
        () =>
          ({
            ...makeDeeplinkState(),
            WALLET: {keys: {'key-1': addressLessKey}},
          } as any),
      );
      await flushLookups();

      expect(navigationRef.navigate).toHaveBeenCalledWith('WalletDetails', {
        key: addressLessKey,
        walletId,
        copayerId: 'copayer-1',
        txid: 'tx-6',
      });
      expect(navigationRef.navigate).not.toHaveBeenCalledWith(
        'AccountDetails',
        expect.anything(),
      );
    });
  });
});

it('does not send stale email preferences to a wallet that loads after logout', async () => {
  const state = makeState();
  state.BITPAY_ID.user = {livenet: {eid: 'A'}};
  state.APP.emailNotifications = {accepted: true, email: 'a@example.test'};
  const wallet = {savePreferences: jest.fn()};
  const wallets = deferred<(typeof wallet)[]>();
  (getAllWalletClients as jest.Mock).mockReturnValueOnce(wallets.promise);
  const dispatch: any = (action: any) =>
    typeof action === 'function' ? action(dispatch, () => state) : action;
  dispatch(setEmailNotifications(true, 'a@example.test'));
  state.BITPAY_ID.user.livenet = null;
  state.APP.emailNotifications = {accepted: false, email: null};
  wallets.resolve([wallet]);
  await flushMicrotasks();
  expect(wallet.savePreferences).not.toHaveBeenCalled();
});

describe('wallet push subscriptions', () => {
  const makeWalletClient = (walletId: string) => ({
    credentials: {walletId, walletName: walletId},
    pushNotificationsSubscribe: jest.fn((_opts: any, cb: any) => cb()),
    pushNotificationsUnsubscribe: jest.fn((_eid: string, cb: any) => cb()),
  });

  const setup = (accepted = true) => {
    const state = makeState();
    state.APP = {
      ...state.APP,
      brazeEid: 'B',
      pendingPushEids: ['A'],
      notificationsAccepted: accepted,
    };
    const getState = () => state;
    const confirmed = jest.fn();
    const dispatch: any = (action: any) => {
      if (typeof action === 'function')
        return action(dispatch, getState, undefined);
      if (action?.type === 'PUSH_SYNCED') {
        confirmed(action.eid);
        state.APP = {...state.APP, pendingPushEids: []};
      }
      return action;
    };
    const sync = () => dispatch(syncWalletPushSubscriptions());
    return {state, dispatch, confirmed, sync};
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (getAllWalletClients as jest.Mock).mockReset();
  });

  it('waits for every subscribe and unsubscribe before confirming a move', async () => {
    const {sync, confirmed} = setup();
    const wallets = [makeWalletClient('w1'), makeWalletClient('w2')];
    (getAllWalletClients as jest.Mock).mockResolvedValue(wallets);
    const subscribed = deferred<void>();
    const unsubscribed = deferred<void>();
    wallets[0].pushNotificationsSubscribe.mockImplementationOnce((_, done) =>
      subscribed.promise.then(() => done()),
    );
    wallets[1].pushNotificationsUnsubscribe.mockImplementationOnce((_, done) =>
      unsubscribed.promise.then(() => done()),
    );
    const moving = sync();
    await flushMicrotasks();
    for (const wallet of wallets) {
      expect(wallet.pushNotificationsSubscribe).toHaveBeenCalledWith(
        expect.objectContaining({
          externalUserId: 'B',
          walletId: wallet.credentials.walletId,
        }),
        expect.any(Function),
      );
      expect(wallet.pushNotificationsUnsubscribe).toHaveBeenCalledWith(
        'A',
        expect.any(Function),
      );
    }
    expect(confirmed).not.toHaveBeenCalled();
    subscribed.resolve();
    await flushMicrotasks();
    expect(confirmed).not.toHaveBeenCalled();
    unsubscribed.resolve();
    await moving;
    expect(confirmed).toHaveBeenCalledWith('B');
  });

  it.each([
    'pushNotificationsSubscribe',
    'pushNotificationsUnsubscribe',
  ] as const)(
    'retries after a failed %s and removes the old destination even if subscribe failed',
    async operation => {
      const {sync, confirmed, dispatch, state} = setup();
      const wallet = makeWalletClient('w');
      (getAllWalletClients as jest.Mock).mockResolvedValue([wallet]);
      wallet[operation].mockImplementationOnce((_, done) =>
        done(new Error('offline')),
      );
      await sync();
      expect(wallet.pushNotificationsUnsubscribe).toHaveBeenCalledWith(
        'A',
        expect.any(Function),
      );
      expect(confirmed).not.toHaveBeenCalled();
      expect(state.APP.pendingPushEids).toEqual(['A']);
      dispatch(renewSubscription());
      await new Promise(resolve => setImmediate(resolve));
      expect(wallet.pushNotificationsUnsubscribe).toHaveBeenCalledTimes(2);
      expect(confirmed).toHaveBeenCalledWith('B');
    },
  );

  it('uses the latest destination and preference when wallet loading finishes', async () => {
    const {sync, state, confirmed} = setup();
    const wallet = makeWalletClient('w');
    const loading = deferred<(typeof wallet)[]>();
    (getAllWalletClients as jest.Mock).mockReturnValueOnce(loading.promise);
    const task = sync();
    await flushMicrotasks();
    state.APP = {
      ...state.APP,
      brazeEid: 'C',
      pendingPushEids: ['A', 'B'],
      notificationsAccepted: false,
    };
    loading.resolve([wallet]);
    await task;
    expect(wallet.pushNotificationsSubscribe).not.toHaveBeenCalled();
    expect(
      wallet.pushNotificationsUnsubscribe.mock.calls.map(([eid]) => eid),
    ).toEqual(['A', 'B']);
    expect(confirmed).toHaveBeenCalledWith('C');
  });

  it('also unsubscribes the current destination on explicit opt-out', async () => {
    const {dispatch, confirmed} = setup(false);
    const wallet = makeWalletClient('w');
    (getAllWalletClients as jest.Mock).mockResolvedValue([wallet]);
    dispatch(setNotifications(false));
    await new Promise(resolve => setImmediate(resolve));
    expect(wallet.pushNotificationsSubscribe).not.toHaveBeenCalled();
    expect(
      wallet.pushNotificationsUnsubscribe.mock.calls.map(([eid]) => eid),
    ).toEqual(['B', 'A']);
    expect(confirmed).toHaveBeenCalledWith('B');
  });

  it('finishes an in-flight move before cleaning up all prior accounts for the next login', async () => {
    const {sync, state, confirmed} = setup();
    const wallet = makeWalletClient('w');
    (getAllWalletClients as jest.Mock).mockResolvedValue([wallet]);
    const ack = deferred<void>();
    wallet.pushNotificationsSubscribe.mockImplementationOnce((_, done) =>
      ack.promise.then(() => done()),
    );
    const first = sync();
    await flushMicrotasks();
    state.APP = {...state.APP, brazeEid: 'C', pendingPushEids: ['A', 'B']};
    const second = sync();
    await flushMicrotasks();
    expect(wallet.pushNotificationsSubscribe).toHaveBeenCalledTimes(1);
    ack.resolve();
    await Promise.all([first, second]);
    expect(confirmed.mock.calls).toEqual([['C']]);
    expect(
      wallet.pushNotificationsSubscribe.mock.calls.map(
        ([opts]) => opts.externalUserId,
      ),
    ).toEqual(['B', 'C']);
    expect(
      wallet.pushNotificationsUnsubscribe.mock.calls.map(([old]) => old),
    ).toEqual(['A', 'A', 'B']);
  });

  it('does nothing without a destination', async () => {
    const {state, sync, confirmed} = setup();
    state.APP.brazeEid = undefined;
    const wallet = makeWalletClient('w');
    (getAllWalletClients as jest.Mock).mockResolvedValue([wallet]);
    await sync();
    expect(wallet.pushNotificationsSubscribe).not.toHaveBeenCalled();
    expect(wallet.pushNotificationsUnsubscribe).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it('keeps pending destinations when no wallet client is available yet', async () => {
    const {sync, confirmed} = setup();
    (getAllWalletClients as jest.Mock).mockResolvedValueOnce([]);
    await sync();
    expect(confirmed).not.toHaveBeenCalled();
  });

  it('leaves cleanup pending if loading wallets fails', async () => {
    const {sync, confirmed} = setup();
    (getAllWalletClients as jest.Mock).mockRejectedValue(new Error('boom'));
    await expect(sync()).resolves.toBeUndefined();
    expect(confirmed).not.toHaveBeenCalled();
    expect(logManager.error).toHaveBeenCalledWith(
      '[syncWalletPushSubscriptions] Failed to update wallet subscriptions.',
      'boom',
    );
  });
});

describe('handleBwsEvent', () => {
  const key = {id: 'key-1'};
  const makeWallet = (id: string) => ({
    id,
    keyId: 'key-1',
    credentials: {walletId: id, addressType: 'P2PKH', coin: 'eth'},
  });

  const runBwsEvent = async (
    wallet: ReturnType<typeof makeWallet>,
    notification_type: string,
  ) => {
    (findWalletByIdHashed as jest.Mock).mockResolvedValue({
      wallet,
      keyId: 'key-1',
    });
    const getState = jest.fn(() => ({WALLET: {keys: {'key-1': key}}} as any));
    const dispatch: any = jest.fn(action =>
      typeof action === 'function' ? action(dispatch, getState) : action,
    );
    await handleBwsEvent({walletId: 'hashed', notification_type})(
      dispatch,
      getState,
      undefined as any,
    );
    await flushMicrotasks();
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    (findKeyByKeyId as jest.Mock).mockResolvedValue(key);
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('refreshes the wallet again when the incoming tx confirms inside the throttle window', async () => {
    const wallet = makeWallet('wallet-1');

    await runBwsEvent(wallet, 'NewIncomingTx');
    await runBwsEvent(wallet, 'IncomingTxConfirmed');
    expect(startUpdateWalletStatus).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5000);
    expect(startUpdateWalletStatus).toHaveBeenCalledTimes(2);
  });

  it('keeps refreshing the wallet while events keep arriving', async () => {
    const wallet = makeWallet('wallet-4');

    for (let i = 0; i < 6; i++) {
      await runBwsEvent(wallet, 'TxConfirmation');
      jest.advanceTimersByTime(1000);
    }

    expect(startUpdateWalletStatus).toHaveBeenCalledTimes(2);
  });

  it('refreshes each wallet when events for different wallets arrive together', async () => {
    const first = makeWallet('wallet-2');
    const second = makeWallet('wallet-3');

    await runBwsEvent(first, 'TxConfirmation');
    await runBwsEvent(second, 'TxConfirmation');

    expect(startUpdateWalletStatus).toHaveBeenCalledWith(
      expect.objectContaining({wallet: first}),
    );
    expect(startUpdateWalletStatus).toHaveBeenCalledWith(
      expect.objectContaining({wallet: second}),
    );
  });
});
