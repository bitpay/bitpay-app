import crypto from 'crypto';
import {Platform} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  CloudStorage,
  CloudStorageError,
  CloudStorageErrorCode,
  CloudStorageFileStat,
  CloudStorageProvider,
  CloudStorageScope,
} from 'react-native-cloud-storage';
import {sleep} from '../helper-methods';

type GoogleSigninModule =
  typeof import('@react-native-google-signin/google-signin');

// Not linked on iOS (react-native.config.js), so it must only load on Android.
const getGoogleSignin = (): GoogleSigninModule =>
  require('@react-native-google-signin/google-signin');

const BACKUP_DIRECTORY = 'BitPay Backups';
const BACKUP_FILE_PATTERNS: [CloudBackupKind, RegExp][] = [
  ['phrase', /^BitPay-Backup-(\d+)-([0-9a-f]{16})\.json$/],
  ['keyshare', /^BitPay-Keyshare-(\d+)-([0-9a-f]{16})\.json$/],
];
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_REQUEST_TIMEOUT_MS = 15000;
const ICLOUD_UPLOAD_CHECKS = 30;
const ICLOUD_UPLOAD_CHECK_INTERVAL_MS = 1000;
const ICLOUD_QUOTA_ERROR = 4354;
const ICLOUD_SERVER_ERROR = 4355;

export type CloudBackupErrorReason =
  | 'cancelled'
  | 'unavailable'
  | 'storage_full'
  | 'network'
  | 'not_confirmed'
  | 'duplicate_files'
  | 'unknown';

export class CloudBackupError extends Error {
  reason: CloudBackupErrorReason;

  constructor(reason: CloudBackupErrorReason) {
    super(reason);
    this.reason = reason;
  }
}

export interface CloudBackupFileEntry {
  name: string;
  createdAt: number;
}

export type CloudBackupKind = 'phrase' | 'keyshare';

export interface CloudBackupGroup {
  kind: CloudBackupKind;
  groupId: string;
  files: CloudBackupFileEntry[];
}

let cloudStorage: CloudStorage | undefined;

const getCloudStorage = (): CloudStorage => {
  if (!cloudStorage) {
    cloudStorage =
      Platform.OS === 'ios'
        ? new CloudStorage(CloudStorageProvider.ICloud, {
            scope: CloudStorageScope.Documents,
          })
        : new CloudStorage(CloudStorageProvider.GoogleDrive, {
            scope: CloudStorageScope.Documents,
            strictFilenames: true,
            timeout: DRIVE_REQUEST_TIMEOUT_MS,
            accessToken: async () =>
              (await getGoogleSignin().GoogleSignin.getTokens()).accessToken,
          });
  }
  return cloudStorage;
};

const hasDriveErrorReason = (entries: unknown, reason: string): boolean =>
  Array.isArray(entries) &&
  entries.some(
    (entry: unknown) =>
      typeof entry === 'object' &&
      entry !== null &&
      'reason' in entry &&
      entry.reason === reason,
  );

const toCloudBackupError = (err: unknown): CloudBackupError => {
  if (err instanceof CloudBackupError) {
    return err;
  }
  if (err instanceof CloudStorageError) {
    const {status, body} = err.details ?? {};
    if (
      Platform.OS === 'android' &&
      status === 403 &&
      (hasDriveErrorReason(body?.error?.errors, 'insufficientPermissions') ||
        hasDriveErrorReason(
          body?.error?.details,
          'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
        ))
    ) {
      return new CloudBackupError('unavailable');
    }
    switch (err.code) {
      case CloudStorageErrorCode.QUOTA_EXCEEDED:
        return new CloudBackupError('storage_full');
      case CloudStorageErrorCode.NETWORK_ERROR:
      case CloudStorageErrorCode.RATE_LIMITED:
        return new CloudBackupError('network');
      case CloudStorageErrorCode.AUTHENTICATION_FAILED:
      case CloudStorageErrorCode.ACCESS_TOKEN_MISSING:
        return new CloudBackupError('unavailable');
      case CloudStorageErrorCode.MULTIPLE_FILES_SAME_NAME:
        return new CloudBackupError('duplicate_files');
      case CloudStorageErrorCode.DIRECTORY_NOT_FOUND:
        return new CloudBackupError(
          Platform.OS === 'ios' ? 'unavailable' : 'unknown',
        );
    }
  }
  return new CloudBackupError('unknown');
};

const signInToGoogle = async (chooseAccount: boolean): Promise<void> => {
  const {GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes} =
    getGoogleSignin();
  GoogleSignin.configure({scopes: [DRIVE_FILE_SCOPE]});
  try {
    await GoogleSignin.hasPlayServices({showPlayServicesUpdateDialog: true});
    if (GoogleSignin.hasPreviousSignIn()) {
      if (chooseAccount) {
        await GoogleSignin.signOut();
      } else {
        const silent = await GoogleSignin.signInSilently();
        if (silent.type === 'success') {
          return;
        }
      }
    }
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) {
      throw new CloudBackupError('cancelled');
    }
  } catch (err) {
    if (err instanceof CloudBackupError) {
      throw err;
    }
    if (isErrorWithCode(err) && err.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new CloudBackupError('cancelled');
    }
    throw new CloudBackupError('unavailable');
  }
};

export const connectToCloud = async ({
  chooseAccount = false,
}: {chooseAccount?: boolean} = {}): Promise<void> => {
  const {isConnected} = await NetInfo.fetch();
  if (isConnected === false) {
    throw new CloudBackupError('network');
  }
  if (Platform.OS !== 'ios') {
    await signInToGoogle(chooseAccount);
  }
  if (!(await getCloudStorage().isCloudAvailable())) {
    throw new CloudBackupError('unavailable');
  }
};

const getCloudAccount = () =>
  Platform.OS === 'ios'
    ? undefined
    : getGoogleSignin().GoogleSignin.getCurrentUser()?.user;

export const getCloudAccountEmail = () => getCloudAccount()?.email;

const sha256 = (value: string) =>
  crypto.createHash('sha256').update(value).digest('hex');

export const getCloudBackupGroupId = (keyRef: string) =>
  sha256(keyRef).slice(0, 16);

export const getCloudBackupFileName = (createdAt: number, keyRef: string) =>
  `BitPay-Backup-${createdAt}-${getCloudBackupGroupId(keyRef)}.json`;

export const getCloudKeyshareFileName = (createdAt: number, keyRef: string) =>
  `BitPay-Keyshare-${createdAt}-${getCloudBackupGroupId(keyRef)}.json`;

export const groupBackupsByKey = (names: string[]): CloudBackupGroup[] => {
  const groups = new Map<string, CloudBackupGroup>();
  names.forEach(name => {
    for (const [kind, pattern] of BACKUP_FILE_PATTERNS) {
      const match = pattern.exec(name);
      const createdAt = Number(match?.[1]);
      if (match && Number.isSafeInteger(createdAt)) {
        const id = `${kind}:${match[2]}`;
        const group = groups.get(id) || {kind, groupId: match[2], files: []};
        group.files.push({name, createdAt});
        groups.set(id, group);
        return;
      }
    }
  });
  return [...groups.values()]
    .map(group => ({
      ...group,
      files: group.files.sort((a, b) => b.createdAt - a.createdAt),
    }))
    .sort((a, b) => b.files[0].createdAt - a.files[0].createdAt);
};

type PatchedFileStat = CloudStorageFileStat & {
  isUploaded?: boolean;
  uploadErrorCode?: number;
};

const iCloudUploadFailure = (code: number): CloudBackupErrorReason =>
  code === ICLOUD_QUOTA_ERROR
    ? 'storage_full'
    : code === ICLOUD_SERVER_ERROR
    ? 'network'
    : 'not_confirmed';

const confirmICloudUpload = async (storage: CloudStorage, path: string) => {
  for (let check = 0; check < ICLOUD_UPLOAD_CHECKS; check++) {
    const {isUploaded, uploadErrorCode} = (await storage.stat(
      path,
    )) as PatchedFileStat;
    if (isUploaded) {
      return;
    }
    if (uploadErrorCode !== undefined) {
      throw new CloudBackupError(iCloudUploadFailure(uploadErrorCode));
    }
    await sleep(ICLOUD_UPLOAD_CHECK_INTERVAL_MS);
  }
  throw new CloudBackupError('not_confirmed');
};

export const saveCloudBackupFile = async (
  name: string,
  contents: string,
  onConfirmingUpload?: () => void,
): Promise<void> => {
  const storage = getCloudStorage();
  const path = `${BACKUP_DIRECTORY}/${name}`;
  try {
    if (!(await storage.exists(BACKUP_DIRECTORY))) {
      await storage.mkdir(BACKUP_DIRECTORY);
    }
    if (await storage.exists(path)) {
      throw new CloudBackupError('unknown');
    }
    await storage.writeFile(path, contents);
  } catch (err) {
    throw toCloudBackupError(err);
  }
  try {
    if ((await storage.readFile(path)) !== contents) {
      throw new CloudBackupError('not_confirmed');
    }
    if (Platform.OS === 'ios') {
      onConfirmingUpload?.();
      await confirmICloudUpload(storage, path);
    }
  } catch (err) {
    if ((await storage.readFile(path).catch(() => undefined)) === contents) {
      await storage.unlink(path).catch(() => {});
    }
    throw toCloudBackupError(err);
  }
};

export const saveCloudKeyshare = (keyRef: string, contents: string) =>
  saveCloudBackupFile(getCloudKeyshareFileName(Date.now(), keyRef), contents);

export const listCloudBackups = async (): Promise<CloudBackupGroup[]> => {
  const storage = getCloudStorage();
  try {
    if (!(await storage.exists(BACKUP_DIRECTORY))) {
      return [];
    }
    return groupBackupsByKey(await storage.readdir(BACKUP_DIRECTORY));
  } catch (err) {
    throw toCloudBackupError(err);
  }
};

export const readCloudBackupFile = async (name: string): Promise<string> => {
  try {
    return await getCloudStorage().readFile(`${BACKUP_DIRECTORY}/${name}`);
  } catch (err) {
    throw toCloudBackupError(err);
  }
};

const checkCloudAccount = (accountId?: string) => {
  if (
    Platform.OS === 'android' &&
    (!accountId || getCloudAccount()?.id !== accountId)
  ) {
    throw new CloudBackupError('unavailable');
  }
};

export const snapshotCloudBackupFiles = async (
  keepName: string,
  contents: string,
) => {
  const accountId = getCloudAccount()?.id;
  const [target] = groupBackupsByKey([keepName]);
  if (!target) {
    throw new CloudBackupError('not_confirmed');
  }
  const group = (await listCloudBackups()).find(
    g => g.kind === target.kind && g.groupId === target.groupId,
  );
  const files = [];
  for (const {name} of (group?.files || []).reverse()) {
    files.push({name, digest: sha256(await readCloudBackupFile(name))});
  }
  checkCloudAccount(accountId);
  return {accountId, keepName, contents, files};
};

export const deleteCloudBackupFiles = async ({
  accountId,
  keepName,
  contents,
  files,
}: Awaited<ReturnType<typeof snapshotCloudBackupFiles>>): Promise<number> => {
  const storage = getCloudStorage();
  let removed = 0;
  try {
    checkCloudAccount(accountId);
    for (const {name, digest} of files) {
      const path = `${BACKUP_DIRECTORY}/${name}`;
      if (!(await storage.exists(path))) {
        continue;
      }
      if (
        sha256(await readCloudBackupFile(name)) !== digest ||
        (await readCloudBackupFile(keepName)) !== contents
      ) {
        throw new CloudBackupError('not_confirmed');
      }
      checkCloudAccount(accountId);
      await storage.unlink(path);
      removed++;
    }
    return removed;
  } catch (err) {
    throw toCloudBackupError(err);
  }
};
