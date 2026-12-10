import {
  createPaymentGate,
  shouldClearCreateTxAfterStaleApproval,
} from './payment-gate';

describe('createPaymentGate', () => {
  it('turns the gate on for a swipe and off when that swipe releases it', () => {
    const setOn = jest.fn();
    const gate = createPaymentGate(setOn);
    const swipe = gate.hold();
    expect(setOn).toHaveBeenLastCalledWith(true);
    gate.release(swipe);
    expect(setOn).toHaveBeenLastCalledWith(false);
  });

  it('keeps the gate on when an older swipe releases it late', () => {
    const setOn = jest.fn();
    const gate = createPaymentGate(setOn);
    // Approval swipe, then the swap changed and the user slid again
    const approvalSwipe = gate.hold();
    const paySwipe = gate.hold();
    setOn.mockClear();
    gate.release(approvalSwipe);
    expect(setOn).not.toHaveBeenCalled();
    gate.release(paySwipe);
    expect(setOn).toHaveBeenCalledWith(false);
  });

  it('covers the approval branch: held on the swipe, released on a cancel', () => {
    const states: boolean[] = [];
    const gate = createPaymentGate(on => states.push(on));
    const swipe = gate.hold();
    // Approval prompt dismissed without approving
    gate.release(swipe);
    expect(states).toEqual([true, false]);
  });
});

describe('shouldClearCreateTxAfterStaleApproval', () => {
  it('clears the spinner when the swap changed and no offer is selected', () => {
    expect(
      shouldClearCreateTxAfterStaleApproval({
        isMounted: true,
        hasSelectedOffer: false,
      }),
    ).toBe(true);
  });

  it("leaves the spinner to a newer offer's checkout", () => {
    expect(
      shouldClearCreateTxAfterStaleApproval({
        isMounted: true,
        hasSelectedOffer: true,
      }),
    ).toBe(false);
  });

  it('does nothing once the screen is gone', () => {
    expect(
      shouldClearCreateTxAfterStaleApproval({
        isMounted: false,
        hasSelectedOffer: false,
      }),
    ).toBe(false);
  });
});
