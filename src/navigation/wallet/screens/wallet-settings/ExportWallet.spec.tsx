import React from 'react';
import {act, fireEvent, render} from '@test/render';
import Clipboard from '@react-native-clipboard/clipboard';
import ExportWallet from './ExportWallet';
import {BwcProvider} from '../../../../lib/bwc';

const mockNavigation = {setOptions: jest.fn()};
const mockState = {
  WALLET: {
    keys: {
      'key-1': {
        wallets: [
          {
            id: 'wallet-1',
            keyId: 'key-1',
            network: 'livenet',
            toString: () => '{"walletId":"wallet-1"}',
          },
        ],
      },
    },
  },
  CONTACT: {list: []},
};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({
    params: {keyId: 'key-1', walletId: 'wallet-1', keyObj: {}},
  }),
}));

jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('react-native-mail', () => ({mail: jest.fn()}));

const exportWithPassword = async (
  screen: ReturnType<typeof render>,
  password: string,
) => {
  const [passwordInput, confirmInput] = screen.UNSAFE_getAllByType(
    'TextInputMask' as any,
  );
  fireEvent.changeText(passwordInput, password);
  fireEvent.changeText(confirmInput, password);
  await act(async () => {
    fireEvent.press(screen.getByText('Copy to Clipboard'));
  });
};

describe('ExportWallet', () => {
  let encryptWithPassword: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    encryptWithPassword = jest
      .spyOn(BwcProvider.getInstance().getEncryption(), 'encryptWithPassword')
      .mockReturnValue({ct: 'cipher'} as any);
  });

  afterEach(() => {
    encryptWithPassword.mockRestore();
  });

  it('does not export the wallet with a password weaker than strong', async () => {
    const screen = render(<ExportWallet />);

    await exportWithPassword(screen, 'Str0ngPassword');

    expect(screen.getByText('Choose a stronger password')).toBeTruthy();
    expect(encryptWithPassword).not.toHaveBeenCalled();
    expect(Clipboard.setString).not.toHaveBeenCalled();
  });

  it('exports the wallet encrypted with a strong password', async () => {
    const screen = render(<ExportWallet />);

    await exportWithPassword(screen, 'Str0ng!Export-Pw');

    expect(encryptWithPassword).toHaveBeenCalledWith(
      expect.any(String),
      'Str0ng!Export-Pw',
      {iter: 600_000},
    );
    expect(Clipboard.setString).toHaveBeenCalledWith('{"ct":"cipher"}');
  });
});
