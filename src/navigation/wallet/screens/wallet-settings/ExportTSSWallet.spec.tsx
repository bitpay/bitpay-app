import React from 'react';
import {act, fireEvent, render, waitFor} from '@test/render';
import RNFS from 'react-native-fs';
import ExportTSSWallet, {ExportTSSWalletParamList} from './ExportTSSWallet';
import {WalletActions} from '../../../../store/wallet';
import {encryptKeyshareBackup} from '../../../../store/wallet/effects/cloud-backup/cloud-backup';

const mockShare = jest.fn();
const mockDispatch: jest.Mock = jest.fn();
const mockNavigation = {
  setOptions: jest.fn(),
  goBack: jest.fn(),
  isFocused: jest.fn(() => true),
};
const keyId = 'tss-key';
const backupPassword = 'Str0ng!Backup-Pw';
let mockRouteParams: ExportTSSWalletParamList;
const mockState: {WALLET: {keys: Record<string, any>}} = {
  WALLET: {keys: {}},
};

const makeKey = (walletName: string) => ({
  id: keyId,
  wallets: [{walletName}],
});

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

jest.mock('@react-navigation/elements', () => ({
  ...jest.requireActual('@react-navigation/elements'),
  useHeaderHeight: () => 0,
}));

jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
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

jest.mock('../../../../store/wallet/effects/cloud-backup/cloud-backup', () => ({
  encryptKeyshareBackup: jest.fn(() => '{"ct":"cipher"}'),
}));

jest.mock('../../WalletGroup', () => ({WalletScreens: {}}));

const saveBackup = (
  screen: ReturnType<typeof render>,
  password = backupPassword,
  confirmPassword = password,
) => {
  fireEvent.changeText(
    screen.getByTestId('keyshare-file-password-input'),
    password,
  );
  fireEvent.changeText(
    screen.getByTestId('keyshare-file-confirm-password-input'),
    confirmPassword,
  );
  fireEvent.press(screen.getByTestId('save-keyshare-file-button'));
};

describe('ExportTSSWallet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {keyId};
    mockShare.mockImplementation(() => Promise.resolve());
    mockDispatch.mockImplementation(action =>
      typeof action === 'function' ? action(mockDispatch) : action,
    );
  });

  it('keeps path and URI characters of the wallet name out of the backup file path', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings #1 / BTC:ETH?%')};
    const screen = render(<ExportTSSWallet />);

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

  it('encrypts the keyshare with the spending password it was given, marks the key backed up and goes back', async () => {
    const key = makeKey('Savings');
    mockState.WALLET.keys = {[keyId]: key};
    mockRouteParams = {keyId, decryptPassword: 'spending-pw'};
    const screen = render(<ExportTSSWallet />);

    saveBackup(screen);

    await waitFor(() => expect(mockNavigation.goBack).toHaveBeenCalled());
    expect(encryptKeyshareBackup).toHaveBeenCalledWith(key, backupPassword, {
      decryptPassword: 'spending-pw',
      withoutPrivateKey: undefined,
    });
    expect(mockDispatch).toHaveBeenCalledWith(
      WalletActions.setBackupComplete(keyId),
    );
  });

  it('shares one file when the keyboard submits while the save is running', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    let finishShare = () => {};
    mockShare.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          finishShare = resolve;
        }),
    );
    const screen = render(<ExportTSSWallet />);

    saveBackup(screen);
    await waitFor(() => expect(mockShare).toHaveBeenCalled());
    fireEvent(
      screen.getByTestId('keyshare-file-confirm-password-input'),
      'submitEditing',
    );
    await act(async () => {
      finishShare();
    });

    expect(mockShare).toHaveBeenCalledTimes(1);
    expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('does not go back when the screen lost focus during the share', async () => {
    mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
    mockNavigation.isFocused.mockReturnValueOnce(false);
    const screen = render(<ExportTSSWallet />);

    saveBackup(screen);

    await waitFor(() =>
      expect(mockDispatch).toHaveBeenCalledWith(
        WalletActions.setBackupComplete(keyId),
      ),
    );
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it('leaves the private key out, says so in the file name and does not mark the key backed up when asked', async () => {
    const key = makeKey('Savings');
    mockState.WALLET.keys = {[keyId]: key};
    mockRouteParams = {keyId, withoutPrivateKey: true};
    const screen = render(<ExportTSSWallet />);

    saveBackup(screen);

    await waitFor(() => expect(mockNavigation.goBack).toHaveBeenCalled());
    expect(encryptKeyshareBackup).toHaveBeenCalledWith(key, backupPassword, {
      decryptPassword: undefined,
      withoutPrivateKey: true,
    });
    expect((RNFS.writeFile as jest.Mock).mock.calls[0][0]).toContain(
      'Savings (No Private Key)',
    );
    expect(mockDispatch).not.toHaveBeenCalledWith(
      WalletActions.setBackupComplete(keyId),
    );
  });

  it.each([
    ['a weak password', 'password', 'password', 'Choose a stronger password'],
    [
      'a confirmation that does not match',
      backupPassword,
      `${backupPassword}x`,
      'Passwords don’t match',
    ],
  ])(
    'does not save the file with %s',
    async (_case, password, confirmPassword, expectedError) => {
      mockState.WALLET.keys = {[keyId]: makeKey('Savings')};
      const screen = render(<ExportTSSWallet />);

      saveBackup(screen, password, confirmPassword);
      await act(async () => {});

      expect(screen.getByText(expectedError)).toBeTruthy();
      expect(encryptKeyshareBackup).not.toHaveBeenCalled();
      expect(mockShare).not.toHaveBeenCalled();
    },
  );
});
