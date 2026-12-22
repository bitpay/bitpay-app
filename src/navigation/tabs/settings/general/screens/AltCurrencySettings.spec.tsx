import React from 'react';
import {act, fireEvent, render} from '@test/render';
import AltCurrencySettings from './AltCurrencySettings';

let mockNativeSearchBar = false;
const mockNavigation = {
  setOptions: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn(),
};

const USD = {isoCode: 'USD', name: 'US Dollar'};
const EUR = {isoCode: 'EUR', name: 'Euro'};
const JPY = {isoCode: 'JPY', name: 'Japanese Yen'};

const mockState = {
  APP: {
    altCurrencyList: [USD, EUR, JPY],
    defaultAltCurrency: USD,
    recentDefaultAltCurrency: [USD],
  },
  PORTFOLIO: {},
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
}));

jest.mock('../../../../../utils/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../../../contexts', () => ({
  ...jest.requireActual('../../../../../contexts'),
  useOngoingProcess: () => ({
    showOngoingProcess: jest.fn(),
    hideOngoingProcess: jest.fn(),
  }),
}));

jest.mock('../../../../utils/nativeSearchBar', () => ({
  ...jest.requireActual('../../../../utils/nativeSearchBar'),
  hasNativeSearchBar: () => mockNativeSearchBar,
}));

const lastHeaderOptions = () =>
  mockNavigation.setOptions.mock.calls.slice(-1)[0][0];

const renderReadyScreen = () => {
  const screen = render(<AltCurrencySettings />);
  const [, onTransitionEnd] = mockNavigation.addListener.mock.calls[0];
  act(() => onTransitionEnd({data: {closing: false}}));
  return screen;
};

describe('AltCurrencySettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNavigation.addListener.mockReturnValue(jest.fn());
    mockNativeSearchBar = false;
  });

  it('shows the sections once the transition ends', () => {
    const {getByText} = renderReadyScreen();

    expect(getByText('Recently Selected')).toBeTruthy();
    expect(getByText('Currencies')).toBeTruthy();
    expect(getByText('Euro')).toBeTruthy();
  });

  it('filters by name or code with the search box', () => {
    const {getByTestId, getByText, queryByText} = renderReadyScreen();
    const input = getByTestId('alt-currency-search-input');

    fireEvent.changeText(input, 'yen');
    expect(getByText('Japanese Yen')).toBeTruthy();
    expect(queryByText('Euro')).toBeNull();
    expect(queryByText('Currencies')).toBeNull();

    fireEvent.changeText(input, 'eur');
    expect(getByText('Euro')).toBeTruthy();

    fireEvent.changeText(input, 'zzz');
    expect(getByText(/find a match/)).toBeTruthy();

    fireEvent.changeText(input, '');
    expect(getByText('Currencies')).toBeTruthy();
  });

  it('uses the system search bar on iOS 26', () => {
    mockNativeSearchBar = true;
    const {getByText, queryByTestId, queryByText} = renderReadyScreen();

    expect(queryByTestId('alt-currency-search-input')).toBeNull();
    const {headerSearchBarOptions} = lastHeaderOptions();
    expect(headerSearchBarOptions).toEqual(
      expect.objectContaining({
        placement: 'integrated',
        placeholder: 'Search Currency',
      }),
    );

    act(() =>
      headerSearchBarOptions.onChangeText({nativeEvent: {text: 'yen'}}),
    );
    expect(getByText('Japanese Yen')).toBeTruthy();
    expect(queryByText('Euro')).toBeNull();

    act(() => headerSearchBarOptions.onCancelButtonPress());
    expect(getByText('Euro')).toBeTruthy();
  });
});
