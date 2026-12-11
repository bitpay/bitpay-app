import React from 'react';
import {AppState, Platform} from 'react-native';
import {StackActions} from '@react-navigation/native';
import {act, fireEvent, render} from '@test/render';
import CloudBackupPassword from './CloudBackupPassword';
import {
  startCloudBackup,
  startCloudKeyshareBackup,
} from '../../../store/wallet/effects/cloud-backup/cloud-backup';
import {
  CloudBackupError,
  connectToCloud,
} from '../../../utils/cloud-backup/storage';

const mockDispatch = jest.fn();
const mockCheckBackupPassword = jest.fn();
const mockGetCurrentRoute = jest.fn();

const mockSleep = jest.fn(() => Promise.resolve());

const mockNavigation = {
  setOptions: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
  dispatch: jest.fn(),
  goBack: jest.fn(),
  isFocused: jest.fn(() => true),
};
const mockTranslate = (key: string) => key;
const mockRoute: {params: Record<string, unknown>} = {params: {}};
const mockLockout = {
  locked: false,
  lockMessage: undefined,
};
const mockState: {
  WALLET: {keys: Record<string, unknown>; walletTermsAccepted: boolean};
} = {WALLET: {keys: {}, walletTermsAccepted: true}};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: mockTranslate}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => mockRoute,
}));

jest.mock('@react-navigation/elements', () => ({
  ...jest.requireActual('@react-navigation/elements'),
  useHeaderHeight: () => 0,
}));

jest.mock('../../../utils/hooks', () => ({
  ...jest.requireActual('../../../utils/hooks'),
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../Root', () => ({
  navigationRef: {
    navigate: jest.fn(),
    getCurrentRoute: () => mockGetCurrentRoute(),
  },
}));

jest.mock('../../../utils/helper-methods', () => ({
  ...jest.requireActual('../../../utils/helper-methods'),
  sleep: () => mockSleep(),
}));

jest.mock('../../../store/wallet/effects/cloud-backup/cloud-backup', () => ({
  startCloudBackup: jest.fn(() => ({type: 'TEST/CLOUD_BACKUP'})),
  startCloudKeyshareBackup: jest.fn(() => ({
    type: 'TEST/CLOUD_KEYSHARE_BACKUP',
  })),
}));

jest.mock('../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: () => ({type: 'TEST/TRACK'})},
}));

jest.mock('../components/CloudRestore', () => ({
  useBackupPasswordLockout: () => mockLockout,
  checkBackupPassword: (...args: unknown[]) => ({
    type: 'TEST/CHECK_BACKUP_PASSWORD',
    args,
  }),
}));

jest.mock('../../../utils/cloud-backup/storage', () => ({
  ...jest.requireActual('../../../utils/cloud-backup/storage'),
  connectToCloud: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../../components/backup/BrandLoader', () => {
  const {createElement} = require('react');
  const {Text} = require('react-native');
  return {
    BusyOverlay: ({visible, text}: {visible: boolean; text: string}) =>
      visible ? createElement(Text, null, text) : null,
  };
});

const mockAppStateChanges = () => {
  const handlers = new Set<(state: string) => void>();
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, handler: any) => {
      handlers.add(handler);
      return {remove: () => handlers.delete(handler)} as any;
    });
  return (state: string) =>
    act(() => handlers.forEach(handler => handler(state)));
};

const keyId = 'key-1';
const password = 'Str0ng!Backup-Pw';
const mockStartCloudBackup = startCloudBackup as jest.Mock;
const mockStartCloudKeyshareBackup = startCloudKeyshareBackup as jest.Mock;

describe('CloudBackupPassword', () => {
  const os = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockImplementation(action =>
      action?.type === 'TEST/CHECK_BACKUP_PASSWORD'
        ? mockCheckBackupPassword(...action.args)
        : undefined,
    );
    mockLockout.locked = false;
  });

  afterEach(() => {
    Platform.OS = os;
    jest.restoreAllMocks();
  });

  it('checks the password again before retrying a failed save', async () => {
    const changeAppState = mockAppStateChanges();
    let failSave: (err: unknown) => void = () => {};
    mockDispatch.mockImplementation(action =>
      action?.type === 'TEST/CLOUD_BACKUP'
        ? new Promise((_resolve, reject) => {
            failSave = reject;
          })
        : undefined,
    );
    mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId, findByText} = render(<CloudBackupPassword />);

    fireEvent.changeText(getByTestId('cloud-backup-password-input'), password);
    fireEvent.changeText(
      getByTestId('cloud-backup-confirm-password-input'),
      password,
    );
    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-save-button'));
    });
    changeAppState('background');
    await act(async () => failSave(new CloudBackupError('network')));
    fireEvent.press(await findByText('Try Again'));

    expect(await findByText('Required')).toBeTruthy();
    expect(mockStartCloudBackup).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      backup: 'phrase',
      words: ['abandon'],
      backupAction: 'TEST/CLOUD_BACKUP',
      startBackup: mockStartCloudBackup,
    },
    {
      backup: 'keyshare',
      words: undefined,
      backupAction: 'TEST/CLOUD_KEYSHARE_BACKUP',
      startBackup: mockStartCloudKeyshareBackup,
    },
  ])(
    'opens Google sign-in even if the $backup backup password has been cleared',
    async ({words, backupAction, startBackup}) => {
      Platform.OS = 'android';
      const changeAppState = mockAppStateChanges();
      mockDispatch.mockImplementation(action =>
        action?.type === backupAction
          ? Promise.reject(new CloudBackupError('unavailable'))
          : undefined,
      );
      mockRoute.params = {keyId, words, mode: 'create'};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId, findByText} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        password,
      );
      fireEvent.changeText(
        getByTestId('cloud-backup-confirm-password-input'),
        password,
      );
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });
      const connect = await findByText('Connect');
      changeAppState('background');
      (connectToCloud as jest.Mock).mockRejectedValueOnce(
        new CloudBackupError('network'),
      );
      await act(async () => {
        fireEvent.press(connect);
      });
      expect(await findByText('You’re offline')).toBeTruthy();
      await act(async () => {
        fireEvent.press(await findByText('Try Again'));
      });

      expect((connectToCloud as jest.Mock).mock.calls).toEqual([
        [{chooseAccount: true}],
        [{chooseAccount: true}],
      ]);
      expect(getByTestId('cloud-backup-password-input').props.value).toBe('');
      expect(
        getByTestId('cloud-backup-confirm-password-input').props.value,
      ).toBe('');
      expect(startBackup).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the passwords through an inactive right after focusing a password field', () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const changeAppState = mockAppStateChanges();
    mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId} = render(<CloudBackupPassword />);

    fireEvent(getByTestId('cloud-backup-password-input'), 'focus');
    fireEvent.changeText(getByTestId('cloud-backup-password-input'), password);
    fireEvent.changeText(
      getByTestId('cloud-backup-confirm-password-input'),
      password,
    );
    changeAppState('inactive');

    expect(getByTestId('cloud-backup-password-input').props.value).toBe(
      password,
    );
    expect(getByTestId('cloud-backup-confirm-password-input').props.value).toBe(
      password,
    );
  });

  it.each([
    ['create', true, true],
    ['again', true, false],
    ['again', false, true],
  ])(
    'in %s mode, locked out: %s, saves the backup: %s',
    async (mode, lockedOut, saves) => {
      mockLockout.locked = lockedOut;
      mockCheckBackupPassword.mockResolvedValue('match');
      mockRoute.params = {keyId, words: ['abandon'], mode};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId, queryByTestId} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        password,
      );
      const confirmInput = queryByTestId('cloud-backup-confirm-password-input');
      if (confirmInput) {
        fireEvent.changeText(confirmInput, password);
      }
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });

      expect(mockStartCloudBackup).toHaveBeenCalledTimes(saves ? 1 : 0);
      expect(mockNavigation.dispatch).toHaveBeenCalledTimes(saves ? 1 : 0);
      if (mode === 'again') {
        expect(mockCheckBackupPassword).toHaveBeenCalledTimes(
          lockedOut ? 0 : 1,
        );
        if (!lockedOut) {
          expect(mockCheckBackupPassword).toHaveBeenCalledWith(
            password,
            keyId,
            'phrase',
          );
        }
      }
    },
  );

  it('says it is checking the cloud once the backup starts waiting for the upload', async () => {
    mockDispatch.mockImplementation(action =>
      action?.type === 'TEST/CLOUD_BACKUP' ? new Promise(() => {}) : undefined,
    );
    mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId, getByText, queryByText} = render(
      <CloudBackupPassword />,
    );

    fireEvent.changeText(getByTestId('cloud-backup-password-input'), password);
    fireEvent.changeText(
      getByTestId('cloud-backup-confirm-password-input'),
      password,
    );
    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-save-button'));
    });

    expect(
      getByText(
        'Encrypting your recovery phrase and saving it to {{cloudName}}…',
      ),
    ).toBeTruthy();

    act(() => {
      mockStartCloudBackup.mock.calls[0][0].onConfirmingUpload();
    });

    expect(
      getByText('Checking that your backup reached {{cloudName}}…'),
    ).toBeTruthy();
    expect(
      queryByText(
        'Encrypting your recovery phrase and saving it to {{cloudName}}…',
      ),
    ).toBeNull();
  });

  it('starts the next attempt with the saving message again', async () => {
    let failSave: (err: unknown) => void = () => {};
    mockDispatch.mockImplementation(action =>
      action?.type === 'TEST/CLOUD_BACKUP'
        ? new Promise((_resolve, reject) => {
            failSave = reject;
          })
        : undefined,
    );
    mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId, getByText} = render(<CloudBackupPassword />);

    fireEvent.changeText(getByTestId('cloud-backup-password-input'), password);
    fireEvent.changeText(
      getByTestId('cloud-backup-confirm-password-input'),
      password,
    );
    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-save-button'));
    });
    act(() => {
      mockStartCloudBackup.mock.calls[0][0].onConfirmingUpload();
    });
    await act(async () => failSave(new CloudBackupError('not_confirmed')));
    await act(async () => {
      fireEvent.press(getByText('Try Again'));
    });

    expect(mockStartCloudBackup).toHaveBeenCalledTimes(2);
    expect(
      getByText(
        'Encrypting your recovery phrase and saving it to {{cloudName}}…',
      ),
    ).toBeTruthy();
  });

  it.each([
    ['stays on the screen the backup opened', 'route-a', true],
    ['opens another screen', 'route-b', false],
  ])(
    'after saving, offers to write the phrase down only if the person %s',
    async (_case, routeAfterToast, offers) => {
      mockGetCurrentRoute
        .mockReturnValueOnce({key: 'route-a'})
        .mockReturnValueOnce({key: routeAfterToast});
      mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        password,
      );
      fireEvent.changeText(
        getByTestId('cloud-backup-confirm-password-input'),
        password,
      );
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });

      expect(
        mockDispatch.mock.calls.some(
          ([action]) => action?.payload?.title === 'Backup complete',
        ),
      ).toBe(offers);
    },
  );

  it.each([
    ['create', false],
    ['change', true],
  ])(
    'in %s mode, revokes the older backups of the key: %s',
    async (mode, revokeOlder) => {
      mockRoute.params = {keyId, words: ['abandon'], mode};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        password,
      );
      fireEvent.changeText(
        getByTestId('cloud-backup-confirm-password-input'),
        password,
      );
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });

      expect(mockStartCloudBackup).toHaveBeenCalledWith(
        expect.objectContaining({revokeOlder}),
      );
    },
  );

  it.each([
    ['create', 'cloud-backup-password-input', 'newPassword', 'password-new'],
    [
      'create',
      'cloud-backup-confirm-password-input',
      'newPassword',
      'password-new',
    ],
    ['again', 'cloud-backup-password-input', 'password', 'password'],
  ])(
    'in %s mode, offers %s to the password manager as %s',
    (mode, testID, textContentType, autoComplete) => {
      mockRoute.params = {keyId, words: ['abandon'], mode};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId} = render(<CloudBackupPassword />);

      expect(getByTestId(testID).props).toMatchObject({
        textContentType,
        autoComplete,
      });
    },
  );

  it('saves a password in the format the system password manager suggests', async () => {
    const suggested = 'dabkuz-7Xemmy-pivkok';
    mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId} = render(<CloudBackupPassword />);

    fireEvent.changeText(getByTestId('cloud-backup-password-input'), suggested);
    fireEvent.changeText(
      getByTestId('cloud-backup-confirm-password-input'),
      suggested,
    );
    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-save-button'));
    });

    expect(mockStartCloudBackup).toHaveBeenCalledWith(
      expect.objectContaining({password: suggested}),
    );
  });

  it.each([
    ['a weak password', 'password', 'password', 'Choose a stronger password'],
    [
      'a confirmation that does not match',
      password,
      `${password}x`,
      'Passwords don’t match',
    ],
  ])(
    'does not save %s',
    async (_case, newPassword, confirmation, expectedError) => {
      mockRoute.params = {keyId, words: ['abandon'], mode: 'create'};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId, findByText} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        newPassword,
      );
      fireEvent.changeText(
        getByTestId('cloud-backup-confirm-password-input'),
        confirmation,
      );
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });

      expect(await findByText(expectedError)).toBeTruthy();
      expect(mockStartCloudBackup).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['create', true],
    ['again', false],
    ['change', true],
  ])(
    'in %s mode, with another key backed up, asks for a new password: %s',
    (mode, createsPassword) => {
      mockRoute.params = {keyId, words: ['abandon'], mode};
      mockState.WALLET.keys = {
        [keyId]: {id: keyId},
        'key-2': {id: 'key-2', cloudBackupTimestamp: 1},
      };

      const {queryByTestId} = render(<CloudBackupPassword />);

      expect(!!queryByTestId('cloud-backup-confirm-password-input')).toBe(
        createsPassword,
      );
    },
  );

  it.each([
    ['create', false],
    ['change', true],
  ])(
    'in %s mode, saves the keyshare of a shared key, revoking older backups: %s, and goes back to the methods',
    async (mode, revokeOlder) => {
      mockRoute.params = {keyId, mode, decryptPassword: 'spending-pw'};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        password,
      );
      fireEvent.changeText(
        getByTestId('cloud-backup-confirm-password-input'),
        password,
      );
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });

      expect(mockStartCloudKeyshareBackup).toHaveBeenCalledWith(
        expect.objectContaining({
          key: {id: keyId},
          password,
          decryptPassword: 'spending-pw',
          revokeOlder,
        }),
      );
      expect(mockStartCloudBackup).not.toHaveBeenCalled();
      expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
      expect(mockNavigation.dispatch).not.toHaveBeenCalled();
      expect(
        mockDispatch.mock.calls.some(
          ([action]) => action?.payload?.title === 'Backup complete',
        ),
      ).toBe(false);
    },
  );

  it.each([
    [
      'a recovery phrase',
      true,
      ['abandon'],
      'Anyone with your {{cloudName}} account and this password can get to your funds.',
    ],
    [
      'a keyshare',
      false,
      undefined,
      'Anyone with your {{cloudName}} account and this password can get to your keyshare.',
    ],
  ])(
    'when backing up %s, says what the password protects and notes the recovery phrase password: %s',
    (_backup, notesPassphrase, words, warning) => {
      mockRoute.params = {keyId, words, mode: 'create'};
      mockState.WALLET.keys = {
        [keyId]: {id: keyId, properties: {mnemonicHasPassphrase: true}},
      };

      const {getByText, queryByText} = render(<CloudBackupPassword />);

      expect(getByText(warning)).toBeTruthy();
      expect(
        !!queryByText(
          'The backup doesn’t include this key’s recovery phrase password. You’ll need it to restore.',
        ),
      ).toBe(notesPassphrase);
    },
  );

  it('checks the password against the keyshare backups when backing up a shared key again', async () => {
    mockCheckBackupPassword.mockResolvedValue('match');
    mockRoute.params = {keyId, mode: 'again'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId} = render(<CloudBackupPassword />);

    fireEvent.changeText(getByTestId('cloud-backup-password-input'), password);
    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-save-button'));
    });

    expect(mockCheckBackupPassword).toHaveBeenCalledWith(
      password,
      keyId,
      'keyshare',
    );
    expect(mockStartCloudKeyshareBackup).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    'warns that older backups still open with the old password when they could not be deleted (screen focused: %s)',
    async focused => {
      mockNavigation.isFocused.mockReturnValueOnce(focused);
      mockDispatch.mockImplementation(action =>
        action?.type === 'TEST/CLOUD_KEYSHARE_BACKUP'
          ? Promise.resolve(true)
          : undefined,
      );
      mockRoute.params = {keyId, mode: 'change'};
      mockState.WALLET.keys = {[keyId]: {id: keyId}};
      const {getByTestId} = render(<CloudBackupPassword />);

      fireEvent.changeText(
        getByTestId('cloud-backup-password-input'),
        password,
      );
      fireEvent.changeText(
        getByTestId('cloud-backup-confirm-password-input'),
        password,
      );
      await act(async () => {
        fireEvent.press(getByTestId('cloud-backup-save-button'));
      });

      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            title: 'Some older backups weren’t deleted',
          }),
        }),
      );
    },
  );

  it('offers the backup file, keeping the spending password, when the keyshare cannot be saved to the cloud', async () => {
    mockDispatch.mockImplementation(action =>
      action?.type === 'TEST/CLOUD_KEYSHARE_BACKUP'
        ? Promise.reject(new CloudBackupError('unavailable'))
        : undefined,
    );
    mockRoute.params = {keyId, mode: 'create', decryptPassword: 'spending-pw'};
    mockState.WALLET.keys = {[keyId]: {id: keyId}};
    const {getByTestId, getByText} = render(<CloudBackupPassword />);

    fireEvent.changeText(getByTestId('cloud-backup-password-input'), password);
    fireEvent.changeText(
      getByTestId('cloud-backup-confirm-password-input'),
      password,
    );
    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-save-button'));
    });
    fireEvent.press(getByText('Save Backup File Instead'));

    expect(mockNavigation.dispatch).toHaveBeenCalledWith(
      StackActions.replace('ExportTSSWallet', {
        keyId,
        decryptPassword: 'spending-pw',
      }),
    );
  });
});
