/**
 * MoonpayEmbeddedCredentialManager
 *
 * Global, invisible component mounted at the app root. It runs the
 * MoonPay check-connection frame as soon as the user conditions are met
 * (iOS, US, user with eid, Apple Pay supported) and stores the
 * resulting credentials in the module-level cache in buy-crypto.effects.ts.
 *
 * BuyAndSellRoot (and any other screen) can then read those credentials
 * synchronously without having to run the frame themselves.
 *
 * Lifecycle:
 *  1. Detect conditions met → call moonpayCreateSession → get sessionToken
 *  2. Render <MoonPayCheckFrame> with that token (invisible WebView)
 *  3a. onActive        → store credentials + schedule expiry refresh
 *  3b. onConnectionRequired → store anonymous credentials (user needs to connect
 *                             via the onboarding flow in BuyAndSellRoot)
 *  3c. onError "failed/unexpected" → render <MoonPayResetFrame>, then restart from 1
 *  4. Before credentials expire → clear + restart from 1
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Platform} from 'react-native';
import ApplePushProvisioningModule from '../../../lib/apple-push-provisioning/ApplePushProvisioning';
import {useAppSelector} from '../../../utils/hooks';
import {useStartupSettled} from '../../../utils/startupSignals';
import {
  clearMoonpayEmbeddedCredentials,
  getMoonpayEmbeddedStatus,
  isMoonpayEmbeddedCredentialsValid,
  registerMoonpayEmbeddedRecheckListener,
  setMoonpayEmbeddedAnonymousCredentials,
  setMoonpayEmbeddedCredentials,
  resolveMoonpayEmbeddedCapabilities,
  setMoonpayEmbeddedApplePaySupported,
  setMoonpayEmbeddedGooglePaySupported,
  setMoonpayEmbeddedEnabled,
  setMoonpayEmbeddedStatus,
  setMoonpayEmbeddedCheckReason,
  setMoonpayEmbeddedDisabledReason,
} from '../../../store/buy-crypto/buy-crypto.effects';
import {MoonPayCheckFrame} from './MoonpayEmbeddedCheckConnection';
import {MoonPayResetFrame} from './MoonPayResetFrame';
import {
  getMoonpayEmbeddedDisabledReason,
  getMoonpayUnavailableReason,
  moonpayEnv,
} from '../buy-crypto/utils/moonpay-utils';
import {MoonpayClientCredentials} from '../utils/moonpayFrameCrypto';
import {logManager} from '../../../managers/LogManager';
import {
  MoonpayCreateSessionData,
  MoonpayCreateSessionRequestData,
} from '../../../store/buy-crypto/buy-crypto.models';
import {User} from '../../../store/bitpay-id/bitpay-id.models';
import {getCachedExternalServicesConfig} from '../../../store/external-services/external-services.effects';
import {ExternalServicesConfig} from '../../../store/external-services/external-services.types';
import {Key, Wallet} from '../../../store/wallet/wallet.models';
import {RootState} from '../../../store';
import {navigationRef} from '../../NavigationService';

/** How long after startup settles the connection check may start. */
const MOONPAY_CHECK_DELAY_MS = 5000;

/**
 * ExternalServicesScreens.ROOT_BUY_AND_SELL (Buy and Sell share it). A
 * string here: importing the enum would pull ExternalServicesGroup -> Root
 * into this module.
 */
const BUY_AND_SELL_ROUTE = 'BuyAndSellRoot';

/** Refresh credentials this many ms before expiry. */
const EXPIRY_BUFFER_MS = 5 * 60 * 1000; // 5 min

const CHECK_RETRY_DELAYS_MS = [30 * 1000, 2 * 60 * 1000, 5 * 60 * 1000];

export function MoonpayEmbeddedCredentialManager() {
  const network = useAppSelector(({APP}) => APP.network);
  const user: User = useAppSelector(({BITPAY_ID}) => BITPAY_ID.user[network]);
  const anonymousEid = useAppSelector(({APP}) => APP.brazeEid);
  const locationData = useAppSelector(({LOCATION}) => LOCATION.locationData);
  const allKeys: {[key: string]: Key} = useAppSelector(
    ({WALLET}: RootState) => WALLET.keys,
  );
  const country = locationData?.countryShortCode;

  const hasEligibleWallet = useMemo(() => {
    const keysList = Object.values(allKeys).filter(k => k.backupComplete);
    return keysList.some(key =>
      key.wallets?.some(w => w.credentials && w.isComplete()),
    );
  }, [allKeys]);

  const [applePaySupported, setApplePaySupported] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | undefined>();
  const [runReset, setRunReset] = useState(false);
  // Incremented to re-trigger session creation after reset / expiry
  const [checkTrigger, setCheckTrigger] = useState(0);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const retryCountRef = useRef(0);
  const userEid = user?.eid ?? anonymousEid;
  // The check mounts an invisible WebView (on Android, the process's first
  // WebView initialises Chromium on the UI thread — 300 ms frames on a
  // mid-range phone), generates an x25519 key pair and makes a network
  // round-trip. None of it is needed for the first screen, and run right as
  // that screen appears it janks the user's first look, so it waits a few
  // quiet seconds past startup. Buy/Sell already handles a check in flight.
  const startupSettled = useStartupSettled(MOONPAY_CHECK_DELAY_MS);
  // ...unless the user opens Buy/Sell inside that window: then the check is
  // what they are waiting for, so it starts at once.
  const [buySellOpened, setBuySellOpened] = useState(false);
  useEffect(() => {
    if (startupSettled || buySellOpened) {
      return;
    }
    const check = () => {
      const route = navigationRef.isReady()
        ? navigationRef.getCurrentRoute()?.name
        : undefined;
      if (route === BUY_AND_SELL_ROUTE) {
        setBuySellOpened(true);
      }
    };
    check();
    return navigationRef.addListener('state', check);
  }, [startupSettled, buySellOpened]);
  const checkAllowed = startupSettled || buySellOpened;

  // If no cached external services config exists yet, use local conditions.
  // Once the config is available, disable embedded MoonPay if embeddedBuyDisabled is true.
  const cachedConfigObj = getCachedExternalServicesConfig();
  const cachedConfig: ExternalServicesConfig | undefined =
    cachedConfigObj?.config;

  // Apple Pay embedded additionally needs native wallet support.
  const applePaySupportConditionsMet =
    Platform.OS === 'ios' && applePaySupported;

  // Google Pay embedded is Android only. Whether the device can actually run it
  // is decided inside the WebView by the Payment Request API, which the frame
  // reports back as 'unsupported' when it is missing.
  const googlePaySupportConditionsMet = Platform.OS === 'android';

  // No point connecting if the global switch is off, or if every specific
  // embedded payment method (Apple Pay, Google Pay, Cards, SEPA) has been
  // disabled by config (or, for the wallets, unsupported on this device).
  const moonpayEmbeddedDisabledReason = getMoonpayEmbeddedDisabledReason({
    country,
    customerId: userEid,
    buyCryptoConfig: cachedConfig?.buyCrypto,
    configLoaded: !!cachedConfigObj,
    support: {
      applePaySupported: applePaySupportConditionsMet,
      googlePaySupported: googlePaySupportConditionsMet,
    },
  });
  const moonpayEmbeddedEnabled = !moonpayEmbeddedDisabledReason;

  // -------------------------------------------------------------------------
  // Keep module-level cache in sync with the derived flags
  // -------------------------------------------------------------------------
  useEffect(() => {
    setMoonpayEmbeddedEnabled(moonpayEmbeddedEnabled);
  }, [moonpayEmbeddedEnabled]);

  useEffect(() => {
    setMoonpayEmbeddedDisabledReason(moonpayEmbeddedDisabledReason);
  }, [moonpayEmbeddedDisabledReason]);

  useEffect(() => {
    setMoonpayEmbeddedApplePaySupported(applePaySupportConditionsMet);
  }, [applePaySupportConditionsMet]);

  useEffect(() => {
    setMoonpayEmbeddedGooglePaySupported(googlePaySupportConditionsMet);
  }, [googlePaySupportConditionsMet]);

  // -------------------------------------------------------------------------
  // Register recheck listener so external screens (e.g. MoonpayConnectionSettings)
  // can trigger a new session after an unlink/reset.
  // -------------------------------------------------------------------------
  const restartCheck = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    clearMoonpayEmbeddedCredentials();
    setMoonpayEmbeddedAnonymousCredentials(undefined);
    setMoonpayEmbeddedStatus(undefined);
    setSessionToken(undefined);
    setCheckTrigger(t => t + 1);
  }, []);

  useEffect(() => {
    const unregister = registerMoonpayEmbeddedRecheckListener(restartCheck);
    return unregister;
  }, [restartCheck]);

  const failCheck = useCallback(
    (reason: string) => {
      setMoonpayEmbeddedCheckReason(reason);
      setMoonpayEmbeddedStatus('error');
      const delay = CHECK_RETRY_DELAYS_MS[retryCountRef.current];
      if (delay === undefined) {
        logManager.debug(
          `[MoonpayEmbeddedCredentialManager]: check failed (${reason}), no more automatic retries.`,
        );
        return;
      }
      retryCountRef.current += 1;
      logManager.debug(
        `[MoonpayEmbeddedCredentialManager]: check failed (${reason}), retrying in ${
          delay / 1000
        }s.`,
      );
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(restartCheck, delay);
    },
    [restartCheck],
  );

  // -------------------------------------------------------------------------
  // Check Apple Pay availability once (or when context changes)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let mounted = true;
    ApplePushProvisioningModule.canAddPaymentPass()
      .then((can: boolean) => {
        if (mounted) setApplePaySupported(!!can);
      })
      .catch(() => {
        if (mounted) setApplePaySupported(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // -------------------------------------------------------------------------
  // Schedule a credentials refresh before they expire
  // -------------------------------------------------------------------------
  const scheduleRefresh = useCallback(
    (credentials: MoonpayClientCredentials) => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      if (!credentials.expiresAt) return;

      const expiresMs = new Date(credentials.expiresAt).getTime();
      const refreshIn = expiresMs - Date.now() - EXPIRY_BUFFER_MS;

      if (refreshIn <= 0) {
        // Already near or past expiry — refresh immediately
        restartCheck();
        return;
      }

      refreshTimerRef.current = setTimeout(() => {
        logManager.debug(
          '[MoonpayEmbeddedCredentialManager]: credentials near expiry — refreshing.',
        );
        restartCheck();
      }, refreshIn);
    },
    [restartCheck],
  );

  // -------------------------------------------------------------------------
  // Create a session token and render the check frame
  // -------------------------------------------------------------------------
  useEffect(() => {
    // Enabled is published immediately (above) so Buy/Sell sees the usual
    // "check pending" state; only the check itself waits for startup.
    if (!moonpayEmbeddedEnabled || !userEid || !checkAllowed) return;

    // Skip if we already have valid credentials
    if (isMoonpayEmbeddedCredentialsValid()) return;

    // Skip if a session token is already loaded and waiting for the frame
    if (sessionToken) return;

    // Skip if currently resetting
    if (runReset) return;

    const currentStatus = getMoonpayEmbeddedStatus();
    if (currentStatus !== undefined && currentStatus !== 'checking') return;

    const keysList: Key[] = Object.values(allKeys).filter(
      key => key.backupComplete,
    );

    let selectedWallet: Wallet | undefined;
    if (keysList[0]) {
      const walletIsSupported = (wallet: Wallet): boolean => {
        return wallet.credentials && wallet.isComplete();
      };

      const keyHasSupportedWallets = (wallets: Wallet[]): boolean => {
        const supportedWallets = wallets.filter(wallet =>
          walletIsSupported(wallet),
        );
        return !!supportedWallets[0];
      };

      const availableKeys = keysList.filter(key => {
        return key.wallets && keyHasSupportedWallets(key.wallets);
      });

      if (availableKeys[0]) {
        const firstKey = availableKeys[0];

        const firstKeyAllWallets: Wallet[] = firstKey?.wallets ?? [];
        let allowedWallets = firstKeyAllWallets.filter(wallet =>
          walletIsSupported(wallet),
        );

        selectedWallet = allowedWallets[0];
      }
    }

    if (!selectedWallet) {
      logManager.debug(
        `[MoonpayEmbeddedCredentialManager]: session creation failed. No eligible wallets found for user ${userEid}.`,
      );
      setMoonpayEmbeddedCheckReason('no eligible wallet');
      setMoonpayEmbeddedStatus(undefined);
      return;
    }
    const sessionWallet = selectedWallet;

    let cancelled = false;

    const createSession = async () => {
      try {
        setMoonpayEmbeddedCheckReason(undefined);
        setMoonpayEmbeddedStatus('checking');
        let reqData: MoonpayCreateSessionRequestData = {
          env: moonpayEnv,
          externalCustomerId: userEid,
        };

        if (user?.email && user?.phone) {
          reqData.phoneNumber = user.phone;
          reqData.email = user.email;
        }
        const _data: any = await sessionWallet.moonpayCreateSession(reqData);
        const data: MoonpayCreateSessionData = _data?.body ?? _data;

        if (!data?.sessionToken) {
          if (!cancelled) {
            logManager.debug(
              `[MoonpayEmbeddedCredentialManager]: session creation failed. No session token returned for user ${userEid}.`,
            );
            failCheck('no session token');
          }
          return;
        }

        if (!cancelled) {
          setSessionToken(data.sessionToken);
        }
      } catch (err) {
        if (!cancelled) {
          logManager.debug(
            `[MoonpayEmbeddedCredentialManager]: session creation failed. ${
              err instanceof Error ? err.message : JSON.stringify(err)
            }`,
          );
          failCheck('session request failed');
        }
      }
    };

    createSession();

    return () => {
      cancelled = true;
    };
    // checkTrigger is intentionally included so a reset / expiry re-runs this.
    // hasEligibleWallet (not allKeys) is used so the effect only re-triggers
    // when wallet availability changes (false→true), not on every Redux action
    // that produces a new allKeys reference (balance updates, etc.).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    moonpayEmbeddedEnabled,
    userEid,
    checkTrigger,
    hasEligibleWallet,
    checkAllowed,
  ]);

  // -------------------------------------------------------------------------
  // Cleanup timer on unmount
  // -------------------------------------------------------------------------
  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, []);

  // Nothing to render if conditions aren't met
  if (!moonpayEmbeddedEnabled) return null;

  // Reset frame — headless, clears the user's MoonPay session
  if (runReset) {
    return (
      <MoonPayResetFrame
        onComplete={() => {
          logManager.debug(
            '[MoonpayEmbeddedCredentialManager]: reset complete — restarting check.',
          );
          setRunReset(false);
          clearMoonpayEmbeddedCredentials();
          setMoonpayEmbeddedStatus(undefined);
          setSessionToken(undefined);
          setCheckTrigger(t => t + 1);
        }}
        onError={error => {
          logManager.error(
            `[MoonpayEmbeddedCredentialManager]: reset error [${error.code}] ${error.message}`,
          );
          setRunReset(false);
          failCheck('reset error');
        }}
      />
    );
  }

  // Check-connection frame — invisible WebView
  if (!sessionToken) return null;

  return (
    <MoonPayCheckFrame
      key={sessionToken}
      sessionToken={sessionToken}
      onActive={(credentials, _channelId) => {
        logManager.debug(
          '[MoonpayEmbeddedCredentialManager]: active — credentials stored.',
        );
        setSessionToken(undefined); // token consumed (single-use)
        retryCountRef.current = 0;
        setMoonpayEmbeddedCredentials(credentials);
        setMoonpayEmbeddedStatus('active');
        scheduleRefresh(credentials);
        resolveMoonpayEmbeddedCapabilities(credentials.accessToken);
      }}
      onConnectionRequired={anonymousCredentials => {
        logManager.debug(
          '[MoonpayEmbeddedCredentialManager]: connectionRequired — anonymous credentials stored.',
        );
        setSessionToken(undefined); // token consumed (single-use)
        retryCountRef.current = 0;
        setMoonpayEmbeddedAnonymousCredentials(anonymousCredentials);
        setMoonpayEmbeddedStatus('connectionRequired');
        // Schedule re-check when anonymous credentials expire
        scheduleRefresh(anonymousCredentials);
      }}
      onError={error => {
        logManager.debug(
          `[MoonpayEmbeddedCredentialManager]: error [${error.code}] ${error.message}`,
        );
        setSessionToken(undefined);
        if (
          error.code === 'failed' &&
          error.message === 'Current customer unexpected response'
        ) {
          setRunReset(true);
        } else if (error.code === 'failed') {
          setMoonpayEmbeddedStatus('failed');
        } else {
          failCheck(error.code || 'unknown');
        }
      }}
      onPending={() => {
        setSessionToken(undefined);
        retryCountRef.current = 0;
        setMoonpayEmbeddedStatus('pending');
      }}
      onUnavailable={reason => {
        const unavailableReason = getMoonpayUnavailableReason(reason);
        logManager.debug(
          `[MoonpayEmbeddedCredentialManager]: unavailable (${unavailableReason}).`,
        );
        setSessionToken(undefined);
        retryCountRef.current = 0;
        setMoonpayEmbeddedCheckReason(unavailableReason);
        setMoonpayEmbeddedStatus('unavailable');
      }}
      onTermsAcceptanceRequired={() => {
        logManager.debug(
          '[MoonpayEmbeddedCredentialManager]: termsAcceptanceRequired — MoonPay terms must be accepted again.',
        );
        setSessionToken(undefined);
        retryCountRef.current = 0;
        setMoonpayEmbeddedStatus('termsAcceptanceRequired');
      }}
    />
  );
}
