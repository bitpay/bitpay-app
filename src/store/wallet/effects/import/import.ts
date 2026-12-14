import {
  Key,
  KeyMethods,
  KeyOptions,
  KeyProperties,
  Wallet,
} from '../../wallet.models';
import {Effect} from '../../../index';
import {requireVaultActive} from '../../../vault-storage';
import {BwcProvider} from '../../../../lib/bwc';
import {merge} from '../../../../utils/object';
import {
  buildKeyObj,
  buildMigrationKeyObj,
  buildWalletObj,
  findKeyByKeyId,
  findMatchedKeyAndUpdate,
  getKeyForImport,
  getKeyToReplace,
  getMatchedKey,
  getReadOnlyKey,
  getWalletsToKeep,
  isMatchedWallet,
  mapAbbreviationAndName,
} from '../../utils/wallet';
import {getBaseWalletIdFromTokenWalletId} from '../../utils/token-wallet-id';
import {LogActions} from '../../../../store/log';
import {
  deleteKey,
  failedImport,
  setCustomizeNonce,
  setUseUnconfirmedFunds,
  setWalletTermsAccepted,
  successImport,
  updateCacheFeeLevel,
} from '../../wallet.actions';
import {
  BitpaySupportedEthereumTokenOptsByAddress,
  BitpaySupportedTokenOptsByAddress,
} from '../../../../constants/tokens';
import {Platform} from 'react-native';
import RNFS from 'react-native-fs';
import {
  biometricLockActive,
  currentPin,
  pinLockActive,
  setColorScheme,
  setDefaultAltCurrency,
  setHomeCarouselConfig,
  setKeyMigrationFailure,
  setMigrationMMKVStorageComplete,
  setOnboardingCompleted,
  showPortfolioValue,
  successGenerateAppIdentity,
} from '../../../app/app.actions';
import {createContact} from '../../../contact/contact.actions';
import {ContactRowProps} from '../../../../components/list/ContactRow';
import {Network} from '../../../../constants';
import {successPairingBitPayId} from '../../../bitpay-id/bitpay-id.actions';
import {AppIdentity} from '../../../app/app.models';
import {startUpdateAllKeyAndWalletStatus} from '../status/status';
import {startGetRates} from '../rates/rates';
import {hashPinLegacy} from '../../../../utils/pin';
import {navigationRef} from '../../../../Root';
import {
  CardConfigMap,
  GiftCard,
  LegacyGiftCard,
} from '../../../shop/shop.models';
import {ShopActions} from '../../../shop';
import {initialShopState} from '../../../shop/shop.reducer';
import {StackActions} from '@react-navigation/native';
import {BuyCryptoActions} from '../../../buy-crypto';
import {SwapCryptoActions} from '../../../swap-crypto';
import {
  checkNotificationsPermissions,
  setNotifications,
  subscribePushNotifications,
  subscribeEmailNotifications,
} from '../../../app/app.effects';
import {t} from 'i18next';
import {getBaseVMAccountCreationCoinsAndTokens} from '../../../../constants/currencies';
import {BASE_BWS_URL} from '../../../../constants/config';
import {
  createWalletsForAccounts,
  getEvmGasWallets,
} from '../../../../utils/helper-methods';
import {tokenManager} from '../../../../managers/TokenManager';
import {logManager} from '../../../../managers/LogManager';
import * as Sentry from '@sentry/react-native';
import {
  importProgressEvents,
  ongoingProcessManager,
} from '../../../../managers/OngoingProcessManager';
import {EventEmitter} from 'events';
import {decode} from 'cbor-x';

const arrayToBuffer = (arr: any): Buffer | null => {
  if (!arr) return null;
  if (Buffer.isBuffer(arr)) return arr;
  if (Array.isArray(arr)) return Buffer.from(arr);
  if (
    arr &&
    typeof arr === 'object' &&
    'data' in arr &&
    Array.isArray(arr.data)
  ) {
    return Buffer.from(arr.data);
  }
  return null;
};

export const hasEncryptedSecrets = (keyData: any): boolean =>
  [
    keyData.xPrivKeyEncrypted,
    keyData.xPrivKeyEDDSAEncrypted,
    keyData.mnemonicEncrypted,
    keyData.keychain?.privateKeyShareEncrypted,
    keyData.keychain?.reducedPrivateKeyShareEncrypted,
  ].some(Boolean);

const getKeyshareCommonKeyChain = (privateKeyShare: Buffer): string | null => {
  try {
    const share = decode(privateKeyShare);
    return share?.public_key && share?.root_chain_code
      ? Buffer.from(share.public_key).toString('hex') +
          Buffer.from(share.root_chain_code).toString('hex')
      : null;
  } catch {
    return null;
  }
};

export const hasUsableKeyshare = (keyData: any): boolean => {
  const {keychain, metadata} = keyData ?? {};
  const privateKeyShare = arrayToBuffer(keychain?.privateKeyShare);
  return (
    !!privateKeyShare?.length &&
    /^[0-9a-f]{130}$/i.test(keychain.commonKeyChain) &&
    getKeyshareCommonKeyChain(privateKeyShare) ===
      keychain.commonKeyChain.toLowerCase() &&
    Number.isInteger(metadata?.partyId) &&
    metadata.partyId >= 0 &&
    metadata.partyId < metadata.n &&
    !hasEncryptedSecrets(keyData)
  );
};

const getMissingVmAccounts = (
  wallets: Wallet[],
  accountsArray: number[],
  expectedChainCoins: Array<{chain: string; currencyAbbreviation: string}>,
) => {
  const existing = new Set(
    wallets.map(wallet => {
      const account = wallet.credentials.account || 0;
      const chain = wallet.credentials.chain;
      const coin = wallet.credentials.coin;
      return `${account}:${chain}:${coin}`;
    }),
  );

  return accountsArray.filter(account => {
    return expectedChainCoins.some(({chain, currencyAbbreviation}) => {
      return !existing.has(`${account}:${chain}:${currencyAbbreviation}`);
    });
  });
};

const BWC = BwcProvider.getInstance();

const cordovaStoragePath =
  Platform.OS === 'ios'
    ? RNFS.LibraryDirectoryPath + '/NoCloud/'
    : RNFS.DocumentDirectoryPath + '/';

export const normalizeMnemonic = (words?: string): string | undefined => {
  if (!words || !words.indexOf) {
    return words;
  }

  // \u3000: A space of non-variable width: used in Chinese, Japanese, Korean
  const isJA = words.indexOf('\u3000') > -1;
  const wordList = words
    .trim()
    .toLowerCase()
    .split(/[\u3000\s]+/);

  return wordList.join(isJA ? '\u3000' : ' ');
};

// Transfer is committed before Redux starts. This legacy UI gate cannot copy
// rows, touch the old instance, or restart the application anymore.
export const startMigrationMMKVStorage =
  (): Effect<Promise<void>> => async dispatch => {
    requireVaultActive();
    dispatch(setMigrationMMKVStorageComplete());
  };

export const startMigration =
  (): Effect<Promise<void>> =>
  async (dispatch, getState): Promise<void> => {
    return new Promise(async resolve => {
      logManager.info('[startMigration] - starting...');
      const goToNewUserOnboarding = () => {
        navigationRef.dispatch(StackActions.replace('OnboardingStart'));
      };

      // keys and wallets
      try {
        logManager.info('[startMigration] - keys and wallets');
        // cordova directory not found
        if (!(await RNFS.exists(cordovaStoragePath))) {
          logManager.info('Directory not found -> new user onboarding');
          goToNewUserOnboarding();
          return resolve();
        }
        logManager.info('[startMigration] - directory found');

        const files = (await RNFS.readDir(cordovaStoragePath)) as {
          name: string;
        }[];

        // key file does not exist
        if (!files.find(file => file.name === 'keys')) {
          logManager.info('Key file not found -> new user onboarding');
          goToNewUserOnboarding();
          return resolve();
        }
        logManager.info('[startMigration] - key file found');

        const keys = JSON.parse(
          await RNFS.readFile(cordovaStoragePath + 'keys', 'utf8'),
        ) as KeyProperties[];

        const profile = JSON.parse(
          await RNFS.readFile(cordovaStoragePath + 'profile', 'utf8'),
        ) as {
          credentials: Wallet[];
        };

        // no keys
        if (!keys.length) {
          logManager.info('No keys -> new user onboarding');
          goToNewUserOnboarding();
          return resolve();
        }

        logManager.info('[startMigration] - has keys');

        for (const key of keys) {
          const wallets = profile.credentials.filter(
            credentials => credentials.keyId === key.id,
          );
          let keyName: string | undefined;
          let backupComplete: string | undefined;
          try {
            keyName = (await RNFS.readFile(
              cordovaStoragePath + `Key-${key.id}`,
              'utf8',
            )) as string;
          } catch (e: unknown) {
            // not found. Continue anyway
            let errorStr;
            if (e instanceof Error) {
              errorStr = e.message;
            } else {
              errorStr = JSON.stringify(e);
            }
            logManager.info(
              '[startMigration] - not found. Continue anyway... ' + errorStr,
            );
          }

          logManager.info('[startMigration] - backup complete');
          try {
            backupComplete = (await RNFS.readFile(
              cordovaStoragePath + `walletGroupBackup-${key.id}`,
              'utf8',
            )) as string;
          } catch (e: unknown) {
            // not found. Continue anyway
            let errorStr;
            if (e instanceof Error) {
              errorStr = e.message;
            } else {
              errorStr = JSON.stringify(e);
            }
            logManager.info(
              '[startMigration] - not found. Continue anyway... ' + errorStr,
            );
          }
          const keyConfig = {
            backupComplete: !!backupComplete,
            keyName,
          };
          await dispatch(migrateKeyAndWallets({key, wallets, keyConfig}));
          dispatch(setHomeCarouselConfig({id: key.id, show: true}));
          logManager.info('[startMigration] - success key migration');
        }

        // update store with token rates from coin gecko and update balances
        await dispatch(startGetRates({force: true}));
        await dispatch(
          startUpdateAllKeyAndWalletStatus({
            context: 'startMigration',
            force: true,
          }),
        );
        logManager.info(
          '[startMigration] - success migration keys and wallets',
        );
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate keys: ' + errorStr);
        // flag for showing error modal
        dispatch(setKeyMigrationFailure());
      }

      // config
      let emailNotificationsConfig: {email: string} = {email: ''};
      try {
        logManager.info('[startMigration] - Migrating config settings');
        const config = JSON.parse(
          await RNFS.readFile(cordovaStoragePath + 'config', 'utf8'),
        );

        const {
          emailNotifications,
          pushNotifications,
          totalBalance,
          feeLevels,
          theme,
          lock,
          wallet,
        } = config || {};

        emailNotificationsConfig = emailNotifications;

        // push notifications
        const systemEnabled = await checkNotificationsPermissions();
        if (systemEnabled) {
          if (pushNotifications?.enabled) {
            dispatch(setNotifications(true));
          }
        }

        // lock
        if (lock) {
          const {method, value} = lock;
          if (method === 'pin') {
            dispatch(currentPin(hashPinLegacy(value.split(''))));
            dispatch(pinLockActive(true));
          } else if (method === 'fingerprint') {
            dispatch(biometricLockActive(true));
          }
        }

        // settings
        if (wallet) {
          const {
            showCustomizeNonce,
            spendUnconfirmed,
            settings: {alternativeIsoCode: isoCode, alternativeName: name},
          } = wallet;
          dispatch(setDefaultAltCurrency({isoCode, name}));
          dispatch(setCustomizeNonce(showCustomizeNonce));
          dispatch(setUseUnconfirmedFunds(spendUnconfirmed));
        }
        // portfolio balance hide/show
        if (totalBalance) {
          dispatch(showPortfolioValue(totalBalance.show));
        }

        // fee level policy
        if (feeLevels) {
          Object.keys(feeLevels).forEach(currency => {
            dispatch(
              updateCacheFeeLevel({
                currency: currency as 'btc' | 'eth',
                feeLevel: feeLevels[currency],
              }),
            );
          });
        }

        // theme
        if (theme) {
          dispatch(
            setColorScheme(
              theme.system
                ? 'unspecified'
                : theme.name === 'light'
                ? 'light'
                : 'dark',
            ),
          );
        }

        logManager.info('Successfully migrated config settings');
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate config settings: ' + errorStr);
      }

      // buy crypto
      // simplex
      try {
        logManager.info('[startMigration] - Migrating simplex');
        const buyCryptoSimplexData = JSON.parse(
          await RNFS.readFile(
            cordovaStoragePath + 'simplex-production',
            'utf8',
          ).catch(_ => '{}'),
        ) as any;
        Object.values(buyCryptoSimplexData).forEach(
          (simplexPaymentData: any) => {
            simplexPaymentData.env = 'prod';
            delete simplexPaymentData.error;
            dispatch(
              BuyCryptoActions.successPaymentRequestSimplex({
                simplexPaymentData,
              }),
            );
          },
        );
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate simplex: ' + errorStr);
      }

      // wyre
      try {
        logManager.info('[startMigration] - Migrating wyre');
        const buyCryptoWyreData = JSON.parse(
          await RNFS.readFile(
            cordovaStoragePath + 'wyre-production',
            'utf8',
          ).catch(_ => '{}'),
        ) as any;
        Object.values(buyCryptoWyreData).forEach((wyrePaymentData: any) => {
          wyrePaymentData.env = 'prod';
          delete wyrePaymentData.error;
          dispatch(
            BuyCryptoActions.successPaymentRequestWyre({
              wyrePaymentData,
            }),
          );
        });
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate wyre: ' + errorStr);
      }

      // swap crypto
      // changelly
      try {
        logManager.info('[startMigration] - Migrating changelly');
        const swapCryptoChangellyData = JSON.parse(
          await RNFS.readFile(
            cordovaStoragePath + 'changelly-production',
            'utf8',
          ).catch(_ => '{}'),
        ) as any;
        Object.values(swapCryptoChangellyData).forEach(
          (changellyTxData: any) => {
            changellyTxData.env = 'prod';
            delete changellyTxData.error;
            dispatch(
              SwapCryptoActions.successTxChangelly({
                changellyTxData,
              }),
            );
          },
        );
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate changelly: ' + errorStr);
      }

      // gift cards
      try {
        logManager.info('[startMigration] - Migrating gift cards');
        const supportedCardMap = JSON.parse(
          await RNFS.readFile(
            cordovaStoragePath + 'giftCardConfigCache',
            'utf8',
          ).catch(_ => '{}'),
        ) as CardConfigMap;
        dispatch(
          ShopActions.successFetchCatalog({
            availableCardMap: supportedCardMap || {},
            categoriesAndCurations: initialShopState.categoriesAndCurations,
            integrations: initialShopState.integrations,
          }),
        );
        const supportedCardNames = Object.keys(supportedCardMap);
        const getStorageKey = (cardName: string) => {
          switch (cardName) {
            case 'Amazon.com':
              return 'amazonGiftCards-livenet';
            case 'Amazon.co.jp':
              return 'amazonGiftCards-livenet-japan';
            case 'Mercado Livre':
              return 'MercadoLibreGiftCards-livenet';
            default:
              return `giftCards-${cardName}-livenet`;
          }
        };
        const purchasedCardPromises = supportedCardNames.map(cardName =>
          RNFS.readFile(
            cordovaStoragePath + getStorageKey(cardName),
            'utf8',
          ).catch(_ => '{}'),
        );
        const purchasedCardResponses = await Promise.all(purchasedCardPromises);
        const purchasedCards = purchasedCardResponses
          .map(res => {
            try {
              return JSON.parse(res);
            } catch {}
            return {};
          })
          .map((giftCardMap: {[invoiceId: string]: LegacyGiftCard}) => {
            const legacyGiftCards = Object.values(giftCardMap);
            const migratedGiftCards = legacyGiftCards.map(legacyGiftCard => ({
              ...legacyGiftCard,
              clientId: legacyGiftCard.uuid,
            }));
            return migratedGiftCards as GiftCard[];
          })
          .filter(brand => brand.length);
        const allGiftCards = purchasedCards
          .flat()
          .filter(
            giftCard =>
              supportedCardNames.includes(giftCard.name) &&
              giftCard.status !== 'UNREDEEMED',
          );
        const numActiveGiftCards = allGiftCards.filter(
          giftCard => !giftCard.archived,
        ).length;
        const giftCards = allGiftCards.map(giftCard => ({
          ...giftCard,
          archived: numActiveGiftCards > 3 ? true : giftCard.archived,
        }));
        const {APP} = getState();
        dispatch(
          ShopActions.setPurchasedGiftCards({giftCards, network: APP.network}),
        );

        const giftCardEmail = await RNFS.readFile(
          cordovaStoragePath + 'amazonUserInfo',
          'utf8',
        )
          .then(
            (emailObjectString: string) => JSON.parse(emailObjectString).email,
          )
          .catch(_ => '');
        const email = giftCardEmail || emailNotificationsConfig?.email;
        dispatch(ShopActions.updatedEmailAddress({email}));

        const phoneCountryInfoPromise = async () => {
          try {
            return JSON.parse(
              await RNFS.readFile(
                cordovaStoragePath + 'phoneCountryInfo',
                'utf8',
              ),
            );
          } catch {}
        };

        const [phone, phoneCountryInfo] = await Promise.all([
          RNFS.readFile(cordovaStoragePath + 'phone', 'utf8'),
          phoneCountryInfoPromise(),
        ]);
        if (phone && phoneCountryInfo) {
          dispatch(ShopActions.updatedPhone({phone, phoneCountryInfo}));
        }
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate gift cards: ' + errorStr);
      }

      // address book
      try {
        logManager.info('[startMigration] - Migrating address book');
        const addressBook = JSON.parse(
          await RNFS.readFile(
            cordovaStoragePath + 'addressbook-v2-livenet',
            'utf8',
          ),
        ) as {[key in string]: ContactRowProps};
        Object.values(addressBook).forEach((contact: ContactRowProps) => {
          dispatch(createContact(contact));
        });
        logManager.info('Successfully migrated address book');
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate address book: ' + errorStr);
      }

      // app identity
      try {
        logManager.info('[startMigration] - Migrating app identity');
        const identity = JSON.parse(
          await RNFS.readFile(
            cordovaStoragePath + 'appIdentity-livenet',
            'utf8',
          ),
        ) as AppIdentity;
        logManager.info('Successfully migrated app identity');
        dispatch(successGenerateAppIdentity(Network.mainnet, identity));
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate app identity: ' + errorStr);
      }

      // bitpay id
      try {
        logManager.info('[startMigration] - Migrating bitpay id');
        const token = await RNFS.readFile(
          cordovaStoragePath + 'bitpayIdToken-livenet',
          'utf8',
        );
        logManager.info('Successfully migrated bitpay id');
        await dispatch(successPairingBitPayId(Network.mainnet, token));
      } catch (err: unknown) {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.info('Failed to migrate bitpay id: ' + errorStr);
      }

      dispatch(setOnboardingCompleted());
      dispatch(setWalletTermsAccepted());

      logManager.info('success [startMigration]');
      resolve();
    });
  };

export const startAddEDDSAKey =
  (): Effect<Promise<void>> =>
  async (dispatch, getState): Promise<void> => {
    dispatch(
      LogActions.persistLog(
        LogActions.info('[startAddEDDSAKey] - Starting migration...'),
      ),
    );
    const {keys} = getState().WALLET;
    if (!keys || Object.keys(keys).length === 0) {
      dispatch(
        LogActions.persistLog(
          LogActions.info('[startAddEDDSAKey] - No keys to migrate.'),
        ),
      );
      return;
    }
    for (const key of Object.values(keys) as Key[]) {
      try {
        if (key.methods) {
          if (key.methods.isPrivKeyEncrypted()) {
            dispatch(
              LogActions.persistLog(
                LogActions.info(
                  `[startAddEDDSAKey] - Key ${key.id} is encrypted, skipping (lazy migration will handle it).`,
                ),
              ),
            );
            continue;
          }
          key.methods.addKeyByAlgorithm('EDDSA');
          key.properties = key.methods!.toObj();
          dispatch(
            successImport({
              key,
            }),
          );
          dispatch(
            LogActions.persistLog(
              LogActions.info(`[migrateEDDSAKey] - Migrated key ${key.id}`),
            ),
          );
        }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        dispatch(
          LogActions.persistLog(
            LogActions.error(
              `[startAddEDDSAKey] - Error migrating key ${key.id}: ${errMsg}`,
            ),
          ),
        );
        Sentry.captureException(err, {level: 'error'});
      }
    }
    dispatch(
      LogActions.persistLog(
        LogActions.info('[startAddEDDSAKey] - Migration completed.'),
      ),
    );
  };

export const migrateKeyAndWallets =
  (migrationData: {
    key: KeyProperties;
    wallets: any[];
    keyConfig: {
      backupComplete: boolean;
      keyName: string | undefined;
    };
  }): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    return new Promise(async (resolve, reject) => {
      try {
        logManager.info('starting [migrateKeyAndWallets]');
        const state = getState();
        const {backupComplete, keyName} = migrationData.keyConfig;
        const {tokenOptionsByAddress} = tokenManager.getTokenOptions();

        const tokenOptsByAddress = {
          ...BitpaySupportedEthereumTokenOptsByAddress,
          ...tokenOptionsByAddress,
          ...state.WALLET.customTokenOptionsByAddress,
        };
        const keyObj = merge(migrationData.key, {
          methods: BWC.createKey({
            seedType: 'object',
            seedData: migrationData.key,
          }),
        });

        let wallets = [];
        logManager.info('[migrateKeyAndWallets] - wallets migration');
        for (const wallet of migrationData.wallets) {
          const walletObj = await BWC.getClient(JSON.stringify(wallet));
          let hideBalance: boolean | undefined;
          let hideWallet: boolean | undefined;
          try {
            const id = walletObj.credentials.walletId;
            hideBalance =
              (await RNFS.readFile(
                cordovaStoragePath + `hideBalance-${id}`,
                'utf8',
              )) === 'true';
            hideWallet =
              (await RNFS.readFile(
                cordovaStoragePath + `hideWallet-${id}`,
                'utf8',
              )) === 'true';
          } catch {
            // not found. Continue anyway
          }

          const {currencyAbbreviation, currencyName} = dispatch(
            mapAbbreviationAndName(
              walletObj.credentials.coin,
              walletObj.credentials.chain,
              walletObj.credentials.token?.address,
            ),
          );

          wallets.push(
            merge(
              walletObj,
              buildWalletObj(
                {
                  ...walletObj.credentials,
                  hideBalance,
                  hideWallet,
                  currencyAbbreviation,
                  currencyName,
                },
                tokenOptsByAddress,
              ),
            ),
          );
          logManager.info('[migrateKeyAndWallets] - success wallet migration');
        }

        const tokens: Wallet[] = wallets.filter(
          (wallet: Wallet) => !!wallet.credentials.token,
        );

        if (tokens && !!tokens.length) {
          logManager.info('starting [linkTokenToWallet]');
          wallets = linkTokenToWallet(tokens, wallets);
          logManager.info('success [linkTokenToWallet]');
        }

        const key = buildMigrationKeyObj({
          key: keyObj,
          wallets,
          backupComplete,
          keyName,
        });

        dispatch(
          successImport({
            key,
          }),
        );
        logManager.info('success [migrateKeyAndWallets]');
        resolve();
      } catch (e) {
        let errorStr;
        if (e instanceof Error) {
          errorStr = e.message;
        } else {
          errorStr = JSON.stringify(e);
        }
        dispatch(failedImport());
        logManager.error(`failed [migrateKeyAndWallets]: ${errorStr}`);
        reject(e);
      }
    });
  };

export const findExistingRecoveryKey =
  (words: string, passphrase?: string): Effect<Key | undefined> =>
  (_dispatch, getState) => {
    const keys = Object.values(getState().WALLET.keys).filter(
      key =>
        !!key.properties?.fingerPrint &&
        !key.isReadOnly &&
        !key.tssSession &&
        !key.wallets.some(
          wallet => wallet.tssKeyId || wallet.pendingTssSession,
        ),
    );
    if (!keys.length) {
      return;
    }
    try {
      const key = BWC.createKey({
        seedType: 'mnemonic',
        seedData: normalizeMnemonic(words),
        passphrase,
      });
      return getMatchedKey(key, keys);
    } catch {
      return;
    }
  };

export const startImportMnemonic =
  (
    importData: {words?: string; xPrivKey?: string},
    opts: Partial<KeyOptions>,
  ): Effect =>
  async (dispatch, getState): Promise<Key> => {
    return new Promise(async (resolve, reject) => {
      try {
        const {
          WALLET,
          APP: {
            notificationsAccepted,
            emailNotifications,
            brazeEid,
            defaultLanguage,
          },
        } = getState();
        const {tokenOptionsByAddress} = tokenManager.getTokenOptions();

        const tokenOptsByAddress = {
          ...BitpaySupportedTokenOptsByAddress,
          ...tokenOptionsByAddress,
          ...WALLET.customTokenOptionsByAddress,
        };
        const {words, xPrivKey} = importData;

        opts.words = normalizeMnemonic(words);
        opts.xPrivKey = xPrivKey;

        const data = await serverAssistedImport(opts);

        // we need to ensure that each evm/svm account has all supported wallets attached.
        const vmWallets = getEvmGasWallets(data.wallets);
        const accountsArray = [
          ...new Set(vmWallets.map(wallet => wallet.credentials.account)),
        ];

        const expectedVmWallets = getBaseVMAccountCreationCoinsAndTokens();

        const missingAccounts = getMissingVmAccounts(
          data.wallets,
          accountsArray,
          expectedVmWallets,
        );

        if (
          missingAccounts.length > 0 &&
          opts.keyId &&
          !getKeyToReplace(data.key, getState().WALLET.keys, opts.keyId)
        ) {
          throw new Error(t('Incorrect recovery phrase'));
        }

        const _wallets =
          missingAccounts.length > 0
            ? await createWalletsForAccounts(
                dispatch,
                accountsArray,
                data.key as KeyMethods,
                getBaseVMAccountCreationCoinsAndTokens(),
                data.wallets,
              )
            : [];

        if (_wallets.length > 0) {
          data.wallets.push(..._wallets);
        }

        const {keys} = getState().WALLET;
        const keyToReplace = getKeyToReplace(data.key, keys, opts.keyId);
        if (opts.keyId && !keyToReplace) {
          throw new Error(t('Incorrect recovery phrase'));
        }
        const {
          key: _key,
          wallets,
          localWallets,
          keyName,
        } = findMatchedKeyAndUpdate(
          data.wallets,
          data.key,
          Object.values(keys),
          keyToReplace,
        );

        const resultWallets = wallets.map(wallet => {
          const {currencyAbbreviation, currencyName} = dispatch(
            mapAbbreviationAndName(
              wallet.credentials.coin,
              wallet.credentials.chain,
              wallet.credentials.token?.address,
            ),
          );
          return merge(
            wallet,
            buildWalletObj(
              {...wallet.credentials, currencyAbbreviation, currencyName},
              tokenOptsByAddress,
            ),
          );
        });
        const key = {
          ...buildKeyObj({
            key: _key,
            keyName,
            wallets: [...resultWallets, ...localWallets],
            backupComplete: true,
          }),
          cloudBackupTimestamp: keys[_key.id]?.cloudBackupTimestamp,
        };

        if (keyToReplace) {
          dispatch(deleteKey({keyId: keyToReplace.id}));
        }
        dispatch(
          successImport({
            key,
          }),
        );
        setTimeout(() => {
          resultWallets.forEach(wallet => {
            // subscribe new wallet to push notifications
            if (notificationsAccepted) {
              dispatch(subscribePushNotifications(wallet, brazeEid!));
            }
            // subscribe new wallet to email notifications
            if (
              emailNotifications &&
              emailNotifications.accepted &&
              emailNotifications.email
            ) {
              const prefs = {
                email: emailNotifications.email,
                language: defaultLanguage,
                unit: 'btc', // deprecated
              };
              dispatch(subscribeEmailNotifications(wallet, prefs));
            }
          });
        }, 0);
        resolve(key);
      } catch (e) {
        dispatch(failedImport());
        reject(e);
      }
    });
  };

export const startImportFile =
  (decryptBackupText: string, opts: Partial<KeyOptions>): Effect =>
  async (dispatch, getState): Promise<Key> => {
    return new Promise(async (resolve, reject) => {
      try {
        const {
          WALLET,
          APP: {
            notificationsAccepted,
            emailNotifications,
            brazeEid,
            defaultLanguage,
          },
        } = getState();
        const {tokenOptionsByAddress} = tokenManager.getTokenOptions();

        const tokenOptsByAddress = {
          ...BitpaySupportedTokenOptsByAddress,
          ...tokenOptionsByAddress,
          ...WALLET.customTokenOptionsByAddress,
        };
        let {key: _key, wallet} = await createKeyAndCredentialsWithFile(
          decryptBackupText,
          opts,
        );

        const {keys} = getState().WALLET;
        const keyToReplace = getKeyToReplace(_key, keys, opts.keyId);
        if (
          opts.keyId &&
          (!keyToReplace ||
            _key.isPrivKeyEncrypted() ||
            _key.isPrivKeyEncrypted('EDDSA'))
        ) {
          throw new Error(t('Could not update wallet'));
        }
        const localKeys = Object.values(keys);
        const matchedKey = keyToReplace
          ? undefined
          : _key
          ? getMatchedKey(_key, localKeys)
          : getReadOnlyKey(localKeys);
        const localKey = keyToReplace ?? matchedKey;

        if (matchedKey && isMatchedWallet(wallet, matchedKey.wallets)) {
          throw new Error(t('The wallet is already in the app.'));
        }
        const {wallets: importedWallets, localWallets} = getWalletsToKeep(
          localKey?.wallets ?? [],
          [wallet],
        );
        if (!importedWallets.length) {
          throw new Error(t('Copayer data mismatch'));
        }
        _key = getKeyForImport(_key, localKeys, keyToReplace, matchedKey);
        if (_key) {
          wallet.credentials.keyId = wallet.keyId = _key.id;
        }

        if (notificationsAccepted) {
          dispatch(subscribePushNotifications(wallet, brazeEid!));
        }
        if (
          emailNotifications &&
          emailNotifications.accepted &&
          emailNotifications.email
        ) {
          const prefs = {
            email: emailNotifications.email,
            language: defaultLanguage,
            unit: 'btc', // deprecated
          };
          dispatch(subscribeEmailNotifications(wallet, prefs));
        }
        const {currencyAbbreviation, currencyName} = dispatch(
          mapAbbreviationAndName(
            wallet.credentials.coin,
            wallet.credentials.chain,
            wallet.credentials.token?.address,
          ),
        );
        const key = {
          ...buildKeyObj({
            key: _key,
            keyName: localKey?.keyName,
            wallets: [
              merge(
                wallet,
                buildWalletObj(
                  {...wallet.credentials, currencyAbbreviation, currencyName},
                  tokenOptsByAddress,
                ),
              ),
              ...localWallets,
            ],
            backupComplete: true,
          }),
          cloudBackupTimestamp: localKey?.cloudBackupTimestamp,
        };

        if (keyToReplace) {
          dispatch(deleteKey({keyId: keyToReplace.id}));
        }
        dispatch(
          successImport({
            key,
          }),
        );
        resolve(key);
      } catch (e) {
        dispatch(failedImport());
        reject(e);
      }
    });
  };

// Server assisted import will not find any third party wallet only the ones already created in bws.
export const startImportWithDerivationPath =
  (
    importData: {words?: string; xPrivKey?: string},
    opts: Partial<KeyOptions>,
  ): Effect =>
  async (dispatch, getState): Promise<Key> => {
    return new Promise(async (resolve, reject) => {
      try {
        const {
          WALLET,
          APP: {
            notificationsAccepted,
            emailNotifications,
            brazeEid,
            defaultLanguage,
          },
        } = getState();
        const {tokenOptionsByAddress} = tokenManager.getTokenOptions();

        const tokenOptsByAddress = {
          ...BitpaySupportedTokenOptsByAddress,
          ...tokenOptionsByAddress,
          ...WALLET.customTokenOptionsByAddress,
        };
        const {words, xPrivKey} = importData;
        opts.mnemonic = words;
        opts.extendedPrivateKey = xPrivKey;
        const {coin, chain, networkName, derivationStrategy, account, n} = opts;
        const showOpts = {
          coin,
          chain,
          networkName,
          derivationStrategy,
          account,
          n,
        };
        logManager.info(
          `Importing Wallet with derivation path: ${JSON.stringify(showOpts)}`,
        );
        const data = await createKeyAndCredentials(opts);
        const {wallet, key: _key} = data;
        wallet.openWallet(async (err: Error) => {
          if (err) {
            if (err.message.indexOf('not found') > 0) {
              err = new Error('WALLET_DOES_NOT_EXIST');
            }
            return reject(err);
          }
          // subscribe new wallet to push notifications
          if (notificationsAccepted) {
            dispatch(subscribePushNotifications(wallet, brazeEid!));
          }
          // subscribe new wallet to email notifications
          if (
            emailNotifications &&
            emailNotifications.accepted &&
            emailNotifications.email
          ) {
            const prefs = {
              email: emailNotifications.email,
              language: defaultLanguage,
              unit: 'btc', // deprecated
            };
            dispatch(subscribeEmailNotifications(wallet, prefs));
          }
          const {currencyAbbreviation, currencyName} = dispatch(
            mapAbbreviationAndName(
              wallet.credentials.coin,
              wallet.credentials.chain,
              wallet.credentials.token?.address,
            ),
          );

          let key;
          const matchedKey = getMatchedKey(
            _key,
            Object.values(WALLET.keys).filter(k => !k.id.includes('readonly')),
          );
          if (matchedKey) {
            // To avoid duplicate key creation when importing
            wallet.credentials.keyId = wallet.keyId = matchedKey.id;
            key = await findKeyByKeyId(matchedKey.id, WALLET.keys);
            key.wallets.push(
              merge(
                wallet,
                buildWalletObj(
                  {
                    ...wallet.credentials,
                    currencyAbbreviation,
                    currencyName,
                  },
                  tokenOptsByAddress,
                ),
              ),
            );
          } else {
            key = buildKeyObj({
              key: _key,
              wallets: [
                merge(
                  wallet,
                  buildWalletObj(
                    {...wallet.credentials, currencyAbbreviation, currencyName},
                    tokenOptsByAddress,
                  ),
                ),
              ],
              backupComplete: true,
            });
          }
          dispatch(
            successImport({
              key,
            }),
          );
          resolve(key);
        });
      } catch (e) {
        dispatch(failedImport());
        reject(e);
      }
    });
  };

const createKeyAndCredentials = async (
  opts: Partial<KeyOptions>,
): Promise<any> => {
  let key: any;
  const coin = opts.coin as string;
  const chain = opts.chain as string;
  const network = opts.networkName || 'livenet';
  const account = opts.account || 0;
  const n = opts.n || 1;
  const m = opts.m || 1;

  const bwcClient = BWC.getClient(undefined);

  if (opts.mnemonic) {
    try {
      opts.mnemonic = normalizeMnemonic(opts.mnemonic);
      // new BWC 8.23 api
      key = BWC.createKey({
        seedType: 'mnemonic',
        seedData: opts.mnemonic,
        useLegacyCoinType: opts.useLegacyCoinType,
        useLegacyPurpose: opts.useLegacyPurpose,
        passphrase: opts.passphrase,
      });

      bwcClient.fromString(
        key.createCredentials(undefined, {
          coin,
          chain,
          network,
          account,
          n,
          m,
        }),
      );
    } catch (e) {
      throw e;
    }
  } else if (opts.extendedPrivateKey) {
    try {
      key = BWC.createKey({
        seedType: 'extendedPrivateKey',
        seedData: opts.extendedPrivateKey,
        useLegacyCoinType: opts.useLegacyCoinType,
        useLegacyPurpose: opts.useLegacyPurpose,
      });

      bwcClient.fromString(
        key.createCredentials(undefined, {
          coin,
          chain,
          network,
          account,
          n,
          m,
        }),
      );
    } catch (e) {
      throw e;
    }
  } else {
    throw new Error(t('No data provided'));
  }
  let wallet;
  try {
    wallet = await BWC.getClient(JSON.stringify(bwcClient.credentials));
  } catch (e) {
    throw e;
  }
  return Promise.resolve({wallet, key});
};

const createKeyAndCredentialsWithFile = async (
  decryptBackupText: string,
  _opts: Partial<KeyOptions>,
): Promise<any> => {
  const bwcClient = BWC.getClient(undefined);
  let credentials;
  let key;

  const data = JSON.parse(decryptBackupText);
  if (data.credentials) {
    try {
      credentials = data.credentials;
      if (data.key) {
        key = BWC.createKey({
          seedType: 'object',
          seedData: data.key,
        });
        if (!key.fingerPrintEDDSA) {
          try {
            key.addKeyByAlgorithm('EDDSA');
          } catch {
            // If the chain is not Solana, the EDDSA key can be migrated later
            if (credentials.chain === 'sol') {
              throw new Error(t('Unable to add EDDSA key. Check input file.'));
            }
          }
        }
      }
    } catch (err: any) {
      if (err && err.message === 'Bad Key version') {
        // Workaround for bad generated files. Fixed: https://github.com/bitpay/wallet/pull/11872
        data.key.version = '1';
        data.key.mnemonicHasPassphrase = false;
        key = BWC.createKey({
          seedType: 'object',
          seedData: data.key,
        });
        if (!key.fingerPrintEDDSA) {
          try {
            key.addKeyByAlgorithm('EDDSA');
          } catch {
            // If the chain is not Solana, the EDDSA key can be migrated later
            if (credentials.chain === 'sol') {
              throw new Error(t('Unable to add EDDSA key. Check input file.'));
            }
          }
        }
      } else {
        throw new Error(t('New format. Could not import. Check input file.'));
      }
    }
  } else {
    // old format ? root = credentials.
    try {
      // needs to migrate?
      if (data.xPrivKey && data.xPrivKeyEncrypted) {
        // logManager.info(
        //     'Found both encrypted and decrypted key. Deleting the encrypted version',
        //   );

        delete data.xPrivKeyEncrypted;
        delete data.mnemonicEncrypted;
      }

      let migrated = BWC.upgradeCredentialsV1(data);
      credentials = migrated.credentials;
      key = migrated.key;
    } catch {
      throw new Error(t('Old format. Could not import. Check input file.'));
    }
  }

  if (!credentials.n) {
    throw new Error(
      t(
        'Backup format not recognized. If you are using a Copay Beta backup and version is older than 0.10, please see:',
      ) + ' https://github.com/bitpay/copay/issues/4730#issuecomment-244522614',
    );
  }

  if (key?.toObj().xPrivKey) {
    const {fingerPrint} = key;
    key.fingerPrint = undefined;
    key.get();
    if (fingerPrint && fingerPrint !== key.fingerPrint) {
      throw new Error(t('Could not update wallet'));
    }
  }
  bwcClient.fromString(JSON.stringify(credentials));

  if (key) {
    // logManager.info(
    //     `Wallet ${credentials.walletId} key's extracted`,
    //   );
  } else {
    // logManager.info(
    //     `READ-ONLY Wallet ${credentials.walletId} migrated`,
    //   );
  }

  // TODO SETMETADATA ADDRESSBOOK

  return Promise.resolve({wallet: bwcClient, key});
};

export const serverAssistedImport = async (
  opts: Partial<KeyOptions>,
): Promise<{key: KeyMethods; wallets: Wallet[]}> => {
  return new Promise((resolve, reject) => {
    try {
      const events = new EventEmitter();

      // Paces progress messages so each stays readable for MIN_DISPLAY_MS while
      // the import runs. The result never waits on it: on done/error the queue
      // is dropped, and its pending timer cancelled so a stale message cannot
      // re-show the modal after the caller has hidden it.
      const MIN_DISPLAY_MS = 1000;
      const eventQueue: Array<{evt: string; data?: any}> = [];
      let draining = false;
      let settled = false;
      let drainTimer: ReturnType<typeof setTimeout> | null = null;

      const drainQueue = () => {
        drainTimer = null;
        const item = eventQueue.shift();
        if (!item) {
          draining = false;
          return;
        }
        draining = true;
        ongoingProcessManager.show(item.evt as any, item.data);
        drainTimer = setTimeout(drainQueue, MIN_DISPLAY_MS);
      };

      const stopQueue = () => {
        settled = true;
        eventQueue.length = 0;
        draining = false;
        if (drainTimer) {
          clearTimeout(drainTimer);
          drainTimer = null;
        }
      };

      const VISIBLE_EVENTS = new Set([
        'findingCopayers',
        'foundCopayers',
        'gettingStatuses',
        'gatheringWalletsInfos',
        'walletInfo.gatheringTokens',
      ]);

      const eventIterations: Record<string, number> = {};

      importProgressEvents.forEach(evt => {
        events.on(evt, (data?: any) => {
          if (settled || !VISIBLE_EVENTS.has(evt)) {
            return;
          }
          eventIterations[evt] = (eventIterations[evt] ?? 0) + 1;
          const iteration = eventIterations[evt];
          const baseData =
            typeof data === 'object' && data !== null ? data : {};
          const countData = typeof data === 'number' ? {count: data} : {};
          eventQueue.push({evt, data: {...baseData, ...countData, iteration}});
          if (!draining) {
            drainQueue();
          }
        });
      });

      events.on(
        'done',
        ({key, clients}: {key: KeyMethods; clients: Wallet[]}) => {
          stopQueue();

          let wallets = clients;
          if (wallets.length === 0) {
            return reject(new Error('WALLET_DOES_NOT_EXIST'));
          }
          wallets = getWalletsToKeep([], wallets).wallets;

          const tokens: Wallet[] = wallets.filter(
            (wallet: Wallet) => !!wallet.credentials.token,
          );

          if (tokens && !!tokens.length) {
            wallets = linkTokenToWallet(tokens, wallets);
          }

          return resolve({key, wallets});
        },
      );

      events.on('error', (err: Error) => {
        stopQueue();
        reject(err);
      });

      BwcProvider.API.serverAssistedImport(
        opts,
        {baseUrl: BASE_BWS_URL},
        events,
      );
    } catch (err) {
      return reject(err);
    }
  });
};

export const linkTokenToWallet = (
  tokens: Wallet[],
  wallets: Wallet[],
  localWallets: Wallet[] = [],
) => {
  tokens.forEach(token => {
    const tokenAddress = token.credentials.token?.address;
    const associatedWalletId = tokenAddress
      ? getBaseWalletIdFromTokenWalletId(
          token.credentials.walletId,
          tokenAddress,
        )
      : undefined;

    if (!associatedWalletId) {
      return;
    }

    wallets = wallets.map((wallet: Wallet) => {
      if (
        wallet.credentials.walletId !== associatedWalletId ||
        wallet.tokens?.includes(token.credentials.walletId)
      ) {
        return wallet;
      }
      if (localWallets.includes(wallet)) {
        wallet = Object.assign(
          Object.create(Object.getPrototypeOf(wallet)),
          wallet,
        );
      }
      wallet.tokens = [...(wallet.tokens || []), token.credentials.walletId];
      return wallet;
    });
  });

  return wallets;
};

export const startImportTSSFile =
  (decryptedBackupText: string, opts: Partial<KeyOptions> = {}): Effect =>
  async (dispatch, getState): Promise<Key> => {
    return new Promise(async (resolve, reject) => {
      try {
        const {
          WALLET,
          APP: {
            notificationsAccepted,
            emailNotifications,
            brazeEid,
            defaultLanguage,
          },
        } = getState();
        const {tokenOptionsByAddress} = tokenManager.getTokenOptions();

        const tokenOptsByAddress = {
          ...BitpaySupportedTokenOptsByAddress,
          ...tokenOptionsByAddress,
          ...WALLET.customTokenOptionsByAddress,
        };

        const data = JSON.parse(decryptedBackupText);

        if (!data.isTSS) {
          throw new Error(t('Invalid TSS backup file format.'));
        }

        if (!data.credentials || !Array.isArray(data.credentials)) {
          throw new Error(t('Missing credentials in TSS backup.'));
        }

        logManager.info('[ImportTSS] Starting direct TSS wallet import...');

        const BWCProvider = BwcProvider.getInstance();

        let tssKey: any;
        let tssMetadata: any;

        if (data.key) {
          if (data.key.keychain) {
            const privateKeyShare = arrayToBuffer(
              data.key.keychain.privateKeyShare,
            );
            const reducedPrivateKeyShare = arrayToBuffer(
              data.key.keychain.reducedPrivateKeyShare,
            );

            if (privateKeyShare) {
              data.key.keychain.privateKeyShare = privateKeyShare;
            }
            if (reducedPrivateKeyShare) {
              data.key.keychain.reducedPrivateKeyShare = reducedPrivateKeyShare;
            }
          }

          tssKey = BWCProvider.createTssKey(data.key);
          if (opts.keyId && !hasUsableKeyshare(tssKey.toObj())) {
            throw new Error(t('Invalid TSS backup file format.'));
          }
          if (!tssKey.fingerPrintEDDSA && tssKey.toObj().mnemonic) {
            try {
              tssKey.addKeyByAlgorithm('EDDSA');
            } catch {
              logManager.warn('[ImportTSS] Could not add the EDDSA key');
            }
          }
          tssMetadata = tssKey.metadata;

          logManager.info('[ImportTSS] TssKey recreated successfully');
        } else {
          logManager.info(
            '[ImportTSS] Read-only TSS backup — skipping key reconstruction',
          );
        }

        const wallets = await Promise.all(
          data.credentials.map(async (credObj: any) => {
            try {
              const walletClient = BWCProvider.getClient(
                JSON.stringify(credObj),
              );

              logManager.info(
                `[ImportTSS] Recreated wallet client - ${credObj.walletId}`,
              );

              await new Promise((resolveOpen, rejectOpen) =>
                walletClient.openWallet({}, (err: any, result: any) => {
                  if (err) {
                    logManager.warn(
                      `[ImportTSS] Could not open wallet ${credObj.walletId}:`,
                      err,
                    );
                    return rejectOpen(err);
                  }
                  resolveOpen(result);
                }),
              );

              const status: any = await new Promise(
                (resolveStatus, rejectStatus) =>
                  walletClient.getStatus(
                    {includeExtendedInfo: true},
                    (err: any, result: any) => {
                      if (err) {
                        logManager.warn(
                          `[ImportTSS] Could not get status for ${credObj.walletId}:`,
                          err,
                        );
                        return rejectStatus(err);
                      }
                      resolveStatus(result);
                    },
                  ),
              );

              const {currencyAbbreviation, currencyName} = dispatch(
                mapAbbreviationAndName(
                  walletClient.credentials.coin,
                  walletClient.credentials.chain,
                  walletClient.credentials.token?.address,
                ),
              );

              const fullWallet = merge(
                walletClient,
                status.wallet,
                buildWalletObj(
                  {
                    ...walletClient.credentials,
                    currencyAbbreviation,
                    currencyName,
                    tssMetadata,
                  } as any,
                  tokenOptsByAddress,
                ),
              );

              return fullWallet;
            } catch (error: unknown) {
              const errMsg =
                error instanceof Error ? error.message : JSON.stringify(error);
              logManager.error(
                `[ImportTSS] Failed to recreate wallet - ${credObj.walletId}: ${errMsg}`,
              );
              return undefined;
            }
          }),
        );

        const validWallets = wallets.filter(
          (w): w is NonNullable<typeof w> => w !== undefined,
        );

        if (validWallets.length === 0) {
          throw new Error(t('Failed to recreate any wallets from backup'));
        }

        const {keys} = getState().WALLET;
        const keyToReplace = getKeyToReplace(tssKey, keys, opts.keyId);
        if (opts.keyId && !keyToReplace) {
          throw new Error(t('Could not update wallet'));
        }
        const localKeys = Object.values(keys);
        const matchedKey = keyToReplace
          ? undefined
          : tssKey
          ? getMatchedKey(tssKey, localKeys)
          : getReadOnlyKey(localKeys);
        const localKey = keyToReplace ?? matchedKey;
        const {wallets: newWallets, localWallets} = getWalletsToKeep(
          localKey?.wallets ?? [],
          matchedKey
            ? validWallets.filter(w => !isMatchedWallet(w, matchedKey.wallets))
            : validWallets,
        );
        if (!newWallets.length) {
          throw new Error(t('The wallet is already in the app.'));
        }
        const _key = getKeyForImport(
          tssKey,
          localKeys,
          keyToReplace,
          matchedKey,
        );
        if (_key) {
          newWallets.forEach(w => {
            w.credentials.keyId = w.keyId = _key.id;
          });
        }
        const keyName = localKey
          ? localKey.keyName
          : tssKey
          ? 'My TSSKey'
          : undefined;
        const importedWallets = newWallets.map(wallet => {
          if (notificationsAccepted) {
            dispatch(subscribePushNotifications(wallet, brazeEid!));
          }
          if (
            emailNotifications &&
            emailNotifications.accepted &&
            emailNotifications.email
          ) {
            const prefs = {
              email: emailNotifications.email,
              language: defaultLanguage,
              unit: 'btc',
            };
            dispatch(subscribeEmailNotifications(wallet, prefs));
          }
          const {currencyAbbreviation, currencyName} = dispatch(
            mapAbbreviationAndName(
              wallet.credentials.coin,
              wallet.credentials.chain,
              wallet.credentials.token?.address,
            ),
          );
          return merge(
            wallet,
            buildWalletObj(
              {
                ...wallet.credentials,
                currencyAbbreviation,
                currencyName,
                tssMetadata,
              } as any,
              tokenOptsByAddress,
            ),
          );
        });
        const restoredWallets = [...importedWallets, ...localWallets];
        const tokens = restoredWallets.filter(w => w.credentials.token);
        const key = {
          ...buildKeyObj({
            key: _key,
            keyName,
            wallets: linkTokenToWallet(tokens, restoredWallets, localWallets),
            backupComplete: true,
          }),
          cloudBackupTimestamp: localKey?.cloudBackupTimestamp,
        };

        if (keyToReplace) {
          dispatch(deleteKey({keyId: keyToReplace.id}));
        }
        dispatch(
          successImport({
            key,
          }),
        );

        logManager.info('[ImportTSS] Successfully imported TSS wallet');
        resolve(key);
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : JSON.stringify(e);
        logManager.error(`[ImportTSS] Failed to import: ${errorMsg}`);
        dispatch(failedImport());
        reject(e);
      }
    });
  };
