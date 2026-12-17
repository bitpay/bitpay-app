jest.mock('../../../../managers/LogManager', () => ({
  logManager: {
    debug: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    log: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock('ethers', () => {
  // test/setup.js stubs BigNumber as a spy; this test needs the real numeric parsing
  const {BigNumber, constants, utils} = jest.requireActual('ethers');

  return {BigNumber, constants, ethers: {BigNumber, constants, utils}, utils};
});

jest.mock('../../../../managers/TokenManager', () => ({
  tokenManager: {getTokenOptions: () => ({tokenOptionsByAddress: {}})},
}));

const mockStartTSSSigning = jest.fn();
jest.mock('../tss-send/tss-send', () => ({
  ...jest.requireActual('../tss-send/tss-send'),
  startTSSSigning: (...args: any[]) => mockStartTSSSigning(...args),
}));

jest.mock('../status/status', () => ({
  ...jest.requireActual('../status/status'),
  startUpdateWalletStatus: jest.fn(() => ({type: 'TEST/UPDATE_WALLET_STATUS'})),
}));

import configureTestStore from '@test/store';
import {processSwapRequest} from '../../../../utils/helper-methods';
import {
  buildTransactionProposal,
  createTxProposal,
  handleCreateTxProposalError,
  handleSendError,
  HARDWARE_WALLET_SIGNING_UNSUPPORTED,
  publishAndSign,
  sendCrypto,
  signTx,
  startSendPayment,
  verifyIdentity,
} from './send';
import * as Root from '../../../../Root';
import * as PayPro from '../paypro/paypro';
import {ethers} from 'ethers';
import {abiERC20} from '../../../../navigation/wallet-connect/constants/abis/abi-erc20';
import {Request} from '@bitpay-labs/bitcore-wallet-client/ts_build/src/lib/request';
import {Wallet} from '../../wallet.models';
import * as Sentry from '@sentry/react-native';

const ACCOUNT_A = '0x1111111111111111111111111111111111111111';
const ACCOUNT_B = '0x2222222222222222222222222222222222222222';
const ONE_ETH_WEI = '1000000000000000000';

const dispatch = (action: any): any =>
  typeof action === 'function' ? action(dispatch, () => ({} as any)) : action;

const buildRequest = (swapAmount?: string) =>
  ({
    params: {
      chainId: 'eip155:1',
      request: {
        method: 'eth_sendTransaction',
        params: [
          {
            data: '0x',
            from: ACCOUNT_A,
            gasLimit: '0x5208',
            gasPrice: '0x1',
            to: ACCOUNT_B,
            value: '0xde0b6b3a7640000',
          },
        ],
      },
    },
    swapAmount,
    swapFromChain: 'eth',
    swapFromCurrencyAbbreviation: 'eth',
  } as any);

const buildProposal = (swapAmount?: string) =>
  dispatch(
    buildTransactionProposal({
      chain: 'eth',
      context: 'walletConnect',
      currency: 'eth',
      request: buildRequest(swapAmount),
      toAddress: ACCOUNT_B,
    } as any),
  );

describe('a transaction requested over walletConnect', () => {
  const walletState = () =>
    ({
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      RATE: {rates: {}},
      WALLET: {
        customTokenOptionsByAddress: {},
        keys: {
          'key-1': {
            wallets: [
              {
                chain: 'eth',
                currencyAbbreviation: 'eth',
                network: 'livenet',
                receiveAddress: ACCOUNT_A,
              },
            ],
          },
        },
      },
    } as any);

  const walletDispatch = (action: any): any =>
    typeof action === 'function' ? action(walletDispatch, walletState) : action;

  it('proposes the amount the dapp asked for, not zero', async () => {
    const event = {
      id: 1,
      params: {
        chainId: 'eip155:1',
        request: {
          method: 'eth_sendTransaction',
          params: [
            {
              data: '0x',
              from: ACCOUNT_A,
              gasLimit: '0x5208',
              gasPrice: '0x1',
              to: ACCOUNT_B,
              value: '0xde0b6b3a7640000',
            },
          ],
        },
      },
      topic: 'topic-1',
    } as any;

    const summary = await walletDispatch(processSwapRequest(event));
    const txp: any = await dispatch(
      buildTransactionProposal({
        chain: 'eth',
        context: 'walletConnect',
        currency: 'eth',
        request: {...event, ...summary},
        toAddress: ACCOUNT_B,
      } as any),
    );

    expect(txp.amount).toBe(Number(ONE_ETH_WEI));
  });

  it.each(['approve', 'approveAndCall'])(
    'preserves an unlimited %s summary and the original transaction proposal',
    async functionName => {
      const spender = '0x3333333333333333333333333333333333333333';
      const maxAllowance = ethers.BigNumber.from(
        '0x' + 'f'.repeat(64),
      ).toString();
      const args = [spender, maxAllowance];
      if (functionName === 'approveAndCall') {
        args.push('0x1234');
      }
      const data = new ethers.utils.Interface(abiERC20).encodeFunctionData(
        functionName,
        args,
      );
      const event = {...buildRequest(), id: 1, topic: 'topic-1'};
      event.params.request.params[0].data = data;

      const summary = await walletDispatch(processSwapRequest(event));
      const request = {...event, ...summary};
      const txp: any = await dispatch(
        buildTransactionProposal({
          chain: 'eth',
          context: 'walletConnect',
          currency: 'eth',
          request,
          toAddress: ACCOUNT_B,
        } as any),
      );

      expect(request.tokenApproval).toEqual({
        functionName,
        spender,
        amount: maxAllowance,
        isUnlimited: true,
      });
      expect(summary.swapAmount).toBe(ONE_ETH_WEI);
      expect(txp.amount).toBe(Number(ONE_ETH_WEI));
      expect(txp.outputs).toEqual([
        expect.objectContaining({
          toAddress: ACCOUNT_B,
          amount: Number(ONE_ETH_WEI),
          data,
        }),
      ]);
    },
  );
});

describe('buildTransactionProposal for walletConnect', () => {
  it('carries the request amount into the proposal', async () => {
    const txp: any = await buildProposal(ONE_ETH_WEI);

    expect(txp.amount).toBe(Number(ONE_ETH_WEI));
    expect(txp.outputs[0].amount).toBe(Number(ONE_ETH_WEI));
  });

  it('builds a zero amount proposal when the request carries none', async () => {
    const txp: any = await buildProposal(undefined);

    expect(txp.amount).toBe(0);
    expect(txp.outputs[0].amount).toBe(0);
  });
});

const makeTssBchWallet = (overrides: any = {}) =>
  ({
    tssKeyId: 'tss-key-1',
    credentials: {chain: 'bch'},
    createTxProposal: jest.fn((txp: any, cb: any) => cb(null, txp)),
    ...overrides,
  } as any);

describe('createTxProposal', () => {
  it('forces signingMethod ecdsa for a TSS BCH wallet', async () => {
    const store = configureTestStore({});
    const wallet = makeTssBchWallet();

    await store.dispatch(createTxProposal(wallet, {amount: 1}) as any);

    expect(wallet.createTxProposal.mock.calls[0][0]).toEqual({
      amount: 1,
      signingMethod: 'ecdsa',
    });
  });

  it('leaves signingMethod untouched for a non-TSS BCH wallet', async () => {
    const store = configureTestStore({});
    const wallet = makeTssBchWallet({tssKeyId: undefined});

    await store.dispatch(createTxProposal(wallet, {amount: 1}) as any);

    expect(wallet.createTxProposal.mock.calls[0][0]).toEqual({amount: 1});
  });

  it('leaves signingMethod untouched for a TSS wallet on another chain', async () => {
    const store = configureTestStore({});
    const wallet = makeTssBchWallet({credentials: {chain: 'btc'}});

    await store.dispatch(createTxProposal(wallet, {amount: 1}) as any);

    expect(wallet.createTxProposal.mock.calls[0][0]).toEqual({amount: 1});
  });
});

describe('a proposal whose creation could not be verified', () => {
  const verificationError = Object.assign(
    new Error('Server response could not be verified.'),
    {name: 'bwc.ErrorSERVER_COMPROMISED'},
  );
  const txp = {
    chain: 'eth',
    dryRun: true,
    outputs: [{toAddress: ACCOUNT_B, amount: ONE_ETH_WEI}],
    fee: 21000,
  } as any;
  const makeFailingWallet = (err: Error) =>
    makeTssBchWallet({
      tssKeyId: undefined,
      chain: 'eth',
      currencyAbbreviation: 'usdc',
      createTxProposal: jest.fn((_txp: any, cb: any) => cb(err)),
    });
  const sentryCall = () => (Sentry.captureException as jest.Mock).mock.calls[0];

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('reports what was sent with the wallet coin, without addresses', async () => {
    const store = configureTestStore({});

    await expect(
      store.dispatch(
        createTxProposal(makeFailingWallet(verificationError), txp) as any,
      ),
    ).rejects.toMatchObject({err: verificationError});

    expect(sentryCall()).toEqual([
      verificationError,
      {
        level: 'error',
        fingerprint: ['proposal-creation-verification-failed'],
        tags: {chain: 'eth', coin: 'usdc'},
        extra: {
          dryRun: true,
          outputAmounts: [ONE_ETH_WEI],
          fee: 21000,
          feePerKb: undefined,
          gasPrice: undefined,
          inputs: undefined,
          payPro: false,
        },
      },
    ]);
    expect(JSON.stringify(sentryCall())).not.toContain(ACCOUNT_B);
  });

  it('reports the proposal created at swipe as not a dry run', async () => {
    const store = configureTestStore({});

    await expect(
      store.dispatch(
        startSendPayment({
          txp,
          key: {id: 'key-1'} as any,
          wallet: makeFailingWallet(verificationError),
        }) as any,
      ),
    ).rejects.toBe(verificationError);

    expect(sentryCall()[1].extra.dryRun).toBe(false);
  });

  it('still reports when the proposal cannot be written to the log', async () => {
    const store = configureTestStore({});

    await expect(
      store.dispatch(
        createTxProposal(makeFailingWallet(verificationError), {
          ...txp,
          fee: BigInt(21000),
        }) as any,
      ),
    ).rejects.toMatchObject({err: verificationError});

    expect(sentryCall()[1].extra.fee).toBe(BigInt(21000));
  });

  it('does not report other creation errors', async () => {
    const store = configureTestStore({});

    await expect(
      store.dispatch(
        createTxProposal(makeFailingWallet(new Error('boom')), txp) as any,
      ),
    ).rejects.toMatchObject({err: expect.any(Error)});

    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});

describe('hardware wallet keys', () => {
  const ledgerKey = {
    id: 'readonly/ledger',
    isReadOnly: true,
    hardwareSource: 'ledger',
  } as any;
  const makeHardwareWallet = () =>
    ({
      id: 'ledger-wallet',
      isHardwareWallet: true,
      credentials: {chain: 'btc', coin: 'btc', network: 'livenet'},
      createTxProposal: jest.fn(),
      publishTxProposal: jest.fn(),
    } as any);

  it('rejects startSendPayment before creating a proposal', async () => {
    const store = configureTestStore({});
    const wallet = makeHardwareWallet();

    await expect(
      store.dispatch(
        startSendPayment({txp: {amount: 1}, key: ledgerKey, wallet}) as any,
      ),
    ).rejects.toThrow(HARDWARE_WALLET_SIGNING_UNSUPPORTED);
    expect(wallet.createTxProposal).not.toHaveBeenCalled();
  });

  it('rejects publishAndSign before publishing', async () => {
    const store = configureTestStore({});
    const wallet = makeHardwareWallet();

    await expect(
      store.dispatch(
        publishAndSign({
          txp: {id: 'txp1'} as any,
          key: ledgerKey,
          wallet,
        }) as any,
      ),
    ).rejects.toThrow(HARDWARE_WALLET_SIGNING_UNSUPPORTED);
    expect(wallet.publishTxProposal).not.toHaveBeenCalled();
  });
});

describe('publishAndSign with a TSS key', () => {
  it('reports TSS progress complete without broadcasting again when the proposal is already broadcasted', async () => {
    const broadcasted = {id: 'txp1', status: 'broadcasted', txid: 'tx1'};
    mockStartTSSSigning.mockReturnValue(() => Promise.resolve(broadcasted));
    const store = configureTestStore({});
    const wallet = {
      id: 'tss-wallet',
      tssKeyId: 'tss-key',
      chain: 'btc',
      credentials: {chain: 'btc', coin: 'btc', network: 'livenet'},
      broadcastTxProposal: jest.fn(),
    } as any;
    const key = {id: 'tss-key', wallets: [wallet]} as any;
    const onStatusChange = jest.fn();

    const result = await store.dispatch(
      publishAndSign({
        txp: {id: 'txp1', status: 'pending', chain: 'btc'} as any,
        key,
        wallet,
        tssCallbacks: {onStatusChange} as any,
      }) as any,
    );

    expect(result).toBe(broadcasted);
    expect(onStatusChange).toHaveBeenCalledWith('complete');
    expect(wallet.broadcastTxProposal).not.toHaveBeenCalled();
  });
});

const SOL_RECIPIENT = '2or9p8ZY6yWi3pd28Qg2oiNEDycbKSm73NkGDtwF1LcT';
const SOLANA_PAY_MEMO =
  'v43SXMgaP9xHQawB5AGy4VZDQaYmoFYYCsJs7SzxgcEDAyrSRrx3BBNBTJFH';

const buildSolProposal = (extra: any = {}) =>
  dispatch(
    buildTransactionProposal({
      chain: 'sol',
      currency: 'sol',
      amount: 66896000,
      toAddress: SOL_RECIPIENT,
      ...extra,
    } as any),
  );

describe('buildTransactionProposal for a native SOL send', () => {
  it('carries the Solana Pay memo into the proposal', async () => {
    const txp: any = await buildSolProposal({
      solanaPayOpts: {memo: SOLANA_PAY_MEMO},
    });

    expect(txp.memo).toBe(SOLANA_PAY_MEMO);
  });

  it('keeps a memo set on the transaction over the Solana Pay one', async () => {
    const txp: any = await buildSolProposal({
      memo: 'from-the-transaction',
      solanaPayOpts: {memo: SOLANA_PAY_MEMO},
    });

    expect(txp.memo).toBe('from-the-transaction');
  });

  it('adds no memo to a plain send', async () => {
    const txp: any = await buildSolProposal();

    expect(txp.memo).toBeUndefined();
  });
});

describe('signTx', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('pushes the signatures through the PayPro failure report', async () => {
    const pushReportingFailure = jest
      .spyOn(PayPro, 'pushSignaturesReportingPayProFailure')
      .mockResolvedValue({id: 'signed'} as any);
    const wallet: any = {getRootPath: () => "m/44'/60'/0'"};
    const key: any = {methods: {sign: jest.fn().mockResolvedValue(['sig'])}};
    const txp = {id: 'txp-1', payProUrl: 'https://bitpay.com/i/abc'};

    await expect(signTx(wallet, key, txp)).resolves.toEqual({id: 'signed'});
    expect(pushReportingFailure).toHaveBeenCalledWith(wallet, txp, ['sig']);
  });

  it('rejects with the error the push returns', async () => {
    const pushError = new Error('Server response could not be verified.');
    jest
      .spyOn(PayPro, 'pushSignaturesReportingPayProFailure')
      .mockRejectedValue(pushError);
    const wallet: any = {getRootPath: () => "m/44'/60'/0'"};
    const key: any = {methods: {sign: jest.fn().mockResolvedValue(['sig'])}};

    await expect(signTx(wallet, key, {id: 'txp-1'})).rejects.toBe(pushError);
  });
});

const buildPayProProposal = (chain: string, currency: string) =>
  dispatch(
    buildTransactionProposal({
      chain,
      currency,
      context: 'paypro',
      payProUrl: 'https://bitpay.com/i/invoice-1',
      payProDetails: {
        instructions: [{toAddress: ACCOUNT_B, amount: 0, data: '0x'}],
      },
    } as any),
  );

describe('buildTransactionProposal for a PayPro payment', () => {
  it('adds a gas limit buffer on an EVM chain', async () => {
    const txp: any = await buildPayProProposal('eth', 'usdt');

    expect(txp.gasLimitBuffer).toBe(10);
  });

  it('adds no gas limit buffer on a UTXO chain', async () => {
    const txp: any = await buildPayProProposal('btc', 'btc');

    expect(txp.gasLimitBuffer).toBeUndefined();
  });
});

describe('sendCrypto', () => {
  const getState = () =>
    ({
      WALLET: {
        keys: {
          'key-1': {
            backupComplete: true,
            wallets: [
              {
                hideWallet: false,
                hideWalletByAccount: false,
                isComplete: () => true,
                pendingTssSession: false,
                balance: {sat: 1},
              },
            ],
          },
        },
      },
    } as any);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens the global Send To screen when no asset is preselected', () => {
    const navigateSpy = jest
      .spyOn(Root.navigationRef, 'navigate')
      .mockImplementation(() => undefined);

    sendCrypto('HomeRoot')(jest.fn(), getState, undefined);

    expect(navigateSpy).toHaveBeenCalledWith('GlobalSendTo');
  });

  it('keeps the wallet selector when an asset is preselected', () => {
    const navigateSpy = jest
      .spyOn(Root.navigationRef, 'navigate')
      .mockImplementation(() => undefined);
    const assetContext = {currencyAbbreviation: 'btc', chain: 'btc'};

    sendCrypto('ExchangeRate', assetContext)(jest.fn(), getState, undefined);

    expect(navigateSpy).toHaveBeenCalledWith('GlobalSelect', {
      context: 'send',
      assetContext,
    });
  });
});

describe('verifyIdentity', () => {
  it.each([
    [true, 'resolves'],
    [false, 'rejects'],
  ])('with PIN lock, a %s check %s', async (checked, outcome) => {
    const store = configureTestStore({
      APP: {pinLockActive: true, biometricLockActive: false},
    });

    const verification = store.dispatch(verifyIdentity());
    store.getState().APP.pinModalConfig?.onClose?.(checked);

    if (outcome === 'resolves') {
      await expect(verification).resolves.toBeUndefined();
    } else {
      await expect(verification).rejects.toThrow();
    }
  });

  it('rejects without a prompt when no app lock is set', async () => {
    const store = configureTestStore({
      APP: {pinLockActive: false, biometricLockActive: false},
    });

    await expect(store.dispatch(verifyIdentity())).rejects.toThrow();
    expect(store.getState().APP.pinModalConfig).toBeUndefined();
  });

  it('does not replace an active app lock prompt', async () => {
    const pinModalConfig = {type: 'check' as const};
    const store = configureTestStore({
      APP: {pinLockActive: true, showPinModal: true, pinModalConfig},
    });

    await expect(store.dispatch(verifyIdentity())).rejects.toThrow();

    expect(store.getState().APP.pinModalConfig).toBe(pinModalConfig);
  });
});

describe('handleCreateTxProposalError', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(['sol', 'base', 'arb', 'op'])(
    'formats the required network fee on %s',
    async chain => {
      const code = `INSUFFICIENT_${chain.toUpperCase()}_FEE`;
      const err = Request._parseError({
        code,
        message: 'Not enough funds in the linked wallet. RequiredFee: 5000',
        messageData: {requiredFee: 5000},
      });
      const translate = jest.spyOn(jest.requireMock('i18next'), 't');
      const wallet = {
        chain,
        currencyAbbreviation: 'usdc',
        keyId: 'key-1',
        credentials: {
          token: {name: 'USDC', symbol: 'USDC', address: SOL_RECIPIENT},
          walletId: 'usdc-wallet',
        },
      } as Wallet;
      const linkedWallet = {
        chain,
        currencyAbbreviation: chain === 'sol' ? 'sol' : 'eth',
        tokens: ['usdc-wallet'],
        balance: {satSpendable: 0},
      };
      const store = configureTestStore({
        WALLET: {keys: {'key-1': {wallets: [linkedWallet]}}},
      });
      const notification = await store.dispatch(
        handleCreateTxProposalError({
          err,
          tx: {wallet, amount: 200, recipient: {address: SOL_RECIPIENT}},
          txp: {},
          getState: store.getState,
        }),
      );

      expect(err.name).toBe(`bwc.Error${code}`);
      expect(notification.code).toBe(code);
      expect(translate).toHaveBeenCalledWith(
        notification.message,
        expect.objectContaining({
          formatRequiredAmount:
            chain === 'sol' ? '0.000005 SOL' : '0.000000000000005 ETH',
        }),
      );
    },
  );
});

describe('handleSendError', () => {
  it('shows the translated message for a known error code', () => {
    const store = configureTestStore({});

    store.dispatch(handleSendError({error: new Error('TX_NONCE_CONFLICT')}));

    expect(store.getState().APP.bottomNotificationModalConfig?.message).toBe(
      'Unsigned TX proposal(s) with lower or conflicting nonces exist. Please sign or reject them first.',
    );
  });
});
