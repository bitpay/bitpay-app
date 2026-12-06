import type {Key, Wallet} from '../../../../store/wallet/wallet.models';

type KeysById = {[keyId: string]: Pick<Key, 'wallets'> | undefined};

/**
 * The wallet as the store holds it now. The status reducer stores a copy on
 * every refresh, so a wallet object held from before a refresh keeps the old
 * balance. Falls back to the held wallet if it is no longer in the store.
 */
export const getLatestWallet = (keys: KeysById, wallet: Wallet): Wallet =>
  keys[wallet.keyId]?.wallets.find(w => w.id === wallet.id) ?? wallet;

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
 * A pre-selected wallet is put on the From side from its stored balance,
 * before the forced refresh comes back. If the refresh shows it is empty, move
 * it to To, as if the fresh balance had been there from the start. Only while
 * the user has not touched the form: never undo their choices.
 */
export const shouldMovePreselectedWalletToTo = ({
  freshSatSpendable,
  isStillFromWallet,
  hasToWallet,
  hasAmount,
  isSelectorOpen,
}: {
  freshSatSpendable: number | undefined;
  isStillFromWallet: boolean;
  hasToWallet: boolean;
  hasAmount: boolean;
  isSelectorOpen: boolean;
}): boolean =>
  isStillFromWallet &&
  !hasToWallet &&
  !hasAmount &&
  !isSelectorOpen &&
  getPreselectedWalletSide(freshSatSpendable) === 'to';
