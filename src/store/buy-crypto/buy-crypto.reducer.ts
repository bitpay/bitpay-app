import {type TradeSource} from '../analytics/trade-source';
import {
  BanxaPaymentData,
  LastPurchaseData,
  MoonpayPaymentData,
  SardinePaymentData,
  SimplexPaymentData,
  TransakAccessTokenData,
  TransakHeadlessUserAuthData,
  TransakPaymentData,
  WyrePaymentData,
} from './buy-crypto.models';
import {BuyCryptoActionType, BuyCryptoActionTypes} from './buy-crypto.types';
import {handleWyreStatus} from '../../navigation/services/buy-crypto/utils/wyre-utils';
import {RampPaymentData} from './models/ramp.models';
import {PaymentMethodKey} from '../../navigation/services/buy-crypto/constants/BuyCryptoConstants';

type BuyCryptoReduxPersistBlackList = string[];
export const buyCryptoReduxPersistBlackList: BuyCryptoReduxPersistBlackList = [
  'accessToken',
];

export interface BuyCryptoStateOpts {
  lastPurchaseData: LastPurchaseData | undefined;
  selectedPaymentMethod: PaymentMethodKey | undefined;
}

export interface BuyCryptoState {
  opts: BuyCryptoStateOpts;
  banxa: {[key in string]: BanxaPaymentData};
  moonpay: {[key in string]: MoonpayPaymentData};
  ramp: {[key in string]: RampPaymentData};
  sardine: {[key in string]: SardinePaymentData};
  // Sardine creates its payment record only when the user returns to the app.
  pendingSardineSources?: Record<
    string,
    {tradeSource: TradeSource; startedAt: number}
  >;
  simplex: {[key in string]: SimplexPaymentData};
  transak: {[key in string]: TransakPaymentData};
  wyre: {[key in string]: WyrePaymentData};
  tokens: {
    transak: {[key in 'sandbox' | 'production']?: TransakAccessTokenData};
    // Missing on states persisted before Transak headless existed.
    transakHeadlessUser?: {
      [key in 'sandbox' | 'production']?: TransakHeadlessUserAuthData;
    };
  };
}

const initialState: BuyCryptoState = {
  opts: {
    lastPurchaseData: undefined,
    selectedPaymentMethod: undefined,
  },
  banxa: {},
  moonpay: {},
  ramp: {},
  sardine: {},
  simplex: {},
  transak: {},
  wyre: {},
  tokens: {
    transak: {},
    transakHeadlessUser: {},
  },
};

export const buyCryptoReducer = (
  state: BuyCryptoState = initialState,
  action: BuyCryptoActionType,
): BuyCryptoState => {
  switch (action.type) {
    case BuyCryptoActionTypes.UPDATE_OPTS:
      const {buyCryptoOpts} = action.payload;
      return {
        ...state,
        opts: {
          ...state.opts,
          ...buyCryptoOpts,
        },
      };

    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_BANXA:
      const {banxaPaymentData} = action.payload;
      return {
        ...state,
        banxa: {
          ...state.banxa,
          [banxaPaymentData.external_id]: banxaPaymentData,
        },
      };

    case BuyCryptoActionTypes.UPDATE_PAYMENT_REQUEST_BANXA:
      const {banxaIncomingData} = action.payload;

      if (
        banxaIncomingData.banxaExternalId &&
        state.banxa[banxaIncomingData.banxaExternalId]
      ) {
        state.banxa[banxaIncomingData.banxaExternalId] = {
          ...state.banxa[banxaIncomingData.banxaExternalId],
          order_id:
            banxaIncomingData.banxaOrderId ??
            state.banxa[banxaIncomingData.banxaExternalId].order_id,
          status:
            banxaIncomingData.status ??
            state.banxa[banxaIncomingData.banxaExternalId].status,
          crypto_amount:
            banxaIncomingData.cryptoAmount ??
            state.banxa[banxaIncomingData.banxaExternalId].crypto_amount,
          fiat_total_amount:
            banxaIncomingData.fiatTotalAmount ??
            state.banxa[banxaIncomingData.banxaExternalId].fiat_total_amount,
          fiat_base_amount:
            banxaIncomingData.fiatBaseAmount ??
            state.banxa[banxaIncomingData.banxaExternalId].fiat_base_amount,
          coin:
            banxaIncomingData.coin ??
            state.banxa[banxaIncomingData.banxaExternalId].coin,
          chain:
            banxaIncomingData.chain ??
            state.banxa[banxaIncomingData.banxaExternalId].chain,
          fiat_total_amount_currency:
            banxaIncomingData.fiatTotalAmountCurrency ??
            state.banxa[banxaIncomingData.banxaExternalId]
              .fiat_total_amount_currency,
          ref:
            banxaIncomingData.ref ??
            state.banxa[banxaIncomingData.banxaExternalId].ref,
          transaction_id:
            banxaIncomingData.transactionId ??
            state.banxa[banxaIncomingData.banxaExternalId].transaction_id,
        };
        return {
          ...state,
          banxa: {
            ...state.banxa,
            [banxaIncomingData.banxaExternalId]:
              state.banxa[banxaIncomingData.banxaExternalId],
          },
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_BANXA:
      const {banxaExternalId} = action.payload;
      const banxaPaymentRequestsList = {...state.banxa};
      delete banxaPaymentRequestsList[banxaExternalId];

      return {
        ...state,
        banxa: {...banxaPaymentRequestsList},
      };

    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_MOONPAY:
      const {moonpayPaymentData} = action.payload;
      return {
        ...state,
        moonpay: {
          ...state.moonpay,
          [moonpayPaymentData.external_id]: moonpayPaymentData,
        },
      };

    case BuyCryptoActionTypes.UPDATE_PAYMENT_REQUEST_MOONPAY:
      const {moonpayIncomingData} = action.payload;

      if (
        moonpayIncomingData.externalId &&
        state.moonpay[moonpayIncomingData.externalId]
      ) {
        if (moonpayIncomingData.status) {
          state.moonpay[moonpayIncomingData.externalId].status =
            moonpayIncomingData.status;
        }
        if (moonpayIncomingData.transactionId) {
          state.moonpay[moonpayIncomingData.externalId].transaction_id =
            moonpayIncomingData.transactionId;
        }
        if (moonpayIncomingData.cryptoAmount) {
          state.moonpay[moonpayIncomingData.externalId].crypto_amount =
            moonpayIncomingData.cryptoAmount;
        }
        if (moonpayIncomingData.fiatTotalAmount) {
          state.moonpay[moonpayIncomingData.externalId].fiat_total_amount =
            moonpayIncomingData.fiatTotalAmount;
        }
        if (moonpayIncomingData.sepaDetails) {
          state.moonpay[moonpayIncomingData.externalId].sepa_details =
            moonpayIncomingData.sepaDetails;
        }
        if (moonpayIncomingData.sepaStages) {
          state.moonpay[moonpayIncomingData.externalId].sepa_stages =
            moonpayIncomingData.sepaStages;
        }
        if (moonpayIncomingData.sepaPurchaseReported) {
          state.moonpay[moonpayIncomingData.externalId].sepa_purchase_reported =
            moonpayIncomingData.sepaPurchaseReported;
        }

        return {
          ...state,
          moonpay: {
            ...state.moonpay,
            [moonpayIncomingData.externalId]:
              state.moonpay[moonpayIncomingData.externalId],
          },
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_MOONPAY:
      const {externalId} = action.payload;
      const moonpayPaymentRequestsList = {...state.moonpay};
      delete moonpayPaymentRequestsList[externalId];

      return {
        ...state,
        moonpay: {...moonpayPaymentRequestsList},
      };

    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_RAMP:
      const {rampPaymentData} = action.payload;
      return {
        ...state,
        ramp: {
          ...state.ramp,
          [rampPaymentData.external_id]: rampPaymentData,
        },
      };

    case BuyCryptoActionTypes.UPDATE_PAYMENT_REQUEST_RAMP:
      const {rampIncomingData} = action.payload;

      if (
        rampIncomingData.rampExternalId &&
        state.ramp[rampIncomingData.rampExternalId]
      ) {
        if (rampIncomingData.status) {
          state.ramp[rampIncomingData.rampExternalId].status =
            rampIncomingData.status;
        }
        return {
          ...state,
          ramp: {
            ...state.ramp,
            [rampIncomingData.rampExternalId]:
              state.ramp[rampIncomingData.rampExternalId],
          },
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_RAMP:
      const {rampExternalId} = action.payload;
      const rampPaymentRequestsList = {...state.ramp};
      delete rampPaymentRequestsList[rampExternalId];

      return {
        ...state,
        ramp: {...rampPaymentRequestsList},
      };

    case BuyCryptoActionTypes.SARDINE_CHECKOUT_STARTED: {
      const {externalId: checkoutId, tradeSource, startedAt} = action.payload;
      const cutoff = startedAt - 24 * 60 * 60 * 1000;
      const pending = Object.entries(state.pendingSardineSources ?? {}).filter(
        ([, entry]) => entry.startedAt >= cutoff,
      );
      return {
        ...state,
        pendingSardineSources: {
          ...Object.fromEntries(pending),
          [checkoutId]: {tradeSource, startedAt},
        },
      };
    }
    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_SARDINE:
      const {sardinePaymentData} = action.payload;
      const pendingSardineSources = {...state.pendingSardineSources};
      delete pendingSardineSources[sardinePaymentData.external_id];
      return {
        ...state,
        pendingSardineSources,
        sardine: {
          ...state.sardine,
          [sardinePaymentData.external_id]: sardinePaymentData,
        },
      };

    case BuyCryptoActionTypes.UPDATE_PAYMENT_REQUEST_SARDINE:
      const {sardineIncomingData} = action.payload;

      if (
        sardineIncomingData.sardineExternalId &&
        state.sardine[sardineIncomingData.sardineExternalId]
      ) {
        if (sardineIncomingData.status) {
          state.sardine[sardineIncomingData.sardineExternalId].status =
            sardineIncomingData.status;
        }
        if (sardineIncomingData.order_id) {
          state.sardine[sardineIncomingData.sardineExternalId].order_id =
            sardineIncomingData.order_id;
        }
        if (sardineIncomingData.cryptoAmount) {
          state.sardine[sardineIncomingData.sardineExternalId].crypto_amount =
            sardineIncomingData.cryptoAmount;
        }
        if (sardineIncomingData.transactionId) {
          state.sardine[sardineIncomingData.sardineExternalId].transaction_id =
            sardineIncomingData.transactionId;
        }
        return {
          ...state,
          sardine: {
            ...state.sardine,
            [sardineIncomingData.sardineExternalId]:
              state.sardine[sardineIncomingData.sardineExternalId],
          },
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_SARDINE:
      const {sardineExternalId} = action.payload;
      const sardinePaymentRequestsList = {...state.sardine};
      delete sardinePaymentRequestsList[sardineExternalId];

      return {
        ...state,
        sardine: {...sardinePaymentRequestsList},
      };

    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_SIMPLEX:
      const {simplexPaymentData} = action.payload;
      return {
        ...state,
        simplex: {
          ...state.simplex,
          [simplexPaymentData.payment_id]: simplexPaymentData,
        },
      };

    case BuyCryptoActionTypes.UPDATE_PAYMENT_REQUEST_SIMPLEX:
      const {simplexIncomingData} = action.payload;

      if (
        simplexIncomingData.paymentId &&
        state.simplex[simplexIncomingData.paymentId]
      ) {
        state.simplex[simplexIncomingData.paymentId].status =
          simplexIncomingData.success === 'true' ? 'success' : 'failed';
        return {
          ...state,
          simplex: {
            ...state.simplex,
            [simplexIncomingData.paymentId]:
              state.simplex[simplexIncomingData.paymentId],
          },
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_SIMPLEX:
      const {paymentId} = action.payload;
      const simplexPaymentRequestsList = {...state.simplex};
      delete simplexPaymentRequestsList[paymentId];

      return {
        ...state,
        simplex: {...simplexPaymentRequestsList},
      };

    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_TRANSAK:
      const {transakPaymentData} = action.payload;
      return {
        ...state,
        transak: {
          ...state.transak,
          [transakPaymentData.external_id]: transakPaymentData,
        },
      };

    case BuyCryptoActionTypes.UPDATE_PAYMENT_REQUEST_TRANSAK:
      const {transakIncomingData} = action.payload;

      if (
        transakIncomingData.transakExternalId &&
        state.transak[transakIncomingData.transakExternalId]
      ) {
        if (transakIncomingData.status) {
          state.transak[transakIncomingData.transakExternalId].status =
            transakIncomingData.status;
        }
        if (transakIncomingData.order_id) {
          state.transak[transakIncomingData.transakExternalId].order_id =
            transakIncomingData.order_id;
        }
        if (transakIncomingData.cryptoAmount) {
          state.transak[transakIncomingData.transakExternalId].crypto_amount =
            transakIncomingData.cryptoAmount;
        }
        if (transakIncomingData.transactionId) {
          state.transak[transakIncomingData.transakExternalId].transaction_id =
            transakIncomingData.transactionId;
        }
        return {
          ...state,
          transak: {
            ...state.transak,
            [transakIncomingData.transakExternalId]:
              state.transak[transakIncomingData.transakExternalId],
          },
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_TRANSAK:
      const {transakExternalId} = action.payload;
      const transakPaymentRequestsList = {...state.transak};
      delete transakPaymentRequestsList[transakExternalId];

      return {
        ...state,
        transak: {...transakPaymentRequestsList},
      };

    case BuyCryptoActionTypes.ACCESS_TOKEN_TRANSAK:
      return {
        ...state,
        tokens: {
          ...state.tokens,
          transak: {
            ...state.tokens.transak,
            [action.payload.env]: {
              accessToken: action.payload.accessToken,
              expiresAt: action.payload.expiresAt,
            },
          },
        },
      };

    case BuyCryptoActionTypes.HEADLESS_USER_AUTH_TRANSAK:
      return {
        ...state,
        tokens: {
          ...state.tokens,
          transakHeadlessUser: {
            ...state.tokens.transakHeadlessUser,
            [action.payload.env]: action.payload.userAuth,
          },
        },
      };

    case BuyCryptoActionTypes.SUCCESS_PAYMENT_REQUEST_WYRE:
      const {wyrePaymentData} = action.payload;
      if (wyrePaymentData.orderId) {
        if (wyrePaymentData.status) {
          wyrePaymentData.status = handleWyreStatus(wyrePaymentData.status);
        }
        return {
          ...state,
          wyre: {...state.wyre, [wyrePaymentData.orderId]: wyrePaymentData},
        };
      } else {
        return state;
      }

    case BuyCryptoActionTypes.REMOVE_PAYMENT_REQUEST_WYRE:
      const {orderId} = action.payload;
      const wyrePaymentRequestsList = {...state.wyre};
      delete wyrePaymentRequestsList[orderId];

      return {
        ...state,
        wyre: {...wyrePaymentRequestsList},
      };

    default:
      return state;
  }
};
