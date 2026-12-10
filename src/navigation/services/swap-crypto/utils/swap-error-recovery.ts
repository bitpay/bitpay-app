import {t} from 'i18next';

// Where in the swap an error happened. It decides whether the user can retry
// from the swap screen or has to leave it
export type SwapErrorStage =
  // Supported currencies / partner config could not be loaded
  | 'config'
  // Quote or rate fetch, before any order exists
  | 'quote'
  // Partner order, getAction or the BWS proposal: nothing signed yet
  | 'checkout'
  // ERC-20 approve flow: an approve tx may already have been signed and sent
  | 'approval'
  // publishAndSign was attempted: the swap tx may be out
  | 'broadcast';

// editAmount: the same request would fail again, so the user changes the
// amount instead of retrying it
export type SwapErrorRecovery = 'eject' | 'retry' | 'editAmount';

export const getSwapErrorRecovery = (
  stage: SwapErrorStage,
  opts?: {
    // publishAndSign (or the ERC-20 approve) was started for this checkout.
    // From then on nothing may offer a new checkout, whatever the stage
    signAttempted?: boolean;
    // What the provider error was about, if known
    kind?: SwapErrorKind;
  },
): SwapErrorRecovery => {
  if (opts?.signAttempted) {
    return 'eject';
  }
  switch (stage) {
    case 'quote':
    case 'checkout':
      return opts?.kind === 'amountOutOfRange' ||
        opts?.kind === 'insufficientFunds'
        ? 'editAmount'
        : 'retry';
    // config: there is nothing to swap with. approval / broadcast: something
    // was signed, and a retry on the same proposal risks a double send
    case 'config':
    case 'approval':
    case 'broadcast':
    default:
      return 'eject';
  }
};

// MoonPay builds its checkout again once the ERC-20 approve tx is out. A
// failure from then on must not offer a fresh checkout, so it is an approval
// error rather than a checkout one
export const getMoonpayCheckoutErrorStage = (
  afterApproval?: boolean,
): SwapErrorStage => (afterApproval ? 'approval' : 'checkout');

// Snapshots checkout generation counters. The returned check is true once any
// of them moved on, i.e. the checkout the caller belonged to was replaced
export const captureGenerations = (
  refs: ReadonlyArray<{readonly current: number}>,
): (() => boolean) => {
  const seen = refs.map(ref => ref.current);
  return () => refs.some((ref, i) => ref.current !== seen[i]);
};

// Runs fn unless a previous call is still in flight; returns false if dropped
export const runExclusive = async (
  inFlightRef: {current: boolean},
  fn: () => Promise<void>,
): Promise<boolean> => {
  if (inFlightRef.current) {
    return false;
  }
  inFlightRef.current = true;
  try {
    await fn();
    return true;
  } finally {
    inFlightRef.current = false;
  }
};

export type CheckoutLockState = {
  // publishAndSign was started for the swap tx
  signAttempted: boolean;
  // The ERC-20 approve swipe was committed: an approve may be signed or out
  approveAttempted: boolean;
};

// The swap screen's checkout lock. While it is held nothing may change the
// amount, the wallets or the offer, nor start another checkout. Reads are
// synchronous (callbacks may not wait for a render); onChange mirrors the
// state into React for the render
export const createCheckoutLock = (
  onChange?: (state: CheckoutLockState) => void,
) => {
  let state: CheckoutLockState = {
    signAttempted: false,
    approveAttempted: false,
  };
  const set = (next: Partial<CheckoutLockState>) => {
    state = {...state, ...next};
    onChange?.(state);
  };
  return {
    isLocked: () => state.signAttempted || state.approveAttempted,
    isSignAttempted: () => state.signAttempted,
    isApproveAttempted: () => state.approveAttempted,
    setSignAttempted: (value: boolean) => set({signAttempted: value}),
    setApproveAttempted: (value: boolean) => set({approveAttempted: value}),
    getState: () => state,
  };
};

export type CheckoutLock = ReturnType<typeof createCheckoutLock>;

// "Try again" / "Get new quote": waits for any sheet to close, then restarts
// the quote. The checkout the button belonged to is captured on entry, so a
// checkout replaced during the wait (or before the tap) is not reset again.
// Returns whether the restart ran
export const runSwapRetry = async (opts: {
  inFlightRef: {current: boolean};
  isLocked: () => boolean;
  isMounted: () => boolean;
  // Checkout generation counters, captured on entry
  generations: ReadonlyArray<{readonly current: number}>;
  // The panel's own check, captured when it opened
  isReplaced?: () => boolean;
  waitForSheet: () => Promise<unknown>;
  restart: () => void;
}): Promise<boolean> => {
  const replacedSinceEntry = captureGenerations(opts.generations);
  const blocked = () =>
    !opts.isMounted() ||
    opts.isLocked() ||
    replacedSinceEntry() ||
    !!opts.isReplaced?.();
  let restarted = false;
  await runExclusive(opts.inFlightRef, async () => {
    if (blocked()) {
      return;
    }
    await opts.waitForSheet();
    if (blocked()) {
      return;
    }
    opts.restart();
    restarted = true;
  });
  return restarted;
};

// Bookkeeping after a broadcast. The swap tx is out, so nothing here may
// turn into a failure: each step runs on its own, a throw is reported to
// onError and its fallback (if any) runs instead
export const runAfterBroadcast = async (
  steps: ReadonlyArray<{
    name: string;
    run: () => unknown;
    fallback?: () => unknown;
  }>,
  onError: (name: string, err: unknown) => void,
): Promise<void> => {
  for (const step of steps) {
    try {
      await step.run();
    } catch (err) {
      try {
        onError(step.name, err);
      } catch {}
      if (step.fallback) {
        try {
          await step.fallback();
        } catch (fallbackErr) {
          try {
            onError(`${step.name} fallback`, fallbackErr);
          } catch {}
        }
      }
    }
  }
};

// Partner expiry (ISO date) as unix seconds. Anything unparseable means the
// partner gave no usable expiry, not one that never arrives
export const parseSwapExpiry = (expires: unknown): number | undefined => {
  if (typeof expires !== 'string' && typeof expires !== 'number') {
    return undefined;
  }
  const secs = Math.floor(new Date(expires).getTime() / 1000);
  return Number.isFinite(secs) ? secs : undefined;
};

// Same boundary as the countdown: at 00:00 the quote is over. nowSecs
// defaults to the current time
export const isSwapQuoteExpired = (
  expiresAt: number | undefined,
  nowSecs: number = Math.floor(Date.now() / 1000),
): boolean => expiresAt !== undefined && nowSecs >= expiresAt;

export type QuoteExpiryKey = {checkoutGen: number; expiresAt: number};

// Whether an expiry should open the "Get new quote" panel: never once a sign
// was attempted (the swap tx may be on its way), and only once per checkout
// and expiry. Keyed by both: a retried order can carry the same expiry
export const shouldHandleQuoteExpiry = (opts: {
  signAttempted: boolean;
  expiresAt?: number;
  checkoutGen: number;
  handledFor?: QuoteExpiryKey;
}): boolean =>
  !opts.signAttempted &&
  opts.expiresAt !== undefined &&
  (opts.handledFor?.checkoutGen !== opts.checkoutGen ||
    opts.handledFor?.expiresAt !== opts.expiresAt);

export type SwapErrorKind =
  | 'rateExpired'
  | 'pairUnavailable'
  | 'amountOutOfRange'
  | 'insufficientFunds'
  | 'network'
  | 'unknown';

// Changelly answers an expired or already used fixed-rate id with these codes.
// They are generic JSON-RPC codes (invalid params / internal error) though, so
// they only count when the wording says nothing more specific
const CHANGELLY_RATE_EXPIRED_CODES = [32602, 32603];

// An Error whose message is our own translated text, so it may be shown as is.
// A marker rather than a subclass: subclassed Errors lose instanceof once
// transpiled
export const swapUserError = (message: string): Error =>
  Object.assign(new Error(message), {isSwapUserError: true});

export const getSwapUserErrorMessage = (err: unknown): string | undefined => {
  const e = err as any;
  return e?.isSwapUserError === true &&
    typeof e.message === 'string' &&
    e.message
    ? e.message
    : undefined;
};

// The provider's message only: '' when it gave none
const getSwapErrorMessage = (err: unknown): string => {
  if (err === undefined || err === null) {
    return '';
  }
  if (typeof err === 'string') {
    return err;
  }
  const e = err as any;
  if (typeof e?.error?.message === 'string') {
    return e.error.message;
  }
  if (typeof e?.error?.error === 'string') {
    return e.error.error;
  }
  if (typeof e?.error === 'string') {
    return e.error;
  }
  if (typeof e?.response?.data?.message === 'string') {
    return e.response.data.message;
  }
  if (typeof e?.message === 'string') {
    return e.message;
  }
  return '';
};

// The provider's own wording, for logs only. Never shown to the user
export const getSwapErrorText = (err: unknown): string => {
  if (err === undefined || err === null) {
    return '';
  }
  const message = getSwapErrorMessage(err);
  if (message || typeof err === 'string') {
    return message;
  }
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};

const getErrorCode = (err: unknown): number | undefined => {
  const e = err as any;
  const code = e?.error?.code ?? e?.code;
  return typeof code === 'number' ? Math.abs(code) : undefined;
};

const getHttpStatus = (err: unknown): number | undefined => {
  const e = err as any;
  const status = e?.response?.status ?? e?.status;
  return typeof status === 'number' ? status : undefined;
};

// "already used" only counts for a rate, quote or offer (id): an address or a
// nonce can be "already used" too
const RATE_EXPIRED_TEXT =
  /\b(rate|quote|offer)( ?id)? (has |is |was )?(expired|already used)|\bexpired (rate|quote|offer)|invalid rate ?id|\brate ?id\b.*\b(invalid|expired|not found|used)\b/;
const INSUFFICIENT_FUNDS_TEXT =
  /insufficient (funds|balance)|not enough (funds|balance)/;
// Fee shortfalls and partner liquidity are not the user's balance
const NOT_INSUFFICIENT_FUNDS_TEXT = /\bfor (the )?(network )?fees?\b|liquidity/;
const AMOUNT_TEXT =
  /\b(min(imum|imal)?|max(imum|imal)?) (amount|deposit|value|limit|allowed)\b|\bamount\b.*\b(min(imum|imal)?|max(imum|imal)?|limits?|too (low|small|high|large|big)|out of range)\b|\b(below|above|less than|more than|exceeds?) (the )?(min|max)|out of (range|limits)/;
// "slippage too high", "maximum number of requests" are not amount limits
const NOT_AMOUNT_TEXT = /slippage|(number of|too many) requests/;
// "not supported" alone is too wide ("network not supported", "unsupported
// address format"): it only counts next to a pair or currency
const PAIR_NOUN = '(pairs?|currenc(y|ies)|coins?|assets?|tokens?|tickers?)';
const PAIR_TEXT = new RegExp(
  "can'?t exchange|cannot exchange|no route|route not found|pair.*(unavailable|not available|disabled)" +
    `|\\b${PAIR_NOUN}\\b[^.]{0,40}\\b(not supported|unsupported)\\b` +
    `|\\b(not supported|unsupported) ${PAIR_NOUN}\\b`,
);
// Wording that lets a generic JSON-RPC code stand for an expired rate
// ("rate limit exceeded" is throttling, not an expired rate)
const RATE_CODE_TEXT = /\b(rate(?![\s_-]*limit)|quote|offer)|expir/;
// Transport failures only. A bare "network" or "connection" is often about
// the coin's network ("invalid network"), which is not a connection problem
const NETWORK_TEXT =
  /network request failed|network error|timed? ?out|timeout|econn|etimedout|enotfound|socket|fetch failed|failed to fetch/;

// The wording wins over status and code: a specific reason ("minimal amount",
// "insufficient funds") is more useful than a generic 503 or JSON-RPC code
export const classifySwapError = (err: unknown): SwapErrorKind => {
  const text = getSwapErrorText(err).toLowerCase();
  if (text) {
    if (RATE_EXPIRED_TEXT.test(text)) {
      return 'rateExpired';
    }
    if (
      INSUFFICIENT_FUNDS_TEXT.test(text) &&
      !NOT_INSUFFICIENT_FUNDS_TEXT.test(text)
    ) {
      return 'insufficientFunds';
    }
    if (AMOUNT_TEXT.test(text) && !NOT_AMOUNT_TEXT.test(text)) {
      return 'amountOutOfRange';
    }
    if (PAIR_TEXT.test(text)) {
      return 'pairUnavailable';
    }
    if (NETWORK_TEXT.test(text)) {
      return 'network';
    }
  }
  const status = getHttpStatus(err);
  if (status !== undefined && [408, 502, 503, 504].includes(status)) {
    return 'network';
  }
  const code = getErrorCode(err);
  if (code !== undefined && CHANGELLY_RATE_EXPIRED_CODES.includes(code)) {
    // Generic codes: only with no message, or one about the rate ("Invalid
    // network: trx" carries -32602 too)
    const message = getSwapErrorMessage(err).toLowerCase();
    if (!message || RATE_CODE_TEXT.test(message)) {
      return 'rateExpired';
    }
  }
  return 'unknown';
};

// Short, translated text for a provider error. The raw text stays in the logs
export const getSwapErrorUserMessage = (
  err: unknown,
  fallback?: string,
): string => {
  switch (classifySwapError(err)) {
    case 'rateExpired':
      return t('This quote expired. Get a new quote to continue.');
    case 'pairUnavailable':
      return t("Can't exchange this currencies, please try again later.");
    case 'amountOutOfRange':
      return t(
        "This amount is outside the partner's limits. Try a different amount.",
      );
    case 'insufficientFunds':
      return t('Insufficient funds');
    case 'network':
      return t(
        'Could not reach the swap partner. Check your connection and try again.',
      );
    case 'unknown':
    default:
      return fallback ?? t('Could not prepare the swap. Please try again.');
  }
};

// createTx rejects with a ready-made error notification when BWS refused the
// proposal. Its message is our own translated BWC text, so it can be shown.
// Anything else (a thrown Error, a partner reply) is mapped like other errors
export const getSwapCreateTxErrorMessage = (err: unknown): string => {
  const e = err as any;
  const title = t('Error creating transaction');
  if (e?.type === 'error' && typeof e?.message === 'string' && e.message) {
    return `${title}: ${e.message}`;
  }
  return getSwapErrorUserMessage(err, title);
};
