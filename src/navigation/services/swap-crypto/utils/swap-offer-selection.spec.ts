import {getOfferSelection} from './swap-offer-selection';

type Offer = {key: string};

describe('getOfferSelection', () => {
  const moonpay: Offer = {key: 'moonpay'};
  const changelly: Offer = {key: 'changelly'};

  it('moves amountFrom back to the quoted amount for a new offer', () => {
    expect(
      getOfferSelection({
        offer: moonpay,
        current: changelly,
        confirmedAmountFrom: 24.016812,
        amountDirty: false,
      }),
    ).toEqual({offer: moonpay, amountFrom: 24.016812});
  });

  it('keeps amountFrom when the offer on screen is picked again', () => {
    expect(
      getOfferSelection({
        offer: changelly,
        current: changelly,
        confirmedAmountFrom: 24.016812,
        amountDirty: false,
      }),
    ).toEqual({offer: changelly});
  });

  it('clears the selection', () => {
    expect(
      getOfferSelection<Offer>({
        offer: undefined,
        current: moonpay,
        confirmedAmountFrom: 24.016812,
        amountDirty: false,
      }),
    ).toEqual({offer: undefined});
  });

  it('selects nothing and keeps amountFrom while the amount is being edited', () => {
    expect(
      getOfferSelection({
        offer: moonpay,
        current: undefined,
        confirmedAmountFrom: 24.016812,
        amountDirty: true,
      }),
    ).toEqual({offer: undefined});
  });
});

// The screen's amount state, run through the same steps SwapCryptoRoot takes.
// The header is worked out from amountFrom, as the screen does.
describe('MAX, then typing while the quote loads, then the quote finishing', () => {
  const USDC_RATE = 1; // fiat per USDC
  const quoted: Offer = {key: 'moonpay'};

  const makeScreen = () => {
    const state = {
      amountFrom: 0,
      confirmedAmountFrom: undefined as number | undefined,
      selectedOffer: undefined as Offer | undefined,
      amountDirty: false,
    };
    const header = () =>
      state.amountFrom ? (state.amountFrom * USDC_RATE).toFixed(2) : '';
    // handleAmountChange: every key and pill in the amount sheet
    const changeAmount = (amount: number) => {
      state.amountDirty = true;
      state.amountFrom = amount;
      state.selectedOffer = undefined;
    };
    // checkAmount: the amount is confirmed and quoting starts for it
    const confirmAmount = (amount: number) => {
      state.amountDirty = false;
      state.confirmedAmountFrom = amount;
    };
    // onSelectOffer: the selector auto-selects the best offer once quoted
    const selectOffer = (offer: Offer | undefined) => {
      const selection = getOfferSelection({
        offer,
        current: state.selectedOffer,
        confirmedAmountFrom: state.confirmedAmountFrom,
        amountDirty: state.amountDirty,
      });
      if (selection.amountFrom !== undefined) {
        state.amountFrom = selection.amountFrom;
      }
      state.selectedOffer = selection.offer;
    };
    return {state, header, changeAmount, confirmAmount, selectOffer};
  };

  it('keeps the typed amount and a header that matches it', () => {
    const screen = makeScreen();
    const balance = 24.016812;
    const typed = 77.96;

    // MAX: the pill sets the full balance and confirms it, quoting starts
    screen.changeAmount(balance);
    screen.confirmAmount(balance);
    expect(screen.header()).toBe('24.02');

    // The sheet is opened again and an amount typed before the quote is back
    screen.changeAmount(typed);
    expect(screen.state.amountFrom).toBe(typed);

    // The MAX quote finishes and the selector auto-selects its best offer
    screen.selectOffer(quoted);

    expect(screen.state.amountFrom).toBe(typed);
    expect(screen.state.selectedOffer).toBeUndefined();
    expect(screen.header()).toBe((typed * USDC_RATE).toFixed(2));

    // Confirming the typed amount re-quotes; its offer is then selected
    screen.confirmAmount(typed);
    screen.selectOffer(quoted);
    expect(screen.state.selectedOffer).toBe(quoted);
    expect(screen.state.amountFrom).toBe(typed);
    expect(screen.header()).toBe('77.96');
  });
});
