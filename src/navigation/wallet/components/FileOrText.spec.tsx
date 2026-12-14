import React from 'react';
import {AppState} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {act, fireEvent, render} from '@test/render';
import FileOrText from './FileOrText';
import {encryptCloudBackup} from '../../../utils/cloud-backup/codec';

const mockDispatch = jest.fn();
const mockRestoreBackup = jest.fn();
const mockUseCloudBackupRestore = jest.fn((_opts: unknown) => ({
  restoreBackup: mockRestoreBackup,
}));
const mockParams: {keyId?: string} = {};
const mockNavigation = {
  addListener: jest.fn(() => jest.fn()),
  navigate: jest.fn(),
  dispatch: jest.fn(),
};
const mockTranslate = (key: string) => key;
const mockLockout = {locked: false, lockMessage: undefined};
const mockOngoingProcess = {
  showOngoingProcess: jest.fn(),
  hideOngoingProcess: jest.fn(),
};
const mockState = {WALLET: {walletTermsAccepted: true}};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: mockTranslate}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockParams}),
}));

jest.mock('../../../utils/hooks', () => ({
  ...jest.requireActual('../../../utils/hooks'),
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../contexts', () => ({
  ...jest.requireActual('../../../contexts'),
  useOngoingProcess: () => mockOngoingProcess,
}));

jest.mock('../../../components/haptic-feedback/haptic', () => jest.fn());

jest.mock('./CloudRestore', () => ({
  useBackupPasswordLockout: () => mockLockout,
  useCloudBackupRestore: (opts: unknown) => mockUseCloudBackupRestore(opts),
}));

const password = 'Str0ng!Backup-Pw';
const exportedBackup = JSON.stringify({iv: 'aXY=', ct: 'Y3Q='});

const cloudBackup = () =>
  encryptCloudBackup(
    {keyId: 'key-1', fingerPrint: 'fp-1', createdAt: 1},
    {mnemonic: 'demo fake words', keyName: 'My Key'},
    password,
  );

const paste = async (getByText: (text: string) => any, text: string) => {
  (Clipboard.getString as jest.Mock).mockResolvedValueOnce(text);
  await act(async () => {
    fireEvent.press(getByText('Paste'));
  });
};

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

describe('FileOrText', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLockout.locked = false;
    mockRestoreBackup.mockResolvedValue('unlocked');
  });

  afterEach(() => {
    delete mockParams.keyId;
    jest.restoreAllMocks();
  });

  it('keeps a pasted backup through the paste alert and clears it on the next inactive', async () => {
    const changeAppState = mockAppStateChanges();
    (Clipboard.getString as jest.Mock).mockResolvedValueOnce(exportedBackup);
    const {getByText, queryByText} = render(<FileOrText />);

    await act(async () => {
      fireEvent.press(getByText('Paste'));
    });
    changeAppState('inactive');

    expect(getByText('Clipboard')).toBeTruthy();

    changeAppState('active');
    changeAppState('inactive');

    expect(queryByText('Clipboard')).toBeNull();
  });

  it('keeps the backup and password through an inactive right after focusing the password', async () => {
    const changeAppState = mockAppStateChanges();
    const {getByTestId, getByText} = render(<FileOrText />);

    await paste(getByText, await cloudBackup());
    changeAppState('active');
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    fireEvent(getByTestId('password-box-input'), 'focus');
    fireEvent.changeText(getByTestId('password-box-input'), password);
    changeAppState('inactive');

    expect(getByText('Clipboard')).toBeTruthy();
    expect(getByTestId('password-box-input').props.value).toBe(password);
  });

  it('drops a paste that resolves after the app went to the background', async () => {
    const changeAppState = mockAppStateChanges();
    let resolvePaste: (text: string) => void = () => {};
    (Clipboard.getString as jest.Mock).mockReturnValueOnce(
      new Promise<string>(resolve => {
        resolvePaste = resolve;
      }),
    );
    const {getByText, queryByText} = render(<FileOrText />);

    fireEvent.press(getByText('Paste'));
    changeAppState('background');
    await act(async () => {
      resolvePaste(exportedBackup);
    });

    expect(queryByText('Clipboard')).toBeNull();
  });

  it('keeps a pasted backup when the app becomes inactive, and clears it in background', async () => {
    const changeAppState = mockAppStateChanges();
    const {getByTestId, getByText, queryByText} = render(<FileOrText />);

    await paste(getByText, await cloudBackup());
    fireEvent.changeText(getByTestId('password-box-input'), password);
    fireEvent.press(getByTestId('show-advanced-options'));
    fireEvent.changeText(getByTestId('passphrase-input'), 'phrase-pw');
    changeAppState('inactive');

    expect(getByText('Clipboard')).toBeTruthy();
    expect(getByTestId('password-box-input').props.value).toBe('');
    expect(getByTestId('passphrase-input').props.value).toBe('');

    changeAppState('background');
    fireEvent.changeText(getByTestId('password-box-input'), password);
    await act(async () => {
      fireEvent.press(getByTestId('import-wallet-button'));
    });

    expect(queryByText('Clipboard')).toBeNull();
    expect(getByText('Required')).toBeTruthy();
  });

  it('keeps the selected key when restoring a backup file to reset its spending password', () => {
    mockParams.keyId = 'selected';
    render(<FileOrText />);

    expect(mockUseCloudBackupRestore).toHaveBeenCalledWith(
      expect.objectContaining({targetKeyId: 'selected'}),
    );
  });

  it('restores a pasted cloud backup with the password and the recovery phrase password', async () => {
    const text = await cloudBackup();
    const {getByTestId, getByText} = render(<FileOrText />);

    await paste(getByText, text);
    fireEvent.changeText(getByTestId('password-box-input'), password);
    fireEvent.press(getByTestId('show-advanced-options'));
    fireEvent.changeText(getByTestId('passphrase-input'), 'phrase-pw');
    await act(async () => {
      fireEvent.press(getByTestId('import-wallet-button'));
    });

    expect(mockRestoreBackup).toHaveBeenCalledWith(
      {source: 'file', text},
      password,
      'phrase-pw',
    );
  });

  it.each([
    ['a cloud backup', cloudBackup, false],
    ['an exported backup', () => Promise.resolve(exportedBackup), true],
  ])(
    'while the backup password is locked, lets the person enter a password for %s: %s',
    async (_case, backup, editable) => {
      mockLockout.locked = true;
      const {getByTestId, getByText} = render(<FileOrText />);

      await paste(getByText, await backup());

      expect(getByTestId('password-box-input').props.editable).toBe(editable);
    },
  );

  it('rejects pasted text that is not a BitPay backup', async () => {
    const {getByText, queryByTestId} = render(<FileOrText />);

    await paste(getByText, 'not a backup');

    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({title: 'Not a BitPay backup file'}),
      }),
    );
    expect(queryByTestId('show-advanced-options')).toBeNull();
  });
});
