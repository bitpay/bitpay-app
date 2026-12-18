import {
  BASE_FIATRATES_MARKETSTATS_URL_DEVELOPMENT,
  BASE_PRICE_ALERTS_URL_DEVELOPMENT,
  REGTEST_BASE_BITPAY_URL,
  STATIC_CONTENT_CARDS_ENABLED as STATIC_CONTENT_CARDS_ENABLED_ENV,
} from '@env';
import {version} from '../../package.json'; // TODO: better way to get version
import {Network} from '.';

const parseEnvBoolean = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) {
      return true;
    }
    if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) {
      return false;
    }
  }
  return fallback;
};

// Feature flag to enable local/static content cards as fallback when Braze has no content.
// Defaults to false so behavior remains unchanged unless explicitly enabled via env.
export const STATIC_CONTENT_CARDS_ENABLED = parseEnvBoolean(
  STATIC_CONTENT_CARDS_ENABLED_ENV,
  false,
);
export const APP_ANALYTICS_ENABLED = !__DEV__;

// AppsFlyer hosts to resolve deep links for.
export const RESOLVED_DEEP_LINK_HOSTS = [
  'clicks.bitpay.com',
  'email.bitpay.com',
];

// GENERAL
export const APP_NAME = 'bitpay';
export const APP_NAME_UPPERCASE = 'BitPay';
export const APP_NETWORK = Network.mainnet;
export const APP_VERSION = version;
export const BASE_BITPAY_URLS: {[key: string]: string} = {
  [Network.mainnet]: 'https://bitpay.com',
  [Network.testnet]: 'https://test.bitpay.com',
  [Network.regtest]: REGTEST_BASE_BITPAY_URL || '',
};
// BITCORE
export const BASE_BITCORE_URL = {
  btc: 'https://api.bitcore.io/api',
  ltc: 'https://api.bitcore.io/api',
  bch: 'https://api.bitcore.io/api',
  doge: 'https://api.bitcore.io/api',
  eth: 'https://api-eth.bitcore.io/api',
  matic: 'https://api-matic.bitcore.io/api',
  xrp: 'https://api-xrp.bitcore.io/api',
  arb: 'https://api-eth.bitcore.io/api',
  base: 'https://api-eth.bitcore.io/api',
  op: 'https://api-eth.bitcore.io/api',
  sol: 'https://api-sol.bitcore.io/api',
};

export const APP_DEEPLINK_PREFIX = 'bitpay://';
export const APP_UNIVERSAL_LINK_DOMAINS = [
  'link.bitpay.com',
  'link.test.bitpay.com',
  'link.staging.bitpay.com',
];
export const APP_CRYPTO_PREFIX = [
  'bitcoin',
  'bitcoincash',
  'ethereum',
  'matic',
  'arb',
  'base',
  'op',
  'sol',
  'solana',
  'dogecoin',
  'litecoin',
];

// BWC
export const BASE_BWS_URL = 'https://bws.bitpay.com/bws/api';
export const BASE_MARKET_DATA_URL =
  __DEV__ && BASE_FIATRATES_MARKETSTATS_URL_DEVELOPMENT
    ? BASE_FIATRATES_MARKETSTATS_URL_DEVELOPMENT.replace(/\/+$/, '')
    : BASE_BWS_URL;
// This override applies only to price alerts, never to wallet requests.
export const BASE_PRICE_ALERTS_URL =
  __DEV__ && BASE_PRICE_ALERTS_URL_DEVELOPMENT
    ? BASE_PRICE_ALERTS_URL_DEVELOPMENT.replace(/\/+$/, '')
    : BASE_BWS_URL;
export const BWC_TIMEOUT = 100000;

// Storybook
export const APP_LOAD_STORY_BOOK = false;

// Download URL's
export const DOWNLOAD_BITPAY_URL = 'https://bitpay.com/wallet';

// Auth
export const TWO_FACTOR_EMAIL_POLL_INTERVAL = 1000 * 3;
export const TWO_FACTOR_EMAIL_POLL_TIMEOUT = 1000 * 60 * 5;

export const EVM_BLOCKCHAIN_ID: {[key in string]: number} = {
  eth: 1,
  matic: 137,
  arb: 42161,
  base: 8453,
  op: 10,
};

export const SVM_BLOCKCHAIN_ID: {[key in string]: number} = {
  sol: 501,
};

export const BLOCKCHAIN_EXPLORERS: {[key in string]: any} = {
  eth: {
    [Network.mainnet]: 'etherscan.io/',
    [Network.testnet]: 'sepolia.etherscan.io/',
  },
  matic: {
    [Network.mainnet]: 'polygonscan.com/',
    [Network.testnet]: 'amoy.polygonscan.com/',
  },
  arb: {
    [Network.mainnet]: 'arbiscan.io/',
    [Network.testnet]: 'sepolia.arbiscan.io/',
  },
  base: {
    [Network.mainnet]: 'basescan.org/',
    [Network.testnet]: 'sepolia.basescan.org/',
  },
  op: {
    [Network.mainnet]: 'optimistic.etherscan.io/',
    [Network.testnet]: 'sepolia-optimism.etherscan.io/',
  },
  sol: {
    [Network.mainnet]: 'solscan.io/',
    // Same domain for devnet: GetBlockExplorerLink adds ?cluster=devnet.
    [Network.testnet]: 'solscan.io/',
  },
};

export const METHOD_ENVS: {[key: string]: string} = {
  [Network.mainnet]: 'production',
  [Network.testnet]: 'dev',
  [Network.regtest]: 'dev',
};

export const PROTOCOL_NAME: {[key in string]: any} = {
  eth: {
    [Network.mainnet]: 'Ethereum Mainnet',
    [Network.testnet]: 'Sepolia',
  },
  sol: {
    [Network.mainnet]: 'Solana',
    [Network.testnet]: 'Devnet',
  },
  matic: {
    [Network.mainnet]: 'Polygon',
    [Network.testnet]: 'Amoy',
  },
  arb: {
    [Network.mainnet]: 'Arbitrum',
    [Network.testnet]: 'Sepolia',
  },
  base: {
    [Network.mainnet]: 'Base',
    [Network.testnet]: 'Sepolia',
  },
  op: {
    [Network.mainnet]: 'Optimism',
    [Network.testnet]: 'Sepolia',
  },
  btc: {
    [Network.testnet]: 'Testnet4',
  },
  bch: {
    [Network.testnet]: 'Testnet4',
  },
  doge: {
    [Network.testnet]: 'Testnet3',
  },
  ltc: {
    [Network.testnet]: 'Testnet4',
  },
  default: {
    [Network.mainnet]: 'Mainnet',
    [Network.testnet]: 'Testnet',
    [Network.regtest]: 'Regtest',
  },
};

// hardware wallet config

/**
 * How long to wait to connect to a discovered device.
 */
export const OPEN_TIMEOUT = 3000;

/**
 * How long to wait to find a device.
 */
export const LISTEN_TIMEOUT = 10000;

// HOME EXCHANGE RATES
export const EXCHANGE_RATES_CURRENCIES = [
  'btc',
  'eth',
  'xrp',
  'sol',
  'bch',
  'doge',
  'ltc',
  'pol',
];

export const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-cache, no-store, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

// Passkey
export const PASSKEY_API_REGISTER_CHALLENGE =
  '/auth/passkey/register/challenge';
export const PASSKEY_API_REGISTER_VERIFY = '/auth/passkey/register/verify';
export const PASSKEY_API_AUTH_CHALLENGE =
  '/auth/passkey/authenticate/challenge';
export const PASSKEY_API_AUTH_VERIFY = '/auth/passkey/authenticate/verify';
export const PASSKEY_API_STATUS = '/auth/passkey/status';
export const PASSKEY_API_CREDENTIALS = '/auth/passkey/credentials';
