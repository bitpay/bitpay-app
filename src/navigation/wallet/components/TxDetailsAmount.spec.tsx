import React from 'react';
import {fireEvent, render} from '@test/render';
import TxDetailsAmount from './TxDetailsAmount';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (value: string) => value,
  }),
}));

describe('TxDetailsAmount', () => {
  it('shows a stablecoin amount rounded and toggles the full amount on press', () => {
    const {getByTestId, getByText, queryByText} = render(
      <TxDetailsAmount amountStr="1,234.567891 USDC" isFiatStableCoin={true} />,
    );

    expect(getByText('1,234.57 USDC')).toBeTruthy();
    const toggle = getByTestId('tx-details-amount-toggle');
    expect(toggle.props.accessibilityHint).toBe('Show full amount');

    fireEvent.press(toggle);
    expect(getByText('1,234.567891 USDC')).toBeTruthy();
    expect(queryByText('1,234.57 USDC')).toBeNull();
    expect(
      getByTestId('tx-details-amount-toggle').props.accessibilityHint,
    ).toBe('Show rounded amount');

    fireEvent.press(getByTestId('tx-details-amount-toggle'));
    expect(getByText('1,234.57 USDC')).toBeTruthy();
  });

  it('is not tappable when rounding does not change the amount', () => {
    const {getByText, queryByTestId} = render(
      <TxDetailsAmount amountStr="5.10 USDC" isFiatStableCoin={true} />,
    );

    expect(getByText('5.10 USDC')).toBeTruthy();
    expect(queryByTestId('tx-details-amount-toggle')).toBeNull();
  });

  it('keeps the full amount for non-stablecoins', () => {
    const {getByText, queryByTestId} = render(
      <TxDetailsAmount amountStr="0.123456 ETH" isFiatStableCoin={false} />,
    );

    expect(getByText('0.123456 ETH')).toBeTruthy();
    expect(queryByTestId('tx-details-amount-toggle')).toBeNull();
  });
});
