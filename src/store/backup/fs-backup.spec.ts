/**
 * Tests for src/store/backup/fs-backup.ts
 *
 * react-native-fs is fully mocked in test/setup.js (all methods are jest.fn()).
 * Sentry is also mocked in setup.js.
 *
 * The module has a module-level `cachedBackupExists` boolean. We use
 * jest.isolateModules (with helper-methods mocked to avoid the bwc/bitcore
 * chain) to get a fresh module instance per-test.
 */
import RNFS from 'react-native-fs';
import * as Sentry from '@sentry/react-native';

// Mock only what fs-backup needs from helper-methods. Using requireActual here
// would pull in the bwc/bitcore-lib chain and cause duplicate-instance errors
// when jest.isolateModules re-requires the module.
jest.mock('../../utils/helper-methods', () => ({
  getErrorString: jest.fn((err: any) =>
    err instanceof Error ? err.message : String(err),
  ),
  sleep: jest.fn(() => Promise.resolve()),
}));

// Mock LogActions and initLogs so the module loads without a Redux store
jest.mock('../../store/log', () => ({
  LogActions: {
    persistLog: jest.fn(a => a),
    error: jest.fn((msg: string) => ({type: 'LOG/ERROR', payload: msg})),
  },
}));

jest.mock('../../store/log/initLogs', () => ({
  add: jest.fn(),
}));

const mockedRNFS = RNFS as jest.Mocked<typeof RNFS>;

// ─────────────────────────────────────────────────────────────────────────────
// Helper: in-memory fs reproducing the native semantics this module has to
// survive — Android writeFile ENOENTs when the parent directory is gone, and
// iOS moveFile refuses to overwrite an existing destination (Android renameTo
// does overwrite, so these tests hold the stricter platform to account).
// ─────────────────────────────────────────────────────────────────────────────
type Entry = 'dir' | 'final' | 'bak' | 'tmp';

const entryOf = (path: string): Entry =>
  path.endsWith('.tmp')
    ? 'tmp'
    : path.endsWith('.bak')
      ? 'bak'
      : path.endsWith('.json')
        ? 'final'
        : 'dir';

function mockFs(initial: Entry[] = []): Map<Entry, string> {
  const fs = new Map<Entry, string>(initial.map(e => [e, `stale-${e}`]));

  (mockedRNFS.exists as jest.Mock).mockImplementation((path: string) =>
    Promise.resolve(fs.has(entryOf(path))),
  );
  (mockedRNFS.mkdir as jest.Mock).mockImplementation((path: string) => {
    fs.set(entryOf(path), '');
    return Promise.resolve();
  });
  (mockedRNFS.writeFile as jest.Mock).mockImplementation(
    (path: string, contents: string) => {
      if (!fs.has('dir')) {
        return Promise.reject(
          new Error(
            `ENOENT: open failed: ENOENT (No such file or directory), open '${path}'`,
          ),
        );
      }
      fs.set(entryOf(path), contents);
      return Promise.resolve();
    },
  );
  (mockedRNFS.unlink as jest.Mock).mockImplementation((path: string) => {
    fs.delete(entryOf(path));
    return Promise.resolve();
  });
  (mockedRNFS.moveFile as jest.Mock).mockImplementation(
    (src: string, dest: string) => {
      if (!fs.has(entryOf(src))) {
        return Promise.reject(
          new Error(`"${src}" couldn't be moved: the former doesn't exist`),
        );
      }
      if (fs.has(entryOf(dest))) {
        return Promise.reject(
          Object.assign(
            new Error(
              `"${src}" couldn't be moved: an item with the same name already exists`,
            ),
            {code: 'ENSCOCOAERRORDOMAIN516'},
          ),
        );
      }
      fs.set(entryOf(dest), fs.get(entryOf(src))!);
      fs.delete(entryOf(src));
      return Promise.resolve();
    },
  );

  return fs;
}

const realMove = () =>
  (mockedRNFS.moveFile as jest.Mock).getMockImplementation()!;

// ─────────────────────────────────────────────────────────────────────────────
// Helper: get a fresh module instance (resets module-level cachedBackupExists)
// ─────────────────────────────────────────────────────────────────────────────
function getFreshModule(active = true): typeof import('./fs-backup') {
  let mod: typeof import('./fs-backup');
  jest.isolateModules(() => {
    if (active) require('../vault-storage').activateVaultStorage();
    mod = require('./fs-backup');
  });
  return mod!;
}

const safeRoot = (extra: {[key: string]: any} = {}) =>
  JSON.stringify({
    ...extra,
    WALLET: {keys: {}, secretsMigrated: true},
  });

// ─────────────────────────────────────────────────────────────────────────────
// backupFileExists
// ─────────────────────────────────────────────────────────────────────────────

describe('backupFileExists', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns true when the file exists', async () => {
    const {backupFileExists} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValueOnce(true);
    expect(await backupFileExists()).toBe(true);
  });

  it('returns false when the file does not exist', async () => {
    const {backupFileExists} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValueOnce(false);
    expect(await backupFileExists()).toBe(false);
  });

  it('returns false when RNFS.exists throws', async () => {
    const {backupFileExists} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockRejectedValueOnce(
      new Error('fs error'),
    );
    expect(await backupFileExists()).toBe(false);
  });

  it('returns true from cache on second call without hitting RNFS again', async () => {
    const {backupFileExists} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValueOnce(true);
    await backupFileExists(); // sets cachedBackupExists = true
    jest.clearAllMocks();
    const result = await backupFileExists(); // should short-circuit via cache
    expect(result).toBe(true);
    expect(mockedRNFS.exists).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// backupPersistRoot
// ─────────────────────────────────────────────────────────────────────────────

describe('backupPersistRoot', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFs(['dir']);
  });

  it('strips MARKET_STATS, PORTFOLIO, RATE, SHOP_CATALOG and keeps other fields', async () => {
    const {backupPersistRoot} = getFreshModule();
    const raw = JSON.stringify({
      MARKET_STATS: {a: 1},
      PORTFOLIO: {b: 2},
      RATE: {c: 3},
      SHOP_CATALOG: {d: 4},
      WALLET: {keys: {}},
    });
    await backupPersistRoot(raw);

    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(1);
    const written = JSON.parse(
      (mockedRNFS.writeFile as jest.Mock).mock.calls[0][1],
    );
    expect(written.MARKET_STATS).toBeUndefined();
    expect(written.PORTFOLIO).toBeUndefined();
    expect(written.RATE).toBeUndefined();
    expect(written.SHOP_CATALOG).toBeUndefined();
    expect(written.WALLET).toEqual({keys: {}});
  });

  it('writes raw JSON unchanged when JSON.parse fails', async () => {
    const {backupPersistRoot} = getFreshModule();
    const rawJson = 'not valid json {{{}}}';
    await backupPersistRoot(rawJson);

    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(1);
    expect((mockedRNFS.writeFile as jest.Mock).mock.calls[0][1]).toBe(rawJson);
  });

  it('preserves legacy backups before migration cleanup', async () => {
    const {backupPersistRoot} = getFreshModule();
    const rawJson = JSON.stringify({
      WALLET: JSON.stringify({
        secretsMigrated: true,
        properties: {mnemonic: 'legacy plaintext'},
      }),
    });

    await backupPersistRoot(rawJson);

    expect(mockedRNFS.writeFile).toHaveBeenCalledWith(
      expect.any(String),
      rawJson,
      'utf8',
    );
  });

  it('accepts a redux-persist wallet slice once migrated', async () => {
    const {backupPersistRoot} = getFreshModule();
    const rawJson = JSON.stringify({
      WALLET: JSON.stringify({secretsMigrated: true}),
    });

    await backupPersistRoot(rawJson);

    expect(mockedRNFS.writeFile).toHaveBeenCalledWith(
      expect.any(String),
      rawJson,
      'utf8',
    );
  });

  it('creates the directory when it does not exist and still lands the backup', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs([]);
    await backupPersistRoot('{}');
    expect(mockedRNFS.mkdir).toHaveBeenCalledTimes(1);
    expect(fs.has('final')).toBe(true);
    expect(fs.has('tmp')).toBe(false);
  });

  it('skips mkdir when the directory already exists', async () => {
    const {backupPersistRoot} = getFreshModule();
    await backupPersistRoot('{}');
    expect(mockedRNFS.mkdir).not.toHaveBeenCalled();
  });

  it('rotates final→backup and moves temp→final when final exists but backup does not', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'final']);
    await backupPersistRoot('{}');
    expect(mockedRNFS.moveFile).toHaveBeenCalledTimes(2); // FINAL→BAK, TEMP→FINAL
    expect(fs.get('final')).toBe('{}');
    expect(fs.get('bak')).toBe('stale-final'); // previous final rolled over
  });

  it('unlinks the old backup before rotating when both final and backup exist', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'final', 'bak']);
    await backupPersistRoot('{}');
    // FINAL→BAK is attempted, fails on the occupied .bak, unlinks and retries
    expect(mockedRNFS.unlink).toHaveBeenCalledTimes(1);
    expect(mockedRNFS.moveFile).toHaveBeenCalledTimes(3);
    expect(fs.get('final')).toBe('{}');
  });

  // A failed rotation leaves the final file in place, and iOS moveFile refuses
  // to overwrite it: `"persist-root.json.tmp" couldn't be moved to "redux"
  // because an item with the same name already exists`.
  it('lands the new final file when the final→backup rotation keeps failing', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'final']);
    const move = realMove();
    (mockedRNFS.moveFile as jest.Mock).mockImplementation((src, dest) =>
      dest.endsWith('.bak')
        ? Promise.reject(new Error('rotate failed'))
        : move(src, dest),
    );

    await expect(backupPersistRoot('{"new":true}')).resolves.toBeUndefined();
    expect(fs.get('final')).toBe('{"new":true}'); // not the stale file
    expect(fs.has('tmp')).toBe(false);
    // A frozen .bak is reported, but only once per session
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    await backupPersistRoot('{"newer":true}');
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('never clears the destination when a move fails for another reason', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'final', 'bak']);
    const move = realMove();
    (mockedRNFS.moveFile as jest.Mock).mockImplementation((src, dest) =>
      dest.endsWith('.bak')
        ? Promise.reject(new Error('I/O error'))
        : move(src, dest),
    );

    await expect(backupPersistRoot('{"new":true}')).resolves.toBeUndefined();
    expect(fs.get('bak')).toBe('stale-bak'); // last good copy kept
    expect(fs.get('final')).toBe('{"new":true}');
  });

  // `ENOENT: open failed: ENOENT (No such file or directory), open
  // '.../cache/bitpay/redux/persist-root.json.tmp'` — the cache directory was
  // wiped after ensureDir() had already checked it.
  it('retries the write when the cache directory is wiped before the write', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir']);
    const write = (mockedRNFS.writeFile as jest.Mock).getMockImplementation()!;
    let wiped = false;
    (mockedRNFS.writeFile as jest.Mock).mockImplementation((path, contents) => {
      if (!wiped) {
        wiped = true;
        fs.clear(); // system cleared the cache dir between ensureDir and here
      }
      return write(path, contents);
    });

    await expect(backupPersistRoot('{}')).resolves.toBeUndefined();
    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(2);
    expect(mockedRNFS.mkdir).toHaveBeenCalledTimes(1); // recreated on the retry
    expect(fs.get('final')).toBe('{}');
  });

  it('retries the write when the cache directory is wiped between write and move', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir']);
    const move = realMove();
    let wiped = false;
    (mockedRNFS.moveFile as jest.Mock).mockImplementation((src, dest) => {
      if (!wiped) {
        wiped = true;
        fs.clear();
      }
      return move(src, dest);
    });

    await expect(backupPersistRoot('{}')).resolves.toBeUndefined();
    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(2);
    expect(fs.get('final')).toBe('{}');
  });

  // iOS: the 516 fallback unlinks the destination, then the move itself fails.
  // FINAL→BAK loses .bak, TEMP→FINAL loses FINAL, so TEMP is the only copy left
  it('keeps the temp file as the last copy when a move fails after its 516 unlink', async () => {
    const {backupPersistRoot, readBackupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'final', 'bak']);
    const move = realMove();
    const write = (mockedRNFS.writeFile as jest.Mock).getMockImplementation()!;
    let failNextMove = false;
    (mockedRNFS.unlink as jest.Mock).mockImplementation((path: string) => {
      failNextMove = true;
      fs.delete(entryOf(path));
      return Promise.resolve();
    });
    (mockedRNFS.moveFile as jest.Mock).mockImplementation((src, dest) => {
      if (failNextMove) {
        failNextMove = false;
        return Promise.reject(new Error('I/O error'));
      }
      return move(src, dest);
    });
    (mockedRNFS.writeFile as jest.Mock)
      .mockImplementationOnce(write)
      .mockRejectedValue(new Error('write error'));
    (mockedRNFS.readFile as jest.Mock).mockImplementation((path: string) =>
      Promise.resolve(fs.get(entryOf(path))),
    );

    await expect(backupPersistRoot('{"new":true}')).rejects.toThrow(
      'write error',
    );
    expect(fs.has('final')).toBe(false);
    expect(fs.has('bak')).toBe(false);
    expect(fs.get('tmp')).toBe('{"new":true}');
    expect(await readBackupPersistRoot()).toBe('{"new":true}');
  });

  it('cleans up the temp file and rejects when the write keeps failing', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'final']);
    (mockedRNFS.writeFile as jest.Mock).mockImplementation(() => {
      fs.set('tmp', '');
      return Promise.reject(new Error('write error'));
    });

    await expect(backupPersistRoot('{}')).rejects.toThrow('write error');
    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(2);
    expect(fs.has('tmp')).toBe(false);
    // A write that never lands is the case that does get reported
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('reports the original error even if temp file cleanup also fails', async () => {
    const {backupPersistRoot} = getFreshModule();
    mockFs(['dir', 'tmp']);
    (mockedRNFS.writeFile as jest.Mock).mockRejectedValue(
      new Error('write error'),
    );
    (mockedRNFS.unlink as jest.Mock).mockRejectedValue(
      new Error('unlink error'),
    );

    await expect(backupPersistRoot('{}')).rejects.toThrow('write error');
  });

  it('reports once and gives up when the directory cannot be created', async () => {
    const {backupPersistRoot} = getFreshModule();
    mockFs([]);
    (mockedRNFS.mkdir as jest.Mock).mockRejectedValue(new Error('mkdir error'));

    await expect(backupPersistRoot('{}')).rejects.toThrow('mkdir error');
    expect(mockedRNFS.writeFile).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('waits for an in-flight backup to settle before starting the next', async () => {
    const {backupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir']);
    const write = (mockedRNFS.writeFile as jest.Mock).getMockImplementation()!;
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => (release = resolve));
    let writes = 0;
    (mockedRNFS.writeFile as jest.Mock).mockImplementation(async (p, c) => {
      if (++writes === 1) {
        await gate;
      }
      return write(p, c);
    });

    const first = backupPersistRoot('{"n":1}');
    const second = backupPersistRoot('{"n":2}');
    await new Promise(resolve => setImmediate(resolve));
    expect(writes).toBe(1); // the second call has not started

    release();
    await Promise.all([first, second]);
    expect(writes).toBe(2);
    expect(fs.get('final')).toBe('{"n":2}'); // applied in order
  });

  it('keeps the queue usable after a failed backup', async () => {
    const {backupPersistRoot} = getFreshModule();
    (mockedRNFS.writeFile as jest.Mock).mockRejectedValue(
      new Error('write error'),
    );
    await expect(backupPersistRoot('{}')).rejects.toThrow('write error');

    const fs = mockFs(['dir']);
    await expect(backupPersistRoot('{}')).resolves.toBeUndefined();
    expect(fs.get('final')).toBe('{}');
  });
});

describe('discardRollingBackup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockedRNFS.unlink as jest.Mock).mockResolvedValue(undefined);
  });

  it('removes only the rolling .bak file', async () => {
    const {discardRollingBackup} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(true);

    await discardRollingBackup();

    expect(mockedRNFS.unlink).toHaveBeenCalledTimes(1);
    expect((mockedRNFS.unlink as jest.Mock).mock.calls[0][0]).toMatch(/\.bak/);
  });

  it('keeps .bak when there is no main backup (failed promotion)', async () => {
    const {discardRollingBackup} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockImplementation(async (path: string) =>
      path.endsWith('.bak'),
    );

    await discardRollingBackup();

    expect(mockedRNFS.unlink).not.toHaveBeenCalled();
  });

  it('does nothing when there is no .bak file', async () => {
    const {discardRollingBackup} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockImplementation(
      async (path: string) => !path.endsWith('.bak'),
    );

    await discardRollingBackup();

    expect(mockedRNFS.unlink).not.toHaveBeenCalled();
  });

  it('runs after a queued backup write, so the scrubbed file is kept', async () => {
    const {backupPersistRoot, discardRollingBackup} = getFreshModule();
    const order: string[] = [];
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(true);
    (mockedRNFS.moveFile as jest.Mock).mockImplementation(async () => {
      order.push('move');
    });
    (mockedRNFS.unlink as jest.Mock).mockImplementation(async () => {
      order.push('unlink');
    });

    const write = backupPersistRoot(safeRoot());
    const discard = discardRollingBackup();
    await Promise.all([write, discard]);

    expect(order[order.length - 1]).toBe('unlink');
  });
});

describe('removePersistRootBackups', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockedRNFS.unlink as jest.Mock).mockResolvedValue(undefined);
  });

  it('removes the final, rolling, and temporary backups', async () => {
    const {removePersistRootBackups} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(true);

    await removePersistRootBackups();

    expect(mockedRNFS.unlink).toHaveBeenCalledTimes(3);
  });

  it('leaves nothing for restore to return, including an orphaned temp file', async () => {
    const {removePersistRootBackups, readBackupPersistRoot} = getFreshModule();
    const fs = mockFs(['dir', 'tmp']);
    fs.set('tmp', '{"pre":"migration"}');

    await removePersistRootBackups();

    expect(fs.has('tmp')).toBe(false);
    expect(await readBackupPersistRoot()).toBeNull();
  });

  it('rejects when a legacy backup cannot be removed', async () => {
    const {removePersistRootBackups} = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(true);
    (mockedRNFS.unlink as jest.Mock).mockRejectedValueOnce(
      new Error('unlink failed'),
    );

    await expect(removePersistRootBackups()).rejects.toThrow('unlink failed');
    expect(mockedRNFS.unlink).toHaveBeenCalledTimes(3);
  });

  it('invalidates the cached existence result after cleanup', async () => {
    const {
      backupFileExists,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(true);
    await backupFileExists();
    await removePersistRootBackups();
    await resumePersistRootBackups();

    jest.clearAllMocks();
    (mockedRNFS.exists as jest.Mock).mockResolvedValueOnce(false);

    expect(await backupFileExists()).toBe(false);
    expect(mockedRNFS.exists).toHaveBeenCalledTimes(1);
  });

  it('ignores an existence check that started before cleanup', async () => {
    const {
      backupFileExists,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    let resolveStaleCheck!: (exists: boolean) => void;
    (mockedRNFS.exists as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise<boolean>(resolve => {
            resolveStaleCheck = resolve;
          }),
      )
      .mockResolvedValue(false);

    const staleCheck = backupFileExists();
    const cleanup = removePersistRootBackups();
    resolveStaleCheck(true);

    expect(await staleCheck).toBe(false);

    await cleanup;
    await resumePersistRootBackups();

    jest.clearAllMocks();
    (mockedRNFS.exists as jest.Mock).mockResolvedValueOnce(false);
    expect(await backupFileExists()).toBe(false);
    expect(mockedRNFS.exists).toHaveBeenCalledTimes(1);
  });

  it('invalidates cache set by a backup that was already in flight', async () => {
    const {
      backupFileExists,
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    let releaseWrite!: () => void;
    let markWriteStarted!: () => void;
    const writeStarted = new Promise<void>(resolve => {
      markWriteStarted = resolve;
    });
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);
    (mockedRNFS.writeFile as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          releaseWrite = resolve;
          markWriteStarted();
        }),
    );
    (mockedRNFS.moveFile as jest.Mock).mockResolvedValue(undefined);

    const pendingBackup = backupPersistRoot(safeRoot());
    await writeStarted;
    const cleanup = removePersistRootBackups();
    releaseWrite();
    await pendingBackup;
    await cleanup;
    await resumePersistRootBackups();

    jest.clearAllMocks();
    (mockedRNFS.exists as jest.Mock).mockResolvedValueOnce(false);
    expect(await backupFileExists()).toBe(false);
    expect(mockedRNFS.exists).toHaveBeenCalledTimes(1);
  });

  it('does not consult the filesystem while backups are suspended', async () => {
    const {
      backupFileExists,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);

    await removePersistRootBackups();
    jest.clearAllMocks();

    expect(await backupFileExists()).toBe(false);
    expect(mockedRNFS.exists).not.toHaveBeenCalled();

    await resumePersistRootBackups();
  });

  it.each([false, true])(
    'does not cache an existence read overtaken by cleanup (resumed: %s)',
    async resumed => {
      const {
        backupFileExists,
        removePersistRootBackups,
        resumePersistRootBackups,
      } = getFreshModule();
      let resolveExists!: (exists: boolean) => void;
      mockedRNFS.exists.mockResolvedValue(false).mockImplementationOnce(
        () =>
          new Promise(resolve => {
            resolveExists = resolve;
          }),
      );
      const pending = backupFileExists();
      await removePersistRootBackups();
      if (resumed) await resumePersistRootBackups();
      resolveExists(true);
      expect(await pending).toBe(false);
      if (!resumed) await resumePersistRootBackups();
      jest.clearAllMocks();
      expect(await backupFileExists()).toBe(false);
      expect(mockedRNFS.exists).toHaveBeenCalledTimes(1);
    },
  );

  it('defers new backups until cleanup is resumed', async () => {
    const {
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);
    (mockedRNFS.mkdir as jest.Mock).mockResolvedValue(undefined);
    (mockedRNFS.writeFile as jest.Mock).mockResolvedValue(undefined);
    (mockedRNFS.moveFile as jest.Mock).mockResolvedValue(undefined);

    const rawJson = safeRoot();
    const cleanup = removePersistRootBackups();
    await backupPersistRoot(rawJson);
    await backupPersistRoot(
      JSON.stringify({WALLET: JSON.stringify({secretsMigrated: false})}),
    );
    await cleanup;

    expect(mockedRNFS.writeFile).not.toHaveBeenCalled();

    await resumePersistRootBackups();

    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(1);
    expect(mockedRNFS.writeFile).toHaveBeenCalledWith(
      expect.any(String),
      rawJson,
      'utf8',
    );
  });

  it('rejects a late legacy payload after a migrated backup was written', async () => {
    const {
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);
    (mockedRNFS.mkdir as jest.Mock).mockResolvedValue(undefined);
    (mockedRNFS.writeFile as jest.Mock).mockResolvedValue(undefined);
    (mockedRNFS.moveFile as jest.Mock).mockResolvedValue(undefined);

    await removePersistRootBackups();
    await resumePersistRootBackups();
    const migrated = safeRoot();
    await backupPersistRoot(migrated);
    await backupPersistRoot(
      JSON.stringify({
        WALLET: JSON.stringify({
          secretsMigrated: false,
          keys: {key1: {properties: {mnemonic: 'legacy plaintext'}}},
        }),
      }),
    );

    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(1);
    expect(mockedRNFS.writeFile).toHaveBeenCalledWith(
      expect.any(String),
      migrated,
      'utf8',
    );
  });

  it('can discard a deferred backup after a failed migration', async () => {
    const {
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);

    const cleanup = removePersistRootBackups();
    await backupPersistRoot(safeRoot());
    await cleanup;
    await resumePersistRootBackups(true);

    expect(mockedRNFS.writeFile).not.toHaveBeenCalled();
  });

  it('rejects a late legacy write after cleanup has resumed', async () => {
    const {
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);

    await removePersistRootBackups();
    await resumePersistRootBackups();
    await backupPersistRoot(
      JSON.stringify({
        WALLET: JSON.stringify({secretsMigrated: false}),
      }),
    );

    expect(mockedRNFS.writeFile).not.toHaveBeenCalled();
  });

  it('backs up an unmigrated payload again after a discarded migration', async () => {
    const {
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    (mockedRNFS.exists as jest.Mock).mockResolvedValue(false);
    const unmigrated = JSON.stringify({
      WALLET: JSON.stringify({secretsMigrated: false}),
    });

    await removePersistRootBackups();
    await resumePersistRootBackups(true);
    await backupPersistRoot(unmigrated);

    expect(mockedRNFS.writeFile).toHaveBeenCalledWith(
      expect.any(String),
      unmigrated,
      'utf8',
    );
  });

  it('resolves resume even when the deferred backup cannot be written', async () => {
    const {
      backupPersistRoot,
      removePersistRootBackups,
      resumePersistRootBackups,
    } = getFreshModule();
    mockFs(['dir']);

    await removePersistRootBackups();
    await backupPersistRoot(safeRoot());
    (mockedRNFS.writeFile as jest.Mock).mockRejectedValue(
      new Error('write error'),
    );

    await expect(resumePersistRootBackups()).resolves.toBeUndefined();
    expect(mockedRNFS.writeFile).toHaveBeenCalledTimes(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// readBackupPersistRoot
// ─────────────────────────────────────────────────────────────────────────────

describe('readBackupPersistRoot', () => {
  beforeEach(() => jest.clearAllMocks());

  const mockFiles = (files: Partial<Record<Entry, string>>) => {
    const fs = mockFs([]);
    Object.entries(files).forEach(([entry, data]) =>
      fs.set(entry as Entry, data!),
    );
    (mockedRNFS.readFile as jest.Mock).mockImplementation((path: string) =>
      Promise.resolve(fs.get(entryOf(path))),
    );
    return fs;
  };

  it('returns valid JSON data from the final file', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({final: '{"n":"final"}', tmp: '{"n":"tmp"}', bak: '{"n":"bak"}'});
    expect(await readBackupPersistRoot()).toBe('{"n":"final"}');
  });

  it('falls through to backup when final file contains invalid JSON', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({final: 'not valid json', bak: '{"n":"bak"}'});
    expect(await readBackupPersistRoot()).toBe('{"n":"bak"}');
  });

  it('prefers a valid temp file over backup when final is missing', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({tmp: '{"n":"tmp"}', bak: '{"n":"bak"}'});
    expect(await readBackupPersistRoot()).toBe('{"n":"tmp"}');
  });

  it('skips a half-written temp file', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({tmp: '{"n":', bak: '{"n":"bak"}'});
    expect(await readBackupPersistRoot()).toBe('{"n":"bak"}');
  });

  it('returns null when final read throws and nothing else exists', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({final: '{}'});
    (mockedRNFS.readFile as jest.Mock).mockRejectedValueOnce(
      new Error('read error'),
    );
    expect(await readBackupPersistRoot()).toBeNull();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('returns null when every file is invalid JSON', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({final: 'bad json', tmp: 'bad', bak: 'also bad'});
    expect(await readBackupPersistRoot()).toBeNull();
  });

  it('returns null when no file exists', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({});
    expect(await readBackupPersistRoot()).toBeNull();
  });

  it('returns null when final does not exist and backup read throws', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({bak: '{}'});
    (mockedRNFS.readFile as jest.Mock).mockRejectedValueOnce(
      new Error('bak read error'),
    );
    expect(await readBackupPersistRoot()).toBeNull();
  });

  it('returns valid JSON from backup when final does not exist', async () => {
    const {readBackupPersistRoot} = getFreshModule();
    mockFiles({bak: '{"keys":{"k1":{}}}'});
    expect(await readBackupPersistRoot()).toBe('{"keys":{"k1":{}}}');
  });
});

describe('backupFileSize', () => {
  const main = RNFS.CachesDirectoryPath + '/bitpay/redux-v2/persist-root.json';
  const bak = main + '.bak';

  beforeEach(() => {
    jest.clearAllMocks();
    mockedRNFS.exists.mockReset().mockResolvedValue(false);
    mockedRNFS.stat.mockReset();
    mockedRNFS.writeFile.mockReset().mockResolvedValue(undefined);
    mockedRNFS.moveFile.mockReset().mockResolvedValue(undefined);
    mockedRNFS.mkdir.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    expect(mockedRNFS.readFile).not.toHaveBeenCalled();
    expect(mockedRNFS.read).not.toHaveBeenCalled();
  });

  it('stats the final move destination of a successful backup writer', async () => {
    const {backupPersistRoot, backupFileSize} = getFreshModule();
    const files = new Map<string, number>([
      [main, 123],
      [bak, 456],
    ]);
    mockedRNFS.exists.mockImplementation(async path => files.has(path));
    mockedRNFS.writeFile.mockImplementation(async (path, contents) => {
      files.set(path, Buffer.byteLength(contents));
    });
    mockedRNFS.moveFile.mockImplementation(async (source, destination) => {
      if (!files.has(source)) throw new Error('missing source');
      files.set(destination, files.get(source)!);
      files.delete(source);
    });
    (mockedRNFS.stat as jest.Mock).mockImplementation(async path => ({
      size: files.get(path),
    }));
    await backupPersistRoot('{"WALLET":{"keys":{}}}');
    expect(mockedRNFS.moveFile).toHaveBeenCalledTimes(2);
    const finalMove = mockedRNFS.moveFile.mock.calls[1];
    expect(finalMove).toEqual([main + '.tmp', main]);
    expect(files.has(finalMove[0])).toBe(false);
    const expectedSize = files.get(finalMove[1]);
    expect(expectedSize).toBeGreaterThan(0);
    jest.clearAllMocks();
    expect(await backupFileSize()).toBe(expectedSize);
    expect(mockedRNFS.stat.mock.calls).toEqual([[finalMove[1]]]);
    expect(mockedRNFS.writeFile).not.toHaveBeenCalled();
    expect(mockedRNFS.moveFile).not.toHaveBeenCalled();
  });

  it('measures bak when only bak exists', async () => {
    const {backupFileSize} = getFreshModule();
    mockedRNFS.exists.mockImplementation(async path => path === bak);
    (mockedRNFS.stat as jest.Mock).mockResolvedValue({size: '456'});
    expect(await backupFileSize()).toBe(456);
    expect(mockedRNFS.exists.mock.calls).toEqual([[main], [bak]]);
    expect(mockedRNFS.stat.mock.calls).toEqual([[bak]]);
  });

  it('returns zero without querying retained old backups when modern files are absent', async () => {
    const {backupFileSize} = getFreshModule();
    const old = RNFS.CachesDirectoryPath + '/bitpay/redux/persist-root.json';
    const files = new Set([old, old + '.bak']);
    mockedRNFS.exists.mockImplementation(async path => files.has(path));
    expect(await backupFileSize()).toBe(0);
    expect(mockedRNFS.exists.mock.calls).toEqual([[main], [bak]]);
    expect(mockedRNFS.stat).not.toHaveBeenCalled();
  });

  it('returns zero for a nonnumeric file size', async () => {
    const {backupFileSize} = getFreshModule();
    mockedRNFS.exists.mockResolvedValue(true);
    (mockedRNFS.stat as jest.Mock).mockResolvedValue({size: 'invalid'});
    expect(await backupFileSize()).toBe(0);
  });

  it.each([
    ['exists', main],
    ['stat', main],
  ] as const)('propagates a rejected %s for %s', async (operation, path) => {
    const {backupFileSize} = getFreshModule();
    const error = new Error('synthetic filesystem failure');
    mockedRNFS.exists.mockImplementation(async candidate => candidate === path);
    if (operation === 'exists') {
      mockedRNFS.exists.mockImplementation(async candidate => {
        if (candidate === path) throw error;
        return false;
      });
    } else {
      mockedRNFS.stat.mockRejectedValueOnce(error);
    }
    await expect(backupFileSize()).rejects.toBe(error);
  });

  it('works before activation without setting the cached existence flag', async () => {
    const {backupFileSize, backupFileExists} = getFreshModule(false);
    mockedRNFS.exists.mockResolvedValueOnce(true);
    (mockedRNFS.stat as jest.Mock).mockResolvedValueOnce({size: 123});
    expect(await backupFileSize()).toBe(123);
    jest.clearAllMocks();
    expect(await backupFileExists()).toBe(false);
    expect(mockedRNFS.exists.mock.calls).toEqual([[main]]);
    expect(mockedRNFS.writeFile).not.toHaveBeenCalled();
    expect(mockedRNFS.moveFile).not.toHaveBeenCalled();
    expect(mockedRNFS.unlink).not.toHaveBeenCalled();
  });
});
