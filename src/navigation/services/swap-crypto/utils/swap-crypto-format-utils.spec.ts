import {
  formatSwapCryptoAmount,
  formatSwapCryptoLimit,
  getBestSwapOfferKey,
  sortSwapCoinsBySupportedOrder,
} from './swap-crypto-format-utils';

describe('swap-crypto-format-utils', () => {
  describe('formatSwapCryptoAmount', () => {
    it('shows up to 8 decimals and trims trailing zeros', () => {
      expect(formatSwapCryptoAmount(25)).toBe('25');
      expect(formatSwapCryptoAmount('25.00000000')).toBe('25');
      expect(formatSwapCryptoAmount(0.1)).toBe('0.1');
      expect(formatSwapCryptoAmount('1.123456789')).toBe('1.12345679');
      expect(formatSwapCryptoAmount(0.00012)).toBe('0.00012');
    });

    it('honours a custom decimal cap', () => {
      expect(formatSwapCryptoAmount(1.23456789, 4)).toBe('1.2346');
    });

    it('never renders a non-zero tiny amount as 0', () => {
      expect(formatSwapCryptoAmount(4e-9)).toBe('0.000000004');
      expect(formatSwapCryptoAmount('1.23456e-9')).toBe('0.000000001235');
      expect(formatSwapCryptoAmount(0.00004, 4)).toBe('0.00004');
    });

    it('keeps a real zero as 0', () => {
      expect(formatSwapCryptoAmount(0)).toBe('0');
      expect(formatSwapCryptoAmount('0')).toBe('0');
    });

    it('returns an empty string for missing or invalid input', () => {
      expect(formatSwapCryptoAmount(undefined)).toBe('');
      expect(formatSwapCryptoAmount(null)).toBe('');
      expect(formatSwapCryptoAmount('')).toBe('');
      expect(formatSwapCryptoAmount('abc')).toBe('');
      expect(formatSwapCryptoAmount(NaN)).toBe('');
    });
  });

  describe('formatSwapCryptoAmount sign', () => {
    it('never renders a negative zero', () => {
      expect(formatSwapCryptoAmount(-0)).toBe('0');
      expect(formatSwapCryptoAmount(-1e-30)).toBe('0');
    });
  });

  describe('formatSwapCryptoLimit', () => {
    it('rounds a minimum up so the shown value is accepted', () => {
      expect(formatSwapCryptoLimit(0.123456781, 'min')).toBe('0.12345679');
      expect(formatSwapCryptoLimit(0.123456789, 'min')).toBe('0.12345679');
    });

    it('rounds a maximum down so the shown value is accepted', () => {
      expect(formatSwapCryptoLimit(0.123456789, 'max')).toBe('0.12345678');
      expect(formatSwapCryptoLimit(5.999999999, 'max')).toBe('5.99999999');
    });

    it('leaves exact limits alone despite float noise', () => {
      expect(formatSwapCryptoLimit(0.1, 'min')).toBe('0.1');
      expect(formatSwapCryptoLimit(0.1, 'max')).toBe('0.1');
      expect(formatSwapCryptoLimit(0.3, 'min')).toBe('0.3');
      expect(formatSwapCryptoLimit('25', 'max')).toBe('25');
    });

    it('does not show 0 for a non-zero maximum below the last decimal', () => {
      expect(formatSwapCryptoLimit(0.000000001234, 'max')).toBe(
        '0.000000001234',
      );
    });

    it('keeps rounding in the limit direction below the last decimal', () => {
      expect(formatSwapCryptoLimit(1.9999e-9, 'max')).toBe('0.000000001999');
      expect(formatSwapCryptoLimit(1.23456e-9, 'max')).toBe('0.000000001234');
      // A tiny minimum rounds up to the last shown decimal, which is enterable.
      expect(formatSwapCryptoLimit(1.9999e-9, 'min')).toBe('0.00000001');
    });

    it('returns an empty string for missing or invalid input', () => {
      expect(formatSwapCryptoLimit(undefined, 'min')).toBe('');
      expect(formatSwapCryptoLimit('abc', 'max')).toBe('');
    });
  });

  describe('getBestSwapOfferKey', () => {
    const offer = (
      key: string,
      amountReceiving?: string,
      extra: {
        showOffer?: boolean;
        errorMsg?: string;
        outOfLimitMsg?: string;
      } = {},
    ) => ({key, showOffer: true, amountReceiving, ...extra});

    it('picks the highest successful amount received', () => {
      expect(
        getBestSwapOfferKey([
          offer('changelly', '1.5'),
          offer('thorswap', '2.1'),
          offer('moonpay', '1.9'),
        ]),
      ).toBe('thorswap');
    });

    it('ignores offers that failed, are out of limits, hidden or loading', () => {
      expect(
        getBestSwapOfferKey([
          offer('changelly', '9', {errorMsg: 'boom'}),
          offer('thorswap', '8', {outOfLimitMsg: 'too low'}),
          offer('moonpay', '7', {showOffer: false}),
          offer('other'),
          offer('last', '1'),
        ]),
      ).toBe('last');
    });

    it('returns undefined when no offer succeeded', () => {
      expect(
        getBestSwapOfferKey([
          offer('changelly', undefined, {errorMsg: 'boom'}),
          offer('thorswap', '0'),
          offer('moonpay'),
        ]),
      ).toBeUndefined();
      expect(getBestSwapOfferKey([])).toBeUndefined();
    });

    it('keeps the first offer on a tie', () => {
      expect(
        getBestSwapOfferKey([offer('changelly', '2'), offer('thorswap', '2')]),
      ).toBe('changelly');
    });
  });

  describe('sortSwapCoinsBySupportedOrder', () => {
    it('puts supported coins first in supported order, then the rest by name', () => {
      const coins = [
        {symbol: 'zzz', name: 'Zed'},
        {symbol: 'eth', name: 'Ethereum'},
        {symbol: 'aaa', name: 'Alpha'},
        {symbol: 'btc', name: 'Bitcoin'},
        {symbol: 'usdc_e', name: 'USD Coin'},
      ];
      expect(
        sortSwapCoinsBySupportedOrder(coins, ['btc', 'eth', 'usdc_e']).map(
          c => c.symbol,
        ),
      ).toEqual(['btc', 'eth', 'usdc_e', 'aaa', 'zzz']);
    });

    it('uses the first position of a repeated symbol, like indexOf', () => {
      const coins = [
        {symbol: 'b', name: 'B'},
        {symbol: 'a', name: 'A'},
      ];
      expect(
        sortSwapCoinsBySupportedOrder(coins, ['a', 'b', 'a']).map(
          c => c.symbol,
        ),
      ).toEqual(['a', 'b']);
    });

    it('does not mutate the input', () => {
      const coins = [
        {symbol: 'b', name: 'B'},
        {symbol: 'a', name: 'A'},
      ];
      sortSwapCoinsBySupportedOrder(coins, ['a']);
      expect(coins.map(c => c.symbol)).toEqual(['b', 'a']);
    });
  });
});
