import React from 'react';
import {render} from '@testing-library/react-native';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import {Analytics} from '../../store/analytics/analytics.effects';
import {buildCoinCatalog} from '../../store/watchlist/coins';
import type {ExchangeRateLink} from './exchangeRateLink';
import {useExchangeRateLink} from './useExchangeRateLink';

const empty = {tokenOptionsByAddress: {}, tokenDataByAddress: {}};
const catalog = buildCoinCatalog(SupportedCurrencyOptions, empty);
let mockCatalog = catalog;
const mockDispatch = jest.fn();
const navigate = jest.fn();
const navigation = {setParams: jest.fn(), getParent: () => ({navigate})};

jest.mock('../../store/watchlist/coin-registry', () => ({
  subscribeCoinCatalog: () => () => {},
  getCoinCatalog: () => mockCatalog,
}));
jest.mock('../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: () => false,
}));
jest.mock('../../store/analytics/analytics.effects', () => ({
  Analytics: {track: jest.fn(() => ({type: 'TRACK'}))},
}));

const Harness = ({
  link,
  focused = true,
}: {
  link: ExchangeRateLink;
  focused?: boolean;
}) => {
  useExchangeRateLink(link, navigation, focused);
  return null;
};

const alert = {currencyAbbreviation: 'BTC', notification_type: 'price_alert'};
const details = {
  thresholdPct: '0%2E1',
  direction: '%64own',
  sentAt: '1700000000000',
  openedAt: 1700000090000,
};

beforeEach(() => {
  mockCatalog = catalog;
  jest.clearAllMocks();
});

it('tracks the resolved coin and numeric alert details once when the screen gains focus', () => {
  const link = {...alert, ...details};
  const {rerender} = render(<Harness link={link} focused={false} />);
  expect(Analytics.track).not.toHaveBeenCalled();
  rerender(<Harness link={link} />);
  rerender(<Harness link={link} focused={false} />);
  rerender(<Harness link={link} />);
  expect(Analytics.track).toHaveBeenCalledTimes(1);
  expect(Analytics.track).toHaveBeenCalledWith('Price Alert Opened', {
    coin: 'btc',
    threshold_pct: 0.1,
    direction: 'down',
    minutes_since_sent: 1.5,
  });
  expect(mockDispatch).toHaveBeenCalledWith({type: 'TRACK'});
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(navigate).toHaveBeenCalledWith(
    'ExchangeRate',
    expect.objectContaining({
      currencyName: 'Bitcoin',
      tradeSource: 'PriceAlertPush',
    }),
  );
});

it('uses the original open time and resolved ticker when a token arrives later', () => {
  const link = {
    ...alert,
    ...details,
    currencyAbbreviation: 'list',
    chain: 'eth',
    tokenAddress: '0xabc',
    thresholdPct: '5',
    direction: 'up',
  };
  const {rerender} = render(<Harness link={link} />);
  expect(navigate).not.toHaveBeenCalled();
  expect(Analytics.track).not.toHaveBeenCalled();
  mockCatalog = buildCoinCatalog(SupportedCurrencyOptions, {
    ...empty,
    tokenOptionsByAddress: {
      '0xabc_e': {
        name: 'Listed',
        symbol: 'LIST',
        address: '0xabc',
        decimals: 18,
      },
    },
  });
  rerender(<Harness link={link} />);
  expect(Analytics.track).toHaveBeenCalledWith('Price Alert Opened', {
    coin: 'list',
    threshold_pct: 5,
    direction: 'up',
    minutes_since_sent: 1.5,
  });
  expect(navigate).toHaveBeenCalledWith(
    'ExchangeRate',
    expect.objectContaining({tokenAddress: '0xabc'}),
  );
});

it.each([
  [{}, {}],
  [
    {
      ...details,
      thresholdPct: 'Infinity',
      direction: '%ZZ',
      sentAt: '1700000000',
    },
    {},
  ],
  [
    {...details, thresholdPct: '-5', sentAt: '1700000100000'},
    {direction: 'down'},
  ],
  [
    {...details, thresholdPct: '10', direction: 'sideways', sentAt: 'bad'},
    {threshold_pct: 10},
  ],
])(
  'still opens the asset and omits only missing or invalid fields for %j',
  (params, expected) => {
    render(<Harness link={{...alert, ...params}} />);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(Analytics.track).toHaveBeenCalledWith('Price Alert Opened', {
      coin: 'btc',
      ...expected,
    });
  },
);

it('ignores unknown assets and opens ordinary exchange rates without tracking an alert', () => {
  const {rerender} = render(
    <Harness link={{...alert, currencyAbbreviation: 'unknown'}} />,
  );
  expect(navigate).not.toHaveBeenCalled();
  rerender(<Harness link={{currencyAbbreviation: 'btc', ...details}} />);
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(Analytics.track).not.toHaveBeenCalled();
  expect(navigate.mock.calls[0][1]).not.toHaveProperty('tradeSource');
});

it('preserves the BWS token symbol for analytics and routes with the exact catalog asset', () => {
  mockCatalog = buildCoinCatalog([], {
    tokenDataByAddress: {},
    tokenOptionsByAddress: {
      '0xa_e': {
        name: 'Instadapp ETH v2',
        symbol: 'IETHV2',
        address: '0xa',
        decimals: 18,
      },
    },
  });
  render(
    <Harness
      link={{
        ...alert,
        ...details,
        currencyAbbreviation: 'ieth+v2',
        chain: 'eth',
        tokenAddress: '0xa',
      }}
    />,
  );
  expect(Analytics.track).toHaveBeenCalledWith(
    'Price Alert Opened',
    expect.objectContaining({coin: 'ieth v2'}),
  );
  expect(navigate).toHaveBeenCalledWith(
    'ExchangeRate',
    expect.objectContaining({
      currencyAbbreviation: 'iethv2',
      tokenAddress: '0xa',
      tradeSource: 'PriceAlertPush',
    }),
  );
});
