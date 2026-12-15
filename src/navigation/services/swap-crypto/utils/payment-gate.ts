/**
 * The swap screen's payment gate: on from the swipe until the swap is sent or
 * the swipe is abandoned. While it is on, the offer selector keeps the chosen
 * offer even if the From balance changes.
 *
 * Each swipe holds the gate under a new number, and only the holder of the
 * latest number can release it. A late callback from an older swipe (an
 * approval that confirmed after the swap changed) cannot turn off the gate
 * of the swipe after it.
 */
export type PaymentGate = {
  hold: () => number;
  release: (holder: number) => void;
};

export const createPaymentGate = (
  setOn: (on: boolean) => void,
): PaymentGate => {
  let latest = 0;
  return {
    hold: () => {
      latest++;
      setOn(true);
      return latest;
    },
    release: holder => {
      if (holder === latest) {
        setOn(false);
      }
    },
  };
};

/**
 * An approval that confirmed after the swap changed has nothing left to do,
 * but it set the create-tx spinner when it came back from the approve screen.
 * Clear that spinner unless an offer is selected again: that offer's own
 * checkout set the spinner and clears it when it is done.
 */
export const shouldClearCreateTxAfterStaleApproval = ({
  isMounted,
  hasSelectedOffer,
}: {
  isMounted: boolean;
  hasSelectedOffer: boolean;
}): boolean => isMounted && !hasSelectedOffer;
