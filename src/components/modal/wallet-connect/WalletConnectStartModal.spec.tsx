import React from 'react';
import {act, fireEvent, render} from '@test/render';
import {WalletConnectStartModal} from './WalletConnectStartModal';

const ADDRESS = '0x1111111111111111111111111111111111111111';

const mockDispatch = jest.fn((action: unknown) =>
  typeof action === 'function' ? action() : action,
);
const mockWCErrorBottomNotification = jest.fn(
  (_props: {actions: {action: () => void}[]}) => null,
);
const mockAccount = {
  accountName: 'EVM Account',
  receiveAddress: ADDRESS,
  wallets: [{chain: 'eth', network: 'livenet', receiveAddress: ADDRESS}],
};
const mockState = {
  APP: {
    showWalletConnectStartModal: true,
    defaultAltCurrency: {isoCode: 'USD'},
  },
  WALLET: {keys: {'key-1': {id: 'key-1', wallets: []}}},
  WALLET_CONNECT_V2: {
    proposal: {
      id: 7,
      topic: 'pairing-1',
      params: {authPayload: {chains: ['eip155:1']}},
    },
  },
};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (value: string) => value}),
}));

jest.mock('../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../base/sheet/SheetModal', () => ({
  __esModule: true,
  default: ({children}: {children: React.ReactNode}) => children,
}));

jest.mock('./AccountWCV2RowModal', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('./WCErrorBottomNotification', () => ({
  __esModule: true,
  default: (props: {actions: {action: () => void}[]}) =>
    mockWCErrorBottomNotification(props),
}));

jest.mock('../../../store/wallet-connect-v2/wallet-connect-v2.effects', () => ({
  RETRYABLE_SIGNING_ERRORS: [],
  walletConnectV2approveSessionAuthenticateProposal: () => () =>
    Promise.reject(new Error('cannot sign')),
}));

jest.mock('../../../store/wallet/utils/wallet', () => ({
  buildAccountList: () => [mockAccount],
}));

jest.mock('../../../store/app/app.effects', () => ({
  openUrlWithInAppBrowser: jest.fn(),
}));

jest.mock('../../../Root', () => ({RootStacks: {TABS: 'Tabs'}}));

jest.mock('../../../navigation/wallet-connect/WalletConnectGroup', () => ({
  WalletConnectScreens: {WC_CONNECTIONS: 'WalletConnectConnections'},
}));

describe('WalletConnectStartModal', () => {
  it('closes when OK is pressed on the error of a SIWE request that could not be signed', async () => {
    const {getByText} = render(<WalletConnectStartModal />);

    await act(async () => {
      fireEvent.press(getByText('Connect'));
    });
    expect(mockDispatch).not.toHaveBeenCalledWith({
      type: 'APP/DISMISS_WALLET_CONNECT_START_MODAL',
    });

    act(() => {
      mockWCErrorBottomNotification.mock.lastCall?.[0].actions[0].action();
    });

    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'APP/DISMISS_WALLET_CONNECT_START_MODAL',
    });
  });
});
