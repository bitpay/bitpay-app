import {orderBy} from '../../../../utils/array';
import {toSignificantStr} from '../../../../portfolio/core/format';

// Decimals shown for swap crypto amounts (received amount, fees, limits).
export const SWAP_CRYPTO_AMOUNT_DECIMALS = 8;

// Significant digits kept when a positive amount is too small for
// SWAP_CRYPTO_AMOUNT_DECIMALS, so it never renders as "0".
const TINY_AMOUNT_SIGNIFICANT_DIGITS = 4;

/**
 * Formats a crypto amount for display in the swap flow: up to
 * `maxDecimals` decimals with trailing zeros trimmed. A non-zero amount
 * smaller than the last shown decimal keeps its leading significant digits
 * instead of collapsing to "0". Returns '' for missing or non-numeric input.
 */
export const formatSwapCryptoAmount = (
  value: number | string | undefined | null,
  maxDecimals: number = SWAP_CRYPTO_AMOUNT_DECIMALS,
): string => {
  if (value === undefined || value === null || value === '') {
    return '';
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return '';
  }

  const formatted = toSignificantStr(n, maxDecimals);
  if (n === 0 || Number(formatted) !== 0) {
    return formatted === '-0' ? '0' : formatted;
  }

  // Positive (or negative) amount rounded away: widen the decimals just
  // enough to show its first significant digits.
  const magnitude = Math.floor(Math.log10(Math.abs(n)));
  const decimals = Math.min(
    18,
    Math.max(maxDecimals, -magnitude + TINY_AMOUNT_SIGNIFICANT_DIGITS - 1),
  );
  const widened = toSignificantStr(n, decimals);
  return widened === '-0' ? '0' : widened;
};

/**
 * Formats a swap limit so the number shown is always one the user can
 * actually enter: a minimum is rounded up and a maximum (or a spendable
 * balance) rounded down at the shown decimals. Plain rounding could show a
 * minimum a hair below the real one, and the user would type it and be
 * rejected again.
 */
export const formatSwapCryptoLimit = (
  value: number | string | undefined | null,
  bound: 'min' | 'max',
  maxDecimals: number = SWAP_CRYPTO_AMOUNT_DECIMALS,
): string => {
  if (value === undefined || value === null || value === '') {
    return '';
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return '';
  }
  const rounded = roundSwapLimit(n, bound, maxDecimals);
  if (rounded !== 0 || n === 0) {
    return formatSwapCryptoAmount(rounded, maxDecimals);
  }
  // Smaller than the last shown decimal: widen the decimals to keep its
  // significant digits rather than show a misleading "0", and still round
  // in the limit's direction (plain rounding could show a max above the
  // real one).
  const magnitude = Math.floor(Math.log10(Math.abs(n)));
  const decimals = Math.min(
    18,
    Math.max(maxDecimals, -magnitude + TINY_AMOUNT_SIGNIFICANT_DIGITS - 1),
  );
  const widened = roundSwapLimit(n, bound, decimals);
  if (widened === 0) {
    // Below 1e-18: nothing meaningful left to show.
    return '0';
  }
  return formatSwapCryptoAmount(widened, decimals);
};

const roundSwapLimit = (
  n: number,
  bound: 'min' | 'max',
  decimals: number,
): number => {
  const factor = 10 ** decimals;
  const scaled = n * factor;
  // Snap away float noise (0.1 * 1e8 = 10000000.000000002) before rounding,
  // so an exact limit isn't pushed one unit up or down.
  const snapped =
    Math.abs(scaled - Math.round(scaled)) < 1e-6 ? Math.round(scaled) : scaled;
  return (bound === 'min' ? Math.ceil(snapped) : Math.floor(snapped)) / factor;
};

type BestOfferCandidate<K extends string> = {
  key: K;
  showOffer?: boolean;
  amountReceiving?: string;
  errorMsg?: string;
  outOfLimitMsg?: string;
};

/**
 * Key of the visible, successful offer with the highest amount received.
 * Offers still loading, failed, out of limits or hidden never get the badge.
 * Ties keep the first offer in the given order.
 */
export const getBestSwapOfferKey = <K extends string>(
  offers: ReadonlyArray<BestOfferCandidate<K>>,
): K | undefined => {
  let bestKey: K | undefined;
  let bestAmount = 0;
  offers.forEach(offer => {
    if (!offer.showOffer || offer.errorMsg || offer.outOfLimitMsg) {
      return;
    }
    const amount = parseFloat(offer.amountReceiving || '0');
    if (Number.isFinite(amount) && amount > bestAmount) {
      bestAmount = amount;
      bestKey = offer.key;
    }
  });
  return bestKey;
};

/**
 * Sorts swap coins with the app's supported currencies first (in
 * `orderedSymbols` order) and the rest after, each group by name.
 * Uses a Map lookup instead of Array.includes/indexOf per comparison.
 */
export const sortSwapCoinsBySupportedOrder = <
  T extends {symbol: string; name: string},
>(
  coins: readonly T[],
  orderedSymbols: readonly string[],
): T[] => {
  const positionBySymbol = new Map<string, number>();
  orderedSymbols.forEach((symbol, index) => {
    if (!positionBySymbol.has(symbol)) {
      positionBySymbol.set(symbol, index);
    }
  });
  const unsupportedPosition = orderedSymbols.length;
  return orderBy(
    coins,
    [coin => positionBySymbol.get(coin.symbol) ?? unsupportedPosition, 'name'],
    ['asc', 'asc'],
  );
};
