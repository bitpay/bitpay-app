import type {Wallet} from '../../../../store/wallet/wallet.models';
import {
  capMaxAmountToSwapLimit,
  FromBalanceRefresh,
  getLatestWallet,
  getMinPillAmount,
  getPercentPillAmount,
  getPreselectedWalletSide,
  getRefreshedPreselectedWalletSide,
  getSheetWalletLimit,
  getSpendableForFundsCheck,
  isAmountActionCurrent,
  isAmountOverSpendable,
  isFromBalanceConfirmed,
  isKnownAmount,
  nextPreselectRecheck,
  parseCryptoSpendable,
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

describe('isKnownAmount', () => {
  it('treats 0 as a known balance', () => {
    expect(isKnownAmount(0)).toBe(true);
    expect(isKnownAmount(1.5)).toBe(true);
  });

  it('treats a missing or non-finite value as unknown', () => {
    expect(isKnownAmount(undefined)).toBe(false);
    expect(isKnownAmount(null)).toBe(false);
    expect(isKnownAmount(NaN)).toBe(false);
    expect(isKnownAmount(Infinity)).toBe(false);
    expect(isKnownAmount('5')).toBe(false);
  });
});

describe('parseCryptoSpendable', () => {
  it('parses a formatted balance, including 0', () => {
    expect(parseCryptoSpendable('1,234.5')).toBe(1234.5);
    expect(parseCryptoSpendable('0')).toBe(0);
    expect(parseCryptoSpendable('0.00')).toBe(0);
  });

  it('leaves a missing or unreadable balance unknown', () => {
    expect(parseCryptoSpendable(undefined)).toBeUndefined();
    expect(parseCryptoSpendable('')).toBeUndefined();
    expect(parseCryptoSpendable('  ')).toBeUndefined();
    expect(parseCryptoSpendable('abc')).toBeUndefined();
  });
});

describe('isAmountOverSpendable', () => {
  it('flags any amount against a known 0 balance', () => {
    expect(isAmountOverSpendable(0.1, 0)).toBe(true);
  });

  it('does not flag against an unknown balance', () => {
    expect(isAmountOverSpendable(0.1, undefined)).toBe(false);
  });

  it('compares against a known balance', () => {
    expect(isAmountOverSpendable(2, 1)).toBe(true);
    expect(isAmountOverSpendable(1, 1)).toBe(false);
    expect(isAmountOverSpendable(0.5, 1)).toBe(false);
  });
});

describe('isAmountActionCurrent', () => {
  const started = {action: 3, pick: 1};

  it('is current when nothing happened since it started', () => {
    expect(isAmountActionCurrent(started, {action: 3, pick: 1})).toBe(true);
  });

  it('is stale once the user took another amount action', () => {
    expect(isAmountActionCurrent(started, {action: 4, pick: 1})).toBe(false);
  });

  it('is stale once the From wallet was picked again', () => {
    expect(isAmountActionCurrent(started, {action: 3, pick: 2})).toBe(false);
  });
});

describe('isFromBalanceConfirmed', () => {
  const confirmed: FromBalanceRefresh = {
    walletId: 'w1',
    done: true,
    fromServer: true,
  };

  it('is confirmed once the refresh of this wallet got a server status', () => {
    expect(isFromBalanceConfirmed(confirmed, 'w1')).toBe(true);
  });

  it('is not confirmed while the refresh is running', () => {
    expect(
      isFromBalanceConfirmed(
        {walletId: 'w1', done: false, fromServer: false},
        'w1',
      ),
    ).toBe(false);
  });

  it('is not confirmed when getStatus failed and the stored status was kept', () => {
    expect(
      isFromBalanceConfirmed({...confirmed, fromServer: false}, 'w1'),
    ).toBe(false);
  });

  it('is not confirmed by the refresh of another wallet', () => {
    expect(isFromBalanceConfirmed(confirmed, 'w2')).toBe(false);
  });

  it('is not confirmed with no refresh or no wallet', () => {
    expect(isFromBalanceConfirmed(undefined, 'w1')).toBe(false);
    expect(isFromBalanceConfirmed(confirmed, undefined)).toBe(false);
  });
});

describe('getSpendableForFundsCheck', () => {
  it('checks a 0 the server confirmed: any amount is insufficient', () => {
    const spendable = getSpendableForFundsCheck(0, true);
    expect(spendable).toBe(0);
    expect(isAmountOverSpendable(0.1, spendable)).toBe(true);
  });

  it('skips a 0 not confirmed (stale, default or failed refresh)', () => {
    const spendable = getSpendableForFundsCheck(0, false);
    expect(spendable).toBeUndefined();
    expect(isAmountOverSpendable(0.1, spendable)).toBe(false);
  });

  it('skips a stale 0 after a failed refresh of this wallet', () => {
    const failed: FromBalanceRefresh = {
      walletId: 'w1',
      done: true,
      fromServer: false,
    };
    expect(
      getSpendableForFundsCheck(0, isFromBalanceConfirmed(failed, 'w1')),
    ).toBeUndefined();
  });

  it('checks a positive balance whether or not it was confirmed', () => {
    expect(getSpendableForFundsCheck(1.5, false)).toBe(1.5);
    expect(getSpendableForFundsCheck(1.5, true)).toBe(1.5);
    expect(
      isAmountOverSpendable(2, getSpendableForFundsCheck(1.5, false)),
    ).toBe(true);
  });

  it('skips a balance never loaded', () => {
    expect(getSpendableForFundsCheck(undefined, true)).toBeUndefined();
    expect(getSpendableForFundsCheck(NaN, true)).toBeUndefined();
  });
});

describe('capMaxAmountToSwapLimit', () => {
  it('caps a wallet max above the swap maximum to that maximum', () => {
    expect(capMaxAmountToSwapLimit(5, 2)).toEqual({amount: 2, capped: true});
  });

  it('keeps a wallet max within the swap maximum', () => {
    expect(capMaxAmountToSwapLimit(1.5, 2)).toEqual({
      amount: 1.5,
      capped: false,
    });
  });

  it('keeps a wallet max equal to the swap maximum, which the check allows', () => {
    expect(capMaxAmountToSwapLimit(2, 2)).toEqual({amount: 2, capped: false});
    expect(isAmountOverSpendable(2, 2)).toBe(false);
  });

  it('does not cap with no swap maximum', () => {
    expect(capMaxAmountToSwapLimit(5, undefined)).toEqual({
      amount: 5,
      capped: false,
    });
    expect(capMaxAmountToSwapLimit(5, 0)).toEqual({amount: 5, capped: false});
  });

  it('never ends above the swap maximum', () => {
    for (const [walletMax, swapMax] of [
      [0.004652316, 0.001],
      [10, 9.99999999],
      [1e-8, 1],
    ]) {
      expect(
        capMaxAmountToSwapLimit(walletMax, swapMax).amount,
      ).toBeLessThanOrEqual(swapMax);
      expect(capMaxAmountToSwapLimit(walletMax, swapMax).amount).toBe(
        Math.min(walletMax, swapMax),
      );
    }
  });
});

describe('nextPreselectRecheck', () => {
  it('arms for a wallet pre-selected on its stored balance', () => {
    expect(
      nextPreselectRecheck({
        type: 'preselectedOnStoredBalance',
        walletId: 'w1',
      }),
    ).toBe('w1');
  });

  it('disarms on any explicit From pick, even of the same wallet', () => {
    expect(nextPreselectRecheck({type: 'userPickedFrom'})).toBeUndefined();
  });

  it('disarms on a To pick', () => {
    expect(nextPreselectRecheck({type: 'userPickedTo'})).toBeUndefined();
  });
});

describe('getRefreshedPreselectedWalletSide', () => {
  it('puts a server-confirmed empty wallet on To', () => {
    expect(getRefreshedPreselectedWalletSide(0, true)).toBe('to');
  });

  it('leaves the wallet on From when the refresh failed on a stored 0', () => {
    expect(getRefreshedPreselectedWalletSide(0, false)).toBe('from');
  });

  it('puts a funded wallet on From either way', () => {
    expect(getRefreshedPreselectedWalletSide(5, true)).toBe('from');
    expect(getRefreshedPreselectedWalletSide(5, false)).toBe('from');
  });

  it('places nothing when no balance was ever loaded', () => {
    expect(getRefreshedPreselectedWalletSide(undefined, false)).toBe(undefined);
  });
});

describe('shouldMovePreselectedWalletToTo', () => {
  const untouched = {
    armedWalletId: 'w1' as string | undefined,
    fromWalletId: 'w1' as string | undefined,
    freshSatSpendable: 0 as number | undefined,
    freshBalanceConfirmed: true,
    hasToWallet: false,
    isToSelectionPending: false,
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

  it('keeps a stored 0 the server never confirmed (failed refresh)', () => {
    expect(
      shouldMovePreselectedWalletToTo({
        ...untouched,
        freshBalanceConfirmed: false,
      }),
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
      shouldMovePreselectedWalletToTo({...untouched, fromWalletId: 'w2'}),
    ).toBe(false);
  });

  it('does nothing after the user re-picked the same wallet as From', () => {
    const armed = nextPreselectRecheck({
      type: 'preselectedOnStoredBalance',
      walletId: 'w1',
    });
    expect(armed).toBe('w1');
    const afterRepick = nextPreselectRecheck({type: 'userPickedFrom'});
    expect(
      shouldMovePreselectedWalletToTo({
        ...untouched,
        armedWalletId: afterRepick,
        fromWalletId: 'w1',
      }),
    ).toBe(false);
  });

  it('does nothing when it was never armed', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, armedWalletId: undefined}),
    ).toBe(false);
  });

  it('does nothing once a To wallet is chosen', () => {
    expect(
      shouldMovePreselectedWalletToTo({...untouched, hasToWallet: true}),
    ).toBe(false);
  });

  it('does nothing while a To selection is still being applied', () => {
    expect(
      shouldMovePreselectedWalletToTo({
        ...untouched,
        isToSelectionPending: true,
      }),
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

describe('getSheetWalletLimit', () => {
  it('is no limit while the balance refresh runs', () => {
    expect(
      getSheetWalletLimit({
        maxWalletAmount: '0.2',
        pending: true,
        confirmed: true,
      }),
    ).toBeUndefined();
  });

  it('is the spendable once the refresh is done', () => {
    expect(
      getSheetWalletLimit({
        maxWalletAmount: '1,000.5',
        pending: false,
        confirmed: true,
      }),
    ).toBe(1000.5);
  });

  it('ignores a 0 the server never confirmed', () => {
    expect(
      getSheetWalletLimit({
        maxWalletAmount: '0',
        pending: false,
        confirmed: false,
      }),
    ).toBeUndefined();
    expect(
      getSheetWalletLimit({
        maxWalletAmount: '0',
        pending: false,
        confirmed: true,
      }),
    ).toBe(0);
  });
});

describe('getPercentPillAmount', () => {
  it('takes the share of the wallet amount when under the swap maximum', () => {
    expect(getPercentPillAmount(1, 10, 0.5)).toBe('0.50000000');
  });

  it('takes the share of the swap maximum when the wallet holds more', () => {
    expect(getPercentPillAmount(20, 10, 0.75)).toBe('7.50000000');
  });

  it('falls back to the swap maximum when the wallet amount is unknown', () => {
    expect(getPercentPillAmount(undefined, 10, 0.5)).toBe('5.00000000');
    expect(getPercentPillAmount(undefined, undefined, 0.5)).toBe('0.00000000');
  });

  it('takes the share of the wallet amount when the pair has no maximum', () => {
    expect(getPercentPillAmount(2, undefined, 0.75)).toBe('1.50000000');
  });

  it('uses the refreshed balance for 50% pressed during the refresh', () => {
    // While the refresh runs the stored 0.2 is no limit; the pill waits, then
    // works from the refreshed 1.0
    const stored = getSheetWalletLimit({
      maxWalletAmount: '0.2',
      pending: true,
      confirmed: true,
    });
    expect(stored).toBeUndefined();
    const fresh = getSheetWalletLimit({
      maxWalletAmount: '1.0',
      pending: false,
      confirmed: true,
    });
    expect(getPercentPillAmount(fresh, 10, 0.5)).toBe('0.50000000');
  });
});

describe('getMinPillAmount', () => {
  it('pads the minimum by 5%', () => {
    expect(getMinPillAmount(1, 10)).toBe(1.05);
    expect(getMinPillAmount(1, undefined)).toBe(1.05);
  });

  it('never goes over the swap maximum', () => {
    expect(getMinPillAmount(1, 1.02)).toBe(1.02);
    expect(getMinPillAmount(1, 1)).toBe(1);
  });

  it('ignores a missing or zero maximum', () => {
    expect(getMinPillAmount(2, 0)).toBe(2.1);
  });

  it('gives a plain 8-decimal amount, never a float artefact', () => {
    const v = getMinPillAmount(0.0001, undefined);
    expect(v).toBe(0.000105);
    expect(v.toFixed(8)).toBe('0.00010500');
    expect(getMinPillAmount(1e-7, undefined).toFixed(8)).toBe('0.00000010');
  });

  it('stays at or above the minimum when padded', () => {
    for (const min of [0.29, 0.0123, 7.77, 1234.5678, 0.00051]) {
      expect(getMinPillAmount(min, undefined)).toBeGreaterThanOrEqual(min);
    }
  });
});
