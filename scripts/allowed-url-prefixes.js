#!/usr/bin/env node
const fs = require('fs');
const dotenv = require('dotenv');

if (!['development', 'production'].includes(process.env.NODE_ENV)) {
  throw 'Please, set NODE_ENV ["development" | "production"]';
}

const envPath = `${__dirname}/../.env.${process.env.NODE_ENV}`;
const result = dotenv.config({path: envPath});

if (result.error) {
  throw result.error;
}

const isReset = !!process.argv[2];

const xcodeProjectPath = `${__dirname}/../ios/BitPayApp.xcodeproj/project.pbxproj`;
const androidManifestPath = `${__dirname}/../android/app/src/main/AndroidManifest.xml`;
const xcodeProjectContent = fs.readFileSync(xcodeProjectPath, 'utf8');
const androidManifestContent = fs.readFileSync(androidManifestPath, 'utf8');
const sentryDomain = process.env.SENTRY_DSN
  ? `https://${new URL(process.env.SENTRY_DSN).hostname}/api/`
  : null;

const developmentAssetsPrefix = 'http://localhost:8081';

const developmentOnlyAllowedUrlPrefixes =
  process.env.NODE_ENV === 'development'
    ? (process.env.ALLOWED_URL_PREFIXES_DEVELOPMENT || '')
        .split(',')
        .map(prefix => prefix.trim())
        .filter(Boolean)
        .concat([developmentAssetsPrefix])
    : [];

const allowedUrlPrefixes = [
  'https://bitpay.com/',
  'https://test.bitpay.com/',
  'https://staging.bitpay.com/',
  'https://bws.bitpay.com/',
  'https://api.1inch.dev/swap/v5.2/',
  'https://api.coingecko.com/api/v3/simple/token_price/',
  'https://www.googleapis.com/drive/v3/',
  'https://www.googleapis.com/upload/drive/v3/',
  'https://cockpit.sumsub.com/resources/di/info',
  'https://cockpit.sumsub.com/resources/di/req',
  'https://cockpit.sumsub.com/resources/bhv/evts/',
  'https://cockpit.sumsub.com/resources/serviceLogger/warn',
  'https://checkout.simplexcc.com/',
  'https://sandbox.test-simplexcc.com',
  'https://api.moonpay.com/',
  'https://api.moonpay.dev/',
  'https://api.zenledger.io/bitpay/wallets/',
  'https://rest.iad-05.braze.com/',
  'https://sdk.iad-05.braze.com/',
  'https://cloudflare-eth.com/',
  'https://sepolia.infura.io/v3/',
  'https://polygon-rpc.com/',
  'https://polygon-amoy.core.chainstack.com/',
  'https://static.methodfi.com/',
  'https://api.zenledger.io/',
  'https://api.blockcypher.com/v1/',
  'https://api.fullstack.cash/v5/',
  'https://deep-index.moralis.io/api/v2.2/',
  'https://api.bitcore.io/api',
  'https://api-eth.bitcore.io/api',
  'https://api-matic.bitcore.io/api',
  'https://api-arb.bitcore.io/api',
  'https://api-base.bitcore.io/api',
  'https://api-op.bitcore.io/api',
  'https://api-xrp.bitcore.io/api',
  'https://api-sol.bitcore.io/api',
  'https://portal.polygon.technology/bridge',
  'https://bridge.arbitrum.io/',
  'https://bridge.base.org/',
  'https://app.optimism.io/bridge/',
  'https://mainnet.optimism.io/',
  'https://arb1.arbitrum.io/rpc',
  'https://mainnet.base.org/',
  'https://verify.walletconnect.com/',
  'https://verify.walletconnect.org/',
  'https://api.etherscan.io/v2/api',
  'https://solana-gateway.moralis.io/',
  'https://tokens-data.1inch.io/images/501/',
  ...(sentryDomain ? [sentryDomain] : []),
].concat(developmentOnlyAllowedUrlPrefixes);

// Native code matches prefixes by scheme, host, port and path, so each prefix
// must be a plain URL: https (http only for local development), no user info,
// no query or fragment.

// Hosts reachable only from this machine or the local network: localhost,
// mDNS (.local) names, loopback, and private IPv4 ranges, which include the
// Android emulator host (10.0.2.2) and LAN addresses such as 192.168.x.x.
const isLocalDevelopmentHost = hostname => {
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname === '[::1]'
  ) {
    return true;
  }
  // URL normalizes IPv4 hosts to dotted decimal.
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return false;
  }
  const [a, b] = hostname.split('.').map(Number);
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
};

const getPrefixError = prefix => {
  let url;
  try {
    url = new URL(prefix);
  } catch (e) {
    return 'is not a valid URL';
  }
  if (prefix.includes(',')) {
    return 'must not contain commas';
  }
  if (url.username || url.password) {
    return 'must not include user info';
  }
  if (url.search || url.hash || prefix.includes('?') || prefix.includes('#')) {
    return 'must not include a query or fragment';
  }
  if (url.protocol === 'https:') {
    return null;
  }
  if (
    url.protocol === 'http:' &&
    process.env.NODE_ENV === 'development' &&
    isLocalDevelopmentHost(url.hostname)
  ) {
    return null;
  }
  return 'must use https';
};

const invalidPrefixes = allowedUrlPrefixes
  .map(prefix => [prefix, getPrefixError(prefix)])
  .filter(([, error]) => error);

if (invalidPrefixes.length) {
  throw `Invalid allowed URL prefixes:\n${invalidPrefixes
    .map(([prefix, error]) => `  ${prefix} ${error}`)
    .join('\n')}`;
}

const allowedUrlPrefixString = allowedUrlPrefixes.join(',');

let replaceArgs = ['ALLOWED-URL-PREFIXES-REPLACE-ME', allowedUrlPrefixString];

if (isReset) {
  replaceArgs = [replaceArgs[1], replaceArgs[0]];
}

fs.writeFileSync(
  xcodeProjectPath,
  xcodeProjectContent.replaceAll(...replaceArgs),
);

fs.writeFileSync(
  androidManifestPath,
  androidManifestContent.replaceAll(...replaceArgs),
);

console.log(
  `${process.env.NODE_ENV.toUpperCase()} Allowed URL prefixes successfully ${
    isReset ? 're' : ''
  }set.`,
);
