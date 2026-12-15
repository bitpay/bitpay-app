import {BwcProvider} from '../../../../../lib/bwc';
import {getTxpRecipientAddress, isTxpSentToRecipient} from './confirm.utils';

jest.mock('ethers', () => jest.requireActual('ethers'));

const BTC_FIWIND = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const BTC_BITSO = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const ETH_FIWIND = '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd';
const ETH_BITSO = '0x52908400098527886E0F7030069857D2E4169EE7';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const SOL_FIWIND = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOL_BITSO = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const SOL_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const encodeERC20Transfer = (address: string) =>
  BwcProvider.getInstance()
    .getCore()
    .Transactions.get({chain: 'ETHERC20'})
    .encodeData({
      recipients: [{address, amount: '500000000'}],
      tokenAddress: USDC,
    });

describe('isTxpSentToRecipient', () => {
  it('blocks a proposal that pays another address', () => {
    expect(
      isTxpSentToRecipient({
        txp: {chain: 'btc', outputs: [{toAddress: BTC_BITSO, amount: 1}]},
        recipient: {address: BTC_FIWIND},
      }),
    ).toBe(false);
  });

  it('accepts a proposal that pays the recipient', () => {
    expect(
      isTxpSentToRecipient({
        txp: {chain: 'btc', outputs: [{toAddress: BTC_FIWIND, amount: 1}]},
        recipient: {address: BTC_FIWIND},
      }),
    ).toBe(true);
  });

  it('blocks a proposal without outputs or without an address', () => {
    expect(
      isTxpSentToRecipient({
        txp: {chain: 'btc', outputs: []},
        recipient: {address: BTC_FIWIND},
        recipientList: [],
      }),
    ).toBe(false);
    expect(
      isTxpSentToRecipient({
        txp: {chain: 'btc', outputs: [{toAddress: '', amount: 1}]},
        recipient: {address: ''},
      }),
    ).toBe(false);
  });

  it('compares EVM addresses without case', () => {
    expect(
      isTxpSentToRecipient({
        txp: {
          chain: 'eth',
          outputs: [{toAddress: ETH_FIWIND.toLowerCase(), amount: 1}],
        },
        recipient: {address: ETH_FIWIND},
      }),
    ).toBe(true);
    expect(
      isTxpSentToRecipient({
        txp: {chain: 'eth', outputs: [{toAddress: ETH_BITSO, amount: 1}]},
        recipient: {address: ETH_FIWIND.toLowerCase()},
      }),
    ).toBe(false);
  });

  it('checks the recipient of an ERC20 transfer in the output data', () => {
    const erc20Txp = (data: string) => ({
      chain: 'eth',
      tokenAddress: USDC,
      outputs: [{toAddress: ETH_FIWIND, amount: '500000000', data}],
    });

    expect(
      isTxpSentToRecipient({
        txp: erc20Txp(encodeERC20Transfer(ETH_FIWIND.toLowerCase())),
        recipient: {address: ETH_FIWIND},
      }),
    ).toBe(true);
    expect(
      isTxpSentToRecipient({
        txp: erc20Txp(encodeERC20Transfer(ETH_BITSO)),
        recipient: {address: ETH_FIWIND},
      }),
    ).toBe(false);
    expect(
      isTxpSentToRecipient({
        txp: erc20Txp('0x'),
        recipient: {address: ETH_FIWIND},
      }),
    ).toBe(false);
  });

  it('accepts an ERC20 recipient written without the 0x prefix', () => {
    const address = ETH_FIWIND.slice(2);

    expect(
      isTxpSentToRecipient({
        txp: {
          chain: 'eth',
          tokenAddress: USDC,
          outputs: [
            {
              toAddress: address,
              amount: '500000000',
              data: encodeERC20Transfer(address),
            },
          ],
        },
        recipient: {address},
      }),
    ).toBe(true);
  });

  it('accepts a BCH recipient with or without the cashaddr prefix', () => {
    const txp = {
      chain: 'bch',
      outputs: [
        {toAddress: 'qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a', amount: 1},
      ],
    };

    expect(
      isTxpSentToRecipient({
        txp,
        recipient: {
          address: 'bitcoincash:qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a',
        },
      }),
    ).toBe(true);
    expect(
      isTxpSentToRecipient({
        txp,
        recipient: {address: 'qpm2qsznhks23z7629mms6s4cwef74vcwvy22gdx6a'},
      }),
    ).toBe(true);
    expect(
      isTxpSentToRecipient({
        txp,
        recipient: {
          address: 'bitcoincash:qr95sy3j9xwd2ap32xkykttr4cvcu7as4y0qverfuy',
        },
      }),
    ).toBe(false);
  });

  it('compares a Solana token transfer against the account owner, when known', () => {
    const splTxp = (ataOwnerAddress?: string) => ({
      chain: 'sol',
      tokenAddress: SOL_USDC,
      ataOwnerAddress,
      outputs: [{toAddress: 'recipient-token-account', amount: 1}],
    });

    expect(
      isTxpSentToRecipient({
        txp: splTxp(SOL_FIWIND),
        recipient: {address: SOL_FIWIND},
      }),
    ).toBe(true);
    expect(
      isTxpSentToRecipient({
        txp: splTxp(SOL_BITSO),
        recipient: {address: SOL_FIWIND},
      }),
    ).toBe(false);
    expect(
      isTxpSentToRecipient({
        txp: splTxp(),
        recipient: {address: SOL_FIWIND},
      }),
    ).toBe(true);
  });

  it('compares every output of a multisend against the recipient list, in order', () => {
    const recipientList = [{address: BTC_FIWIND}, {address: BTC_BITSO}];
    const multisendTxp = (addresses: string[]) => ({
      chain: 'btc',
      outputs: addresses.map(toAddress => ({toAddress, amount: 1})),
    });

    expect(
      isTxpSentToRecipient({
        txp: multisendTxp([BTC_FIWIND, BTC_BITSO]),
        recipient: recipientList[0],
        recipientList,
        context: 'multisend',
      }),
    ).toBe(true);
    expect(
      isTxpSentToRecipient({
        txp: multisendTxp([BTC_FIWIND, BTC_FIWIND]),
        recipient: recipientList[0],
        recipientList,
        context: 'multisend',
      }),
    ).toBe(false);
    expect(
      isTxpSentToRecipient({
        txp: multisendTxp([BTC_FIWIND]),
        recipient: recipientList[0],
        recipientList,
        context: 'multisend',
      }),
    ).toBe(false);
  });

  it.each([
    'paypro',
    'walletConnect',
    'speedupEth',
    'speedupBtcReceive',
    'fromReplaceByFee',
  ] as const)('skips the comparison for %s', context => {
    expect(
      isTxpSentToRecipient({
        txp: {chain: 'btc', outputs: [{toAddress: BTC_BITSO, amount: 1}]},
        recipient: {address: BTC_FIWIND},
        context,
      }),
    ).toBe(true);
  });
});

describe('getTxpRecipientAddress', () => {
  it('returns the address the proposal pays', () => {
    expect(
      getTxpRecipientAddress({
        chain: 'eth',
        outputs: [{toAddress: ETH_BITSO, amount: 1}],
      }),
    ).toBe(ETH_BITSO);
  });

  it('returns the token account owner for a Solana token transfer', () => {
    expect(
      getTxpRecipientAddress({
        chain: 'sol',
        tokenAddress: SOL_USDC,
        ataOwnerAddress: SOL_FIWIND,
        outputs: [{toAddress: 'recipient-token-account', amount: 1}],
      }),
    ).toBe(SOL_FIWIND);
  });
});
