import AuthApi from '../../api/auth';
import {
  LoginErrorResponse,
  RegisterErrorResponse,
} from '../../api/auth/auth.types';
import UserApi from '../../api/user';
import {BasicUserInfo, InitialUserData} from '../../api/user/user.types';
import {Network} from '../../constants';
import {isAnonymousBrazeEid} from '../../utils/braze';
import {isAxiosError, isRateLimitError} from '../../utils/axios';
import {generateSalt, hashPassword} from '../../utils/password';
import {Analytics} from '../analytics/analytics.effects';
import {
  syncWalletPushSubscriptions,
  setEmailNotifications,
  submitDeviceEvent,
} from '../app/app.effects';
import {DeviceEvent} from '../../lib/sumsub/deviceIntelligence';
import {Effect} from '../index';
import {ShopActions, ShopEffects} from '../shop';
import {SumSubActions, SumSubEffects} from '../sumsub';
import {BitPayIdActions} from './index';
import {accountGuard, invalidateAccountRequests} from './account-request';
import {t} from 'i18next';
import BitPayIdApi from '../../api/bitpay';
import {ReceivingAddress, SecuritySettings, Session} from './bitpay-id.models';
import {getCoinAndChainFromCurrencyCode} from '../../navigation/bitpay-id/utils/bitpay-id-utils';
import axios from 'axios';
import {BASE_BITPAY_URLS, NO_CACHE_HEADERS} from '../../constants/config';
import {
  resetKycGetVerifiedModal,
  setBrazeEid,
  setEmailNotificationsAccepted,
} from '../app/app.actions';
import {
  getPasskeyCredentials,
  getPasskeyStatus,
  signInWithPasskey,
} from '../../utils/passkey';
import {
  setPasskeyCredentials,
  setPasskeyStatus,
} from '../../store/bitpay-id/bitpay-id.actions';
import {logManager} from '../../managers/LogManager';
import {ongoingProcessManager} from '../../managers/OngoingProcessManager';
import {cloudflareChallengeManager} from '../../managers/CloudflareChallengeManager';
import {
  asCloudflareChallenge,
  challengeOriginFor,
  isCloudflareChallengeError,
  looksLikeHtml,
  safeErrorMessage,
} from '../../utils/cloudflare';
import {clearAllCookiesEverywhere} from '../../utils/cookieAuth';
import {sleep, titleCasing} from '../../utils/helper-methods';
import {toStringOrEmpty} from '../../utils/text';

interface StartLoginParams {
  email?: string;
  password?: string;
  gCaptchaResponse?: string;
  /**
   * Set internally when replaying a login after the user cleared a Cloudflare
   * challenge, so a still-challenged request can't loop.
   */
  isChallengeRetry?: boolean;
}

export const mergeBrazeUser =
  (userToMerge: string): Effect<Promise<void>> =>
  async (dispatch, getState) =>
    (async () => {
      try {
        const {APP, BITPAY_ID} = getState();
        await BitPayIdApi.apiCall(
          BITPAY_ID.apiToken[APP.network],
          'mergeBrazeUser',
          {userToMerge},
        );
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          '[mergeBrazeUser] Failed to merge Braze user.',
          errMsg,
        );
        throw err;
      }
    })();

export const startBitPayIdAnalyticsInit =
  (user: BasicUserInfo): Effect<void> =>
  async (dispatch, getState) => {
    const {APP, BITPAY_ID} = getState();
    const token = BITPAY_ID.apiToken[APP.network];
    const isCurrent = accountGuard(getState, APP.network);

    if (user) {
      const {eid, name} = user;
      let {email, givenName, familyName} = user;

      if (email) {
        email = email.trim();
      }

      if (!givenName && !familyName && name) {
        const [first, ...rest] = name.split(' ');

        givenName = first.trim();

        if (rest.length) {
          familyName = rest[rest.length - 1].trim();
        }
      }

      const stillPaired = () => {
        const state = getState();
        return (
          !!token &&
          isCurrent() &&
          state.BITPAY_ID.user[APP.network]?.eid === eid
        );
      };
      if (!stillPaired()) return;
      const previousBrazeEid = APP.brazeEid;
      dispatch(setBrazeEid(eid));
      // Wallet subscriptions belong to the device and survive logout. Do not
      // let a cancelled analytics request strand a previous destination.
      const pushSync = getState().APP.pendingPushEids?.length
        ? dispatch(syncWalletPushSubscriptions())
        : undefined;
      if (!stillPaired()) return;
      await dispatch(
        Analytics.identify(eid, {
          email,
          firstName: givenName,
          lastName: familyName,
        }),
      );

      if (!stillPaired()) return;
      const brazeEidChanged = !!previousBrazeEid && previousBrazeEid !== eid;

      if (brazeEidChanged && isAnonymousBrazeEid(previousBrazeEid)) {
        Analytics.startMergingUser();
        try {
          logManager.info(
            '[Braze] Merge oldEid/newEid: ',
            previousBrazeEid,
            eid,
          );
          await dispatch(mergeBrazeUser(previousBrazeEid));
        } catch (error) {
          const errMsg =
            error instanceof Error ? error.message : JSON.stringify(error);
          logManager.error(`[Braze] Merge EID failed: ${errMsg}`);
        }
        await sleep(5000);
        Analytics.endMergingUser();
        if (!stillPaired()) return;
      }

      await pushSync;
      if (!stillPaired()) return;
      const accepted = !!getState().APP.emailNotifications?.accepted;
      dispatch(setEmailNotifications(accepted, email));
    }
  };

export const startBitPayIdStoreInit =
  (initialData: InitialUserData): Effect<void> =>
  async (dispatch, getState) => {
    const {APP} = getState();
    const {basicInfo: user} = initialData;
    dispatch(BitPayIdActions.successInitializeStore(APP.network, initialData));
    try {
      dispatch(startBitPayIdAnalyticsInit(user));
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        '[startBitPayIdStoreInit] Failed init user analytics: ',
        errMsg,
      );
    }
  };

export const startFetchSession =
  (): Effect<Promise<void>> => async (dispatch, getState) => {
    try {
      const {APP, BITPAY_ID} = getState();
      dispatch(BitPayIdActions.updateFetchSessionStatus('loading'));

      let session = await AuthApi.fetchSession(APP.network);

      // A paired user with a dead web session leaves only stale cookies on
      // disk. Drop them, then re-fetch: the csrfToken just read is bound to the
      // cookie being cleared, so storing it would orphan every consumer.
      if (!session.isAuthenticated && BITPAY_ID.apiToken[APP.network]) {
        try {
          await clearAllCookiesEverywhere();
        } catch (err: any) {
          const errMsg =
            err instanceof Error ? err.message : JSON.stringify(err);
          logManager.debug(
            '[startFetchSession] An error occurred while clearing cookies.',
            errMsg,
          );
        }
        session = await AuthApi.fetchSession(APP.network);
      }

      dispatch(BitPayIdActions.successFetchSession(session));
    } catch {
      dispatch(BitPayIdActions.failedFetchSession());
    }
  };

interface CreateAccountParams {
  givenName: string;
  familyName: string;
  email: string;
  password: string;
  agreedToTOSandPP: boolean;
  agreedToMarketingCommunications: boolean;
  gCaptchaResponse?: string;
}

export const startCreateAccount =
  (params: CreateAccountParams): Effect =>
  async (dispatch, getState) => {
    try {
      ongoingProcessManager.show('CREATING_ACCOUNT');
      const {APP, BITPAY_ID} = getState();
      const isCurrent = accountGuard(getState, APP.network);
      const salt = generateSalt();
      const hashedPassword = hashPassword(params.password);

      const agreedToMarketingCommunications =
        params.agreedToMarketingCommunications || false;

      await AuthApi.register(APP.network, BITPAY_ID.session.csrfToken, {
        givenName: params.givenName,
        familyName: params.familyName,
        email: params.email,
        hashedPassword: hashedPassword,
        salt: salt,
        agreedToTOSandPP: params.agreedToTOSandPP,
        optInEmailMarketing: agreedToMarketingCommunications,
        attribute: agreedToMarketingCommunications ? 'App Signup' : undefined,
        gCaptchaResponse: params.gCaptchaResponse,
      });

      // New users accept email notifications by default
      if (!isCurrent()) return;
      dispatch(setEmailNotificationsAccepted(true, params.email));

      // refresh session
      const session = await AuthApi.fetchSession(APP.network);

      // start pairing
      const secret = await AuthApi.generatePairingCode(
        APP.network,
        session.csrfToken,
      );
      if (!isCurrent()) return;
      const paired = await dispatch(
        startPairAndLoadUser(APP.network, secret, undefined, 'signup'),
      );
      if (!paired) return;
      dispatch(BitPayIdActions.successCreateAccount());
    } catch (err) {
      let errMsg;

      if (isRateLimitError(err)) {
        errMsg = err.response?.data.error || t('Rate limited');
      } else if (isAxiosError<RegisterErrorResponse>(err)) {
        errMsg =
          err.response?.data.message ||
          err.message ||
          t('An unexpected error occurred.');
      } else if (err instanceof Error) {
        errMsg = err.message || t('An unexpected error occurred.');
      } else {
        errMsg = JSON.stringify(err);
      }

      dispatch(
        BitPayIdActions.failedCreateAccount(
          titleCasing(toStringOrEmpty(errMsg)),
        ),
      );
      logManager.error(
        '[startCreateAccount] Failed to create account.',
        errMsg,
      );
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const checkLoginWithPasskey =
  (
    email: string | undefined,
    network: Network,
    csrfToken: string,
  ): Effect<Promise<boolean>> =>
  async dispatch => {
    let _passkey = false;

    if (email) {
      // check if user has passkey
      const {passkey} = await getPasskeyStatus(email, network, csrfToken);
      dispatch(setPasskeyStatus(passkey));
      _passkey = passkey;
    }

    if (email && !_passkey) {
      return Promise.resolve(false);
    }

    try {
      const signedStatus = await signInWithPasskey(network, csrfToken, email);
      dispatch(setPasskeyStatus(signedStatus));
      if (!signedStatus) {
        const errMsg = 'Failed to sign in with Passkey. Please try again.';
        return Promise.reject(new Error(errMsg));
      }
      return Promise.resolve(true);
    } catch (err: any) {
      // Rethrow unwrapped so startLogin can present the interstitial —
      // rewrapping below would launder the error type.
      if (isCloudflareChallengeError(err)) {
        throw err;
      }

      const errMsg = err.message || JSON.stringify(err);

      // No show error, user canceled
      if (!errMsg.includes('error 1001')) {
        return Promise.reject(new Error(errMsg));
      }
      return Promise.resolve(false);
    }
  };

export const startLogin =
  ({
    email,
    password,
    gCaptchaResponse,
    isChallengeRetry,
  }: StartLoginParams): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    try {
      ongoingProcessManager.show('LOGGING_IN');
      dispatch(BitPayIdActions.updateLoginStatus(null));

      const {APP, BITPAY_ID} = getState();
      const isCurrent = accountGuard(getState, APP.network);

      let typeLogin = 'basicAuth';
      let session: Session | null = null;

      logManager.info('[startLogin] Authenticating...');
      const signedInPasskey: boolean = await dispatch(
        checkLoginWithPasskey(email, APP.network, BITPAY_ID.session.csrfToken),
      );

      if (signedInPasskey) {
        typeLogin = 'passkeyAuth';
        logManager.info(
          '[startLogin] Successfully authenticated with Passkey: ',
        );
        session = await AuthApi.fetchSession(APP.network);
      } else {
        if (!email) {
          return false;
        }
        // authenticate
        logManager.info('[startLogin] Authenticating BitPayID credentials...');
        const {twoFactorPending, emailAuthenticationPending} =
          await AuthApi.login(
            APP.network,
            email,
            password || '',
            BITPAY_ID.session.csrfToken,
            gCaptchaResponse,
          );

        // refresh session
        session = await AuthApi.fetchSession(APP.network);
        if (twoFactorPending) {
          logManager.debug('[startLogin] Two-factor authentication pending.');
          dispatch(BitPayIdActions.pendingLogin('twoFactorPending', session));
          return false;
        }

        if (emailAuthenticationPending) {
          logManager.debug('[startLogin] Email authentication pending.');
          dispatch(
            BitPayIdActions.pendingLogin('emailAuthenticationPending', session),
          );
          return false;
        }

        logManager.info(
          '[startLogin] Successfully authenticated BitPayID credentials.',
        );
      }

      // start pairing
      const secret = await AuthApi.generatePairingCode(
        APP.network,
        session.csrfToken,
      );
      if (!isCurrent()) return false;
      const paired = await dispatch(startPairAndLoadUser(APP.network, secret));
      if (!paired) return false;

      if (signedInPasskey) {
        const stillPaired = accountGuard(getState, APP.network);
        const user = getState().BITPAY_ID.user[APP.network];
        if (!user) return false;
        // Updating lists of credentials
        const {credentials} = await getPasskeyCredentials(
          user.email,
          APP.network,
          session.csrfToken,
        );
        if (!stillPaired()) return false;
        dispatch(setPasskeyCredentials(credentials));
      }

      // complete
      dispatch(
        Analytics.track('Log In User success', {
          type: typeLogin,
        }),
      );

      dispatch(BitPayIdActions.successLogin(APP.network, session));
      return true;
    } catch (err: any) {
      const challenge = asCloudflareChallenge(err);

      // Cloudflare wants the user to prove they're human. Present the
      // interstitial, then replay the login once with the clearance cookie set.
      // Only present when the challenge URL is usable — presenting with a
      // malformed URL would give the modal nothing to load, and the friendly
      // error below is the better outcome.
      if (challenge && !isChallengeRetry && challengeOriginFor(challenge.url)) {
        logManager.info(
          '[startLogin] Cloudflare challenge received — prompting user.',
        );
        ongoingProcessManager.hide();

        const solved = await cloudflareChallengeManager.present(challenge.url);

        if (solved) {
          // Await the retry to completion before returning: `return dispatch(...)`
          // would run this frame's `finally` as soon as the inner thunk started,
          // hiding the LOGGING_IN indicator the retry just showed.
          const retried: boolean = await dispatch(
            startLogin({
              email,
              password,
              gCaptchaResponse,
              isChallengeRetry: true,
            }),
          );
          return retried;
        }

        dispatch(
          BitPayIdActions.failedLogin(
            t('Verification was not completed. Please try again.'),
          ),
        );
        return false;
      }

      let errMsg;

      if (challenge) {
        errMsg = t(
          'We could not verify your connection. Please try again in a moment.',
        );
      } else if (isAxiosError<LoginErrorResponse>(err)) {
        errMsg = titleCasing(
          toStringOrEmpty(
            err.response?.data?.message ||
              safeErrorMessage(err.response?.data, '') ||
              err.message ||
              t('An unexpected error occurred.'),
          ),
        );
      } else {
        // Never surface a raw response body — it may be an HTML error page.
        errMsg = safeErrorMessage(
          err.message,
          t('An unexpected error occurred.'),
        );
      }
      dispatch(BitPayIdActions.failedLogin(errMsg));
      logManager.error('[startLogin]', err.status, errMsg);
      return false;
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const startTwoFactorAuth =
  (code: string): Effect =>
  async (dispatch, getState) => {
    try {
      ongoingProcessManager.show('LOGGING_IN');

      const {APP, BITPAY_ID} = getState();

      await AuthApi.submitTwoFactor(
        APP.network,
        code,
        BITPAY_ID.session.csrfToken,
      );

      // refresh session
      const session = await AuthApi.fetchSession(APP.network);

      // complete
      dispatch(
        Analytics.track('Log In User success', {
          type: 'twoFactorAuth',
        }),
      );
      dispatch(
        BitPayIdActions.successSubmitTwoFactorAuth(APP.network, session),
      );
    } catch (err: any) {
      let errMsg;

      if (isAxiosError<string>(err)) {
        errMsg = titleCasing(
          safeErrorMessage(err.response?.data, '') ||
            err.message ||
            t('An unexpected error occurred.'),
        );
      } else {
        errMsg = err.message || JSON.stringify(err);
      }

      logManager.error(
        '[startTwoFactorAuth] Two factor authentication failed.',
        err.status,
        errMsg,
      );
      dispatch(BitPayIdActions.failedSubmitTwoFactorAuth(errMsg));
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const startTwoFactorPairing =
  (code: string): Effect =>
  async (dispatch, getState) => {
    try {
      ongoingProcessManager.show('LOGGING_IN');

      const {APP, BITPAY_ID} = getState();
      const isCurrent = accountGuard(getState, APP.network);
      const secret = await AuthApi.generatePairingCode(
        APP.network,
        BITPAY_ID.session.csrfToken,
      );

      if (!isCurrent()) return;
      const paired = await dispatch(
        startPairAndLoadUser(APP.network, secret, code),
      );
      if (!paired) return;
      dispatch(BitPayIdActions.successSubmitTwoFactorPairing());
    } catch (err: any) {
      let errMsg;

      if (isAxiosError<any>(err)) {
        errMsg = titleCasing(
          safeErrorMessage(err.response?.data, '') ||
            err.message ||
            t('An unexpected error occurred.'),
        );
      } else if (err instanceof Error) {
        errMsg = titleCasing(err.message);
      } else {
        errMsg = err.message || JSON.stringify(err);
      }

      logManager.error(
        '[startTwoFactorPairing] Pairing with two factor failed.',
        err.status,
        errMsg,
      );
      dispatch(
        BitPayIdActions.failedSubmitTwoFactorPairing(JSON.stringify(errMsg)),
      );
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const startEmailPairing =
  (csrfToken: string): Effect =>
  async (dispatch, getState) => {
    try {
      ongoingProcessManager.show('LOGGING_IN');

      const {APP} = getState();

      const isCurrent = accountGuard(getState, APP.network);
      const secret = await AuthApi.generatePairingCode(APP.network, csrfToken);

      if (!isCurrent()) return;
      const paired = await dispatch(startPairAndLoadUser(APP.network, secret));
      if (!paired) return;

      dispatch(
        Analytics.track('Log In User success', {
          type: 'emailAuth',
        }),
      );
      dispatch(BitPayIdActions.successEmailPairing());
    } catch (err: any) {
      const errMsg = err.message || JSON.stringify(err);
      logManager.error(
        '[startEmailPairing] Pairing from email authentication failed.',
        errMsg,
      );
      dispatch(BitPayIdActions.failedEmailPairing());
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const startDeeplinkPairing =
  (secret: string, code?: string): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    ongoingProcessManager.show('PAIRING');

    const state = getState();
    const network = state.APP.network;

    try {
      await dispatch(startPairAndLoadUser(network, secret, code));
    } catch (err: any) {
      let errMsg;

      if (isAxiosError(err)) {
        errMsg = JSON.stringify(
          (!looksLikeHtml(err.response?.data) && err.response?.data) ||
            err.message,
        );
      } else if (err instanceof Error) {
        errMsg = err.message;
      } else {
        errMsg = JSON.stringify(err);
      }

      logManager.error('[startDeeplinkPairing] Pairing failed.', errMsg);
      dispatch(BitPayIdActions.failedPairingBitPayId(errMsg));
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const startPairAndLoadUser =
  (
    network: Network,
    secret: string,
    code?: string,
    deviceEvent: DeviceEvent = 'login',
  ): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    if (network !== getState().APP.network) return false;
    invalidateAccountRequests(getState);
    const isCurrent = accountGuard(getState, network);
    let token: string;
    try {
      token = await AuthApi.pair(secret, code);
      if (!isCurrent()) return false;
      dispatch(BitPayIdActions.successPairingBitPayId(network, token));
      logManager.info('Successfully paired with BitPayID.');
    } catch (err: any) {
      if (!isCurrent()) return false;
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        '[startPairAndLoadUser] An error occurred while pairing.',
        errMsg,
      );
      throw err;
    }

    try {
      const {errors, data} = await UserApi.fetchInitialUserData(token);
      if (!isCurrent(token)) return false;

      // handle partial errors
      if (errors) {
        const msg = errors
          .map(e => `${e.path.join('.')}: ${e.message}`)
          .join(',\n');

        logManager.error(
          '[startPairAndLoadUser] One or more errors occurred while fetching initial user data:\n' +
            msg,
        );
      }

      dispatch(startBitPayIdStoreInit(data.user));

      // SumSub Device Intelligence: link this device to the user on login/signup.
      const {givenName, familyName, email} = data.user?.basicInfo || {};
      const fullName = [givenName, familyName].filter(Boolean).join(' ');
      dispatch(
        submitDeviceEvent({
          event: deviceEvent,
          email,
          fullName: fullName || undefined,
        }),
      );

      dispatch(SumSubEffects.startGetKycStatus());
      dispatch(ShopEffects.startFetchCatalog());
      dispatch(ShopEffects.startSyncGiftCards()).then(() =>
        dispatch(ShopEffects.redeemSyncedGiftCards()),
      );
      dispatch(ShopEffects.startGetBillPayAccounts()).catch(_ => {});
    } catch (err) {
      let errMsg;

      if (err instanceof Error) {
        errMsg = `${err.name}: ${err.message}`;
      } else {
        errMsg = JSON.stringify(err);
      }

      logManager.error(
        '[startPairAndLoadUser] An error occurred while fetching user data.',
        errMsg,
      );
    }
    return isCurrent(token);
  };

export const startDisconnectBitPayId =
  (): Effect<Promise<void>> => async (dispatch, getState) => {
    ongoingProcessManager.show('LOGGING_OUT');

    const {APP} = getState();
    invalidateAccountRequests(getState);
    dispatch(BitPayIdActions.bitPayIdDisconnected(APP.network));
    // These caches are scoped to a network, so clear them before another
    // account can pair while the previous session is signing out.
    dispatch(setEmailNotificationsAccepted(false, null));
    dispatch(setPasskeyStatus(false));
    dispatch(setPasskeyCredentials([]));
    dispatch(SumSubActions.resetKyc(APP.network));
    dispatch(resetKycGetVerifiedModal());
    dispatch(ShopActions.clearedBillPayAccounts({network: APP.network}));
    dispatch(ShopActions.clearedBillPayPayments({network: APP.network}));
    const stillSignedOut = accountGuard(getState, APP.network);

    try {
      const {isAuthenticated, csrfToken} =
        (await AuthApi.fetchSession(APP.network)) || {};

      if (!stillSignedOut()) return ongoingProcessManager.hide();
      if (isAuthenticated && csrfToken) {
        await AuthApi.logout(APP.network, csrfToken);
        if (!stillSignedOut()) return ongoingProcessManager.hide();
        dispatch(Analytics.track('Log Out User success', {}));
      }
    } catch (err: any) {
      // log but swallow this error
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.debug(
        '[startDisconnectBitPayId] An error occurred while logging out.',
        errMsg,
      );
    }

    try {
      const session = await AuthApi.fetchSession(APP.network);
      if (!stillSignedOut()) return ongoingProcessManager.hide();
      dispatch(BitPayIdActions.successFetchSession(session));
    } catch (err: any) {
      // log but swallow this error
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.debug(
        '[startDisconnectBitPayId] An error occurred while refreshing session.',
        errMsg,
      );
    }

    if (!stillSignedOut()) return ongoingProcessManager.hide();
    try {
      await Analytics.resetIdentity();
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.debug(
        '[startDisconnectBitPayId] An error occurred while clearing Mixpanel data.',
        errMsg,
      );
    }

    // Braze doesn't recommend changeUser to a new EID
    // Keep tracking current EID as part of logout
    // until login with a different user or uninstall the app

    if (!stillSignedOut()) return ongoingProcessManager.hide();
    try {
      await clearAllCookiesEverywhere();
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.debug(
        '[startDisconnectBitPayId] An error occurred while clearing cookies.',
        errMsg,
      );
    }

    ongoingProcessManager.hide();
  };

export const startFetchBasicInfo =
  (
    token: string,
    params: {includeExternalData?: boolean} = {
      includeExternalData: false,
    },
  ): Effect<Promise<BasicUserInfo | undefined>> =>
  async (dispatch, getState) => {
    const {network} = getState().APP;
    const isCurrent = accountGuard(getState, network);
    if (!token || !isCurrent(token)) return;
    try {
      const user = await UserApi.fetchBasicInfo(token, {
        ...params,
        includeMethodData: true,
      });
      if (!isCurrent(token)) return;
      dispatch(BitPayIdActions.successFetchBasicInfo(network, user));
      return user;
    } catch (err: any) {
      if (!isCurrent(token)) return;
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        '[startFetchBasicInfo] Failed to fetch basic user info',
        errMsg,
      );
      dispatch(BitPayIdActions.failedFetchBasicInfo());
      throw err;
    }
  };

export const startFetchSecuritySettings =
  (): Effect<Promise<SecuritySettings>> => async (dispatch, getState) =>
    (async () => {
      try {
        const {APP, BITPAY_ID} = getState();
        const securitySettings = await BitPayIdApi.apiCall(
          BITPAY_ID.apiToken[APP.network],
          'getSecuritySettings',
        );
        dispatch(
          BitPayIdActions.successFetchSecuritySettings(
            APP.network,
            securitySettings,
          ),
        );
        return securitySettings;
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          '[startFetchSecuritySettings] Failed to fetch security settings.',
          errMsg,
        );
        throw err;
      }
    })();

export const startToggleTwoFactorAuthEnabled =
  (twoFactorCode: string): Effect<Promise<void>> =>
  async (dispatch, getState) =>
    (async () => {
      try {
        const {APP, BITPAY_ID} = getState();
        const newSecuritySettings = await BitPayIdApi.apiCall(
          BITPAY_ID.apiToken[APP.network],
          'toggleTwoFactorAuthEnabled',
          {code: twoFactorCode},
        );
        dispatch(
          BitPayIdActions.successFetchSecuritySettings(
            APP.network,
            newSecuritySettings,
          ),
        );
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          '[startToggleTwoFactorAuthEnabled] Failed to toggle two-factor settings.',
          errMsg,
        );
        throw err;
      }
    })();

export const startFetchReceivingAddresses =
  (params?: {
    email?: string;
    currency?: string;
  }): Effect<Promise<ReceivingAddress[]>> =>
  async (dispatch, getState) =>
    (async () => {
      try {
        const {APP, BITPAY_ID} = getState();
        const accountAddresses: ReceivingAddress[] = BITPAY_ID.user[APP.network]
          ? await BitPayIdApi.apiCall(
              BITPAY_ID.apiToken[APP.network],
              params ? 'findWalletsByEmail' : 'findWallets',
              params,
            )
          : await axios
              .post(
                `${BASE_BITPAY_URLS[APP.network]}/api/v2`,
                {
                  method: 'findWalletsByEmail',
                  params: JSON.stringify(params),
                },
                {
                  headers: NO_CACHE_HEADERS,
                },
              )
              .then(res => res.data?.data || res.data);
        const receivingAddresses = accountAddresses
          .filter(address => address.usedFor?.payToEmail)
          .map(address => {
            const {coin, chain} = getCoinAndChainFromCurrencyCode(
              address.currency,
            );
            return {
              ...address,
              coin,
              chain,
            };
          });
        if (!params) {
          dispatch(
            BitPayIdActions.successFetchReceivingAddresses(
              APP.network,
              receivingAddresses,
            ),
          );
        }
        return receivingAddresses;
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          '[startFetchReceivingAddresses] Failed to fetch receiving addresses.',
          errMsg,
        );
        throw err;
      }
    })();

export const startUpdateReceivingAddresses =
  (
    newReceivingAddresses: ReceivingAddress[],
    twoFactorCode: string,
  ): Effect<Promise<void>> =>
  async (dispatch, getState) =>
    (async () => {
      try {
        const {APP, BITPAY_ID} = getState();
        const wallets = newReceivingAddresses.map(address => ({
          ...address,
          use: 'payToEmail',
        }));
        await BitPayIdApi.apiCall(
          BITPAY_ID.apiToken[APP.network],
          'setPayToEmailWallets',
          {
            wallets,
            twoFactorCode,
          },
        );
        await dispatch(startFetchReceivingAddresses());
      } catch (err: any) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          '[startUpdateReceivingAddresses] Failed to update receiving addresses.',
          errMsg,
        );
        throw err;
      }
    })();

export const startSubmitForgotPasswordEmail =
  ({
    email,
    gCaptchaResponse,
  }: {
    email: string;
    gCaptchaResponse?: string;
  }): Effect =>
  async (dispatch, getState) => {
    const {APP, BITPAY_ID} = getState();
    const errMsg = t('Error sending forgot password request.');

    try {
      dispatch(BitPayIdActions.resetForgotPasswordEmailStatus());
      ongoingProcessManager.show('SENDING_EMAIL');
      const data = await AuthApi.submitForgotPasswordEmail(
        APP.network,
        BITPAY_ID.session.csrfToken,
        email,
        gCaptchaResponse,
      );
      if (data.success) {
        dispatch(submitDeviceEvent({event: 'password-reset-request', email}));

        dispatch(
          BitPayIdActions.forgotPasswordEmailStatus(
            'success',
            t(
              "Email sent. If an account with that email address exists, you'll receive an email with a link to reset your password.",
            ),
          ),
        );
      } else {
        dispatch(
          BitPayIdActions.forgotPasswordEmailStatus(
            'failed',
            data.message || errMsg,
          ),
        );
      }
    } catch {
      dispatch(BitPayIdActions.forgotPasswordEmailStatus('failed', errMsg));
    } finally {
      ongoingProcessManager.hide();
    }
  };

export const startResetMethodUser =
  (): Effect<Promise<any>> => async (dispatch, getState) => {
    const {APP, BITPAY_ID} = getState();
    await BitPayIdApi.getInstance()
      .request('resetMethodUser', BITPAY_ID.apiToken[APP.network])
      .then(res => {
        if (res?.data?.error) {
          throw new Error(res.data.error);
        }
        dispatch(BitPayIdActions.successResetMethodUser(APP.network));
        return res.data.data as any;
      })
      .catch(err => {
        logManager.error(`failed [startResetMethodUser]: ${err.message}`);
        throw err;
      });
  };
