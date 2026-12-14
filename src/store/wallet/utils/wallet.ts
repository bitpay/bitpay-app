import crypto from 'crypto';
import {t} from 'i18next';
import uuid from 'react-native-uuid';
import {
  Key,
  KeyMethods,
  SupportedHardwareSource,
  Token,
  TransactionProposal,
  Wallet,
  WalletBalance,
  WalletObj,
} from '../wallet.models';
import {Rates} from '../../rate/rate.models';
import {Credentials} from '@bitpay-labs/bitcore-wallet-client';
import {
  BitpaySupportedCoins,
  BitpaySupportedMaticTokens,
} from '../../../constants/currencies';
import {CurrencyListIcons} from '../../../constants/SupportedCurrencyOptions';
import {BwcProvider} from '../../../lib/bwc';
import {
  GetName,
  GetPrecision,
  GetProtocolPrefix,
  IsERCToken,
  IsSVMChain,
  IsVMChain,
} from './currency';
import {
  addTokenChainSuffix,
  convertToFiat,
  formatCurrencyAbbreviation,
  formatFiat,
  getBadgeImg,
  getCurrencyAbbreviation,
  getRateByCurrencyName,
  isSameAddress,
} from '../../../utils/helper-methods';
import {WALLET_DISPLAY_LIMIT} from '../../../navigation/tabs/home/components/Wallet';
import {Network} from '../../../constants';
import {PayProOptions, PayProPaymentOption} from '../effects/paypro/paypro';
import {Effect} from '../..';
import {WalletRowProps} from '../../../components/list/WalletRow';
import {
  KeyWalletsAccountRow,
  KeyWalletsMergedAccountRow,
  KeyWalletsRowProps,
} from '../../../components/list/KeyWalletsRow';
import {AppDispatch} from '../../../utils/hooks';
import {toStringOrEmpty} from '../../../utils/text';
import {AccountRowProps} from '../../../components/list/AccountListRow';
import {
  AssetsByChainData,
  AssetsByChainListProps,
} from '../../../navigation/wallet/screens/AccountDetails';
import {logManager} from '../../../managers/LogManager';
import {areTestnetWalletsVisible, isTestnetWallet} from './testnet';
import {buildTokenWalletId, findByTokenWalletId} from './token-wallet-id';

export const mapAbbreviationAndName =
  (
    coin: string,
    chain: string,
    tokenAddress: string | undefined,
  ): Effect<{currencyAbbreviation: string; currencyName: string}> =>
  dispatch => {
    switch (coin) {
      case 'pax':
        return {
          currencyAbbreviation: 'usdp',
          currencyName: dispatch(GetName('usdp', chain, tokenAddress)),
        };
      case 'matic':
        return {
          currencyAbbreviation: 'pol',
          currencyName: dispatch(GetName('pol', chain, tokenAddress)),
        };
      default:
        return {
          currencyAbbreviation: coin,
          currencyName: dispatch(GetName(coin, chain, tokenAddress)),
        };
    }
  };

// Formatted wallet obj - this is merged with BWC client
export const buildWalletObj = (
  {
    walletId,
    chain,
    balance = {
      crypto: '0.00',
      cryptoLocked: '0.00',
      cryptoConfirmedLocked: '0.00',
      cryptoSpendable: '0.00',
      cryptoPending: '0.00',
      fiat: 0,
      fiatLastDay: 0,
      fiatLocked: 0,
      fiatConfirmedLocked: 0,
      fiatSpendable: 0,
      fiatPending: 0,
      sat: 0,
      satAvailable: 0,
      satLocked: 0,
      satConfirmedLocked: 0,
      satConfirmed: 0,
      satConfirmedAvailable: 0,
      satSpendable: 0,
      satPending: 0,
    },
    tokens,
    token,
    keyId,
    network,
    n,
    m,
    hideWallet = false,
    hideWalletByAccount = false,
    hideBalance = false,
    currencyAbbreviation,
    currencyName,
    img,
    walletName,
    pendingTxps = [],
    isHardwareWallet = false,
    hardwareData = {},
    singleAddress,
    receiveAddress,
    tssKeyId,
    tssMetadata,
  }: Credentials & {
    balance?: WalletBalance;
    tokens?: any;
    token?: {
      address: string;
      decimals: number;
      name: string;
      symbol: string;
    };
    hideWallet?: boolean; // ionic migration only
    hideWalletByAccount?: boolean;
    hideBalance?: boolean; // ionic migration only
    network: Network;
    currencyAbbreviation: string;
    currencyName: string;
    img: any;
    pendingTxps: TransactionProposal[];
    isHardwareWallet?: boolean;
    hardwareData?: {
      accountPath?: string;
    };
    singleAddress: boolean;
    receiveAddress?: string;
    tssKeyId?: string;
    tssMetadata?: {id: string; n: number; m: number; partyId: number};
  },
  tokenOptsByAddress?: {[key in string]: Token},
): WalletObj => {
  let updatedCurrencyAbbreviation = currencyAbbreviation;
  // Only for USDC.e
  const usdcToken = '0x2791bca1f2de4661ed88a30c99a7a9449aa84174';
  if (token?.address && token.address?.toLowerCase() === usdcToken) {
    const tokenAddressSuffix = addTokenChainSuffix(token.address, chain);
    updatedCurrencyAbbreviation =
      BitpaySupportedMaticTokens[tokenAddressSuffix].coin;
  }
  const _currencyAbbreviation = getCurrencyAbbreviation(
    updatedCurrencyAbbreviation,
    chain,
  );

  let foundToken;
  if (tokenOptsByAddress && token?.address) {
    foundToken = tokenOptsByAddress[addTokenChainSuffix(token.address, chain)];
  }

  const currencyImg = CurrencyListIcons[_currencyAbbreviation]
    ? CurrencyListIcons[_currencyAbbreviation]
    : foundToken && foundToken?.logoURI
    ? (foundToken?.logoURI as string)
    : img || '';

  return {
    id: walletId,
    currencyName,
    currencyAbbreviation: updatedCurrencyAbbreviation,
    tokenAddress: IsSVMChain(chain)
      ? token?.address
      : token?.address?.toLowerCase(),
    chain,
    chainName: BitpaySupportedCoins[chain].name,
    walletName,
    balance,
    tokens,
    network,
    keyId: keyId ? keyId : 'readonly',
    img: currencyImg,
    badgeImg: getBadgeImg(_currencyAbbreviation, chain),
    n,
    m,
    isScanning: false,
    hideWallet,
    hideWalletByAccount,
    hideBalance,
    pendingTxps,
    isHardwareWallet,
    hardwareData,
    singleAddress,
    receiveAddress,
    tssKeyId,
    tssMetadata,
  };
};

export const buildTssKeyObj = ({
  tssKey,
  wallets,
  keyName,
}: {
  tssKey: any;
  wallets: Wallet[];
  keyName?: string;
}): Key => {
  const cleanProperties = tssKey.toObj();
  delete cleanProperties.privateKeyShare;
  return {
    id: tssKey.id,
    wallets,
    properties: cleanProperties,
    methods: tssKey,
    totalBalance: 0,
    totalBalanceLastDay: 0,
    isPrivKeyEncrypted: tssKey.isPrivKeyEncrypted(),
    backupComplete: false,
    keyName:
      keyName || `TSS Key (${tssKey.metadata.m}-of-${tssKey.metadata.n})`,
    hideKeyBalance: false,
    isReadOnly: !tssKey,
  };
};

// Formatted key Obj
export const buildKeyObj = ({
  key,
  wallets,
  keyName,
  totalBalance = 0,
  totalBalanceLastDay = 0,
  backupComplete = false,
  hideKeyBalance = false,
  hardwareSource,
}: {
  key: KeyMethods | undefined;
  wallets: Wallet[];
  keyName?: string | undefined;
  totalBalance?: number;
  totalBalanceLastDay?: number;
  backupComplete?: boolean;
  hideKeyBalance?: boolean;
  hardwareSource?: SupportedHardwareSource;
}): Key => {
  return {
    id: key?.id
      ? key.id
      : hardwareSource
      ? `readonly/${hardwareSource}`
      : 'readonly',
    wallets,
    properties: key?.toObj(),
    methods: key,
    totalBalance,
    totalBalanceLastDay,
    isPrivKeyEncrypted: key?.isPrivKeyEncrypted(),
    backupComplete,
    keyName: keyName
      ? keyName
      : key?.id
      ? 'My Key'
      : hardwareSource
      ? `My ${hardwareSource.charAt(0).toUpperCase()}${hardwareSource.slice(1)}`
      : 'Read Only',
    hideKeyBalance,
    isReadOnly: !key,
    hardwareSource,
  };
};

export const buildMigrationKeyObj = ({
  key,
  wallets,
  totalBalance = 0,
  totalBalanceLastDay = 0,
  backupComplete,
  keyName = 'My Key',
}: {
  key: any;
  wallets: Wallet[];
  backupComplete: boolean;
  keyName: string | undefined;
  totalBalance?: number;
  totalBalanceLastDay?: number;
}): Key => {
  return {
    id: key.id,
    wallets,
    properties: key.methods.toObj(),
    methods: key.methods,
    totalBalance,
    totalBalanceLastDay,
    isPrivKeyEncrypted: checkPrivateKeyEncrypted(key),
    backupComplete,
    keyName,
    hideKeyBalance: false,
    isReadOnly: !key,
  };
};

export const formatCryptoAmount = (
  totalAmount: number,
  currencyAbbreviation: string,
): string => {
  return totalAmount
    ? BwcProvider.getInstance()
        .getUtils()
        .formatAmount(totalAmount, currencyAbbreviation)
    : '0';
};

export const toFiat =
  (
    totalAmount: number,
    fiatCode: string = 'USD',
    currencyAbbreviation: string,
    chain: string,
    rates: Rates = {},
    tokenAddress: string | undefined,
    customRate?: number,
  ): Effect<number> =>
  dispatch => {
    const precision = dispatch(
      GetPrecision(currencyAbbreviation, chain, tokenAddress),
    );

    if (customRate && precision) {
      return totalAmount * (1 / precision.unitToSatoshi) * customRate;
    }
    const ratesPerCurrency = getRateByCurrencyName(
      rates,
      currencyAbbreviation,
      chain,
      tokenAddress,
    );

    if (!ratesPerCurrency) {
      // Rate not found return 0
      return 0;
    }

    const rateObj = ratesPerCurrency.find(
      _currency => _currency.code === fiatCode,
    );
    const fiatRate = rateObj && !rateObj.rate ? 0 : rateObj?.rate;

    if (!fiatRate) {
      // Rate not found for fiat/currency pair
      return 0;
    }

    if (!precision) {
      // precision not found return 0
      logManager.debug(
        `[toFiat] precision not found for currency ${currencyAbbreviation}`,
      );
      return 0;
    } else {
    }

    return totalAmount * (1 / precision.unitToSatoshi) * fiatRate;
  };

export const findWalletById = (
  wallets: Wallet[] | WalletRowProps[],
  id: string,
  copayerId?: string,
): Wallet | WalletRowProps | undefined =>
  wallets.find(
    wallet =>
      wallet.id === id &&
      (!copayerId ||
        (wallet as WalletRowProps).copayerId === copayerId ||
        (wallet as Wallet).credentials?.copayerId === copayerId),
  );

export const findWalletByAddress = (
  address: string,
  chain: string,
  network: string,
  keys: {[key in string]: Key},
): Wallet | undefined => {
  let wallet: Wallet | undefined;
  for (let key of Object.values(keys)) {
    wallet = key.wallets.find(
      w =>
        isSameAddress(w.receiveAddress, address) &&
        w.chain === chain &&
        w.network === network,
    );
    if (wallet) {
      return wallet;
    }
  }
};

export const isCacheKeyStale = (
  timestamp: number | undefined,
  duration: number,
) => {
  if (!timestamp) {
    return true;
  }

  const TTL = duration * 1000;
  return Date.now() - timestamp > TTL;
};

// Checking only one algorithm should be enough
export const checkEncryptPassword = (key: Key, password: string) =>
  key?.methods?.checkPassword(password);

// Checking only one algorithm should be enough
export const checkPrivateKeyEncrypted = (key: Key): boolean =>
  key?.methods?.isPrivKeyEncrypted();

export const generateKeyExportCode = (
  key: Key,
  getKeyMnemonic?: string | undefined,
): string => {
  return `1|${getKeyMnemonic}|null|null|${
    key.properties!.mnemonicHasPassphrase
  }|null`;
};

export const isSegwit = (addressType: string): boolean => {
  if (!addressType) {
    return false;
  }

  return addressType === 'P2WPKH' || addressType === 'P2WSH';
};

export const isTaproot = (addressType: string): boolean => {
  if (!addressType) {
    return false;
  }

  return addressType === 'P2TR';
};

export const GetProtocolPrefixAddress =
  (
    currencyAbbreviation: string,
    network: string,
    address: string,
    chain: string,
  ): Effect<string> =>
  _dispatch => {
    if (currencyAbbreviation !== 'bch') {
      return address;
    }
    return GetProtocolPrefix(network, chain) + ':' + address;
  };

export const getRemainingWalletCount = (
  wallets?: Wallet[] | WalletRowProps[],
): undefined | number => {
  if (!wallets || wallets.length < WALLET_DISPLAY_LIMIT) {
    return;
  }
  return wallets.length - WALLET_DISPLAY_LIMIT;
};

const isKeyWalletsAccountRow = (
  row: KeyWalletsMergedAccountRow,
): row is KeyWalletsAccountRow => !('chain' in row);

const getMaxFiatBalanceWallet = (
  wallets: WalletRowProps[],
  defaultWallet?: WalletRowProps,
) => {
  return wallets.reduce(
    (max, wallet) =>
      (wallet.fiatBalance ?? 0) > (max?.fiatBalance ?? 0) ? wallet : max,
    defaultWallet,
  );
};

const getBalanceRepresentativeWallet = (
  row: KeyWalletsMergedAccountRow,
  rows: KeyWalletsMergedAccountRow[],
) => {
  if (isKeyWalletsAccountRow(row)) {
    return getMaxFiatBalanceWallet(row.wallets, row.wallets[0]);
  }

  return getMaxFiatBalanceWallet(
    rows.filter(
      (wallet): wallet is WalletRowProps =>
        !isKeyWalletsAccountRow(wallet) && wallet.chain === row.chain,
    ),
    row,
  );
};

export const buildKeyWalletRowsFromAccountList = (
  accountList: AccountRowProps[],
  defaultAltCurrencyIsoCode: string,
): Pick<KeyWalletsRowProps, 'accounts' | 'mergedUtxoAndEvmAccounts'> => {
  const mergedRows = accountList.flatMap<KeyWalletsMergedAccountRow>(
    account => {
      if (IsVMChain(account.chains[0])) {
        const assetsByChain = buildAssetsByChain(
          account,
          defaultAltCurrencyIsoCode,
        );
        return [{...account, assetsByChain}];
      }

      return account.wallets;
    },
  );

  const accounts = mergedRows.filter(isKeyWalletsAccountRow);
  const mergedUtxoAndEvmAccounts = [...mergedRows].sort((a, b) => {
    const balanceA =
      getBalanceRepresentativeWallet(a, mergedRows)?.fiatBalance ?? 0;
    const balanceB =
      getBalanceRepresentativeWallet(b, mergedRows)?.fiatBalance ?? 0;

    return balanceB - balanceA;
  });

  return {accounts, mergedUtxoAndEvmAccounts};
};

export const BuildKeysAndWalletsList = ({
  keys,
  network,
  payProOptions,
  defaultAltCurrencyIsoCode = 'USD',
  filterWalletsByBalance = true,
  rates,
  dispatch,
}: {
  keys: {[key in string]: Key};
  network?: Network;
  payProOptions?: PayProOptions;
  defaultAltCurrencyIsoCode?: string;
  filterWalletsByBalance?: boolean;
  rates: Rates;
  dispatch: AppDispatch;
}) => {
  const paymentOptions = payProOptions?.paymentOptions;
  const keysWallets = Object.keys(keys).map((keyId: string) => {
    const key = keys[keyId];
    const updatedKey = {
      ...key,
      wallets: keys[keyId].wallets,
    };
    const accountList = buildAccountList(
      updatedKey,
      defaultAltCurrencyIsoCode,
      rates,
      dispatch,
      {
        paymentOptions,
        filterWalletsByPaymentOptions: true,
        filterByHideWallet: true,
        filterWalletsByBalance,
        network,
      },
    );
    const {accounts, mergedUtxoAndEvmAccounts} =
      buildKeyWalletRowsFromAccountList(accountList, defaultAltCurrencyIsoCode);

    return {
      key: keyId,
      keyName: key.keyName || 'My Key',
      backupComplete: key.backupComplete,
      accounts,
      mergedUtxoAndEvmAccounts,
    };
  });
  return keysWallets;
};

export interface WalletsAndAccounts {
  keyWallets: KeyWalletsRowProps[];
}

export const BuildPayProWalletSelectorList =
  ({
    keys,
    network,
    payProOptions,
    defaultAltCurrencyIsoCode = 'USD',
    selectedAccountAddress,
  }: {
    keys: {[key in string]: Key};
    network?: Network;
    payProOptions?: PayProOptions;
    defaultAltCurrencyIsoCode?: string;
    selectedAccountAddress?: string;
  }): Effect<WalletsAndAccounts> =>
  (dispatch, getState) => {
    const {
      RATE: {rates},
    } = getState();
    const filteredKeys = selectedAccountAddress
      ? Object.fromEntries(
          Object.entries(keys).map(([keyId, key]) => [
            keyId,
            {
              ...key,
              wallets: key.wallets.filter(
                wallet => wallet.receiveAddress === selectedAccountAddress,
              ),
            },
          ]),
        )
      : keys;
    const keyWallets = BuildKeysAndWalletsList({
      keys: filteredKeys,
      network,
      payProOptions,
      defaultAltCurrencyIsoCode,
      rates,
      dispatch,
    });
    return {
      keyWallets: selectedAccountAddress
        ? keyWallets.filter(
            ({accounts, mergedUtxoAndEvmAccounts}) =>
              accounts.length > 0 || mergedUtxoAndEvmAccounts.length > 0,
          )
        : keyWallets,
    };
  };

// These 2 functions were taken from
// https://github.com/bitpay/bitcore-wallet-service/blob/master/lib/model/txproposal.js#L235
const getEstimatedSizeForSingleInput = (wallet: Wallet): number => {
  switch (wallet.credentials.addressType) {
    case 'P2PKH':
      return 147;
    default:
    case 'P2SH':
      return wallet.m * 72 + wallet.n * 36 + 44;
  }
};

export const GetEstimatedTxSize = (
  wallet: Wallet,
  nbOutputs?: number,
  nbInputs?: number,
): number => {
  // Note: found empirically based on all multisig P2SH inputs and within m & n allowed limits.
  nbOutputs = nbOutputs ? nbOutputs : 2; // Assume 2 outputs
  const safetyMargin = 0.02;
  const overhead = 4 + 4 + 9 + 9;
  const inputSize = getEstimatedSizeForSingleInput(wallet);
  const outputSize = 34;
  nbInputs = nbInputs ? nbInputs : 1; // Assume 1 input

  const size = overhead + inputSize * nbInputs + outputSize * nbOutputs;
  return parseInt((size * (1 + safetyMargin)).toFixed(0), 10);
};

export const isMatch = (key1: any, key2: Key) => {
  const properties = key2.properties;
  if (
    !key1 ||
    !properties ||
    key2.isReadOnly ||
    (key2.tssSession && key2.tssSession.status !== 'complete')
  ) {
    return false;
  }
  if (key1.metadata || properties.metadata) {
    const metadata = properties.metadata;
    const commonKeyChain = properties.keychain?.commonKeyChain;
    return (
      !!metadata?.id &&
      metadata.id === key1.metadata?.id &&
      Number.isInteger(metadata.partyId) &&
      metadata.partyId === key1.metadata?.partyId &&
      !!commonKeyChain &&
      commonKeyChain === key1.keychain?.commonKeyChain
    );
  }
  return (
    !!key1.fingerPrint &&
    key1.fingerPrint === properties.fingerPrint &&
    !key2.wallets.some(wallet => wallet.tssKeyId || wallet.pendingTssSession)
  );
};

export const getMatchedKey = (key: any, keys: Key[]) => {
  return keys.find(k => isMatch(key, k));
};

export const getKeyToReplace = (
  key: any,
  keys: {[keyId: string]: Key},
  keyId?: string | null,
) => {
  const keyToReplace = keyId ? keys[keyId] : undefined;
  return key && keyToReplace && isMatch(key, keyToReplace)
    ? keyToReplace
    : undefined;
};

export const getReadOnlyKey = (keys: Key[]) => {
  return keys.find(k => k.id === 'readonly');
};

export const getKeyForImport = (
  key: any,
  keys: Key[],
  keyToReplace?: Key,
  matchedKey?: Key,
) => {
  if (keyToReplace) {
    key.id = keyToReplace.id;
    return key;
  }
  if (matchedKey) {
    if (key && matchedKey.methods?.id !== matchedKey.id) {
      throw new Error(t('Could not update wallet'));
    }
    return matchedKey.methods;
  }
  if (
    key &&
    (typeof key.id !== 'string' ||
      !key.id ||
      key.id.includes('readonly') ||
      keys.some(k => k.id === key.id))
  ) {
    key.id = uuid.v4().toString();
  }
  return key;
};

export const findMatchedKeyAndUpdate = (
  wallets: Wallet[],
  key: any,
  keys: Key[],
  keyToReplace?: Key,
): {
  key: KeyMethods;
  wallets: Wallet[];
  localWallets: Wallet[];
  keyName?: string | undefined;
} => {
  const localKey = keyToReplace ?? getMatchedKey(key, keys);
  key = getKeyForImport(key, keys, keyToReplace, localKey);
  const localWallets = localKey?.wallets ?? [];
  const walletsToKeep = getWalletsToKeep(localWallets, wallets);
  walletsToKeep.wallets.forEach(wallet => {
    wallet.credentials.keyId = wallet.keyId = key.id;

    const walletToKeepName = isMatchedWallet(wallet, localWallets);
    wallet.credentials.walletName = walletToKeepName?.walletName
      ? walletToKeepName.walletName
      : wallet.credentials.walletName;
  });

  return {
    key,
    ...walletsToKeep,
    keyName: localKey?.keyName,
  };
};

export const isMatchedWallet = (
  newWallet: Pick<Wallet, 'credentials'>,
  wallets: Wallet[],
) => {
  return wallets.find(
    wallet =>
      wallet.credentials.walletId === newWallet.credentials.walletId &&
      wallet.credentials.copayerId === newWallet.credentials.copayerId,
  );
};

export const getWalletsToKeep = (
  localWallets: Wallet[],
  importedWallets: Wallet[],
) => {
  const walletIds = new Set<string>();
  const isNew = ({credentials: {walletId}}: Wallet) => {
    if (walletIds.has(walletId)) {
      return false;
    }
    walletIds.add(walletId);
    return true;
  };
  const wallets = importedWallets.filter(wallet => {
    const localWallet = localWallets.find(
      ({credentials}) => credentials.walletId === wallet.credentials.walletId,
    );
    return (
      (!localWallet ||
        localWallet.credentials.copayerId === wallet.credentials.copayerId) &&
      isNew(wallet)
    );
  });
  return {wallets, localWallets: localWallets.filter(isNew)};
};

export const getEVMAccountName = (
  wallet: Wallet,
  allKeys: {[key: string]: Key},
) => {
  if (!wallet?.keyId || !wallet?.receiveAddress) {
    return undefined;
  }
  const selectedKey = allKeys[wallet.keyId];
  if (!selectedKey?.evmAccountsInfo) {
    return undefined;
  }
  const evmAccountInfo = selectedKey.evmAccountsInfo[wallet.receiveAddress];
  return evmAccountInfo?.name;
};

export const findKeyByKeyId = (
  keyId: string,
  keys: {[key in string]: Key},
): Promise<Key> => {
  return new Promise(async (resolve, reject) => {
    try {
      await Promise.all(
        Object.values(keys).map(key => {
          if (key.id === keyId) {
            return resolve(key);
          }
        }),
      );
    } catch (err) {
      reject(err);
    }
  });
};

export const getAllWalletClients = (keys: {
  [key in string]: Key;
}): Promise<Wallet[]> => {
  return new Promise(async (resolve, reject) => {
    const walletClients: any[] = [];
    try {
      await Promise.all(
        Object.values(keys).map(key => {
          key.wallets
            .filter(
              wallet =>
                !wallet.credentials.token &&
                wallet.credentials.isComplete() &&
                !wallet.pendingTssSession,
            )
            .forEach(walletClient => {
              walletClients.push(walletClient);
            });
        }),
      );
      resolve(walletClients);
    } catch (err) {
      reject(err);
    }
  });
};

export const findWalletByIdHashed = (
  keys: {[key in string]: Key},
  walletIdHashed: string,
  tokenAddress: string | null | undefined,
  multisigContractAddress?: string,
): Promise<{wallet: Wallet | undefined; keyId: string | undefined}> => {
  let walletIdHash;
  return new Promise(resolve => {
    getAllWalletClients(keys).then(wallets => {
      const wallet = wallets.find(w => {
        if (multisigContractAddress && multisigContractAddress !== 'null') {
          const walletId = w.credentials.walletId;
          const lastHyphenPosition = walletId.lastIndexOf('-');
          const walletIdWithoutTokenAddress = walletId.substring(
            0,
            lastHyphenPosition,
          );
          const hash = crypto.createHash('sha256');
          hash.update(walletIdWithoutTokenAddress);
          walletIdHash = hash.digest('hex');
        } else {
          const hash = crypto.createHash('sha256');
          hash.update(w.credentials.walletId);
          walletIdHash = hash.digest('hex');
        }
        return walletIdHashed === walletIdHash;
      });

      if (wallet && tokenAddress && tokenAddress !== 'null') {
        const tokenWallet = findByTokenWalletId(
          keys[wallet.keyId]?.wallets,
          buildTokenWalletId(wallet.credentials.walletId, tokenAddress),
          (w: Wallet) => w.credentials.walletId,
        );
        return resolve({
          wallet: tokenWallet,
          keyId: tokenWallet ? wallet.keyId : undefined,
        });
      }

      return resolve({wallet, keyId: wallet?.keyId});
    });
  });
};

export const buildUIFormattedWallet: (
  wallet: Wallet,
  defaultAltCurrencyIsoCode: string,
  rates: Rates,
  dispatch: AppDispatch,
  currencyDisplay?: 'symbol',
  skipFiatCalculations?: boolean,
) => WalletRowProps = (
  wallet,
  defaultAltCurrencyIsoCode,
  rates,
  dispatch,
  currencyDisplay,
  skipFiatCalculations,
) => {
  const {
    id,
    img,
    badgeImg,
    currencyName,
    chainName,
    currencyAbbreviation,
    chain,
    tokenAddress,
    network,
    walletName,
    balance,
    credentials,
    keyId,
    isScanning,
    hideWallet,
    hideWalletByAccount,
    hideBalance,
    pendingTxps,
    receiveAddress,
    tssMetadata,
  } = wallet;

  const uiFormattedWallet = {
    id,
    keyId,
    img,
    badgeImg,
    currencyName,
    chainName,
    currencyAbbreviation: formatCurrencyAbbreviation(currencyAbbreviation),
    chain,
    walletName: walletName || credentials.walletName,
    cryptoBalance: balance.crypto,
    cryptoLockedBalance: balance.cryptoLocked,
    cryptoConfirmedLockedBalance: balance.cryptoConfirmedLocked,
    cryptoSpendableBalance: balance.cryptoSpendable,
    cryptoPendingBalance: balance.cryptoPending,
    network,
    isScanning,
    hideWallet,
    hideWalletByAccount,
    hideBalance,
    pendingTxps,
    multisig:
      credentials.n > 1
        ? `- Multisig ${credentials.m}/${credentials.n}`
        : undefined,
    threshold: tssMetadata
      ? `- Threshold ${tssMetadata.m}/${tssMetadata.n}`
      : undefined,
    isComplete: credentials.isComplete() && !wallet.pendingTssSession,
    receiveAddress,
    account: credentials.account,
  } as WalletRowProps;

  if (!skipFiatCalculations) {
    const fiatPerSat = dispatch(
      toFiat(
        1,
        defaultAltCurrencyIsoCode,
        currencyAbbreviation,
        chain,
        rates,
        tokenAddress,
      ),
    );
    const formattedFiatBalances = new Map<number, string>();
    const computeAndFormatFiatBalance = (satAmount: number) => {
      const fiatAmount = convertToFiat(
        satAmount * fiatPerSat,
        hideWallet,
        hideWalletByAccount,
        network,
      );
      let formatted = formattedFiatBalances.get(fiatAmount);
      if (formatted === undefined) {
        formatted = formatFiat({
          fiatAmount,
          defaultAltCurrencyIsoCode,
          currencyDisplay,
        });
        formattedFiatBalances.set(fiatAmount, formatted);
      }
      return {
        fiatAmount,
        formatted,
      };
    };

    const fiatBalanceData = computeAndFormatFiatBalance(balance.sat);
    const fiatLockedBalanceData = computeAndFormatFiatBalance(
      balance.satLocked,
    );
    const fiatConfirmedLockedBalanceData = computeAndFormatFiatBalance(
      balance.satConfirmedLocked,
    );
    const fiatSpendableBalanceData = computeAndFormatFiatBalance(
      balance.satSpendable,
    );
    const fiatPendingBalanceData = computeAndFormatFiatBalance(
      balance.satPending,
    );
    uiFormattedWallet.fiatBalance = fiatBalanceData.fiatAmount;
    uiFormattedWallet.fiatLockedBalance = fiatLockedBalanceData.fiatAmount;
    uiFormattedWallet.fiatConfirmedLockedBalance =
      fiatConfirmedLockedBalanceData.fiatAmount;
    uiFormattedWallet.fiatSpendableBalance =
      fiatSpendableBalanceData.fiatAmount;
    uiFormattedWallet.fiatPendingBalance = fiatPendingBalanceData.fiatAmount;

    uiFormattedWallet.fiatBalanceFormat = fiatBalanceData.formatted;
    uiFormattedWallet.fiatLockedBalanceFormat = fiatLockedBalanceData.formatted;
    uiFormattedWallet.fiatConfirmedLockedBalanceFormat =
      fiatConfirmedLockedBalanceData.formatted;
    uiFormattedWallet.fiatSpendableBalanceFormat =
      fiatSpendableBalanceData.formatted;
    uiFormattedWallet.fiatPendingBalanceFormat =
      fiatPendingBalanceData.formatted;
  }

  return uiFormattedWallet;
};

export const getWalletAccountVisibilityKey = (
  wallet: Wallet | undefined,
): string => {
  let accountKey = toStringOrEmpty(wallet?.receiveAddress);
  const isComplete =
    typeof wallet?.credentials?.isComplete === 'function'
      ? wallet.credentials.isComplete()
      : true;

  if (!accountKey && (!isComplete || wallet?.pendingTssSession)) {
    // Incomplete/pending wallets do not always have a receive address yet.
    accountKey = toStringOrEmpty(wallet?.credentials?.walletId);
  }

  return accountKey;
};

export const getWalletStableDeduplicationId = (
  wallet: Wallet | undefined,
): string | undefined => {
  const walletId = toStringOrEmpty(wallet?.id);
  if (walletId) {
    return walletId;
  }

  const credentialsWalletId = toStringOrEmpty(wallet?.credentials?.walletId);
  return credentialsWalletId || undefined;
};

const buildStableListRowId = (prefix: string, ...parts: unknown[]): string => {
  const encodedParts = parts.map(part => {
    const value = toStringOrEmpty(part);
    return `${value.length}:${value}`;
  });

  return `${prefix}_${encodedParts.join('|')}`;
};

export const isWalletVisibleForKey = (
  key: Key | undefined,
  wallet: Wallet | undefined,
): boolean => {
  if (!wallet || wallet.hideWallet || wallet.hideWalletByAccount) {
    return false;
  }

  if (!areTestnetWalletsVisible() && isTestnetWallet(wallet)) {
    return false;
  }

  const isComplete =
    typeof wallet?.credentials?.isComplete === 'function'
      ? wallet.credentials.isComplete()
      : true;

  if (isComplete && !wallet.pendingTssSession) {
    return true;
  }

  const accountKey = getWalletAccountVisibilityKey(wallet);
  if (accountKey && key?.evmAccountsInfo?.[accountKey]?.hideAccount) {
    return false;
  }

  return true;
};

export const buildAccountList = (
  key: Key,
  defaultAltCurrencyIsoCode: string,
  rates: Rates,
  dispatch: AppDispatch,
  opts?: {
    skipFiatCalculations?: boolean;
    filterByHideWallet?: boolean; // used for hidden wallets and also accounts
    filterWalletsByBalance?: boolean;
    filterWalletsByChain?: boolean;
    filterWalletsByPaymentOptions?: boolean;
    filterByWalletOptions?: boolean;
    filterByComplete?: boolean;
    filterByCurrencyAbbreviation?: boolean;
    paymentOptions?: PayProPaymentOption[] | undefined;
    network?: Network | undefined;
    chain?: string | undefined;
    currencyAbbreviation?: string | undefined;
    walletId?: string | undefined;
    searchInput?: string | undefined;
    filterByCustomWallets?: Wallet[] | undefined;
  },
) => {
  const accountMap: {[key: string]: Partial<AccountRowProps>} = {};

  const formattedBalanceCache = new Map<number, string>();
  const formatBalance = (fiatAmount: number) => {
    const cachedBalance = formattedBalanceCache.get(fiatAmount);
    if (cachedBalance !== undefined) {
      return cachedBalance;
    }
    const formattedBalance = formatFiat({
      fiatAmount,
      defaultAltCurrencyIsoCode,
      currencyDisplay: 'symbol',
    });
    formattedBalanceCache.set(fiatAmount, formattedBalance);
    return formattedBalance;
  };

  const seenWalletIds = new Set<string>();
  const wallets = (opts?.filterByCustomWallets || key?.wallets || []).filter(
    wallet => {
      const stableWalletId = getWalletStableDeduplicationId(wallet);
      if (!stableWalletId) {
        return true;
      }

      if (seenWalletIds.has(stableWalletId)) {
        return false;
      }

      seenWalletIds.add(stableWalletId);
      return true;
    },
  );

  wallets.forEach(wallet => {
    if (opts?.filterByHideWallet && !isWalletVisibleForKey(key, wallet)) {
      return;
    }

    // Settings screens list hidden wallets so they can be unhidden, but a
    // testnet wallet stays out of every list while testnet mode is off.
    if (!areTestnetWalletsVisible() && isTestnetWallet(wallet)) {
      return;
    }

    if (opts?.filterWalletsByBalance && wallet.balance.sat <= 0) {
      return;
    }

    if (opts?.filterWalletsByChain && opts?.chain !== wallet.chain) {
      return;
    }

    if (opts?.filterWalletsByPaymentOptions) {
      if (opts?.paymentOptions?.length) {
        const matchesPaymentOption = opts.paymentOptions.some(
          ({network: optionNetwork}) => {
            return wallet.network === optionNetwork;
          },
        );
        if (!matchesPaymentOption) {
          return;
        }
      } else if (opts?.network && opts?.network !== wallet.network) {
        return;
      }
    }

    if (opts?.filterByWalletOptions) {
      const {currencyAbbreviation, chain, walletId, network, searchInput} =
        opts;

      const matches = {
        currency:
          wallet.currencyAbbreviation.toLowerCase() ===
          currencyAbbreviation?.toLowerCase(),
        chain: wallet.chain.toLowerCase() === chain?.toLowerCase(),
        id: wallet.id !== walletId,
        network: wallet.network === network,
        name: searchInput
          ? wallet.credentials?.walletName
              ?.toLowerCase()
              ?.includes(searchInput.toLowerCase())
          : true,
        isComplete:
          wallet.credentials.isComplete() && !wallet.pendingTssSession,
      };

      const allMatch = Object.values(matches).every(Boolean);

      if (!allMatch) {
        return;
      }
    }

    if (opts?.filterByComplete) {
      if (!wallet.credentials.isComplete() && wallet.pendingTssSession) {
        return;
      }
    }

    if (opts?.filterByCurrencyAbbreviation) {
      if (
        wallet.currencyAbbreviation.toLowerCase() !==
        opts?.currencyAbbreviation?.toLowerCase()
      ) {
        return;
      }
    }
    const uiFormattedWallet = buildUIFormattedWallet(
      wallet,
      defaultAltCurrencyIsoCode,
      rates,
      dispatch,
      'symbol',
      opts?.skipFiatCalculations,
    ) as WalletRowProps;

    const {
      keyId,
      chain,
      credentials: {account},
      receiveAddress,
    } = wallet;
    const accountKey = getWalletAccountVisibilityKey(wallet);

    const isSVMChain = IsSVMChain(chain);
    const isTokensSupportedChain = IsVMChain(chain);
    const name = key.evmAccountsInfo?.[accountKey]?.name;
    const existingAccount = accountMap[accountKey];

    if (!existingAccount) {
      accountMap[accountKey] = {
        id: buildStableListRowId('account', key.id, accountKey),
        keyId,
        chains: [chain],
        accountName: isTokensSupportedChain
          ? name ||
            `${isSVMChain ? 'Solana Account' : 'EVM Account'}${
              Number(account) === 0 ? '' : ` (${account})`
            }`
          : uiFormattedWallet.walletName,
        wallets: [uiFormattedWallet],
        accountNumber: account,
        receiveAddress,
        isMultiNetworkSupported: IsVMChain(chain),
        fiatBalance: uiFormattedWallet.fiatBalance ?? 0,
        fiatLockedBalance: uiFormattedWallet.fiatLockedBalance ?? 0,
        fiatConfirmedLockedBalance:
          uiFormattedWallet.fiatConfirmedLockedBalance ?? 0,
        fiatSpendableBalance: uiFormattedWallet.fiatSpendableBalance ?? 0,
        fiatPendingBalance: uiFormattedWallet.fiatPendingBalance ?? 0,
      };
    } else {
      existingAccount.chains!.push(chain);
      existingAccount.chains = [...new Set(existingAccount.chains)];
      existingAccount.wallets!.push(uiFormattedWallet);
      existingAccount.fiatBalance! += uiFormattedWallet.fiatBalance ?? 0;
      existingAccount.fiatLockedBalance! +=
        uiFormattedWallet.fiatLockedBalance ?? 0;
      existingAccount.fiatConfirmedLockedBalance! +=
        uiFormattedWallet.fiatConfirmedLockedBalance ?? 0;
      existingAccount.fiatSpendableBalance! +=
        uiFormattedWallet.fiatSpendableBalance ?? 0;
      existingAccount.fiatPendingBalance! +=
        uiFormattedWallet.fiatPendingBalance ?? 0;
    }
  });

  if (!opts?.skipFiatCalculations) {
    Object.values(accountMap).forEach(account => {
      account.fiatBalanceFormat = formatBalance(account.fiatBalance!);
      account.fiatLockedBalanceFormat = formatBalance(
        account.fiatLockedBalance!,
      );
      account.fiatConfirmedLockedBalanceFormat = formatBalance(
        account.fiatConfirmedLockedBalance!,
      );
      account.fiatSpendableBalanceFormat = formatBalance(
        account.fiatSpendableBalance!,
      );
      account.fiatPendingBalanceFormat = formatBalance(
        account.fiatPendingBalance!,
      );
    });
  }

  const sortedAccountMap = Object.keys(accountMap).reduce((acc, accountKey) => {
    const account = {...accountMap[accountKey]};
    if (!account.wallets) {
      return acc;
    }
    account.wallets = account.wallets.sort((a, b) => {
      const isANonGasToken =
        !IsERCToken(a.currencyAbbreviation, a.chain) && IsVMChain(a.chain);
      const isBNonGasToken =
        !IsERCToken(b.currencyAbbreviation, b.chain) && IsVMChain(b.chain);

      if (isANonGasToken && !isBNonGasToken) {
        return -1;
      } else if (!isANonGasToken && isBNonGasToken) {
        return 1;
      } else {
        if (a.fiatBalance && b.fiatBalance) {
          return b.fiatBalance - a.fiatBalance;
        } else if (a.fiatBalance) {
          return -1;
        } else if (b.fiatBalance) {
          return 1;
        } else {
          return 0;
        }
      }
    });
    // @ts-ignore
    acc[accountKey] = account;
    return acc;
  }, {}) as {
    [key: string]: Partial<AccountRowProps>;
  };

  return Object.values(sortedAccountMap).sort(
    (a, b) => (b.fiatBalance ?? -Infinity) - (a.fiatBalance ?? -Infinity),
  ) as AccountRowProps[];
};

// needed for building SectionList format
const buildUIFormattedAssetsList = (
  assetsByChainMap: {[key: string]: Partial<AssetsByChainListProps>},
  accountItem: AccountRowProps,
  wallet: WalletRowProps,
  defaultAltCurrencyIsoCode: string,
  currencyDisplay?: 'symbol',
) => {
  let assetsByChain = assetsByChainMap[wallet.chain];
  if (assetsByChain) {
    let chainData = assetsByChain.data?.find(
      ({chain}) => chain === wallet.chain,
    );

    if (chainData) {
      chainData.fiatBalance += wallet.fiatBalance ?? 0;
      chainData.fiatLockedBalance += wallet.fiatLockedBalance ?? 0;
      chainData.fiatConfirmedLockedBalance +=
        wallet.fiatConfirmedLockedBalance ?? 0;
      chainData.fiatSpendableBalance += wallet.fiatSpendableBalance ?? 0;
      chainData.fiatPendingBalance += wallet.fiatPendingBalance ?? 0;
      chainData.chainAssetsList.push(wallet);

      chainData.fiatBalanceFormat = formatFiat({
        fiatAmount: chainData.fiatBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      });
      chainData.fiatLockedBalanceFormat = formatFiat({
        fiatAmount: chainData.fiatLockedBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      });
      chainData.fiatConfirmedLockedBalanceFormat = formatFiat({
        fiatAmount: chainData.fiatConfirmedLockedBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      });
      chainData.fiatSpendableBalanceFormat = formatFiat({
        fiatAmount: chainData.fiatSpendableBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      });
      chainData.fiatPendingBalanceFormat = formatFiat({
        fiatAmount: chainData.fiatPendingBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      });
    }
  } else {
    assetsByChainMap[wallet.chain] = {
      title: wallet.chain,
      chains: [wallet.chain], // useful only for chain selector
      data: [
        {
          id: buildStableListRowId(
            'chain',
            accountItem.keyId,
            accountItem.receiveAddress,
            wallet.chain,
          ),
          chain: wallet.chain,
          chainImg: wallet.badgeImg || wallet.img,
          chainName: wallet.chainName,
          accountAddress: wallet.receiveAddress!,
          fiatBalance: wallet.fiatBalance ?? 0,
          fiatLockedBalance: wallet.fiatLockedBalance ?? 0,
          fiatConfirmedLockedBalance: wallet.fiatConfirmedLockedBalance ?? 0,
          fiatSpendableBalance: wallet.fiatSpendableBalance ?? 0,
          fiatPendingBalance: wallet.fiatPendingBalance ?? 0,
          fiatBalanceFormat: formatFiat({
            fiatAmount: wallet.fiatBalance ?? 0,
            defaultAltCurrencyIsoCode,
            currencyDisplay,
          }),
          fiatLockedBalanceFormat: formatFiat({
            fiatAmount: wallet.fiatLockedBalance ?? 0,
            defaultAltCurrencyIsoCode,
            currencyDisplay,
          }),
          fiatConfirmedLockedBalanceFormat: formatFiat({
            fiatAmount: wallet.fiatConfirmedLockedBalance ?? 0,
            defaultAltCurrencyIsoCode,
            currencyDisplay,
          }),
          fiatSpendableBalanceFormat: formatFiat({
            fiatAmount: wallet.fiatSpendableBalance ?? 0,
            defaultAltCurrencyIsoCode,
            currencyDisplay,
          }),
          fiatPendingBalanceFormat: formatFiat({
            fiatAmount: wallet.fiatPendingBalance ?? 0,
            defaultAltCurrencyIsoCode,
            currencyDisplay,
          }),
          chainAssetsList: [wallet],
        },
      ],
    };
  }
};

export const buildAssetsByChainList = (
  accountItem: AccountRowProps,
  defaultAltCurrencyIso: string,
) => {
  const assetsByChainMap: {[key: string]: Partial<AssetsByChainListProps>} = {};

  accountItem?.wallets?.forEach(coin => {
    buildUIFormattedAssetsList(
      assetsByChainMap,
      accountItem,
      coin,
      defaultAltCurrencyIso,
      'symbol',
    );
  });

  return Object.values(assetsByChainMap).sort((a, b) => {
    if (a.data?.[0].fiatBalance && b.data?.[0].fiatBalance) {
      return b.data?.[0].fiatBalance - a.data?.[0].fiatBalance;
    } else if (a.data?.[0].fiatBalance) {
      return -1;
    } else if (b.data?.[0].fiatBalance) {
      return 1;
    } else {
      return 0;
    }
  });
};

const buildUIFormattedAssets = (
  assetsByChainList: {[key: string]: AssetsByChainData},
  accountItem: AccountRowProps,
  wallet: WalletRowProps,
  defaultAltCurrencyIsoCode: string,
  currencyDisplay?: 'symbol',
) => {
  let assetsByChain = assetsByChainList[wallet.chain];

  if (assetsByChain) {
    assetsByChain.fiatBalance += wallet.fiatBalance ?? 0;
    assetsByChain.fiatLockedBalance += wallet.fiatLockedBalance ?? 0;
    assetsByChain.fiatConfirmedLockedBalance +=
      wallet.fiatConfirmedLockedBalance ?? 0;
    assetsByChain.fiatSpendableBalance += wallet.fiatSpendableBalance ?? 0;
    assetsByChain.fiatPendingBalance += wallet.fiatPendingBalance ?? 0;
    assetsByChain.chainAssetsList.push(wallet);

    assetsByChain.fiatBalanceFormat = formatFiat({
      fiatAmount: assetsByChain.fiatBalance ?? 0,
      defaultAltCurrencyIsoCode,
      currencyDisplay,
    });
    assetsByChain.fiatLockedBalanceFormat = formatFiat({
      fiatAmount: assetsByChain.fiatLockedBalance ?? 0,
      defaultAltCurrencyIsoCode,
      currencyDisplay,
    });
    assetsByChain.fiatConfirmedLockedBalanceFormat = formatFiat({
      fiatAmount: assetsByChain.fiatConfirmedLockedBalance ?? 0,
      defaultAltCurrencyIsoCode,
      currencyDisplay,
    });
    assetsByChain.fiatSpendableBalanceFormat = formatFiat({
      fiatAmount: assetsByChain.fiatSpendableBalance ?? 0,
      defaultAltCurrencyIsoCode,
      currencyDisplay,
    });
    assetsByChain.fiatPendingBalanceFormat = formatFiat({
      fiatAmount: assetsByChain.fiatPendingBalance ?? 0,
      defaultAltCurrencyIsoCode,
      currencyDisplay,
    });
  } else {
    const newChainData: AssetsByChainData = {
      id: buildStableListRowId(
        'chain',
        accountItem.keyId,
        accountItem.receiveAddress,
        wallet.chain,
      ),
      chain: wallet.chain,
      chainImg: wallet.badgeImg || wallet.img,
      chainName: wallet.chainName,
      accountAddress: wallet.receiveAddress!,
      fiatBalance: wallet.fiatBalance ?? 0,
      fiatLockedBalance: wallet.fiatLockedBalance ?? 0,
      fiatConfirmedLockedBalance: wallet.fiatConfirmedLockedBalance ?? 0,
      fiatSpendableBalance: wallet.fiatSpendableBalance ?? 0,
      fiatPendingBalance: wallet.fiatPendingBalance ?? 0,
      fiatBalanceFormat: formatFiat({
        fiatAmount: wallet.fiatBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      }),
      fiatLockedBalanceFormat: formatFiat({
        fiatAmount: wallet.fiatLockedBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      }),
      fiatConfirmedLockedBalanceFormat: formatFiat({
        fiatAmount: wallet.fiatConfirmedLockedBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      }),
      fiatSpendableBalanceFormat: formatFiat({
        fiatAmount: wallet.fiatSpendableBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      }),
      fiatPendingBalanceFormat: formatFiat({
        fiatAmount: wallet.fiatPendingBalance ?? 0,
        defaultAltCurrencyIsoCode,
        currencyDisplay,
      }),
      chainAssetsList: [wallet],
    };

    assetsByChainList[wallet.chain] = newChainData;
  }
};

export const buildAssetsByChain = (
  accountItem: AccountRowProps,
  defaultAltCurrencyIso: string,
) => {
  const assetsByChainList: {[key: string]: AssetsByChainData} = {};

  accountItem?.wallets?.forEach(coin => {
    buildUIFormattedAssets(
      assetsByChainList,
      accountItem,
      coin,
      defaultAltCurrencyIso,
      'symbol',
    );
  });

  return Object.values(assetsByChainList);
};
