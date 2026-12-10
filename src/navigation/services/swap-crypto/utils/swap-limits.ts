// Swap amount limits: combining the partners' replies, caching them per pair
// for the life of the swap screen, and checking an amount against them.

export interface SwapAmountLimits {
  minAmount?: number;
  maxAmount?: number;
}

export interface SwapPartnerLimits {
  min?: number;
  max?: number;
}

export interface SwapLimitsAsset {
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string;
}

export interface CombinedSwapLimits<K extends string = string> {
  // The range every answering partner accepts, open on a side where any
  // partner has no limit
  limits: SwapAmountLimits;
  // undefined for a partner whose limits call failed or returned nothing
  byExchange: Partial<Record<K, SwapPartnerLimits | undefined>>;
  // false if any partner failed or sent a bound we can't read (or a minimum
  // above its maximum), or if no partner was asked: worth asking again next
  // time
  complete: boolean;
}

export interface SwapLimitsReply<K extends string = string> {
  exchange: K;
  result: PromiseSettledResult<SwapAmountLimits | undefined>;
}

const assetKey = ({
  currencyAbbreviation,
  chain,
  tokenAddress,
}: SwapLimitsAsset) =>
  [currencyAbbreviation, chain, tokenAddress ?? '']
    .map(part => part.toLowerCase())
    .join(':');

export const getSwapLimitsCacheKey = (
  from: SwapLimitsAsset,
  to: SwapLimitsAsset,
  exchanges: string[],
): string =>
  [assetKey(from), assetKey(to), [...exchanges].sort().join(',')].join('|');

// No value (or 0) means no limit on that side. Anything else that isn't a
// positive number is a bound we can't read, which is not the same as none
const readLimit = (value: unknown): {limit?: number; malformed: boolean} => {
  if (value === undefined || value === null || value === '') {
    return {malformed: false};
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return {malformed: true};
  }
  return {limit: num > 0 ? num : undefined, malformed: false};
};

export const combineSwapLimits = <K extends string>(
  replies: SwapLimitsReply<K>[],
): CombinedSwapLimits<K> => {
  const byExchange: Partial<Record<K, SwapPartnerLimits | undefined>> = {};
  const answered: SwapPartnerLimits[] = [];
  // No partner asked is no range at all, not an open one
  let complete = replies.length > 0;

  replies.forEach(({exchange, result}) => {
    const value = result.status === 'fulfilled' ? result.value : undefined;
    if (!value) {
      // A failed partner says nothing about the range; its own quote will
      // surface whatever is wrong
      complete = false;
      byExchange[exchange] = undefined;
      return;
    }
    const min = readLimit(value.minAmount);
    const max = readLimit(value.maxAmount);
    // A minimum above the maximum is no range we can trust either: count
    // that partner as unknown rather than turn every amount away
    const contradictory =
      min.limit !== undefined &&
      max.limit !== undefined &&
      min.limit > max.limit;
    if (min.malformed || max.malformed || contradictory) {
      complete = false;
    }
    const partnerLimits = contradictory
      ? {min: undefined, max: undefined}
      : {min: min.limit, max: max.limit};
    byExchange[exchange] = partnerLimits;
    answered.push(partnerLimits);
  });

  // A range taken only from the partners that answered would turn away an
  // amount the silent one might accept, so leave it open and let each
  // partner's own gate decide
  if (!complete) {
    return {
      limits: {minAmount: undefined, maxAmount: undefined},
      byExchange,
      complete,
    };
  }

  const mins = answered.map(({min}) => min);
  const maxes = answered.map(({max}) => max);
  const minAmount =
    mins.length && mins.every(min => min !== undefined)
      ? Math.min(...(mins as number[]))
      : undefined;
  const maxAmount =
    maxes.length && maxes.every(max => max !== undefined)
      ? Math.max(...(maxes as number[]))
      : undefined;

  return {limits: {minAmount, maxAmount}, byExchange, complete};
};

export const SWAP_LIMITS_CACHE_TTL_MS = 5 * 60 * 1000;
export const SWAP_LIMITS_TIMEOUT_MS = 15 * 1000;

// Request ids make a reply for a pair the user has since left stale, and the
// cache makes going back to a pair instant. Only complete replies are cached,
// and only for a few minutes since partners change their ranges
export const createSwapLimitsLoader = <K extends string>({
  ttlMs = SWAP_LIMITS_CACHE_TTL_MS,
  now = Date.now,
}: {ttlMs?: number; now?: () => number} = {}) => {
  const cache = new Map<
    string,
    {combined: CombinedSwapLimits<K>; at: number}
  >();
  let latestRequestId = 0;
  const isCurrent = (requestId: number): boolean =>
    requestId === latestRequestId;
  const store = (key: string, combined: CombinedSwapLimits<K>): void => {
    if (combined.complete) {
      cache.set(key, {combined, at: now()});
    }
  };
  return {
    // Starts a request: every earlier one becomes stale
    start: (): number => ++latestRequestId,
    // The screen is gone: a reply still on its way must not write the
    // partners' limits, which outlive it, for whatever screen comes next
    cancel: (): void => {
      ++latestRequestId;
    },
    isCurrent,
    getCached: (key: string): CombinedSwapLimits<K> | undefined => {
      const entry = cache.get(key);
      if (entry && now() - entry.at > ttlMs) {
        cache.delete(key);
        return undefined;
      }
      return entry?.combined;
    },
    store,
    // Asks every partner for its limits (each with a deadline) and combines
    // the replies. undefined if a newer request started meanwhile: that
    // reply is for a pair the user has left, so it is neither applied nor
    // cached
    load: async (
      requestId: number,
      key: string,
      exchanges: K[],
      getLimits: (exchange: K) => Promise<SwapAmountLimits | undefined>,
      {
        minWaitMs = 0,
        timeoutMs = SWAP_LIMITS_TIMEOUT_MS,
      }: {minWaitMs?: number; timeoutMs?: number} = {},
    ): Promise<CombinedSwapLimits<K> | undefined> => {
      const [results] = await Promise.all([
        Promise.allSettled(
          exchanges.map(exchange =>
            withSwapLimitsTimeout(
              Promise.resolve().then(() => getLimits(exchange)),
              timeoutMs,
            ),
          ),
        ),
        new Promise(resolve => setTimeout(resolve, minWaitMs)),
      ]);
      if (!isCurrent(requestId)) {
        return undefined;
      }
      const combined = combineSwapLimits(
        exchanges.map((exchange, index) => ({
          exchange,
          result: results[index],
        })),
      );
      store(key, combined);
      return combined;
    },
  };
};

// A limits call that never settles would keep the amount screen loading:
// give up on it and count that partner as unknown
export const withSwapLimitsTimeout = <T>(
  promise: Promise<T>,
  ms: number = SWAP_LIMITS_TIMEOUT_MS,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Swap limits timed out after ${ms}ms`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

export type SwapAmountError = 'insufficient' | 'belowMin' | 'aboveMax';

export const getSwapAmountError = ({
  amount,
  spendable,
  limits,
}: {
  amount: number;
  spendable?: number;
  limits?: SwapAmountLimits;
}): SwapAmountError | undefined => {
  if (!amount || amount <= 0) {
    return undefined;
  }
  // A spendable of 0 is a known empty balance, not an unknown one
  if (spendable != null && amount > spendable) {
    return 'insufficient';
  }
  if (limits?.minAmount && amount < limits.minAmount) {
    return 'belowMin';
  }
  if (limits?.maxAmount && amount > limits.maxAmount) {
    return 'aboveMax';
  }
  return undefined;
};

const LIMIT_DECIMALS = 8;
const LIMIT_SCALE = 10 ** LIMIT_DECIMALS;

// Up to 8 decimals without trailing zeros, rounded inwards (min up, max down)
// so that typing the number shown is always accepted. undefined below
// 0.00000001: a limit that small (like 1e-18 ETH) is no real limit
export const formatSwapLimit = (
  limit: number | undefined,
  bound: 'min' | 'max',
): string | undefined => {
  if (!limit || !Number.isFinite(limit) || limit < 1 / LIMIT_SCALE) {
    return undefined;
  }
  const scaled = limit * LIMIT_SCALE;
  // 0.00002232 * 1e8 is 2232.0000000000005: that is 2232, not a reason to
  // round up to 2233
  const nearest = Math.round(scaled);
  const tolerance = Math.max(1e-7, Math.abs(scaled) * 1e-15);
  const units =
    Math.abs(scaled - nearest) <= tolerance
      ? nearest
      : bound === 'min'
      ? Math.ceil(scaled)
      : Math.floor(scaled);
  return (units / LIMIT_SCALE).toFixed(LIMIT_DECIMALS).replace(/\.?0+$/, '');
};

export const isSameSwapAsset = (a: SwapLimitsAsset, b: SwapLimitsAsset) =>
  assetKey(a) === assetKey(b);

// Picking the wallet already selected (as the same object or a refreshed copy
// of it) changes nothing. Nothing would re-quote, so clearing the offer and the
// checkout would leave no way to continue
export const isSameWalletPick = (
  picked: {id?: string} | undefined,
  current: {id?: string} | undefined,
): boolean => !!picked?.id && picked.id === current?.id;

// When the From wallet changes, the To pick survives if the new From can
// still swap into it
export const isSwapToStillSupported = (
  toSymbol: string | undefined,
  fromSymbol: string,
  coinsToSymbols: string[],
): boolean =>
  !!toSymbol && toSymbol !== fromSymbol && coinsToSymbols.includes(toSymbol);

// A partner lists the asset under this symbol, and under the same contract
// when both sides know it: a symbol alone can name another token
export const isSwapAssetListed = (
  symbol: string,
  tokenAddress: string | undefined,
  coins: {symbol: string; tokenAddress?: string}[],
): boolean =>
  coins.some(
    coin =>
      coin.symbol === symbol &&
      (!tokenAddress ||
        !coin.tokenAddress ||
        coin.tokenAddress.toLowerCase() === tokenAddress.toLowerCase()),
  );

export interface SwapPartnerAsset {
  // As partners list it (getExternalServiceSymbol)
  symbol: string;
  tokenAddress?: string;
}

// Whether a partner can quote a pair. The swap screen asks these partners for
// limits (and keeps the To pick only if one is left) and the offer selector
// quotes them, so both read this one rule: a partner quoted without being
// asked for limits would have no min or max to gate the amount. A partner
// disabled by config is left to the caller: its card is shown with the
// config message, but it is never asked for limits or a quote
export const isSwapPartnerEligible = ({
  exchange,
  from,
  to,
  supportedCoins,
  preSetPartner,
  removed,
  unsupportedMultisig,
}: {
  exchange: string;
  from: SwapPartnerAsset;
  to: SwapPartnerAsset;
  supportedCoins: {symbol: string; tokenAddress?: string}[] | undefined;
  preSetPartner?: string;
  removed?: boolean;
  unsupportedMultisig?: boolean;
}): boolean =>
  (!preSetPartner || exchange === preSetPartner) &&
  !removed &&
  !unsupportedMultisig &&
  !!supportedCoins?.length &&
  isSwapAssetListed(from.symbol, from.tokenAddress, supportedCoins) &&
  isSwapAssetListed(to.symbol, to.tokenAddress, supportedCoins);

// A fixed-rate id is only good for the amount it was quoted for. Without a
// quoted amount to compare there is nothing to catch, so it passes
export const isQuotedSwapAmount = (
  quotedAmount: unknown,
  amount: number,
): boolean => {
  const quoted = Number(quotedAmount);
  if (
    quotedAmount === undefined ||
    quotedAmount === null ||
    quotedAmount === '' ||
    !Number.isFinite(quoted) ||
    quoted <= 0
  ) {
    return true;
  }
  return Math.abs(quoted - amount) <= Math.max(quoted, amount) * 1e-9;
};

// A send-max amount above the swap maximum: the maximum to use instead
// (rounded down so the partner accepts it), or undefined if it fits. With
// fewer than 8 decimals (6 for USDC) it is rounded down to the coin's own:
// ToBaseUnits rounds half-up, so 1.2345678 would be sent as 1.234568, above
// the maximum
export const getSwapSendMaxCap = (
  amount: number,
  maxAmount: number | undefined,
  unitDecimals?: number,
): number | undefined => {
  if (!maxAmount || !(amount > maxAmount)) {
    return undefined;
  }
  const shown = formatSwapLimit(maxAmount, 'max');
  const cap = Number(shown ?? maxAmount);
  if (
    !shown ||
    unitDecimals === undefined ||
    !Number.isInteger(unitDecimals) ||
    unitDecimals < 0 ||
    unitDecimals >= LIMIT_DECIMALS
  ) {
    return cap;
  }
  // cut the decimal string rather than scale a float: 3.99999999 * 1 is
  // close enough to 4 for a float tolerance to round it up, over the max
  const [whole, fraction = ''] = shown.split('.');
  const kept = fraction.slice(0, unitDecimals);
  const floored = Number(kept ? `${whole}.${kept}` : whole);
  // a maximum under one base unit allows nothing: keep the 8-decimal cap
  // rather than cap the amount at 0
  return floored > 0 ? floored : cap;
};

// The amount survives a From change only for the same asset (an amount in
// another coin means nothing) and only if the new wallet can cover it
export const canKeepSwapAmount = ({
  previousFrom,
  nextFrom,
  amount,
  spendable,
  useSendMax,
}: {
  previousFrom?: SwapLimitsAsset;
  nextFrom: SwapLimitsAsset;
  amount: number;
  spendable?: number;
  useSendMax: boolean;
}): boolean =>
  !!previousFrom &&
  !useSendMax &&
  amount > 0 &&
  isSameSwapAsset(previousFrom, nextFrom) &&
  spendable !== undefined &&
  amount <= spendable;

// The amount sheet opens by itself once a pick completes the pair, but only
// when nothing is in its way: an amount already set (kept across a From
// change, or MAX), a wallet or the pair's limits still loading (the Enter
// amount button is hidden then too), or another sheet on screen
export const shouldAutoOpenSwapAmount = ({
  pendingPick,
  hasFrom,
  hasTo,
  amount,
  useSendMax,
  loading,
  anotherSheetVisible,
}: {
  pendingPick: boolean;
  hasFrom: boolean;
  hasTo: boolean;
  amount?: number;
  useSendMax: boolean;
  loading: boolean;
  anotherSheetVisible: boolean;
}): boolean =>
  pendingPick &&
  hasFrom &&
  hasTo &&
  !(amount && amount > 0) &&
  !useSendMax &&
  !loading &&
  !anotherSheetVisible;
