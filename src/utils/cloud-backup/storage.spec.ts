import {Platform} from 'react-native';
import {
  CloudStorage,
  CloudStorageError,
  CloudStorageErrorCode,
  CloudStorageProvider,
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
} from './storage';

jest.mock('../helper-methods', () => ({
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
    storageMock.readFile.mockResolvedValue('');

    expect((await saveError()).reason).toBe('not_confirmed');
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
  const deleteStorageMock = Object.assign(storageMock, {
    readdir: jest.fn(),
    unlink: jest.fn(),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    deleteStorageMock.exists.mockResolvedValue(true);
    deleteStorageMock.unlink.mockResolvedValue(undefined);
  });

  it('removes every backup of the key and nothing else', async () => {
    const keyOld = getCloudBackupFileName(100, 'aaaa1111');
    const keyNew = getCloudBackupFileName(300, 'aaaa1111');
    const otherKey = getCloudBackupFileName(200, 'bbbb2222');
    deleteStorageMock.readdir.mockResolvedValue([
      keyOld,
      otherKey,
      keyNew,
      'notes.txt',
    ]);

    await expect(deleteCloudBackupFiles('aaaa1111')).resolves.toBe(2);

    expect(deleteStorageMock.unlink.mock.calls.map(([path]) => path)).toEqual([
      `BitPay Backups/${keyOld}`,
      `BitPay Backups/${keyNew}`,
    ]);
  });

  it('leaves the keyshare backups of the key alone', async () => {
    const phrase = getCloudBackupFileName(100, 'aaaa1111');
    const keyshare = getCloudKeyshareFileName(200, 'aaaa1111');
    deleteStorageMock.readdir.mockResolvedValue([phrase, keyshare]);

    await expect(deleteCloudBackupFiles('aaaa1111')).resolves.toBe(1);

    expect(deleteStorageMock.unlink.mock.calls.map(([path]) => path)).toEqual([
      `BitPay Backups/${phrase}`,
    ]);
  });

  it('removes only the keyshare backups of the key when asked for keyshares', async () => {
    const phrase = getCloudBackupFileName(100, 'aaaa1111');
    const keyshareOld = getCloudKeyshareFileName(200, 'aaaa1111');
    const keyshareNew = getCloudKeyshareFileName(300, 'aaaa1111');
    const otherKey = getCloudKeyshareFileName(250, 'bbbb2222');
    deleteStorageMock.readdir.mockResolvedValue([
      phrase,
      keyshareOld,
      otherKey,
      keyshareNew,
    ]);

    await expect(
      deleteCloudBackupFiles('aaaa1111', keyshareNew, 'keyshare'),
    ).resolves.toBe(1);

    expect(deleteStorageMock.unlink.mock.calls.map(([path]) => path)).toEqual([
      `BitPay Backups/${keyshareOld}`,
    ]);
  });

  it('keeps the backup it is told to keep', async () => {
    const keyOld = getCloudBackupFileName(100, 'aaaa1111');
    const keyNew = getCloudBackupFileName(300, 'aaaa1111');
    deleteStorageMock.readdir.mockResolvedValue([keyNew, keyOld]);

    await expect(deleteCloudBackupFiles('aaaa1111', keyNew)).resolves.toBe(1);

    expect(deleteStorageMock.unlink.mock.calls.map(([path]) => path)).toEqual([
      `BitPay Backups/${keyOld}`,
    ]);
  });

  it('keeps the newest backup when an older one fails to delete', async () => {
    const keyOld = getCloudBackupFileName(100, 'aaaa1111');
    const keyNew = getCloudBackupFileName(300, 'aaaa1111');
    deleteStorageMock.readdir.mockResolvedValue([keyNew, keyOld]);
    deleteStorageMock.unlink.mockRejectedValueOnce(
      new CloudStorageError('', 'ERR_NETWORK_ERROR' as CloudStorageErrorCode),
    );

    await expect(deleteCloudBackupFiles('aaaa1111')).rejects.toMatchObject({
      reason: 'network',
    });
    expect(deleteStorageMock.unlink).toHaveBeenCalledTimes(1);
    expect(deleteStorageMock.unlink).toHaveBeenCalledWith(
      `BitPay Backups/${keyOld}`,
    );
  });

  it('reports when the key has no backup files', async () => {
    deleteStorageMock.readdir.mockResolvedValue([
      getCloudBackupFileName(200, 'bbbb2222'),
    ]);

    await expect(deleteCloudBackupFiles('aaaa1111')).resolves.toBe(0);
    expect(deleteStorageMock.unlink).not.toHaveBeenCalled();
  });

  it('maps a failed delete to a cloud backup error', async () => {
    deleteStorageMock.readdir.mockResolvedValue([
      getCloudBackupFileName(100, 'aaaa1111'),
    ]);
    deleteStorageMock.unlink.mockRejectedValue(
      new CloudStorageError('', 'ERR_NETWORK_ERROR' as CloudStorageErrorCode),
    );

    await expect(deleteCloudBackupFiles('aaaa1111')).rejects.toMatchObject({
      reason: 'network',
    });
  });
});

describe('connectToCloud', () => {
  const os = Platform.OS;
  const driveScope = 'https://www.googleapis.com/auth/drive.file';
  const signedIn = {type: 'success', data: {scopes: [driveScope]}};
  const signedInWithoutDrive = {type: 'success', data: {scopes: []}};
  const addScopes = jest.fn();
  const clearCachedAccessToken = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    storageMock.isCloudAvailable.mockResolvedValue(true);
    storageMock.exists.mockResolvedValue(false);
    (GoogleSignin.hasPreviousSignIn as jest.Mock).mockReturnValue(true);
    (GoogleSignin.signIn as jest.Mock).mockResolvedValue(signedIn);
    (GoogleSignin.getTokens as jest.Mock).mockResolvedValue({
      accessToken: 'fresh-token',
    });
    GoogleSignin.addScopes = addScopes.mockReset().mockResolvedValue(signedIn);
    GoogleSignin.clearCachedAccessToken = clearCachedAccessToken
      .mockReset()
      .mockResolvedValue(null);
    GoogleSignin.signOut = jest.fn().mockResolvedValue(null);
  });

  afterEach(() => {
    Platform.OS = os;
    (GoogleSignin.hasPreviousSignIn as jest.Mock).mockReturnValue(false);
  });

  it('chooses an account even if Google still reports a previous sign-in', async () => {
    await connectToCloud({chooseAccount: true});

    expect(GoogleSignin.signOut).toHaveBeenCalledTimes(1);
    expect(GoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(GoogleSignin.signIn).toHaveBeenCalledTimes(1);
    expect(
      (GoogleSignin.signOut as jest.Mock).mock.invocationCallOrder[0],
    ).toBeLessThan(
      (GoogleSignin.signIn as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(addScopes).not.toHaveBeenCalled();
    expect(storageMock.exists).toHaveBeenCalledWith('BitPay Backups');
  });

  it('requests Drive permission for the account selected during reconnection', async () => {
    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce(
      signedInWithoutDrive,
    );

    await connectToCloud({chooseAccount: true});

    expect(addScopes).toHaveBeenCalledWith({scopes: [driveScope]});
    expect(storageMock.exists).toHaveBeenCalledWith('BitPay Backups');
  });

  it('requests Drive permission after a silent sign-in without it', async () => {
    (GoogleSignin.signInSilently as jest.Mock).mockResolvedValueOnce(
      signedInWithoutDrive,
    );

    await connectToCloud();

    expect(addScopes).toHaveBeenCalledWith({scopes: [driveScope]});
    expect(GoogleSignin.signIn).not.toHaveBeenCalled();
  });

  it('serializes native token requests during the first Drive availability check', async () => {
    let connectWithFreshStorage!: typeof connectToCloud;
    jest.isolateModules(() => {
      connectWithFreshStorage = require('./storage').connectToCloud;
    });
    let finishFirstTokenRequest!: () => void;
    const firstTokenRequest = new Promise<void>(resolve => {
      finishFirstTokenRequest = resolve;
    });
    let signalFirstTokenRequestStarted!: () => void;
    const firstTokenRequestStarted = new Promise<void>(resolve => {
      signalFirstTokenRequestStarted = resolve;
    });
    let firstTokenRequestPending = false;
    let overlappingTokenRequests = false;
    const getTokens = GoogleSignin.getTokens as jest.Mock;
    getTokens
      .mockImplementationOnce(async () => {
        firstTokenRequestPending = true;
        signalFirstTokenRequestStarted();
        await firstTokenRequest;
        firstTokenRequestPending = false;
        return {accessToken: 'first-token'};
      })
      .mockImplementationOnce(async () => {
        overlappingTokenRequests = firstTokenRequestPending;
        return {accessToken: 'second-token'};
      });
    let constructorTokenRequest: Promise<string> | undefined;
    (CloudStorage as unknown as jest.Mock).mockImplementationOnce(
      (_provider, {accessToken}: {accessToken: () => Promise<string>}) => {
        constructorTokenRequest = accessToken();
        return {isCloudAvailable: async () => Boolean(await accessToken())};
      },
    );

    const connection = connectWithFreshStorage();
    await firstTokenRequestStarted;
    finishFirstTokenRequest();
    await Promise.all([connection, constructorTokenRequest]);

    expect(getTokens).toHaveBeenCalledTimes(2);
    expect(overlappingTokenRequests).toBe(false);
  });

  it.each([
    [null, 'unavailable'],
    [signedInWithoutDrive, 'unavailable'],
    [{type: 'cancelled', data: null}, 'cancelled'],
  ])(
    'rejects reconnection when Drive permission returns %j',
    async (result, reason) => {
      (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce(
        signedInWithoutDrive,
      );
      addScopes.mockResolvedValueOnce(result);

      await expect(connectToCloud({chooseAccount: true})).rejects.toMatchObject(
        {
          reason,
        },
      );
      expect(storageMock.exists).not.toHaveBeenCalled();
    },
  );

  it('surfaces Drive rejecting the token after account selection', async () => {
    storageMock.exists.mockRejectedValueOnce(
      Object.assign(
        new CloudStorageError('', 'ERR_READ_ERROR' as CloudStorageErrorCode),
        {
          details: {
            status: 403,
            body: {error: {errors: [{reason: 'insufficientPermissions'}]}},
          },
        },
      ),
    );

    await expect(connectToCloud({chooseAccount: true})).rejects.toMatchObject({
      reason: 'unavailable',
    });
    expect(clearCachedAccessToken).not.toHaveBeenCalled();
  });

  const recoverableConsentError = Object.assign(new Error(), {
    code: 'getTokens',
    name: 'com.google.android.gms.auth.UserRecoverableAuthException',
  });

  it.each([
    {
      description: 'retries a recoverable consent error',
      error: recoverableConsentError,
      expectedCalls: 3,
      reconnects: true,
    },
    {
      description: 'stops after a repeated recoverable consent error',
      error: recoverableConsentError,
      expectedCalls: 3,
      reconnects: false,
    },
    {
      description: 'stops when consent is dismissed',
      error: Object.assign(
        new Error(
          'Failed authentication recovery attempt, probably user-rejected.',
        ),
        {code: 'getTokens'},
      ),
      expectedCalls: 2,
      reconnects: false,
    },
    {
      description: 'stops when the recoverable exception has a different code',
      error: Object.assign(new Error(), {
        name: recoverableConsentError.name,
        code: 'signIn',
      }),
      expectedCalls: 2,
      reconnects: false,
    },
  ])(
    '$description after Drive returns 401',
    async ({error, expectedCalls, reconnects}) => {
      const getTokens = GoogleSignin.getTokens as jest.Mock;
      getTokens.mockResolvedValueOnce({accessToken: 'stale-token'});
      getTokens.mockRejectedValueOnce(error);
      if (expectedCalls === 3 && !reconnects) {
        getTokens.mockRejectedValueOnce(error);
      }
      storageMock.exists.mockRejectedValueOnce(
        Object.assign(
          new CloudStorageError(
            '',
            CloudStorageErrorCode.AUTHENTICATION_FAILED,
          ),
          {details: {status: 401}},
        ),
      );

      const connection = connectToCloud({chooseAccount: true});
      if (reconnects) {
        await expect(connection).resolves.toBeUndefined();
      } else {
        await expect(connection).rejects.toBeInstanceOf(CloudBackupError);
      }
      expect(clearCachedAccessToken).toHaveBeenCalledTimes(1);
      expect(getTokens).toHaveBeenCalledTimes(expectedCalls);
      expect(storageMock.exists).toHaveBeenCalledTimes(reconnects ? 2 : 1);
    },
  );

  it('does not retry a consent error before Drive returns 401', async () => {
    const getTokens = GoogleSignin.getTokens as jest.Mock;
    getTokens.mockRejectedValueOnce(recoverableConsentError);

    await expect(connectToCloud({chooseAccount: true})).rejects.toMatchObject({
      reason: 'unavailable',
    });

    expect(getTokens).toHaveBeenCalledTimes(1);
    expect(storageMock.exists).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'refreshes the rejected token once (retry succeeds: %s)',
    async retrySucceeds => {
      const unauthorized = Object.assign(
        new CloudStorageError('', CloudStorageErrorCode.AUTHENTICATION_FAILED),
        {details: {status: 401}},
      );
      (GoogleSignin.getTokens as jest.Mock).mockResolvedValueOnce({
        accessToken: 'stale-token',
      });
      storageMock.exists.mockRejectedValueOnce(unauthorized);
      if (!retrySucceeds) {
        storageMock.exists.mockRejectedValueOnce(unauthorized);
      }

      const connection = connectToCloud({chooseAccount: true});
      if (retrySucceeds) {
        await expect(connection).resolves.toBeUndefined();
      } else {
        await expect(connection).rejects.toMatchObject({reason: 'unavailable'});
      }
      expect(clearCachedAccessToken).toHaveBeenCalledTimes(1);
      expect(clearCachedAccessToken).toHaveBeenCalledWith('stale-token');
      expect(CloudStorage).toHaveBeenNthCalledWith(
        1,
        CloudStorageProvider.GoogleDrive,
        expect.objectContaining({accessToken: 'stale-token'}),
      );
      expect(CloudStorage).toHaveBeenNthCalledWith(
        2,
        CloudStorageProvider.GoogleDrive,
        expect.objectContaining({accessToken: 'fresh-token'}),
      );
      expect(storageMock.exists).toHaveBeenCalledTimes(2);
    },
  );
});
