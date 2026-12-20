import React from 'react';
import {FlatList} from 'react-native';
import {act, fireEvent, render} from '@testing-library/react-native';
import {StackRouter} from '@react-navigation/native';
import SelectCrypto from './SelectCrypto';
import {getCoinCatalog} from '../../store/watchlist/coin-registry';
import {tokenManager} from '../../managers/TokenManager';
import {fetchAssetMetadata} from '../../store/watchlist/asset-metadata';
import {PriceAlerts} from '../../store/watchlist/price-alerts';
import type {WatchlistState} from '../../store/watchlist/watchlist.models';
import {addCoinFromUi, openPriceAlert} from './watchlistUi.effects';

let mockItems: any[] = [];
const mockNavigation = {
  dispatch: jest.fn(),
  goBack: jest.fn(),
  setOptions: jest.fn(),
};
const mockDispatch = jest.fn((action: any) =>
  action.type === 'ADD' ? true : action,
);
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
}));
jest.mock('../../contexts', () => ({
  useTheme: () => ({dark: false, colors: {background: 'white'}}),
}));
jest.mock('../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: any) => selector({WATCHLIST: {items: mockItems}}),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (text: string) => text}),
}));
jest.mock('../../constants/SupportedCurrencyOptions', () => ({
  ...jest.requireActual('../../constants/SupportedCurrencyOptions'),
  SupportedCurrencyOptions: [
    {currencyName: 'Ethereum', currencyAbbreviation: 'eth', chain: 'eth'},
    {currencyName: 'Bitcoin', currencyAbbreviation: 'btc', chain: 'btc'},
  ],
}));
jest.mock('../../store/watchlist/asset-metadata', () => ({
  ...jest.requireActual('../../store/watchlist/asset-metadata'),
  fetchAssetMetadata: jest.fn(),
}));
jest.mock('./watchlistRows', () => ({watchlistImage: () => ''}));
jest.mock('./watchlistUi.effects', () => ({
  addCoinFromUi: jest.fn(() => ({type: 'ADD'})),
  openPriceAlert: jest.fn(() => ({type: 'OPEN'})),
}));
jest.mock('../../store/wallet/effects/rates/rates', () => ({
  startGetRates: () => ({type: 'RATES'}),
}));
jest.mock('../../components/currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));
jest.mock('../../components/modal/close/Close', () => () => null);
jest.mock('../../components/styled/Text', () => {
  const {Text} = require('react-native');
  return {HeaderTitle: Text, BaseText: Text, H4: Text};
});
jest.mock('../../components/base/TouchableOpacity', () => ({
  TouchableOpacity: require('react-native').TouchableOpacity,
}));
jest.mock('../../components/chain-search/ChainSearch', () => {
  const ReactLib = require('react');
  const {TextInput} = require('react-native');
  return (props: any) =>
    ReactLib.createElement(TextInput, {
      ...props,
      onChangeText: props.setSearchVal,
      testID: 'search',
    });
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(fetchAssetMetadata).mockResolvedValue(undefined);
  mockItems = [];
  tokenManager.clear();
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('keeps the picker below the safe area when opened and reopened', () => {
  const insets = jest
    .spyOn(
      jest.requireMock('react-native-safe-area-context'),
      'useSafeAreaInsets',
    )
    .mockReturnValue({top: 62, left: 0, right: 0, bottom: 34});
  const first = render(<SelectCrypto />);
  expect(first.toJSON()).toHaveProperty('props.style.paddingTop', 62);
  fireEvent.press(first.getByLabelText('Close'));
  first.unmount();

  const reopened = render(<SelectCrypto />);
  expect(reopened.toJSON()).toHaveProperty('props.style.paddingTop', 62);
  insets.mockReturnValue({top: 0, left: 62, right: 62, bottom: 21});
  reopened.rerender(<SelectCrypto />);
  expect(reopened.toJSON()).toHaveProperty(
    'props.style',
    expect.objectContaining({
      paddingTop: 0,
      paddingLeft: 62,
      paddingRight: 62,
      paddingBottom: 21,
    }),
  );
});

it('renders a modal title and close control, with ticker-safe search input', () => {
  const view = render(<SelectCrypto />);
  expect(view.getByText('Select Crypto')).toBeTruthy();
  expect(view.getByTestId('search').props).toMatchObject({
    autoCorrect: false,
    autoCapitalize: 'none',
  });
  fireEvent.press(view.getByLabelText('Close'));
  expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
  expect(mockNavigation.dispatch).not.toHaveBeenCalled();
  expect(addCoinFromUi).not.toHaveBeenCalled();
});

it.each([false, true])(
  'lands on one Watchlist after a pick (already in stack: %s)',
  alreadyOpen => {
    const view = render(<SelectCrypto />);
    fireEvent.press(view.getByLabelText('Bitcoin BTC'));
    fireEvent.press(view.getByLabelText('Bitcoin BTC'));
    expect(addCoinFromUi).toHaveBeenCalledTimes(1);
    expect(addCoinFromUi).toHaveBeenCalledWith(
      expect.objectContaining({id: 'coin:btc', selector: {coin: 'btc'}}),
      'GlobalSelect',
    );
    expect(jest.mocked(addCoinFromUi).mock.calls[0][0]).not.toHaveProperty(
      'displayKey',
    );
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    expect(mockNavigation.dispatch).toHaveBeenCalledTimes(1);

    const router = StackRouter({});
    const options = {
      routeNames: ['Tabs', 'Watchlist', 'WatchlistSelectCrypto'],
      routeParamList: {},
      routeGetIdList: {},
    };
    const picker = router.getRehydratedState(
      {
        routes: [
          {name: 'Tabs'},
          ...(alreadyOpen ? [{name: 'Watchlist'}] : []),
          {name: 'WatchlistSelectCrypto'},
        ],
      },
      options,
    );
    const result = router.getStateForAction(
      picker,
      mockNavigation.dispatch.mock.calls[0][0],
      options,
    )!;
    expect(result.routes.map(route => route.name)).toEqual([
      'Tabs',
      'Watchlist',
    ]);
    expect(result.index).toBe(1);
    if (alreadyOpen) expect(result.routes[1].key).toBe(picker.routes[1].key);
    expect(result.routes[0].key).toBe(picker.routes[0].key);
  },
);

it('keeps the picker open without prompting if the add is rejected', () => {
  const view = render(<SelectCrypto />);
  mockDispatch.mockReturnValueOnce(false);
  fireEvent.press(view.getByLabelText('Bitcoin BTC'));
  act(() => jest.runOnlyPendingTimers());
  expect(mockNavigation.goBack).not.toHaveBeenCalled();
  expect(mockNavigation.dispatch).not.toHaveBeenCalled();
  expect(openPriceAlert).not.toHaveBeenCalled();
});

it('shows No Results for an unmatched search and restores browse when cleared', () => {
  const view = render(<SelectCrypto />);
  expect(view.queryByText('No Results')).toBeNull();
  expect(view.getByLabelText('Bitcoin BTC')).toBeTruthy();
  fireEvent.changeText(view.getByTestId('search'), 'no-such-coin');
  expect(view.getByText('No Results')).toBeTruthy();
  expect(view.queryByLabelText('Bitcoin BTC')).toBeNull();
  fireEvent.changeText(view.getByTestId('search'), '');
  expect(view.queryByText('No Results')).toBeNull();
  expect(view.getByLabelText('Bitcoin BTC')).toBeTruthy();
});

const loadPagedTokens = () => {
  const tokens = Array.from({length: 225}, (_, i) => ({
    address: '0x' + i.toString(16).padStart(40, '0'),
    name: 'Test token ' + i,
    symbol: 'TEST' + i,
    decimals: 18,
  }));
  tokenManager.setTokenOptions({
    tokenDataByAddress: {},
    tokenOptionsByAddress: Object.fromEntries(
      tokens.map(token => [token.address + '_e', token]),
    ),
  });
};

it.each(['', 'test'])(
  'keeps page two and the scroll position after an unchanged alert sync (query "%s")',
  async query => {
    loadPagedTokens();
    mockItems = [getCoinCatalog().fromSelector({coin: 'btc'})!];
    let state: WatchlistState = {
      items: mockItems,
      contexts: {},
      priceAlertsEnabled: true,
      permissionPromptShown: false,
      permissionAllowed: false,
    };
    const listAlerts = jest.fn(async () => ({
      registration: {registered: false as const},
      alerts: [],
    }));
    const service = new PriceAlerts({
      read: () => state,
      write: value => {
        state = value;
        mockItems = value.items;
      },
      catalog: getCoinCatalog,
      getBrazeDeviceId: async () => null,
      environment: () => ({context: 'a', pushEnabled: false, currency: 'USD'}),
      api: () => ({
        list: listAlerts,
        register: jest.fn(),
        remove: jest.fn(),
        save: jest.fn(),
      }),
    });
    const scroll = jest
      .spyOn(FlatList.prototype, 'scrollToOffset')
      .mockImplementation(() => {});
    const original = mockItems;
    const view = render(<SelectCrypto />);
    const list = view.UNSAFE_getByType(FlatList);
    if (query) fireEvent.changeText(view.getByTestId('search'), query);
    act(() => list.props.onEndReached());
    const secondPage = list.props.data;
    expect(secondPage).toHaveLength(200);
    scroll.mockClear();
    await act(async () => {
      await service.sync();
    });
    expect(listAlerts).toHaveBeenCalledTimes(1);
    expect(mockItems).toEqual(original);
    view.rerender(<SelectCrypto />);
    expect(list.props.data).toHaveLength(200);
    expect(list.props.data).toBe(secondPage);
    expect(scroll).not.toHaveBeenCalled();

    mockItems = [getCoinCatalog().fromSelector({coin: 'eth'})!];
    view.rerender(<SelectCrypto />);
    expect(list.props.data).toHaveLength(100);
    expect(scroll).toHaveBeenCalledWith({offset: 0, animated: false});
  },
);

it('pages browse and search independently while keeping later tokens searchable', () => {
  loadPagedTokens();
  const view = render(<SelectCrypto />);
  const list = view.UNSAFE_getByType(FlatList);
  const more = () => act(() => list.props.onEndReached());
  const search = (text: string) =>
    fireEvent.changeText(view.getByTestId('search'), text);

  expect(list.props.data).toHaveLength(100);
  more();
  expect(list.props.data).toHaveLength(200);
  more();
  more();
  expect(list.props.data).toHaveLength(227);
  expect(
    new Set(list.props.data.map((row: any) => row.coin.displayKey)).size,
  ).toBe(227);

  search('test');
  expect(list.props.data).toHaveLength(100);
  more();
  expect(list.props.data).toHaveLength(200);
  search('TEST224');
  expect(view.getByText('Test token 224')).toBeTruthy();
  expect(list.props.data).toHaveLength(1);
  search('');
  expect(list.props.data).toHaveLength(100);
  search('test');
  expect(list.props.data).toHaveLength(100);
});

it('requests the full metadata on open and applies it to the loaded catalog', async () => {
  jest.mocked(fetchAssetMetadata).mockResolvedValue({
    'native:btc': {marketCapUsd: 200, isStableCoin: false},
    'native:eth': {marketCapUsd: 100, isStableCoin: false},
  });
  const view = render(<SelectCrypto />);
  const names = () =>
    view.getAllByRole('button').map(row => row.props.accessibilityLabel);
  expect(names()).toEqual(['Close', 'Ethereum ETH', 'Bitcoin BTC']);
  await act(async () => {
    await Promise.resolve();
  });
  expect(names()).toEqual(['Close', 'Bitcoin BTC', 'Ethereum ETH']);
  fireEvent.changeText(view.getByTestId('search'), ' eth ');
  expect(names()).toEqual(['Close', 'Ethereum ETH']);
  expect(fetchAssetMetadata).toHaveBeenCalledTimes(1);
  expect(fetchAssetMetadata).toHaveBeenCalledWith('all');
});

it('dims only the watched contract and lets the other token with the same ticker be selected', () => {
  tokenManager.setTokenOptions({
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xa_e': {
        name: 'First',
        symbol: 'SAME',
        address: '0xa',
        decimals: 18,
        logoURI: 'a.png',
      },
      '0xb_m': {
        name: 'Second',
        symbol: 'SAME',
        address: '0xb',
        decimals: 18,
        logoURI: 'b.png',
      },
    },
  });
  mockItems = [
    getCoinCatalog().fromSelector({chain: 'eth', tokenAddress: '0xa'}),
  ];
  const view = render(<SelectCrypto />);
  expect(view.queryByText('On Watchlist')).toBeNull();
  expect(view.queryByText('First')).toBeNull();
  fireEvent.changeText(view.getByTestId('search'), 'same');
  expect(view.getAllByText('On Watchlist')).toHaveLength(1);
  const buttons = view
    .getAllByRole('button')
    .filter(button => button.props.accessibilityState?.disabled);
  expect(buttons).toHaveLength(1);
  for (const button of buttons) fireEvent.press(button);
  expect(addCoinFromUi).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Second'));
  expect(addCoinFromUi).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'token:matic:0xb',
      selector: {chain: 'matic', tokenAddress: '0xb'},
    }),
    'GlobalSelect',
  );
  const list = view.UNSAFE_getByType(require('react-native').FlatList);
  expect(
    new Set(list.props.data.map((entry: any) => list.props.keyExtractor(entry)))
      .size,
  ).toBe(2);
});

it('dims a renamed token through its exact contract even when the stored ticker differs', () => {
  tokenManager.setTokenOptions({
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xa_e': {name: 'Renamed', symbol: 'NEW', address: '0xa', decimals: 18},
    },
  });
  mockItems = [
    {
      id: 'coin:old',
      name: 'Original',
      symbol: 'OLD',
      image: {uri: ''},
      selector: {chain: 'eth', tokenAddress: '0xa'},
    },
  ];
  const view = render(<SelectCrypto />);
  expect(view.queryByText('Renamed')).toBeNull();
  fireEvent.changeText(view.getByTestId('search'), 'renamed');
  expect(view.getByText('On Watchlist')).toBeTruthy();
  expect(
    view
      .getAllByRole('button')
      .some(button => button.props.accessibilityState?.disabled),
  ).toBe(true);
});

it('rebuilds the picker and marks an equivalent market watched when metadata arrives after the token list', async () => {
  tokenManager.setTokenOptions({
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xa_e': {
        name: 'Main Coin',
        symbol: 'COIN',
        address: '0xa',
        decimals: 18,
      },
      '0xb_m': {
        name: 'Coin on Polygon',
        symbol: 'COIN.M',
        address: '0xb',
        decimals: 18,
      },
    },
  });
  mockItems = [
    getCoinCatalog().fromSelector({chain: 'matic', tokenAddress: '0xb'}),
  ];
  const market = {
    marketId: 'one-market',
    marketCapUsd: 123,
    isStableCoin: false,
  };
  jest.mocked(fetchAssetMetadata).mockResolvedValue({
    'token:eth:0xa': market,
    'token:matic:0xb': market,
  });
  const view = render(<SelectCrypto />);
  expect(view.getByText('Main Coin')).toBeTruthy();
  await act(async () => {
    await Promise.resolve();
  });
  expect(view.queryByText('Main Coin')).toBeNull();
  fireEvent.changeText(view.getByTestId('search'), 'coin.m');
  expect(view.getByText('Main Coin')).toBeTruthy();
  expect(view.getByText('On Watchlist')).toBeTruthy();
  expect(view.queryByText('Coin on Polygon')).toBeNull();
});

it('reuses the picker index across opens and refreshes it for new tokens or market data', async () => {
  const flatList = require('react-native').FlatList;
  const first = render(<SelectCrypto />);
  const initial = first.UNSAFE_getByType(flatList).props.data;
  first.unmount();

  mockItems = [initial[0].coin];
  const reopened = render(<SelectCrypto />);
  const list = reopened.UNSAFE_getByType(flatList);
  expect(list.props.data[0]).toBe(initial[1]);
  fireEvent.changeText(reopened.getByTestId('search'), initial[0].coin.symbol);
  expect(list.props.data[0].watched).toBe(true);
  expect(list.props.data[0].terms).toBe(initial[0].terms);
  expect(initial[0].watched).toBe(false);
  reopened.unmount();

  mockItems = [];
  tokenManager.setTokenOptions({
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xaaa_e': {name: 'Added', symbol: 'ADD', address: '0xaaa', decimals: 18},
    },
  });
  jest.mocked(fetchAssetMetadata).mockResolvedValue({
    'token:eth:0xaaa': {marketCapUsd: 999, isStableCoin: false},
  });
  const refreshed = render(<SelectCrypto />);
  const current = refreshed.UNSAFE_getByType(flatList);
  expect(current.props.data.map((row: any) => row.coin.symbol)).toContain(
    'ADD',
  );
  expect(current.props.data[0].coin.symbol).not.toBe('ADD');
  await act(async () => {
    await Promise.resolve();
  });
  expect(current.props.data[0].coin.symbol).toBe('ADD');
});

it('keeps a rehypothecated token searchable and selectable when fewer than 20 other assets are available', async () => {
  tokenManager.setTokenOptions({
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xabc_e': {
        name: 'Lido Staked Ether',
        symbol: 'STETH',
        address: '0xabc',
        decimals: 18,
      },
    },
  });
  jest.mocked(fetchAssetMetadata).mockResolvedValue({
    'token:eth:0xabc': {
      marketId: 'staked-ether',
      marketCapUsd: 500,
      isStableCoin: false,
      isRehypothecated: true,
    },
  });
  const view = render(<SelectCrypto />);
  expect(view.getByText('Lido Staked Ether')).toBeTruthy();
  await act(async () => {
    await Promise.resolve();
  });
  expect(view.queryByText('Lido Staked Ether')).toBeNull();
  expect(view.getByText('Ethereum')).toBeTruthy();

  const search = view.getByTestId('search');
  fireEvent.changeText(search, 'steth');
  expect(view.getByText('Lido Staked Ether')).toBeTruthy();
  fireEvent.changeText(search, '');
  expect(view.queryByText('Lido Staked Ether')).toBeNull();
  fireEvent.changeText(search, 'lido');
  fireEvent.press(view.getByText('Lido Staked Ether'));
  expect(addCoinFromUi).toHaveBeenCalledWith(
    expect.objectContaining({selector: {chain: 'eth', tokenAddress: '0xabc'}}),
    'GlobalSelect',
  );
});
