export interface OfferSelectionInput<Offer> {
  // The offer the selector asks for, or undefined to clear the selection
  offer: Offer | undefined;
  // The offer selected now
  current: Offer | undefined;
  // The amount the offers were quoted for
  confirmedAmountFrom: number | undefined;
  // The user has edited the amount since it was confirmed (amount sheet open,
  // or a pill still waiting for its check)
  amountDirty: boolean;
}

export interface OfferSelection<Offer> {
  offer: Offer | undefined;
  // Set when amountFrom must move back to the quoted amount
  amountFrom?: number;
}

// What the screen selects when the offer selector picks an offer.
//
// A Changelly checkout moves amountFrom to the amount it expects to receive.
// Another offer was quoted for the amount the user entered, so it starts from
// that again. Re-picking the offer on screen keeps its checkout.
//
// While the amount is being edited, every offer on screen was quoted for the
// amount from before the edit: a quote that finishes then (the selector
// auto-selects the best one) must neither select it nor put the old amount
// back over the one being typed. The edit re-quotes once it is confirmed.
export const getOfferSelection = <Offer>({
  offer,
  current,
  confirmedAmountFrom,
  amountDirty,
}: OfferSelectionInput<Offer>): OfferSelection<Offer> => {
  if (amountDirty) {
    return {offer: undefined};
  }
  if (offer && offer !== current && confirmedAmountFrom) {
    return {offer, amountFrom: confirmedAmountFrom};
  }
  return {offer};
};
