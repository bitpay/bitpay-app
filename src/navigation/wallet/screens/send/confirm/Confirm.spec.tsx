import React from 'react';
import {act, fireEvent, render, waitFor} from '@test/render';
import {logManager} from '../../../../../managers/LogManager';
import Confirm from './Confirm';

const BITSO_ADDRESS = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const FIWIND_ADDRESS = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';

const mockWallet = {
  id: 'wallet-1',
  keyId: 'key-1',
  currencyAbbreviation: 'btc',
  chain: 'btc',
  img: '',
  credentials: {n: 1, network: 'livenet'},
};

const makeParams = (
  name: string,
  recipientAddress: string,
  txpAddress = recipientAddress,
) => ({
  wallet: mockWallet,
  recipient: {type: 'contact', name, address: recipientAddress},
  txp: {
    id: `txp-${name}`,
    chain: 'btc',
    feePerKb: 1000,
    outputs: [{toAddress: txpAddress, amount: 1000}],
  },
  txDetails: {
    sendingTo: {recipientFullAddress: recipientAddress},
    sendingFrom: {walletName: 'Bitcoin'},
  },
  amount: '0.00001',
});

let mockParams: ReturnType<typeof makeParams>;
let mockOnSelectFee: (level: string) => void;
let mockOnSaveDescription: (description: string) => void;
const mockCreateProposal = jest.fn();
const mockStartSendPayment = jest.fn((..._args: unknown[]) =>
  Promise.resolve(),
);
const mockDispatch: jest.Mock = jest.fn(action =>
  typeof action === 'function' ? undefined : action,
);
const mockState = {
  WALLET: {keys: {'key-1': {id: 'key-1', wallets: []}}, customizeNonce: false},
  RATE: {rates: {}},
  APP: {defaultAltCurrency: {isoCode: 'USD'}, hideAllBalances: false},
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useRoute: () => ({params: mockParams}),
  useNavigation: () => ({setOptions: jest.fn(), dispatch: jest.fn()}),
}));

jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('../../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../../../utils/hooks/useTSSCalbacks', () => ({
  useTSSCallbacks: () => ({}),
}));

jest.mock('../../../../../store/wallet/effects/tss-send/tss-send', () => ({
  isTSSWallet: () => false,
}));

jest.mock('../../../../../store/wallet/effects/send/send', () => ({
  createProposalAndBuildTxDetails: (...args: unknown[]) =>
    mockCreateProposal(...args),
  handleCreateTxProposalError: jest.fn(),
  showConfirmAmountInfoSheet: jest.fn(),
  startSendPayment: (...args: unknown[]) => mockStartSendPayment(...args),
}));

jest.mock('../../../../../Root', () => ({RootStacks: {TABS: 'Tabs'}}));

jest.mock('../../../../../contexts', () => ({
  ...jest.requireActual('../../../../../contexts'),
  usePaymentSent: () => ({
    showPaymentSent: jest.fn(),
    hidePaymentSent: jest.fn(),
  }),
  useOngoingProcess: () => ({
    showOngoingProcess: jest.fn(),
    hideOngoingProcess: jest.fn(),
  }),
}));

jest.mock('./Shared', () => {
  const {Text} = require('react-native');
  return {
    ...jest.requireActual('./Shared'),
    SendingTo: ({recipient}: {recipient: {recipientFullAddress: string}}) => (
      <Text testID="sending-to-address">{recipient.recipientFullAddress}</Text>
    ),
  };
});

jest.mock('../TransactionLevel', () => ({
  __esModule: true,
  default: ({onCloseModal}: {onCloseModal: (level: string) => void}) => {
    mockOnSelectFee = onCloseModal;
    return null;
  },
}));

jest.mock('./TxDescription', () => ({
  TxDescription: ({onChange}: {onChange: (description: string) => void}) => {
    mockOnSaveDescription = onChange;
    return null;
  },
}));

jest.mock('../../../../../components/swipe-button/SwipeButton', () => {
  const {Pressable} = require('react-native');
  return {
    __esModule: true,
    default: ({onSwipeComplete}: {onSwipeComplete: () => void}) => (
      <Pressable testID="swipe-button" onPress={onSwipeComplete} />
    ),
  };
});

describe('Confirm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('signs the proposal of the latest params when the screen is reused', async () => {
    mockParams = makeParams('Bitso', BITSO_ADDRESS);
    const {getByTestId, rerender} = render(<Confirm />);

    mockParams = makeParams('Fiwind', FIWIND_ADDRESS);
    rerender(<Confirm />);

    expect(getByTestId('sending-to-address').props.children).toBe(
      FIWIND_ADDRESS,
    );
    await act(async () => {
      fireEvent.press(getByTestId('swipe-button'));
    });
    expect(mockStartSendPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        txp: mockParams.txp,
        recipient: mockParams.recipient,
      }),
    );
  });

  it('ignores a description saved for the previous proposal', async () => {
    mockParams = makeParams('Bitso', BITSO_ADDRESS);
    const {getByTestId, rerender} = render(<Confirm />);
    const saveBitsoDescription = mockOnSaveDescription;

    mockParams = makeParams('Fiwind', FIWIND_ADDRESS);
    rerender(<Confirm />);
    act(() => saveBitsoDescription('Bitso payment'));
    await act(async () => {
      fireEvent.press(getByTestId('swipe-button'));
    });

    expect(mockStartSendPayment).toHaveBeenCalledWith(
      expect.objectContaining({txp: mockParams.txp}),
    );
  });

  it('ignores a fee change for the previous proposal that finishes after the screen is reused', async () => {
    mockParams = makeParams('Bitso', BITSO_ADDRESS);
    let resolveProposal: (value: unknown) => void = () => undefined;
    mockCreateProposal.mockReturnValueOnce(
      new Promise(resolve => {
        resolveProposal = resolve;
      }),
    );
    const {getByTestId, rerender} = render(<Confirm />);
    await act(async () => {
      mockOnSelectFee('priority');
    });

    mockParams = makeParams('Fiwind', FIWIND_ADDRESS);
    rerender(<Confirm />);
    const bitsoParams = makeParams('Bitso', BITSO_ADDRESS);
    await act(async () => {
      resolveProposal({txp: bitsoParams.txp, txDetails: {fee: {}}});
    });
    await act(async () => {
      fireEvent.press(getByTestId('swipe-button'));
    });

    expect(mockStartSendPayment).toHaveBeenCalledWith(
      expect.objectContaining({txp: mockParams.txp}),
    );
  });

  it('does not sign a proposal that pays someone other than the recipient', async () => {
    const errorSpy = jest.spyOn(logManager, 'error');
    mockParams = makeParams('Fiwind', FIWIND_ADDRESS, BITSO_ADDRESS);
    const {getByTestId} = render(<Confirm />);

    expect(getByTestId('sending-to-address').props.children).toBe(
      BITSO_ADDRESS,
    );
    await act(async () => {
      fireEvent.press(getByTestId('swipe-button'));
    });

    await waitFor(
      () =>
        expect(mockDispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            payload: expect.objectContaining({
              message: 'Could not build transaction',
            }),
          }),
        ),
      {timeout: 3000},
    );
    expect(mockStartSendPayment).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('[Confirm] Blocked signing'),
    );
  });
});
