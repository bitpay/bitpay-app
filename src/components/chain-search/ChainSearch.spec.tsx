import React from 'react';
import {act, fireEvent, render} from '@testing-library/react-native';
import {AppActions} from '../../store/app';
import {SearchRoundContainer, SearchRoundInput} from '../styled/Containers';
import ChainSearch from './ChainSearch';

const mockDispatch = jest.fn();
const mockCloneDeep = jest.fn((value: unknown) => value);
let mockSelectedChainFilterOption: string | undefined;

jest.mock('../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({
      APP: {
        selectedChainFilterOption: mockSelectedChainFilterOption,
        selectedLocalChainFilterOption: undefined,
      },
    }),
}));

jest.mock('../../contexts', () => ({
  useTheme: () => ({dark: false}),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (value: string) => value,
  }),
}));

jest.mock('../../utils/object', () => ({
  ...jest.requireActual('../../utils/object'),
  cloneDeep: (value: unknown) => mockCloneDeep(value),
}));

jest.mock('../styled/Text', () => {
  const ReactLib = require('react');
  const {Text} = require('react-native');

  return {
    BaseText: ({children, ...props}: {children: React.ReactNode}) =>
      ReactLib.createElement(Text, props, children),
  };
});

jest.mock('../modal/chain-selector/ChainSelector', () => ({
  ignoreGlobalListContextList: [],
}));

jest.mock('../currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));

jest.mock('../../store/app', () => ({
  AppActions: {
    showChainSelectorModal: jest.fn(),
  },
}));

jest.mock('../../constants/WalletConnectV2', () => ({
  WC_SUPPORTED_CHAINS: {},
}));

jest.mock('../../constants/currencies', () => ({
  BitpaySupportedCoins: {},
  SUPPORTED_VM_TOKENS: [],
}));

jest.mock('@components/base/TouchableOpacity', () => {
  const ReactLib = require('react');
  const {TouchableOpacity} = require('react-native');

  return {
    TouchableOpacity: ({children, ...props}: {children: React.ReactNode}) =>
      ReactLib.createElement(TouchableOpacity, props, children),
  };
});

const searchFullList = [
  {
    chain: 'btc',
    chains: ['btc'],
    currencyAbbreviation: 'BTC',
    currencyName: 'Bitcoin',
    walletName: 'Bitcoin Wallet',
  },
  {
    chain: 'eth',
    chains: ['eth'],
    currencyAbbreviation: 'ETH',
    currencyName: 'Ethereum',
    walletName: 'Ethereum Wallet',
  },
];

const renderSearch = (
  overrides: Partial<React.ComponentProps<typeof ChainSearch>> = {},
) => {
  const props = {
    context: 'accountsettings',
    hideFilter: true,
    searchFullList,
    searchResults: [],
    searchVal: '',
    setSearchResults: jest.fn(),
    setSearchVal: jest.fn(),
    ...overrides,
  };

  return {
    ...render(<ChainSearch {...props} />),
    props,
  };
};

describe('ChainSearch', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockSelectedChainFilterOption = undefined;
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('lets the text field fill the search bar without the network filter', () => {
    const {getByLabelText, queryByText, props, UNSAFE_getByType} = renderSearch(
      {context: 'buy'},
    );
    // A content-sized wrapper prevents the input from flexing across the row.
    const bar = UNSAFE_getByType(SearchRoundContainer);
    expect(React.Children.toArray(bar.props.children)).toContainEqual(
      expect.objectContaining({type: SearchRoundInput}),
    );
    const input = getByLabelText('Search');
    expect(input).toHaveStyle({flex: 1, alignSelf: 'stretch'});
    expect(queryByText('All Networks')).toBeNull();
    fireEvent.changeText(input, 'Bitcoin Cow');
    act(() => jest.advanceTimersByTime(300));
    expect(props.setSearchVal).toHaveBeenLastCalledWith('bitcoin cow');
  });

  it('keeps the network filter independently tappable alongside the field', () => {
    const {getByLabelText, getByText} = renderSearch({hideFilter: false});
    expect(getByLabelText('Search')).toHaveStyle({
      flex: 1,
      alignSelf: 'stretch',
    });
    fireEvent.press(getByText('All Networks'));
    expect(AppActions.showChainSelectorModal).toHaveBeenCalledWith(
      expect.objectContaining({context: 'accountsettings'}),
    );
  });

  it('does not clone or publish the full list when search is inactive', () => {
    const {props} = renderSearch();

    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(props.setSearchVal).toHaveBeenCalledWith('');
    expect(mockCloneDeep).not.toHaveBeenCalled();
    expect(props.setSearchResults).not.toHaveBeenCalled();
  });

  it('preserves filtering behavior when the user searches', () => {
    const {getByLabelText, props} = renderSearch();

    act(() => {
      jest.advanceTimersByTime(300);
    });
    jest.clearAllMocks();

    fireEvent.changeText(getByLabelText('Search'), 'btc');
    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(mockCloneDeep).toHaveBeenCalledWith(searchFullList);
    expect(props.setSearchVal).toHaveBeenCalledWith('btc');
    expect(props.setSearchResults).toHaveBeenCalledWith([searchFullList[0]]);
  });

  it('cancels pending searches when its inputs change or it unmounts', () => {
    const setSearchVal = jest.fn();
    const setSearchResults = jest.fn();
    const {getByLabelText, rerender, unmount} = renderSearch({
      setSearchResults,
      setSearchVal,
    });

    fireEvent.changeText(getByLabelText('Search'), 'btc');
    rerender(
      <ChainSearch
        context="accountsettings"
        hideFilter
        searchFullList={[...searchFullList]}
        searchResults={[]}
        searchVal=""
        setSearchResults={setSearchResults}
        setSearchVal={setSearchVal}
      />,
    );

    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(setSearchVal).not.toHaveBeenCalledWith('btc');

    fireEvent.changeText(getByLabelText('Search'), 'eth');
    unmount();

    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(setSearchVal).not.toHaveBeenCalledWith('eth');
    expect(setSearchResults).not.toHaveBeenCalled();
  });
});
