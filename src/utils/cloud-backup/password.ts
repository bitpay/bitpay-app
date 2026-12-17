import {
  CloudBackupPayload,
  InvalidCloudBackupError,
  WrongCloudBackupPasswordError,
  decryptCloudBackup,
  decryptCloudKeyshareBackup,
  isCloudKeyshareBackup,
} from './codec';
import {BwcProvider} from '../../lib/bwc';
import {decodeCanonicalBase64} from '../../store/transforms/encrypt';
import {
  CloudBackupError,
  CloudBackupFileEntry,
  CloudBackupKind,
  getCloudBackupGroupId,
  listCloudBackups,
  readCloudBackupFile,
} from './storage';

export type CloudBackupPasswordCheck = 'match' | 'wrong' | 'none';

const readBackupCopy = async (name: string): Promise<string | undefined> => {
  try {
    return await readCloudBackupFile(name);
  } catch (err) {
    if (err instanceof CloudBackupError && err.reason === 'unknown') {
      return undefined;
    }
    throw err;
  }
};

export const checkCloudBackupPassword = async (
  password: string,
  keyRef: string,
  kind: CloudBackupKind = 'phrase',
): Promise<CloudBackupPasswordCheck> => {
  const groupId = getCloudBackupGroupId(keyRef);
  const files =
    (await listCloudBackups()).find(
      group => group.kind === kind && group.groupId === groupId,
    )?.files || [];
  let unreadable = false;
  for (const {name} of files) {
    const text = await readBackupCopy(name);
    if (text === undefined) {
      unreadable = true;
      continue;
    }
    try {
      if (
        kind === 'keyshare'
          ? await openCloudKeyshare(text, password)
          : await decryptCloudBackup(text, password)
      ) {
        return 'match';
      }
    } catch (err) {
      if (err instanceof WrongCloudBackupPasswordError) {
        return 'wrong';
      }
      if (!(err instanceof InvalidCloudBackupError)) {
        throw err;
      }
    }
  }
  if (unreadable) {
    throw new CloudBackupError('unknown');
  }
  return 'none';
};

export const decryptNewestCloudBackup = async (
  files: CloudBackupFileEntry[],
  password: string,
): Promise<{text: string; payload: CloudBackupPayload} | undefined> => {
  let wrongPassword = false;
  let unreadable = false;
  for (const {name} of files) {
    const text = await readBackupCopy(name);
    if (text === undefined) {
      unreadable = true;
      continue;
    }
    try {
      return {text, payload: await decryptCloudBackup(text, password)};
    } catch (err) {
      if (err instanceof WrongCloudBackupPasswordError) {
        wrongPassword = true;
      } else if (!(err instanceof InvalidCloudBackupError)) {
        throw err;
      }
    }
  }
  if (wrongPassword) {
    throw new WrongCloudBackupPasswordError();
  }
  if (unreadable) {
    throw new CloudBackupError('unknown');
  }
  return undefined;
};

export const KEYSHARE_PBKDF2_ITERATIONS = 600_000;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const KEYSHARE_SALT_BYTES = 16;
const KEYSHARE_IV_BYTES = 12;
const KEYSHARE_TAG_BYTES = 16;

const decodedLength = (value: unknown) => {
  try {
    return typeof value === 'string'
      ? decodeCanonicalBase64(value, 'keyshare backup').length
      : 0;
  } catch {
    return 0;
  }
};

const isKeyshareEnvelope = (value: unknown) => {
  const envelope = (value || {}) as Record<string, unknown>;
  return (
    envelope.cipher === 'aes' &&
    envelope.mode === 'gcm' &&
    envelope.ks === 256 &&
    envelope.ts === 128 &&
    envelope.iter === KEYSHARE_PBKDF2_ITERATIONS &&
    decodedLength(envelope.salt) === KEYSHARE_SALT_BYTES &&
    decodedLength(envelope.iv) === KEYSHARE_IV_BYTES &&
    decodedLength(envelope.ct) > KEYSHARE_TAG_BYTES
  );
};

const openCloudKeyshare = async (text: string, password: string) => {
  if (isCloudKeyshareBackup(text)) {
    return decryptCloudKeyshareBackup(text, password);
  }
  if (!isKeyshareEnvelope(parseJson(text))) {
    return undefined;
  }
  let decrypted: string;
  try {
    decrypted = BwcProvider.getInstance()
      .getEncryption()
      .decryptWithPassword(text, password)
      .toString();
  } catch {
    throw new WrongCloudBackupPasswordError();
  }
  return (parseJson(decrypted) as {isTSS?: unknown} | undefined)?.isTSS === true
    ? decrypted
    : undefined;
};

export const decryptCloudKeyshare = async (
  files: CloudBackupFileEntry[],
  password: string,
): Promise<{keyshare: string; createdAt: number}> => {
  let wrongPassword = false;
  let unreadable = false;
  for (const {name, createdAt} of files) {
    const text = await readBackupCopy(name);
    if (text === undefined) {
      unreadable = true;
      continue;
    }
    let keyshare: string | undefined;
    try {
      keyshare = await openCloudKeyshare(text, password);
    } catch (err) {
      if (err instanceof WrongCloudBackupPasswordError) {
        wrongPassword = true;
      } else if (!(err instanceof InvalidCloudBackupError)) {
        throw err;
      }
      continue;
    }
    if (keyshare) {
      return {keyshare, createdAt};
    }
  }
  if (wrongPassword) {
    throw new WrongCloudBackupPasswordError();
  }
  throw unreadable
    ? new CloudBackupError('unknown')
    : new InvalidCloudBackupError('damaged');
};
