import {getBanxaFiatAmountLimits} from '../../navigation/services/buy-crypto/utils/banxa-utils';
import {getMoonpayFiatAmountLimits} from '../../navigation/services/buy-crypto/utils/moonpay-utils';
import {getRampFiatAmountLimits} from '../../navigation/services/buy-crypto/utils/ramp-utils';
import {getSardineFiatAmountLimits} from '../../navigation/services/buy-crypto/utils/sardine-utils';
import {getSimplexFiatAmountLimits} from '../../navigation/services/buy-crypto/utils/simplex-utils';
import {getTransakFiatAmountLimits} from '../../navigation/services/buy-crypto/utils/transak-utils';
import {navigationRef} from '../../Root';
import {Effect} from '../index';
import {BuyCryptoLimits, MoonpayEmbeddedCredentials} from './buy-crypto.models';
import {Analytics} from '../analytics/analytics.effects';
import {BuyCryptoExchangeKey} from '../../navigation/services/buy-crypto/utils/buy-crypto-utils';
import {logManager} from '../../managers/LogManager';
import {moonpayGetPaymentMethodsEmbedded} from './effects/moonpay/moonpay';
import {ExternalServicesScreens} from '../../navigation/services/ExternalServicesGroup';
import {MoonpayClientCredentials} from '../../navigation/services/utils/moonpayFrameCrypto';
import {PaymentMethodKey} from '../../navigation/services/buy-crypto/constants/BuyCryptoConstants';
import {Rates} from '../rate/rate.models';

// ---------------------------------------------------------------------------
// MoonPay Embedded — module-level cache
// ---------------------------------------------------------------------------
// Credentials obtained from the check-connection frame. Reused across
// purchases; refreshed automatically by MoonpayEmbeddedCredentialManager.
let _moonpayEmbeddedCredentials: MoonpayEmbeddedCredentials | undefined;

// Status of the last completed check-connection frame run.
export type MoonpayEmbeddedCheckStatus =
  | 'checking'
  | 'active'
  | 'connectionRequired'
  | 'pending'
  | 'unavailable'
  | 'failed'
  | 'termsAcceptanceRequired'
  | 'error';

let _moonpayEmbeddedStatus: MoonpayEmbeddedCheckStatus | undefined;

type MoonpayEmbeddedStatusListener = (
  status: MoonpayEmbeddedCheckStatus | undefined,
) => void;

const _moonpayEmbeddedStatusListeners =
  new Set<MoonpayEmbeddedStatusListener>();

let _moonpayEmbeddedCheckReason: string | undefined;

let _moonpayEmbeddedDisabledReason: string | undefined;

// Anonymous credentials returned when the user is not yet connected.
let _moonpayEmbeddedAnonymousCredentials: MoonpayClientCredentials | undefined;

export const getMoonpayEmbeddedCredentials = ():
  | MoonpayEmbeddedCredentials
  | undefined => _moonpayEmbeddedCredentials;

export const setMoonpayEmbeddedCredentials = (
  data: MoonpayEmbeddedCredentials,
): void => {
  _moonpayEmbeddedCredentials = data;
};

export const clearMoonpayEmbeddedCredentials = (): void => {
  _moonpayEmbeddedCredentials = undefined;
};

export const isMoonpayEmbeddedCredentialsValid = (): boolean => {
  if (!_moonpayEmbeddedCredentials) return false;
  if (!_moonpayEmbeddedCredentials.expiresAt) return false; // TODO: review this casae — should we consider credentials without expiry as valid indefinitely, or treat them as invalid/expired?
  // Consider valid if more than 60 seconds remain
  return (
    new Date(_moonpayEmbeddedCredentials.expiresAt).getTime() - Date.now() >
    60_000
  );
};

export const getMoonpayEmbeddedStatus = ():
  | MoonpayEmbeddedCheckStatus
  | undefined => _moonpayEmbeddedStatus;

export const setMoonpayEmbeddedStatus = (
  status: MoonpayEmbeddedCheckStatus | undefined,
): void => {
  _moonpayEmbeddedStatus = status;
  _moonpayEmbeddedStatusListeners.forEach(listener => listener(status));
};

export const subscribeMoonpayEmbeddedStatus = (
  listener: MoonpayEmbeddedStatusListener,
): (() => void) => {
  _moonpayEmbeddedStatusListeners.add(listener);
  return () => {
    _moonpayEmbeddedStatusListeners.delete(listener);
  };
};

export const getMoonpayEmbeddedCheckReason = (): string | undefined =>
  _moonpayEmbeddedCheckReason;

export const setMoonpayEmbeddedCheckReason = (
  reason: string | undefined,
): void => {
  _moonpayEmbeddedCheckReason = reason;
};

export const getMoonpayEmbeddedDisabledReason = (): string | undefined =>
  _moonpayEmbeddedDisabledReason;

export const setMoonpayEmbeddedDisabledReason = (
  reason: string | undefined,
): void => {
  _moonpayEmbeddedDisabledReason = reason;
};

export const getMoonpayEmbeddedAnonymousCredentials = ():
  | MoonpayClientCredentials
  | undefined => _moonpayEmbeddedAnonymousCredentials;

export const setMoonpayEmbeddedAnonymousCredentials = (
  creds: MoonpayClientCredentials | undefined,
): void => {
  _moonpayEmbeddedAnonymousCredentials = creds;
};

// Whether the full MoonPay embedded feature is enabled for this device/user.
// Set by MoonpayEmbeddedCredentialManager whenever conditions change.
let _moonpayEmbeddedEnabled: boolean = false;

export const getMoonpayEmbeddedEnabled = (): boolean => _moonpayEmbeddedEnabled;

export const setMoonpayEmbeddedEnabled = (enabled: boolean): void => {
  _moonpayEmbeddedEnabled = enabled;
};

// Whether this device can use Apple Pay for the embedded flow. Set by
// MoonpayEmbeddedCredentialManager, which runs the native check.
let _moonpayEmbeddedApplePaySupported: boolean = false;

export const getMoonpayEmbeddedApplePaySupported = (): boolean =>
  _moonpayEmbeddedApplePaySupported;

export const setMoonpayEmbeddedApplePaySupported = (
  supported: boolean,
): void => {
  _moonpayEmbeddedApplePaySupported = supported;
};

// Whether Google Pay can run in the embedded flow on this device (Android).
// Whether the device can actually complete a payment is decided inside the
// WebView by the Payment Request API, which the frame reports back.
let _moonpayEmbeddedGooglePaySupported: boolean = false;

// Whether MoonPay offers Google Pay to this customer, from the payment methods
// endpoint. Undefined until it has been read: it needs credentials, so it
// cannot be known before connecting, and treating unknown as unavailable would
// send every customer to the standard flow until it resolves.
let _moonpayEmbeddedGooglePayActive: boolean | undefined;

export const getMoonpayEmbeddedGooglePaySupported = (): boolean =>
  _moonpayEmbeddedGooglePaySupported &&
  _moonpayEmbeddedGooglePayActive !== false;

export const setMoonpayEmbeddedGooglePaySupported = (
  supported: boolean,
): void => {
  _moonpayEmbeddedGooglePaySupported = supported;
};

// Whether MoonPay allows SEPA to run headless for this customer.
// MoonPay reports it per account in the payment methods endpoint (capabilities.requiresWidget).
let _moonpayEmbeddedSepaSupported: boolean = false;

export const getMoonpayEmbeddedSepaSupported = (): boolean =>
  _moonpayEmbeddedSepaSupported;

export const setMoonpayEmbeddedSepaSupported = (supported: boolean): void => {
  _moonpayEmbeddedSepaSupported = supported;
};

/**
 * Asks MoonPay which embedded payment methods this customer can use and caches
 * the answers. It needs credentials, so it can only run once they exist.
 */
export const resolveMoonpayEmbeddedCapabilities = async (
  accessToken: string,
): Promise<void> => {
  try {
    const data = await moonpayGetPaymentMethodsEmbedded({accessToken});
    const sepaConfig = data?.paymentMethodConfigs?.find(
      config => config.type === 'sepa',
    );
    const supported =
      !!sepaConfig?.availability?.active &&
      sepaConfig?.capabilities?.requiresWidget === false;

    setMoonpayEmbeddedSepaSupported(supported);
    logManager.debug(
      `[MoonpayEmbedded]: SEPA headless supported: ${supported}`,
    );

    // Google Pay is only ruled out when MoonPay says so explicitly: an absent
    // config means this response says nothing about it, and the frame is the
    // one that decides whether the device can run it.
    const googlePayConfig = data?.paymentMethodConfigs?.find(
      config => config.type === 'google_pay',
    );
    _moonpayEmbeddedGooglePayActive = googlePayConfig
      ? googlePayConfig.availability?.active !== false &&
        googlePayConfig.capabilities?.requiresWidget !== true
      : undefined;
    logManager.debug(
      `[MoonpayEmbedded]: Google Pay offered by MoonPay: ${_moonpayEmbeddedGooglePayActive}`,
    );
  } catch (err) {
    setMoonpayEmbeddedSepaSupported(false);
    // Left as unknown on purpose: a failed read is not MoonPay declining it.
    _moonpayEmbeddedGooglePayActive = undefined;
    logManager.debug(
      `[MoonpayEmbedded]: could not resolve embedded capabilities. ${
        err instanceof Error ? err.message : JSON.stringify(err)
      }`,
    );
  }
};

// Listener registered by MoonpayEmbeddedCredentialManager to trigger a recheck
// from anywhere in the app (e.g. after an unlink reset completes).
let _moonpayEmbeddedRecheckListener: (() => void) | undefined;

export const registerMoonpayEmbeddedRecheckListener = (
  fn: () => void,
): (() => void) => {
  _moonpayEmbeddedRecheckListener = fn;
  return () => {
    _moonpayEmbeddedRecheckListener = undefined;
  };
};

/** Call this after a reset/unlink to make the manager create a new session. */
export const requestMoonpayEmbeddedRecheck = (): void => {
  _moonpayEmbeddedRecheckListener?.();
};

export const MOONPAY_EMBEDDED_CHECK_WAIT_MS = 12 * 1000;

const isMoonpayEmbeddedStatusSettled = (
  status: MoonpayEmbeddedCheckStatus | undefined,
): boolean => status !== undefined && status !== 'checking';

export const waitForMoonpayEmbeddedCheck = (
  timeoutMs: number,
): Promise<MoonpayEmbeddedCheckStatus | undefined> => {
  // termsAcceptanceRequired is checked again because the customer may have
  // accepted the terms on MoonPay's website since the last check.
  const needsRecheck =
    _moonpayEmbeddedStatus === 'error' ||
    _moonpayEmbeddedStatus === 'termsAcceptanceRequired' ||
    (_moonpayEmbeddedStatus === 'active' &&
      !isMoonpayEmbeddedCredentialsValid());
  if (needsRecheck) {
    requestMoonpayEmbeddedRecheck();
  } else if (_moonpayEmbeddedStatus !== 'checking') {
    return Promise.resolve(_moonpayEmbeddedStatus);
  }
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timeout);
      _moonpayEmbeddedStatusListeners.delete(listener);
      resolve(_moonpayEmbeddedStatus);
    };
    const listener: MoonpayEmbeddedStatusListener = status => {
      if (isMoonpayEmbeddedStatusSettled(status)) {
        finish();
      }
    };
    const timeout = setTimeout(finish, timeoutMs);
    _moonpayEmbeddedStatusListeners.add(listener);
  });
};
// ---------------------------------------------------------------------------

export const calculateAltFiatToUsd =
  (
    altFiatAmount: number,
    altFiatCurrency: string,
  ): Effect<number | undefined> =>
  (dispatch, getState) => {
    const state = getState();
    const allRates: Rates = state.RATE.rates;

    if (altFiatCurrency.toUpperCase() === 'USD') {
      return altFiatAmount;
    }
    const rateBtcUsd = allRates.btc.find(r => {
      return r.code === 'USD';
    });
    const rateBtcAlt = allRates.btc.find(r => {
      return r.code === altFiatCurrency.toUpperCase();
    });

    if (rateBtcUsd && rateBtcAlt?.rate && rateBtcAlt.rate > 0) {
      const rateAltUsd = rateBtcUsd.rate / rateBtcAlt.rate;
      const equivalentAmount = +(altFiatAmount * rateAltUsd).toFixed(2);
      logManager.debug(
        `${altFiatAmount} ${altFiatCurrency} => ${equivalentAmount} USD`,
      );
      return equivalentAmount;
    } else {
      logManager.warn(`There are no rates for : ${altFiatCurrency}-USD`);
      return undefined;
    }
  };

export const calculateUsdToAltFiat =
  (
    usdAmount: number,
    altFiatCurrency: string,
    decimalPrecision: number = 2,
    shouldSkipLogging?: boolean,
  ): Effect<number | undefined> =>
  (dispatch, getState) => {
    const state = getState();
    const allRates: Rates = state.RATE.rates;

    const rateBtcUsd = allRates.btc.find(r => {
      return r.code === 'USD';
    });
    const rateBtcAlt = allRates.btc.find(r => {
      return r.code === altFiatCurrency.toUpperCase();
    });

    if (rateBtcAlt && rateBtcUsd?.rate && rateBtcUsd?.rate > 0) {
      const rateAltUsd = rateBtcAlt.rate / rateBtcUsd.rate;
      const equivalentAmount = +(usdAmount * rateAltUsd).toFixed(
        decimalPrecision,
      );
      if (!shouldSkipLogging) {
        logManager.debug(
          `${usdAmount} USD => ${equivalentAmount} ${altFiatCurrency}`,
        );
      }
      return equivalentAmount;
    } else {
      logManager.warn(`There are no rates for : USD-${altFiatCurrency}`);
      return undefined;
    }
  };

export const calculateAnyFiatToAltFiat =
  (
    fromFiatAmount: number,
    fromFiatCurrency: string,
    toFiatCurrency: string,
  ): Effect<number | undefined> =>
  (dispatch, getState) => {
    const state = getState();
    const allRates: Rates = state.RATE.rates;

    if (fromFiatCurrency.toUpperCase() === toFiatCurrency.toUpperCase()) {
      return fromFiatAmount;
    }
    const rateBtcFromFiat = allRates.btc.find(r => {
      return r.code === fromFiatCurrency.toUpperCase();
    });
    const rateBtcToFiat = allRates.btc.find(r => {
      return r.code === toFiatCurrency.toUpperCase();
    });

    if (rateBtcToFiat && rateBtcFromFiat?.rate && rateBtcFromFiat.rate > 0) {
      const newRate = rateBtcToFiat.rate / rateBtcFromFiat.rate;
      const equivalentAmount = +(fromFiatAmount * newRate).toFixed(2);
      logManager.debug(
        `${fromFiatAmount} ${fromFiatCurrency} => ${equivalentAmount} ${toFiatCurrency}`,
      );
      return equivalentAmount;
    } else {
      logManager.warn(
        `There are no rates for : ${rateBtcFromFiat}-${rateBtcToFiat}`,
      );
      return undefined;
    }
  };

export const roundUpNice = (n: number): number => {
  // 50 for hundreds, 500 for thousands, 5000 for tens of thousands, etc.
  // Example 1: roundUpNice(23456.45) = 25000
  // Example 2: roundUpNice(207.75) = 250
  if (n <= 0) return 0;
  const magnitude = Math.pow(10, Math.floor(Math.log10(n)));
  const step = magnitude / 2;
  const rounded = Math.ceil(n / step) * step;
  return rounded;
};

export const getBuyCryptoFiatLimits =
  (
    exchange?: BuyCryptoExchangeKey,
    fiatCurrency?: string,
    paymentMethod?: PaymentMethodKey,
  ): Effect<BuyCryptoLimits> =>
  dispatch => {
    let limits: BuyCryptoLimits = {min: undefined, max: undefined};
    let baseFiatArray: string[];

    logManager.info(
      `Getting buyCrypto fiat limits. Exchange: ${exchange} - fiatCurrency: ${fiatCurrency} - paymentMethod: ${paymentMethod}`,
    );

    switch (exchange) {
      case 'banxa':
        baseFiatArray = ['USD', 'EUR'];
        limits = getBanxaFiatAmountLimits();
        break;
      case 'moonpay':
        baseFiatArray = ['USD', 'EUR'];
        limits = getMoonpayFiatAmountLimits();
        break;
      case 'ramp':
        baseFiatArray = ['USD', 'EUR'];
        limits = getRampFiatAmountLimits();
        break;
      case 'sardine':
        baseFiatArray = ['USD'];
        limits = getSardineFiatAmountLimits();
        break;
      case 'simplex':
        baseFiatArray = ['USD'];
        limits = getSimplexFiatAmountLimits();
        break;
      case 'transak':
        baseFiatArray = ['USD'];
        limits = getTransakFiatAmountLimits(paymentMethod);
        break;
      default:
        baseFiatArray = ['USD', 'EUR'];
        limits = {
          min: Math.min(
            getBanxaFiatAmountLimits().min,
            getMoonpayFiatAmountLimits().min,
            getRampFiatAmountLimits().min,
            getSardineFiatAmountLimits().min,
            getSimplexFiatAmountLimits().min,
            getTransakFiatAmountLimits().min,
          ),
          max: Math.max(
            getBanxaFiatAmountLimits().max,
            getMoonpayFiatAmountLimits().max,
            getRampFiatAmountLimits().max,
            getSardineFiatAmountLimits().max,
            getSimplexFiatAmountLimits().max,
            getTransakFiatAmountLimits().max,
          ),
        };
        break;
    }

    if (baseFiatArray.includes(fiatCurrency || 'USD')) {
      return limits;
    } else {
      return {
        min: limits.min
          ? dispatch(calculateUsdToAltFiat(limits.min, fiatCurrency || 'USD'))
          : undefined,
        max: limits.max
          ? dispatch(calculateUsdToAltFiat(limits.max, fiatCurrency || 'USD'))
          : undefined,
      };
    }
  };

export const goToBuyCrypto = (): Effect<void> => dispatch => {
  dispatch(
    Analytics.track('Clicked Buy Crypto', {
      context: 'Shortcuts',
    }),
  );
  navigationRef.navigate(ExternalServicesScreens.ROOT_BUY_AND_SELL, {
    context: 'buyCrypto',
  });
};
