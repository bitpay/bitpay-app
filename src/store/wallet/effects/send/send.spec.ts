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
  createPayProTxProposal,
  createTxProposal,
  HARDWARE_WALLET_SIGNING_UNSUPPORTED,
  publishAndSign,
  sendCrypto,
  startSendPayment,
  verifyIdentity,
} from './send';
import * as Root from '../../../../Root';
import * as PayPro from '../paypro/paypro';
import * as Address from '../address/address';
import {ethers} from 'ethers';
import {abiERC20} from '../../../../navigation/wallet-connect/constants/abis/abi-erc20';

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

describe('createPayProTxProposal', () => {
  const PAYMENT_URL = 'https://bitpay.com/i/TestInvoice';
  const stop = new Error('stop after GetPayProDetails');
  let getPayProDetails: jest.SpyInstance;
  let createWalletAddress: jest.SpyInstance;

  beforeEach(() => {
    getPayProDetails = jest
      .spyOn(PayPro, 'GetPayProDetails')
      .mockImplementation(() => () => Promise.reject(stop));
    createWalletAddress = jest
      .spyOn(Address, 'createWalletAddress')
      .mockImplementation(() => async () => ACCOUNT_A);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const requestInstructions = async (wallet: any) => {
    await expect(
      dispatch(await createPayProTxProposal({wallet, paymentUrl: PAYMENT_URL})),
    ).rejects.toBe(stop);
    expect(getPayProDetails).toHaveBeenCalledTimes(1);
    return getPayProDetails.mock.calls[0][0];
  };

  it('asks BitPay with the wallet address for an ERC-20 payment', async () => {
    const wallet = {chain: 'eth', currencyAbbreviation: 'usdc'};

    const params = await requestInstructions(wallet);

    expect(createWalletAddress).toHaveBeenCalledWith({
      wallet,
      newAddress: false,
    });
    expect(params).toEqual({
      paymentUrl: PAYMENT_URL,
      coin: 'usdc',
      chain: 'eth',
      payload: {address: ACCOUNT_A},
    });
  });

  it.each([
    ['a native coin', 'eth', 'eth'],
    ['a non-EVM token', 'sol', 'usdc'],
  ])(
    'asks BitPay without an address for %s payment',
    async (_, chain, coin) => {
      const params = await requestInstructions({
        chain,
        currencyAbbreviation: coin,
      });

      expect(createWalletAddress).not.toHaveBeenCalled();
      expect(params.payload).toBeUndefined();
    },
  );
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
