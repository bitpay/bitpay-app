import React from 'react';
import {act, fireEvent, render} from '@test/render';
import WalletConnectConnections from './WalletConnectConnections';

let mockNativeSearchBar = false;
const mockNavigation = {
  navigate: jest.fn(),
  setOptions: jest.fn(),
  setParams: jest.fn(),
};

const session = (name: string) => ({
  topic: name,
  pairingTopic: name,
  namespaces: {},
  peer: {metadata: {name, url: `https://${name}.test`, icons: []}},
});

const mockState = {
  APP: {defaultAltCurrency: {isoCode: 'USD'}},
  WALLET: {keys: {}},
  WALLET_CONNECT_V2: {
    sessions: [session('Uniswap'), session('OpenSea')],
    requests: [],
  },
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: undefined}),
  useTheme: () => ({dark: false, colors: {text: 'black', border: 'gray'}}),
}));

jest.mock('../../../utils/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector(mockState),
}));

jest.mock('../../utils/nativeSearchBar', () => ({
  ...jest.requireActual('../../utils/nativeSearchBar'),
  hasNativeSearchBar: () => mockNativeSearchBar,
}));

const lastHeaderOptions = () =>
  mockNavigation.setOptions.mock.calls.slice(-1)[0][0];

describe('WalletConnectConnections', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNativeSearchBar = false;
  });

  it('filters the connections with the search box', () => {
    const {getByTestId, getByText, queryByText} = render(
      <WalletConnectConnections />,
    );
    const input = getByTestId('wallet-connect-search-input');

    fireEvent.changeText(input, 'uni');
    expect(getByText('Uniswap')).toBeTruthy();
    expect(queryByText('OpenSea')).toBeNull();
    expect(queryByText('No Results')).toBeNull();

    fireEvent.changeText(input, 'zzz');
    expect(getByText('No Results')).toBeTruthy();
    expect(getByText('Disconnect All')).toBeTruthy();
  });

  it('uses the system search bar on iOS 26', () => {
    mockNativeSearchBar = true;
    const {getByText, queryByTestId, queryByText} = render(
      <WalletConnectConnections />,
    );

    expect(queryByTestId('wallet-connect-search-input')).toBeNull();
    expect(getByText('Disconnect All')).toBeTruthy();

    act(() =>
      lastHeaderOptions().headerSearchBarOptions.onChangeText({
        nativeEvent: {text: 'sea'},
      }),
    );
    expect(getByText('OpenSea')).toBeTruthy();
    expect(queryByText('Uniswap')).toBeNull();
    // It would also disconnect the sessions the search hides.
    expect(queryByText('Disconnect All')).toBeNull();

    act(() => lastHeaderOptions().headerSearchBarOptions.onCancelButtonPress());
    expect(getByText('Uniswap')).toBeTruthy();
    expect(getByText('Disconnect All')).toBeTruthy();
  });

  it.each([false, true])(
    'opens the connect screen from the header (native header: %s)',
    native => {
      mockNativeSearchBar = native;
      render(<WalletConnectConnections />);

      const {getByTestId} = render(lastHeaderOptions().headerRight());
      fireEvent.press(getByTestId('wallet-connect-add-connection-button'));

      expect(mockNavigation.navigate).toHaveBeenCalledWith(
        'WalletConnectRoot',
        {},
      );
    },
  );
});
