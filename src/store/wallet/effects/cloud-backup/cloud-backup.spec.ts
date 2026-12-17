import configureTestStore from '@test/store';
import {BwcProvider} from '../../../../lib/bwc';
import {
  decryptCloudBackup,
  decryptCloudKeyshareBackup,
  readCloudBackupHeader,
} from '../../../../utils/cloud-backup/codec';
import {
  CloudBackupError,
  deleteCloudBackupFiles,
  saveCloudBackupFile,
} from '../../../../utils/cloud-backup/storage';
import {startImportMnemonic} from '../import/import';
import {
  encryptKeyshareBackup,
  isKeyPassphrase,
  isMissingWalletsError,
  startCloudBackup,
  startCloudKeyshareBackup,
  startRestoreRecoveryPhrase,
} from './cloud-backup';

jest.mock('../import/import', () => ({
  hasEncryptedSecrets:
    jest.requireActual('../import/import').hasEncryptedSecrets,
  normalizeMnemonic: jest.requireActual('../import/import').normalizeMnemonic,
  startImportMnemonic: jest.fn(),
}));

jest.mock('../../../../utils/cloud-backup/storage', () => ({
  ...jest.requireActual('../../../../utils/cloud-backup/storage'),
  connectToCloud: jest.fn(() => Promise.resolve()),
  saveCloudBackupFile: jest.fn(),
  deleteCloudBackupFiles: jest.fn(),
}));

const password = 'Str0ng!Backup-Pw';
const words =
  'demo fake words not a real phrase never use these for funds'.split(' ');
const key = {
  id: 'key-1',
  keyName: 'My Key',
  backupComplete: false,
  properties: {fingerPrint: 'abcd1234'},
  wallets: [],
} as any;

const mockSaveCloudBackupFile = saveCloudBackupFile as jest.Mock;
const mockDeleteCloudBackupFiles = deleteCloudBackupFiles as jest.Mock;

const waitForSave = async () => {
  while (!mockSaveCloudBackupFile.mock.calls.length) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

describe('startCloudBackup', () => {
  beforeEach(() => jest.clearAllMocks());

  it('marks the key backed up only after the cloud confirms the file', async () => {
    let confirmSave!: () => void;
    mockSaveCloudBackupFile.mockReturnValue(
      new Promise<void>(resolve => (confirmSave = resolve)),
    );
    const store = configureTestStore({WALLET: {keys: {[key.id]: key}}});

    const backup = store.dispatch(startCloudBackup({key, words, password}));
    await waitForSave();

    expect(store.getState().WALLET.keys[key.id].backupComplete).toBe(false);

    confirmSave();
    await backup;

    const [name, contents] = mockSaveCloudBackupFile.mock.calls[0];
    const savedKey = store.getState().WALLET.keys[key.id];
    expect(savedKey.backupComplete).toBe(true);
    expect(name).toMatch(/^BitPay-Backup-\d+-[0-9a-f]{16}\.json$/);
    expect(name).toContain(`-${savedKey.cloudBackupTimestamp}-`);
    expect(await decryptCloudBackup(contents, password)).toEqual({
      mnemonic: words.join(' '),
      keyName: 'My Key',
    });
  });

  it.each([
    ['removes', true],
    ['keeps', false],
  ])(
    '%s the older backups of the key once the new one is saved, when revoking: %s',
    async (_action, revokeOlder) => {
      mockSaveCloudBackupFile.mockResolvedValue(undefined);
      mockDeleteCloudBackupFiles.mockResolvedValue(1);
      const store = configureTestStore({WALLET: {keys: {[key.id]: key}}});

      await store.dispatch(
        startCloudBackup({key, words, password, revokeOlder}),
      );

      const [name] = mockSaveCloudBackupFile.mock.calls[0];
      expect(mockDeleteCloudBackupFiles.mock.calls).toEqual(
        revokeOlder ? [['abcd1234', name, 'phrase']] : [],
      );
    },
  );

  it('tells the screen when the save starts waiting for the cloud', async () => {
    mockSaveCloudBackupFile.mockResolvedValue(undefined);
    const onConfirmingUpload = jest.fn();
    const store = configureTestStore({WALLET: {keys: {[key.id]: key}}});

    await store.dispatch(
      startCloudBackup({key, words, password, onConfirmingUpload}),
    );

    expect(mockSaveCloudBackupFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      onConfirmingUpload,
    );
  });

  it('keeps the new backup and reports it when older backups cannot be removed', async () => {
    mockSaveCloudBackupFile.mockResolvedValue(undefined);
    mockDeleteCloudBackupFiles.mockRejectedValueOnce(
      new CloudBackupError('network'),
    );
    const store = configureTestStore({WALLET: {keys: {[key.id]: key}}});

    await expect(
      store.dispatch(
        startCloudBackup({key, words, password, revokeOlder: true}),
      ),
    ).resolves.toBe(true);

    expect(store.getState().WALLET.keys[key.id].cloudBackupTimestamp).toEqual(
      expect.any(Number),
    );
  });

  it('does not remove older backups when the new one fails to save', async () => {
    mockSaveCloudBackupFile.mockRejectedValue(new CloudBackupError('network'));
    const store = configureTestStore({WALLET: {keys: {[key.id]: key}}});

    await expect(
      store.dispatch(
        startCloudBackup({key, words, password, revokeOlder: true}),
      ),
    ).rejects.toMatchObject({reason: 'network'});

    expect(mockDeleteCloudBackupFiles).not.toHaveBeenCalled();
  });

  it('marks a key with a recovery phrase password without saving the password', async () => {
    mockSaveCloudBackupFile.mockResolvedValue(undefined);
    const passphraseKey = {
      ...key,
      properties: {...key.properties, mnemonicHasPassphrase: true},
    };
    const store = configureTestStore({
      WALLET: {keys: {[passphraseKey.id]: passphraseKey}},
    });

    await store.dispatch(
      startCloudBackup({key: passphraseKey, words, password}),
    );

    const [, contents] = mockSaveCloudBackupFile.mock.calls[0];
    expect(await decryptCloudBackup(contents, password)).toEqual({
      mnemonic: words.join(' '),
      keyName: 'My Key',
      mnemonicHasPassphrase: true,
    });
  });

  it('leaves the key not backed up when the cloud save fails', async () => {
    mockSaveCloudBackupFile.mockRejectedValue(new CloudBackupError('network'));
    const store = configureTestStore({WALLET: {keys: {[key.id]: key}}});

    await expect(
      store.dispatch(startCloudBackup({key, words, password})),
    ).rejects.toMatchObject({reason: 'network'});

    expect(store.getState().WALLET.keys[key.id].backupComplete).toBe(false);
    expect(store.getState().WALLET.keys[key.id].cloudBackupTimestamp).toBe(
      undefined,
    );
  });
});

const tssKey = {
  id: 'tss-key',
  keyName: 'Shared',
  backupComplete: false,
  properties: {fingerPrint: 'abcd1234'},
  methods: {isPrivKeyEncrypted: () => false, toObj: () => ({keychain: {}})},
  wallets: [
    {credentials: {toObj: () => ({keyId: 'tss-key', walletId: 'w-1'})}},
  ],
} as any;

const spyOnKeyshareEncryption = () =>
  jest
    .spyOn(BwcProvider.getInstance().getEncryption(), 'encryptWithPassword')
    .mockReturnValue({ct: 'cipher'} as any);

const spendingPassword = 'spending-pw';

const keyLockedWithSpendingPassword = () => {
  const encryption = BwcProvider.getInstance().getEncryption();
  const methods = BwcProvider.getInstance().createTssKey({
    version: 1,
    id: 'tss-key',
    fingerPrint: 'abcd1234',
    fingerPrintEDDSA: 'efgh5678',
    xPrivKey: 'ecdsa-xpriv',
    xPrivKeyEDDSAEncrypted: JSON.stringify(
      encryption.encryptWithPassword('eddsa-xpriv', spendingPassword),
    ),
    keychain: {
      privateKeyShare: Buffer.from('share'),
      reducedPrivateKeyShare: Buffer.from('reduced-share'),
      commonKeyChain: 'common-key-chain',
    },
    metadata: {id: 'tss-key', m: 2, n: 2, partyId: 0},
  } as any);
  methods.encrypt(spendingPassword);
  return {...tssKey, methods} as any;
};

describe('startCloudKeyshareBackup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSaveCloudBackupFile.mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('saves the keyshare encrypted with Argon2id as a keyshare backup and marks the key backed up', async () => {
    const store = configureTestStore({WALLET: {keys: {[tssKey.id]: tssKey}}});

    await store.dispatch(startCloudKeyshareBackup({key: tssKey, password}));

    const [name, contents] = mockSaveCloudBackupFile.mock.calls[0];
    const savedKey = store.getState().WALLET.keys[tssKey.id];
    expect(name).toMatch(/^BitPay-Keyshare-\d+-[0-9a-f]{16}\.json$/);
    expect(name).toContain(`-${savedKey.cloudBackupTimestamp}-`);
    expect(savedKey.backupComplete).toBe(true);
    expect(readCloudBackupHeader(contents)).toEqual({
      keyId: 'tss-key',
      fingerPrint: 'abcd1234',
      createdAt: savedKey.cloudBackupTimestamp,
    });
    expect(
      JSON.parse(await decryptCloudKeyshareBackup(contents, password)),
    ).toEqual({
      isTSS: true,
      version: 1,
      key: {keychain: {}},
      credentials: [{keyId: 'tss-key', walletId: 'w-1'}],
    });
    expect(mockDeleteCloudBackupFiles).not.toHaveBeenCalled();
  });

  it('removes only the older keyshare backups of the key when changing the password', async () => {
    const store = configureTestStore({WALLET: {keys: {[tssKey.id]: tssKey}}});

    await store.dispatch(
      startCloudKeyshareBackup({key: tssKey, password, revokeOlder: true}),
    );

    const [name] = mockSaveCloudBackupFile.mock.calls[0];
    expect(mockDeleteCloudBackupFiles.mock.calls).toEqual([
      ['abcd1234', name, 'keyshare'],
    ]);
  });

  it('reports older keyshare backups it could not remove', async () => {
    mockDeleteCloudBackupFiles.mockRejectedValueOnce(
      new CloudBackupError('network'),
    );
    const store = configureTestStore({WALLET: {keys: {[tssKey.id]: tssKey}}});

    await expect(
      store.dispatch(
        startCloudKeyshareBackup({key: tssKey, password, revokeOlder: true}),
      ),
    ).resolves.toBe(true);
  });
});

describe('encryptKeyshareBackup', () => {
  afterEach(() => jest.restoreAllMocks());

  it('encrypts the backup file with the BWC password encryption at 600,000 iterations', () => {
    const encryptWithPassword = spyOnKeyshareEncryption();

    expect(encryptKeyshareBackup(tssKey, password)).toBe(
      JSON.stringify({ct: 'cipher'}),
    );
    const [, usedPassword, options] = encryptWithPassword.mock.calls[0];
    expect(usedPassword).toBe(password);
    expect(options).toEqual({iter: 600_000});
  });

  it('leaves the private key and its id out when asked', () => {
    const encryptWithPassword = spyOnKeyshareEncryption();

    encryptKeyshareBackup(tssKey, password, {withoutPrivateKey: true});

    expect(JSON.parse(encryptWithPassword.mock.calls[0][0] as string)).toEqual({
      isTSS: true,
      version: 1,
      credentials: [{walletId: 'w-1'}],
    });
  });

  it('saves a key locked with a spending password decrypted and without EDDSA', () => {
    const lockedKey = keyLockedWithSpendingPassword();
    const encryptWithPassword = spyOnKeyshareEncryption();

    encryptKeyshareBackup(lockedKey, password, {
      decryptPassword: spendingPassword,
    });

    const saved = JSON.parse(
      encryptWithPassword.mock.calls[0][0] as string,
    ).key;
    expect(saved).toMatchObject({
      xPrivKey: 'ecdsa-xpriv',
      xPrivKeyEncrypted: null,
      keychain: {
        privateKeyShareEncrypted: null,
        reducedPrivateKeyShareEncrypted: null,
      },
    });
    expect(saved).not.toHaveProperty('xPrivKeyEDDSA');
    expect(saved).not.toHaveProperty('xPrivKeyEDDSAEncrypted');
    expect(saved).not.toHaveProperty('fingerPrintEDDSA');
    expect(Buffer.from(saved.keychain.privateKeyShare.data).toString()).toBe(
      'share',
    );
    expect(lockedKey.methods.isPrivKeyEncrypted()).toBe(true);
    expect(lockedKey.methods.toObj().fingerPrintEDDSA).toBe('efgh5678');
  });

  it('leaves out an EDDSA key kept in plain text', () => {
    const encryptWithPassword = spyOnKeyshareEncryption();
    const plainKey = {
      ...tssKey,
      methods: {
        toObj: () => ({
          xPrivKey: 'ecdsa-xpriv',
          xPrivKeyEDDSA: 'eddsa-xpriv',
          fingerPrintEDDSA: 'efgh5678',
          keychain: {},
        }),
      },
    };

    encryptKeyshareBackup(plainKey, password);

    expect(
      JSON.parse(encryptWithPassword.mock.calls[0][0] as string).key,
    ).toEqual({xPrivKey: 'ecdsa-xpriv', keychain: {}});
  });

  it('refuses to export a key encrypted with a spending password it was not given', () => {
    const lockedKey = keyLockedWithSpendingPassword();
    const encryptWithPassword = spyOnKeyshareEncryption();

    expect(() => encryptKeyshareBackup(lockedKey, password)).toThrow(
      'Key is encrypted, decryptPassword is required',
    );
    expect(encryptWithPassword).not.toHaveBeenCalled();
  });

  it('refuses to export wallet credentials that still hold an encrypted key', () => {
    const encryptWithPassword = spyOnKeyshareEncryption();
    const keyWithEncryptedCredentials = {
      ...tssKey,
      wallets: [
        {
          credentials: {
            toObj: () => ({walletId: 'w-1', xPrivKeyEncrypted: 'cipher'}),
          },
        },
      ],
    };

    expect(() =>
      encryptKeyshareBackup(keyWithEncryptedCredentials, password),
    ).toThrow('Key is encrypted, decryptPassword is required');
    expect(encryptWithPassword).not.toHaveBeenCalled();
  });
});

describe('startRestoreRecoveryPhrase', () => {
  const mnemonic = words.join(' ');
  const mockStartImportMnemonic = startImportMnemonic as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('imports the phrase with every wallet the backup could have had', async () => {
    mockStartImportMnemonic.mockReturnValue(() => Promise.resolve(key));
    const store = configureTestStore({});

    await expect(
      store.dispatch(startRestoreRecoveryPhrase(mnemonic)),
    ).resolves.toBe(key);

    expect(mockStartImportMnemonic).toHaveBeenCalledWith(
      {words: mnemonic},
      {includeTestnetWallets: true, includeLegacyWallets: true},
    );
  });

  it('passes the recovery phrase password and the selected key to the import', async () => {
    mockStartImportMnemonic.mockReturnValue(() => Promise.resolve(key));
    const store = configureTestStore({});

    await store.dispatch(
      startRestoreRecoveryPhrase(mnemonic, 'phrase-pw', 'key-a'),
    );

    expect(mockStartImportMnemonic).toHaveBeenCalledWith(
      {words: mnemonic},
      {
        includeTestnetWallets: true,
        includeLegacyWallets: true,
        passphrase: 'phrase-pw',
        keyId: 'key-a',
      },
    );
  });

  it('passes on the error when the import finds no wallets, without creating a key', async () => {
    const missingWallets = new Error('WALLET_DOES_NOT_EXIST');
    mockStartImportMnemonic.mockReturnValue(() =>
      Promise.reject(missingWallets),
    );
    const store = configureTestStore({});

    await expect(
      store.dispatch(startRestoreRecoveryPhrase(mnemonic)),
    ).rejects.toBe(missingWallets);

    expect(Object.keys(store.getState().WALLET.keys)).toEqual([]);
  });
});

describe('isKeyPassphrase', () => {
  const testPhrase =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
  const fingerPrint = BwcProvider.getInstance().createKey({
    seedType: 'mnemonic',
    seedData: testPhrase,
    passphrase: 'phrase-pw',
  }).fingerPrint;

  it.each([
    ['the password the key was made with', 'phrase-pw', true],
    ['another password', 'other-pw', false],
  ])('accepts %s: %s', (_label, passphrase, matches) => {
    expect(isKeyPassphrase(testPhrase, passphrase, fingerPrint)).toBe(matches);
  });
});

describe('isMissingWalletsError', () => {
  it.each([
    [
      'the BitPay wallet service',
      true,
      () => new (BwcProvider.getInstance().getErrors().WALLET_DOES_NOT_EXIST)(),
    ],
    ['the import', true, () => new Error('WALLET_DOES_NOT_EXIST')],
    ['another failure', false, () => new Error('network down')],
  ])(
    'treats an error from %s as missing wallets: %s',
    (_source, missing, error) => {
      expect(isMissingWalletsError(error())).toBe(missing);
    },
  );
});
