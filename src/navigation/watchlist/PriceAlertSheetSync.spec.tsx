import React from 'react';
import {Text as OptionText} from 'react-native';
import {act, fireEvent, render} from '@testing-library/react-native';
import PriceAlertSheet from './PriceAlertSheet';
import {
  WatchlistHeaderActions,
  useWatchlistWalletOptions,
} from './WatchlistAssetActions';
import {buildCoinCatalog, findWatchlistRow} from '../../store/watchlist/coins';
import {
  openPriceAlert,
  saveAlertFromUi,
  closePriceAlert,
  finishPriceAlert,
  confirmRemoveWatchlistCoin,
  removeCoinFromUi,
} from './watchlistUi.effects';
import {
  alertsFor,
  addWatchlistCoin,
} from '../../store/watchlist/watchlist.effects';
import {
  watchlistReducer,
  initialWatchlistState,
} from '../../store/watchlist/watchlist.reducer';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import type {RootState} from '../../store';
import type {AppDispatch} from '../../utils/hooks';

let mockDispatch: AppDispatch;
let mockState: RootState;
let confirmTurnOff: (() => Promise<void>) | undefined;
const mockApi = {
  list: jest.fn(),
  remove: jest.fn(),
  save: jest.fn(),
  register: jest.fn(),
};
jest.mock('../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: any) => selector(mockState),
}));
jest.mock('../../contexts', () => ({useTheme: () => ({dark: false})}));
jest.mock('../../components/haptic-feedback/haptic', () => jest.fn());
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (text: string, vars?: {threshold: number}) =>
      vars ? text.replace('{{threshold}}', String(vars.threshold)) : text,
  }),
}));
jest.mock('../../components/styled/Text', () => {
  const {Text} = require('react-native');
  return {BaseText: Text, H5: Text};
});
jest.mock('../../components/styled/Containers', () => ({
  SheetContainer: require('react-native').View,
}));
jest.mock('../../components/base/TouchableOpacity', () => ({
  TouchableOpacity: require('react-native').TouchableOpacity,
}));
jest.mock(
  '../../components/modal/base/sheet/SheetModal',
  () =>
    ({children}: any) =>
      children,
);
jest.mock('../../components/button/Button', () => {
  const ReactLib = require('react');
  const {Text: Label, TouchableOpacity: Touch} = require('react-native');
  return ({children, state, ...props}: any) =>
    ReactLib.createElement(
      Touch,
      {...props, testID: state || 'idle'},
      ReactLib.createElement(Label, null, children),
    );
});
jest.mock('../../store/app/app.actions', () => ({
  showBottomNotificationModal: (payload: any) => ({type: 'NOTICE', payload}),
}));
jest.mock('../../store/analytics/analytics.effects', () => ({
  Analytics: {track: jest.fn(() => ({type: 'ANALYTICS'}))},
}));
jest.mock('../../lib/Braze', () => ({
  BrazeWrapper: {getDeviceId: async () => null},
}));
jest.mock('../../api/price-alerts', () => ({
  ...jest.requireActual('../../api/price-alerts'),
  PriceAlertsApi: jest.fn(() => mockApi),
}));
jest.mock('../../store/watchlist/coin-registry', () => ({
  getCoinCatalog: () => mockCatalog,
  usePortfolioMarketKey: () => mockCatalog.groupKey,
  subscribeCoinCatalog: () => () => {},
  loadCoinMarkets: jest.fn(),
}));

const ethereum = {
  chain: 'eth',
  tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
};
const polygon = {
  chain: 'matic',
  tokenAddress: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
};
const market = {marketId: 'usd-coin', isStableCoin: true, marketCapUsd: 100};
const catalogFor = (confirmed: boolean, polygonMarket = 'usd-coin') =>
  buildCoinCatalog(
    SupportedCurrencyOptions,
    {tokenOptionsByAddress: {}, tokenDataByAddress: {}},
    {
      ['token:eth:' + ethereum.tokenAddress]: market,
      ['token:matic:' + polygon.tokenAddress]: {
        ...market,
        marketId: polygonMarket,
      },
    },
    () => confirmed,
  );
let mockCatalog = catalogFor(true);
const eth = mockCatalog.fromSelector(ethereum)!;
const pol = mockCatalog.fromSelector(polygon)!;
const registration = {
  registered: true,
  externalUserId: 'fixture',
  priceAlertsEnabled: true,
  pushEnabled: false,
  brazeDeviceId: null,
};
const ethAlert = {
  ...eth.selector,
  assetKey: eth.id,
  thresholdPct: 20,
  code: 'USD',
};
const polAlert = {
  ...pol.selector,
  assetKey: pol.id,
  thresholdPct: 10,
  code: 'USD',
};

beforeEach(() => {
  jest.useFakeTimers();
  for (const method of Object.values(mockApi)) method.mockReset();
  mockCatalog = catalogFor(true);
  confirmTurnOff = undefined;
  mockState = {
    WATCHLIST: {
      ...initialWatchlistState,
      contexts: {},
      permissionAllowed: false,
    },
    APP: {
      appWasInit: true,
      network: 'livenet',
      identity: {livenet: {pub: 'aa', priv: 'fixture'}},
      notificationsAccepted: false,
      brazeEid: 'fixture',
      defaultAltCurrency: {isoCode: 'USD'},
    },
  } as unknown as RootState;
  mockDispatch = ((action: any): any => {
    if (typeof action === 'function')
      return action(mockDispatch, () => mockState);
    if (action.type === 'NOTICE')
      confirmTurnOff = action.payload.actions.find(
        (a: {primary?: boolean}) => a.primary,
      )?.action;
    mockState = {
      ...mockState,
      WATCHLIST: watchlistReducer(mockState.WATCHLIST, action),
    };
    return action;
  }) as AppDispatch;
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('reviews a rule discovered by sync before submitting a first save', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  mockApi.list.mockImplementationOnce(async () => {
    await pending;
    return {registration, alerts: [ethAlert]};
  });
  mockApi.save.mockResolvedValueOnce({...ethAlert, thresholdPct: 15});
  const syncing = service.sync();
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockApi.list).toHaveBeenCalledTimes(1);
  mockDispatch(openPriceAlert(eth, 'PriceChart'));
  const view = render(<PriceAlertSheet />);
  expect(view.getByText('Set Price Alert')).toBeTruthy();
  fireEvent.press(view.getByText('Save Price Alert'));
  await act(async () => {
    release();
    await syncing;
  });
  view.rerender(<PriceAlertSheet />);
  expect(mockApi.save).not.toHaveBeenCalled();
  expect(view.getByText('Edit Price Alert')).toBeTruthy();
  expect(view.getByLabelText('20%').props.accessibilityState.checked).toBe(
    true,
  );
  await act(async () => {
    fireEvent.press(view.getByText('15%'));
  });
  view.rerender(<PriceAlertSheet />);
  await act(async () => {
    fireEvent.press(view.getByText('Save Price Alert'));
  });
  expect(mockApi.save).toHaveBeenCalledTimes(1);
  expect(mockApi.save).toHaveBeenCalledWith(ethereum, 15, 'USD');
});

it('does not apply a Turn Off confirmation to a replacement alert', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list
    .mockResolvedValueOnce({registration, alerts: [polAlert]})
    .mockResolvedValueOnce({registration, alerts: [ethAlert]});
  mockApi.remove.mockResolvedValue({disabled: true});
  await service.sync();
  mockDispatch(openPriceAlert(pol, 'PriceChart'));
  const view = render(<PriceAlertSheet />);
  fireEvent.press(view.getByText('Turn Off Price Alert'));
  const pendingConfirmation = confirmTurnOff;
  expect(pendingConfirmation).toBeDefined();
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toEqual(pol.id);
  jest.advanceTimersByTime(61000);
  await act(async () => {
    await service.sync();
  });
  view.rerender(<PriceAlertSheet />);
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toBe(pol.id);
  expect(view.getByText('Set Price Alert')).toBeTruthy();
  await act(async () => {
    await pendingConfirmation!();
  });
  expect(mockApi.remove).not.toHaveBeenCalled();
  expect(mockState.WATCHLIST.alertSheet?.open).toBe(true);
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toBe(pol.id);
});

it('does not submit to the old alias after a market split during a permission wait', async () => {
  mockState = {
    ...mockState,
    WATCHLIST: {...mockState.WATCHLIST, permissionAllowed: undefined},
  };
  mockCatalog = catalogFor(false);
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list.mockResolvedValueOnce({
    registration: {registered: false},
    alerts: [],
  });
  await service.sync();
  mockDispatch(addWatchlistCoin(eth));
  mockApi.register.mockResolvedValueOnce(registration);
  mockApi.save.mockImplementationOnce(async (selector, thresholdPct, code) => ({
    ...selector,
    thresholdPct,
    code,
  }));
  const coin =
    findWatchlistRow(mockCatalog, mockState.WATCHLIST.items, polygon) ||
    mockCatalog.match(polygon)!;
  expect(coin.id).toBe(pol.id);
  mockDispatch(openPriceAlert(coin, 'PriceChart'));
  const view = render(<PriceAlertSheet />);
  mockCatalog = catalogFor(true);
  service.catalogChanged();
  view.rerender(<PriceAlertSheet />);
  expect(view.getByText('Set Price Alert')).toBeTruthy();
  fireEvent.press(view.getByText('15%'));
  view.rerender(<PriceAlertSheet />);
  fireEvent.press(view.getByText('Save Price Alert'));
  expect(mockApi.save).not.toHaveBeenCalled();

  mockCatalog = catalogFor(true, 'split-market');
  service.catalogChanged();
  mockState = {
    ...mockState,
    WATCHLIST: {...mockState.WATCHLIST, permissionAllowed: false},
  };
  await act(async () => {
    view.rerender(<PriceAlertSheet />);
    await Promise.resolve();
  });
  expect(mockApi.save).not.toHaveBeenCalled();
  expect(mockState.WATCHLIST.alertSheet?.open).toBe(true);
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toBe(pol.id);
  view.rerender(<PriceAlertSheet />);
  expect(view.getByLabelText('15%').props.accessibilityState.checked).toBe(
    true,
  );
  await act(async () => {
    fireEvent.press(view.getByText('Save Price Alert'));
    await Promise.resolve();
  });
  expect(mockApi.save).toHaveBeenCalledTimes(1);
  expect(mockApi.save).toHaveBeenCalledWith(polygon, 15, 'USD');
});

it('retries a failed read without replaying a draft, then requires a deliberate save', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({registration, alerts: []});
  await service.sync();
  mockDispatch(openPriceAlert(pol, 'Watchlist'));
  const view = render(<PriceAlertSheet />);
  expect(view.getByText('Retry')).toBeTruthy();
  await act(async () => {
    fireEvent.press(view.getByText('Retry'));
  });
  view.rerender(<PriceAlertSheet />);
  expect(view.getByText('Save Price Alert')).toBeTruthy();
  expect(mockApi.save).not.toHaveBeenCalled();
  expect(mockApi.list).toHaveBeenCalledTimes(2);
});
it('preserves the exact alert until the confirmed turn off succeeds', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list.mockResolvedValueOnce({registration, alerts: [polAlert]});
  await service.sync();
  mockDispatch(openPriceAlert(pol, 'Watchlist'));
  const view = render(<PriceAlertSheet />);
  let done!: (value: {disabled: true}) => void;
  mockApi.remove.mockReturnValueOnce(
    new Promise(resolve => {
      done = resolve;
    }),
  );
  fireEvent.press(view.getByText('Turn Off Price Alert'));
  const removing = confirmTurnOff!();
  const key = mockState.WATCHLIST.activeContext!;
  expect(mockState.WATCHLIST.request?.status).toBe('deleting');
  expect(mockState.WATCHLIST.contexts[key].alerts[pol.id].alert).toEqual(
    polAlert,
  );
  expect(mockApi.remove).toHaveBeenCalledWith(polAlert);
  await act(async () => {
    done({disabled: true});
    await removing;
  });
  expect(mockState.WATCHLIST.alertSheet?.open).toBe(false);
  expect(mockState.WATCHLIST.contexts[key].alerts[pol.id]).toBeUndefined();
  expect(mockState.WATCHLIST.items.some(item => item.id === pol.id)).toBe(true);
});

it('requires another review if the same contract changes while a confirmation is open', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list
    .mockResolvedValueOnce({registration, alerts: [ethAlert]})
    .mockResolvedValueOnce({
      registration,
      alerts: [{...ethAlert, thresholdPct: 5}],
    });
  await service.sync();
  mockDispatch(openPriceAlert(eth, 'PriceChart'));
  const view = render(<PriceAlertSheet />);
  fireEvent.press(view.getByText('Turn Off Price Alert'));
  const first = confirmTurnOff!;
  jest.advanceTimersByTime(61000);
  await service.sync();
  view.rerender(<PriceAlertSheet />);
  expect(view.getByLabelText('5%').props.accessibilityState.checked).toBe(true);
  await first();
  expect(mockApi.remove).not.toHaveBeenCalled();
});
it('never opens the other network for editing when a duplicate is discovered just before Save', async () => {
  mockCatalog = catalogFor(false);
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list.mockResolvedValueOnce({registration, alerts: [ethAlert]});
  await service.sync();
  mockDispatch(openPriceAlert(pol, 'PriceChart'));
  const view = render(<PriceAlertSheet />);
  mockCatalog = catalogFor(true);
  await act(async () => {
    fireEvent.press(view.getByText('Save Price Alert'));
  });
  view.rerender(<PriceAlertSheet />);
  expect(mockApi.save).not.toHaveBeenCalled();
  expect(mockState.WATCHLIST.alertSheet?.open).toBe(true);
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toBe(pol.id);
  expect(view.getByLabelText('10%').props.accessibilityState.checked).toBe(
    true,
  );
  expect(view.queryByText('Turn Off Price Alert')).toBeNull();
});
it('a late device lookup cannot redirect a Save when a duplicate market is discovered', async () => {
  mockCatalog = catalogFor(true, 'split');
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list.mockResolvedValueOnce({
    registration: {registered: false},
    alerts: [],
  });
  await service.sync();
  mockDispatch(addWatchlistCoin(eth));
  mockDispatch(openPriceAlert(pol, 'PriceChart'));
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toBe(pol.id);
  const view = render(<PriceAlertSheet />);
  let release!: () => void;
  mockApi.register.mockImplementationOnce(async () => {
    await new Promise<void>(resolve => {
      release = resolve;
    });
    return registration;
  });
  fireEvent.press(view.getByText('15%'));
  view.rerender(<PriceAlertSheet />);
  await act(async () => {
    fireEvent.press(view.getByText('Save Price Alert'));
  });
  expect(mockApi.register).toHaveBeenCalledTimes(1);
  mockCatalog = catalogFor(true);
  await act(async () => {
    release();
  });
  view.rerender(<PriceAlertSheet />);
  expect(mockApi.save).not.toHaveBeenCalled();
  expect(mockState.WATCHLIST.alertSheet?.coin.id).toBe(pol.id);
  expect(view.getByLabelText('15%').props.accessibilityState.checked).toBe(
    true,
  );
});

it('does not execute a stale remove prompt after a rule changes', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list
    .mockResolvedValueOnce({registration, alerts: [ethAlert]})
    .mockResolvedValueOnce({
      registration,
      alerts: [{...ethAlert, thresholdPct: 5}],
    });
  await service.sync();
  mockDispatch(confirmRemoveWatchlistCoin(eth, 'PriceChart'));
  const confirm = confirmTurnOff;
  expect(confirm).toBeDefined();
  jest.advanceTimersByTime(61000);
  await service.sync();
  await confirm!();
  expect(mockApi.remove).not.toHaveBeenCalled();
  expect(mockState.WATCHLIST.items.some(item => item.id === eth.id)).toBe(true);
});
it('keeps an alerted asset after an offline swipe and never records a successful deletion', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list
    .mockResolvedValueOnce({registration, alerts: [ethAlert]})
    .mockRejectedValueOnce(new Error('offline'));
  await service.sync();
  mockApi.remove.mockRejectedValueOnce(new Error('offline'));
  const {Analytics} = require('../../store/analytics/analytics.effects');
  Analytics.track.mockClear();
  await mockDispatch(removeCoinFromUi(eth, 'Watchlist'));
  expect(mockState.WATCHLIST.items.some(item => item.id === eth.id)).toBe(true);
  expect(mockApi.remove).toHaveBeenCalledTimes(1);
  expect(Analytics.track).not.toHaveBeenCalled();
});

function PolygonWalletOptions() {
  const options = useWatchlistWalletOptions({
    ...polygon,
    currencyAbbreviation: 'usdc',
    network: 'livenet',
  });
  return (
    <>
      {options.map(option => (
        <OptionText key={option.title} onPress={option.onPress}>
          {option.title}
        </OptionText>
      ))}
    </>
  );
}

it.each(['chart', 'wallet'])(
  'removes only the selected contract from the %s when two saved contracts share a market',
  async screen => {
    const service = alertsFor(mockDispatch, () => mockState);
    mockApi.list.mockResolvedValueOnce({
      registration,
      alerts: [ethAlert, polAlert],
    });
    mockApi.remove.mockResolvedValueOnce({disabled: true});
    await service.sync();
    const asset = {
      ...polygon,
      currencyAbbreviation: 'usdc',
      network: 'livenet',
    };
    if (screen === 'chart') {
      const view = render(<WatchlistHeaderActions asset={asset} />);
      fireEvent.press(view.getAllByRole('button')[0]);
    } else {
      const view = render(<PolygonWalletOptions />);
      fireEvent.press(view.getByText('Remove from Watchlist'));
    }
    expect(confirmTurnOff).toBeDefined();
    await act(async () => {
      await confirmTurnOff!();
    });
    expect(mockApi.remove).toHaveBeenCalledTimes(1);
    expect(mockApi.remove).toHaveBeenCalledWith(polAlert);
    expect(mockState.WATCHLIST.items.some(item => item.id === eth.id)).toBe(
      true,
    );
    expect(mockState.WATCHLIST.items.some(item => item.id === pol.id)).toBe(
      false,
    );
  },
);

it('does not show remove or edit for a different network on the same market', async () => {
  const service = alertsFor(mockDispatch, () => mockState);
  mockApi.list.mockResolvedValueOnce({registration, alerts: [ethAlert]});
  await service.sync();
  const view = render(<PolygonWalletOptions />);
  expect(view.getByText('Add to Watchlist')).toBeTruthy();
  fireEvent.press(view.getByText('Set Price Alert'));
  expect(mockState.WATCHLIST.alertSheet).toMatchObject({
    coin: {id: pol.id},
    isEdit: false,
  });
  expect(mockApi.remove).not.toHaveBeenCalled();
});

it.each(['Watchlist', 'HomeRoot'] as const)(
  'removes only the swiped %s contract when assets share a market',
  async context => {
    const service = alertsFor(mockDispatch, () => mockState);
    mockApi.list.mockResolvedValueOnce({
      registration,
      alerts: [ethAlert, polAlert],
    });
    mockApi.remove.mockResolvedValueOnce({disabled: true});
    await service.sync();
    await mockDispatch(removeCoinFromUi(eth, context));
    expect(mockApi.remove).toHaveBeenCalledTimes(1);
    expect(mockApi.remove).toHaveBeenCalledWith(ethAlert);
    expect(mockState.WATCHLIST.items.some(item => item.id === pol.id)).toBe(
      true,
    );
  },
);

it('keeps the permission prompt when the user dismisses a confirmed save before auto-close', async () => {
  mockApi.list.mockResolvedValue({registration, alerts: []});
  await alertsFor(mockDispatch, () => mockState).sync();
  mockDispatch(openPriceAlert(eth, 'PriceChart'));
  const nonce = mockState.WATCHLIST.alertSheet!.nonce;
  mockApi.save.mockResolvedValueOnce(ethAlert);
  await mockDispatch(saveAlertFromUi(eth, 20, 'PriceChart', nonce));
  expect(mockState.WATCHLIST.alertSheet?.saved).toBe(true);

  // Backdrop press and native dismissal during the 900 ms success state.
  mockDispatch(closePriceAlert());
  mockDispatch(finishPriceAlert());
  expect(mockState.WATCHLIST.pendingNotificationPrompt).toBe('PriceChart');
});

it('keeps a closing sheet closed if the server confirms before native dismissal', async () => {
  mockApi.list.mockResolvedValue({registration, alerts: []});
  await alertsFor(mockDispatch, () => mockState).sync();
  mockDispatch(openPriceAlert(eth, 'PriceChart'));
  const nonce = mockState.WATCHLIST.alertSheet!.nonce;
  mockApi.save.mockImplementationOnce(async () => {
    mockDispatch(closePriceAlert());
    return ethAlert;
  });
  await mockDispatch(saveAlertFromUi(eth, 20, 'PriceChart', nonce));
  expect(mockState.WATCHLIST.alertSheet).toMatchObject({
    open: false,
    saved: true,
  });
  expect(mockState.WATCHLIST.pendingNotificationPrompt).toBeUndefined();
  mockDispatch(finishPriceAlert());
  expect(mockState.WATCHLIST.pendingNotificationPrompt).toBe('PriceChart');
});

it('does not queue a permission prompt for an unsaved dismissal', async () => {
  mockApi.list.mockResolvedValue({registration, alerts: []});
  await alertsFor(mockDispatch, () => mockState).sync();
  mockDispatch(openPriceAlert(eth, 'PriceChart'));
  mockDispatch(closePriceAlert());
  mockDispatch(finishPriceAlert());
  expect(mockState.WATCHLIST.pendingNotificationPrompt).toBeUndefined();
});
