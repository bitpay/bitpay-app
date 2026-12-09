import React from 'react';
import {Platform} from 'react-native';
import {act, fireEvent, render, waitFor} from '@test/render';
import ExportTSSWallet from './ExportTSSWallet';
import {BwcProvider} from '../../../../lib/bwc';
import RNFS from 'react-native-fs';
import {WalletActions} from '../../../../store/wallet';
import {
  CloudBackupError,
  connectToCloud,
  saveCloudKeyshare,
} from '../../../../utils/cloud-backup/storage';

const mockShare = jest.fn();
const mockVerifyIdentityAction = {type: 'TEST/VERIFY_IDENTITY'};
const mockDispatch: jest.Mock = jest.fn();
const mockNavigation = {
  setOptions: jest.fn(),
  dispatch: jest.fn(),
  goBack: jest.fn(),
};
const keyId = 'tss-key';
const mockState: {
  APP: {biometricLockActive: boolean; pinLockActive: boolean};
  WALLET: {keys: Record<string, any>};
} = {
  APP: {biometricLockActive: false, pinLockActive: true},
  WALLET: {keys: {}},
};

const makeKey = (walletName: string) => ({
  id: keyId,
  methods: {
    isPrivKeyEncrypted: () => false,
    toObj: () => ({keychain: {}}),
  },
  wallets: [{walletName, credentials: {toObj: () => ({keyId})}}],
});

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: {keyId, context: 'createNewTSSKey'}}),
}));

jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
  useMount: jest.requireActual('../../../../utils/hooks/useMount').useMount,
}));

jest.mock('../../../../store/wallet/effects/send/send', () => ({
  verifyIdentity: () => mockVerifyIdentityAction,
}));

jest.mock('../../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: () => ({type: 'TEST/TRACK'})},
}));

jest.mock('../../../../utils/helper-methods', () => ({
  ...jest.requireActual('../../../../utils/helper-methods'),
  sleep: () => Promise.resolve(),
  isAndroidStoragePermissionGranted: () => Promise.resolve(),
}));

jest.mock('../../../../utils/share', () => ({
  shareFile: (opts: unknown) => () => mockShare(opts),
}));

jest.mock('react-native-fs', () => ({
  TemporaryDirectoryPath: '/tmp',
  writeFile: jest.fn(() => Promise.resolve()),
  unlink: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../../../utils/cloud-backup/storage', () => ({
  ...jest.requireActual('../../../../utils/cloud-backup/storage'),
  connectToCloud: jest.fn(() => Promise.resolve()),
  saveCloudKeyshare: jest.fn(),
}));

jest.mock('../../../../Root', () => ({RootStacks: {TABS: 'Tabs'}}));
jest.mock('../../../tabs/TabsStack', () => ({TabsScreens: {HOME: 'Home'}}));
jest.mock('../../WalletGroup', () => ({WalletScreens: {}}));

const strongPassword = 'Str0ng!Keyshare-Pw';

const saveBackup = (
  screen: ReturnType<typeof render>,
  button = 'Save Backup File',
  password = 'backup-password',
) => {
  screen
    .UNSAFE_getAllByType('TextInputMask' as any)
    .forEach(input => fireEvent.changeText(input, password));
  fireEvent.press(screen.getByText(button));
};

const renderVerified = async () => {
  const screen = render(<ExportTSSWallet />);
  await act(async () => {});
  return screen;
};

const mockConnectToCloud = connectToCloud as jest.Mock;
const mockSaveCloudKeyshare = saveCloudKeyshare as jest.Mock;

const shownSheets = () =>
  mockDispatch.mock.calls.filter(
    ([action]) => action?.type === 'APP/SHOW_BOTTOM_NOTIFICATION_MODAL',
  );

describe('ExportTSSWallet', () => {
  const os = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(BwcProvider.getInstance().getEncryption(), 'encryptWithPassword')
      .mockReturnValue({ct: 'cipher'} as any);
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? Promise.resolve()
        : typeof action === 'function'
        ? action(mockDispatch)
        : action,
    );
    mockState.APP.pinLockActive = true;
  });

  it('asks for the PIN before showing the keyshare backup', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    let verifyIdentity = () => {};
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? new Promise<void>(resolve => {
            verifyIdentity = resolve;
          })
        : action,
    );
    const screen = render(<ExportTSSWallet />);

    expect(screen.queryByText('Save Backup File')).toBeNull();

    await act(async () => verifyIdentity());

    expect(screen.getByText('Save Backup File')).toBeTruthy();
  });

  it('leaves without showing the keyshare backup when the PIN check fails', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    mockDispatch.mockImplementation(action =>
      action === mockVerifyIdentityAction
        ? Promise.reject(new Error('PIN check cancelled'))
        : action,
    );

    const screen = await renderVerified();

    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Save Backup File')).toBeNull();
  });

  it('offers PIN setup before showing the keyshare backup if app lock is off', () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    mockState.APP.pinLockActive = false;
    const screen = render(<ExportTSSWallet />);

    fireEvent.press(screen.getByText('Set a PIN'));

    expect(screen.queryByText('Save Backup File')).toBeNull();
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'APP/SHOW_PIN_MODAL',
        payload: expect.objectContaining({type: 'set'}),
      }),
    );
    expect(mockDispatch).not.toHaveBeenCalledWith(mockVerifyIdentityAction);
  });

  afterEach(() => {
    Platform.OS = os;
  });

  it('keeps path and URI characters of the wallet name out of the backup file path', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings #1 / BTC:ETH?%')};
    mockShare.mockImplementation(() => Promise.resolve());
    const screen = await renderVerified();

    saveBackup(screen);

    await waitFor(() => expect(RNFS.writeFile).toHaveBeenCalled());
    const [path] = (RNFS.writeFile as jest.Mock).mock.calls[0];
    expect(path).toMatch(/^\/tmp\/[^/]*-Keyshare-Savings _1 _ BTC_ETH__\.txt$/);
    expect(mockShare).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.stringContaining('Savings #1 / BTC:ETH?%'),
      }),
    );
  });

  it('saves the encrypted keyshare to the cloud and marks the key backed up', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    mockSaveCloudKeyshare.mockResolvedValue(1700000000000);
    const screen = await renderVerified();

    saveBackup(screen, 'Save to {{cloudName}}', strongPassword);

    await waitFor(() =>
      expect(mockDispatch).toHaveBeenCalledWith(
        WalletActions.setCloudBackupComplete({
          keyId,
          timestamp: 1700000000000,
        }),
      ),
    );
    expect(
      BwcProvider.getInstance().getEncryption().encryptWithPassword,
    ).toHaveBeenCalledWith(
      expect.stringContaining('"isTSS":true'),
      strongPassword,
      {iter: 600_000},
    );
    expect(mockSaveCloudKeyshare).toHaveBeenCalledWith(
      keyId,
      JSON.stringify({ct: 'cipher'}),
    );
    expect(shownSheets()).toEqual([]);
  });

  it.each([
    [
      'is missing a requirement',
      'backup-password',
      'Must contain at least 8 characters, one uppercase, one lowercase, one number and one special character',
    ],
    ['is too easy to guess', 'Password1!', 'Too easy to guess.'],
  ])(
    'does not save to the cloud a password that %s',
    async (_case, password, expectedError) => {
      mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
      const screen = await renderVerified();

      saveBackup(screen, 'Save to {{cloudName}}', password);
      await act(async () => {});

      expect(screen.getByText(expectedError)).toBeTruthy();
      expect(mockSaveCloudKeyshare).not.toHaveBeenCalled();
    },
  );

  it('does not offer the cloud for a keyshare backup without its private key', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    const screen = await renderVerified();

    fireEvent.press(screen.getByText('Show Advanced Options'));
    fireEvent.press(screen.getByText('Do not include private key'));

    expect(screen.queryByText('Save to {{cloudName}}')).toBeNull();
  });

  it('opens the Google account chooser without uploading the keyshare', async () => {
    Platform.OS = 'android';
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    mockConnectToCloud.mockRejectedValueOnce(
      new CloudBackupError('unavailable'),
    );
    const screen = await renderVerified();

    saveBackup(screen, 'Save to {{cloudName}}', strongPassword);

    await waitFor(() => expect(shownSheets()).toHaveLength(1));
    const [connect] = shownSheets()[0][0].payload.actions;
    expect(connect.text).toBe('Connect');

    await act(async () => {
      await connect.action();
    });

    expect(mockConnectToCloud).toHaveBeenCalledTimes(2);
    expect(mockConnectToCloud).toHaveBeenLastCalledWith({chooseAccount: true});
    expect(mockSaveCloudKeyshare).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalledWith(
      WalletActions.setBackupComplete(keyId),
    );
  });

  it.each([
    [
      'explains a failed save',
      'unavailable',
      [
        'Sign in to {{cloudName}} on this device and allow BitPay to use it, then try again.',
      ],
    ],
    ['stays quiet when the person cancels', 'cancelled', []],
  ])('%s', async (_case, reason, messages) => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    mockSaveCloudKeyshare.mockRejectedValue(
      new CloudBackupError(reason as any),
    );
    const screen = await renderVerified();

    saveBackup(screen, 'Save to {{cloudName}}', strongPassword);

    await waitFor(() => expect(mockSaveCloudKeyshare).toHaveBeenCalled());
    await act(async () => {});

    expect(shownSheets().map(([action]) => action.payload.message)).toEqual(
      messages,
    );
    expect(mockDispatch).not.toHaveBeenCalledWith(
      WalletActions.setCloudBackupComplete({
        keyId,
        timestamp: expect.any(Number),
      }),
    );
  });
});
