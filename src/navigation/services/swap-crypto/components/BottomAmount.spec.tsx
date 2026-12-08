import React from 'react';
import {act} from '@testing-library/react-native';
import {render} from '@test/render';
import BottomAmount from './BottomAmount';

const BTC_USD = 33333.33;
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};
const mockState = {
  APP: {defaultAltCurrency: {isoCode: 'USD'}},
  RATE: {rates: {btc: [{code: 'USD', rate: BTC_USD}]}},
};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

// ParseAmount is a thunk; dispatch hands back what it returns
jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => (action: unknown) => action,
}));

jest.mock('../../../../utils/hooks/useAppSelector', () => ({
  __esModule: true,
  default: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../../utils/hooks/useLogger', () => ({
  useLogger: () => mockLogger,
}));

jest.mock('../../../../store/wallet/effects/amount/amount', () => ({
  // To the satoshi, as the real one does for BTC
  ParseAmount: (amount: number) => ({
    amount: String(Number(amount.toFixed(8))),
  }),
}));

jest.mock('../../../../utils/helper-methods', () => ({
  ...jest.requireActual('../../../../utils/helper-methods'),
  getRateByCurrencyName: (rates: any, coin: string) => rates[coin],
}));

jest.mock('../../../../components/haptic-feedback/haptic', () => jest.fn());

jest.mock('react-native-keyevent', () => ({
  onKeyUpListener: jest.fn(),
  removeKeyUpListener: jest.fn(),
}));

let mockOnCellPress: ((value: string) => void) | undefined;
jest.mock('../../../../components/virtual-keyboard/VirtualKeyboard', () => ({
  __esModule: true,
  default: ({onCellPress}: {onCellPress: (value: string) => void}) => {
    mockOnCellPress = onCellPress;
    return null;
  },
}));

jest.mock('./BottomAmountPills', () => ({
  __esModule: true,
  default: () => null,
}));

const renderAmount = (initialAmount: number, maxWalletAmount: string) =>
  render(
    <BottomAmount
      amountEnteredIsFiat={true}
      cryptoCurrencyAbbreviation={'btc'}
      chain={'btc'}
      context={'swapCrypto'}
      limitsOpts={{maxWalletAmount, limits: {}}}
      initialAmount={initialAmount}
      onAmountChange={jest.fn()}
    />,
  );

describe('BottomAmount - swap amount shown in fiat', () => {
  it('does not call a full-balance amount insufficient once shown in cents', () => {
    // 0.12345678 BTC shows as $4115.23, which converts back to 0.12345691
    const balance = 0.12345678;
    const {queryByText} = renderAmount(balance, String(balance));

    expect(queryByText('Insufficient funds')).toBeNull();
  });

  it('still calls an amount over the balance insufficient', () => {
    const {getByText} = renderAmount(0.2, '0.12345678');

    expect(getByText('Insufficient funds')).toBeTruthy();
  });
});

describe('BottomAmount - typing after a pill', () => {
  it('clears the selected pill, so MAX is turned off once the user types', () => {
    const onPillPress = jest.fn();
    render(
      <BottomAmount
        amountEnteredIsFiat={false}
        cryptoCurrencyAbbreviation={'btc'}
        chain={'btc'}
        context={'swapCrypto'}
        limitsOpts={{maxWalletAmount: '1', limits: {}}}
        pillsOpts={{onPillPress, selectedValue: 'max', showMaxPill: true}}
        onAmountChange={jest.fn()}
      />,
    );

    act(() => mockOnCellPress?.('5'));

    // SwapCryptoRoot's onPillPress(undefined) resets useSendMax and sendMaxInfo
    expect(onPillPress).toHaveBeenCalledWith(undefined);
  });
});
