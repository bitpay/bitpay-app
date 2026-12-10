import React from 'react';
import {act, render, waitFor} from '@test/render';
import SwapCryptoOfferSelector, {
  SwapCryptoOffer,
} from './SwapCryptoOfferSelector';
import {changellyGetFixRateForAmount} from '../utils/changelly-utils';
import {toFiat} from '../../../../store/wallet/utils/wallet';
import {formatFiatAmount} from '../../../../utils/helper-methods';

let mockState: any;
const mockDispatch: any = jest.fn((action: any) =>
  typeof action === 'function' ? action(mockDispatch, () => mockState) : action,
);

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({navigate: jest.fn(), dispatch: jest.fn()}),
  useIsFocused: () => true,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: any) => selector(mockState),
}));

jest.mock('../../../../utils/hooks/useLogger', () => ({
  useLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

jest.mock('../../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: jest.fn(() => ({type: 'TRACK'}))},
}));

jest.mock('../../../../store/wallet/effects/address/address', () => ({
  createWalletAddress:
    ({wallet}: {wallet: {chain: string}}) =>
    async () =>
      `${wallet.chain}-address`,
}));

jest.mock('../utils/changelly-utils', () => ({
  ...jest.requireActual('../utils/changelly-utils'),
  changellyGetFixRateForAmount: jest.fn(),
}));

// Fixed prices per coin, so a test can see which wallet and amount were priced
const MOCK_PRICES: Record<string, {unitToSatoshi: number; price: number}> = {
  eth: {unitToSatoshi: 1e18, price: 3000},
  btc: {unitToSatoshi: 1e8, price: 100000},
};
jest.mock('../../../../store/wallet/utils/wallet', () => ({
  ...jest.requireActual('../../../../store/wallet/utils/wallet'),
  toFiat: jest.fn(
    (totalAmount: number, _fiatCode: string, currencyAbbreviation: string) =>
      () => {
        const coinPrice = MOCK_PRICES[currencyAbbreviation];
        return coinPrice
          ? (totalAmount / coinPrice.unitToSatoshi) * coinPrice.price
          : 0;
      },
  ),
}));

// Captured from https://api-v2.swaps.xyz/api/getQuote: 0.05 ETH (Ethereum) -> BTC
const ethToBtcQuote = {
  vmId: 'evm',
  amountIn: {
    amount: '50000000000000000',
    decimals: 18,
    symbol: 'ETH',
    chainId: 1,
    address: '0x0000000000000000000000000000000000000000',
  },
  amountInMax: {amount: '50000000000000000', decimals: 18, symbol: 'ETH'},
  amountOut: {amount: '142580', decimals: 8, symbol: 'BTC'},
  amountOutMin: {amount: '142580', decimals: 8, symbol: 'BTC'},
  protocolFee: {
    amount: '0',
    decimals: 18,
    symbol: 'ETH',
    chainId: 1,
    address: '0x0000000000000000000000000000000000000000',
  },
  applicationFee: {
    amount: '500000000000000',
    decimals: 18,
    symbol: 'ETH',
    chainId: 1,
    address: '0x0000000000000000000000000000000000000000',
  },
  exchangeRate: 0.028516,
  estimatedTxTime: 25,
  estimatedPriceImpact: -0.008651,
  requiresTokenApproval: false,
  requiresRegisterTransaction: true,
};

// What BWC rejects with when BWS answers 400 MOONPAY_SWAP_ERROR. The minimum
// was captured from https://api-v2.swaps.xyz/api/getQuote: 0.00001 BTC -> ETH
const amountTooLowError = () => {
  const err: any = new Error('The amount is below the minimum for this swap');
  err.name = 'bwc.ErrorMOONPAY_SWAP_ERROR';
  err.messageData = {code: 'AMOUNT_TOO_LOW', minAmount: 0.00002232};
  return err;
};

const coin = (
  currencyAbbreviation: string,
  chain: string,
  tokenAddress?: string,
) => ({
  currencyAbbreviation,
  symbol: currencyAbbreviation,
  chain,
  name: currencyAbbreviation,
  tokenAddress,
  supportedBy: {moonpay: true, changelly: true},
});

const USDC_ON_ETH = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const NO_OFFERS =
  'There are currently no offers that satisfy your request. Please try again later.';

const makeWallet = (currencyAbbreviation: string, chain: string, quote: any) =>
  ({
    id: `${chain}-wallet`,
    currencyAbbreviation,
    chain,
    network: 'livenet',
    balance: {cryptoSpendable: '100'},
    moonpaySwapGetQuote: jest.fn().mockResolvedValue({body: quote}),
  } as any);

interface SelectorLimits {
  swapLimits?: {minAmount?: number; maxAmount?: number};
  swapLimitsReady?: boolean;
  moonpayLimits?: {min?: number; max?: number};
  moonpayCoins?: ReturnType<typeof coin>[];
  changellyLimits?: {min?: number; max?: number};
  // null quotes every partner that supports the pair
  preSetPartner?: 'moonpay' | 'changelly' | null;
  setOffersLoading?: (loading: boolean) => void;
  // This screen's refresh got the balance from the server
  balanceConfirmed?: boolean;
}

const selector = (
  walletFrom: any,
  walletTo: any,
  amountFrom: number,
  onSelectOffer: (offer: SwapCryptoOffer | undefined) => void,
  {
    swapLimits = {minAmount: 0.00000001},
    swapLimitsReady,
    moonpayLimits = {min: 0.00000001, max: undefined},
    moonpayCoins = [coin('eth', 'eth'), coin('btc', 'btc')],
    changellyLimits,
    preSetPartner = 'moonpay',
    setOffersLoading = jest.fn(),
    balanceConfirmed,
  }: SelectorLimits = {},
) => (
  <SwapCryptoOfferSelector
    amountFrom={amountFrom}
    coinFrom={walletFrom.currencyAbbreviation}
    chainFrom={walletFrom.chain}
    coinTo={walletTo.currencyAbbreviation}
    chainTo={walletTo.chain}
    selectedWalletFrom={walletFrom}
    selectedWalletTo={walletTo}
    swapCryptoConfig={undefined}
    preSetPartner={preSetPartner ?? undefined}
    preLoadPartnersData={
      {
        changelly: changellyLimits
          ? {
              key: 'changelly',
              showOffer: true,
              disabled: false,
              supportedCoins: [coin('eth', 'eth'), coin('btc', 'btc')],
              limits: changellyLimits,
            }
          : {key: 'changelly', supportedCoins: []},
        // Lists a coin of its own so it doesn't fall back to the built-in list
        thorswap: {key: 'thorswap', supportedCoins: [coin('ltc', 'ltc')]},
        moonpay: {
          key: 'moonpay',
          showOffer: true,
          disabled: false,
          supportedCoins: moonpayCoins,
          limits: moonpayLimits,
        },
      } as any
    }
    selectedWalletFromBalanceConfirmed={balanceConfirmed}
    onSelectOffer={onSelectOffer}
    setOffersLoading={setOffersLoading}
    swapLimits={swapLimits}
    swapLimitsReady={swapLimitsReady}
  />
);

const renderSelector = (
  walletFrom: any,
  walletTo: any,
  amountFrom: number,
  onSelectOffer: (offer: SwapCryptoOffer | undefined) => void,
) => render(selector(walletFrom, walletTo, amountFrom, onSelectOffer));

// The selector debounces quotes by 100ms. Let that timer and the quote promise
// settle inside act so React flushes the resulting state updates
const flushQuotes = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 300));
  });

describe('SwapCryptoOfferSelector - MoonPay', () => {
  beforeEach(() => {
    mockState = {
      RATE: {rates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      WALLET: {customTokenDataByAddress: {}},
    };
  });

  it('quotes an EVM swap and selects the MoonPay offer', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    renderSelector(walletFrom, walletTo, 0.05, onSelectOffer);
    await flushQuotes();

    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );

    expect(walletFrom.moonpaySwapGetQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        srcChainId: 1,
        srcToken: '0x0000000000000000000000000000000000000000',
        dstChainId: 999000313,
        dstToken: '0x0000000000000000000000000000000000000000',
        amount: '50000000000000000',
        swapDirection: 'exact-amount-in',
        slippage: 100,
        returnDepositAddress: false,
      }),
    );

    const offer: SwapCryptoOffer = onSelectOffer.mock.calls.at(-1)[0];
    expect(offer.amountReceiving).toBe('0.0014258');
    expect(offer.fee).toBeCloseTo(0.0005);
    expect(offer.estimatedTime).toBe('0h 0m 25s');
  });

  it('shows the best-offer partner without letting the user change it', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    const {getByTestId, getByText, queryByText} = renderSelector(
      walletFrom,
      walletTo,
      0.05,
      onSelectOffer,
    );
    await flushQuotes();

    await waitFor(() => expect(getByText('MoonPay')).toBeTruthy());

    const row = getByTestId('swap-offer-partner-row');
    expect(row.props.onPress).toBeUndefined();
    expect(row.props.onClick).toBeUndefined();
    expect(row.props.onResponderRelease).toBeUndefined();
    expect(row.props.accessibilityRole).toBeUndefined();
    // The partner list sheet is gone, so there is nothing to switch to.
    expect(queryByText('Partners')).toBeNull();
    expect(onSelectOffer).toHaveBeenLastCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('asks for a deposit address when swapping from a non-EVM chain', async () => {
    const walletFrom = makeWallet('btc', 'btc', undefined);
    walletFrom.moonpaySwapGetQuote.mockRejectedValue(amountTooLowError());
    const walletTo = makeWallet('eth', 'eth', undefined);
    const onSelectOffer = jest.fn();

    renderSelector(walletFrom, walletTo, 0.00001, onSelectOffer);
    await flushQuotes();

    await waitFor(() =>
      expect(walletFrom.moonpaySwapGetQuote).toHaveBeenCalledWith(
        expect.objectContaining({
          srcChainId: 999000313,
          dstChainId: 1,
          amount: '1000',
          returnDepositAddress: true,
          // Same refund address getAction sends, so both price one route
          refundTo: 'btc-address',
        }),
      ),
    );
  });

  it('does not select an offer when MoonPay rejects the amount', async () => {
    const walletFrom = makeWallet('btc', 'btc', undefined);
    walletFrom.moonpaySwapGetQuote.mockRejectedValue(amountTooLowError());
    const walletTo = makeWallet('eth', 'eth', undefined);
    const onSelectOffer = jest.fn();

    const {findByText} = renderSelector(
      walletFrom,
      walletTo,
      0.00001,
      onSelectOffer,
    );
    await flushQuotes();

    expect(
      await findByText(
        'There are currently no offers that satisfy your request. Please try again later.',
      ),
    ).toBeTruthy();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('drops the previous quote when MoonPay rejects a new amount', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    const {rerender} = renderSelector(
      walletFrom,
      walletTo,
      0.05,
      onSelectOffer,
    );
    await flushQuotes();
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );

    // The rejection arrives after the offers were reset for the new amount
    walletFrom.moonpaySwapGetQuote.mockImplementation(
      () =>
        new Promise((_, reject) =>
          setTimeout(() => reject(amountTooLowError()), 1000),
        ),
    );
    onSelectOffer.mockClear();
    rerender(selector(walletFrom, walletTo, 0.0000001, onSelectOffer));
    await flushQuotes();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 1500));
    });
    await flushQuotes();
    await flushQuotes();

    expect(walletFrom.moonpaySwapGetQuote).toHaveBeenCalledTimes(2);
    expect(onSelectOffer).toHaveBeenLastCalledWith(undefined);
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('does not quote MoonPay for a multisig wallet', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    walletFrom.credentials = {m: 2, n: 3};
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    renderSelector(walletFrom, walletTo, 0.05, onSelectOffer);
    await flushQuotes();

    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('quotes once the limits are loaded even when there is no combined range', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();
    // Thorswap has no limits, or every limits call failed
    const noRange = {
      swapLimits: {minAmount: undefined, maxAmount: undefined},
      // Explicitly empty: undefined would fall back to the helper's default min
      moonpayLimits: {},
    };

    const {rerender} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        ...noRange,
        swapLimitsReady: false,
      }),
    );
    await flushQuotes();
    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();

    rerender(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        ...noRange,
        swapLimitsReady: true,
      }),
    );
    await flushQuotes();

    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );
  });

  it("judges the amount by the limits of the pair being quoted, not the previous one's", async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    // Mounted with the previous pair's MoonPay range, before this pair's loads
    const {rerender} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        swapLimitsReady: false,
      }),
    );
    await flushQuotes();

    rerender(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        // Another partner has no range, so only MoonPay's own minimum applies
        swapLimits: {minAmount: undefined, maxAmount: undefined},
        swapLimitsReady: true,
        moonpayLimits: {min: 1},
      }),
    );
    await flushQuotes();

    // MoonPay turns the amount down itself instead of asking for a quote
    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('stops loading when MoonPay turns a new amount down without a quote call', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();
    const setOffersLoading = jest.fn();
    const options = {setOffersLoading, moonpayLimits: {min: 0.01}};

    const {rerender, findByText} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, options),
    );
    await flushQuotes();
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );

    // Below MoonPay's own minimum with an open combined range: MoonPay is the
    // only partner and finishes in the same tick it starts
    rerender(
      selector(walletFrom, walletTo, 0.005, onSelectOffer, {
        ...options,
        swapLimits: {minAmount: undefined, maxAmount: undefined},
      }),
    );
    await flushQuotes();

    expect(
      await findByText(
        'There are currently no offers that satisfy your request. Please try again later.',
      ),
    ).toBeTruthy();
    expect(walletFrom.moonpaySwapGetQuote).toHaveBeenCalledTimes(1);
    expect(onSelectOffer).toHaveBeenLastCalledWith(undefined);
    expect(setOffersLoading).toHaveBeenLastCalledWith(false);
  });

  it('follows the From wallet when only the wallet changes on the same chain', async () => {
    const singleSig = makeWallet('eth', 'eth', ethToBtcQuote);
    const multisig = makeWallet('eth', 'eth', ethToBtcQuote);
    multisig.id = 'eth-multisig-wallet';
    multisig.credentials = {m: 2, n: 3};
    const otherSingleSig = makeWallet('eth', 'eth', ethToBtcQuote);
    otherSingleSig.id = 'eth-other-wallet';
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    const {rerender} = render(
      selector(singleSig, walletTo, 0.05, onSelectOffer),
    );
    await flushQuotes();
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );

    // The selector stays mounted: same pair, same amount, another wallet
    onSelectOffer.mockClear();
    rerender(selector(multisig, walletTo, 0.05, onSelectOffer));
    await flushQuotes();
    expect(multisig.moonpaySwapGetQuote).not.toHaveBeenCalled();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );

    // And back: a single-sig wallet gets its MoonPay offer again
    rerender(selector(otherSingleSig, walletTo, 0.05, onSelectOffer));
    await flushQuotes();
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );
    expect(otherSingleSig.moonpaySwapGetQuote).toHaveBeenCalledTimes(1);
  });

  it('does not quote or select an offer when the spendable balance is zero', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    // A refresh to an empty balance: 0 is known, not missing
    walletFrom.balance = {satSpendable: 0, cryptoSpendable: '0'};
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    const {findByText} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        balanceConfirmed: true,
      }),
    );
    await flushQuotes();

    expect(await findByText('Insufficient funds')).toBeTruthy();
    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('quotes when a zero balance is not confirmed by a refresh yet', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    // The default balance is 0 too: until the refresh answers it says nothing
    walletFrom.balance = {satSpendable: 0, cryptoSpendable: '0'};
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();

    const {queryByText} = renderSelector(
      walletFrom,
      walletTo,
      0.05,
      onSelectOffer,
    );
    await flushQuotes();

    expect(queryByText('Insufficient funds')).toBeNull();
    expect(walletFrom.moonpaySwapGetQuote).toHaveBeenCalledTimes(1);
  });

  describe('fiat values on the offer', () => {
    // 0.05 ETH at $3000 is $150 on the app's rate. MoonPay values the send at
    // $160 and the payout at $158.40: 99% of the send survives the swap
    const pricedQuote = (amountIn = ethToBtcQuote.amountIn) => ({
      ...ethToBtcQuote,
      amountIn: {...amountIn, usdAmount: 160},
      amountOut: {...ethToBtcQuote.amountOut, usdAmount: 158.4},
    });
    const usd = (amount: number) =>
      formatFiatAmount(amount, 'USD', {currencyDisplay: 'symbol'});
    const moonpayOffer = (onSelectOffer: jest.Mock) =>
      onSelectOffer.mock.calls
        .map(([offer]) => offer)
        .filter(offer => offer?.key === 'moonpay')
        .pop();

    beforeEach(() => {
      (toFiat as jest.Mock).mockClear();
    });

    it('prices the receive value from the From wallet and MoonPay amountIn', async () => {
      // MoonPay sends 0.04 ETH of the 0.05 typed: the receive value has to be
      // scaled from what MoonPay actually takes, not from the typed amount
      const amountIn = {...ethToBtcQuote.amountIn, amount: '40000000000000000'};
      const walletFrom = makeWallet('eth', 'eth', pricedQuote(amountIn));
      const walletTo = makeWallet('btc', 'btc', undefined);
      const onSelectOffer = jest.fn();

      renderSelector(walletFrom, walletTo, 0.05, onSelectOffer);
      await flushQuotes();
      await waitFor(() => expect(moonpayOffer(onSelectOffer)).toBeTruthy());

      expect(toFiat).toHaveBeenCalledWith(
        0.04 * 1e18,
        'USD',
        'eth',
        'eth',
        expect.anything(),
        undefined,
      );
      // $120 on the app's rate (0.04 ETH), 99% of it survives
      expect(moonpayOffer(onSelectOffer).amountReceivingFiat).toBe(usd(118.8));
    });

    it("keeps the per-coin line on the To coin's price, like the other offers", async () => {
      const walletFrom = makeWallet('eth', 'eth', pricedQuote());
      const walletTo = makeWallet('btc', 'btc', undefined);
      const onSelectOffer = jest.fn();

      renderSelector(walletFrom, walletTo, 0.05, onSelectOffer);
      await flushQuotes();
      await waitFor(() => expect(moonpayOffer(onSelectOffer)).toBeTruthy());

      const offer = moonpayOffer(onSelectOffer);
      // 0.0014258 BTC for 0.05 ETH is 0.028516 BTC per ETH, at $100,000
      expect(offer.rateFiat).toBe(usd(2851.6));
      expect(offer.amountReceivingFiat).toBe(usd(148.5));
    });

    it("falls back to the To coin's price when MoonPay leaves out the USD values", async () => {
      const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
      const walletTo = makeWallet('btc', 'btc', undefined);
      const onSelectOffer = jest.fn();

      renderSelector(walletFrom, walletTo, 0.05, onSelectOffer);
      await flushQuotes();
      await waitFor(() => expect(moonpayOffer(onSelectOffer)).toBeTruthy());

      // 0.0014258 BTC at $100,000
      expect(moonpayOffer(onSelectOffer).amountReceivingFiat).toBe(usd(142.58));
    });
  });
});

describe('SwapCryptoOfferSelector - eligibility', () => {
  beforeEach(() => {
    mockState = {
      RATE: {rates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      WALLET: {customTokenDataByAddress: {}},
    };
    mockDispatch.mockClear();
  });

  it('does not quote or select a partner that lists the To symbol for another contract', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('usdc', 'eth', undefined);
    walletTo.tokenAddress = USDC_ON_ETH;
    const onSelectOffer = jest.fn();

    const {findByText} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        // Same symbol, another token: the root asks it for no limits
        moonpayCoins: [coin('eth', 'eth'), coin('usdc', 'eth', '0xdeadbeef')],
      }),
    );
    await flushQuotes();

    expect(await findByText(NO_OFFERS)).toBeTruthy();
    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );
  });

  it('shows no offers inline and stops loading when no partner can quote the pair', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    // MoonPay, the only partner listing the pair, can't serve a multisig
    walletFrom.credentials = {m: 2, n: 3};
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();
    const setOffersLoading = jest.fn();

    const {findByText} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        preSetPartner: null,
        setOffersLoading,
      }),
    );
    await flushQuotes();

    expect(await findByText(NO_OFFERS)).toBeTruthy();
    expect(setOffersLoading).toHaveBeenLastCalledWith(false);
    expect(onSelectOffer).toHaveBeenLastCalledWith(undefined);
    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();
    // No error sheet, so nothing pops the swap screen off the stack
    expect(mockDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({title: 'No offers'}),
      }),
    );
  });
});

describe('SwapCryptoOfferSelector - Changelly', () => {
  const getFixRate = changellyGetFixRateForAmount as jest.Mock;

  beforeEach(() => {
    mockState = {
      RATE: {rates: {}},
      APP: {defaultAltCurrency: {isoCode: 'USD'}},
      WALLET: {customTokenDataByAddress: {}},
    };
    getFixRate.mockReset();
    getFixRate.mockResolvedValue({
      result: [
        {
          id: 'fixed-rate-id-for-0.05',
          amountFrom: '0.05',
          amountTo: '0.002',
          result: '0.028',
        },
      ],
    });
  });

  it('stops loading when Changelly, the only partner, turns a new amount down', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();
    const setOffersLoading = jest.fn();
    // A malformed max ("N/A") is dropped, so only the minimum is known
    const options = {
      preSetPartner: 'changelly' as const,
      changellyLimits: {min: 0.01},
      setOffersLoading,
    };

    const {rerender, findByText} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, options),
    );
    await flushQuotes();
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'changelly', amountReceiving: '0.002'}),
      ),
    );

    // Changelly finishes in the same tick it starts: no partner answers later
    // to re-run the best-offer pick
    rerender(
      selector(walletFrom, walletTo, 0.005, onSelectOffer, {
        ...options,
        swapLimits: {minAmount: undefined, maxAmount: undefined},
      }),
    );
    await flushQuotes();

    expect(
      await findByText(
        'There are currently no offers that satisfy your request. Please try again later.',
      ),
    ).toBeTruthy();
    expect(getFixRate).toHaveBeenCalledTimes(1);
    expect(walletFrom.moonpaySwapGetQuote).not.toHaveBeenCalled();
    expect(onSelectOffer).toHaveBeenLastCalledWith(undefined);
    expect(setOffersLoading).toHaveBeenLastCalledWith(false);
  });

  it('drops the quote when a new amount falls below the Changelly minimum', async () => {
    // MoonPay still quotes the new amount, which re-runs the best-offer pick
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();
    const options = {
      preSetPartner: null,
      changellyLimits: {min: 0.01, max: 10},
    };

    const {rerender} = render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, options),
    );
    await flushQuotes();
    // Changelly pays more than MoonPay's 0.0014258, so it is the best offer
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'changelly', amountReceiving: '0.002'}),
      ),
    );

    // MoonPay answers in a later tick, as it does in the app, so its finish
    // re-runs the best-offer pick
    walletFrom.moonpaySwapGetQuote.mockImplementation(
      () =>
        new Promise(resolve =>
          setTimeout(() => resolve({body: ethToBtcQuote}), 500),
        ),
    );
    // Another partner's limits failed, so the combined range is open and only
    // Changelly's own minimum turns the amount down
    onSelectOffer.mockClear();
    rerender(
      selector(walletFrom, walletTo, 0.005, onSelectOffer, {
        ...options,
        swapLimits: {minAmount: undefined, maxAmount: undefined},
      }),
    );
    await flushQuotes();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 800));
    });
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );

    // The fixed-rate quote for 0.05 must not be checked out with 0.005
    expect(getFixRate).toHaveBeenCalledTimes(1);
    expect(walletFrom.moonpaySwapGetQuote).toHaveBeenCalledTimes(2);
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'changelly'}),
    );
  });

  it('selects MoonPay once a stalled Changelly quote passes its deadline', async () => {
    const walletFrom = makeWallet('eth', 'eth', ethToBtcQuote);
    let answerLate: (reply: any) => void = () => {};
    // Changelly never answers in time; the real deadline, shortened, cuts it
    walletFrom.changellyGetFixRateForAmount = jest.fn(
      () =>
        new Promise(resolve => {
          answerLate = resolve;
        }),
    );
    getFixRate.mockImplementation((wallet: any, data: any) =>
      jest
        .requireActual('../utils/changelly-utils')
        .changellyGetFixRateForAmount(wallet, data, 1000),
    );
    const walletTo = makeWallet('btc', 'btc', undefined);
    const onSelectOffer = jest.fn();
    const setOffersLoading = jest.fn();

    render(
      selector(walletFrom, walletTo, 0.05, onSelectOffer, {
        preSetPartner: null,
        changellyLimits: {min: 0.01, max: 10},
        setOffersLoading,
      }),
    );
    await flushQuotes();
    // MoonPay has answered, but the pick waits for Changelly
    expect(walletFrom.changellyGetFixRateForAmount).toHaveBeenCalledTimes(1);
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'moonpay'}),
    );

    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 1000));
    });
    await waitFor(() =>
      expect(onSelectOffer).toHaveBeenLastCalledWith(
        expect.objectContaining({key: 'moonpay'}),
      ),
    );
    expect(setOffersLoading).toHaveBeenLastCalledWith(false);

    // A reply after the deadline changes nothing
    answerLate({
      result: [
        {id: 'late', amountFrom: '0.05', amountTo: '0.01', result: '0.2'},
      ],
    });
    await flushQuotes();
    expect(onSelectOffer).not.toHaveBeenCalledWith(
      expect.objectContaining({key: 'changelly'}),
    );
  });
});
