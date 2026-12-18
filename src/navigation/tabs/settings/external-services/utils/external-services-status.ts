import axios from 'axios';
import {tradeSourceProperties} from '../../../../../store/analytics/trade-source';
import {Effect} from '../../../../../store';
import {BwcProvider} from '../../../../../lib/bwc';
import {logManager} from '../../../../../managers/LogManager';
import {Key, Wallet} from '../../../../../store/wallet/wallet.models';
import {BuyCryptoActions} from '../../../../../store/buy-crypto';
import {SellCryptoActions} from '../../../../../store/sell-crypto';
import {SwapCryptoActions} from '../../../../../store/swap-crypto';
import {Analytics} from '../../../../../store/analytics/analytics.effects';
import {
  BanxaGetOrderDetailsRequestData,
  BanxaIncomingData,
  BanxaOrderDetailsData,
  BanxaPaymentData,
  MoonpayPaymentData,
  MoonpayTransactionDetailsEmbeddedData,
  MoonpayTransactionStage,
  SardineGetOrderDetailsRequestData,
  SardineIncomingData,
  SardinePaymentData,
  TransakAccessTokenData,
  TransakGetOrderDetailsRequestData,
  TransakIncomingData,
  TransakPaymentData,
} from '../../../../../store/buy-crypto/buy-crypto.models';
import {
  MoonpaySellOrderData,
  MoonpaySellTransactionDetails,
} from '../../../../../store/sell-crypto/models/moonpay-sell.models';
import {
  changellyTxData,
  thorswapTxData,
} from '../../../../../store/swap-crypto/swap-crypto.models';
import {
  ThorswapGetSwapTxData,
  ThorswapGetSwapTxRequestData,
  ThorswapTrackingStatus,
} from '../../../../../store/swap-crypto/models/thorswap.models';
import {
  getMoonpayEmbeddedCredentials,
  isMoonpayEmbeddedCredentialsValid,
} from '../../../../../store/buy-crypto/buy-crypto.effects';
import {
  moonpayGetSellTransactionDetails,
  moonpayGetTransactionDetailsEmbedded,
} from '../../../../../store/buy-crypto/effects/moonpay/moonpay';
import {
  refreshTransakHeadlessUserAuthIfNeeded,
  transakHeadlessGetOrderDetails,
} from '../../../../../store/buy-crypto/effects/transak/transak-headless';
import {banxaEnv} from '../../../../services/buy-crypto/utils/banxa-utils';
import {sardineEnv} from '../../../../services/buy-crypto/utils/sardine-utils';
import {transakEnv} from '../../../../services/buy-crypto/utils/transak-utils';
import {moonpaySellEnv} from '../../../../services/sell-crypto/utils/moonpay-sell-utils';
import {generateMessageId} from '../../../../services/swap-crypto/utils/changelly-utils';
import {thorswapEnv} from '../../../../services/swap-crypto/utils/thorswap-utils';
import {cloneDeep} from '../../../../../utils/object';

/*
 * Status refreshers for the external services history.
 *
 * Each one asks the provider for the latest state of a saved order, copies the
 * changes onto the object it receives and saves them to the store. The details
 * screens pass the order they show, so the screen sees the new values; the
 * history lists go through refreshPendingOrders, which passes copies of the
 * recent orders whose status can still change, so the list shows the current
 * status without opening each order.
 *
 * Without `force`, orders that are already in a final state are skipped.
 */

const walletIsSupported = (wallet: Wallet): boolean =>
  !!(wallet.credentials && wallet.isComplete());

const getAnySupportedWallet = (keys: {[key: string]: Key}) =>
  Object.values(keys)
    .filter(key => key.backupComplete)
    .flatMap(key => key.wallets ?? [])
    .find(walletIsSupported);

const errorToString = (err: unknown) =>
  err instanceof Error ? err.message : JSON.stringify(err);

// ---------------------------------------------------------------------------
// History lists
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

/** Older orders keep their last saved status in the lists; their details screen still refreshes them. */
const LIST_REFRESH_MAX_AGE_MS = 15 * DAY_MS;

/** Most orders a list refreshes each time it gains focus, newest first. */
const LIST_REFRESH_MAX_ORDERS = 15;

/** An order refreshed by a list more recently than this is not asked for again. */
const ORDER_REFRESH_MIN_INTERVAL_MS = 3 * 60 * 1000;

/** No list refreshes anything for this long after a request is rate limited. */
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Statuses the app saves when it opens the provider's checkout, before the
 * provider knows the order. An order still in one of them after the window of
 * its payment method was abandoned: the provider never created it.
 */
const CHECKOUT_OPENED_STATUSES = ['paymentRequestSent', 'createdOrder'];
const ABANDONED_AFTER_MS = 2 * DAY_MS;
// Bank transfers take 1 to 3 business days, so a weekend can be in between.
// Orders without a known payment method get the same margin.
const ABANDONED_AFTER_SLOW_PAYMENT_MS = 5 * DAY_MS;
const SLOW_PAYMENT_METHODS = [
  'ach',
  'sepaBankTransfer',
  'gbpBankTransfer',
  'pisp',
  'other',
];

const BwcErrors = BwcProvider.getInstance().getErrors();

let rateLimitedUntil = 0;
const lastRefreshedAt: {[orderKey: string]: number} = {};
const listPasses: {
  [history: string]:
    | {done: Promise<void>; shouldStop: () => boolean}
    | undefined;
} = {};

/**
 * Called from every refresher's catch, so the lists also stop when a details
 * screen is the one that got rate limited.
 */
const noteRateLimit = (err: unknown) => {
  if (
    err instanceof BwcErrors.TOO_MANY_REQUESTS_ERROR ||
    (axios.isAxiosError(err) && err.response?.status === 429)
  ) {
    rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
  }
};

const isRateLimited = () => Date.now() < rateLimitedUntil;

/** What a history list needs to know about an order to decide whether to refresh it. */
export interface HistoryOrderInfo {
  /** Unique within its history. */
  id: string;
  createdOn: number;
  status?: string;
  paymentMethod?: string;
  /** False when the order is final or lacks the id its provider looks it up by. */
  refreshable: boolean;
}

const shouldRefreshInList = (info: HistoryOrderInfo, now: number): boolean => {
  if (!info.refreshable) {
    return false;
  }
  const age = now - info.createdOn;
  if (!Number.isFinite(age) || age > LIST_REFRESH_MAX_AGE_MS) {
    return false;
  }
  if (info.status && CHECKOUT_OPENED_STATUSES.includes(info.status)) {
    const abandonedAfter =
      !info.paymentMethod || SLOW_PAYMENT_METHODS.includes(info.paymentMethod)
        ? ABANDONED_AFTER_SLOW_PAYMENT_MS
        : ABANDONED_AFTER_MS;
    return age <= abandonedAfter;
  }
  return true;
};

interface RefreshPendingOrdersOptions<T extends object> {
  /** Passes of the same history run one after the other. */
  history: string;
  orders: T[];
  getInfo: (order: T) => HistoryOrderInfo;
  /** Gets a copy of the order, so the store's objects are not modified. */
  refresh: (order: T) => Promise<unknown>;
  /** Checked before each request: true once the list loses focus. */
  shouldStop: () => boolean;
}

const runListPass = async <T extends object>({
  history,
  orders,
  getInfo,
  refresh,
  shouldStop,
}: RefreshPendingOrdersOptions<T>) => {
  if (shouldStop() || isRateLimited()) {
    return;
  }
  const now = Date.now();
  const pending = orders
    .map(order => ({order, info: getInfo(order)}))
    .filter(
      ({info}) =>
        shouldRefreshInList(info, now) &&
        now - (lastRefreshedAt[`${history}:${info.id}`] ?? 0) >=
          ORDER_REFRESH_MIN_INTERVAL_MS,
    )
    .sort((a, b) => b.info.createdOn - a.info.createdOn)
    .slice(0, LIST_REFRESH_MAX_ORDERS);

  for (const {order, info} of pending) {
    if (shouldStop()) {
      return;
    }
    if (isRateLimited()) {
      logManager.warn(
        `Stopped refreshing the ${history} history: too many requests`,
      );
      return;
    }
    lastRefreshedAt[`${history}:${info.id}`] = Date.now();
    try {
      await refresh({...order});
    } catch (err) {
      noteRateLimit(err);
      logManager.error(
        `Error refreshing ${history} order ${info.id}: ${errorToString(err)}`,
      );
    }
  }
};

/**
 * Refreshes the orders of a history list whose status can still change, one
 * after the other: the newest LIST_REFRESH_MAX_ORDERS that are not older than
 * LIST_REFRESH_MAX_AGE_MS, not abandoned at checkout and not refreshed in the
 * last ORDER_REFRESH_MIN_INTERVAL_MS. A pass of the same history waits for the
 * previous one while that one's list still has focus.
 */
export const refreshPendingOrders = <T extends object>(
  options: RefreshPendingOrdersOptions<T>,
): Promise<void> => {
  const previous = listPasses[options.history];
  // A pass whose list lost focus stops after its current request, which can
  // take long to settle (some have no timeout): it is not waited for.
  const waitFor =
    previous && !previous.shouldStop() ? previous.done : Promise.resolve();
  const done = waitFor
    .then(() => runListPass(options))
    .catch(err => {
      logManager.error(
        `Error refreshing the ${options.history} history: ${errorToString(
          err,
        )}`,
      );
    });
  listPasses[options.history] = {done, shouldStop: options.shouldStop};
  return done;
};

// ---------------------------------------------------------------------------
// Changelly
// ---------------------------------------------------------------------------

const CHANGELLY_FINAL_STATUSES = ['finished', 'refunded', 'failed', 'expired'];

export const isChangellyTxFinal = (swapTx: changellyTxData) =>
  CHANGELLY_FINAL_STATUSES.includes(swapTx.status);

export const changellyHistoryInfo = (
  swapTx: changellyTxData,
): HistoryOrderInfo => ({
  id: swapTx.exchangeTxId,
  createdOn: swapTx.date,
  status: swapTx.status,
  refreshable: !isChangellyTxFinal(swapTx) && !!swapTx.exchangeTxId,
});

/** Returns true when the swap was updated. */
export const changellyRefreshTxStatus =
  (swapTx: changellyTxData, force?: boolean): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    if (isChangellyTxFinal(swapTx) && !force) {
      return false;
    }

    const selectedWallet = getAnySupportedWallet(getState().WALLET.keys);
    if (!selectedWallet) {
      logManager.error('No supported wallet found for Changelly status');
      return false;
    }

    try {
      const reqData = {
        id: generateMessageId(),
        exchangeTxId: swapTx.exchangeTxId,
        useV2: true,
      };
      logManager.debug(
        'Making a Changelly request with body: ' + JSON.stringify(reqData),
      );
      const _raw = await selectedWallet.changellyGetStatus(reqData);
      const data = _raw?.body ?? _raw;

      if (data?.error) {
        logManager.error('Changelly getStatus Error: ' + data.error.message);
        return false;
      }
      if (data?.result && data.result !== swapTx.status) {
        logManager.debug(
          `Updating Changelly status of ${swapTx.exchangeTxId} to: ${data.result}`,
        );
        swapTx.status = data.result;
        dispatch(
          SwapCryptoActions.successTxChangelly({
            changellyTxData: {...swapTx},
          }),
        );
        logManager.debug('Saved swap with: ' + JSON.stringify(swapTx));
        return true;
      }
    } catch (err) {
      noteRateLimit(err);
      logManager.error('Changelly getStatus Error: ' + errorToString(err));
    }
    return false;
  };

// ---------------------------------------------------------------------------
// Thorswap
// ---------------------------------------------------------------------------

const thorswapCompareAmounts = (
  amountTo: number,
  toAmount: string | number,
) => {
  if (typeof toAmount === 'number') {
    toAmount = toAmount.toString();
  }

  const amountToString = amountTo.toString();
  const decimalIndex = amountToString.indexOf('.');

  const decimalPlaces =
    decimalIndex === -1 ? 0 : amountToString.length - decimalIndex - 1;

  const roundedAmountTo = parseFloat(amountTo.toFixed(decimalPlaces));
  const roundedToAmount = parseFloat(
    parseFloat(toAmount).toFixed(decimalPlaces),
  );

  return roundedAmountTo === roundedToAmount;
};

export interface ThorswapRefreshResult {
  updated: boolean;
  /** Set when Thorswap answered without a result. */
  error?: {
    /** The provider's own message, when it sent a readable one. */
    message?: string;
  };
}

// `error` and `parsing_error` are left out: they may be transient.
const THORSWAP_FINAL_STATUSES = [
  ThorswapTrackingStatus.completed,
  ThorswapTrackingStatus.success,
  ThorswapTrackingStatus.refunded,
  ThorswapTrackingStatus.partially_refunded,
  ThorswapTrackingStatus.dropped,
  ThorswapTrackingStatus.reverted,
  ThorswapTrackingStatus.replaced,
  ThorswapTrackingStatus.retries_exceeded,
];

export const isThorswapTxFinal = (swapTx: thorswapTxData) =>
  THORSWAP_FINAL_STATUSES.includes(swapTx.status);

export const thorswapHistoryInfo = (
  swapTx: thorswapTxData,
): HistoryOrderInfo => ({
  id: swapTx.orderId,
  createdOn: swapTx.date,
  status: swapTx.status,
  refreshable: !isThorswapTxFinal(swapTx) && !!swapTx.txHash,
});

export const thorswapRefreshTxStatus =
  (
    swapTx: thorswapTxData,
    force?: boolean,
  ): Effect<Promise<ThorswapRefreshResult>> =>
  async (dispatch, getState) => {
    if (isThorswapTxFinal(swapTx) && !force) {
      return {updated: false};
    }

    const reqData: ThorswapGetSwapTxRequestData = {
      env: thorswapEnv,
      hash: swapTx.txHash,
    };

    const selectedWallet = getAnySupportedWallet(getState().WALLET.keys);
    if (!selectedWallet) {
      logManager.error('No supported wallet found for Thorswap status');
      return {updated: false};
    }

    try {
      const _raw = await selectedWallet.thorswapGetSwapTx(reqData);
      const swapTxData: ThorswapGetSwapTxData = _raw?.body ?? _raw;
      let shouldUpdate = false;
      if (swapTxData?.result) {
        if (
          swapTxData.result.legs &&
          swapTxData.result.legs.length === 1 &&
          swapTxData.result.legs[0].toAmount &&
          !thorswapCompareAmounts(
            swapTx.amountTo,
            swapTxData.result.legs[0].toAmount,
          )
        ) {
          logManager.debug(
            'Updating amountTo to: ' + swapTxData.result.legs[0].toAmount,
          );
          swapTx.amountTo = Number(swapTxData.result.legs[0].toAmount);
          shouldUpdate = true;
        }
        if (swapTxData.status && swapTxData.status !== swapTx.status) {
          logManager.debug('Updating status to: ' + swapTxData.status);
          swapTx.status = swapTxData.status;
          shouldUpdate = true;
        }
        if (shouldUpdate) {
          dispatch(
            SwapCryptoActions.successTxThorswap({
              thorswapTxData: {...swapTx},
            }),
          );
          logManager.debug('Saved swap with: ' + JSON.stringify(swapTx));
        }
        return {updated: shouldUpdate};
      }

      if (!swapTxData) {
        logManager.error('Thorswap error: No swapTxData received');
        return {updated: false};
      }
      if (swapTxData.message && typeof swapTxData.message === 'string') {
        logManager.error('Thorswap error: ' + swapTxData.message);
      }
      if (swapTxData.error && typeof swapTxData.error === 'string') {
        logManager.error('Thorswap error: ' + swapTxData.error);
      }
      if (
        swapTxData.error?.message &&
        typeof swapTxData.error.message === 'string'
      ) {
        logManager.error('Thorswap error: ' + swapTxData.error.message);
      }
      if (swapTxData.errors) {
        logManager.error(JSON.stringify(swapTxData.errors));
      }
      return {
        updated: false,
        error: {
          message:
            swapTxData.code && swapTxData.type && swapTxData.message
              ? swapTxData.message
              : undefined,
        },
      };
    } catch (err) {
      noteRateLimit(err);
      logManager.error('Thorswap getStatus Error: ' + errorToString(err));
      return {updated: false};
    }
  };

// ---------------------------------------------------------------------------
// Banxa
// ---------------------------------------------------------------------------

const BANXA_FINAL_STATUSES = [
  'cancelled',
  'complete',
  'declined',
  'expired',
  'failed',
  'refunded',
];

export const isBanxaOrderFinal = (paymentRequest: BanxaPaymentData) =>
  BANXA_FINAL_STATUSES.includes(paymentRequest.status);

export const banxaHistoryInfo = (
  paymentRequest: BanxaPaymentData,
): HistoryOrderInfo => ({
  id: paymentRequest.external_id,
  createdOn: paymentRequest.created_on,
  status: paymentRequest.status,
  paymentMethod: paymentRequest.payment_method,
  refreshable: !isBanxaOrderFinal(paymentRequest) && !!paymentRequest.order_id,
});

export const banxaRefreshOrderDetails =
  (
    paymentRequest: BanxaPaymentData,
    force?: boolean,
  ): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    if (
      (isBanxaOrderFinal(paymentRequest) || !paymentRequest.order_id) &&
      !force
    ) {
      return false;
    }

    const selectedWallet = getAnySupportedWallet(getState().WALLET.keys);
    if (!selectedWallet) {
      logManager.error('No supported wallet found for Banxa order details');
      return false;
    }

    const requestData: BanxaGetOrderDetailsRequestData = {
      env: banxaEnv,
      order_id: paymentRequest.order_id,
    };

    try {
      const _data = await selectedWallet.banxaGetOrder(requestData);
      const data: BanxaOrderDetailsData | undefined = _data?.body ?? _data;

      if (!data?.data?.order) {
        logManager.error(
          'Banxa getOrderDetails Error: ' + (data?.message ?? 'No data'),
        );
        return false;
      }
      const orderData = data.data.order;
      let shouldUpdate = false;

      if (
        orderData.coin_amount &&
        typeof orderData.coin_amount === 'number' &&
        orderData.coin_amount > 0 &&
        orderData.coin_amount !== paymentRequest.crypto_amount
      ) {
        logManager.debug(
          `Updating crypto_amount from: ${paymentRequest.crypto_amount} to: ${orderData.coin_amount}`,
        );
        paymentRequest.crypto_amount = orderData.coin_amount;
        shouldUpdate = true;
      }
      if (
        orderData.fiat_amount &&
        typeof orderData.fiat_amount === 'number' &&
        orderData.fiat_amount > 0 &&
        orderData.fiat_amount !== paymentRequest.fiat_total_amount
      ) {
        logManager.debug(
          `Updating fiat_total_amount from: ${paymentRequest.fiat_total_amount} to: ${orderData.fiat_amount}`,
        );
        paymentRequest.fiat_total_amount = orderData.fiat_amount;
        let fiatBaseAmount: number = orderData.fiat_amount;
        if (
          orderData.payment_fee &&
          typeof orderData.payment_fee === 'number' &&
          orderData.payment_fee >= 0
        ) {
          fiatBaseAmount = orderData.fiat_amount - orderData.payment_fee;
          paymentRequest.fiat_base_amount = fiatBaseAmount;
        }
        if (
          orderData.network_fee &&
          typeof orderData.network_fee === 'number' &&
          orderData.network_fee >= 0
        ) {
          fiatBaseAmount = orderData.fiat_amount - orderData.network_fee;
          paymentRequest.fiat_base_amount = fiatBaseAmount;
        }
        logManager.debug(
          `Updating fiat_base_amount from: ${paymentRequest.fiat_base_amount} to: ${fiatBaseAmount}`,
        );
        shouldUpdate = true;
      }
      if (
        orderData.coin_code &&
        paymentRequest.coin !== orderData.coin_code.toUpperCase()
      ) {
        logManager.debug(
          `Updating coin from: ${
            paymentRequest.coin
          } to: ${orderData.coin_code.toUpperCase()}`,
        );
        paymentRequest.coin = orderData.coin_code.toUpperCase();
        shouldUpdate = true;
      }
      if (
        orderData.blockchain?.code &&
        paymentRequest.chain.toLowerCase() !==
          orderData.blockchain?.code.toLowerCase()
      ) {
        logManager.debug(
          `Updating chain from: ${
            paymentRequest.chain
          } to: ${orderData.blockchain.code.toLowerCase()}`,
        );
        paymentRequest.chain = orderData.blockchain.code.toLowerCase();
        shouldUpdate = true;
      }
      if (
        orderData.fiat_code &&
        paymentRequest.fiat_total_amount_currency !==
          orderData.fiat_code.toUpperCase()
      ) {
        logManager.debug(
          `Updating chain fiat_total_amount_currency: ${
            paymentRequest.fiat_total_amount_currency
          } to: ${orderData.fiat_code.toUpperCase()}`,
        );
        paymentRequest.fiat_total_amount_currency =
          orderData.fiat_code.toUpperCase();
        shouldUpdate = true;
      }
      if (
        orderData.ref &&
        (!paymentRequest.ref || paymentRequest.ref !== orderData.ref)
      ) {
        logManager.debug(
          `Updating ref from: ${paymentRequest.ref} to: ${orderData.ref}`,
        );
        paymentRequest.ref = orderData.ref;
        shouldUpdate = true;
      }
      if (
        orderData.tx_hash &&
        (!paymentRequest.transaction_id ||
          paymentRequest.transaction_id !== orderData.tx_hash)
      ) {
        logManager.debug(
          `Updating transaction_id from: ${paymentRequest.transaction_id} to: ${orderData.tx_hash}`,
        );
        paymentRequest.transaction_id = orderData.tx_hash;
        shouldUpdate = true;
      }
      if (
        orderData.status &&
        (!paymentRequest.status || paymentRequest.status !== orderData.status)
      ) {
        logManager.debug(
          `Updating status from: ${paymentRequest.status} to: ${orderData.status}`,
        );
        paymentRequest.status = orderData.status!;
        shouldUpdate = true;
      }

      if (shouldUpdate) {
        const stateParams: BanxaIncomingData = {
          banxaExternalId: paymentRequest.external_id,
          banxaOrderId: paymentRequest.order_id,
          status: paymentRequest.status,
          cryptoAmount: paymentRequest.crypto_amount,
          fiatTotalAmount: paymentRequest.fiat_total_amount,
          fiatBaseAmount: paymentRequest.fiat_base_amount,
          coin: paymentRequest.coin,
          chain: paymentRequest.chain,
          fiatTotalAmountCurrency: paymentRequest.fiat_total_amount_currency,
          ref: paymentRequest.ref,
          transactionId: paymentRequest.transaction_id,
        };
        dispatch(
          BuyCryptoActions.updatePaymentRequestBanxa({
            banxaIncomingData: stateParams,
          }),
        );
        logManager.debug(
          'Saved payment request with: ' + JSON.stringify(paymentRequest),
        );
      }
      return shouldUpdate;
    } catch (err) {
      noteRateLimit(err);
      logManager.error('Banxa getOrderDetails Error: ' + JSON.stringify(err));
      return false;
    }
  };

// ---------------------------------------------------------------------------
// Sardine
// ---------------------------------------------------------------------------

const SARDINE_FINAL_STATUSES = ['Complete', 'Completed', 'Declined', 'Expired'];

export const isSardineOrderFinal = (paymentRequest: SardinePaymentData) =>
  SARDINE_FINAL_STATUSES.includes(paymentRequest.status);

export const sardineHistoryInfo = (
  paymentRequest: SardinePaymentData,
): HistoryOrderInfo => ({
  id: paymentRequest.external_id,
  createdOn: paymentRequest.created_on,
  status: paymentRequest.status,
  paymentMethod: paymentRequest.payment_method,
  refreshable:
    !isSardineOrderFinal(paymentRequest) && !!paymentRequest.order_id,
});

export const sardineRefreshOrderDetails =
  (
    paymentRequest: SardinePaymentData,
    force?: boolean,
  ): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    if (
      (isSardineOrderFinal(paymentRequest) || !paymentRequest.order_id) &&
      !force
    ) {
      return false;
    }

    const selectedWallet = getAnySupportedWallet(getState().WALLET.keys);
    if (!selectedWallet) {
      logManager.error('No supported wallet found for Sardine order details');
      return false;
    }

    const requestData: SardineGetOrderDetailsRequestData = {
      env: sardineEnv,
      orderId: paymentRequest.order_id,
    };

    try {
      const _rawData = await selectedWallet.sardineGetOrdersDetails(
        requestData,
      );
      const rawData = _rawData?.body ?? _rawData;
      const data = Array.isArray(rawData) ? rawData[0] : rawData;

      if (!data) {
        logManager.error('Sardine getOrderDetails Error: No data');
        return false;
      }
      let shouldUpdate = false;
      if (
        data.data?.quantity &&
        typeof data.data.quantity === 'number' &&
        data.data.quantity > 0 &&
        data.data.quantity !== paymentRequest.crypto_amount
      ) {
        logManager.debug(
          `Updating crypto_amount from: ${paymentRequest.crypto_amount} to: ${data.data.quantity}`,
        );
        paymentRequest.crypto_amount = data.data.quantity;
        shouldUpdate = true;
      }
      if (!paymentRequest.order_id && data.id) {
        paymentRequest.order_id = data.id;
        shouldUpdate = true;
      }
      if (data.withdrawal?.txHash) {
        paymentRequest.transaction_id = data.withdrawal.txHash;
        shouldUpdate = true;
      }
      if (
        data.status &&
        (!paymentRequest.status || data.status !== paymentRequest.status)
      ) {
        logManager.debug(
          `Updating status from: ${paymentRequest.status} to: ${data.status}`,
        );
        paymentRequest.status = data.status;
        shouldUpdate = true;
      }

      if (shouldUpdate) {
        const stateParams: SardineIncomingData = {
          sardineExternalId: paymentRequest.external_id,
          status: paymentRequest.status,
          cryptoAmount: paymentRequest.crypto_amount,
          transactionId: paymentRequest.transaction_id,
        };
        dispatch(
          BuyCryptoActions.updatePaymentRequestSardine({
            sardineIncomingData: stateParams,
          }),
        );
        logManager.debug(
          'Saved payment request with: ' + JSON.stringify(paymentRequest),
        );
      }
      return shouldUpdate;
    } catch (err) {
      noteRateLimit(err);
      logManager.error('Sardine getOrderDetails Error: ' + JSON.stringify(err));
      return false;
    }
  };

// ---------------------------------------------------------------------------
// Transak
// ---------------------------------------------------------------------------

interface TransakOrderStatusData {
  status?: TransakPaymentData['status'];
  cryptoAmount?: number;
  fiatAmount?: number;
  totalFeeInFiat?: number;
  fiatCurrency?: string;
  cryptoCurrency?: string;
  network?: string;
  transactionHash?: string;
}

const TRANSAK_FINAL_STATUSES = [
  'COMPLETED',
  'CANCELLED',
  'FAILED',
  'REFUNDED',
  'EXPIRED',
];

export const isTransakOrderFinal = (paymentRequest: TransakPaymentData) =>
  TRANSAK_FINAL_STATUSES.includes(paymentRequest.status);

export const transakHistoryInfo = (
  paymentRequest: TransakPaymentData,
): HistoryOrderInfo => ({
  id: paymentRequest.external_id,
  createdOn: paymentRequest.created_on,
  status: paymentRequest.status,
  paymentMethod: paymentRequest.payment_method,
  refreshable:
    !isTransakOrderFinal(paymentRequest) && !!paymentRequest.order_id,
});

export const transakRefreshOrderDetails =
  (
    paymentRequest: TransakPaymentData,
    force?: boolean,
  ): Effect<Promise<boolean>> =>
  async (dispatch, getState) => {
    if (isTransakOrderFinal(paymentRequest) && !force) {
      return false;
    }

    if (!paymentRequest.order_id) {
      logManager.debug('Transak getOrderDetails Warn: No order_id');
      return false;
    }

    const allKeys = getState().WALLET.keys;
    // BWS only returns an order to the wallet that bought it (saved as user_id).
    const selectedWallet =
      Object.values(allKeys)
        .flatMap(key => key.wallets ?? [])
        .find(
          wallet =>
            wallet.id === paymentRequest.user_id && walletIsSupported(wallet),
        ) ?? getAnySupportedWallet(allKeys);

    if (!selectedWallet) {
      logManager.error('No supported wallet found for Transak order details');
      return false;
    }

    const orderId = paymentRequest.order_id;

    const getWidgetOrderData = async (): Promise<
      TransakOrderStatusData | undefined
    > => {
      // Read on every call: a previous order in the same refresh may have just
      // saved a new token.
      const accessTokenTransak: TransakAccessTokenData | undefined =
        getState().BUY_CRYPTO.tokens?.transak?.[transakEnv];
      // eslint-disable-next-line no-bitwise -- `| 0` truncates the seconds timestamp to an integer
      const nowTimestamp = (Date.now() / 1000) | 0;
      let _accessToken = accessTokenTransak?.accessToken;
      const _expiresAt = accessTokenTransak?.expiresAt;
      if (!_accessToken || !_expiresAt || _expiresAt < nowTimestamp) {
        try {
          if (_expiresAt && _expiresAt < nowTimestamp) {
            logManager.debug(
              'Transak access token expired. Fetching new one from TransakDetails...',
            );
          }
          const _tokenData = await selectedWallet.transakGetAccessToken({
            env: transakEnv,
          });
          const tokenData: TransakAccessTokenData | undefined =
            _tokenData?.body?.data ?? _tokenData?.body ?? _tokenData;

          if (tokenData?.accessToken) {
            logManager.debug(
              'Transak access token fetched successfully from TransakDetails.',
            );
            dispatch(
              BuyCryptoActions.updateAccessTokenTransak({
                env: transakEnv,
                ...tokenData,
              }),
            );
            _accessToken = tokenData.accessToken;
          } else {
            logManager.error(
              'Error fetching Transak access token in TransakDetails. Error: No accessToken provided',
            );
            // Continue anyway, as we can generate a new access token in the BWS if needed.
          }
        } catch (err: any) {
          noteRateLimit(err);
          let msg: string =
            'Error fetching Transak access token in TransakDetails';
          if (typeof err === 'string') {
            msg = msg + `: ${err}`;
          } else if (typeof err?.message === 'string') {
            msg = msg + `: ${err.message}`;
          }
          logManager.error(msg);
          // Continue anyway, as we can generate a new access token in the BWS if needed.
        }
      } else {
        logManager.debug('Using cached Transak access token.');
      }

      const requestData: TransakGetOrderDetailsRequestData = {
        env: transakEnv,
        orderId,
        accessToken: _accessToken,
      };
      const _orderData = await selectedWallet.transakGetOrderDetails(
        requestData,
      );
      const data = _orderData?.body ?? _orderData;
      if (!data?.data) {
        logManager.error('Transak getOrderDetails Error: No data');
        return undefined;
      }
      return data.data;
    };

    // Headless orders belong to the headless API key, so the partner endpoint
    // used for widget orders does not find them: they are read with the
    // customer's own Transak session instead.
    const getHeadlessOrderData = async (): Promise<
      TransakOrderStatusData | undefined
    > => {
      const userAuth = await dispatch(
        refreshTransakHeadlessUserAuthIfNeeded(selectedWallet, transakEnv),
      );
      if (!userAuth?.accessToken || userAuth.expiresAt <= Date.now()) {
        logManager.warn(
          'Transak headless getOrderDetails: user disconnected or session expired',
        );
        return undefined;
      }
      const order = await transakHeadlessGetOrderDetails(selectedWallet, {
        env: transakEnv,
        userAccessToken: userAuth.accessToken,
        orderId,
      });
      if (!order) {
        logManager.error('Transak headless getOrderDetails Error: No data');
        return undefined;
      }
      return {...order, transactionHash: order.txHash};
    };

    try {
      const orderData = paymentRequest.is_headless
        ? await getHeadlessOrderData()
        : await getWidgetOrderData();
      if (!orderData) {
        return false;
      }
      let shouldUpdate = false;
      if (
        orderData.cryptoAmount &&
        typeof orderData.cryptoAmount === 'number' &&
        orderData.cryptoAmount > 0 &&
        orderData.cryptoAmount !== paymentRequest.crypto_amount
      ) {
        logManager.debug(
          `Updating crypto_amount from: ${paymentRequest.crypto_amount} to: ${orderData.cryptoAmount}`,
        );
        paymentRequest.crypto_amount = orderData.cryptoAmount;
        shouldUpdate = true;
      }
      if (
        orderData.fiatAmount &&
        typeof orderData.fiatAmount === 'number' &&
        orderData.fiatAmount > 0 &&
        orderData.fiatAmount !== paymentRequest.fiat_total_amount
      ) {
        logManager.debug(
          `Updating fiat_total_amount from: ${paymentRequest.fiat_total_amount} to: ${orderData.fiatAmount}`,
        );
        paymentRequest.fiat_total_amount = orderData.fiatAmount;
        let fiatBaseAmount: number = paymentRequest.fiat_base_amount;
        if (
          orderData.totalFeeInFiat &&
          typeof orderData.totalFeeInFiat === 'number' &&
          orderData.totalFeeInFiat > 0
        ) {
          fiatBaseAmount =
            Number(orderData.fiatAmount) - Number(orderData.totalFeeInFiat);
          logManager.debug(
            `Updating fiat_base_amount from: ${paymentRequest.fiat_base_amount} to: ${fiatBaseAmount}`,
          );
          paymentRequest.fiat_base_amount = fiatBaseAmount;
        }
        shouldUpdate = true;
      }
      if (
        orderData.fiatCurrency &&
        paymentRequest.fiat_total_amount_currency !==
          orderData.fiatCurrency.toUpperCase()
      ) {
        logManager.debug(
          `Updating fiat_total_amount_currency from: ${
            paymentRequest.fiat_total_amount_currency
          } to: ${orderData.fiatCurrency.toUpperCase()}`,
        );
        paymentRequest.fiat_total_amount_currency =
          orderData.fiatCurrency.toUpperCase();
        shouldUpdate = true;
      }
      if (
        orderData.cryptoCurrency &&
        paymentRequest.coin !== orderData.cryptoCurrency.toUpperCase()
      ) {
        logManager.debug(
          `Updating coin from: ${
            paymentRequest.coin
          } to: ${orderData.cryptoCurrency.toUpperCase()}`,
        );
        paymentRequest.coin = cloneDeep(orderData.cryptoCurrency).toUpperCase();
        if (
          orderData.network &&
          orderData.network === 'mainnet' &&
          paymentRequest.chain !== orderData.cryptoCurrency.toLowerCase()
        ) {
          logManager.debug(
            `Updating chain from: ${
              paymentRequest.chain
            } to: ${orderData.cryptoCurrency.toLowerCase()}`,
          );
          paymentRequest.coin = orderData.network;
        }
        shouldUpdate = true;
      }
      if (
        orderData.transactionHash &&
        paymentRequest.transaction_id !== orderData.transactionHash
      ) {
        logManager.debug(
          `Updating transactionHash from: ${paymentRequest.transaction_id} to: ${orderData.transactionHash}`,
        );
        paymentRequest.transaction_id = orderData.transactionHash;
        shouldUpdate = true;
      }
      if (
        orderData.status &&
        (!paymentRequest.status || orderData.status !== paymentRequest.status)
      ) {
        logManager.debug(
          `Updating status from: ${paymentRequest.status} to: ${orderData.status}`,
        );
        paymentRequest.status = orderData.status;
        shouldUpdate = true;
      }

      if (shouldUpdate) {
        const stateParams: TransakIncomingData = {
          transakExternalId: paymentRequest.external_id,
          status: paymentRequest.status,
          cryptoAmount: paymentRequest.crypto_amount,
          transactionId: paymentRequest.transaction_id,
          fiatTotalAmount: paymentRequest.fiat_total_amount,
          fiatBaseAmount: paymentRequest.fiat_base_amount,
          coin: paymentRequest.coin,
          chain: paymentRequest.chain,
          fiatTotalAmountCurrency: paymentRequest.fiat_total_amount_currency,
        };
        dispatch(
          BuyCryptoActions.updatePaymentRequestTransak({
            transakIncomingData: stateParams,
          }),
        );
        logManager.debug(
          'Saved payment request with: ' + JSON.stringify(paymentRequest),
        );
      }
      return shouldUpdate;
    } catch (err) {
      noteRateLimit(err);
      logManager.error('Transak getOrderDetails Error: ' + JSON.stringify(err));
      return false;
    }
  };

// ---------------------------------------------------------------------------
// Moonpay (buy)
// ---------------------------------------------------------------------------

export interface MoonpayRefreshResult {
  /** The order is in a final state and `force` was not set. */
  skipped?: boolean;
  /**
   * An embedded purchase whose MoonPay credentials are missing or expired:
   * its status cannot be fetched until the user connects again.
   */
  disconnected?: boolean;
  /** The embedded purchase was fetched from MoonPay. */
  fetched?: boolean;
  /** Progress stages of an embedded SEPA purchase, as MoonPay returned them. */
  stages?: MoonpayTransactionStage[];
}

const MOONPAY_FINAL_STATUSES = ['completed', 'failed'];

export const isMoonpayOrderFinal = (paymentRequest: MoonpayPaymentData) =>
  MOONPAY_FINAL_STATUSES.includes(paymentRequest.status);

export const moonpayHistoryInfo = (
  paymentRequest: MoonpayPaymentData,
): HistoryOrderInfo => ({
  id: paymentRequest.external_id,
  createdOn: paymentRequest.created_on,
  status: paymentRequest.status,
  paymentMethod: paymentRequest.payment_method,
  refreshable:
    !isMoonpayOrderFinal(paymentRequest) &&
    !!(paymentRequest.transaction_id || paymentRequest.external_id),
});

export const moonpayRefreshTransactionDetails =
  (
    paymentRequest: MoonpayPaymentData,
    force?: boolean,
  ): Effect<Promise<MoonpayRefreshResult>> =>
  async (dispatch, getState) => {
    if (isMoonpayOrderFinal(paymentRequest) && !force) {
      return {skipped: true};
    }

    if (paymentRequest.is_embedded && paymentRequest.transaction_id) {
      const cachedCredentials = getMoonpayEmbeddedCredentials();
      if (!isMoonpayEmbeddedCredentialsValid() || !cachedCredentials) {
        logManager.warn(
          'Moonpay getTransactionDetailsEmbedded Error: User disconnected or credentials expired',
        );
        return {disconnected: true};
      }

      const isEmbeddedSepa =
        paymentRequest.payment_method === 'sepaBankTransfer';
      try {
        const txDetails: MoonpayTransactionDetailsEmbeddedData =
          await moonpayGetTransactionDetailsEmbedded({
            transactionId: paymentRequest.transaction_id,
            accessToken: cachedCredentials.accessToken,
          });

        if (!txDetails) {
          logManager.error(
            'Moonpay moonpayGetTransactionDetailsEmbedded Error: No data returned',
          );
          return {};
        }
        if (
          !paymentRequest.status ||
          txDetails.status !== paymentRequest.status
        ) {
          logManager.debug('Updating status to: ' + txDetails.status);
          paymentRequest.status = txDetails.status;
        }

        if (
          txDetails?.destination?.amount &&
          Number(txDetails.destination.amount) > 0 &&
          Number(txDetails.destination.amount) !== paymentRequest.crypto_amount
        ) {
          logManager.debug(
            'Updating crypto amount to: ' + txDetails.destination.amount,
          );
          paymentRequest.crypto_amount = Number(txDetails.destination.amount);

          if (
            txDetails?.source?.amount &&
            Number(txDetails.source.amount) > 0 &&
            Number(txDetails.source.amount) !== paymentRequest.fiat_total_amount
          ) {
            logManager.debug(
              'Updating fiat total amount to: ' + txDetails.source.amount,
            );
            paymentRequest.fiat_total_amount = Number(txDetails.source.amount);
          }
        }

        // The checkout stores these when the purchase is created, but the
        // deposit details are generated asynchronously, so they can still be
        // missing by then.
        if (
          !paymentRequest.sepa_details &&
          txDetails?.bankTransferDepositInfo?.reference
        ) {
          const depositInfo = txDetails.bankTransferDepositInfo;
          paymentRequest.sepa_details = {
            reference: depositInfo.reference,
            iban: depositInfo.iban,
            bic: depositInfo.bic,
            recipientName: depositInfo.recipientName,
            recipientAddress: depositInfo.recipientAddress,
            bankName: depositInfo.bankName,
            bankAddress: depositInfo.bankAddress,
          };
        }

        // A bank transfer sits at 'pending' from creation until the money
        // settles, so the stages are the only place the progress shows. They
        // are stored with the purchase so the list can tell whether the
        // customer still has to send the money.
        if (isEmbeddedSepa) {
          if (txDetails.stages) {
            paymentRequest.sepa_stages = txDetails.stages;
          }

          // The checkout cannot report the purchase: at that point nothing
          // has been paid and the transfer may still time out. It is reported
          // here, once, when MoonPay confirms the deposit arrived.
          const depositArrived =
            txDetails.status === 'completed' ||
            !!txDetails.stages?.some(
              stage =>
                stage.kind === 'waiting_payment' && stage.status === 'success',
            );
          if (depositArrived && !paymentRequest.sepa_purchase_reported) {
            dispatch(
              Analytics.track('Purchased Buy Crypto', {
                ...tradeSourceProperties(paymentRequest.tradeSource),
                exchange: 'moonpay',
                fiatAmount: paymentRequest.fiat_total_amount || '',
                feeAmount:
                  (paymentRequest.fiat_total_amount &&
                    paymentRequest.fiat_base_amount &&
                    Number(paymentRequest.fiat_total_amount) -
                      Number(paymentRequest.fiat_base_amount)) ||
                  '',
                fiatCurrency: paymentRequest.fiat_total_amount_currency || '',
                coin: paymentRequest.coin?.toLowerCase() || '',
                chain: paymentRequest.chain?.toLowerCase() || '',
                cryptoAmount: paymentRequest.crypto_amount || '',
                paymentMethod: paymentRequest.payment_method || '',
                exchangeRate:
                  (paymentRequest.crypto_amount &&
                    paymentRequest.fiat_base_amount &&
                    Number(paymentRequest.fiat_base_amount) /
                      paymentRequest.crypto_amount) ||
                  '',
                isEmbedded: true,
              }),
            );
            paymentRequest.sepa_purchase_reported = true;
          }
        }

        const stateParams = {
          externalId: paymentRequest.external_id,
          transactionId: paymentRequest.transaction_id,
          status: paymentRequest.status,
          cryptoAmount: paymentRequest.crypto_amount,
          fiatTotalAmount: paymentRequest.fiat_total_amount,
          sepaDetails: paymentRequest.sepa_details,
          sepaStages: paymentRequest.sepa_stages,
          sepaPurchaseReported: paymentRequest.sepa_purchase_reported,
        };
        dispatch(
          BuyCryptoActions.updatePaymentRequestMoonpay({
            moonpayIncomingData: stateParams,
          }),
        );
        logManager.debug(
          'Saved payment request with: ' + JSON.stringify(paymentRequest),
        );

        return {
          fetched: true,
          stages: isEmbeddedSepa ? txDetails.stages : undefined,
        };
      } catch (err) {
        noteRateLimit(err);
        logManager.error(
          'Moonpay getTransactionDetailsEmbedded Error: ' + errorToString(err),
        );
        return {};
      }
    }

    try {
      const selectedWallet = getAnySupportedWallet(getState().WALLET.keys);
      if (!selectedWallet) {
        logManager.error(
          'No supported wallet found for Moonpay transaction details',
        );
        return {};
      }

      let body;
      if (paymentRequest.transaction_id) {
        body = {
          transactionId: paymentRequest.transaction_id,
          env: moonpaySellEnv,
        };
      } else if (paymentRequest.external_id) {
        body = {externalId: paymentRequest.external_id, env: moonpaySellEnv};
      } else {
        logManager.debug('Moonpay getTransactionDetails: Missing parameters');
        return {};
      }

      const _data = await selectedWallet.moonpayGetTransactionDetails(body);
      let data = _data?.body ?? _data;
      if (Array.isArray(data)) {
        data = data[0];
      }
      if (!data || data.type === 'NotFoundError') {
        logManager.error(
          'Moonpay getTransactionDetails Error: ' + data?.message,
        );
        return {};
      }
      if (
        !paymentRequest.transaction_id ||
        !paymentRequest.status ||
        data.status !== paymentRequest.status
      ) {
        logManager.debug('Updating status to: ' + data.status);
        paymentRequest.status = data.status;
        paymentRequest.transaction_id = data.id;
        const stateParams = {
          externalId: paymentRequest.external_id,
          transactionId: paymentRequest.transaction_id,
          status: paymentRequest.status,
        };
        dispatch(
          BuyCryptoActions.updatePaymentRequestMoonpay({
            moonpayIncomingData: stateParams,
          }),
        );
        logManager.debug(
          'Saved payment request with: ' + JSON.stringify(paymentRequest),
        );
      }
    } catch (err) {
      noteRateLimit(err);
      logManager.error(
        'Moonpay getTransactionDetails Error: ' + errorToString(err),
      );
    }
    return {};
  };

// ---------------------------------------------------------------------------
// Moonpay (sell)
// ---------------------------------------------------------------------------

const MOONPAY_SELL_FINAL_STATUSES = ['completed', 'failed', 'bitpayCanceled'];

export const isMoonpaySellOrderFinal = (sellOrder: MoonpaySellOrderData) =>
  MOONPAY_SELL_FINAL_STATUSES.includes(sellOrder.status);

export const moonpaySellHistoryInfo = (
  sellOrder: MoonpaySellOrderData,
): HistoryOrderInfo => ({
  id: sellOrder.external_id,
  createdOn: sellOrder.created_on,
  status: sellOrder.status,
  paymentMethod: sellOrder.payment_method,
  refreshable:
    !isMoonpaySellOrderFinal(sellOrder) &&
    !!(sellOrder.transaction_id || sellOrder.external_id),
});

export const moonpayRefreshSellTransactionDetails =
  (
    sellOrder: MoonpaySellOrderData,
    force?: boolean,
  ): Effect<Promise<boolean>> =>
  async dispatch => {
    // Canceled by the user from the app: that status is kept even when forced.
    if (
      sellOrder.status === 'bitpayCanceled' ||
      (isMoonpaySellOrderFinal(sellOrder) && !force)
    ) {
      return false;
    }

    try {
      const data: MoonpaySellTransactionDetails =
        await moonpayGetSellTransactionDetails(
          sellOrder.transaction_id,
          sellOrder.external_id,
        );
      if (!data || data.type === 'NotFoundError') {
        logManager.error(
          'Moonpay getSellTransactionDetails Error: ' + data?.message,
        );
        return false;
      }

      let shouldUpdate = false;
      if (
        !sellOrder.status ||
        data.status !== sellOrder.status ||
        (data.status === 'failed' && data.failureReason)
      ) {
        if (
          sellOrder.status === 'bitpayTxSent' &&
          data.status === 'waitingForDeposit'
        ) {
          logManager.debug(
            `Status not updated: Current status is: ${sellOrder.status}, but Moonpay is still waiting for deposit. Ask for support.`,
          );
        } else {
          logManager.debug(
            `Updating status from: ${sellOrder.status} to: ${data.status}`,
          );
          sellOrder.status = data.status;
          if (
            data.status === 'failed' &&
            data.failureReason &&
            sellOrder.failure_reason !== data.failureReason
          ) {
            logManager.debug(
              `Updating failure reason from: ${sellOrder.failure_reason} to: ${data.failureReason}`,
            );
            sellOrder.failure_reason = data.failureReason;
          }
          shouldUpdate = true;
        }
      }

      if (
        data.id &&
        (!sellOrder.transaction_id || sellOrder.transaction_id !== data.id)
      ) {
        logManager.debug(
          `Updating transaction_id from: ${sellOrder.transaction_id} to: ${data.id}`,
        );
        sellOrder.transaction_id = data.id;
        shouldUpdate = true;
      }

      if (!sellOrder.address_to && data.depositWallet?.walletAddress) {
        logManager.debug(
          `Updating address_to from: ${sellOrder.address_to} to: ${data.depositWallet.walletAddress}`,
        );
        sellOrder.address_to = data.depositWallet.walletAddress;
        shouldUpdate = true;
      }

      if (
        data.quoteCurrencyAmount &&
        typeof data.quoteCurrencyAmount === 'number' &&
        sellOrder.fiat_receiving_amount !== data.quoteCurrencyAmount
      ) {
        logManager.debug(
          `Updating fiat_receiving_amount from: ${sellOrder.fiat_receiving_amount} to: ${data.quoteCurrencyAmount}`,
        );
        sellOrder.fiat_receiving_amount = data.quoteCurrencyAmount;
        shouldUpdate = true;
      }

      if (shouldUpdate) {
        const stateParams = {
          externalId: sellOrder.external_id,
          transactionId: sellOrder.transaction_id,
          status: sellOrder.status,
          depositWalletAddress: sellOrder.address_to,
          failureReason: sellOrder.failure_reason,
          fiatAmount: sellOrder.fiat_receiving_amount,
        };
        dispatch(
          SellCryptoActions.updateSellOrderMoonpay({
            moonpaySellIncomingData: stateParams,
          }),
        );
        logManager.debug('Saved sell order with: ' + JSON.stringify(sellOrder));
      }
      return shouldUpdate;
    } catch (err) {
      noteRateLimit(err);
      logManager.error(
        'Moonpay getSellTransactionDetails Error: ' + JSON.stringify(err),
      );
      return false;
    }
  };
