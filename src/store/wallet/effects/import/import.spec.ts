/**
 * Tests for import.ts
 *
 * Strategy:
 *   - normalizeMnemonic   : exported pure function — exhaustive unit tests
 *   - startMigrationMMKVStorage : thunk that reads/writes AsyncStorage (mocked)
 *   - startMigration      : thunk — test the "no directory" / "no keys" early-
 *                           exit paths that trigger navigation without needing BWS
 *   - serverAssistedImport : progress-message queue never delays the result
 *   - getMissingVmAccounts (private) : indirectly via startImportMnemonic flow
 */

import configureTestStore from '@test/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {encode} from 'cbor-x';
import {
  linkTokenToWallet,
  normalizeMnemonic,
  startMigrationMMKVStorage,
  startMigration,
  serverAssistedImport,
  startImportFile,
  startImportMnemonic,
  startImportTSSFile,
  startImportWithDerivationPath,
} from './import';
import {BwcProvider} from '../../../../lib/bwc';
import {
  buildKeyObj,
  findMatchedKeyAndUpdate,
  getKeyForImport,
  getKeyToReplace,
  getMatchedKey,
} from '../../utils/wallet';
import {successImport} from '../../wallet.actions';
import {ongoingProcessManager} from '../../../../managers/OngoingProcessManager';
import {logManager} from '../../../../managers/LogManager';

// ---------------------------------------------------------------------------
// Mocks – must appear before any imports that trigger module evaluation
// ---------------------------------------------------------------------------

jest.mock('../../../../managers/LogManager', () => ({
  logManager: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../../../../managers/TokenManager', () => ({
  tokenManager: {
    getTokenOptions: jest.fn(() => ({tokenOptionsByAddress: {}})),
  },
}));

// mock helper-methods fully to avoid address.ts → BwcProvider chain at module load
jest.mock('../../../../utils/helper-methods', () => ({
  getLastDayTimestampStartOfHourMs: jest.fn(() => Date.now() - 86400000),
  addTokenChainSuffix: jest.fn(
    (addr: string, chain: string) => `${addr}_e.${chain}`,
  ),
  getErrorString: jest.fn((e: unknown) => String(e)),
  createWalletsForAccounts: jest.fn(() => Promise.resolve([])),
  getEvmGasWallets: jest.fn(() => []),
  checkEncryptedKeysForEddsaMigration: jest.fn(() => () => Promise.resolve()),
  hashPinLegacy: jest.fn((arr: string[]) => arr.join('')),
}));

// RNFS – already mocked in test/setup.js (all methods are jest.fn())
// We add exists / readDir / readFile implementations per test
const RNFS = require('react-native-fs');

// react-native-restart
jest.mock('react-native-restart', () => ({restart: jest.fn()}));

// navigationRef
jest.mock('../../../../Root', () => ({
  navigationRef: {navigate: jest.fn(), dispatch: jest.fn()},
}));

// StackActions
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    StackActions: {replace: jest.fn(() => ({type: 'STACK_REPLACE'}))},
  };
});

// BwcProvider – heavy native module
jest.mock('../../../../lib/bwc', () => {
  const instance = {
    getConstants: jest.fn(() => ({})),
    createKey: jest.fn(),
    createTssKey: jest.fn(),
    getClient: jest.fn(),
    getBitcore: jest.fn(() => ({})),
    getBitcoreCash: jest.fn(() => ({})),
    getBitcoreDoge: jest.fn(() => ({})),
    getBitcoreLtc: jest.fn(() => ({})),
    getCore: jest.fn(() => ({})),
  };
  return {
    BwcProvider: {
      getInstance: jest.fn(() => instance),
      API: {serverAssistedImport: jest.fn()},
    },
  };
});

// Status effects (heavy)
jest.mock('../status/status', () => ({
  startUpdateAllKeyAndWalletStatus: jest.fn(() => () => Promise.resolve()),
}));

// Rates effects
jest.mock('../rates/rates', () => ({
  startGetRates: jest.fn(() => () => Promise.resolve({})),
}));

// App effects used by migration
jest.mock('../../../app/app.effects', () => ({
  checkNotificationsPermissions: jest.fn(() => Promise.resolve(false)),
  setNotifications: jest.fn(() => ({type: 'SET_NOTIFICATIONS'})),
  subscribePushNotifications: jest.fn(() => () => Promise.resolve()),
  subscribeEmailNotifications: jest.fn(() => () => Promise.resolve()),
}));

jest.mock('../../../../navigation/tabs/home/components/Wallet', () => ({
  WALLET_DISPLAY_LIMIT: 5,
}));

// Wallet utils – fully mocked to avoid deep transitive imports
jest.mock('../../utils/wallet', () => ({
  buildKeyObj: jest.fn(({key, keyName, wallets}) => ({
    id: key?.id ?? 'readonly',
    keyName,
    wallets,
    methods: key,
    totalBalance: 0,
  })),
  buildMigrationKeyObj: jest.fn(() => ({id: 'migrated-key', wallets: []})),
  buildWalletObj: jest.fn(cred => ({
    ...cred,
    id: cred.walletId,
    keyId: cred.keyId ?? 'readonly',
  })),
  findMatchedKeyAndUpdate: jest.fn(() => ({
    key: {id: 'k1'},
    wallets: [],
    localWallets: [],
    keyName: undefined,
  })),
  getKeyForImport: jest.fn(key => key),
  getKeyToReplace: jest.fn(() => undefined),
  getMatchedKey: jest.fn(() => null),
  getReadOnlyKey: jest.fn(() => null),
  getWalletsToKeep: jest.fn((localWallets, importedWallets) =>
    jest
      .requireActual('../../utils/wallet')
      .getWalletsToKeep(localWallets, importedWallets),
  ),
  isMatch: jest.fn(() => false),
  isMatchedWallet: jest.fn(() => false),
  mapAbbreviationAndName: jest.fn(() => () => ({
    currencyAbbreviation: 'btc',
    currencyName: 'Bitcoin',
  })),
  findKeyByKeyId: jest.fn(() => ({id: 'k1', wallets: []})),
  isCacheKeyStale: jest.fn(() => true),
}));

// currency utils
jest.mock('../../utils/currency', () => ({
  GetName: jest.fn(() => () => 'Bitcoin'),
  IsSegwitCoin: jest.fn(() => false),
  IsERCToken: jest.fn(() => false),
  isSingleAddressChain: jest.fn(() => true),
}));

// MMKV – mock the native module so that `storage = new MMKV()` in store/index.ts works
jest.mock('react-native-mmkv', () => ({
  MMKV: jest.fn().mockImplementation(() => ({
    getString: jest.fn(() => null),
    set: jest.fn(),
    delete: jest.fn(),
    getAllKeys: jest.fn(() => []),
    contains: jest.fn(() => false),
  })),
}));

// ---------------------------------------------------------------------------
// normalizeMnemonic – pure function tests
// ---------------------------------------------------------------------------
describe('normalizeMnemonic', () => {
  it('returns undefined when words is undefined', () => {
    expect(normalizeMnemonic(undefined)).toBeUndefined();
  });

  it('returns the empty string when words is an empty string', () => {
    // normalizeMnemonic checks `!words` — empty string is falsy, returns early with the input
    expect(normalizeMnemonic('')).toBe('');
  });

  it('converts uppercase words to lowercase', () => {
    const result = normalizeMnemonic('ABANDON ABILITY ABLE');
    expect(result).toBe('abandon ability able');
  });

  it('trims leading and trailing whitespace', () => {
    const result = normalizeMnemonic('  abandon ability  ');
    expect(result).toBe('abandon ability');
  });

  it('collapses multiple spaces between words into one', () => {
    const result = normalizeMnemonic('abandon  ability   able');
    expect(result).toBe('abandon ability able');
  });

  it('handles tab characters as word separators', () => {
    const result = normalizeMnemonic('abandon\tability\table');
    expect(result).toBe('abandon ability able');
  });

  it('handles newline characters as word separators', () => {
    const result = normalizeMnemonic('abandon\nability\nable');
    expect(result).toBe('abandon ability able');
  });

  it('handles Japanese ideographic spaces (U+3000) and joins with U+3000', () => {
    const JA_SPACE = '\u3000';
    const result = normalizeMnemonic(
      `\u3042\u3070\u3093${JA_SPACE}\u304f\u308b\u307e${JA_SPACE}\u3048\u3093`,
    );
    expect(result).toContain(JA_SPACE);
  });

  it('returns the same single word trimmed and lowercased', () => {
    expect(normalizeMnemonic('  ABANDON  ')).toBe('abandon');
  });

  it('preserves normal 12-word mnemonic with single spaces', () => {
    const mnemonic =
      'abandon ability able about above absent absorb abstract absurd abuse access accident';
    expect(normalizeMnemonic(mnemonic)).toBe(mnemonic);
  });

  it('normalizes a 12-word mnemonic with mixed case and extra spaces', () => {
    const input =
      '  ABANDON  ABILITY   ABLE  ABOUT  ABOVE  ABSENT  ABSORB  ABSTRACT  ABSURD  ABUSE  ACCESS  ACCIDENT  ';
    const expected =
      'abandon ability able about above absent absorb abstract absurd abuse access accident';
    expect(normalizeMnemonic(input)).toBe(expected);
  });

  it('handles a string that has no spaces gracefully (single-word passphrase)', () => {
    expect(normalizeMnemonic('singleword')).toBe('singleword');
  });

  it('returns words when the input has no indexOf method (e.g. number-like)', () => {
    // normalizeMnemonic guards: if (!words.indexOf) return words
    const fakeWords: any = 12345;
    expect(normalizeMnemonic(fakeWords)).toBe(12345);
  });
});

// ---------------------------------------------------------------------------
// startMigrationMMKVStorage – AsyncStorage-backed thunk
// ---------------------------------------------------------------------------
describe('linkTokenToWallet', () => {
  const makeWallet = (walletId: string, tokenAddress?: string): any => ({
    credentials: {
      walletId,
      ...(tokenAddress ? {token: {address: tokenAddress}} : {}),
    },
  });

  it('links an EVM token wallet to the wallet it belongs to', () => {
    const baseWallet = makeWallet('wallet-1');
    const tokenWallet = makeWallet('wallet-1-0xtoken', '0xtoken');

    linkTokenToWallet([tokenWallet], [baseWallet, tokenWallet]);

    expect(baseWallet.tokens).toEqual(['wallet-1-0xtoken']);
  });

  it('links an SVM token wallet, whose mint is not 0x prefixed', () => {
    const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const baseWallet = makeWallet('wallet-1');
    const tokenWallet = makeWallet(`wallet-1-${mint}`, mint);

    linkTokenToWallet([tokenWallet], [baseWallet, tokenWallet]);

    expect(baseWallet.tokens).toEqual([`wallet-1-${mint}`]);
  });

  it('links a token of a multisig wallet to the multisig wallet, not to the wallet it derives from', () => {
    const baseWallet = makeWallet('wallet-1');
    const multisigWallet = makeWallet('wallet-1-0xmultisig');
    const tokenWallet = makeWallet('wallet-1-0xmultisig-0xtoken', '0xtoken');

    linkTokenToWallet([tokenWallet], [baseWallet, multisigWallet, tokenWallet]);

    expect(multisigWallet.tokens).toEqual(['wallet-1-0xmultisig-0xtoken']);
    expect(baseWallet.tokens).toBeUndefined();
  });

  it('leaves wallets untouched when the token carries no address', () => {
    const baseWallet = makeWallet('wallet-1');
    const tokenWallet = makeWallet('wallet-1-0xtoken');

    linkTokenToWallet([tokenWallet], [baseWallet, tokenWallet]);

    expect(baseWallet.tokens).toBeUndefined();
  });
});

describe('startMigrationMMKVStorage', () => {
  const {storage} = require('../../../index');
  const RNRestart = require('react-native-restart');
  beforeEach(() => {
    jest.clearAllMocks();
    require('../../../vault-storage').activateVaultStorage();
  });
  it('satisfies the existing UI gate from committed activation without touching old sources', async () => {
    const store = configureTestStore({});
    await store.dispatch(startMigrationMMKVStorage());
    expect((store.getState() as any).APP.migrationMMKVStorageComplete).toBe(
      true,
    );
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();
    expect(AsyncStorage.getAllKeys).not.toHaveBeenCalled();
    expect(AsyncStorage.multiRemove).not.toHaveBeenCalled();
    expect(storage.set).not.toHaveBeenCalled();
    expect(RNRestart.restart).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// startMigration – early-exit paths that don't need real BWS data
// ---------------------------------------------------------------------------
describe('startMigration – early-exit paths', () => {
  const {navigationRef} = require('../../../../Root');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('navigates to OnboardingStart when cordova directory does not exist', async () => {
    (RNFS.exists as jest.Mock).mockResolvedValueOnce(false);
    const store = configureTestStore({});
    await store.dispatch(startMigration());
    expect(navigationRef.dispatch).toHaveBeenCalled();
  });

  it('navigates to OnboardingStart when key file is not found in directory', async () => {
    (RNFS.exists as jest.Mock).mockResolvedValueOnce(true);
    // readDir returns a list without a 'keys' file
    (RNFS.readDir as jest.Mock).mockResolvedValueOnce([{name: 'profile'}]);
    const store = configureTestStore({});
    await store.dispatch(startMigration());
    expect(navigationRef.dispatch).toHaveBeenCalled();
  });

  it('navigates to OnboardingStart when keys file is empty array', async () => {
    (RNFS.exists as jest.Mock).mockResolvedValueOnce(true);
    (RNFS.readDir as jest.Mock).mockResolvedValueOnce([
      {name: 'keys'},
      {name: 'profile'},
    ]);
    (RNFS.readFile as jest.Mock)
      .mockResolvedValueOnce('[]') // keys file → empty array
      .mockResolvedValueOnce('{"credentials":[]}'); // profile file
    const store = configureTestStore({});
    await store.dispatch(startMigration());
    expect(navigationRef.dispatch).toHaveBeenCalled();
  });

  it('resolves without throwing even when RNFS.exists rejects', async () => {
    (RNFS.exists as jest.Mock).mockRejectedValueOnce(new Error('fs error'));
    const store = configureTestStore({});
    // startMigration catches errors and resolves
    await expect(store.dispatch(startMigration())).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// serverAssistedImport – progress messages are paced but never delay the result
// ---------------------------------------------------------------------------

describe('serverAssistedImport – progress queue', () => {
  const bwcImport = BwcProvider.API.serverAssistedImport as jest.Mock;
  let emitter: any;
  let show: jest.SpyInstance;

  const wallet = (walletId: string, copayerId?: string) => ({
    credentials: {walletId, copayerId},
  });

  beforeEach(() => {
    jest.useFakeTimers();
    show = jest.spyOn(ongoingProcessManager, 'show').mockImplementation();
    bwcImport.mockImplementation((_opts, _clientOpts, events) => {
      emitter = events;
    });
  });

  afterEach(() => {
    show.mockRestore();
    bwcImport.mockReset();
    jest.useRealTimers();
  });

  const emitProgress = () => {
    emitter.emit('findingCopayers', 16);
    emitter.emit('foundCopayers', 2);
    emitter.emit('findingCopayers', 2);
    emitter.emit('foundCopayers', 0);
    emitter.emit('gettingStatuses');
    emitter.emit('gatheringWalletsInfos', 2);
  };

  it('paces queued messages one per second while the import runs', () => {
    serverAssistedImport({words: 'w'});
    emitProgress();

    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenLastCalledWith('findingCopayers', expect.anything());
    jest.advanceTimersByTime(1000);
    expect(show).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenLastCalledWith('foundCopayers', expect.anything());
  });

  it('resolves on done without waiting for queued messages', async () => {
    const result = serverAssistedImport({words: 'w'});
    emitProgress();
    const first = wallet('a', 'c1');
    const second = wallet('b', 'c2');
    emitter.emit('done', {key: {id: 'k'}, clients: [first, first, second]});

    await expect(result).resolves.toEqual({
      key: {id: 'k'},
      wallets: [first, second],
    });
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('leaves out a second copayer of a wallet instead of failing the import or sync', async () => {
    const result = serverAssistedImport({words: 'w'});
    emitter.emit('done', {
      key: {id: 'k'},
      clients: [wallet('a', 'c1'), wallet('a', 'c2'), wallet('b', 'c1')],
    });

    await expect(result).resolves.toEqual({
      key: {id: 'k'},
      wallets: [wallet('a', 'c1'), wallet('b', 'c1')],
    });
  });

  it('shows no queued message after done, so the modal cannot reappear', async () => {
    const result = serverAssistedImport({words: 'w'});
    emitProgress();
    emitter.emit('done', {key: {id: 'k'}, clients: [wallet('a')]});
    await result;

    emitter.emit('gettingStatuses');
    jest.advanceTimersByTime(60000);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('rejects on error without waiting for queued messages', async () => {
    const result = serverAssistedImport({words: 'w'});
    emitProgress();
    emitter.emit('error', new Error('boom'));

    await expect(result).rejects.toThrow('boom');
    jest.advanceTimersByTime(60000);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('still rejects with WALLET_DOES_NOT_EXIST when nothing was found', async () => {
    const result = serverAssistedImport({words: 'w'});
    emitter.emit('done', {key: {id: 'k'}, clients: []});

    await expect(result).rejects.toThrow('WALLET_DOES_NOT_EXIST');
  });
});

const makeImportWallet = (walletId: string, keyId: string) => ({
  id: walletId,
  keyId,
  credentials: {walletId, keyId, copayerId: 'c1', coin: 'btc', chain: 'btc'},
});

describe('startImportMnemonic – key already on the phone', () => {
  const bwcImport = BwcProvider.API.serverAssistedImport as jest.Mock;

  afterEach(() => {
    bwcImport.mockReset();
  });

  it('keeps the cloud backup date of the key it updates', async () => {
    bwcImport.mockImplementation((_opts, _clientOpts, events) =>
      events.emit('done', {
        key: {id: 'k1'},
        clients: [{credentials: {walletId: 'a'}}],
      }),
    );
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {k1: {id: 'k1', wallets: [], cloudBackupTimestamp: 123}},
      },
    } as any);

    await store.dispatch(startImportMnemonic({words: 'w'}, {}));

    expect(store.getState().WALLET.keys.k1.cloudBackupTimestamp).toBe(123);
  });

  it('rejects a phrase for another key when replacing the selected key', async () => {
    bwcImport.mockImplementation((_opts, _clientOpts, events) =>
      events.emit('done', {
        key: {id: 'k1'},
        clients: [{credentials: {walletId: 'a'}}],
      }),
    );
    const initialState = configureTestStore({}).getState();
    const keyA = {id: 'key-a', wallets: []};
    const keyB = {id: 'k1', wallets: []};
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': keyA, k1: keyB},
      },
    } as any);

    await expect(
      store.dispatch(startImportMnemonic({words: 'w'}, {keyId: 'key-a'})),
    ).rejects.toThrow('Incorrect recovery phrase');

    expect(store.getState().WALLET.keys).toEqual({'key-a': keyA, k1: keyB});
  });

  it('keeps the key it replaces when the import fails', async () => {
    bwcImport.mockImplementation((_opts, _clientOpts, events) =>
      events.emit('done', {
        key: {id: 'k1'},
        clients: [{credentials: {walletId: 'a'}}],
      }),
    );
    (getKeyToReplace as jest.Mock).mockReturnValueOnce({
      id: 'key-a',
      wallets: [],
    });
    (buildKeyObj as jest.Mock).mockImplementationOnce(() => {
      throw new Error('build failed');
    });
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': {id: 'key-a', wallets: []}},
      },
    } as any);

    await expect(
      store.dispatch(startImportMnemonic({words: 'w'}, {keyId: 'key-a'})),
    ).rejects.toThrow('build failed');
    expect((store.getState() as any).WALLET.keys['key-a']).toBeDefined();
  });

  it('keeps the wallets of the local key that the server did not return', async () => {
    const keyA = {
      id: 'key-a',
      keyName: 'Savings',
      totalBalance: 75,
      wallets: [makeImportWallet('w1', 'key-a')],
    };
    const keyB = {id: 'key-b', wallets: [makeImportWallet('wb', 'key-b')]};
    const kept = makeImportWallet('wa', 'key-a');
    const updatedKeyA = {...keyA, wallets: [...keyA.wallets, kept]};
    let finishImport!: () => void;
    bwcImport.mockImplementation((_opts, _clientOpts, events) => {
      finishImport = () =>
        events.emit('done', {
          key: {id: 'k1'},
          clients: [makeImportWallet('w1', 'k1')],
        });
    });
    (getKeyToReplace as jest.Mock).mockImplementationOnce(
      (_key, keys, keyId) => keys[keyId],
    );
    (findMatchedKeyAndUpdate as jest.Mock).mockImplementationOnce(
      (_wallets, _key, _keys, keyToReplace) => ({
        key: {id: keyToReplace.id},
        wallets: [makeImportWallet('w1', keyToReplace.id)],
        localWallets: keyToReplace.wallets.slice(1),
        keyName: keyToReplace.keyName,
      }),
    );

    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': keyA, 'key-b': keyB},
        portfolioBalance: {current: 100, lastDay: 100, previous: 0},
      },
    } as any);

    const result = store.dispatch(
      startImportMnemonic({words: 'w'}, {keyId: 'key-a'}),
    );
    store.dispatch(successImport({key: updatedKeyA as any}));
    finishImport();
    const key = await result;

    expect(key.id).toBe('key-a');
    expect(key.keyName).toBe('Savings');
    expect(key.wallets[0].keyId).toBe('key-a');
    expect(key.wallets[0].credentials.keyId).toBe('key-a');
    expect(key.wallets[1]).toBe(kept);
    expect(store.getState().WALLET.keys['key-a']).toBe(key);
    expect(store.getState().WALLET.keys['key-b']).toBe(keyB);
    expect(store.getState().WALLET.portfolioBalance.current).toBe(25);
  });
});

describe('startImportFile', () => {
  const bwc = BwcProvider.getInstance() as any;
  const file = JSON.stringify({
    key: {},
    credentials: {
      walletId: 'w1',
      copayerId: 'c1',
      keyId: 'file-key',
      n: 1,
      coin: 'btc',
      chain: 'btc',
    },
  });

  beforeEach(() => {
    bwc.createKey.mockReturnValue({
      id: 'file-key',
      fingerPrint: 'file-fp',
      fingerPrintEDDSA: 'e',
      isPrivKeyEncrypted: () => false,
      toObj: () => ({}),
    });
    bwc.getClient.mockReturnValue({
      fromString(text: string) {
        this.credentials = JSON.parse(text);
      },
    });
  });

  afterEach(() => {
    bwc.createKey.mockReset();
    bwc.getClient.mockReset();
  });

  it('adds the wallet to the key it belongs to, with that key’s name and cloud backup date', async () => {
    const localKey = {
      id: 'local-1',
      keyName: 'Main',
      wallets: [],
      methods: {id: 'local-1'},
      cloudBackupTimestamp: 100,
    };
    (getMatchedKey as jest.Mock).mockReturnValueOnce(localKey);
    (getKeyForImport as jest.Mock).mockReturnValueOnce(localKey.methods);

    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'local-1': localKey}},
    } as any);
    const key = await store.dispatch(startImportFile(file, {}));

    expect(getKeyForImport).toHaveBeenLastCalledWith(
      expect.objectContaining({id: 'file-key'}),
      expect.any(Array),
      undefined,
      localKey,
    );
    expect(key.wallets[0].keyId).toBe('local-1');
    expect(key.wallets[0].credentials.keyId).toBe('local-1');
    expect(buildKeyObj).toHaveBeenLastCalledWith(
      expect.objectContaining({keyName: 'Main'}),
    );
    expect(key.cloudBackupTimestamp).toBe(100);
    expect(store.getState().WALLET.keys['local-1']).toBe(key);
  });

  it('imports the file into the key it replaces, with that key’s id and wallets', async () => {
    const keyB = {
      id: 'file-key',
      wallets: [makeImportWallet('w1', 'file-key')],
    };
    const kept = makeImportWallet('wa', 'key-a');
    const keyA = {
      id: 'key-a',
      totalBalance: 75,
      wallets: [makeImportWallet('w1', 'key-a'), kept],
    };
    (getMatchedKey as jest.Mock).mockClear();
    (getKeyToReplace as jest.Mock).mockImplementationOnce(
      (_key, keys, keyId) => keys[keyId],
    );
    (getKeyForImport as jest.Mock).mockReturnValueOnce({id: 'key-a'});
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': keyA, 'file-key': keyB},
        portfolioBalance: {current: 100, lastDay: 100, previous: 0},
      },
    } as any);

    const key = await store.dispatch(startImportFile(file, {keyId: 'key-a'}));

    expect(getMatchedKey).not.toHaveBeenCalled();
    expect(getKeyForImport).toHaveBeenLastCalledWith(
      expect.objectContaining({id: 'file-key'}),
      expect.any(Array),
      keyA,
      undefined,
    );
    expect(key.id).toBe('key-a');
    expect(key.wallets[0].id).toBe('w1');
    expect(key.wallets[0].keyId).toBe('key-a');
    expect(key.wallets[0].credentials.keyId).toBe('key-a');
    expect(key.wallets[1]).toBe(kept);
    expect(store.getState().WALLET.keys['key-a']).toBe(key);
    expect(store.getState().WALLET.keys['file-key']).toBe(keyB);
    expect(store.getState().WALLET.portfolioBalance.current).toBe(25);
  });

  it('rejects a file for another key when replacing the selected key', async () => {
    const keyA = {id: 'key-a', wallets: []};
    const keyB = {id: 'file-key', wallets: []};
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': keyA, 'file-key': keyB},
      },
    } as any);

    await expect(
      store.dispatch(startImportFile(file, {keyId: 'key-a'})),
    ).rejects.toThrow('Could not update wallet');

    expect(store.getState().WALLET.keys).toEqual({
      'key-a': keyA,
      'file-key': keyB,
    });
  });

  it('rejects a file whose declared fingerprint does not match its private key', async () => {
    const provider = jest
      .requireActual('../../../../lib/bwc')
      .BwcProvider.getInstance();
    const original = provider.createKey({seedType: 'new'});
    const backup = JSON.parse(file);
    backup.key = {...original.toObj(), fingerPrint: 'invalid'};
    bwc.createKey.mockImplementation(provider.createKey);
    const store = configureTestStore({});

    await expect(
      store.dispatch(startImportFile(JSON.stringify(backup), {})),
    ).rejects.toThrow('Could not update wallet');
    expect(store.getState().WALLET.keys[original.id]).toBeUndefined();
  });

  it('keeps the wallet of a file without a private key read-only', async () => {
    const {credentials} = JSON.parse(file);
    delete credentials.keyId;

    const key = await configureTestStore({}).dispatch(
      startImportFile(JSON.stringify({credentials}), {}),
    );

    expect(key.wallets[0].keyId).toBe('readonly');
    expect(key.wallets[0].credentials.keyId).toBeUndefined();
  });

  it('derives the fingerprint for an older file before selecting the key to replace', async () => {
    const fileKey = {
      id: 'file-key',
      fingerPrint: undefined as string | undefined,
      fingerPrintEDDSA: 'e',
      isPrivKeyEncrypted: () => false,
      toObj: () => ({xPrivKey: 'legacy-key-material'}),
      get() {
        this.fingerPrint = 'legacy-fp';
      },
    };
    bwc.createKey.mockReturnValueOnce(fileKey);
    const keyA = {id: 'key-a', totalBalance: 0, wallets: []};
    (getKeyToReplace as jest.Mock).mockImplementationOnce((key, keys) =>
      key.fingerPrint === 'legacy-fp' ? keys['key-a'] : undefined,
    );
    (getKeyForImport as jest.Mock).mockReturnValueOnce({id: 'key-a'});
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'key-a': keyA}},
    } as any);

    const key = await store.dispatch(startImportFile(file, {keyId: 'key-a'}));

    expect(store.getState().WALLET.keys['key-a']).toBe(key);
  });

  it('keeps the selected key if the file still needs a spending password', async () => {
    bwc.createKey.mockReturnValueOnce({
      id: 'file-key',
      fingerPrint: 'file-fp',
      fingerPrintEDDSA: 'e',
      isPrivKeyEncrypted: () => true,
      toObj: () => ({}),
    });
    const keyA = {id: 'key-a', wallets: []};
    (getKeyToReplace as jest.Mock).mockReturnValueOnce(keyA);
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'key-a': keyA}},
    } as any);

    await expect(
      store.dispatch(startImportFile(file, {keyId: 'key-a'})),
    ).rejects.toThrow('Could not update wallet');

    expect(store.getState().WALLET.keys['key-a']).toBe(keyA);
  });

  it('keeps the local credentials if a replacement contains a different copayer for the same wallet', async () => {
    const kept = makeImportWallet('w1', 'key-a');
    kept.credentials.copayerId = 'c2';
    const keyA = {id: 'key-a', wallets: [kept]};
    (getKeyToReplace as jest.Mock).mockReturnValueOnce(keyA);
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'key-a': keyA}},
    } as any);

    await expect(
      store.dispatch(startImportFile(file, {keyId: 'key-a'})),
    ).rejects.toThrow('Copayer data mismatch');

    expect(store.getState().WALLET.keys['key-a']).toBe(keyA);
    expect(kept.credentials.copayerId).toBe('c2');
  });

  it('keeps the key it replaces when the import fails', async () => {
    const keyA = {id: 'key-a', wallets: [], totalBalance: 75};
    (getKeyToReplace as jest.Mock).mockReturnValueOnce(keyA);
    (buildKeyObj as jest.Mock).mockImplementationOnce(() => {
      throw new Error('build failed');
    });
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'key-a': keyA}},
    } as any);

    await expect(
      store.dispatch(startImportFile(file, {keyId: 'key-a'})),
    ).rejects.toThrow('build failed');
    expect(store.getState().WALLET.keys['key-a']).toBe(keyA);
  });
});

describe('startImportTSSFile', () => {
  const bwc = BwcProvider.getInstance() as any;
  const backup = JSON.stringify({
    isTSS: true,
    key: {},
    credentials: [{walletId: 'w1'}],
  });
  const publicKey = Buffer.alloc(33, 2);
  const rootChainCode = Buffer.alloc(32, 3);
  const usableKeychain = {
    privateKeyShare: encode({
      public_key: publicKey,
      root_chain_code: rootChainCode,
    }),
    commonKeyChain: publicKey.toString('hex') + rootChainCode.toString('hex'),
  };
  const mockTssKey = (props = {}) => {
    const tssKey = {
      id: 'tss-1',
      metadata: {partyId: 0, n: 2},
      keychain: usableKeychain,
      toObj() {
        return {
          mnemonic: 'party phrase',
          keychain: this.keychain,
          metadata: this.metadata,
        };
      },
      addKeyByAlgorithm: jest.fn(),
      ...props,
    };
    bwc.createTssKey.mockReturnValue(tssKey);
    return tssKey;
  };

  beforeEach(() => {
    bwc.getClient.mockReturnValue({
      credentials: makeImportWallet('w1', 'tss-1').credentials,
      openWallet: (_opts: unknown, cb: Function) => cb(null, {}),
      getStatus: (_opts: unknown, cb: Function) => cb(null, {wallet: {}}),
    });
  });

  it.each([
    {keychain: {}},
    {keychain: {privateKeyShare: 'unexpected share format'}},
    {keychain: {...usableKeychain, privateKeyShareEncrypted: 'encrypted'}},
    {keychain: {...usableKeychain, commonKeyChain: 'common-keychain'}},
    {
      keychain: {
        ...usableKeychain,
        privateKeyShare: encode({
          public_key: Buffer.alloc(33, 4),
          root_chain_code: rootChainCode,
        }),
      },
    },
    {keychain: {...usableKeychain, privateKeyShare: Buffer.from('not cbor')}},
    {metadata: {partyId: 2, n: 2}},
  ])(
    'keeps the selected TSS key if the file lacks a usable keyshare (%j)',
    async props => {
      mockTssKey(props);
      const keyA = {id: 'key-a', totalBalance: 0, wallets: []};
      (getKeyToReplace as jest.Mock).mockReturnValueOnce(keyA);
      const initialState = configureTestStore({}).getState();
      const store = configureTestStore({
        WALLET: {...initialState.WALLET, keys: {'key-a': keyA}},
      } as any);

      await expect(
        store.dispatch(startImportTSSFile(backup, {keyId: 'key-a'})),
      ).rejects.toThrow('Invalid TSS backup file format.');

      expect(store.getState().WALLET.keys['key-a']).toBe(keyA);
      (getKeyToReplace as jest.Mock).mockReset();
    },
  );

  afterEach(() => {
    bwc.createTssKey.mockReset();
    bwc.getClient.mockReset();
  });

  it.each([false, true])(
    'links the restored token to its base wallet (already on the phone: %s)',
    async existing => {
      mockTssKey();
      const store = configureTestStore({});
      const base = makeImportWallet('w1', 'tss-1');
      base.credentials.chain = 'eth';
      base.credentials.coin = 'eth';
      const token = {
        ...base.credentials,
        coin: 'usdc',
        walletId: 'w1-0xtoken',
        token: {address: '0xtoken'},
      };
      if (existing) {
        (getMatchedKey as jest.Mock).mockReturnValueOnce({
          id: 'tss-1',
          wallets: [base],
        });
      }
      const credentials = existing ? [token] : [base.credentials, token];
      bwc.getClient.mockImplementation((raw: string) => ({
        credentials: JSON.parse(raw),
        openWallet: (_opts: unknown, cb: Function) => cb(null, {}),
        getStatus: (_opts: unknown, cb: Function) => cb(null, {wallet: {}}),
      }));

      await store.dispatch(
        startImportTSSFile(JSON.stringify({isTSS: true, key: {}, credentials})),
      );

      const key = store.getState().WALLET.keys['tss-1'];
      expect(key.wallets.find(wallet => wallet.id === 'w1')?.tokens).toEqual([
        token.walletId,
      ]);
      expect(base).not.toHaveProperty('tokens');
    },
  );

  it('names a new TSS key like a newly created one', async () => {
    mockTssKey();

    await configureTestStore({}).dispatch(startImportTSSFile(backup));

    expect(buildKeyObj).toHaveBeenLastCalledWith(
      expect.objectContaining({keyName: 'My TSSKey'}),
    );
  });

  it('adds back the EDDSA key that keyshare backups leave out', async () => {
    const tssKey = mockTssKey();

    await configureTestStore({}).dispatch(startImportTSSFile(backup));

    expect(tssKey.addKeyByAlgorithm).toHaveBeenCalledWith('EDDSA');
  });

  it('keeps the EDDSA key an older backup already has', async () => {
    const tssKey = mockTssKey({fingerPrintEDDSA: 'eddsa-id'});

    await configureTestStore({}).dispatch(startImportTSSFile(backup));

    expect(tssKey.addKeyByAlgorithm).not.toHaveBeenCalled();
  });

  it('does not derive EDDSA from the ECDSA key of a backup without a phrase', async () => {
    const tssKey = mockTssKey({toObj: () => ({mnemonic: null})});

    await configureTestStore({}).dispatch(startImportTSSFile(backup));

    expect(tssKey.addKeyByAlgorithm).not.toHaveBeenCalled();
  });

  it('keeps the cloud backup date of the TSS key it adds wallets to', async () => {
    mockTssKey();
    (getMatchedKey as jest.Mock).mockReturnValueOnce({
      id: 'local-1',
      keyName: 'Shared',
      wallets: [],
      methods: {id: 'local-1'},
      cloudBackupTimestamp: 100,
    });

    const key = await configureTestStore({}).dispatch(
      startImportTSSFile(backup),
    );

    expect(buildKeyObj).toHaveBeenLastCalledWith(
      expect.objectContaining({keyName: 'Shared'}),
    );
    expect(key.cloudBackupTimestamp).toBe(100);
  });

  it('keeps the name and cloud backup date of the key it replaces to clear its encrypt password', async () => {
    mockTssKey();
    const keyA = {
      id: 'key-a',
      keyName: 'Savings',
      wallets: [],
      totalBalance: 0,
      cloudBackupTimestamp: 100,
    };
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'key-a': keyA}},
    } as any);
    (getKeyToReplace as jest.Mock).mockReturnValueOnce(keyA);
    (getKeyForImport as jest.Mock).mockReturnValueOnce({id: 'key-a'});

    const key = await store.dispatch(
      startImportTSSFile(backup, {keyId: 'key-a'}),
    );

    expect(store.getState().WALLET.keys['key-a']).toBe(key);
    expect(key.keyName).toBe('Savings');
    expect(key.cloudBackupTimestamp).toBe(100);
  });

  it('keeps the key it replaces when the import fails', async () => {
    mockTssKey();
    (getKeyToReplace as jest.Mock).mockReturnValueOnce({
      id: 'key-a',
      keyName: 'Savings',
      wallets: [],
    });
    (buildKeyObj as jest.Mock).mockImplementationOnce(() => {
      throw new Error('build failed');
    });
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': {id: 'key-a', wallets: []}},
      },
    } as any);

    await expect(
      store.dispatch(startImportTSSFile(backup, {keyId: 'key-a'})),
    ).rejects.toThrow('build failed');
    expect((store.getState() as any).WALLET.keys['key-a']).toBeDefined();
  });

  it('imports the backup into the key it replaces, with that key’s id and wallets', async () => {
    mockTssKey();
    const keyB = {
      id: 'tss-1',
      wallets: [makeImportWallet('w1', 'tss-1')],
    };
    const kept = makeImportWallet('wa', 'key-a');
    const keyA = {
      id: 'key-a',
      totalBalance: 75,
      wallets: [makeImportWallet('w1', 'key-a'), kept],
    };
    (getMatchedKey as jest.Mock).mockClear();
    (getKeyToReplace as jest.Mock).mockImplementationOnce(
      (_key, keys, keyId) => keys[keyId],
    );
    (getKeyForImport as jest.Mock).mockReturnValueOnce({id: 'key-a'});
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': keyA, 'tss-1': keyB},
        portfolioBalance: {current: 100, lastDay: 100, previous: 0},
      },
    } as any);

    const key = await store.dispatch(
      startImportTSSFile(backup, {keyId: 'key-a'}),
    );

    expect(getMatchedKey).not.toHaveBeenCalled();
    expect(getKeyForImport).toHaveBeenLastCalledWith(
      expect.objectContaining({id: 'tss-1'}),
      expect.any(Array),
      keyA,
      undefined,
    );
    expect(key.id).toBe('key-a');
    expect(key.wallets[0].id).toBe('w1');
    expect(key.wallets[0].keyId).toBe('key-a');
    expect(key.wallets[0].credentials.keyId).toBe('key-a');
    expect(key.wallets[1]).toBe(kept);
    expect(store.getState().WALLET.keys['key-a']).toBe(key);
    expect(store.getState().WALLET.keys['tss-1']).toBe(keyB);
    expect(store.getState().WALLET.portfolioBalance.current).toBe(25);
  });

  it('moves the new wallets of the backup to the key it adds them to, and leaves that key’s wallets as they are', async () => {
    mockTssKey();
    const localWallet = {
      ...makeImportWallet('w2', 'local-1'),
      walletName: 'Renamed',
      hideWallet: true,
    };
    const before = JSON.parse(JSON.stringify(localWallet));
    const localKey = {
      id: 'local-1',
      wallets: [localWallet],
      methods: {id: 'local-1'},
    };
    (getMatchedKey as jest.Mock).mockReturnValueOnce(localKey);
    (getKeyForImport as jest.Mock).mockReturnValueOnce(localKey.methods);
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {...initialState.WALLET, keys: {'local-1': localKey}},
    } as any);

    const key = await store.dispatch(startImportTSSFile(backup));

    expect(key.wallets[0].keyId).toBe('local-1');
    expect(key.wallets[0].credentials.keyId).toBe('local-1');
    expect(key.wallets[1]).toBe(localWallet);
    expect(localWallet).toEqual(before);
    expect(store.getState().WALLET.keys['local-1']).toBe(key);
  });

  it('rejects a backup for another key when replacing the selected key', async () => {
    mockTssKey();
    const keyA = {id: 'key-a', wallets: []};
    const keyB = {id: 'tss-1', wallets: []};
    const initialState = configureTestStore({}).getState();
    const store = configureTestStore({
      WALLET: {
        ...initialState.WALLET,
        keys: {'key-a': keyA, 'tss-1': keyB},
      },
    } as any);

    await expect(
      store.dispatch(startImportTSSFile(backup, {keyId: 'key-a'})),
    ).rejects.toThrow('Could not update wallet');

    expect(store.getState().WALLET.keys).toEqual({
      'key-a': keyA,
      'tss-1': keyB,
    });
  });

  it('imports the key even if the EDDSA key cannot be added', async () => {
    mockTssKey({
      addKeyByAlgorithm: jest.fn(() => {
        throw new Error('Password is required for encrypted content');
      }),
    });

    await configureTestStore({}).dispatch(startImportTSSFile(backup));

    expect(buildKeyObj).toHaveBeenLastCalledWith(
      expect.objectContaining({keyName: 'My TSSKey'}),
    );
  });
});

describe('startImportWithDerivationPath – logging', () => {
  const createKey = BwcProvider.getInstance().createKey as jest.Mock;
  const phrase = 'secret-word '.repeat(12).trim();
  const passphrase = 'my-bip39-passphrase';
  const opts = {
    coin: 'btc',
    chain: 'btc',
    networkName: 'livenet',
    derivationStrategy: 'BIP44',
    account: 0,
    n: 1,
    passphrase,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    createKey.mockImplementation(() => {
      throw new Error('INVALID_BACKUP');
    });
  });

  afterEach(() => {
    createKey.mockReset();
  });

  const loggedText = () =>
    JSON.stringify(
      Object.values(logManager).flatMap(fn => (fn as jest.Mock).mock.calls),
    );

  it('logs only the derivation fields for a recovery phrase', async () => {
    const store = configureTestStore({});

    await expect(
      store.dispatch(startImportWithDerivationPath({words: phrase}, {...opts})),
    ).rejects.toThrow('INVALID_BACKUP');

    expect(logManager.info).toHaveBeenCalledWith(
      'Importing Wallet with derivation path: {"coin":"btc","chain":"btc","networkName":"livenet","derivationStrategy":"BIP44","account":0,"n":1}',
    );
    expect(loggedText()).not.toContain(passphrase);
    expect(loggedText()).not.toContain('secret-word');
  });

  it('does not log the extended private key', async () => {
    const xPrivKey =
      'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi';
    const store = configureTestStore({});

    await expect(
      store.dispatch(startImportWithDerivationPath({xPrivKey}, {...opts})),
    ).rejects.toThrow('INVALID_BACKUP');

    expect(loggedText()).not.toContain(passphrase);
    expect(loggedText()).not.toContain(xPrivKey.slice(0, 12));
  });
});
