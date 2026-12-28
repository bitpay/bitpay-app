import fs from 'fs';
import path from 'path';
import React from 'react';
import {Platform} from 'react-native';
import {act, fireEvent, render, within} from '@test/render';
import MoonpaySellCheckout from '../../navigation/services/sell-crypto/screens/MoonpaySellCheckout';
import RampSellCheckout from '../../navigation/services/sell-crypto/screens/RampSellCheckout';
import SimplexSellCheckout from '../../navigation/services/sell-crypto/screens/SimplexSellCheckout';
import SwapCryptoApproveErc20 from '../../navigation/services/swap-crypto/screens/SwapCryptoApproveErc20';
import SwapCryptoRoot from '../../navigation/services/swap-crypto/screens/SwapCryptoRoot';
import WalletConnectConfirm from '../../navigation/wallet-connect/screens/WalletConnectConfirm';
import TransactionProposalDetails from '../../navigation/wallet/screens/TransactionProposalDetails';
import TransactionProposalNotifications from '../../navigation/wallet/screens/TransactionProposalNotifications';
import BillConfirm from '../../navigation/wallet/screens/send/confirm/BillConfirm';
import Confirm from '../../navigation/wallet/screens/send/confirm/Confirm';
import GiftCardConfirm from '../../navigation/wallet/screens/send/confirm/GiftCardConfirm';
import PayProConfirm from '../../navigation/wallet/screens/send/confirm/PayProConfirm';

let mockParams: any;
let mockDispatchResult: any;
const mockDispatch = jest.fn(() => mockDispatchResult);
const mockNavigation = {
  canGoBack: jest.fn(() => true),
  dispatch: jest.fn(),
  goBack: jest.fn(),
  navigate: jest.fn(),
  setOptions: jest.fn(),
};
const mockTranslate = (key: string) => key;

const makeProposal = (id: string) => ({
  id,
  walletId: 'bwc-wallet-1',
  copayerId: 'copayer-1',
  chain: 'eth',
  coin: 'eth',
  actions: [],
  status: 'pending',
  requiredSignatures: 2,
  amount: 1,
  amountStr: '1 USDC',
});

const wallet = {
  id: 'wallet-1',
  keyId: 'key-1',
  chain: 'eth',
  network: 'livenet',
  currencyAbbreviation: 'usdc',
  tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  credentials: {
    walletId: 'bwc-wallet-1',
    walletName: 'Family Savings',
    network: 'livenet',
    m: 2,
    n: 2,
  },
  pendingTxps: [makeProposal('txp-1'), makeProposal('txp-2')],
  getFeeLevels: jest.fn(),
};

const mockState = {
  APP: {
    defaultAltCurrency: {isoCode: 'USD'},
    network: 'livenet',
  },
  BITPAY_ID: {user: {}},
  CONTACT: {list: []},
  LOCATION: {},
  RATE: {rates: {}},
  SELL_CRYPTO: {
    moonpay: {'order-1': {transaction_id: 'tx-1', external_id: 'order-1'}},
    ramp: {'order-1': {quote_id: 'quote-1', sale_view_token: 'token-1'}},
  },
  SHOP: {giftCards: {livenet: []}},
  WALLET: {
    keys: {'key-1': {id: 'key-1', isReadOnly: false, wallets: [wallet]}},
  },
  WALLET_CONNECT_V2: {
    requests: [{topic: 'topic-1'}],
    sessions: [{topic: 'topic-1'}],
  },
};

const amount = {cryptoAmount: '1 USDC', fiatAmount: '$1.00'};
const txDetails = {
  fee: {...amount, feeLevel: 'normal'},
  networkCost: amount,
  sendingFrom: {walletName: 'Family Savings'},
  sendingTo: {recipientAddress: 'address-1'},
  subTotal: amount,
  total: amount,
};
const confirmParams = {
  wallet,
  recipient: {address: 'address-1'},
  txDetails,
};

jest.mock('react-native-safe-area-context', () => {
  const {View} = require('react-native');
  return {
    SafeAreaListener: View,
    SafeAreaView: (props: any) => <View {...props} testID="safe-area" />,
    useSafeAreaInsets: () => ({bottom: 34, left: 0, right: 0, top: 0}),
  };
});

jest.mock('ethers', () => jest.requireActual('ethers'));

jest.mock('react-i18next', () => ({
  Trans: () => null,
  useTranslation: () => ({t: mockTranslate}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: jest.fn(),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockParams}),
  useTheme: () => ({dark: false, colors: {}}),
}));

jest.mock('../../contexts', () => ({
  ...jest.requireActual('../../contexts'),
  useOngoingProcess: () => ({
    showOngoingProcess: jest.fn(),
    hideOngoingProcess: jest.fn(),
  }),
  usePaymentSent: () => ({
    showPaymentSent: jest.fn(),
    hidePaymentSent: jest.fn(),
  }),
  useTokenContext: () => ({tokenOptionsByAddress: {}, tokenDataByAddress: {}}),
}));

jest.mock('../../utils/hooks/useAppDispatch', () => ({
  __esModule: true,
  default: () => mockDispatch,
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../utils/hooks/useAppSelector', () => {
  const useAppSelector = (selector: (state: typeof mockState) => unknown) =>
    selector(mockState);
  return {__esModule: true, default: useAppSelector, useAppSelector};
});

jest.mock('../../store/buy-crypto/effects/moonpay/moonpay', () => ({
  ...jest.requireActual('../../store/buy-crypto/effects/moonpay/moonpay'),
  moonpayGetSellTransactionDetails: () => new Promise(() => {}),
}));
jest.mock('../../store/buy-crypto/effects/ramp/ramp', () => ({
  ...jest.requireActual('../../store/buy-crypto/effects/ramp/ramp'),
  rampGetSellTransactionDetails: () => new Promise(() => {}),
}));

jest.mock(
  '../../navigation/wallet/components/MultipleOutputsTx',
  () => () => null,
);
jest.mock('../list/TransactionProposalRow', () => () => null);
jest.mock('../modal/base/sheet/SheetModal', () => () => null);
jest.mock('./SwipeButton', () => {
  const {View} = require('react-native');
  return () => <View testID="swipe-button" />;
});

const screens: Record<
  string,
  {
    Screen: React.ComponentType<any>;
    params?: object;
    dispatchResult?: object;
    pressText?: string;
  }
> = {
  'navigation/services/sell-crypto/screens/MoonpaySellCheckout.tsx': {
    Screen: MoonpaySellCheckout,
    params: {sellCryptoExternalId: 'order-1', wallet, amount: 1},
  },
  'navigation/services/sell-crypto/screens/RampSellCheckout.tsx': {
    Screen: RampSellCheckout,
    params: {sellCryptoExternalId: 'order-1', wallet, amount: 1},
  },
  'navigation/services/sell-crypto/screens/SimplexSellCheckout.tsx': {
    Screen: SimplexSellCheckout,
    params: {simplexQuoteOffer: {}, wallet, amount: 1},
  },
  'navigation/services/swap-crypto/screens/SwapCryptoApproveErc20.tsx': {
    Screen: SwapCryptoApproveErc20,
    params: {
      wallet,
      spenderData: {
        address: '0x1111111254eeb25477b68fb85ed929f73a960582',
        amount: '1',
      },
    },
    dispatchResult: {unitDecimals: 6},
  },
  'navigation/services/swap-crypto/screens/SwapCryptoRoot.tsx': {
    Screen: SwapCryptoRoot,
  },
  'navigation/wallet-connect/screens/WalletConnectConfirm.tsx': {
    Screen: WalletConnectConfirm,
    params: {...confirmParams, request: {params: {}}, topic: 'topic-1'},
    dispatchResult: {txDetails},
  },
  'navigation/wallet/screens/TransactionProposalDetails.tsx': {
    Screen: TransactionProposalDetails,
    params: {transactionId: 'txp-1', walletId: 'wallet-1', keyId: 'key-1'},
    dispatchResult: {...makeProposal('txp-1'), pendingForUs: true},
  },
  'navigation/wallet/screens/TransactionProposalNotifications.tsx': {
    Screen: TransactionProposalNotifications,
    pressText: 'Select All',
  },
  'navigation/wallet/screens/send/confirm/BillConfirm.tsx': {
    Screen: BillConfirm,
    params: {
      ...confirmParams,
      billPayments: [
        {
          amount: 1,
          billPayAccount: {
            type: 'credit',
            credit: {merchantName: 'Merchant', mask: '1234'},
          },
        },
      ],
    },
  },
  'navigation/wallet/screens/send/confirm/Confirm.tsx': {
    Screen: Confirm,
    params: {...confirmParams, txp: makeProposal('txp-1')},
  },
  'navigation/wallet/screens/send/confirm/GiftCardConfirm.tsx': {
    Screen: GiftCardConfirm,
    params: {
      ...confirmParams,
      amount: 1,
      cardConfig: {displayName: 'Merchant', currency: 'USD'},
      coupons: [],
    },
  },
  'navigation/wallet/screens/send/confirm/PayProConfirm.tsx': {
    Screen: PayProConfirm,
    params: {
      ...confirmParams,
      invoice: {expirationTime: Date.now() + 60000},
      payProOptions: {payProUrl: 'https://bitpay.com/i/invoice-1'},
    },
  },
};

describe('screens with a SwipeButton', () => {
  const os = Platform.OS;

  beforeEach(() => {
    jest.useFakeTimers();
    Platform.OS = 'ios';
  });

  afterEach(() => {
    jest.useRealTimers();
    Platform.OS = os;
  });

  it('are all covered by this spec', () => {
    const src = path.resolve(__dirname, '../..');
    const screensWithSwipeButton = (
      fs.readdirSync(src, {recursive: true}) as string[]
    ).filter(
      file =>
        file.endsWith('.tsx') &&
        !file.endsWith('.spec.tsx') &&
        fs
          .readFileSync(path.join(src, file), 'utf8')
          .includes('import SwipeButton from'),
    );

    expect(Object.keys(screens).sort()).toEqual(screensWithSwipeButton.sort());
  });

  it.each(Object.entries(screens))(
    '%s keeps it above the home indicator',
    async (_file, {Screen, params = {}, dispatchResult, pressText}) => {
      mockParams = params;
      mockDispatchResult = dispatchResult ?? {keyWallets: []};

      const {getByTestId, getByText} = render(
        <Screen navigation={mockNavigation} route={{params}} />,
      );
      await act(async () => {});
      if (pressText) {
        fireEvent.press(getByText(pressText));
      }

      const safeArea = getByTestId('safe-area');
      expect(within(safeArea).getByTestId('swipe-button')).toBeTruthy();
      expect(safeArea.props.edges).toContain('bottom');
    },
  );

  it('does not add the bottom inset to the proposals list while nothing is selected', async () => {
    mockParams = {};
    mockDispatchResult = {keyWallets: []};

    const {getByTestId, queryByTestId} = render(
      <TransactionProposalNotifications />,
    );
    await act(async () => {});

    expect(queryByTestId('swipe-button')).toBeNull();
    expect(getByTestId('safe-area').props.edges).not.toContain('bottom');
  });
});
