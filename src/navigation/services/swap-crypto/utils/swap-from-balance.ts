import type {Key, Wallet} from '../../../../store/wallet/wallet.models';

type KeysById = {[keyId: string]: Pick<Key, 'wallets'> | undefined};

/**
 * The wallet as the store holds it now. The status reducer stores a copy on
 * every refresh, so a wallet object held from before a refresh keeps the old
 * balance. Falls back to the held wallet if it is no longer in the store.
 */
export const getLatestWallet = (keys: KeysById, wallet: Wallet): Wallet =>
  keys[wallet.keyId]?.wallets.find(w => w.id === wallet.id) ?? wallet;

/**
 * A balance figure that was actually loaded. Zero counts: an empty wallet has
 * a known balance of 0, which is not the same as a balance never loaded.
 */
export const isKnownAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The spendable amount from the display string (commas as thousands
 * separators). Undefined when there is no figure to read, 0 when it reads 0.
 */
export const parseCryptoSpendable = (
  cryptoSpendable: string | undefined,
): number | undefined => {
  if (typeof cryptoSpendable !== 'string' || !cryptoSpendable.trim()) {
    return undefined;
  }
  const spendable = Number(cryptoSpendable.replace(/,/g, ''));
  return isKnownAmount(spendable) ? spendable : undefined;
};

/**
 * A From-wallet balance refresh started by the swap screen. fromServer is set
 * when it is done and getStatus answered; a failed getStatus keeps the stored
 * status, which can be stale.
 */
export type FromBalanceRefresh = {
  walletId: string;
  done: boolean;
  fromServer: boolean;
};

/**
 * True when the wallet's balance was confirmed by the server since it was
 * picked: the latest refresh is for this wallet, is done, and got its status
 * from the server.
 */
export const isFromBalanceConfirmed = (
  refresh: FromBalanceRefresh | undefined,
  walletId: string | undefined,
): boolean =>
  !!walletId &&
  refresh?.walletId === walletId &&
  refresh.done &&
  refresh.fromServer;

/**
 * The spendable amount to check an amount against, or undefined to skip the
 * funds check. A wallet's balance is 0 until it is first loaded, and a failed
 * refresh keeps the stored balance, so a 0 counts only once the server has
 * confirmed it. Otherwise a funded wallet showing a stale 0 would be told it
 * has no funds. A positive balance is always checked, as it was before.
 */
export const getSpendableForFundsCheck = (
  spendable: number | undefined,
  balanceConfirmed: boolean,
): number | undefined =>
  isKnownAmount(spendable) && (spendable > 0 || balanceConfirmed)
    ? spendable
    : undefined;

/**
 * True when the amount is more than the wallet can spend. A spendable of 0
 * makes any positive amount too much; an unknown spendable blocks nothing.
 */
export const isAmountOverSpendable = (
  amount: number,
  spendable: number | undefined,
): boolean => isKnownAmount(spendable) && amount > spendable;

/**
 * What an async amount action (MAX waiting on the balance) started from: the
 * amount-action count and the From pick at the time. A later amount action
 * (a pill, the keypad, closing the sheet) or a new From pick makes it stale.
 */
export type AmountActionStamp = {action: number; pick: number};

export const isAmountActionCurrent = (
  started: AmountActionStamp,
  now: AmountActionStamp,
): boolean => started.action === now.action && started.pick === now.pick;

/**
 * The MAX amount within the swap's maximum. The amount sheet already shows
 * the swap maximum when it is below the wallet's; MAX must end on the same
 * figure, not on the wallet's, which the amount check rejects. A capped
 * amount is not a send-max: the fee is not taken from it.
 */
export const capMaxAmountToSwapLimit = (
  walletMaxAmount: number,
  swapMaxAmount: number | undefined,
): {amount: number; capped: boolean} =>
  swapMaxAmount && swapMaxAmount > 0 && walletMaxAmount > swapMaxAmount
    ? {amount: swapMaxAmount, capped: true}
    : {amount: walletMaxAmount, capped: false};

export type PreselectedWalletSide = 'from' | 'to' | undefined;

/**
 * Where a wallet passed in from another screen goes: From if it has funds to
 * swap, To if it is empty, nowhere if its balance was never loaded.
 */
export const getPreselectedWalletSide = (
  satSpendable: number | undefined,
): PreselectedWalletSide => {
  if (satSpendable === undefined || satSpendable === null) {
    return undefined;
  }
  if (satSpendable > 0) {
    return 'from';
  }
  return satSpendable === 0 ? 'to' : undefined;
};

/**
 * Where a pre-selected wallet goes once its forced refresh is done. A failed
 * refresh keeps the stored status, so a stored 0 is not proof the wallet is
 * empty: it stays on From with the stored balance instead of moving to To.
 */
export const getRefreshedPreselectedWalletSide = (
  satSpendable: number | undefined,
  balanceConfirmed: boolean,
): PreselectedWalletSide => {
  const side = getPreselectedWalletSide(satSpendable);
  return side === 'to' && !balanceConfirmed ? 'from' : side;
};

export type PreselectRecheckEvent =
  | {type: 'preselectedOnStoredBalance'; walletId: string}
  | {type: 'userPickedFrom'}
  | {type: 'userPickedTo'};

/**
 * Which wallet, if any, is due a move to To once its refresh is done. Armed
 * when a pre-selected wallet goes to From on its stored balance; any wallet
 * the user picks themselves, From or To, disarms it, even a re-pick of the
 * same wallet.
 */
export const nextPreselectRecheck = (
  event: PreselectRecheckEvent,
): string | undefined =>
  event.type === 'preselectedOnStoredBalance' ? event.walletId : undefined;

/**
 * A pre-selected wallet is put on the From side from its stored balance,
 * before the forced refresh comes back. If the refresh shows it is empty, move
 * it to To, as if the fresh balance had been there from the start. Only when
 * the server confirmed that balance, and only while the user has not touched
 * the form: never undo their choices.
 */
export const shouldMovePreselectedWalletToTo = ({
  armedWalletId,
  fromWalletId,
  freshSatSpendable,
  freshBalanceConfirmed,
  hasToWallet,
  isToSelectionPending,
  hasAmount,
  isSelectorOpen,
}: {
  armedWalletId: string | undefined;
  fromWalletId: string | undefined;
  freshSatSpendable: number | undefined;
  freshBalanceConfirmed: boolean;
  hasToWallet: boolean;
  isToSelectionPending: boolean;
  hasAmount: boolean;
  isSelectorOpen: boolean;
}): boolean =>
  !!armedWalletId &&
  fromWalletId === armedWalletId &&
  freshBalanceConfirmed &&
  !hasToWallet &&
  !isToSelectionPending &&
  !hasAmount &&
  !isSelectorOpen &&
  getPreselectedWalletSide(freshSatSpendable) === 'to';

/**
 * The wallet amount the amount sheet limits amounts by, or undefined when it
 * is unknown. Unknown while the From balance refresh is still running (the
 * stored figure may be stale either way), and for a 0 the server never
 * confirmed, the same as the funds check (getSpendableForFundsCheck).
 */
export const getSheetWalletLimit = ({
  maxWalletAmount,
  pending,
  confirmed,
}: {
  maxWalletAmount: string | undefined;
  pending: boolean;
  confirmed: boolean;
}): number | undefined =>
  pending
    ? undefined
    : getSpendableForFundsCheck(
        parseCryptoSpendable(maxWalletAmount),
        confirmed,
      );

/**
 * The amount for a 50% or 75% pill: that share of what can be swapped, the
 * wallet amount capped by the swap maximum. With only one of the two known,
 * that one is used; with neither the pill gives 0.
 */
export const getPercentPillAmount = (
  walletAmount: number | undefined,
  swapMaxAmount: number | undefined,
  fraction: number,
): string => {
  const base =
    walletAmount !== undefined && swapMaxAmount !== undefined
      ? Math.min(walletAmount, Number(swapMaxAmount))
      : walletAmount ?? swapMaxAmount ?? 0;
  return (base * fraction).toFixed(8);
};

/**
 * The amount for the MIN pill: 5% over the pair's minimum, so rate movement
 * between quote and checkout doesn't drop it under, but never over the swap
 * maximum. Cut down to 8 decimals so the keypad gets a plain decimal string,
 * as the percent pills do, never a float artefact or exponent form.
 */
export const getMinPillAmount = (
  swapMinAmount: number,
  swapMaxAmount: number | undefined,
): number => {
  const padded = swapMinAmount * 1.05;
  const capped =
    swapMaxAmount !== undefined && swapMaxAmount > 0
      ? Math.min(padded, swapMaxAmount)
      : padded;
  return Math.floor(capped * 1e8) / 1e8;
};
