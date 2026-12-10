import React from 'react';
import {act, render} from '@test/render';
import SwapCryptoApproveErc20 from './SwapCryptoApproveErc20';
import {publishAndSign} from '../../../../store/wallet/effects/send/send';

let mockSwipeProps: any;
let mockBeforeRemove: ((event: any) => void) | undefined;
let mockParams: any;
const mockNavigation = {
  getState: jest.fn(() => ({key: 'stack-1', routes: [{key: 'approve-1'}]})),
  dispatch: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn((name: string, listener: (event: any) => void) => {
    if (name === 'beforeRemove') {
      mockBeforeRemove = listener;
    }
    return () => {};
  }),
};
const mockDispatch: any = jest.fn((action: any) =>
  typeof action === 'function' ? action(mockDispatch, () => ({})) : action,
);
let mockSettlePublish: {
  resolve: (tx: any) => void;
  reject: (err: any) => void;
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({key: 'approve-1', params: mockParams}),
}));

// The approve calldata is encoded for real (setup mocks ethers out)
jest.mock('ethers', () => jest.requireActual('ethers'));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: () => ({id: 'key-1'}),
  useLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

jest.mock('../../../../store/wallet/effects/send/send', () => ({
  createTxProposal: jest.fn(() => async () => ({id: 'txp-1', fee: 100})),
  publishAndSign: jest.fn(
    () => () =>
      new Promise((resolve, reject) => {
        mockSettlePublish = {resolve, reject};
      }),
  ),
}));

jest.mock(
  '../../../../store/external-services/external-services.effects',
  () => ({getSpenderApprovalWhitelist: () => async () => []}),
);

jest.mock('../../../../store/wallet/utils/currency', () => ({
  ...jest.requireActual('../../../../store/wallet/utils/currency'),
  GetPrecision: () => () => ({unitDecimals: 6}),
}));

jest.mock('../../../../store/wallet/effects/amount/amount', () => ({
  FormatAmountStr: () => () => '0.0001 ETH',
}));

jest.mock('../../../../components/swipe-button/SwipeButton', () => ({
  __esModule: true,
  default: (props: any) => {
    mockSwipeProps = props;
    return null;
  },
}));

jest.mock('../../../../components/currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));

// Lets the screen's own awaits (createTx, the sleeps after a sign) run out
const settle = (ms = 0) =>
  act(() => new Promise<void>(resolve => setTimeout(resolve, ms)));

const renderApprove = async () => {
  render(<SwapCryptoApproveErc20 />);
  await settle(50);
  expect(mockSwipeProps).toBeDefined();
};

const removeScreen = (type: string) => {
  const preventDefault = jest.fn();
  act(() => {
    mockBeforeRemove?.({data: {action: {type}}, preventDefault});
  });
  return preventDefault;
};

describe('SwapCryptoApproveErc20', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSwipeProps = undefined;
    mockBeforeRemove = undefined;
    mockParams = {
      onDismiss: jest.fn(),
      onSignStart: jest.fn(),
      onSignStopped: jest.fn(),
      context: 'swapCrypto',
      wallet: {
        id: 'wallet-1',
        keyId: 'key-1',
        chain: 'eth',
        currencyAbbreviation: 'usdc',
        currencyName: 'USD Coin',
        tokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
        img: '',
      },
      spenderData: {
        offerKey: 'moonpay',
        offerName: 'MoonPay',
        spenderKey: 'moonpay',
        address: '0x1b6257CAE4192e62B629eFCa21771be3D759183D',
        amount: '10',
      },
    };
  });

  it('signs the approve once, however many times the slide completes', async () => {
    await renderApprove();
    const firstSwipe = mockSwipeProps.onSwipeComplete;

    act(() => {
      firstSwipe();
      // The slide resets itself: a second swipe can land before the rerender
      firstSwipe();
    });
    await settle();
    expect(mockSwipeProps.disabled).toBe(true);
    act(() => {
      mockSwipeProps.onSwipeComplete();
    });

    expect(publishAndSign).toHaveBeenCalledTimes(1);
    expect(mockParams.onSignStart).toHaveBeenCalledTimes(1);
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      gestureEnabled: false,
    });

    // Back is blocked while the approve may be going out
    const preventDefault = jest.fn();
    mockBeforeRemove?.({data: {action: {type: 'GO_BACK'}}, preventDefault});
    expect(preventDefault).toHaveBeenCalled();
  });

  it('lets a TSS wallet go back while the co-signers are awaited', async () => {
    mockParams.wallet.tssKeyId = 'tss-key-1';
    await renderApprove();

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    await settle();
    expect(publishAndSign).toHaveBeenCalledTimes(1);
    // Still one sign at a time
    expect(mockSwipeProps.disabled).toBe(true);
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      gestureEnabled: true,
    });

    const preventDefault = jest.fn();
    mockBeforeRemove?.({data: {action: {type: 'GO_BACK'}}, preventDefault});
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('answers a back without approving as a dismiss, once', async () => {
    await renderApprove();

    expect(removeScreen('GO_BACK')).not.toHaveBeenCalled();
    removeScreen('GO_BACK');
    expect(mockParams.onDismiss).toHaveBeenCalledTimes(1);
    expect(mockParams.onDismiss).toHaveBeenCalledWith(undefined);
  });

  it('answers a TSS user who left mid-sign with the outcome, once', async () => {
    mockParams.wallet.tssKeyId = 'tss-key-1';
    await renderApprove();

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    await settle();

    // Leaving mid-sign does not answer: the approve may still go out
    expect(removeScreen('GO_BACK')).not.toHaveBeenCalled();
    expect(mockParams.onDismiss).not.toHaveBeenCalled();

    mockNavigation.getState.mockReturnValue({key: 'stack-1', routes: []});
    await act(async () => {
      mockSettlePublish.resolve({txid: 'tx-1'});
    });
    await settle(1100);
    // The screen is gone: nothing to pop
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(mockParams.onDismiss).toHaveBeenCalledTimes(1);
    expect(mockParams.onDismiss).toHaveBeenCalledWith(
      {txid: 'tx-1'},
      undefined,
    );
    mockNavigation.getState.mockReturnValue({
      key: 'stack-1',
      routes: [{key: 'approve-1'}],
    });
  });

  it('does not answer again when its own pop removes the screen', async () => {
    await renderApprove();

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    await act(async () => {
      mockSettlePublish.resolve({txid: 'tx-1'});
    });
    // The pop finish dispatches fires beforeRemove
    removeScreen('GO_BACK');
    await settle(1100);
    expect(mockParams.onDismiss).toHaveBeenCalledTimes(1);
    expect(mockParams.onDismiss).toHaveBeenCalledWith(
      {txid: 'tx-1'},
      undefined,
    );
  });

  it('answers a TSS back as a dismiss when the sign is then rejected', async () => {
    mockParams.wallet.tssKeyId = 'tss-key-1';
    await renderApprove();

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    await settle();
    removeScreen('GO_BACK');

    mockNavigation.getState.mockReturnValue({key: 'stack-1', routes: []});
    await act(async () => {
      mockSettlePublish.reject('password canceled');
    });
    // The slide reset, then finish's own wait
    await settle(1300);
    // The screen is gone: nothing to pop
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(mockParams.onDismiss).toHaveBeenCalledTimes(1);
    expect(mockParams.onDismiss).toHaveBeenCalledWith(undefined, undefined);
    mockNavigation.getState.mockReturnValue({
      key: 'stack-1',
      routes: [{key: 'approve-1'}],
    });
  });

  it('lets the user swipe again after a wrong password', async () => {
    await renderApprove();

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    await act(async () => {
      mockSettlePublish.reject('invalid password');
    });
    // The screen waits for the slide reset before it frees the swipe
    await settle(300);
    expect(mockSwipeProps.disabled).toBe(false);
    expect(mockParams.onSignStopped).toHaveBeenCalledTimes(1);

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    expect(publishAndSign).toHaveBeenCalledTimes(2);
  });

  it('stays locked and leaves when the approve may have gone out', async () => {
    await renderApprove();

    act(() => {
      mockSwipeProps.onSwipeComplete();
    });
    await act(async () => {
      mockSettlePublish.reject(new Error('broadcast failed'));
    });
    // finish() waits a second before telling the parent
    await settle(1300);
    expect(mockParams.onDismiss).toHaveBeenCalledWith(
      undefined,
      'Uh oh, something went wrong. Error: publishAndSign',
    );
    expect(mockParams.onSignStopped).not.toHaveBeenCalled();
    expect(mockSwipeProps.disabled).toBe(true);
    // Pops this screen only
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'GO_BACK',
        source: 'approve-1',
        target: 'stack-1',
      }),
    );
  });
});
