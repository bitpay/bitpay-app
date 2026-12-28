import {Effect} from '../..';
import {SupportedCoinsOptions} from '../../../constants/SupportedCurrencyOptions';
import {
  BitpaySupportedCoins,
  BitpaySupportedTokens,
  OtherBitpaySupportedCoins,
  SUPPORTED_EVM_COINS,
  SUPPORTED_SVM_COINS,
  SUPPORTED_UTXO_COINS,
  SUPPORTED_VM_TOKENS,
} from '../../../constants/currencies';
import {
  getCurrencyAbbreviation,
  isL2NoSideChainNetwork,
} from '../../../utils/helper-methods';
import {tokenManager} from '../../../managers/TokenManager';

/**
 * Look a token up the way `{...tokenDataByAddress, ...custom,
 * ...BitpaySupportedTokens}[key]` did — later sources win, own properties
 * only — without copying ~21k 1inch entries into a new object on every call.
 * GetPrecision runs for every formatted balance, so the copy was paid per
 * wallet per render.
 */
// Exported for tests: the public callers append a chain suffix to the key, so
// only a direct call can exercise the inherited-key (hasOwnProperty) guard.
export const lookupTokenData = (
  key: string,
  customTokenDataByAddress: {[key: string]: any} | undefined,
): any => {
  const sources = [
    BitpaySupportedTokens,
    customTokenDataByAddress,
    tokenManager.getTokenOptions().tokenDataByAddress,
  ];
  for (const source of sources) {
    if (source && Object.prototype.hasOwnProperty.call(source, key)) {
      return (source as any)[key];
    }
  }
  return undefined;
};

export const GetProtocolPrefix = (
  network: string = 'livenet',
  chain: string,
): string => {
  return (
    // @ts-ignore
    BitpaySupportedCoins[chain]?.paymentInfo.protocolPrefix[network]
  );
};

export const GetPrecision =
  (
    currencyAbbreviation: string,
    chain: string,
    tokenAddress: string | undefined,
  ): Effect<
    | {
        unitName: string;
        unitToSatoshi: number;
        unitDecimals: number;
        unitCode: string;
      }
    | undefined
  > =>
  (_dispatch, getState) => {
    if (!tokenAddress) {
      return BitpaySupportedCoins[chain]?.unitInfo;
    }

    const {
      WALLET: {customTokenDataByAddress},
    } = getState();
    const currencyName = getCurrencyAbbreviation(tokenAddress, chain);
    return lookupTokenData(currencyName, customTokenDataByAddress)?.unitInfo;
  };

export const IsSegwitCoin = (currencyAbbreviation: string = ''): boolean => {
  return ['btc', 'ltc'].includes(currencyAbbreviation.toLowerCase());
};

export const IsTaprootCoin = (currencyAbbreviation: string = ''): boolean => {
  return ['btc'].includes(currencyAbbreviation.toLowerCase());
};

export const IsUtxoChain = (chain: string): boolean => {
  return SUPPORTED_UTXO_COINS.includes(chain.toLowerCase());
};

export const IsOtherChain = (chain: string): boolean => {
  return Object.keys(OtherBitpaySupportedCoins).includes(chain.toLowerCase());
};

export const IsVMChain = (chain: string): boolean => {
  // TODO: review all IsEVMChain and see if we should use IsVMChain
  return SUPPORTED_VM_TOKENS.includes(chain.toLowerCase());
};

export const IsEVMChain = (chain: string): boolean => {
  return SUPPORTED_EVM_COINS.includes(chain.toLowerCase());
};

export const IsNonceChain = (chain: string): boolean => {
  return IsEVMChain(chain) || chain.toLowerCase() === 'xrp';
};

export const IsSVMChain = (chain: string): boolean => {
  return SUPPORTED_SVM_COINS.includes(chain.toLowerCase());
};

export const IsCustomERCToken = (
  tokenAddress: string | undefined,
  chain: string,
) => {
  if (!tokenAddress) {
    return false;
  }
  const tokenAddressWithSuffix = getCurrencyAbbreviation(tokenAddress, chain);
  return !BitpaySupportedTokens[tokenAddressWithSuffix.toLowerCase()];
};

// Logic for checking token standards like ERC20 or SLP - Let's keep the name for simplicity
// True only for stablecoins pegged to a fiat currency (USD, EUR), whose
// amounts are displayed like fiat. Stablecoins pegged to BTC, gold, etc. or
// without an explicit `fiatPeg` keep the crypto formatting.
export const IsFiatStableCoin = (
  currencyAbbreviation: string | undefined,
  chain: string | undefined,
  tokenAddress?: string | null,
): boolean => {
  if (!currencyAbbreviation || !chain) {
    return false;
  }
  const currencyName = getCurrencyAbbreviation(
    tokenAddress || currencyAbbreviation,
    chain,
  );
  const properties =
    BitpaySupportedCoins[currencyName]?.properties ||
    BitpaySupportedTokens[currencyName]?.properties;
  return !!(properties?.isStableCoin && properties?.fiatPeg);
};

export const IsERCToken = (
  currencyAbbreviation: string,
  chain: string,
): boolean => {
  const _currencyAbbreviation = currencyAbbreviation?.toLowerCase();
  const _chain = chain.toLowerCase();

  if (_currencyAbbreviation === 'pol' && _chain === 'matic') {
    return false;
  }

  return (
    (_currencyAbbreviation !== _chain && _currencyAbbreviation !== 'eth') ||
    (isL2NoSideChainNetwork(_chain) && _currencyAbbreviation === _chain)
  );
};

export const GetBlockExplorerUrl = (
  network: string = 'livenet',
  chain: string,
): string => {
  return network === 'livenet'
    ? BitpaySupportedCoins[chain]?.paymentInfo.blockExplorerUrls
    : BitpaySupportedCoins[chain]?.paymentInfo.blockExplorerUrlsTestnet;
};

/**
 * Full explorer link for a path such as `tx/<txid>` or `address/<address>`.
 * Solscan serves every Solana cluster from one domain and selects the cluster
 * with a query param, so testnet SVM links need `?cluster=devnet` or they open
 * the mainnet page.
 */
export const GetBlockExplorerLink = (
  network: string = 'livenet',
  chain: string,
  path: string,
  fragment: string = '',
): string => {
  const cluster =
    network !== 'livenet' && IsSVMChain(chain) ? '?cluster=devnet' : '';
  return `https://${GetBlockExplorerUrl(
    network,
    chain,
  )}${path}${cluster}${fragment}`;
};

export const GetFeeUnits = (
  chain: string,
): {
  feeUnit: string;
  feeUnitAmount: number;
  blockTime: number;
  maxMerchantFee: string;
} => {
  return BitpaySupportedCoins[chain]?.feeInfo;
};

export const GetTheme = (
  chain: string,
):
  | {
      coinColor: string;
      backgroundColor: string;
      gradientBackgroundColor: string;
    }
  | undefined => {
  return BitpaySupportedCoins[chain.toLowerCase()]?.theme;
};

export const GetName =
  (
    currencyAbbreviation: string,
    chain: string,
    tokenAddress?: string | undefined,
  ): Effect<string> =>
  (_dispatch, getState) => {
    const {
      WALLET: {customTokenDataByAddress},
    } = getState();
    if (tokenAddress) {
      const currencyName = getCurrencyAbbreviation(
        tokenAddress ? tokenAddress : currencyAbbreviation,
        chain,
      );
      return lookupTokenData(currencyName, customTokenDataByAddress)?.name;
    } else {
      const coin = SupportedCoinsOptions.find(
        ({chain: _chain}) => _chain === chain,
      );
      return coin?.currencyName || BitpaySupportedCoins[chain]?.name;
    }
  };

export const isSingleAddressChain = (chain: string): boolean => {
  return BitpaySupportedCoins[chain]?.properties.singleAddress;
};
