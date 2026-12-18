import i18n from 'i18next';
import {EventSubscription} from 'react-native';
import {ContentCard} from '@braze/react-native-sdk';
import {AltCurrenciesRowProps} from '../../components/list/AltCurrenciesRow';
import {BottomNotificationConfig} from '../../components/modal/bottom-notification/BottomNotification';
import {PinModalConfig} from '../../components/modal/pin/PinModal';
import {Network} from '../../constants';
import {
  APP_NETWORK,
  APP_VERSION,
  BASE_BITPAY_URLS,
} from '../../constants/config';
import {SettingsListType} from '../../navigation/tabs/settings/SettingsRoot';
import {DecryptPasswordConfig} from '../../navigation/wallet/components/DecryptEnterPasswordModal';
import {
  AppColorScheme,
  AppIdentity,
  HomeCarouselConfig,
  HomeCarouselLayoutType,
  InAppNotificationContextType,
  OnboardingKeyStatus,
} from './app.models';
import {AppActionType, AppActionTypes} from './app.types';
import {uniqBy} from '../../utils/array';
import {BiometricModalConfig} from '../../components/modal/biometric/BiometricModal';
import {FeedbackRateType} from '../../navigation/tabs/settings/about/screens/SendFeedback';
import moment from 'moment';
import {WalletKitTypes} from '@reown/walletkit';
import {SupportedChains} from '../../constants/currencies';
import {ChainSelectorConfig} from '../../components/modal/chain-selector/ChainSelector';
import {LocalAssetsDropdown} from '../../components/list/AssetsByChainRow';

export const appReduxPersistBlackList: Array<keyof AppState> = [
  'activeModalId',
  'appIsLoading',
  'appWasInit',
  'biometricModalConfig',
  'brazeContentCardSubscription',
  'failedAppInit',
  'inAppBrowserOpen',
  'inAppNotificationData',
  'lockAuthorizedUntil',
  'homeChartRemountNonce',
  'pinModalConfig',
  'showBiometricModal',
  'showBottomNotificationModal',
  'bottomNotificationModalConfig',
  'showChainSelectorModal',
  'chainSelectorModalConfig',
  'showDecryptPasswordModal',
  'showInAppNotification',
  'showWalletConnectStartModal',
  'showPinModal',
  'selectedLocalChainFilterOption',
  'tokensDataLoaded',
  'showArchaxBanner',
  'hasViewedTSSOnboarding',
  'showKycGetVerifiedModal',
  'kycGetVerifiedModalShown',
  'onboardingKeyStatus',
];

export type ModalId =
  | 'enterEncryptionPassword'
  | 'sheetModal'
  | 'ongoingProcess'
  | 'pin'
  | 'inAppNotification'
  | 'inAppMessage'
  | 'backupBusy';

export type FeedbackType = {
  time: number;
  version: string;
  sent: boolean;
  rate: FeedbackRateType;
};

export type AppFirstOpenData = {
  firstOpenEventComplete: boolean;
  firstOpenDate: number | undefined;
};

export interface AppState {
  identity: {
    [key in Network]: AppIdentity;
  };
  network: Network;
  baseBitPayURL: string;
  /**
   * Whether the app is still initializing data.
   */
  appIsLoading: boolean;

  /**
   * Whether the app is done initializing data and animations are complete.
   */
  appWasInit: boolean;
  /**
   * Whether app has completed a set of conditions before handling deeplinks/deferred deeplinks.
   */
  appIsReadyForDeeplinking: boolean;
  appFirstOpenData: AppFirstOpenData;
  vaultMigrationStatusSignature?: string;
  appInstalled: boolean;
  userFeedback: FeedbackType;
  onboardingCompleted: boolean;
  showWalletConnectStartModal: boolean;
  inAppMessageData: string | undefined;
  showInAppNotification: boolean;
  inAppNotificationData:
    | {
        context: InAppNotificationContextType;
        message: string;
        request?: WalletKitTypes.EventArguments['session_request'];
      }
    | undefined;
  showBottomNotificationModal: boolean;
  bottomNotificationModalConfig: BottomNotificationConfig | undefined;
  showChainSelectorModal: boolean;
  chainSelectorModalConfig: ChainSelectorConfig | undefined;
  notificationsAccepted: boolean;
  notificationsInteractionDone: boolean;
  confirmedTxAccepted: boolean;
  announcementsAccepted: boolean;
  pinInteractionDone: boolean;
  emailNotifications: {
    accepted: boolean;
    email: string | null;
  };
  showOnboardingFinishModal: boolean;
  showDecryptPasswordModal: boolean;
  decryptPasswordConfig: DecryptPasswordConfig | undefined;
  showPinModal: boolean;
  pinModalConfig: PinModalConfig | undefined;
  pinLockActive: boolean;
  currentPin: string | undefined;
  currentSalt: string | undefined;
  pinBannedUntil: number | undefined;
  pinFailedAttempts: number;
  showBlur: boolean;
  colorScheme: AppColorScheme;
  defaultLanguage: string;
  showPortfolioValue: boolean;
  hideAllBalances: boolean;
  brazeContentCardSubscription: EventSubscription | null;
  brazeContentCards: ContentCard[];
  brazeEid: string | undefined;
  pendingPushEids?: string[];
  showBiometricModal: boolean;
  biometricModalConfig: BiometricModalConfig | undefined;
  biometricLockActive: boolean;
  lockAuthorizedUntil: number | undefined;
  homeChartCollapsed: boolean;
  homeChartRemountNonce: number;
  homeCarouselConfig: HomeCarouselConfig[] | [];
  homeCarouselLayoutType: HomeCarouselLayoutType;
  settingsListConfig: SettingsListType[];
  altCurrencyList: Array<AltCurrenciesRowProps>;
  defaultAltCurrency: AltCurrenciesRowProps;
  recentDefaultAltCurrency: Array<AltCurrenciesRowProps>;
  selectedChainFilterOption: SupportedChains | undefined;
  selectedLocalChainFilterOption: SupportedChains | undefined;
  selectedLocalAssetsDropdown: LocalAssetsDropdown | undefined;
  recentSelectedChainFilterOption: string[];
  migrationComplete: boolean;
  EDDSAKeyMigrationCompleteV2: boolean;
  keyMigrationFailure: boolean;
  migrationMMKVStorageComplete: boolean;
  migrationMMKVStorageFailure: boolean;
  showKeyMigrationFailureModal: boolean;
  keyMigrationFailureModalHasBeenShown: boolean;
  activeModalId: ModalId | null;
  failedAppInit: boolean;
  checkingBiometricForSending: boolean;
  hasViewedZenLedgerWarning: boolean;
  hasViewedBillsTab: boolean;
  hasViewedTSSOnboarding: boolean;
  inAppBrowserOpen: boolean;
  tokensDataLoaded: boolean;
  showArchaxBanner: boolean;
  dismissedMarketingCardIds: string[];
  showKycGetVerifiedModal: boolean;
  kycGetVerifiedModalShown: boolean;
  onboardingKeyStatus: OnboardingKeyStatus;
  backupNudgeShown: boolean;
  backupPasswordBannedUntil: number | undefined;
  backupPasswordFailedAttempts: number;
}

const initialState: AppState = {
  identity: {
    [Network.mainnet]: {
      priv: '',
      pub: '',
      sin: '',
    },
    [Network.testnet]: {
      priv: '',
      pub: '',
      sin: '',
    },
    [Network.regtest]: {
      priv: '',
      pub: '',
      sin: '',
    },
  },
  network: APP_NETWORK,
  baseBitPayURL: BASE_BITPAY_URLS[Network.mainnet],
  appIsLoading: true,
  appWasInit: false,
  appIsReadyForDeeplinking: false,
  appFirstOpenData: {firstOpenEventComplete: false, firstOpenDate: undefined},
  appInstalled: false,
  userFeedback: {
    time: moment().unix(),
    version: APP_VERSION,
    sent: false,
    rate: 'default',
  },
  onboardingCompleted: false,
  showWalletConnectStartModal: false,
  inAppMessageData: undefined,
  showInAppNotification: false,
  inAppNotificationData: undefined,
  showBottomNotificationModal: false,
  bottomNotificationModalConfig: undefined,
  showChainSelectorModal: false,
  chainSelectorModalConfig: undefined,
  notificationsAccepted: false,
  notificationsInteractionDone: false,
  confirmedTxAccepted: false,
  announcementsAccepted: false,
  pinInteractionDone: false,
  emailNotifications: {
    accepted: false,
    email: null,
  },
  showOnboardingFinishModal: false,
  showDecryptPasswordModal: false,
  decryptPasswordConfig: undefined,
  showPinModal: false,
  pinModalConfig: undefined,
  pinLockActive: false,
  currentPin: undefined,
  currentSalt: undefined,
  pinBannedUntil: undefined,
  pinFailedAttempts: 0,
  showBlur: false,
  colorScheme: 'unspecified',
  defaultLanguage: i18n.language || 'en',
  showPortfolioValue: true,
  hideAllBalances: false,
  brazeContentCardSubscription: null,
  brazeContentCards: [],
  brazeEid: undefined,
  showBiometricModal: false,
  biometricModalConfig: undefined,
  biometricLockActive: false,
  lockAuthorizedUntil: undefined,
  homeChartCollapsed: false,
  homeChartRemountNonce: 0,
  homeCarouselConfig: [],
  homeCarouselLayoutType: 'listView',
  settingsListConfig: [],
  altCurrencyList: [],
  defaultAltCurrency: {isoCode: 'USD', name: 'US Dollar'},
  recentDefaultAltCurrency: [],
  selectedChainFilterOption: undefined,
  selectedLocalChainFilterOption: undefined,
  selectedLocalAssetsDropdown: undefined,
  recentSelectedChainFilterOption: [],
  migrationComplete: false,
  EDDSAKeyMigrationCompleteV2: false,
  keyMigrationFailure: false,
  migrationMMKVStorageComplete: false,
  migrationMMKVStorageFailure: false,
  showKeyMigrationFailureModal: false,
  keyMigrationFailureModalHasBeenShown: false,
  activeModalId: null,
  failedAppInit: false,
  checkingBiometricForSending: false,
  hasViewedZenLedgerWarning: false,
  hasViewedBillsTab: false,
  hasViewedTSSOnboarding: false,
  inAppBrowserOpen: false,
  tokensDataLoaded: false,
  showArchaxBanner: false,
  dismissedMarketingCardIds: [],
  showKycGetVerifiedModal: false,
  kycGetVerifiedModalShown: false,
  onboardingKeyStatus: 'idle',
  backupNudgeShown: false,
  backupPasswordBannedUntil: undefined,
  backupPasswordFailedAttempts: 0,
};

export const appReducer = (
  state: AppState = initialState,
  action: AppActionType,
): AppState => {
  switch (action.type) {
    case AppActionTypes.NETWORK_CHANGED:
      return {
        ...state,
        network: action.payload,
      };

    case AppActionTypes.SUCCESS_APP_INIT:
      return {
        ...state,
        appIsLoading: false,
      };

    case AppActionTypes.APP_INIT_COMPLETE:
      return {
        ...state,
        appWasInit: true,
      };

    case AppActionTypes.APP_TOKENS_DATA_LOADED:
      return {
        ...state,
        tokensDataLoaded: true,
      };

    case AppActionTypes.APP_READY_FOR_DEEPLINKING:
      return {
        ...state,
        appIsReadyForDeeplinking: true,
      };

    case AppActionTypes.SET_APP_FIRST_OPEN_EVENT_COMPLETE:
      return {
        ...state,
        appFirstOpenData: {
          ...state.appFirstOpenData,
          firstOpenEventComplete: true,
        },
      };

    case AppActionTypes.SET_VAULT_MIGRATION_STATUS_REPORTED:
      return {...state, vaultMigrationStatusSignature: action.payload};

    case AppActionTypes.SET_APP_FIRST_OPEN_DATE:
      return {
        ...state,
        appFirstOpenData: {
          ...state.appFirstOpenData,
          firstOpenDate: action.payload,
        },
      };

    case AppActionTypes.SET_ONBOARDING_COMPLETED:
      return {
        ...state,
        onboardingCompleted: true,
      };

    case AppActionTypes.SET_APP_INSTALLED:
      return {
        ...state,
        appInstalled: true,
      };

    case AppActionTypes.SHOW_WALLET_CONNECT_START_MODAL:
      return {
        ...state,
        showWalletConnectStartModal: true,
      };

    case AppActionTypes.DISMISS_WALLET_CONNECT_START_MODAL:
      return {
        ...state,
        showWalletConnectStartModal: false,
      };

    case AppActionTypes.SHOW_IN_APP_NOTIFICATION:
      return {
        ...state,
        showInAppNotification: true,
        inAppNotificationData: action.payload,
      };

    case AppActionTypes.DISMISS_IN_APP_NOTIFICATION:
      return {
        ...state,
        showInAppNotification: false,
        inAppNotificationData: undefined,
      };

    case AppActionTypes.SHOW_BOTTOM_NOTIFICATION_MODAL:
      return {
        ...state,
        showBottomNotificationModal: true,
        bottomNotificationModalConfig: action.payload,
      };

    case AppActionTypes.DISMISS_BOTTOM_NOTIFICATION_MODAL:
      return {
        ...state,
        showBottomNotificationModal: false,
      };

    case AppActionTypes.RESET_BOTTOM_NOTIFICATION_MODAL_CONFIG:
      if (state.bottomNotificationModalConfig === undefined) {
        return state;
      }
      return {
        ...state,
        bottomNotificationModalConfig: undefined,
      };

    case AppActionTypes.SHOW_CHAIN_SELECTOR_MODAL:
      return {
        ...state,
        showChainSelectorModal: true,
        chainSelectorModalConfig: action.payload,
      };

    case AppActionTypes.DISMISS_CHAIN_SELECTOR_MODAL:
      return {
        ...state,
        showChainSelectorModal: false,
      };

    case AppActionTypes.CLEAR_CHAIN_SELECTOR_MODAL_OPTIONS:
      return {
        ...state,
        chainSelectorModalConfig: undefined,
      };

    case AppActionTypes.SET_COLOR_SCHEME:
      return {
        ...state,
        colorScheme: action.payload,
      };

    case AppActionTypes.SUCCESS_GENERATE_APP_IDENTITY:
      const {network, identity} = action.payload;

      return {
        ...state,
        identity: {
          ...state.identity,
          [network]: identity,
        },
      };

    case AppActionTypes.SET_NOTIFICATIONS_ACCEPTED:
      return {
        ...state,
        notificationsAccepted: action.payload,
      };

    case AppActionTypes.SET_NOTIFICATIONS_INTERACTION_DONE:
      return {
        ...state,
        notificationsInteractionDone: true,
      };

    case AppActionTypes.SET_CONFIRMED_TX_ACCEPTED:
      return {
        ...state,
        confirmedTxAccepted: action.payload,
      };

    case AppActionTypes.SET_ANNOUNCEMENTS_ACCEPTED:
      return {
        ...state,
        announcementsAccepted: action.payload,
      };

    case AppActionTypes.SET_PIN_INTERACTION_DONE:
      return {
        ...state,
        pinInteractionDone: true,
      };

    case AppActionTypes.SET_EMAIL_NOTIFICATIONS_ACCEPTED:
      return {
        ...state,
        emailNotifications: {
          accepted: action.payload.accepted,
          email: action.payload.email,
        },
      };

    case AppActionTypes.SHOW_ONBOARDING_FINISH_MODAL:
      return {
        ...state,
        showOnboardingFinishModal: true,
      };

    case AppActionTypes.DISMISS_ONBOARDING_FINISH_MODAL:
      return {
        ...state,
        showOnboardingFinishModal: false,
      };

    case AppActionTypes.SET_DEFAULT_LANGUAGE:
      return {
        ...state,
        defaultLanguage: action.payload,
      };

    case AppActionTypes.SHOW_DECRYPT_PASSWORD_MODAL:
      return {
        ...state,
        showDecryptPasswordModal: true,
        decryptPasswordConfig: action.payload,
      };

    case AppActionTypes.DISMISS_DECRYPT_PASSWORD_MODAL:
      return {
        ...state,
        showDecryptPasswordModal: false,
      };

    case AppActionTypes.RESET_DECRYPT_PASSWORD_CONFIG:
      return {
        ...state,
        decryptPasswordConfig: undefined,
      };

    case AppActionTypes.SHOW_PIN_MODAL:
      return {
        ...state,
        showPinModal: true,
        pinModalConfig: action.payload,
      };

    case AppActionTypes.DISMISS_PIN_MODAL:
      return {
        ...state,
        showPinModal: false,
        pinModalConfig: undefined,
      };

    case AppActionTypes.PIN_LOCK_ACTIVE:
      return {
        ...state,
        pinLockActive: action.payload,
      };

    case AppActionTypes.CURRENT_PIN:
      return {
        ...state,
        currentPin: action.payload,
      };

    case AppActionTypes.CURRENT_SALT:
      return {
        ...state,
        currentSalt: action.payload,
      };

    case AppActionTypes.PIN_BANNED_UNTIL:
      return {
        ...state,
        pinBannedUntil: action.payload,
      };

    case AppActionTypes.PIN_FAILED_ATTEMPTS:
      return {
        ...state,
        pinFailedAttempts: action.payload,
      };

    case AppActionTypes.SHOW_BLUR:
      return {
        ...state,
        showBlur: action.payload,
      };

    case AppActionTypes.SHOW_PORTFOLIO_VALUE:
      return {
        ...state,
        showPortfolioValue: action.payload,
      };

    case AppActionTypes.TOGGLE_HIDE_ALL_BALANCES:
      return {
        ...state,
        hideAllBalances: action.payload ?? !state.hideAllBalances,
      };

    case AppActionTypes.BRAZE_INITIALIZED:
      return {
        ...state,
        brazeContentCardSubscription: action.payload.contentCardSubscription,
      };

    case AppActionTypes.BRAZE_CONTENT_CARDS_FETCHED:
      if (
        state.brazeContentCards.length === 0 &&
        action.payload.contentCards.length === 0
      ) {
        return state;
      }

      return {
        ...state,
        brazeContentCards: action.payload.contentCards,
      };

    case AppActionTypes.SET_BRAZE_EID: {
      if (state.brazeEid === action.payload) return state;
      // Persist the previous destinations in the same update as the new EID.
      const pending = new Set(state.pendingPushEids);
      if (state.brazeEid) pending.add(state.brazeEid);
      pending.delete(action.payload);
      return {
        ...state,
        brazeEid: action.payload,
        pendingPushEids: [...pending],
      };
    }

    case AppActionTypes.PUSH_SUBSCRIPTIONS_SYNCED:
      return state.brazeEid === action.payload
        ? {...state, pendingPushEids: []}
        : state;

    case AppActionTypes.SHOW_BIOMETRIC_MODAL:
      return {
        ...state,
        showBiometricModal: true,
        biometricModalConfig: action.payload,
      };

    case AppActionTypes.DISMISS_BIOMETRIC_MODAL:
      return {
        ...state,
        showBiometricModal: false,
        biometricModalConfig: undefined,
      };

    case AppActionTypes.BIOMETRIC_LOCK_ACTIVE:
      return {
        ...state,
        biometricLockActive: action.payload,
      };

    case AppActionTypes.LOCK_AUTHORIZED_UNTIL:
      return {
        ...state,
        lockAuthorizedUntil: action.payload,
      };

    case AppActionTypes.SET_HOME_CHART_COLLAPSED:
      return {
        ...state,
        homeChartCollapsed: action.payload,
      };

    case AppActionTypes.REMOUNT_HOME_CHART:
      return {
        ...state,
        homeChartRemountNonce: (state.homeChartRemountNonce || 0) + 1,
      };

    case AppActionTypes.SET_HOME_CAROUSEL_CONFIG:
      if (state.homeCarouselConfig) {
        if (Array.isArray(action.payload)) {
          return {
            ...state,
            homeCarouselConfig: action.payload,
          };
        }

        return {
          ...state,
          homeCarouselConfig: [...state.homeCarouselConfig, action.payload],
        };
      }
      return state;

    case AppActionTypes.SET_HOME_CAROUSEL_LAYOUT_TYPE:
      return {
        ...state,
        homeCarouselLayoutType: action.payload,
      };

    case AppActionTypes.UPDATE_SETTINGS_LIST_CONFIG:
      const item = action.payload;
      let newList = [...state.settingsListConfig];
      if (newList.includes(item)) {
        newList.splice(newList.indexOf(item), 1);
      } else {
        newList.push(item);
      }
      return {
        ...state,
        settingsListConfig: newList,
      };

    case AppActionTypes.ADD_ALT_CURRENCIES_LIST:
      return {
        ...state,
        altCurrencyList: action.altCurrencyList,
      };

    case AppActionTypes.SET_DEFAULT_ALT_CURRENCY:
      let recentDefaultAltCurrency = [...state.recentDefaultAltCurrency];
      recentDefaultAltCurrency.unshift(action.defaultAltCurrency);
      recentDefaultAltCurrency = uniqBy(
        recentDefaultAltCurrency,
        'isoCode',
      ).slice(0, 3);
      return {
        ...state,
        defaultAltCurrency: action.defaultAltCurrency,
        recentDefaultAltCurrency,
      };

    case AppActionTypes.SET_DEFAULT_CHAIN_FILTER_OPTION:
      let recentSelectedDefaultChainFilterOption = [
        ...state.recentSelectedChainFilterOption,
      ];
      if (action.selectedChainFilterOption) {
        recentSelectedDefaultChainFilterOption.unshift(
          action.selectedChainFilterOption,
        );
        recentSelectedDefaultChainFilterOption = uniqBy(
          recentSelectedDefaultChainFilterOption,
          o => o.toLowerCase(),
        ).slice(0, 2);
      }
      return {
        ...state,
        selectedChainFilterOption: action.selectedChainFilterOption,
        recentSelectedChainFilterOption: recentSelectedDefaultChainFilterOption,
      };

    case AppActionTypes.SET_LOCAL_CHAIN_FILTER_OPTION:
      let recentSelectedLocalChainFilterOption = [
        ...state.recentSelectedChainFilterOption,
      ];
      if (action.selectedLocalChainFilterOption) {
        recentSelectedLocalChainFilterOption.unshift(
          action.selectedLocalChainFilterOption,
        );
        recentSelectedLocalChainFilterOption = uniqBy(
          recentSelectedLocalChainFilterOption,
          o => o.toLowerCase(),
        ).slice(0, 2);
      }
      return {
        ...state,
        selectedLocalChainFilterOption: action.selectedLocalChainFilterOption,
        recentSelectedChainFilterOption: recentSelectedLocalChainFilterOption,
      };

    case AppActionTypes.SET_LOCAL_ASSETS_DROPDOWN:
      return {
        ...state,
        selectedLocalAssetsDropdown: action.selectedLocalAssetsDropdown,
      };

    case AppActionTypes.SET_MIGRATION_COMPLETE:
      return {
        ...state,
        migrationComplete: true,
      };

    case AppActionTypes.SET_EDDSA_KEY_MIGRATION_COMPLETE:
      return {
        ...state,
        EDDSAKeyMigrationCompleteV2: true,
      };

    case AppActionTypes.SET_KEY_MIGRATION_FAILURE:
      return {
        ...state,
        keyMigrationFailure: true,
      };

    case AppActionTypes.SET_MIGRATION_MMKV_STORAGE_COMPLETE:
      return {
        ...state,
        migrationMMKVStorageComplete: true,
      };

    case AppActionTypes.SET_KEY_MIGRATION_MMKV_STORAGE_FAILURE:
      return {
        ...state,
        migrationMMKVStorageFailure: true,
      };

    case AppActionTypes.SET_SHOW_KEY_MIGRATION_FAILURE_MODAL:
      return {
        ...state,
        showKeyMigrationFailureModal: action.payload,
      };

    case AppActionTypes.SET_KEY_MIGRATION_FAILURE_MODAL_HAS_BEEN_SHOWN:
      return {
        ...state,
        keyMigrationFailureModalHasBeenShown: true,
      };

    case AppActionTypes.ACTIVE_MODAL_UPDATED:
      return {
        ...state,
        activeModalId: action.payload,
      };

    case AppActionTypes.FAILED_APP_INIT:
      return {
        ...state,
        failedAppInit: action.payload,
      };

    case AppActionTypes.CHECKING_BIOMETRIC_FOR_SENDING:
      return {
        ...state,
        checkingBiometricForSending: action.payload,
      };

    case AppActionTypes.SET_HAS_VIEWED_ZENLEDGER_WARNING:
      return {
        ...state,
        hasViewedZenLedgerWarning: true,
      };

    case AppActionTypes.SET_HAS_VIEWED_BILLS_TAB:
      return {
        ...state,
        hasViewedBillsTab: true,
      };

    case AppActionTypes.SET_HAS_VIEWED_TSS_ONBOARDING:
      return {
        ...state,
        hasViewedTSSOnboarding: true,
      };

    case AppActionTypes.USER_FEEDBACK:
      return {
        ...state,
        userFeedback: action.payload,
      };

    case AppActionTypes.IN_APP_BROWSER_OPEN:
      return {
        ...state,
        inAppBrowserOpen: action.payload,
      };

    case AppActionTypes.SHOW_ARCHAX_BANNER:
      if (state.showArchaxBanner === action.payload) {
        return state;
      }
      return {
        ...state,
        showArchaxBanner: action.payload,
      };

    case AppActionTypes.DISMISS_MARKETING_CONTENT_CARD: {
      const cardId = action.payload;

      if (!cardId) {
        return state;
      }

      if (state.dismissedMarketingCardIds.includes(cardId)) {
        return state;
      }

      return {
        ...state,
        dismissedMarketingCardIds: [...state.dismissedMarketingCardIds, cardId],
      };
    }

    case AppActionTypes.SET_SHOW_KYC_GET_VERIFIED_MODAL:
      return {
        ...state,
        showKycGetVerifiedModal: action.payload,
        kycGetVerifiedModalShown:
          action.payload || state.kycGetVerifiedModalShown,
      };

    case AppActionTypes.RESET_KYC_GET_VERIFIED_MODAL:
      return {
        ...state,
        showKycGetVerifiedModal: false,
        kycGetVerifiedModalShown: false,
      };

    case AppActionTypes.SET_ONBOARDING_KEY_STATUS:
      return {
        ...state,
        onboardingKeyStatus: action.payload,
      };

    case AppActionTypes.SET_BACKUP_NUDGE_SHOWN:
      return {
        ...state,
        backupNudgeShown: true,
      };

    case AppActionTypes.BACKUP_PASSWORD_BANNED_UNTIL:
      return {
        ...state,
        backupPasswordBannedUntil: action.payload,
      };

    case AppActionTypes.BACKUP_PASSWORD_FAILED_ATTEMPTS:
      return {
        ...state,
        backupPasswordFailedAttempts: action.payload,
      };

    default:
      return state;
  }
};
