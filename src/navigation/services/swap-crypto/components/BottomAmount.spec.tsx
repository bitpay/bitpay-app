import React from 'react';
import {fireEvent, render} from '@test/render';
import BottomAmount, {BottomAmountProps} from './BottomAmount';

const BTC_USD = 33333.33;
const mockState: any = {
  APP: {defaultAltCurrency: {isoCode: 'USD', name: 'US Dollar'}},
  RATE: {rates: {btc: [{code: 'USD', rate: BTC_USD}]}},
};
const mockDispatch: any = jest.fn((action: any) =>
  typeof action === 'function' ? action(mockDispatch, () => mockState) : action,
);

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
}));

jest.mock('../../../../utils/hooks/useAppSelector', () => ({
  __esModule: true,
  default: (selector: any) => selector(mockState),
}));

// Stable across renders, like the real hook: the sheet's init effect
// depends on it
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};
jest.mock('../../../../utils/hooks/useLogger', () => ({
  useLogger: () => mockLogger,
}));

jest.mock('../../../../store/wallet/effects/amount/amount', () => ({
  // To the satoshi, as the real one does for BTC
  ParseAmount: (amount: number) => () => ({
    amount: String(Number(amount.toFixed(8))),
  }),
}));

jest.mock('../../../../utils/helper-methods', () => ({
  ...jest.requireActual('../../../../utils/helper-methods'),
  getRateByCurrencyName: (rates: any, coin: string) => rates[coin],
}));

jest.mock('react-native-keyevent', () => ({
  onKeyUpListener: jest.fn(),
  removeKeyUpListener: jest.fn(),
}));

const renderSheet = (overrides: Partial<BottomAmountProps> = {}) => {
  const onAmountChange = jest.fn();
  const onPillPress = jest.fn();
  const utils = render(
    <BottomAmount
      amountEnteredIsFiat={false}
      cryptoCurrencyAbbreviation={'ETH'}
      chain={'eth'}
      context={'swapCrypto'}
      onAmountChange={onAmountChange}
      limitsOpts={{
        maxWalletAmount: '0.2',
        maxWalletAmountPending: true,
        maxWalletAmountConfirmed: true,
        limits: {minAmount: 0.01, maxAmount: 10},
      }}
      pillsOpts={{onPillPress}}
      {...overrides}
    />,
  );
  return {...utils, onAmountChange, onPillPress};
};

describe('BottomAmount (swap)', () => {
  it('MAX writes nothing: the parent sets the amount once the refreshed balance is known', () => {
    // With the stored balance above the swap maximum the sheet used to write
    // that maximum at once, and closing it then settled on that amount.
    // Now closing the sheet before the refreshed amount keeps the one before
    const {getByText, onAmountChange, onPillPress} = renderSheet({
      limitsOpts: {
        maxWalletAmount: '20',
        limits: {minAmount: 0.01, maxAmount: 10},
      },
    });
    fireEvent.press(getByText('MAX'));
    expect(onPillPress).toHaveBeenCalledWith('max');
    expect(onAmountChange).not.toHaveBeenCalled();
  });

  it('50% during the refresh writes nothing from the stored balance', () => {
    const {getByText, onAmountChange, onPillPress} = renderSheet();
    fireEvent.press(getByText('50%'));
    expect(onPillPress).toHaveBeenCalledWith('50');
    expect(onAmountChange).not.toHaveBeenCalled();
  });

  it('50% once the refresh is done takes half the wallet amount', () => {
    const {getByText, onAmountChange} = renderSheet({
      limitsOpts: {
        maxWalletAmount: '1.0',
        maxWalletAmountPending: false,
        maxWalletAmountConfirmed: true,
        limits: {minAmount: 0.01, maxAmount: 10},
      },
    });
    fireEvent.press(getByText('50%'));
    expect(onAmountChange).toHaveBeenCalledWith(0.5, '0.50000000', true, true);
  });

  it('does not reject an amount above the stored balance while the refresh runs', () => {
    const {getByText, onAmountChange} = renderSheet();
    fireEvent.press(getByText('5'));
    expect(onAmountChange).toHaveBeenLastCalledWith(5, '5', undefined, true);
  });

  it('rejects an amount above the refreshed balance', () => {
    const {getByText, onAmountChange} = renderSheet({
      limitsOpts: {
        maxWalletAmount: '0.2',
        maxWalletAmountPending: false,
        maxWalletAmountConfirmed: true,
        limits: {minAmount: 0.01, maxAmount: 10},
      },
    });
    fireEvent.press(getByText('5'));
    expect(onAmountChange).toHaveBeenLastCalledWith(5, '5', undefined, false);
  });

  it('shows a spinner on a waiting 50% pill and ignores presses', () => {
    const onPillPress = jest.fn();
    const {getByTestId} = renderSheet({
      pillsOpts: {onPillPress, loadingPillValue: '50'},
    });
    const spinner = getByTestId('swap-crypto-50-pill-loading');
    fireEvent.press(spinner);
    expect(onPillPress).not.toHaveBeenCalled();
  });
});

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
    const {getByText} = renderSheet({
      pillsOpts: {onPillPress, selectedValue: 'max', showMaxPill: true},
    });

    fireEvent.press(getByText('5'));

    // SwapCryptoRoot's onPillPress(undefined) resets useSendMax and sendMaxInfo
    expect(onPillPress).toHaveBeenCalledWith(undefined);
  });
});
