import {
  getChainFromMoonpaySwapChainId,
  getMoonpaySwapActionMismatch,
  getMoonpaySwapShownTxData,
  getMoonpaySwapSourceTokenFee,
  getEstimatedTimeStrFromSeconds,
  getMoonpaySwapChainId,
  getMoonpaySwapError,
  getMoonpaySwapErrorKind,
  getMoonpaySwapErrorMessage,
  getMoonpaySwapStatusWallet,
  getMoonpaySwapTokenAddress,
  isCoinSupportedByMoonpaySwap,
  isMoonpaySwapDepositFlow,
  isMoonpaySwapDepositTx,
  isMoonpaySwapEvmTx,
  MOONPAY_SWAP_NATIVE_TOKEN_ADDRESS,
  moonpaySwapGetStatusColor,
  moonpaySwapGetStatusDetails,
  moonpaySwapToUnitAmount,
  getMoonpaySwapReceiveFiat,
  getMoonpayApproveTxOutcome,
  moonpayAllowanceCovers,
  parseMoonpayAllowance,
  waitForMoonpayApproval,
  MoonpayApproveTxOutcome,
} from './moonpay-swap-utils';
import {MoonpaySwapStatus} from '../../../../store/swap-crypto/models/moonpay-swap.models';

describe('moonpay-swap-utils', () => {
  describe('isCoinSupportedByMoonpaySwap', () => {
    it('supports native coins on their own chain', () => {
      expect(isCoinSupportedByMoonpaySwap('btc', 'btc')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('SOL', 'SOL')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('pol', 'matic')).toBe(true);
    });

    it('supports ETH as the gas token of L2s', () => {
      expect(isCoinSupportedByMoonpaySwap('eth', 'base')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('eth', 'arb')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('eth', 'op')).toBe(true);
    });

    it('supports listed tokens and rejects the rest', () => {
      expect(isCoinSupportedByMoonpaySwap('usdc', 'base')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('foo', 'eth')).toBe(false);
      expect(isCoinSupportedByMoonpaySwap('trx', 'trx')).toBe(false);
    });

    it('matches by coin when no chain is given', () => {
      expect(isCoinSupportedByMoonpaySwap('btc', '')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('usdt', '')).toBe(true);
      expect(isCoinSupportedByMoonpaySwap('foo', '')).toBe(false);
    });
  });

  it('maps chains to swaps.xyz chain ids and back', () => {
    expect(getMoonpaySwapChainId('SOL')).toBe(1399811149);
    expect(getMoonpaySwapChainId('base')).toBe(8453);
    expect(getMoonpaySwapChainId('trx')).toBeUndefined();
    expect(getChainFromMoonpaySwapChainId(999000313)).toBe('btc');
    expect(getChainFromMoonpaySwapChainId(1)).toBe('eth');
    expect(getChainFromMoonpaySwapChainId(12345)).toBeUndefined();
  });

  it('uses the zero address for native tokens', () => {
    expect(getMoonpaySwapTokenAddress(undefined)).toBe(
      MOONPAY_SWAP_NATIVE_TOKEN_ADDRESS,
    );
    expect(getMoonpaySwapTokenAddress('0xabc')).toBe('0xabc');
  });

  it('uses the deposit flow for every non-EVM source', () => {
    expect(isMoonpaySwapDepositFlow('btc')).toBe(true);
    expect(isMoonpaySwapDepositFlow('sol')).toBe(true);
    expect(isMoonpaySwapDepositFlow('xrp')).toBe(true);
    expect(isMoonpaySwapDepositFlow('eth')).toBe(false);
    expect(isMoonpaySwapDepositFlow('base')).toBe(false);
  });

  it('tells contract calls from deposit transactions', () => {
    const evmTx = {to: '0xrouter', data: '0x1234', value: '0'};
    const depositTx = {
      to: 'HPwTt55NmJEmhzf92RiRfC5eWZVzeXBHva45qXPVyLti',
      value: '21411000',
      toExtra: null,
      chainId: 1399811149,
      chainKey: 'solana_mainnet',
    };
    expect(isMoonpaySwapEvmTx(evmTx)).toBe(true);
    expect(isMoonpaySwapDepositTx(evmTx)).toBe(false);
    expect(isMoonpaySwapEvmTx(depositTx)).toBe(false);
    expect(isMoonpaySwapDepositTx(depositTx)).toBe(true);
  });

  describe('getMoonpaySwapActionMismatch', () => {
    const SOL = MOONPAY_SWAP_NATIVE_TOKEN_ADDRESS;
    const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
    // From the Solana to Base swap run on 2026-11-02
    const solRequest = {
      amount: '53573342',
      srcChainId: 1399811149,
      srcToken: SOL,
      dstChainId: 8453,
      dstToken: BASE_USDC,
    };
    const solSource = {chain: 'sol', isNative: true, decimals: 9};
    const sol = {chainId: 1399811149, address: SOL, decimals: 9};
    const deposit = {
      amountIn: {...sol, amount: '53573342'},
      amountInMax: {...sol, amount: '53573342'},
      amountOut: {chainId: 8453, address: BASE_USDC, decimals: 6},
      tx: {
        to: '3eonEkA9xc7XFmrNMD1iEjo4tGUD1mMjZNXRkk2VF6Wk',
        value: '53573342',
        toExtra: null,
        chainId: 1399811149,
        chainKey: 'solana_mainnet',
      },
    } as any;

    const erc20Request = {
      amount: '1500000',
      srcChainId: 8453,
      srcToken: BASE_USDC,
      dstChainId: 8453,
      dstToken: SOL,
    };
    const erc20Source = {chain: 'base', isNative: false, decimals: 6};
    const usdc = {chainId: 8453, address: BASE_USDC, decimals: 6};
    const erc20 = {
      amountIn: {...usdc, amount: '1500000'},
      amountInMax: {...usdc, amount: '1500000'},
      amountOut: {chainId: 8453, address: SOL, decimals: 18},
      tx: {to: '0xrouter', data: '0x1234', value: '0', chainId: 8453},
    } as any;

    it('accepts an action built for the request', () => {
      expect(
        getMoonpaySwapActionMismatch(solRequest, deposit, solSource),
      ).toBeUndefined();
      expect(
        getMoonpaySwapActionMismatch(erc20Request, erc20, erc20Source),
      ).toBeUndefined();
      // Token addresses are compared without case
      expect(
        getMoonpaySwapActionMismatch(
          {...erc20Request, srcToken: BASE_USDC.toLowerCase()},
          erc20,
          erc20Source,
        ),
      ).toBeUndefined();
    });

    it('rejects a different amount', () => {
      expect(
        getMoonpaySwapActionMismatch(
          solRequest,
          {...deposit, amountIn: {...sol, amount: '60000000'}},
          solSource,
        ),
      ).toBe('amountIn');
      expect(
        getMoonpaySwapActionMismatch(
          erc20Request,
          {...erc20, amountInMax: {...usdc, amount: '2000000'}},
          erc20Source,
        ),
      ).toBe('amountInMax');
    });

    it('rejects decimals that differ from the wallet', () => {
      // The approval amount is formatted from these, so 18 decimals on a
      // 6-decimal token would approve far more than the swap
      expect(
        getMoonpaySwapActionMismatch(
          erc20Request,
          {...erc20, amountInMax: {...usdc, decimals: 5, amount: '1500000'}},
          erc20Source,
        ),
      ).toBe('amountInMax decimals');
    });

    it('rejects a route for other tokens or chains', () => {
      expect(
        getMoonpaySwapActionMismatch(
          erc20Request,
          {
            ...erc20,
            amountIn: {...usdc, address: '0xother', amount: '1500000'},
          },
          erc20Source,
        ),
      ).toBe('amountIn token');
      expect(
        getMoonpaySwapActionMismatch(
          erc20Request,
          {...erc20, amountOut: {...erc20.amountOut, chainId: 1}},
          erc20Source,
        ),
      ).toBe('amountOut token');
    });

    it('rejects a deposit for a different value or chain', () => {
      expect(
        getMoonpaySwapActionMismatch(
          solRequest,
          {...deposit, tx: {...deposit.tx, value: '60000000'}},
          solSource,
        ),
      ).toBe('value');
      expect(
        getMoonpaySwapActionMismatch(
          solRequest,
          {...deposit, tx: {...deposit.tx, chainId: 1}},
          solSource,
        ),
      ).toBe('chainId');
    });

    it('requires native value 0 on an ERC20 swap', () => {
      expect(
        getMoonpaySwapActionMismatch(
          erc20Request,
          {...erc20, tx: {...erc20.tx, value: '1000000000000000'}},
          erc20Source,
        ),
      ).toBe('value');
    });

    it('requires the native value of a native EVM swap to be the amount', () => {
      const ethRequest = {...erc20Request, srcToken: SOL, dstToken: BASE_USDC};
      const eth = {chainId: 8453, address: SOL, decimals: 18};
      const ethAction = {
        amountIn: {...eth, amount: '1500000'},
        amountInMax: {...eth, amount: '1500000'},
        amountOut: {...usdc},
        tx: {to: '0xrouter', data: '0x1234', value: '1500000', chainId: 8453},
      } as any;
      const ethSource = {chain: 'base', isNative: true, decimals: 18};
      expect(
        getMoonpaySwapActionMismatch(ethRequest, ethAction, ethSource),
      ).toBeUndefined();
      expect(
        getMoonpaySwapActionMismatch(
          ethRequest,
          {...ethAction, tx: {...ethAction.tx, value: '0'}},
          ethSource,
        ),
      ).toBe('value');
    });

    it('picks the transaction shape from the source chain', () => {
      // An EVM source without calldata would otherwise be sent as a plain transfer
      expect(
        getMoonpaySwapActionMismatch(
          erc20Request,
          {...erc20, tx: {to: '0xrouter', value: '0', chainId: 8453}},
          erc20Source,
        ),
      ).toBe('tx');
      expect(
        getMoonpaySwapActionMismatch(
          solRequest,
          {...deposit, tx: {...deposit.tx, data: '0x1234'}},
          solSource,
        ),
      ).toBe('tx');
    });

    it('rejects amounts it cannot read', () => {
      expect(
        getMoonpaySwapActionMismatch(
          solRequest,
          {...deposit, amountIn: {...sol, amount: '1.5'}},
          solSource,
        ),
      ).toBe('unreadable amounts');
    });
  });

  describe('getMoonpaySwapShownTxData', () => {
    const key = 'usdc-wallet|eth-wallet|5|moonpay';
    const quote = {
      totalExchangeFee: 0.07,
      totalExchangeFeeFiat: '$0.07',
      totalExchangeFeeCoin: 'usdc',
    };
    const pending = {checkoutKey: key, quote};

    it('shows the parked quote while the approval is pending', () => {
      expect(
        getMoonpaySwapShownTxData(undefined, pending, 'moonpay', key),
      ).toBe(quote);
    });

    it('drops the parked quote once the amount, wallets or offer change', () => {
      expect(
        getMoonpaySwapShownTxData(
          undefined,
          pending,
          'moonpay',
          'usdc-wallet|eth-wallet|6|moonpay',
        ),
      ).toBeUndefined();
      expect(
        getMoonpaySwapShownTxData(undefined, pending, 'changelly', key),
      ).toBeUndefined();
    });

    it('shows nothing when no approval is parked', () => {
      expect(
        getMoonpaySwapShownTxData(undefined, undefined, 'moonpay', key),
      ).toBeUndefined();
    });

    it('prefers the real txData once the proposal exists', () => {
      const txData = {minerFee: 21000, totalExchangeFee: 0.07};
      expect(getMoonpaySwapShownTxData(txData, pending, 'moonpay', key)).toBe(
        txData,
      );
    });
  });

  describe('getMoonpaySwapSourceTokenFee', () => {
    const usdc = {
      chainId: 8453,
      address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      decimals: 6,
    };
    const fees = {
      amountIn: {...usdc, amount: '5000000'},
      applicationFee: {...usdc, amount: '50000'},
      protocolFee: {
        ...usdc,
        address: usdc.address.toLowerCase(),
        amount: '20000',
      },
      bridgeFee: {
        chainId: 8453,
        address: '0x0000000000000000000000000000000000000000',
        decimals: 18,
        amount: '0',
      },
    } as any;

    it('adds up the fees charged in the source token', () => {
      expect(getMoonpaySwapSourceTokenFee(fees)).toBeCloseTo(0.07);
      expect(
        getMoonpaySwapSourceTokenFee({...fees, bridgeFee: undefined}),
      ).toBeCloseTo(0.07);
    });

    it('gives no total when a fee is charged in another token', () => {
      // Dropping it would understate the fee
      expect(
        getMoonpaySwapSourceTokenFee({
          ...fees,
          bridgeFee: {...fees.bridgeFee, amount: '1000000000000000'},
        }),
      ).toBeUndefined();
    });
  });

  it('converts base units to unit amounts', () => {
    expect(moonpaySwapToUnitAmount({amount: '142580', decimals: 8})).toBe(
      0.0014258,
    );
    expect(moonpaySwapToUnitAmount({amount: '1970330', decimals: 6})).toBe(
      1.97033,
    );
  });

  describe('getMoonpaySwapStatusWallet', () => {
    const wallet = (id: string, opts: {complete?: boolean} = {}) =>
      ({
        id,
        credentials: {walletId: id},
        isComplete: () => opts.complete ?? true,
      } as any);
    const keys = {
      key1: {backupComplete: true, wallets: [wallet('wallet-1')]},
      key2: {
        backupComplete: false,
        wallets: [wallet('wallet-2'), wallet('wallet-3', {complete: false})],
      },
      key3: {backupComplete: true},
    } as any;

    it('returns the wallet that created the swap', () => {
      expect(getMoonpaySwapStatusWallet(keys, 'wallet-1')?.id).toBe('wallet-1');
    });

    it('finds the wallet in a key that has no backup', () => {
      expect(getMoonpaySwapStatusWallet(keys, 'wallet-2')?.id).toBe('wallet-2');
    });

    it('never falls back to another wallet', () => {
      expect(getMoonpaySwapStatusWallet(keys, 'wallet-gone')).toBeUndefined();
      expect(getMoonpaySwapStatusWallet(keys, undefined)).toBeUndefined();
      expect(getMoonpaySwapStatusWallet(keys, '')).toBeUndefined();
    });

    it('skips a wallet that can not sign requests', () => {
      expect(getMoonpaySwapStatusWallet(keys, 'wallet-3')).toBeUndefined();
      expect(
        getMoonpaySwapStatusWallet(
          {key1: {wallets: [{id: 'wallet-4', isComplete: () => true}]}} as any,
          'wallet-4',
        ),
      ).toBeUndefined();
    });

    it('handles an empty key list', () => {
      expect(getMoonpaySwapStatusWallet({}, 'wallet-1')).toBeUndefined();
      expect(
        getMoonpaySwapStatusWallet(undefined as any, 'wallet-1'),
      ).toBeUndefined();
    });
  });

  describe('errors', () => {
    const tooLow = {
      error: {
        code: 'AMOUNT_TOO_LOW',
        message: 'The amount is below the minimum for this swap',
        details: {minAmount: 0.00002232},
      },
    };
    // What BWC rejects with for a 400 MOONPAY_SWAP_ERROR from BWS
    const bwcError = (messageData?: any, message = tooLow.error.message) => {
      const err: any = new Error(message);
      err.name = 'bwc.ErrorMOONPAY_SWAP_ERROR';
      err.messageData = messageData;
      return err;
    };

    it('reads the swap error BWC rejects with', () => {
      expect(
        getMoonpaySwapError(
          bwcError({code: 'AMOUNT_TOO_LOW', minAmount: 0.00002232}),
        ),
      ).toEqual(tooLow.error);
      expect(
        getMoonpaySwapError(
          bwcError({code: 'AMOUNT_TOO_HIGH', maxAmount: '12.5'}),
        ),
      ).toEqual({
        code: 'AMOUNT_TOO_HIGH',
        message: tooLow.error.message,
        details: {maxAmount: '12.5'},
      });
      expect(
        getMoonpaySwapError(bwcError({code: 'NO_AVAILABLE_ROUTE'})),
      ).toEqual({
        code: 'NO_AVAILABLE_ROUTE',
        message: tooLow.error.message,
        details: {},
      });
    });

    it('ignores any other error', () => {
      expect(
        getMoonpaySwapError(new Error('Failed to get Moonpay Swap quote')),
      ).toBeUndefined();
      const other: any = new Error('Not found');
      other.name = 'bwc.ErrorNOT_FOUND';
      other.messageData = {code: 'AMOUNT_TOO_LOW', minAmount: 1};
      expect(getMoonpaySwapError(other)).toBeUndefined();
      expect(getMoonpaySwapError({amountOut: {}})).toBeUndefined();
      expect(
        getMoonpaySwapError({success: false, error: tooLow.error}),
      ).toBeUndefined();
      expect(getMoonpaySwapError('MOONPAY_SWAP_ERROR')).toBeUndefined();
      expect(getMoonpaySwapError(undefined)).toBeUndefined();
    });

    it('falls back to the generic message when BWC drops the details', () => {
      const generic = {
        code: 'MOONPAY_SWAP_ERROR',
        message: 'Could not get crypto offer. Please try again later.',
      };
      // A BWC without MOONPAY_SWAP_ERROR in its error spec
      const plain = new Error(
        'MOONPAY_SWAP_ERROR: The amount is below the minimum for this swap',
      );
      expect(getMoonpaySwapError(plain)).toEqual(generic);
      expect(getMoonpaySwapError(bwcError(undefined))).toEqual(generic);
      expect(getMoonpaySwapError(bwcError({minAmount: 1}))).toEqual(generic);
      expect(getMoonpaySwapErrorMessage(generic, 'btc')).toBe(generic.message);
    });

    it('names the minimum when swaps.xyz gives one', () => {
      expect(getMoonpaySwapErrorMessage(tooLow.error, 'btc')).toBe(
        'The minimum amount for this swap is {{min}} {{coin}}.',
      );
    });

    it('falls back to the limits message without a minimum', () => {
      // The swaps.xyz wording stays in the logs, never on screen
      expect(
        getMoonpaySwapErrorMessage({...tooLow.error, details: {}}, 'btc'),
      ).toBe(
        "This amount is outside the partner's limits. Try a different amount.",
      );
    });

    it('maps unknown codes through the swap classifier, not the raw text', () => {
      expect(
        getMoonpaySwapErrorMessage({
          code: 'SOMETHING_NEW',
          message: 'Internal error XYZ-123',
        } as any),
      ).toBe('Could not get crypto offer. Please try again later.');
      expect(
        getMoonpaySwapErrorMessage({
          code: 'SOMETHING_NEW',
          message: 'Insufficient balance',
        } as any),
      ).toBe('Insufficient funds');
    });

    it('gives each code a recovery kind', () => {
      expect(getMoonpaySwapErrorKind(tooLow.error)).toBe('amountOutOfRange');
      expect(
        getMoonpaySwapErrorKind({code: 'NO_AVAILABLE_ROUTE', message: ''}),
      ).toBe('pairUnavailable');
      expect(
        getMoonpaySwapErrorKind({
          code: 'INSUFFICIENT_LIQUIDITY',
          message: 'Insufficient funds',
        } as any),
      ).toBe('unknown');
      expect(
        getMoonpaySwapErrorKind({
          code: 'SOMETHING_NEW',
          message: 'Insufficient balance',
        } as any),
      ).toBe('insufficientFunds');
    });

    it('shows a generic message for missing routes', () => {
      expect(
        getMoonpaySwapErrorMessage({
          code: 'NO_AVAILABLE_ROUTE',
          message: 'No route',
        }),
      ).toBe('Could not get crypto offer. Please try again later.');
    });
  });

  it('formats estimated time like THORSwap', () => {
    expect(getEstimatedTimeStrFromSeconds(25)).toBe('0h 0m 25s');
    expect(getEstimatedTimeStrFromSeconds(3725)).toBe('1h 2m 5s');
    expect(getEstimatedTimeStrFromSeconds(undefined)).toBeUndefined();
  });

  it('describes and colors each status', () => {
    expect(
      moonpaySwapGetStatusDetails(MoonpaySwapStatus.completed).statusTitle,
    ).toBe('Completed');
    expect(
      moonpaySwapGetStatusDetails(MoonpaySwapStatus.requiresRefund).statusTitle,
    ).toBe('Refunding');
    expect(moonpaySwapGetStatusDetails(undefined).statusTitle).toBeUndefined();
    expect(moonpaySwapGetStatusColor(MoonpaySwapStatus.success)).toBe(
      '#01d1a2',
    );
    expect(moonpaySwapGetStatusColor(MoonpaySwapStatus.failed)).toBe('#df5264');
    expect(moonpaySwapGetStatusColor(MoonpaySwapStatus.pending)).toBe(
      '#666677',
    );
  });
});

describe('parseMoonpayAllowance', () => {
  it('reads integers and digit strings', () => {
    expect(parseMoonpayAllowance(0)).toBe(BigInt(0));
    expect(parseMoonpayAllowance(1922082704)).toBe(BigInt(1922082704));
    expect(parseMoonpayAllowance('5000000000000000123')).toBe(
      BigInt('5000000000000000123'),
    );
    expect(
      parseMoonpayAllowance(1.157920892373162e77)! > BigInt(10) ** BigInt(76),
    ).toBe(true);
  });

  it('rejects anything that is not an allowance', () => {
    expect(parseMoonpayAllowance(undefined)).toBeUndefined();
    expect(parseMoonpayAllowance(null)).toBeUndefined();
    expect(parseMoonpayAllowance({})).toBeUndefined();
    expect(parseMoonpayAllowance(-1)).toBeUndefined();
    expect(parseMoonpayAllowance(NaN)).toBeUndefined();
    expect(parseMoonpayAllowance('0x10')).toBeUndefined();
  });
});

describe('getMoonpayApproveTxOutcome', () => {
  it('reads a reverted approve', () => {
    expect(getMoonpayApproveTxOutcome({receipt_status: '0'})).toBe('reverted');
    expect(getMoonpayApproveTxOutcome({receipt_status: 0})).toBe('reverted');
  });

  it('reads a successful approve', () => {
    expect(getMoonpayApproveTxOutcome({receipt_status: '1'})).toBe(
      'confirmed',
    );
    expect(getMoonpayApproveTxOutcome({receipt_status: 1})).toBe('confirmed');
  });

  it('treats a missing or odd status as not known yet', () => {
    expect(getMoonpayApproveTxOutcome(undefined)).toBe('unknown');
    expect(getMoonpayApproveTxOutcome(null)).toBe('unknown');
    expect(getMoonpayApproveTxOutcome('0')).toBe('unknown');
    expect(getMoonpayApproveTxOutcome({})).toBe('unknown');
    expect(getMoonpayApproveTxOutcome({receipt_status: null})).toBe('unknown');
    expect(getMoonpayApproveTxOutcome({receipt_status: ''})).toBe('unknown');
  });
});

describe('waitForMoonpayApproval', () => {
  // A fake clock: sleeping and each read move time forward, nothing waits
  const setup = ({
    allowances = [] as bigint[],
    outcomes = [] as MoonpayApproveTxOutcome[],
    readMs = 0,
    lookupMs = 0,
    staleAfterReads = Infinity,
  } = {}) => {
    let clock = 0;
    let reads = 0;
    let lookups = 0;
    const sleeps: number[] = [];
    const run = (amountRequired = BigInt(100)) =>
      waitForMoonpayApproval({
        readAllowance: async () => {
          clock += readMs;
          const value =
            allowances[Math.min(reads, allowances.length - 1)] ?? BigInt(0);
          reads++;
          return value;
        },
        lookupTx: async () => {
          clock += lookupMs;
          const outcome =
            outcomes[Math.min(lookups, outcomes.length - 1)] ?? 'unknown';
          lookups++;
          return outcome;
        },
        amountRequired,
        isStale: () => reads >= staleAfterReads,
        sleep: async (ms: number) => {
          sleeps.push(ms);
          clock += ms;
        },
        now: () => clock,
      });
    return {
      run,
      reads: () => reads,
      lookups: () => lookups,
      sleeps,
      clock: () => clock,
    };
  };

  it('returns approved as soon as the allowance covers the swap', async () => {
    const t = setup({allowances: [BigInt(0), BigInt(0), BigInt(100)]});
    expect(await t.run()).toBe('approved');
    expect(t.reads()).toBe(3);
    expect(t.sleeps).toEqual([5000, 5000]);
  });

  it('looks the tx up every third round, after the allowance read', async () => {
    const t = setup({allowances: [BigInt(0)], outcomes: ['unknown']});
    expect(await t.run()).toBe('pending');
    // 36 rounds fit in 3 minutes at 5s apart: lookups on rounds 3, 6 ... 36
    expect(t.reads()).toBe(36);
    expect(t.lookups()).toBe(12);
  });

  it('lets a covering allowance win over a reverted lookup', async () => {
    const t = setup({
      allowances: [BigInt(0), BigInt(0), BigInt(100)],
      outcomes: ['reverted'],
    });
    expect(await t.run()).toBe('approved');
    expect(t.lookups()).toBe(0);
  });

  it('stops on a reverted approve once the allowance is read again', async () => {
    const t = setup({allowances: [BigInt(0)], outcomes: ['reverted']});
    expect(await t.run()).toBe('reverted');
    // three rounds, then one more read after the revert is seen
    expect(t.reads()).toBe(4);
    expect(t.lookups()).toBe(1);
  });

  it('proceeds when the allowance rose while the revert was looked up', async () => {
    const t = setup({
      allowances: [BigInt(0), BigInt(0), BigInt(0), BigInt(100)],
      outcomes: ['reverted'],
    });
    expect(await t.run()).toBe('approved');
  });

  it('reports a confirmed approve whose allowance never showed', async () => {
    const t = setup({
      allowances: [BigInt(0)],
      outcomes: ['unknown', 'confirmed', 'unknown'],
    });
    expect(await t.run()).toBe('confirmed');
  });

  it('keeps to the deadline when reads and lookups are slow', async () => {
    const t = setup({
      allowances: [BigInt(0)],
      outcomes: ['unknown'],
      readMs: 8000,
      lookupMs: 8000,
    });
    expect(await t.run()).toBe('pending');
    // The last round may start just before the deadline and run its reads
    expect(t.clock()).toBeLessThan(180000 + 8000 + 8000);
    expect(t.reads()).toBeLessThan(36);
  });

  it('does not sleep past the deadline before giving up', async () => {
    const t = setup({allowances: [BigInt(0)]});
    await t.run();
    expect(t.clock()).toBeLessThanOrEqual(180000);
  });

  it('returns stale when the checkout changes mid-wait', async () => {
    const t = setup({allowances: [BigInt(100)], staleAfterReads: 1});
    expect(await t.run()).toBe('stale');
  });
});

describe('moonpayAllowanceCovers', () => {
  it('compares small amounts exactly', () => {
    expect(moonpayAllowanceCovers(BigInt(5000000), BigInt(5000000))).toBe(true);
    expect(moonpayAllowanceCovers(BigInt(4999999), BigInt(5000000))).toBe(
      false,
    );
    expect(moonpayAllowanceCovers(BigInt(0), BigInt(1))).toBe(false);
  });

  it('treats an exact approval that BWS rounded as covering its own amount', () => {
    const required = BigInt('5000000000000000123');
    const fromBws = parseMoonpayAllowance(Number(required))!;
    expect(fromBws).not.toBe(required);
    expect(moonpayAllowanceCovers(fromBws, required)).toBe(true);
  });

  it('still catches a real shortfall on 18-decimal amounts', () => {
    const required = BigInt('5000000000000000000');
    const fromBws = parseMoonpayAllowance(
      Number(BigInt('4990000000000000000')),
    )!;
    expect(moonpayAllowanceCovers(fromBws, required)).toBe(false);
    expect(moonpayAllowanceCovers(BigInt(0), required)).toBe(false);
  });

  it('treats an unlimited approval as covering', () => {
    const fromBws = parseMoonpayAllowance(1.157920892373162e77)!;
    expect(moonpayAllowanceCovers(fromBws, BigInt('5000000000000000000'))).toBe(
      true,
    );
  });
});

describe('getMoonpaySwapReceiveFiat', () => {
  const quote = (usdIn: unknown, usdOut: unknown) =>
    ({
      amountIn: {usdAmount: usdIn},
      amountOut: {usdAmount: usdOut},
    } as any);

  it('prices the receive side from the From value and MoonPay USD ratio', () => {
    // From shows $100.00 on a stale BTC rate; MoonPay values the send at
    // $96.00 and the receive at $95.04: the receive keeps 99% of the From value
    expect(getMoonpaySwapReceiveFiat(100, quote(96, 95.04))).toBeCloseTo(
      99,
      10,
    );
  });

  it('never shows more than the From value', () => {
    expect(getMoonpaySwapReceiveFiat(250, quote(260, 257.4))!).toBeLessThan(
      250,
    );
  });

  it('returns undefined when MoonPay values the payout above the send', () => {
    expect(getMoonpaySwapReceiveFiat(100, quote(50, 50.01))).toBeUndefined();
  });

  it('keeps the full From value when MoonPay values both sides the same', () => {
    expect(getMoonpaySwapReceiveFiat(100, quote(50, 50))).toBe(100);
  });

  it('keeps working outside USD, since only the ratio is used', () => {
    expect(getMoonpaySwapReceiveFiat(90, quote(100, 98))).toBeCloseTo(88.2, 10);
  });

  it('accepts numeric strings', () => {
    expect(getMoonpaySwapReceiveFiat(100, quote('50', '49'))).toBeCloseTo(
      98,
      10,
    );
  });

  it.each([
    ['missing in', quote(undefined, 10)],
    ['missing out', quote(10, undefined)],
    ['null out', quote(10, null)],
    ['zero in', quote(0, 10)],
    ['zero out', quote(10, 0)],
    ['negative', quote(-1, 10)],
    ['empty string', quote('', 10)],
    ['not a number', quote('abc', 10)],
    ['no amounts', {} as any],
  ])('returns undefined when the USD values are unusable (%s)', (_, data) => {
    expect(getMoonpaySwapReceiveFiat(100, data)).toBeUndefined();
  });

  it('returns undefined when there is no From value to scale', () => {
    expect(getMoonpaySwapReceiveFiat(0, quote(10, 9))).toBeUndefined();
    expect(getMoonpaySwapReceiveFiat(NaN, quote(10, 9))).toBeUndefined();
  });
});
