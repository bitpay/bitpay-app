import React from 'react';
import {AppState, AppStateStatus} from 'react-native';
import {act, fireEvent, render} from '@test/render';
import BoxInput, {IconContainer} from './BoxInput';

describe('BoxInput', () => {
  let onAppStateChange: (status: AppStateStatus) => void = () => {};

  beforeEach(() => {
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_, handler) => {
        onAppStateChange = handler;
        return {remove: jest.fn()};
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('clears a password input when the app goes to the background', () => {
    const onChangeText = jest.fn();
    render(
      <BoxInput type="password" value="4111" onChangeText={onChangeText} />,
    );

    act(() => onAppStateChange('background'));

    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('keeps a password input through an inactive within 20 seconds of focusing it', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    const onChangeText = jest.fn();
    const {getByTestId} = render(
      <BoxInput
        testID="password"
        type="password"
        value="4111"
        onChangeText={onChangeText}
      />,
    );

    fireEvent(getByTestId('password'), 'focus');
    now.mockReturnValue(20999);
    act(() => onAppStateChange('inactive'));

    expect(onChangeText).not.toHaveBeenCalled();

    now.mockReturnValue(21000);
    act(() => onAppStateChange('inactive'));

    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('clears a just-focused password input when the app goes to the background', () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const onChangeText = jest.fn();
    const {getByTestId} = render(
      <BoxInput
        testID="password"
        type="password"
        value="4111"
        onChangeText={onChangeText}
      />,
    );

    fireEvent(getByTestId('password'), 'focus');
    act(() => onAppStateChange('background'));

    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('keeps one subscription across renders and clears with the latest handler', () => {
    const firstOnChangeText = jest.fn();
    const latestOnChangeText = jest.fn();
    const {rerender} = render(
      <BoxInput
        type="password"
        value="4111"
        onChangeText={firstOnChangeText}
      />,
    );
    jest.mocked(AppState.addEventListener).mockClear();
    rerender(
      <BoxInput
        type="password"
        value="41111"
        onChangeText={latestOnChangeText}
      />,
    );

    act(() => onAppStateChange('background'));

    expect(AppState.addEventListener).not.toHaveBeenCalled();
    expect(firstOnChangeText).not.toHaveBeenCalled();
    expect(latestOnChangeText).toHaveBeenCalledWith('');
  });

  it('keeps a regular input when the app goes to the background', () => {
    const onChangeText = jest.fn();
    render(<BoxInput value="satoshi" onChangeText={onChangeText} />);

    act(() => onAppStateChange('background'));

    expect(onChangeText).not.toHaveBeenCalled();
  });

  it('turns off autocorrect and spell check on a password input, hidden or revealed', () => {
    const {getByTestId, UNSAFE_getByType} = render(
      <BoxInput
        type="password"
        testID="password-input"
        autoCorrect
        spellCheck
      />,
    );

    expect(getByTestId('password-input').props).toMatchObject({
      secureTextEntry: true,
      autoCorrect: false,
      spellCheck: false,
    });

    fireEvent.press(UNSAFE_getByType(IconContainer));

    expect(getByTestId('password-input').props).toMatchObject({
      secureTextEntry: false,
      autoCorrect: false,
      spellCheck: false,
    });
  });

  it('keeps autocorrect on a regular input', () => {
    const {getByTestId} = render(<BoxInput testID="input" autoCorrect />);

    expect(getByTestId('input').props.autoCorrect).toBe(true);
  });
});
