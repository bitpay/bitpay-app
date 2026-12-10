import {Effect} from '../../../index';
import {Key, Wallet} from '../../wallet.models';
import {setCloudBackupComplete} from '../../wallet.actions';
import {normalizeMnemonic, startImportMnemonic} from '../import/import';
import {BwcProvider} from '../../../../lib/bwc';
import {encryptCloudBackup} from '../../../../utils/cloud-backup/codec';
import {KEYSHARE_PBKDF2_ITERATIONS} from '../../../../utils/cloud-backup/password';
import {
  connectToCloud,
  deleteCloudBackupFiles,
  getCloudBackupFileName,
  getCloudKeyshareFileName,
  saveCloudBackupFile,
} from '../../../../utils/cloud-backup/storage';

const BWC = BwcProvider.getInstance();
const Errors = BWC.getErrors();
const TssKey = BWC.getTssKey();

export const isMissingWalletsError = (err: unknown): boolean =>
  err instanceof Errors.WALLET_DOES_NOT_EXIST ||
  (err instanceof Error && err.message === 'WALLET_DOES_NOT_EXIST');

export const startCloudBackup =
  ({
    key,
    words,
    password,
    revokeOlder = false,
    onConfirmingUpload,
  }: {
    key: Key;
    words: string[];
    password: string;
    revokeOlder?: boolean;
    onConfirmingUpload?: () => void;
  }): Effect<Promise<{removeOlder?: () => Promise<void>}>> =>
  async dispatch => {
    await connectToCloud();
    const createdAt = Date.now();
    const fingerPrint = key.properties?.fingerPrint || '';
    const keyRef = fingerPrint || key.id;
    const name = getCloudBackupFileName(createdAt, keyRef);
    const contents = await encryptCloudBackup(
      {keyId: key.id, fingerPrint, createdAt},
      {
        mnemonic: words.join(' '),
        keyName: key.keyName || '',
        ...(key.properties?.mnemonicHasPassphrase
          ? {mnemonicHasPassphrase: true as const}
          : {}),
      },
      password,
    );
    await saveCloudBackupFile(name, contents, onConfirmingUpload);
    dispatch(setCloudBackupComplete({keyId: key.id, timestamp: createdAt}));
    if (!revokeOlder) {
      return {};
    }
    // The new backup is saved, so a failed delete must not fail the backup.
    // Hand the delete back so the screen can warn and retry it.
    const removeOlder = async () => {
      await deleteCloudBackupFiles(keyRef, name);
    };
    try {
      await removeOlder();
      return {};
    } catch {
      return {removeOlder};
    }
  };

const hasEncryptedSecrets = (keyData: any): boolean =>
  [
    keyData.xPrivKeyEncrypted,
    keyData.xPrivKeyEDDSAEncrypted,
    keyData.mnemonicEncrypted,
    keyData.keychain?.privateKeyShareEncrypted,
    keyData.keychain?.reducedPrivateKeyShareEncrypted,
  ].some(Boolean);

export const encryptKeyshareBackup = (
  key: Key,
  password: string,
  {
    decryptPassword,
    withoutPrivateKey = false,
  }: {decryptPassword?: string; withoutPrivateKey?: boolean} = {},
): string => {
  let keyData = key.methods!.toObj();
  if (decryptPassword) {
    const tempKey = new TssKey(keyData);
    tempKey.decrypt(decryptPassword);
    keyData = tempKey.toObj();
    if (keyData.xPrivKeyEDDSAEncrypted) {
      keyData.xPrivKeyEDDSA = BWC.getEncryption()
        .decryptWithPassword(keyData.xPrivKeyEDDSAEncrypted, decryptPassword)
        .toString();
      keyData.xPrivKeyEDDSAEncrypted = null;
    }
  }
  if (hasEncryptedSecrets(keyData)) {
    throw new Error('Key is encrypted, decryptPassword is required');
  }
  const backup: {
    isTSS: boolean;
    version: number;
    key?: any;
    credentials: any[];
  } = {
    isTSS: true,
    version: 1,
    credentials: key.wallets.map((wallet: Wallet) => {
      const credObj = wallet.credentials.toObj();
      if (withoutPrivateKey) {
        delete credObj.keyId;
      }
      return credObj;
    }),
  };
  if (!withoutPrivateKey) {
    backup.key = keyData;
  }
  return JSON.stringify(
    BWC.getEncryption().encryptWithPassword(JSON.stringify(backup), password, {
      iter: KEYSHARE_PBKDF2_ITERATIONS,
    }),
  );
};

export const startCloudKeyshareBackup =
  ({
    key,
    password,
    decryptPassword,
    revokeOlder = false,
    onConfirmingUpload,
  }: {
    key: Key;
    password: string;
    decryptPassword?: string;
    revokeOlder?: boolean;
    onConfirmingUpload?: () => void;
  }): Effect<Promise<{removeOlder?: () => Promise<void>}>> =>
  async dispatch => {
    await connectToCloud();
    const createdAt = Date.now();
    const keyRef = key.properties?.fingerPrint || key.id;
    const name = getCloudKeyshareFileName(createdAt, keyRef);
    await saveCloudBackupFile(
      name,
      encryptKeyshareBackup(key, password, {decryptPassword}),
      onConfirmingUpload,
    );
    dispatch(setCloudBackupComplete({keyId: key.id, timestamp: createdAt}));
    if (!revokeOlder) {
      return {};
    }
    // Same as startCloudBackup: the new backup is saved, so a failed delete
    // must not fail it. Hand the delete back so the screen can warn and retry
    const removeOlder = async () => {
      await deleteCloudBackupFiles(keyRef, name, 'keyshare');
    };
    try {
      await removeOlder();
      return {};
    } catch {
      return {removeOlder};
    }
  };

export const isKeyPassphrase = (
  mnemonic: string,
  passphrase: string,
  fingerPrint: string,
): boolean =>
  BWC.createKey({
    seedType: 'mnemonic',
    seedData: normalizeMnemonic(mnemonic),
    passphrase,
  }).fingerPrint === fingerPrint;

export const startRestoreRecoveryPhrase =
  (mnemonic: string, passphrase?: string): Effect<Promise<Key>> =>
  async dispatch =>
    (await dispatch<any>(
      startImportMnemonic(
        {words: mnemonic},
        {
          includeTestnetWallets: true,
          includeLegacyWallets: true,
          ...(passphrase ? {passphrase} : {}),
        },
      ),
    )) as Key;
