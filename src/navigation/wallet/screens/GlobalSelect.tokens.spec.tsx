import React from 'react';
import {act, fireEvent, render} from '@test/render';
import GlobalSelect from './GlobalSelect';

const tokenAddress = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const asset = {
  currencyAbbreviation: 'usdc',
  chain: 'eth',
  name: 'USD Coin',
  tokenAddress,
};
const makeWallet = (id: string, symbol: string, address?: string) => ({
  id,
  keyId: 'key',
  currencyAbbreviation: symbol,
  currencyName: symbol,
  chain: 'eth',
  network: 'livenet',
  receiveAddress: 'same-account',
  tokenAddress: address,
  balance: {
    sat: 10000000,
    fiat: 10,
    satPending: 0,
    satLocked: 0,
    satConfirmedLocked: 0,
    satSpendable: 10000000,
  },
  credentials: {walletId: id, isComplete: () => true, account: 0, n: 1, m: 1},
  isComplete: () => true,
});
const eth = makeWallet('eth', 'eth');
const token = makeWallet('existing-usdc', 'usdc', tokenAddress);
const namesake = makeWallet(
  'other-usdc',
  'usdc',
  '0x1111111111111111111111111111111111111111',
);
const key = {id: 'key', backupComplete: true, wallets: [eth, namesake, token]};
const mockState = {
  WALLET: {keys: {key}},
  APP: {
    defaultAltCurrency: {isoCode: 'USD'},
    homeCarouselConfig: [],
    hideAllBalances: false,
  },
  RATE: {rates: {}},
};
const mockDispatch = jest.fn(() => 1e-18);

jest.mock('@shopify/flash-list', () => {
  const {createElement, Fragment} = require('react');
  return {
    FlashList: ({data, renderItem}: any) =>
      createElement(
        Fragment,
        null,
        data.map((item: any, index: number) =>
          createElement(Fragment, {key: index}, renderItem({item, index})),
        ),
      ),
  };
});
jest.mock('@/components/list/GlobalSelectRow', () => {
  const {createElement} = require('react');
  const {Pressable} = require('react-native');
  return ({item, emit}: any) =>
    createElement(Pressable, {
      testID: 'pick-' + item.currencyAbbreviation,
      onPress: () => emit(item),
    });
});
jest.mock('@/components/chain-search/ChainSearch', () => () => null);
jest.mock('@/utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (select: any) => select(mockState),
  useLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));
jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({t: (s: string) => s}),
}));
jest.mock('@/contexts', () => ({
  ...jest.requireActual('@/contexts'),
  useOngoingProcess: () => ({
    showOngoingProcess: jest.fn(),
    hideOngoingProcess: jest.fn(),
  }),
  useTokenContext: () => ({tokenOptionsByAddress: {}}),
}));

it.each(['buy', 'swapTo'] as const)(
  'reuses an existing USDC wallet in the %s picker',
  async context => {
    const dismiss = jest.fn();
    const {getByTestId} = render(
      <GlobalSelect
        useAsModal
        modalContext={context}
        route={{params: {}} as any}
        navigation={{} as any}
        customToSelectCurrencies={[asset]}
        globalSelectOnDismiss={dismiss}
      />,
    );
    await act(async () => {
      fireEvent.press(getByTestId('pick-usdc'));
    });
    expect(dismiss).toHaveBeenCalledTimes(1);
    const [selected, create] = dismiss.mock.calls[0];
    expect({
      selectedId: selected?.id,
      createAddress: create?.currency?.tokenAddress,
    }).toEqual({selectedId: token.id, createAddress: undefined});
  },
);
