import React from 'react';
import {act, fireEvent, render} from '@test/render';
import {BwcProvider} from '../../../lib/bwc';
import WalletSettings from './WalletSettings';

const mockDispatch = jest.fn();
const mockNavigation = {navigate: jest.fn(), setOptions: jest.fn()};
const mockState: {WALLET: {keys: Record<string, any>}} = {
  WALLET: {keys: {}},
};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: {keyId: 'key-1', walletId: 'wallet-1'}}),
}));

jest.mock('../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../utils/helper-methods', () => ({
  ...jest.requireActual('../../../utils/helper-methods'),
  sleep: () => Promise.resolve(),
}));

describe('WalletSettings', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([false, true])(
    'exports a passphrase-protected key with both fingerprints (encrypted: %s)',
    async encrypted => {
      const bwc = BwcProvider.getInstance();
      const methods = bwc.createKey({seedType: 'new', passphrase: 'extra'});
      const password = 'spending-password';
      if (encrypted) {
        methods.encrypt(password);
        methods.encrypt(password, undefined, 'EDDSA');
      }
      mockState.WALLET.keys['key-1'] = {
        methods,
        properties: methods.toObj(),
        wallets: [
          {id: 'wallet-1', chain: 'btc', credentials: {walletName: 'Savings'}},
        ],
      };
      const {getByText} = render(<WalletSettings />);

      fireEvent.press(getByText('Export Wallet'));
      if (encrypted) {
        const [modal] = mockDispatch.mock.calls[0];
        await act(async () => modal.payload.onSubmitHandler(password));
      }

      const [, {keyObj}] = mockNavigation.navigate.mock.calls[0];
      const restored = bwc.createKey({seedType: 'object', seedData: keyObj});
      expect(restored.toObj()).toMatchObject({
        mnemonicHasPassphrase: true,
        fingerPrint: methods.fingerPrint,
        fingerPrintEDDSA: methods.fingerPrintEDDSA,
      });
    },
  );
});
