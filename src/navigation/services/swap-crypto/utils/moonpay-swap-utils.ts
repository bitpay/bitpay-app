import {t} from 'i18next';
import {IsEVMChain} from '../../../../store/wallet/utils/currency';
import {
  MoonpaySwapActionData,
  MoonpaySwapActionRequestData,
  MoonpaySwapDepositTransaction,
  MoonpaySwapEnv,
  MoonpaySwapError,
  MoonpaySwapEvmTransaction,
  MoonpaySwapPaymentData,
  MoonpaySwapQuoteData,
  MoonpaySwapStatus,
} from '../../../../store/swap-crypto/models/moonpay-swap.models';
import {Key, Wallet} from '../../../../store/wallet/wallet.models';
import {getErrorName} from '../../../../constants/BWCError';
import {Status} from './thorswap-utils';
import {
  SwapErrorKind,
  classifySwapError,
  getSwapErrorUserMessage,
} from './swap-error-recovery';

export const moonpaySwapEnv: MoonpaySwapEnv = __DEV__
  ? 'sandbox'
  : 'production';

// swaps.xyz identifies every chain (EVM or not) by a numeric id. See getChainList
export const moonpaySwapChainIds: {[chain: string]: number} = {
  btc: 999000313,
  bch: 10000,
  ltc: 999000323,
  doge: 2000,
  xrp: 999000346,
  eth: 1,
  matic: 137,
  arb: 42161,
  base: 8453,
  op: 10,
  sol: 1399811149,
};

export const MOONPAY_SWAP_NATIVE_TOKEN_ADDRESS =
  '0x0000000000000000000000000000000000000000';

export const MOONPAY_SWAP_DEFAULT_SLIPPAGE = 1; // 1%

export const moonpaySwapSupportedChains = Object.keys(moonpaySwapChainIds);

const moonpaySwapSupportedTokens = [
  'aave',
  'dai',
  'eurc',
  'link',
  'pyusd',
  'shib',
  'uni',
  'usdc',
  'usdt',
  'wbtc',
  'weth',
];

export const isCoinSupportedByMoonpaySwap = (
  coin: string,
  chain: string,
): boolean => {
  const lowerCoin = coin.toLowerCase();
  if (!chain) {
    return (
      moonpaySwapSupportedChains.includes(lowerCoin) ||
      moonpaySwapSupportedTokens.includes(lowerCoin)
    );
  }
  const lowerChain = chain.toLowerCase();
  if (!moonpaySwapSupportedChains.includes(lowerChain)) {
    return false;
  }
  if (
    lowerCoin === lowerChain ||
    (['arb', 'base', 'op'].includes(lowerChain) && lowerCoin === 'eth') ||
    (lowerChain === 'matic' && lowerCoin === 'pol')
  ) {
    return true;
  }
  return moonpaySwapSupportedTokens.includes(lowerCoin);
};

export const getMoonpaySwapChainId = (chain: string): number | undefined =>
  moonpaySwapChainIds[chain.toLowerCase()];

export const getChainFromMoonpaySwapChainId = (
  chainId: number,
): string | undefined =>
  Object.keys(moonpaySwapChainIds).find(
    chain => moonpaySwapChainIds[chain] === chainId,
  );

export const getMoonpaySwapTokenAddress = (tokenAddress?: string): string =>
  tokenAddress || MOONPAY_SWAP_NATIVE_TOKEN_ADDRESS;

// EVM chains get a ready-to-sign contract call. Every other chain pays into a
// deposit address, which keeps them on the regular send flow
export const isMoonpaySwapDepositFlow = (chain: string): boolean =>
  !IsEVMChain(chain);

export const isMoonpaySwapEvmTx = (
  tx: MoonpaySwapActionData['tx'],
): tx is MoonpaySwapEvmTransaction => !!(tx as MoonpaySwapEvmTransaction).data;

export const isMoonpaySwapDepositTx = (
  tx: MoonpaySwapActionData['tx'],
): tx is MoonpaySwapDepositTransaction =>
  !(tx as MoonpaySwapEvmTransaction).data &&
  !!(tx as MoonpaySwapDepositTransaction).to;

const isSameMoonpaySwapToken = (
  token: Partial<Pick<MoonpaySwapPaymentData, 'chainId' | 'address'>>,
  chainId: number,
  address: string,
): boolean =>
  token?.chainId === chainId &&
  token.address?.toLowerCase() === address.toLowerCase();

// MoonPay quotes its fees in the source token, the only one the total can be
// priced in. Returns undefined if a fee is charged in another token, so the
// total isn't understated
export const getMoonpaySwapSourceTokenFee = (
  data: Pick<
    MoonpaySwapQuoteData,
    'amountIn' | 'applicationFee' | 'protocolFee' | 'bridgeFee'
  >,
): number | undefined => {
  const fees = [data.applicationFee, data.protocolFee, data.bridgeFee].filter(
    fee => fee?.amount && fee.amount !== '0',
  );
  const isSourceToken = (fee: MoonpaySwapPaymentData | undefined) =>
    isSameMoonpaySwapToken(
      fee!,
      data.amountIn.chainId,
      data.amountIn.address ?? '',
    );
  if (!fees.every(isSourceToken)) {
    return undefined;
  }
  return fees.reduce((sum, fee) => sum + moonpaySwapToUnitAmount(fee!), 0);
};

// The transaction is signed as returned, so make sure swaps.xyz built it for
// the request and the source wallet. Returns what didn't match
export const getMoonpaySwapActionMismatch = (
  request: Pick<
    MoonpaySwapActionRequestData,
    'amount' | 'srcChainId' | 'srcToken' | 'dstChainId' | 'dstToken'
  >,
  action: Pick<
    MoonpaySwapActionData,
    'amountIn' | 'amountInMax' | 'amountOut' | 'tx'
  >,
  source: {chain: string; isNative: boolean; decimals: number},
): string | undefined => {
  try {
    const amount = BigInt(request.amount);
    for (const key of ['amountIn', 'amountInMax'] as const) {
      const amountIn = action[key];
      if (BigInt(amountIn?.amount) !== amount) {
        return key;
      }
      // The approval amount is read back with the wallet's decimals
      if (amountIn.decimals !== source.decimals) {
        return key + ' decimals';
      }
      if (
        !isSameMoonpaySwapToken(amountIn, request.srcChainId, request.srcToken)
      ) {
        return key + ' token';
      }
    }
    if (
      !isSameMoonpaySwapToken(
        action.amountOut,
        request.dstChainId,
        request.dstToken,
      )
    ) {
      return 'amountOut token';
    }
    if (
      action.tx?.chainId !== undefined &&
      action.tx.chainId !== request.srcChainId
    ) {
      return 'chainId';
    }
    // Pick the transaction shape from the source chain, not from the response
    if (isMoonpaySwapDepositFlow(source.chain)) {
      if (!isMoonpaySwapDepositTx(action.tx)) {
        return 'tx';
      }
      if (BigInt(action.tx.value) !== amount) {
        return 'value';
      }
    } else {
      if (!isMoonpaySwapEvmTx(action.tx) || !action.tx.to) {
        return 'tx';
      }
      // An ERC20 moves in calldata, so the native value must be zero
      if (
        BigInt(action.tx.value || '0') !==
        (source.isNative ? amount : BigInt(0))
      ) {
        return 'value';
      }
    }
  } catch {
    return 'unreadable amounts';
  }
  return undefined;
};

export const moonpaySwapToUnitAmount = (
  payment: Pick<MoonpaySwapPaymentData, 'amount' | 'decimals'>,
): number => Number(payment.amount) / 10 ** payment.decimals;

const toUsdAmount = (value: unknown): number =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
    ? Number(value)
    : NaN;

// Fiat value of what the swap pays out, priced from the From side so it can be
// compared with the sent value. Both sides' toFiat use the app's cached rates,
// which can be minutes old. A stablecoin's cached rate is effectively its live
// price, so when the To coin is one, a From coin that had moved since the last
// refresh showed a receive value above the sent value. Two volatile coins both
// lag, and the gap is only the difference between their moves. MoonPay's own
// USD values for both sides give the share of the sent value that survives the
// swap, fees included. undefined when either USD value is missing or unusable,
// or when MoonPay values the payout above the send (no swap pays out more than
// it takes in): the caller falls back to toFiat
export const getMoonpaySwapReceiveFiat = (
  fromFiat: number,
  data: Pick<MoonpaySwapQuoteData, 'amountIn' | 'amountOut'>,
): number | undefined => {
  const usdIn = toUsdAmount(data.amountIn?.usdAmount);
  const usdOut = toUsdAmount(data.amountOut?.usdAmount);
  if (
    !Number.isFinite(fromFiat) ||
    fromFiat <= 0 ||
    !Number.isFinite(usdIn) ||
    !Number.isFinite(usdOut) ||
    usdIn <= 0 ||
    usdOut <= 0 ||
    usdOut > usdIn
  ) {
    return undefined;
  }
  return fromFiat * (usdOut / usdIn);
};

// BWS returns the ERC-20 allowance as a JSON number, so anything above 2^53 has
// already been rounded to the nearest double. Keep that double's exact integer
export const parseMoonpayAllowance = (value: unknown): bigint | undefined => {
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return BigInt(value.trim());
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return BigInt(Math.floor(value));
};

// A rounded allowance cannot be compared to the exact amount wei for wei: an
// exact approval of 5000000000000000123 comes back as 5000000000000000000.
// Compare in the domain the allowance was rounded in, so an exact approval
// always covers its own amount. Above 2^53 the only misread left is a shortfall
// smaller than one double step (~1e-16 of the amount)
export const moonpayAllowanceCovers = (
  allowance: bigint,
  required: bigint,
): boolean => {
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  if (allowance <= maxSafe && required <= maxSafe) {
    return allowance >= required;
  }
  return Number(allowance) >= Number(required);
};

// How the approve tx ended, read from a Moralis verbose transaction. Once the
// tx is mined, receipt_status is '1' (success) or '0' (reverted). While it is
// pending or not yet indexed the lookup fails or carries no status
export type MoonpayApproveTxOutcome = 'confirmed' | 'reverted' | 'unknown';

export const getMoonpayApproveTxOutcome = (
  tx: unknown,
): MoonpayApproveTxOutcome => {
  const status =
    tx && typeof tx === 'object'
      ? (tx as {receipt_status?: unknown}).receipt_status
      : undefined;
  if (status === '0' || status === 0) {
    return 'reverted';
  }
  if (status === '1' || status === 1) {
    return 'confirmed';
  }
  return 'unknown';
};

// approved: the allowance covers the swap
// reverted: the approve tx failed on chain and the allowance still falls short
// confirmed: the approve tx succeeded but the allowance never showed it before
//   the deadline (an allowance read kept failing, or the indexer lags)
// pending: the deadline passed with no result either way
// stale: the checkout changed or the screen went away while waiting
export type MoonpayApprovalWaitResult =
  | 'approved'
  | 'reverted'
  | 'confirmed'
  | 'pending'
  | 'stale';

// Waits for the allowance to cover the swap. Also watches the approve tx
// itself: if it reverted, the allowance will never rise, so stop then instead
// of polling out the full timeout. The allowance is read first each round, so
// an allowance that covers the swap wins over any lookup result
export const waitForMoonpayApproval = async ({
  readAllowance,
  lookupTx,
  amountRequired,
  isStale,
  sleep,
  now = Date.now,
  timeoutMs = 180000,
  pollMs = 5000,
  txCheckEvery = 3,
}: {
  readAllowance: () => Promise<bigint>;
  lookupTx: () => Promise<MoonpayApproveTxOutcome>;
  amountRequired: bigint;
  isStale: () => boolean;
  sleep: (ms: number) => Promise<unknown>;
  now?: () => number;
  timeoutMs?: number;
  pollMs?: number;
  txCheckEvery?: number;
}): Promise<MoonpayApprovalWaitResult> => {
  // A deadline rather than a count of rounds: the reads and lookups take time
  // of their own, and the wait should not stretch with them
  const deadline = now() + timeoutMs;
  // A mined tx stays mined, so a later lookup that fails does not undo this
  let seenConfirmed = false;
  for (let round = 0; ; round++) {
    if (isStale()) {
      return 'stale';
    }
    const allowance = await readAllowance();
    if (isStale()) {
      return 'stale';
    }
    if (moonpayAllowanceCovers(allowance, amountRequired)) {
      return 'approved';
    }
    if (round % txCheckEvery === txCheckEvery - 1) {
      const outcome = await lookupTx();
      if (isStale()) {
        return 'stale';
      }
      if (outcome === 'reverted') {
        // The allowance may have risen since this round's read: a separate
        // approval landed, or that read failed and came back as 0
        const recheck = await readAllowance();
        if (isStale()) {
          return 'stale';
        }
        return moonpayAllowanceCovers(recheck, amountRequired)
          ? 'approved'
          : 'reverted';
      }
      if (outcome === 'confirmed') {
        seenConfirmed = true;
      }
    }
    if (now() + pollMs >= deadline) {
      return seenConfirmed ? 'confirmed' : 'pending';
    }
    await sleep(pollMs);
  }
};

// An ERC-20 swap waiting on its token approval has no proposal yet, so no
// txData. Until there is one, the screen shows what the parked quote knows,
// as long as it is still the quote for the current pair, amount and offer
export const getMoonpaySwapShownTxData = <T, Q>(
  txData: T | undefined,
  pendingApproval: {checkoutKey: string; quote: Q} | undefined,
  offerKey: string | undefined,
  checkoutKey: string,
): T | Q | undefined => {
  if (txData) {
    return txData;
  }
  return offerKey === 'moonpay' && pendingApproval?.checkoutKey === checkoutKey
    ? pendingApproval.quote
    : undefined;
};

export const MOONPAY_SWAP_ERROR = 'MOONPAY_SWAP_ERROR';

// BWS rejects every failed swaps.xyz request. The errors about the swap itself
// (amount limits, no route, unsupported pair) are a 400 MOONPAY_SWAP_ERROR,
// with the swaps.xyz code and the limits in messageData. Returns undefined for
// any other error. A BWC that doesn't know the error turns it into a plain
// Error without messageData, which gets the generic message
export const getMoonpaySwapError = (err: any): MoonpaySwapError | undefined => {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const isSwapError =
    getErrorName(err) === MOONPAY_SWAP_ERROR ||
    (typeof err?.message === 'string' &&
      err.message.startsWith(MOONPAY_SWAP_ERROR + ':'));
  if (!isSwapError) {
    return undefined;
  }
  const data = err.messageData;
  if (typeof data?.code !== 'string') {
    return {
      code: MOONPAY_SWAP_ERROR,
      message: t('Could not get crypto offer. Please try again later.'),
    };
  }
  const details: MoonpaySwapError['details'] = {};
  if (data.minAmount !== undefined && data.minAmount !== null) {
    details.minAmount = data.minAmount;
  }
  if (data.maxAmount !== undefined && data.maxAmount !== null) {
    details.maxAmount = data.maxAmount;
  }
  return {code: data.code, message: err.message, details};
};

// What a swaps.xyz error is about, for the recovery the swap screen offers
export const getMoonpaySwapErrorKind = (
  error: MoonpaySwapError,
): SwapErrorKind => {
  switch (error.code) {
    case 'AMOUNT_TOO_LOW':
    case 'AMOUNT_TOO_HIGH':
      return 'amountOutOfRange';
    case 'NO_AVAILABLE_ROUTE':
    case 'UNSUPPORTED_NETWORK':
    case 'UNSUPPORTED_NETWORK_PAIR':
    case 'UNSUPPORTED_NETWORK_TOKEN_PAIR':
      return 'pairUnavailable';
    case 'INSUFFICIENT_LIQUIDITY':
      return 'unknown';
    default:
      return classifySwapError(error.message);
  }
};

// Translated text only: the swaps.xyz wording goes to the logs, never on screen
export const getMoonpaySwapErrorMessage = (
  error: MoonpaySwapError,
  coinFrom?: string,
): string => {
  const offerError = t('Could not get crypto offer. Please try again later.');
  switch (error.code) {
    case 'AMOUNT_TOO_LOW':
      return error.details?.minAmount && coinFrom
        ? t('The minimum amount for this swap is {{min}} {{coin}}.', {
            min: error.details.minAmount,
            coin: coinFrom.toUpperCase(),
          })
        : t(
            "This amount is outside the partner's limits. Try a different amount.",
          );
    case 'AMOUNT_TOO_HIGH':
      return error.details?.maxAmount && coinFrom
        ? t('The maximum amount for this swap is {{max}} {{coin}}.', {
            max: error.details.maxAmount,
            coin: coinFrom.toUpperCase(),
          })
        : t(
            "This amount is outside the partner's limits. Try a different amount.",
          );
    case 'NO_AVAILABLE_ROUTE':
    case 'INSUFFICIENT_LIQUIDITY':
    case 'UNSUPPORTED_NETWORK':
    case 'UNSUPPORTED_NETWORK_PAIR':
    case 'UNSUPPORTED_NETWORK_TOKEN_PAIR':
      return offerError;
    default:
      return getSwapErrorUserMessage(error.message, offerError);
  }
};

// BWS only serves the status of a swap to the wallet that created it, so no
// other wallet can stand in for it. Returns undefined if that wallet is gone,
// or for a swap saved without it
export const getMoonpaySwapStatusWallet = (
  keys: {[key: string]: Key},
  walletIdFrom: string | undefined,
): Wallet | undefined => {
  if (!walletIdFrom) {
    return undefined;
  }
  return Object.values(keys ?? {})
    .flatMap(key => key?.wallets ?? [])
    .find(
      wallet =>
        wallet.id === walletIdFrom &&
        !!wallet.credentials &&
        wallet.isComplete(),
    );
};

// Same format as THORSwap's estimated time
export const getEstimatedTimeStrFromSeconds = (
  seconds: number | undefined,
): string | undefined => {
  if (seconds === undefined || seconds === null || isNaN(seconds)) {
    return undefined;
  }
  const date = new Date(seconds * 1000);
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const secs = date.getUTCSeconds();

  return `${hours}h ${minutes}m ${secs}s`;
};

export const moonpaySwapGetStatusDetails = (
  status: MoonpaySwapStatus | undefined,
): Status => {
  let statusDescription, statusTitle;
  switch (status) {
    case MoonpaySwapStatus.notYetCreated:
    case MoonpaySwapStatus.submitted:
      statusTitle = t('Swap order started');
      statusDescription = t(
        'Transaction sent from bitpay wallet. The swap process may take a few minutes, please wait.',
      );
      break;
    case MoonpaySwapStatus.pending:
      statusTitle = t('Processing transaction');
      statusDescription = t(
        'Transaction sent from bitpay wallet. The swap process may take a few minutes, please wait.',
      );
      break;
    case MoonpaySwapStatus.success:
    case MoonpaySwapStatus.completed:
      statusTitle = t('Completed');
      statusDescription = t(
        'The transaction has been successfully completed and confirmed.',
      );
      break;
    case MoonpaySwapStatus.requiresRefund:
      statusTitle = t('Refunding');
      statusDescription = t(
        'The swap could not be completed. Your funds are being refunded.',
      );
      break;
    case MoonpaySwapStatus.refunded:
      statusTitle = t('Refunded');
      statusDescription = t('The transaction amount has been refunded.');
      break;
    case MoonpaySwapStatus.failed:
    case MoonpaySwapStatus.expired:
      statusTitle =
        status === MoonpaySwapStatus.failed ? t('Failed') : t('Expired');
      statusDescription = t(
        'The swap could not be completed. Please contact MoonPay support.',
      );
      break;
    default:
      statusTitle = undefined;
      statusDescription = undefined;
      break;
  }
  return {
    statusTitle,
    statusDescription,
  };
};

export const moonpaySwapGetStatusColor = (
  status: MoonpaySwapStatus | undefined,
): string => {
  switch (status) {
    case MoonpaySwapStatus.success:
    case MoonpaySwapStatus.completed:
      return '#01d1a2';
    case MoonpaySwapStatus.failed:
    case MoonpaySwapStatus.expired:
      return '#df5264';
    case MoonpaySwapStatus.requiresRefund:
    case MoonpaySwapStatus.refunded:
      return '#fdb455';
    default:
      return '#666677';
  }
};
