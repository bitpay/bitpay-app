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

jest.mock('../../../moralis/moralis.effects', () => ({
  ...jest.requireActual('../../../moralis/moralis.effects'),
  getERC20TokenPrice: jest.fn(() => () => Promise.resolve({usdPrice: 1})),
}));

import configureTestStore from '@test/store';
import {processSwapRequest} from '../../../../utils/helper-methods';
import {getERC20TokenPrice} from '../../../moralis/moralis.effects';
import {
  buildTransactionProposal,
  buildTxDetails,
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
import {getSignedTransaction} from '../../../wallet-connect-v2/wallet-connect-v2.effects';
import * as PayPro from '../paypro/paypro';
import {ethers} from 'ethers';
import {abiERC20} from '../../../../navigation/wallet-connect/constants/abis/abi-erc20';
import {Request} from '@bitpay-labs/bitcore-wallet-client/ts_build/src/lib/request';
import {Wallet} from '../../wallet.models';
import {InvoiceAbi} from '../../../../navigation/wallet-connect/constants/abis/abi-invoice';

const ACCOUNT_A = '0x1111111111111111111111111111111111111111';
const ACCOUNT_B = '0x2222222222222222222222222222222222222222';
const ONE_ETH_WEI = '1000000000000000000';
const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const payData = (amount: string, token: string) =>
  new ethers.utils.Interface(InvoiceAbi).encodeFunctionData('pay', [
    amount,
    1,
    1,
    ethers.constants.HashZero,
    ethers.constants.HashZero,
    27,
    ethers.constants.HashZero,
    ethers.constants.HashZero,
    token,
  ]);
const PAY_DATA = payData('5000000000000000000', ethers.constants.AddressZero);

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

const tokenPayment = (value: string) => {
  const request = buildRequest('100000000');
  request.params.request.params[0].value = value;
  request.params.request.params[0].data = payData(request.swapAmount, USDC);
  return {
    ...request,
    senderContractAddress: USDC,
    swapFromCurrencyAbbreviation: 'usdc',
    transactionDataName: 'PAY',
  };
};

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
      RATE: {rates: {eth: [{code: 'USD', rate: 1}]}},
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

  it('preserves every wei the dapp asks to send', async () => {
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
              value: '0x112210f47de98115',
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

    expect(txp.amount).toBe('1234567890123456789');
    expect(txp.outputs[0].amount).toBe('1234567890123456789');
  });

  it('takes the amount of a native pay() from the value it sends, not from its call', async () => {
    const event = {...buildRequest(), id: 1, topic: 'topic-1'};
    event.params.request.params[0].data = PAY_DATA;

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

    expect(summary.transactionDataName).toBe('PAY');
    expect(summary.swapAmount).toBe(ONE_ETH_WEI);
    expect(txp.outputs).toEqual([
      expect.objectContaining({amount: ONE_ETH_WEI, data: PAY_DATA}),
    ]);
  });

  it('pays the gas from the native wallet when a token wallet shares its address', async () => {
    const state = walletState();
    state.WALLET.keys['key-1'].wallets.unshift({
      chain: 'eth',
      currencyAbbreviation: 'usdc',
      network: 'livenet',
      receiveAddress: ACCOUNT_A,
    });
    const stateDispatch = (action: any): any =>
      typeof action === 'function'
        ? action(stateDispatch, () => state)
        : action;

    const summary = await stateDispatch(
      processSwapRequest({...buildRequest(), id: 1, topic: 'topic-1'}),
    );

    expect(summary.swapFromCurrencyAbbreviation).toBe('eth');
  });

  describe('a pay() in a token', () => {
    const UNKNOWN_TOKEN = '0x9999999999999999999999999999999999999999';

    const tokenPayEvent = (token: string) => {
      const event = {...buildRequest(), id: 1, topic: 'topic-1'};
      event.params.request.params[0].value = '0x0';
      event.params.request.params[0].data = payData('100000000', token);
      return event;
    };

    const summarize = (event: any, tokenWallets: string[] = []) => {
      const state = walletState();
      tokenWallets.forEach(tokenAddress =>
        state.WALLET.keys['key-1'].wallets.push({
          chain: 'eth',
          currencyAbbreviation: 'usdc',
          network: 'livenet',
          receiveAddress: ACCOUNT_A,
          tokenAddress,
        }),
      );
      const stateDispatch = (action: any): any =>
        typeof action === 'function'
          ? action(stateDispatch, () => state)
          : action;

      return stateDispatch(processSwapRequest(event));
    };

    it('does not warn when the account holds the token it pays with', async () => {
      const summary = await summarize(tokenPayEvent(USDC), [USDC]);

      expect(summary.transactionDataName).toBe('PAY');
      expect(summary.swapFromCurrencyAbbreviation).toBe('usdc');
      expect(summary.unknownContractCall).toBeUndefined();
    });

    it('shows the token amount when no wallet of the account holds the token it pays with', async () => {
      const event = tokenPayEvent(USDC);
      const summary = await summarize(event);
      const details = await buildDetails({...event, ...summary});

      expect(summary.swapFromCurrencyAbbreviation).toBe('usdc');
      expect(summary.unknownContractCall).toBeUndefined();
      expect(details.subTotal.cryptoAmount).toBe('100.00 USDC');
    });

    it('shows the token amount when the price of the token it pays with cannot be fetched', async () => {
      (getERC20TokenPrice as jest.Mock).mockReturnValueOnce(() =>
        Promise.reject(new Error('price unavailable')),
      );
      const event = tokenPayEvent(USDC);
      const summary = await summarize(event);
      const details = await buildDetails({...event, ...summary});

      expect(summary.transactionDataName).toBe('PAY');
      expect(summary.swapFromCurrencyAbbreviation).toBe('usdc');
      expect(summary.unknownContractCall).toBeUndefined();
      expect(details.subTotal.cryptoAmount).toBe('100.00 USDC');
    });

    it('warns when it pays with a token the app does not know', async () => {
      const summary = await summarize(tokenPayEvent(UNKNOWN_TOKEN), [
        UNKNOWN_TOKEN,
      ]);

      expect(summary.transactionDataName).toBe('PAY');
      expect(summary.swapFromCurrencyAbbreviation).toBe('eth');
      expect(summary.unknownContractCall).toBe(true);
    });

    it('checks the token balance from the call once the confirm view drops the token', async () => {
      const event = tokenPayEvent(USDC);
      const summary = await summarize(event);
      const getBalance = jest.fn((_opts, cb) =>
        cb(null, {availableAmount: 99999999}),
      );

      await expect(
        dispatch(
          buildTransactionProposal({
            chain: 'eth',
            context: 'walletConnect',
            currency: 'eth',
            request: {
              ...event,
              ...summary,
              recipientAddress: undefined,
              senderContractAddress: undefined,
              swapFiatAmount: undefined,
              swapFormatAmount: undefined,
              swapFromCurrencyAbbreviation: 'eth',
            },
            toAddress: ACCOUNT_B,
            wallet: {getBalance},
          } as any),
        ),
      ).rejects.toThrow('Insufficient funds');
      expect(getBalance).toHaveBeenCalledWith(
        {tokenAddress: ethers.utils.getAddress(USDC)},
        expect.any(Function),
      );
    });
  });

  const signRequest = (transaction: any) =>
    ({
      id: 1,
      params: {
        chainId: 'eip155:1',
        request: {
          method: 'eth_signTransaction',
          params: [
            {
              data: '0x',
              from: ACCOUNT_A,
              gasLimit: '0x5208',
              nonce: '0x7',
              to: ACCOUNT_B,
              value: '0x0',
              ...transaction,
            },
          ],
        },
      },
      swapFromChain: 'eth',
      swapFromCurrencyAbbreviation: 'eth',
      topic: 'topic-1',
    } as any);

  const buildDetails = (request: any, proposal = {}): Promise<any> =>
    walletDispatch(
      buildTxDetails({
        context: 'walletConnect',
        defaultAltCurrencyIsoCode: 'USD',
        proposal: {
          amount: 0,
          chain: 'eth',
          coin: 'eth',
          fee: 50000,
          gasLimit: 50000,
          gasPrice: 1,
          nonce: 0,
          ...proposal,
        } as any,
        rates: {},
        request,
        wallet: {
          chain: 'eth',
          credentials: {walletName: 'ETH'},
          currencyAbbreviation: 'eth',
          network: 'livenet',
        } as any,
      }),
    );

  it('shows the fee of the eip-1559 transaction that gets signed', async () => {
    const txDetails = await buildDetails(
      signRequest({
        maxFeePerGas: '0x174876e800',
        maxPriorityFeePerGas: '0x1',
        type: 2,
      }),
    );

    expect(txDetails.gasLimit).toBe(21000);
    expect(txDetails.gasPrice).toBe(100);
    expect(txDetails.nonce).toBe(7);
    expect(txDetails.fee.cryptoAmount).toBe('0.0021 ETH');
  });

  it('shows the exact maximum fee of the transaction that gets signed', async () => {
    const txDetails = await buildDetails(
      signRequest({
        gasLimit: '0x186a1',
        maxFeePerGas: '0x174876e801',
        maxPriorityFeePerGas: '0x1',
        type: 2,
      }),
    );

    expect(txDetails.fee.cryptoAmount).toBe('0.010000100000100001 ETH');
  });

  it('shows the fee of the legacy transaction that gets signed', async () => {
    const txDetails = await buildDetails(signRequest({gasPrice: '0x3b9aca00'}));

    expect(txDetails.gasLimit).toBe(21000);
    expect(txDetails.gasPrice).toBe(1);
    expect(txDetails.fee.cryptoAmount).toBe('0.000021 ETH');
  });

  it('shows the proposal it already estimated instead of estimating again', async () => {
    const request = {...buildRequest(), id: 1, topic: 'topic-1'};
    delete request.params.request.params[0].gasLimit;

    const txDetails = await walletDispatch(
      buildTxDetails({
        context: 'walletConnect',
        defaultAltCurrencyIsoCode: 'USD',
        proposal: {
          amount: Number(ONE_ETH_WEI),
          chain: 'eth',
          coin: 'eth',
          fee: 50000,
          gasLimit: 50000,
          gasPrice: 1,
          nonce: 0,
        } as any,
        rates: {},
        request,
        wallet: {
          chain: 'eth',
          credentials: {walletName: 'ETH'},
          currencyAbbreviation: 'eth',
          getEstimateGas: (_params: any, cb: any) =>
            cb(new Error('estimate failed')),
          network: 'livenet',
        } as any,
      }),
    );

    expect(txDetails.gasLimit).toBe(50000);
  });

  it('shows the exact output and token amount for a native send proposal', async () => {
    const details = await buildDetails(tokenPayment('0xde0b6b3a7640001'), {
      amount: Number(ONE_ETH_WEI),
      outputs: [{amount: '1000000000000000001'}],
    });

    expect(details.subTotal.cryptoAmount).toBe(
      '100.00 USDC\n + 1.000000000000000001 ETH',
    );
  });

  it('shows the native value of the transaction that gets signed', async () => {
    const txDetails = await buildDetails(
      signRequest({gasPrice: '0x3b9aca00', value: '0x2386f26fc10000'}),
    );

    expect(txDetails.subTotal.cryptoAmount).toBe('0.01 ETH');
  });

  it('shows and signs the value a pay() call sends, not the one its call names', async () => {
    const event = signRequest({
      data: PAY_DATA,
      gasPrice: '0x3b9aca00',
      value: '0xde0b6b3a7640000',
    });
    const summary = await walletDispatch(processSwapRequest(event));
    const request = {...event, ...summary};

    const txDetails = await buildDetails(request);

    expect(summary.transactionDataName).toBe('PAY');
    expect(txDetails.subTotal.cryptoAmount).toBe('1.00 ETH');
    expect(getSignedTransaction(request)).toEqual(
      expect.objectContaining({data: PAY_DATA, value: '0xde0b6b3a7640000'}),
    );
  });

  describe('confirm details for a token payment', () => {
    const tokenPaymentDetails = async (value: string) => {
      const request = {
        ...signRequest({gasPrice: '0x3b9aca00', value}),
        senderContractAddress: DAI,
        swapAmount: '100000000000000000000',
        swapFromCurrencyAbbreviation: 'dai',
      };
      const proposal: any = await dispatch(
        buildTransactionProposal({
          chain: 'eth',
          context: 'walletConnect',
          currency: 'dai',
          request,
          toAddress: ACCOUNT_B,
          tokenAddress: DAI,
        } as any),
      );

      return walletDispatch(
        buildTxDetails({
          context: 'walletConnect',
          defaultAltCurrencyIsoCode: 'USD',
          proposal,
          rates: {},
          request,
          wallet: {
            chain: 'eth',
            credentials: {walletName: 'DAI'},
            currencyAbbreviation: 'dai',
            network: 'livenet',
            tokenAddress: DAI,
          } as any,
        }),
      );
    };

    it('shows the token amount when no native value is attached', async () => {
      const details = await tokenPaymentDetails('0x0');

      expect(details.subTotal.cryptoAmount).toBe('100.00 DAI');
      expect(details.total.cryptoAmount).toBe('100.00 DAI\n + 0.000021 ETH');
    });

    it('adds the native value the transaction carries to the token amount', async () => {
      const details = await tokenPaymentDetails('0x2386f26fc10000');

      expect(details.subTotal.cryptoAmount).toBe('100.00 DAI\n + 0.01 ETH');
      expect(details.total.cryptoAmount).toBe('100.00 DAI\n + 0.010021 ETH');
    });

    it('shows the exact native value the transaction carries', async () => {
      const details = await tokenPaymentDetails('0xde0b6b3a7640001');

      expect(details.subTotal.cryptoAmount).toBe(
        '100.00 DAI\n + 1.000000000000000001 ETH',
      );
      expect(details.total.cryptoAmount).toBe(
        '100.00 DAI\n + 1.000021000000000001 ETH',
      );
    });

    it('shows the native value even when it equals the token amount', async () => {
      const details = await tokenPaymentDetails('0x56bc75e2d63100000');

      expect(details.subTotal.cryptoAmount).toMatch(
        /^100\.00 DAI\n \+ 100(\.0+)? ETH$/,
      );
    });
  });

  it('fails instead of showing a transaction that cannot be signed', async () => {
    await expect(buildDetails(signRequest({type: 3}))).rejects.toThrow(
      'unsupported transaction type',
    );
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
      expect(txp.amount).toBe(ONE_ETH_WEI);
      expect(txp.outputs).toEqual([
        expect.objectContaining({
          toAddress: ACCOUNT_B,
          amount: ONE_ETH_WEI,
          data,
        }),
      ]);
    },
  );
});

describe('buildTransactionProposal for walletConnect', () => {
  it('carries the request amount into the proposal', async () => {
    const txp: any = await buildProposal(ONE_ETH_WEI);

    expect(txp.amount).toBe(ONE_ETH_WEI);
    expect(txp.outputs[0].amount).toBe(ONE_ETH_WEI);
  });

  it('proposes the native value the dapp sends, not the amount its call names', async () => {
    const txp: any = await buildProposal('0');

    expect(txp.amount).toBe(ONE_ETH_WEI);
    expect(txp.outputs[0].amount).toBe(ONE_ETH_WEI);
  });

  it('adds no token transfer to a call a token wallet makes without calldata', async () => {
    const request = buildRequest();
    delete request.params.request.params[0].data;
    const txp: any = await dispatch(
      buildTransactionProposal({
        chain: 'eth',
        context: 'walletConnect',
        currency: 'dai',
        request,
        toAddress: ACCOUNT_B,
        tokenAddress: DAI,
      } as any),
    );

    expect(txp.outputs[0].data).toBeUndefined();
  });

  it('sends a token call as a native proposal with the original calldata', async () => {
    const request = tokenPayment('0x2386f26fc10000');
    const txp: any = await dispatch(
      buildTransactionProposal({
        chain: 'eth',
        context: 'walletConnect',
        currency: 'usdc',
        request,
        toAddress: ACCOUNT_B,
        tokenAddress: USDC,
        wallet: {
          getBalance: (_opts: any, cb: any) =>
            cb(null, {availableAmount: 100000000}),
        },
      } as any),
    );

    expect(txp.coin).toBe('eth');
    expect(txp.tokenAddress).toBeUndefined();
    expect(txp.outputs).toEqual([
      expect.objectContaining({
        amount: '10000000000000000',
        data: request.params.request.params[0].data,
        toAddress: ACCOUNT_B,
      }),
    ]);
  });

  it('checks the token balance for pay() even without a native value', async () => {
    const request = tokenPayment('0x0');
    const getBalance = jest.fn((_opts, cb) =>
      cb(null, {availableAmount: 99999999}),
    );

    await expect(
      dispatch(
        buildTransactionProposal({
          chain: 'eth',
          context: 'walletConnect',
          currency: 'eth',
          request,
          toAddress: ACCOUNT_B,
          wallet: {getBalance},
        } as any),
      ),
    ).rejects.toThrow('Insufficient funds');
    expect(getBalance).toHaveBeenCalledWith(
      {tokenAddress: ethers.utils.getAddress(USDC)},
      expect.any(Function),
    );
  });

  it('builds a zero amount proposal when the request carries none', async () => {
    const request = buildRequest(ONE_ETH_WEI);
    delete request.params.request.params[0].value;
    const txp: any = await dispatch(
      buildTransactionProposal({
        chain: 'eth',
        context: 'walletConnect',
        currency: 'eth',
        request,
        toAddress: ACCOUNT_B,
      } as any),
    );

    expect(txp.amount).toBe('0');
    expect(txp.outputs[0].amount).toBe('0');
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

describe('signTx', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('pushes the signatures through the PayPro fallback', async () => {
    const pushWithFallback = jest
      .spyOn(PayPro, 'pushSignaturesWithPayProFallback')
      .mockResolvedValue({id: 'signed'} as any);
    const wallet: any = {getRootPath: () => "m/44'/60'/0'"};
    const key: any = {methods: {sign: jest.fn().mockResolvedValue(['sig'])}};
    const txp = {id: 'txp-1', payProUrl: 'https://bitpay.com/i/abc'};

    await expect(signTx(wallet, key, txp)).resolves.toEqual({id: 'signed'});
    expect(pushWithFallback).toHaveBeenCalledWith(wallet, txp, ['sig']);
  });

  it('rejects with the error the push returns', async () => {
    const pushError = new Error('Server response could not be verified.');
    jest
      .spyOn(PayPro, 'pushSignaturesWithPayProFallback')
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
