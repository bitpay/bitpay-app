import React from 'react';
import {StackActions} from '@react-navigation/core';
import {act, fireEvent, render} from '@test/render';
import ContactsRoot from './ContactsRoot';

const mockDispatch = jest.fn();
const mockGoBack = jest.fn();
let mockCanGoBack = true;
let mockContacts: unknown[] = [];
let mockNativeSearchBar = false;

const mockNavigation = {
  navigate: jest.fn(),
  dispatch: (...args: unknown[]) => mockDispatch(...args),
  goBack: () => mockGoBack(),
  canGoBack: () => mockCanGoBack,
  setOptions: jest.fn(),
};

jest.mock('@react-navigation/core', () => ({
  ...jest.requireActual('@react-navigation/core'),
  useNavigation: () => mockNavigation,
  useFocusEffect: (effect: () => void) => {
    const {useEffect} = require('react');
    useEffect(effect, [effect]);
  },
}));

jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({CONTACT: {list: mockContacts}}),
}));

jest.mock('../../../../components/list/ContactRow', () => ({
  __esModule: true,
  default: ({contact}: {contact: {name: string}}) => {
    const {Text} = require('react-native');
    return <Text>{contact.name}</Text>;
  },
}));

jest.mock('../../../utils/nativeSearchBar', () => ({
  ...jest.requireActual('../../../utils/nativeSearchBar'),
  hasNativeSearchBar: () => mockNativeSearchBar,
}));

const CONTACTS = [
  {
    name: 'Alice',
    address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
    coin: 'btc',
    chain: 'btc',
    network: 'livenet',
  },
  {
    name: 'Bob',
    address: '0x52908400098527886E0F7030069857D2E4169EE7',
    coin: 'eth',
    chain: 'eth',
    network: 'livenet',
  },
];

const lastHeaderOptions = () => {
  const calls = mockNavigation.setOptions.mock.calls;
  return calls[calls.length - 1][0];
};

const renderScreen = () => render(<ContactsRoot {...({} as any)} />);

describe('ContactsRoot', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanGoBack = true;
    mockNativeSearchBar = false;
  });

  it('goes back to the contacts section instead of showing an empty list', () => {
    mockContacts = [];

    const {toJSON} = renderScreen();

    expect(mockGoBack).toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(toJSON()).toBeNull();
  });

  it('opens Add Contact when there is no screen to go back to', () => {
    mockContacts = [];
    mockCanGoBack = false;

    renderScreen();

    expect(mockDispatch).toHaveBeenCalledWith(
      StackActions.replace('ContactsAdd'),
    );
    expect(mockGoBack).not.toHaveBeenCalled();
  });

  it('shows the list when there are contacts', () => {
    mockContacts = CONTACTS;

    const {getByText, getByTestId} = renderScreen();

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockGoBack).not.toHaveBeenCalled();
    expect(getByTestId('contacts-search-input')).toBeTruthy();
    expect(getByText('Alice')).toBeTruthy();
    expect(getByText('Bob')).toBeTruthy();
  });

  it('puts the add contact button in the header', () => {
    mockContacts = CONTACTS;

    renderScreen();
    const {getByTestId} = render(lastHeaderOptions().headerRight());
    fireEvent.press(getByTestId('contacts-add-contact-button'));

    expect(mockNavigation.navigate).toHaveBeenCalledWith('ContactsAdd');
  });

  it('filters the list with the search box', () => {
    mockContacts = CONTACTS;

    const {getByTestId, queryByText, getByText} = renderScreen();

    fireEvent.changeText(getByTestId('contacts-search-input'), 'ali');
    expect(getByText('Alice')).toBeTruthy();
    expect(queryByText('Bob')).toBeNull();

    fireEvent.changeText(getByTestId('contacts-search-input'), 'zzz');
    expect(getByText('No Results')).toBeTruthy();
  });

  it('uses the native header search bar on iOS 26', () => {
    mockContacts = CONTACTS;
    mockNativeSearchBar = true;

    const {queryByTestId, queryByText, getByText} = renderScreen();
    const {headerSearchBarOptions} = lastHeaderOptions();

    expect(queryByTestId('contacts-search-input')).toBeNull();
    expect(headerSearchBarOptions).toEqual(
      expect.objectContaining({
        placement: 'integrated',
        placeholder: 'Search Contacts',
      }),
    );

    act(() => {
      lastHeaderOptions().headerSearchBarOptions.onChangeText({
        nativeEvent: {text: 'bo'},
      });
    });
    expect(getByText('Bob')).toBeTruthy();
    expect(queryByText('Alice')).toBeNull();

    act(() => {
      lastHeaderOptions().headerSearchBarOptions.onCancelButtonPress();
    });
    expect(getByText('Alice')).toBeTruthy();
  });
});
