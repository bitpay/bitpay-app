import React from 'react';
import {act, fireEvent, render} from '@test/render';
import {usePreventRemove} from '@react-navigation/native';
import type {ButtonState} from '../../../components/button/Button';
import AmountScreen from './AmountScreen';

type BackEvent = {preventDefault: () => void};

const mockNavigation = {
  addListener: jest.fn((_event: string, _listener: (e: BackEvent) => void) =>
    jest.fn(),
  ),
  navigate: jest.fn(),
  setOptions: jest.fn(),
};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (key: string) => key}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  usePreventRemove: jest.fn(),
}));

jest.mock('../../../components/amount/Amount', () => {
  const {Pressable} = require('react-native');
  return {
    __esModule: true,
    default: ({onSubmit}: {onSubmit: (amount: string) => void}) => (
      <Pressable testID="amount-continue" onPress={() => onSubmit('500')} />
    ),
  };
});

jest.mock('../../../components/button/Button', () => {
  const {Pressable, Text} = require('react-native');
  return {
    __esModule: true,
    default: ({
      children,
      onPress,
    }: React.PropsWithChildren<{onPress: () => void}>) => (
      <Pressable onPress={onPress}>
        <Text>{children}</Text>
      </Pressable>
    ),
  };
});

const renderScreen = (
  onAmountSelected: (
    amount: string,
    setButtonState: (state: ButtonState) => void,
  ) => void,
) =>
  render(
    <AmountScreen
      navigation={mockNavigation as any}
      route={
        {
          key: 'Amount',
          name: 'Amount',
          params: {onAmountSelected, sendMaxEnabled: true, chain: 'eth'},
        } as any
      }
    />,
  );

const getBeforeRemove = () =>
  mockNavigation.addListener.mock.calls.find(
    ([event]) => event === 'beforeRemove',
  )![1];

const pressSendMax = () => {
  const {headerRight} = mockNavigation.setOptions.mock.lastCall![0];
  fireEvent.press(render(headerRight()).getByText('Send Max'));
};

describe('AmountScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not start another proposal or let the user leave while one is loading', () => {
    const onAmountSelected = jest.fn((_amount, setButtonState) =>
      setButtonState('loading'),
    );
    const {getByTestId} = renderScreen(onAmountSelected);

    fireEvent.press(getByTestId('amount-continue'));
    fireEvent.press(getByTestId('amount-continue'));
    pressSendMax();

    expect(onAmountSelected).toHaveBeenCalledTimes(1);
    expect(usePreventRemove).toHaveBeenLastCalledWith(
      true,
      expect.any(Function),
    );
  });

  it('keeps the user on the screen when back is handled before the loading state renders', () => {
    const backEvent = {preventDefault: jest.fn()};
    const {getByTestId} = renderScreen((_amount, setButtonState) => {
      setButtonState('loading');
      getBeforeRemove()(backEvent);
    });

    fireEvent.press(getByTestId('amount-continue'));

    expect(backEvent.preventDefault).toHaveBeenCalled();
  });

  it('lets the user leave and try again once the proposal fails', () => {
    let setButtonState: (state: ButtonState) => void = () => undefined;
    const onAmountSelected = jest.fn((_amount, _setButtonState) => {
      setButtonState = _setButtonState;
      _setButtonState('loading');
    });
    const {getByTestId} = renderScreen(onAmountSelected);

    fireEvent.press(getByTestId('amount-continue'));
    act(() => setButtonState('failed'));
    act(() => setButtonState(null));

    expect(usePreventRemove).toHaveBeenLastCalledWith(
      false,
      expect.any(Function),
    );
    const backEvent = {preventDefault: jest.fn()};
    getBeforeRemove()(backEvent);
    expect(backEvent.preventDefault).not.toHaveBeenCalled();
    fireEvent.press(getByTestId('amount-continue'));
    expect(onAmountSelected).toHaveBeenCalledTimes(2);
  });
});
