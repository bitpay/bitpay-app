import React from 'react';
import {CommonActions} from '@react-navigation/native';
import {useAndroidBackHandler} from 'react-navigation-backhandler';
import {act, fireEvent, render} from '@test/render';
import BackupSharedKey, {BackupSharedKeyParamList} from './BackupSharedKey';

const mockDispatch = jest.fn();
const mockNavigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
  setOptions: jest.fn(),
  isFocused: jest.fn(() => true),
  addListener: jest.fn(() => jest.fn()),
};
const mockVerifyIdentityAction = {type: 'TEST/VERIFY_IDENTITY'};
const mockDecryptPasswordAction = {type: 'TEST/DECRYPT_PASSWORD'};
let mockCancelDecryptPassword = () => {};
const keyId = 'tss-key';
const mockState = {
  APP: {biometricLockActive: false, pinLockActive: true},
  WALLET: {keys: {} as Record<string, any>},
};

const makeKey = (overrides: Record<string, unknown> = {}) =>
  ({
    id: keyId,
    keyName: 'Shared',
    backupComplete: false,
    methods: {isPrivKeyEncrypted: () => false},
    wallets: [{id: 'wallet-1', chain: 'btc'}],
    ...overrides,
  } as any);

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
}));

jest.mock('react-navigation-backhandler', () => ({
  useAndroidBackHandler: jest.fn(),
}));

jest.mock('../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../store/wallet/effects/send/send', () => ({
  verifyIdentity: () => mockVerifyIdentityAction,
}));

jest.mock('../../../store/wallet/effects', () => ({
  ...jest.requireActual('../../../store/wallet/effects'),
  getDecryptPassword: (_key: unknown, onCancel: () => void) => {
    mockCancelDecryptPassword = onCancel;
    return mockDecryptPasswordAction;
  },
}));

jest.mock('../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: () => ({type: 'TEST/TRACK'})},
}));

jest.mock('../../../Root', () => ({RootStacks: {TABS: 'Tabs'}}));
jest.mock('../../tabs/TabsStack', () => ({TabsScreens: {HOME: 'Home'}}));
jest.mock('../WalletGroup', () => ({
  WalletScreens: {
    EXPORT_TSS_WALLET: 'ExportTSSWallet',
    ACCOUNT_DETAILS: 'AccountDetails',
    WALLET_DETAILS: 'WalletDetails',
  },
}));

const renderScreen = (
  key = makeKey(),
  context: BackupSharedKeyParamList['context'] = 'backupExistingTSSKey',
) => {
  mockState.WALLET.keys = {[keyId]: key};
  return render(
    <BackupSharedKey
      route={{params: {context, key}} as any}
      navigation={mockNavigation as any}
    />,
  );
};

const verifyCalls = () =>
  mockDispatch.mock.calls.filter(
    ([action]) => action === mockVerifyIdentityAction,
  );

const decryptCalls = () =>
  mockDispatch.mock.calls.filter(
    ([action]) => action === mockDecryptPasswordAction,
  );

describe('BackupSharedKey', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockState.APP.pinLockActive = true;
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? Promise.resolve()
        : action === mockDecryptPasswordAction
        ? Promise.resolve('spending-pw')
        : action,
    );
  });

  it('asks for the PIN on the first backup only, then opens the chosen method', async () => {
    const {getByTestId} = renderScreen();

    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-button'));
    });
    await act(async () => {
      fireEvent.press(getByTestId('file-backup-button'));
    });

    expect(verifyCalls()).toHaveLength(1);
    expect(mockNavigation.navigate.mock.calls).toEqual([
      [
        'CloudBackupPassword',
        {
          keyId,
          mode: 'create',
          context: 'backupExistingTSSKey',
          decryptPassword: undefined,
        },
      ],
      [
        'ExportTSSWallet',
        {keyId, decryptPassword: undefined, withoutPrivateKey: undefined},
      ],
    ]);
  });

  it('opens one backup when a method is pressed again while the PIN is pending', async () => {
    let unlock = () => {};
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? new Promise<void>(resolve => {
            unlock = resolve;
          })
        : action,
    );
    const {getByTestId} = renderScreen();

    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-button'));
      fireEvent.press(getByTestId('file-backup-button'));
    });
    await act(async () => {
      unlock();
    });

    expect(verifyCalls()).toHaveLength(1);
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(1);
  });

  it('asks for the spending password once while it is open, and again after it was cancelled', async () => {
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? Promise.resolve()
        : action === mockDecryptPasswordAction
        ? new Promise<string>(() => {})
        : action,
    );
    const {getByTestId} = renderScreen(
      makeKey({methods: {isPrivKeyEncrypted: () => true}}),
    );

    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-button'));
    });
    await act(async () => {
      fireEvent.press(getByTestId('file-backup-button'));
    });
    const promptsWhileOpen = decryptCalls().length;
    mockDispatch.mockImplementation(action =>
      action === mockDecryptPasswordAction
        ? Promise.resolve('spending-pw')
        : action,
    );
    await act(async () => {
      mockCancelDecryptPassword();
      fireEvent.press(getByTestId('cloud-backup-button'));
    });

    expect(promptsWhileOpen).toBe(1);
    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'CloudBackupPassword',
      expect.objectContaining({decryptPassword: 'spending-pw'}),
    );
  });

  it.each([
    ['createNewTSSKey', true],
    ['joinTSSKey', true],
    ['backupExistingTSSKey', false],
  ] as const)(
    'for %s, blocks the Android back button: %s',
    (context, blocked) => {
      renderScreen(makeKey(), context);

      const onBack = (useAndroidBackHandler as jest.Mock).mock.calls.at(-1)[0];
      expect(onBack()).toBe(blocked);
    },
  );

  it('does not open a backup when the PIN check fails', async () => {
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? Promise.reject(new Error('PIN check cancelled'))
        : action,
    );
    const {getByTestId} = renderScreen();

    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-button'));
    });

    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('passes on the spending password of an encrypted key', async () => {
    const {getByTestId} = renderScreen(
      makeKey({methods: {isPrivKeyEncrypted: () => true}}),
    );

    await act(async () => {
      fireEvent.press(getByTestId('cloud-backup-button'));
    });

    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'CloudBackupPassword',
      expect.objectContaining({decryptPassword: 'spending-pw'}),
    );
  });

  it.each([
    ['Back Up Again', 'again'],
    ['Change Backup Password', 'change'],
  ])(
    'once backed up to the cloud, %s opens the cloud backup in %s mode',
    async (link, mode) => {
      const {getByText} = renderScreen(
        makeKey({backupComplete: true, cloudBackupTimestamp: 1700000000000}),
      );

      expect(getByText('Last backed up {{date}}.')).toBeTruthy();

      await act(async () => {
        fireEvent.press(getByText(link));
      });

      expect(mockNavigation.navigate).toHaveBeenCalledWith(
        'CloudBackupPassword',
        expect.objectContaining({mode}),
      );
    },
  );

  it('does not mark the backup file as completed for a key backed up without a cloud date', async () => {
    const {getByTestId, queryByText} = renderScreen(
      makeKey({backupComplete: true}),
    );

    expect(queryByText('Completed')).toBeNull();

    await act(async () => {
      fireEvent.press(getByTestId('file-backup-button'));
    });

    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'ExportTSSWallet',
      expect.objectContaining({keyId}),
    );
  });

  it('saves a file without the private key from the advanced methods', async () => {
    const {getByText} = renderScreen();

    fireEvent.press(getByText('Advanced Methods'));
    await act(async () => {
      fireEvent.press(getByText('Save File Without Private Key'));
    });

    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'ExportTSSWallet',
      expect.objectContaining({withoutPrivateKey: true}),
    );
  });

  it.each([
    ['createNewTSSKey', true, true],
    ['joinTSSKey', false, false],
    ['backupExistingTSSKey', true, false],
  ] as const)(
    'for %s, backed up: %s, finishes with the new shared wallet: %s',
    (context, backupComplete, finishes) => {
      const {getByText, queryByText} = renderScreen(
        makeKey({backupComplete}),
        context,
      );

      if (!finishes) {
        expect(queryByText('Continue')).toBeNull();
        return;
      }
      fireEvent.press(getByText('Continue'));
      fireEvent.press(getByText('View Shared Wallet'));

      expect(mockNavigation.dispatch).toHaveBeenCalledWith(
        CommonActions.reset({
          index: 1,
          routes: [
            {name: 'Tabs', params: {screen: 'Home'}},
            {name: 'WalletDetails', params: {walletId: 'wallet-1'}},
          ],
        }),
      );
    },
  );

  it('offers PIN setup before any backup if app lock is off', () => {
    mockState.APP.pinLockActive = false;
    const {getByText, queryByTestId} = renderScreen();

    fireEvent.press(getByText('Set a PIN'));

    expect(queryByTestId('cloud-backup-button')).toBeNull();
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'APP/SHOW_PIN_MODAL',
        payload: expect.objectContaining({type: 'set'}),
      }),
    );
    expect(verifyCalls()).toHaveLength(0);
  });
});
