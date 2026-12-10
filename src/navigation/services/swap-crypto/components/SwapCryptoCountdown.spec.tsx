import React from 'react';
import {act, render} from '@test/render';
import SwapCryptoCountdown, {getSwapCountdownText} from './SwapCryptoCountdown';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

// Only the text style is needed, not the whole offer selector
jest.mock('./SwapCryptoOfferSelector', () => {
  const {Text: MockText} = jest.requireActual('react-native');
  return {OfferSelectorText: MockText};
});

const NOW_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const nowSecs = NOW_MS / 1000;

describe('SwapCryptoCountdown', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW_MS);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('formats mm:ss and stops at the expiry', () => {
    expect(getSwapCountdownText(nowSecs + 75, nowSecs)).toBe('01:15');
    expect(getSwapCountdownText(nowSecs + 1, nowSecs)).toBe('00:01');
    expect(getSwapCountdownText(nowSecs, nowSecs)).toBeUndefined();
  });

  it('counts down and reports the expiry once', () => {
    const onExpired = jest.fn();
    const {getByText} = render(
      <SwapCryptoCountdown expiresAt={nowSecs + 2} onExpired={onExpired} />,
    );
    expect(getByText('00:02')).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(getByText('00:01')).toBeTruthy();
    expect(onExpired).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(getByText('Expired')).toBeTruthy();
    expect(onExpired).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('reports an expiry that passed before it mounted', () => {
    const onExpired = jest.fn();
    const {getByText} = render(
      <SwapCryptoCountdown expiresAt={nowSecs - 5} onExpired={onExpired} />,
    );
    expect(getByText('Expired')).toBeTruthy();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });
});
