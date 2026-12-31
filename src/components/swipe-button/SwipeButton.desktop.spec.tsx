import React from 'react';
import {act, fireEvent, render} from '@test/render';
import SwipeButton from './SwipeButton';

jest.mock('../../constants', () => ({
  ...jest.requireActual('../../constants'),
  IS_DESKTOP: true,
}));

describe('SwipeButton on desktop', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('confirms once until the payment settles', async () => {
    let settle = () => {};
    const onSwipeComplete = jest.fn(
      () => new Promise<void>(resolve => (settle = resolve)),
    );
    const {getByTestId} = render(
      <SwipeButton title="Send" onSwipeComplete={onSwipeComplete} />,
    );
    const click = () => fireEvent.press(getByTestId('click-to-confirm-button'));

    click();
    act(() => jest.advanceTimersByTime(5000));
    click();
    expect(onSwipeComplete).toHaveBeenCalledTimes(1);

    await act(async () => settle());
    click();
    expect(onSwipeComplete).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    click();
    expect(onSwipeComplete).toHaveBeenCalledTimes(2);
  });

  it('does not confirm while disabled', () => {
    const onSwipeComplete = jest.fn();
    const {getByTestId} = render(
      <SwipeButton title="Send" disabled onSwipeComplete={onSwipeComplete} />,
    );
    fireEvent.press(getByTestId('click-to-confirm-button'));
    expect(onSwipeComplete).not.toHaveBeenCalled();
  });
});
