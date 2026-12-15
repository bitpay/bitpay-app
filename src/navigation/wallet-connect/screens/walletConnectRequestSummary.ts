import {
  EIP155_SIGNING_METHODS,
  EIP155_TYPED_DATA_METHODS,
  SOLANA_SIGNING_METHODS,
} from '../../../constants/WalletConnectV2';
import {EVM_BLOCKCHAIN_ID} from '../../../constants/config';
import bs58 from 'bs58';
import {
  declaresRequestedChain,
  getAddressFrom,
  getSignedMessage,
  getTypedDataPayload,
  isSolanaTransactionMessage,
} from '../../../store/wallet-connect-v2/wallet-connect-v2.effects';
import {WCV2RequestType} from '../../../store/wallet-connect-v2/wallet-connect-v2.models';
import {getTokenPayment} from '../../../utils/helper-methods';

export type RequestSummary = {
  address?: string;
  isMethodSupported: boolean;
  kind:
    | 'sign'
    | 'switchChain'
    | 'transactionMessage'
    | 'undecodable'
    | 'unknownToken'
    | 'unsupportedMethod'
    | 'wrongChain';
  message?: any;
};

const UNDECODABLE: RequestSummary = {
  isMethodSupported: false,
  kind: 'undecodable',
};

const TRANSACTION_MESSAGE: RequestSummary = {
  isMethodSupported: false,
  kind: 'transactionMessage',
};

const WRONG_CHAIN: RequestSummary = {
  isMethodSupported: false,
  kind: 'wrongChain',
};

const UNKNOWN_TOKEN: RequestSummary = {
  isMethodSupported: false,
  kind: 'unknownToken',
};

const UNSUPPORTED_METHOD: RequestSummary = {
  isMethodSupported: false,
  kind: 'unsupportedMethod',
};

export const isTokenPayment = (request: WCV2RequestType): boolean =>
  !!getTokenPayment(request.params.request.params?.[0]?.data);

const decode = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

export type MessageView =
  | {kind: 'fields'; value: {[key: string]: any}}
  | {kind: 'raw'; value: string};

const findEvmChain = (params: any): string | undefined => {
  const chainId = parseInt(params?.[0]?.chainId, 16);

  return Object.keys(EVM_BLOCKCHAIN_ID).find(
    key => EVM_BLOCKCHAIN_ID[key] === chainId,
  );
};

export const getRequestSummary = (request: WCV2RequestType): RequestSummary => {
  const {method, params} = request.params.request;

  switch (method) {
    case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA:
    case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA_V3:
    case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA_V4: {
      const payload = decode(() => getTypedDataPayload(request));

      if (!payload) {
        return UNDECODABLE;
      }
      return declaresRequestedChain(request)
        ? {
            address: getAddressFrom(request),
            isMethodSupported: true,
            kind: 'sign',
            message: payload,
          }
        : WRONG_CHAIN;
    }
    case EIP155_SIGNING_METHODS.ETH_SIGN:
    case EIP155_SIGNING_METHODS.PERSONAL_SIGN: {
      const signed = decode(() => getSignedMessage(request));

      return signed === undefined
        ? UNDECODABLE
        : {
            address:
              method === EIP155_SIGNING_METHODS.ETH_SIGN
                ? params[0]
                : params[1],
            isMethodSupported: true,
            kind: 'sign',
            message: signed,
          };
    }
    case 'wallet_switchEthereumChain':
    case 'wallet_addEthereumChain':
      return {
        isMethodSupported: !!findEvmChain(params),
        kind: 'switchChain',
      };
    case SOLANA_SIGNING_METHODS.SIGN_MESSAGE: {
      const messageBytes = decode(() => bs58.decode(params?.message));

      if (!messageBytes) {
        return UNDECODABLE;
      }
      return isSolanaTransactionMessage(messageBytes)
        ? TRANSACTION_MESSAGE
        : {
            address: params?.pubkey,
            isMethodSupported: true,
            kind: 'sign',
            message: params?.message,
          };
    }
    case SOLANA_SIGNING_METHODS.SIGN_TRANSACTION:
    case SOLANA_SIGNING_METHODS.SIGN_AND_SEND_TRANSACTION:
      return {
        address: getAddressFrom(request),
        isMethodSupported: true,
        kind: 'sign',
        message: params?.transaction,
      };
    case EIP155_SIGNING_METHODS.ETH_SEND_TRANSACTION:
    case EIP155_SIGNING_METHODS.ETH_SIGN_TRANSACTION:
      return request.unknownContractCall && isTokenPayment(request)
        ? UNKNOWN_TOKEN
        : UNSUPPORTED_METHOD;
    default:
      return UNSUPPORTED_METHOD;
  }
};

export const getMessageView = (message: any, method: string): MessageView =>
  EIP155_TYPED_DATA_METHODS.includes(method) &&
  message &&
  typeof message === 'object'
    ? {kind: 'fields', value: message}
    : {kind: 'raw', value: String(message ?? '')};
