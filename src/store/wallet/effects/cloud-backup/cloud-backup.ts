import {Effect} from '../../../index';
import {Key, Wallet} from '../../wallet.models';
import {setCloudBackupComplete} from '../../wallet.actions';
import {
  hasEncryptedSecrets,
  normalizeMnemonic,
  startImportMnemonic,
} from '../import/import';
import {BwcProvider} from '../../../../lib/bwc';
import {
  encryptCloudBackup,
  encryptCloudKeyshare,
} from '../../../../utils/cloud-backup/codec';
import {KEYSHARE_PBKDF2_ITERATIONS} from '../../../../utils/cloud-backup/password';
import {
  CloudBackupError,
  CloudBackupKind,
  connectToCloud,
  deleteCloudBackupFiles,
  getCloudBackupFileName,
  getCloudKeyshareFileName,
  saveCloudBackupFile,
} from '../../../../utils/cloud-backup/storage';
import {logManager} from '../../../../managers/LogManager';

const BWC = BwcProvider.getInstance();
const Errors = BWC.getErrors();
const TssKey = BWC.getTssKey();

export const isMissingWalletsError = (err: unknown): boolean =>
  err instanceof Errors.WALLET_DOES_NOT_EXIST ||
  (err instanceof Error && err.message === 'WALLET_DOES_NOT_EXIST');

const removeOlderCloudBackups = async (
  keyRef: string,
  keepName: string,
  kind: CloudBackupKind,
) => {
  try {
    await deleteCloudBackupFiles(keyRef, keepName, kind);
    return true;
  } catch (err) {
    const reason = err instanceof CloudBackupError ? err.reason : 'unknown';
    logManager.warn(`[CloudBackup] older backups not removed: ${reason}`);
    return false;
  }
};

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
  }): Effect<Promise<boolean>> =>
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
    return (
      !!revokeOlder && !(await removeOlderCloudBackups(keyRef, name, 'phrase'))
    );
  };

const buildKeyshareBackup = (
  key: Key,
  {
    decryptPassword,
    withoutPrivateKey = false,
  }: {decryptPassword?: string; withoutPrivateKey?: boolean},
): string => {
  let keyData = key.methods!.toObj();
  if (decryptPassword) {
    const tempKey = new TssKey(keyData);
    tempKey.decrypt(decryptPassword);
    keyData = tempKey.toObj();
  }
  delete keyData.xPrivKeyEDDSA;
  delete keyData.xPrivKeyEDDSAEncrypted;
  delete keyData.fingerPrintEDDSA;
  const credentials = key.wallets.map((wallet: Wallet) => {
    const credObj = wallet.credentials.toObj();
    if (withoutPrivateKey) {
      delete credObj.keyId;
    }
    return credObj;
  });
  if ([keyData, ...credentials].some(hasEncryptedSecrets)) {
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
    credentials,
  };
  if (!withoutPrivateKey) {
    backup.key = keyData;
  }
  return JSON.stringify(backup);
};

export const encryptKeyshareBackup = (
  key: Key,
  password: string,
  opts: {decryptPassword?: string; withoutPrivateKey?: boolean} = {},
): string =>
  JSON.stringify(
    BWC.getEncryption().encryptWithPassword(
      buildKeyshareBackup(key, opts),
      password,
      {iter: KEYSHARE_PBKDF2_ITERATIONS},
    ),
  );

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
  }): Effect<Promise<boolean>> =>
  async dispatch => {
    await connectToCloud();
    const createdAt = Date.now();
    const fingerPrint = key.properties?.fingerPrint || '';
    const keyRef = fingerPrint || key.id;
    const name = getCloudKeyshareFileName(createdAt, keyRef);
    const contents = await encryptCloudKeyshare(
      {keyId: key.id, fingerPrint, createdAt},
      buildKeyshareBackup(key, {decryptPassword}),
      password,
    );
    await saveCloudBackupFile(name, contents, onConfirmingUpload);
    dispatch(setCloudBackupComplete({keyId: key.id, timestamp: createdAt}));
    return (
      !!revokeOlder &&
      !(await removeOlderCloudBackups(keyRef, name, 'keyshare'))
    );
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
  (
    mnemonic: string,
    passphrase?: string,
    keyId?: string,
  ): Effect<Promise<Key>> =>
  async dispatch =>
    (await dispatch<any>(
      startImportMnemonic(
        {words: mnemonic},
        {
          includeTestnetWallets: true,
          includeLegacyWallets: true,
          ...(passphrase ? {passphrase} : {}),
          ...(keyId ? {keyId} : {}),
        },
      ),
    )) as Key;
