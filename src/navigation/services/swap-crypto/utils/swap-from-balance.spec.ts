import type {Wallet} from '../../../../store/wallet/wallet.models';
import {
  getLatestWallet,
  getPreselectedWalletSide,
  shouldMovePreselectedWalletToTo,
} from './swap-from-balance';

const makeWallet = (id: string, satSpendable: number): Wallet =>
  ({id, keyId: 'key1', balance: {satSpendable}} as unknown as Wallet);

describe('getLatestWallet', () => {
  it('returns the store copy, not the held object with the old balance', () => {
    const held = makeWallet('w1', 100);
    const stored = makeWallet('w1', 250);
    const keys = {key1: {wallets: [makeWallet('w0', 1), stored]}};
    expect(getLatestWallet(keys, held)).toBe(stored);
  });

  it('falls back to the held wallet when its key is gone', () => {
    const held = makeWallet('w1', 100);
    expect(getLatestWallet({}, held)).toBe(held);
  });

  it('falls back to the held wallet when the key no longer has it', () => {
    const held = makeWallet('w1', 100);
    const keys = {key1: {wallets: [makeWallet('w2', 5)]}};
    expect(getLatestWallet(keys, held)).toBe(held);
  });
});

describe('getPreselectedWalletSide', () => {
  it('puts a funded wallet on From', () => {
    expect(getPreselectedWalletSide(1)).toBe('from');
  });

  it('puts an empty wallet on To', () => {
    expect(getPreselectedWalletSide(0)).toBe('to');
  });

  it('decides nothing when the balance was never loaded', () => {
    expect(getPreselectedWalletSide(undefined)).toBeUndefined();
    expect(
      getPreselectedWalletSide(null as unknown as undefined),
    ).toBeUndefined();
  });
});

describe('shouldMovePreselectedWalletToTo', () => {
  const untouched = {
    freshSatSpendable: 0,
    isStillFromWallet: true,
    hasToWallet: false,
    hasAmount: false,
    isSelectorOpen: false,
  };

  it('moves a wallet the refresh found empty while the form is untouched', () => {
    expect(shouldMovePreselectedWalletToTo(untouched)).toBe(true);
  });

  it('keeps a wallet the refresh found funded', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, freshSatSpendable: 1}),
    ).toBe(false);
  });

  it('keeps it when the refresh left no balance', () => {
    expect(
      shouldMovePreselectedWalletToTo({
        ...untouched,
        freshSatSpendable: undefined,
      }),
    ).toBe(false);
  });

  it('does nothing once the user picked another From wallet', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, isStillFromWallet: false}),
    ).toBe(false);
  });

  it('does nothing once a To wallet is chosen', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, hasToWallet: true}),
    ).toBe(false);
  });

  it('does nothing once an amount is entered', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, hasAmount: true}),
    ).toBe(false);
  });

  it('does nothing while a selector or the amount sheet is open', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, isSelectorOpen: true}),
    ).toBe(false);
  });
});
