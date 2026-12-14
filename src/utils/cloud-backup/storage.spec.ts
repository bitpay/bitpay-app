import {Platform} from 'react-native';
import {
  CloudStorage,
  CloudStorageError,
  CloudStorageErrorCode,
} from 'react-native-cloud-storage';
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import {
  CloudBackupError,
  connectToCloud,
  deleteCloudBackupFiles,
  getCloudBackupFileName,
  getCloudKeyshareFileName,
  groupBackupsByKey,
  saveCloudBackupFile,
  snapshotCloudBackupFiles,
} from './storage';

jest.mock('../helper-methods', () => ({
  ...jest.requireActual('../helper-methods'),
  sleep: jest.fn(() => Promise.resolve()),
}));

const storageMock = {
  isCloudAvailable: jest.fn(),
  exists: jest.fn(),
  mkdir: jest.fn(),
  writeFile: jest.fn(),
  readFile: jest.fn(),
  stat: jest.fn(),
  unlink: jest.fn(),
};

(CloudStorage as unknown as jest.Mock).mockImplementation(() => storageMock);

const saveError = async (contents = 'backup') => {
  try {
    await saveCloudBackupFile('BitPay-Backup-1-abc.json', contents);
  } catch (err) {
    return err as CloudBackupError;
  }
  throw new Error('expected saveCloudBackupFile to fail');
};

describe('getCloudBackupFileName', () => {
  it.each([
    ['a fingerprint', 'abcd1234'],
    ['an imported id', 'legacy_id/with spaces'],
  ])('names the file with a hex key reference for %s', (_label, keyRef) => {
    const name = getCloudBackupFileName(1793836800000, keyRef);

    expect(name).toMatch(/^BitPay-Backup-1793836800000-[0-9a-f]{16}\.json$/);
    expect(groupBackupsByKey([name])).toHaveLength(1);
  });
});

describe('groupBackupsByKey', () => {
  it('lists every file of each key newest first, newest key first', () => {
    const keyA = getCloudBackupFileName(100, 'aaaa1111');
    const keyALatest = getCloudBackupFileName(300, 'aaaa1111');
    const keyB = getCloudBackupFileName(200, 'bbbb2222');

    expect(
      groupBackupsByKey([keyA, keyB, keyALatest]).map(group =>
        group.files.map(file => file.name),
      ),
    ).toEqual([[keyALatest, keyA], [keyB]]);
  });

  it('keeps keyshare backups apart from recovery phrase backups of the same key', () => {
    const phrase = getCloudBackupFileName(100, 'aaaa1111');
    const keyshare = getCloudKeyshareFileName(200, 'aaaa1111');

    expect(
      groupBackupsByKey([phrase, keyshare]).map(({kind, files}) => [
        kind,
        files.map(file => file.name),
      ]),
    ).toEqual([
      ['keyshare', [keyshare]],
      ['phrase', [phrase]],
    ]);
  });

  it('ignores files that are not BitPay backups', () => {
    const name = getCloudBackupFileName(100, 'aaaa1111');

    expect(
      groupBackupsByKey([
        'notes.txt',
        name.replace('100', 'abc'),
        name.replace('100', '9'.repeat(20)),
        `${name}.icloud`,
        `Copy of ${name}`,
      ]),
    ).toEqual([]);
  });
});

describe('saveCloudBackupFile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    storageMock.exists.mockResolvedValue(false);
    storageMock.mkdir.mockResolvedValue(undefined);
    storageMock.writeFile.mockResolvedValue(undefined);
    storageMock.readFile.mockResolvedValue('backup');
    storageMock.stat.mockResolvedValue({isUploaded: true});
    storageMock.unlink.mockResolvedValue(undefined);
  });

  it('writes a new file and reads it back', async () => {
    await saveCloudBackupFile('BitPay-Backup-1-abc.json', 'backup');

    expect(storageMock.mkdir).toHaveBeenCalledWith('BitPay Backups');
    expect(storageMock.writeFile).toHaveBeenCalledWith(
      'BitPay Backups/BitPay-Backup-1-abc.json',
      'backup',
    );
  });

  it('never overwrites an existing file', async () => {
    storageMock.exists.mockResolvedValue(true);

    expect((await saveError()).reason).toBe('unknown');
    expect(storageMock.writeFile).not.toHaveBeenCalled();
  });

  it('fails when the cloud does not return what was written', async () => {
    storageMock.readFile.mockResolvedValue('other backup');

    expect((await saveError()).reason).toBe('not_confirmed');
    expect(storageMock.unlink).not.toHaveBeenCalled();
  });

  it.each([
    [{errors: [null, {reason: 'insufficientPermissions'}]}, 'unavailable'],
    [
      {details: [{}, {reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'}]},
      'unavailable',
    ],
    [{errors: [null, {reason: 'insufficientFilePermissions'}]}, 'unknown'],
    [{errors: {0: {reason: 'insufficientPermissions'}}}, 'unknown'],
  ])('maps Google Drive permission errors: %j', async (error, reason) => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      storageMock.exists.mockRejectedValueOnce(
        Object.assign(
          new CloudStorageError('', 'ERR_READ_ERROR' as CloudStorageErrorCode),
          {details: {status: 403, body: {error}}},
        ),
      );

      expect((await saveError()).reason).toBe(reason);
    } finally {
      Platform.OS = os;
    }
  });

  it.each([
    ['ERR_QUOTA_EXCEEDED', 'storage_full'],
    ['ERR_NETWORK_ERROR', 'network'],
    ['ERR_AUTHENTICATION_FAILED', 'unavailable'],
    ['ERR_MULTIPLE_FILES_SAME_NAME', 'duplicate_files'],
    ['ERR_WRITE_ERROR', 'unknown'],
  ])('maps %s to %s', async (code, reason) => {
    storageMock.writeFile.mockRejectedValue(
      new CloudStorageError('', code as CloudStorageErrorCode),
    );

    expect((await saveError()).reason).toBe(reason);
  });

  describe('on iOS', () => {
    const os = Platform.OS;

    beforeEach(() => {
      Platform.OS = 'ios';
    });

    afterEach(() => {
      Platform.OS = os;
    });

    it('waits until iCloud has the file', async () => {
      storageMock.stat
        .mockResolvedValueOnce({isUploaded: false})
        .mockResolvedValueOnce({isUploaded: true});

      await saveCloudBackupFile('BitPay-Backup-1-abc.json', 'backup');

      expect(storageMock.stat).toHaveBeenCalledTimes(2);
      expect(storageMock.stat).toHaveBeenCalledWith(
        'BitPay Backups/BitPay-Backup-1-abc.json',
      );
      expect(storageMock.unlink).not.toHaveBeenCalled();
    });

    it('says when it starts waiting for iCloud', async () => {
      const onConfirmingUpload = jest.fn();

      await saveCloudBackupFile(
        'BitPay-Backup-1-abc.json',
        'backup',
        onConfirmingUpload,
      );

      expect(onConfirmingUpload).toHaveBeenCalledTimes(1);
      expect(onConfirmingUpload.mock.invocationCallOrder[0]).toBeLessThan(
        storageMock.stat.mock.invocationCallOrder[0],
      );
    });

    it.each([
      [4354, 'storage_full'],
      [4355, 'network'],
      [4353, 'not_confirmed'],
    ])(
      'maps iCloud upload error %s to %s and removes the file',
      async (uploadErrorCode, reason) => {
        storageMock.stat.mockResolvedValue({
          isUploaded: false,
          uploadErrorCode,
        });

        expect((await saveError()).reason).toBe(reason);
        expect(storageMock.unlink).toHaveBeenCalledWith(
          'BitPay Backups/BitPay-Backup-1-abc.json',
        );
      },
    );

    it('gives up and removes the file when iCloud never has it', async () => {
      storageMock.stat.mockResolvedValue({isUploaded: false});

      expect((await saveError()).reason).toBe('not_confirmed');
      expect(storageMock.stat).toHaveBeenCalledTimes(30);
      expect(storageMock.unlink).toHaveBeenCalledWith(
        'BitPay Backups/BitPay-Backup-1-abc.json',
      );
    });
  });

  it('on Android, trusts the read back from Google Drive', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    const onConfirmingUpload = jest.fn();

    try {
      await saveCloudBackupFile(
        'BitPay-Backup-1-abc.json',
        'backup',
        onConfirmingUpload,
      );
      expect(storageMock.stat).not.toHaveBeenCalled();
      expect(onConfirmingUpload).not.toHaveBeenCalled();
    } finally {
      Platform.OS = os;
    }
  });

  it.each([
    ['ios', 'unavailable'],
    ['android', 'unknown'],
  ])('maps a missing cloud directory on %s to %s', async (platform, reason) => {
    const os = Platform.OS;
    Platform.OS = platform as typeof Platform.OS;
    storageMock.exists.mockRejectedValue(
      new CloudStorageError(
        '',
        'ERR_DIRECTORY_NOT_FOUND' as CloudStorageErrorCode,
      ),
    );

    try {
      expect((await saveError()).reason).toBe(reason);
    } finally {
      Platform.OS = os;
    }
  });
});

describe('deleteCloudBackupFiles', () => {
  const os = Platform.OS;
  const originalGetCurrentUser = GoogleSignin.getCurrentUser;
  const keyOld = getCloudBackupFileName(100, 'aaaa1111');
  const keyNew = getCloudBackupFileName(300, 'aaaa1111');
  const files = new Map<string, string>();
  const deleteStorageMock = Object.assign(storageMock, {readdir: jest.fn()});
  const filename = (path: string) => path.slice('BitPay Backups/'.length);

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'ios';
    files.clear();
    files.set(keyOld, 'old');
    deleteStorageMock.exists.mockImplementation(
      async (path: string) =>
        path === 'BitPay Backups' || files.has(filename(path)),
    );
    deleteStorageMock.readdir.mockImplementation(async () => [...files.keys()]);
    deleteStorageMock.readFile.mockImplementation(async (path: string) => {
      const contents = files.get(filename(path));
      if (!contents) {
        throw new CloudStorageError(
          '',
          'ERR_READ_ERROR' as CloudStorageErrorCode,
        );
      }
      return contents;
    });
    deleteStorageMock.unlink.mockImplementation(async (path: string) => {
      files.delete(filename(path));
    });
  });

  afterEach(() => {
    Platform.OS = os;
    GoogleSignin.getCurrentUser = originalGetCurrentUser;
  });

  it.each(['phrase', 'keyshare'])(
    'removes only the original %s files for this key, oldest first',
    async kind => {
      const fileName =
        kind === 'phrase' ? getCloudBackupFileName : getCloudKeyshareFileName;
      const otherKind =
        kind === 'phrase' ? getCloudKeyshareFileName : getCloudBackupFileName;
      const first = fileName(100, 'aaaa1111');
      const second = fileName(200, 'aaaa1111');
      const keep = fileName(300, 'aaaa1111');
      files.set(first, 'first');
      files.set(second, 'second');
      files.set(otherKind(200, 'aaaa1111'), 'other kind');
      files.set(fileName(100, 'bbbb2222'), 'other key');
      const snapshot = await snapshotCloudBackupFiles(keep, 'backup');
      files.set(keep, 'backup');
      files.set(fileName(400, 'aaaa1111'), 'later');
      files.set(fileName(150, 'aaaa1111'), 'later with an older clock');

      await expect(deleteCloudBackupFiles(snapshot)).resolves.toBe(2);

      expect(deleteStorageMock.unlink.mock.calls.map(([path]) => path)).toEqual(
        [`BitPay Backups/${first}`, `BitPay Backups/${second}`],
      );
    },
  );

  it.each(['phrase', 'keyshare'])(
    'keeps the only remaining %s backup after another device rotates the password',
    async kind => {
      const fileName =
        kind === 'phrase' ? getCloudBackupFileName : getCloudKeyshareFileName;
      const keep = fileName(200, 'aaaa1111');
      const latest = fileName(300, 'aaaa1111');
      files.set(fileName(100, 'aaaa1111'), 'old');
      const snapshot = await snapshotCloudBackupFiles(keep, 'first');
      files.set(keep, 'first');
      deleteStorageMock.unlink.mockRejectedValueOnce(
        new CloudStorageError('', 'ERR_NETWORK_ERROR' as CloudStorageErrorCode),
      );
      await expect(deleteCloudBackupFiles(snapshot)).rejects.toMatchObject({
        reason: 'network',
      });
      files.clear();
      files.set(latest, 'latest');

      await expect(deleteCloudBackupFiles(snapshot)).resolves.toBe(0);

      expect(files.get(latest)).toBe('latest');
      expect(deleteStorageMock.unlink).toHaveBeenCalledTimes(1);
    },
  );

  it.each([keyNew, keyOld])(
    'stops if the contents of %s have changed',
    async changed => {
      const snapshot = await snapshotCloudBackupFiles(keyNew, 'new');
      files.set(keyNew, 'new');
      files.set(changed, 'replacement');

      await expect(deleteCloudBackupFiles(snapshot)).rejects.toMatchObject({
        reason: 'not_confirmed',
      });
      expect(deleteStorageMock.unlink).not.toHaveBeenCalled();
    },
  );

  it('keeps the previous backup when the replacement is missing', async () => {
    const snapshot = await snapshotCloudBackupFiles(keyNew, 'new');

    await expect(deleteCloudBackupFiles(snapshot)).rejects.toBeInstanceOf(
      CloudBackupError,
    );
    expect(deleteStorageMock.unlink).not.toHaveBeenCalled();
  });

  it('stops if the replacement disappears during cleanup', async () => {
    const second = getCloudBackupFileName(200, 'aaaa1111');
    files.set(second, 'second');
    const snapshot = await snapshotCloudBackupFiles(keyNew, 'new');
    files.set(keyNew, 'new');
    deleteStorageMock.unlink.mockImplementationOnce(async () => {
      files.delete(keyOld);
      files.delete(keyNew);
    });

    await expect(deleteCloudBackupFiles(snapshot)).rejects.toBeInstanceOf(
      CloudBackupError,
    );
    expect(deleteStorageMock.unlink).toHaveBeenCalledTimes(1);
    expect(files.get(second)).toBe('second');
  });

  it('refuses to remove backups from a different Google account', async () => {
    Platform.OS = 'android';
    const getCurrentUser = jest.fn().mockReturnValue({user: {id: 'first'}});
    GoogleSignin.getCurrentUser = getCurrentUser;
    const snapshot = await snapshotCloudBackupFiles(keyNew, 'new');
    files.set(keyNew, 'new');
    getCurrentUser.mockReturnValue({user: {id: 'second'}});

    await expect(deleteCloudBackupFiles(snapshot)).rejects.toMatchObject({
      reason: 'unavailable',
    });
    expect(deleteStorageMock.unlink).not.toHaveBeenCalled();
  });

  it('also removes a backup dated after the new file', async () => {
    const keep = getCloudBackupFileName(200, 'aaaa1111');
    files.set(keyNew, 'new');
    const snapshot = await snapshotCloudBackupFiles(keep, 'backup');
    files.set(keep, 'backup');

    await expect(deleteCloudBackupFiles(snapshot)).resolves.toBe(2);
    expect([...files.keys()]).toEqual([keep]);
  });

  it('reports when the key has no backup files', async () => {
    files.clear();
    const snapshot = await snapshotCloudBackupFiles(keyNew, 'new');
    files.set(keyNew, 'new');

    await expect(deleteCloudBackupFiles(snapshot)).resolves.toBe(0);
    expect(deleteStorageMock.unlink).not.toHaveBeenCalled();
  });
});

describe('connectToCloud', () => {
  const os = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    storageMock.isCloudAvailable.mockResolvedValue(true);
    (GoogleSignin.hasPreviousSignIn as jest.Mock).mockReturnValue(true);
    (GoogleSignin.signIn as jest.Mock).mockResolvedValue({
      type: 'success',
      data: {},
    });
  });

  afterEach(() => {
    Platform.OS = os;
    (GoogleSignin.hasPreviousSignIn as jest.Mock).mockReturnValue(false);
  });

  it('chooses an account even if Google still reports a previous sign-in', async () => {
    const signOut = jest.fn().mockResolvedValue(null);
    GoogleSignin.signOut = signOut;

    await connectToCloud({chooseAccount: true});

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(GoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(GoogleSignin.signIn).toHaveBeenCalledTimes(1);
    expect(signOut.mock.invocationCallOrder[0]).toBeLessThan(
      (GoogleSignin.signIn as jest.Mock).mock.invocationCallOrder[0],
    );
  });
});
