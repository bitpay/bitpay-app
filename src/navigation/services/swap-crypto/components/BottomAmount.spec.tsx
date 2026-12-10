import React from 'react';
import {act} from '@testing-library/react-native';
import {render} from '@test/render';
import BottomAmount, {LimitsOpts} from './BottomAmount';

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

let mockPillPress: ((value: string | undefined) => void) | undefined;
let mockPillsProps: any;
jest.mock('./BottomAmountPills', () => ({
  __esModule: true,
  default: (props: any) => {
    mockPillsProps = props;
    mockPillPress = props.onPillPress;
    return null;
  },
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

describe('BottomAmount - MIN pill', () => {
  const renderPills = (limitsOpts: LimitsOpts, amountEnteredIsFiat = false) => {
    const onAmountChange = jest.fn();
    const onPillPress = jest.fn();
    render(
      <BottomAmount
        amountEnteredIsFiat={amountEnteredIsFiat}
        cryptoCurrencyAbbreviation={'btc'}
        chain={'btc'}
        context={'swapCrypto'}
        limitsOpts={limitsOpts}
        pillsOpts={{onPillPress}}
        onAmountChange={onAmountChange}
      />,
    );
    return {onAmountChange, onPillPress};
  };
  const lastCall = (fn: jest.Mock) => fn.mock.calls[fn.mock.calls.length - 1];

  it('is the same as 50% when the pair has no minimum', () => {
    const {onAmountChange, onPillPress} = renderPills({
      maxWalletAmount: '1',
      limits: {},
    });

    act(() => mockPillPress?.('min'));
    const minCall = lastCall(onAmountChange);
    act(() => mockPillPress?.('50'));
    const halfCall = lastCall(onAmountChange);

    expect(minCall).toEqual([0.5, '0.50000000', true, true]);
    expect(minCall).toEqual(halfCall);
    expect(onPillPress).toHaveBeenCalledWith('min');
  });

  it('is 5% over a minimum the balance covers', () => {
    const {onAmountChange} = renderPills({
      maxWalletAmount: '1',
      limits: {minAmount: 0.001},
    });

    act(() => mockPillPress?.('min'));

    expect(lastCall(onAmountChange)).toEqual([
      0.00105,
      expect.any(String),
      true,
      true,
    ]);
  });

  it('keeps the minimum when it is above 50% but within the balance', () => {
    const {onAmountChange} = renderPills({
      maxWalletAmount: '1',
      limits: {minAmount: 0.8},
    });

    act(() => mockPillPress?.('min'));

    expect(lastCall(onAmountChange)[0]).toBe(0.84);
  });

  it('is the same as 50% when the balance cannot cover the minimum', () => {
    const {onAmountChange} = renderPills({
      maxWalletAmount: '1',
      limits: {minAmount: 0.99},
    });

    act(() => mockPillPress?.('min'));

    expect(lastCall(onAmountChange)).toEqual([0.5, '0.50000000', true, false]);
  });

  it('rounds a fiat minimum up to the cent, so it never lands under the minimum', () => {
    // 0.00000105 BTC is $0.035: to the nearest cent, $0.03 is under the minimum
    const {onAmountChange} = renderPills(
      {maxWalletAmount: '1', limits: {minAmount: 0.000001}},
      true,
    );

    act(() => mockPillPress?.('min'));

    const [amount, display, fromPill, isValid] = lastCall(onAmountChange);
    expect(display).toBe('0.04');
    expect(amount).toBeGreaterThanOrEqual(0.000001);
    expect(fromPill).toBe(true);
    expect(isValid).toBe(true);
  });

  it('is disabled only when neither a balance nor a minimum is known', () => {
    renderPills({limits: {}});
    expect(mockPillsProps.minPillDisabled).toBe(true);

    renderPills({maxWalletAmount: '1', limits: {}});
    expect(mockPillsProps.minPillDisabled).toBe(false);

    renderPills({limits: {minAmount: 0.001}});
    expect(mockPillsProps.minPillDisabled).toBe(false);
  });

  it('still sets 50% and 75% of the balance', () => {
    const {onAmountChange} = renderPills({
      maxWalletAmount: '1',
      limits: {},
    });

    act(() => mockPillPress?.('50'));
    expect(lastCall(onAmountChange)[0]).toBe(0.5);
    act(() => mockPillPress?.('75'));
    expect(lastCall(onAmountChange)[0]).toBe(0.75);
  });
});
