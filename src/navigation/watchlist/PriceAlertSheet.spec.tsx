import React from 'react';
import {act, fireEvent, render} from '@testing-library/react-native';
import PriceAlertSheet from './PriceAlertSheet';
import {buildCoinCatalog} from '../../store/watchlist/coins';
import {PriceAlerts} from '../../store/watchlist/price-alerts';
import {bindAlertSheet} from '../../store/watchlist/alert-form';
import {closePriceAlert, saveAlertFromUi} from './watchlistUi.effects';
import haptic from '../../components/haptic-feedback/haptic';

import {watchlistReducer} from '../../store/watchlist/watchlist.reducer';

let mockState: any;
let mockSave: Promise<boolean>;
const mockListeners = new Set<() => void>();
const mockDispatch = jest.fn((action: any) => {
  if (action.type === 'WATCHLIST/DRAFT_THRESHOLD') {
    mockState.WATCHLIST = watchlistReducer(mockState.WATCHLIST, action);
    mockListeners.forEach(notify => notify());
  }
  return action.type === 'SAVE' ? mockSave : action;
});
jest.mock('../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: any) =>
    require('react').useSyncExternalStore(
      (fn: () => void) => {
        mockListeners.add(fn);
        return () => mockListeners.delete(fn);
      },
      () => selector(mockState),
    ),
}));
jest.mock('../../contexts', () => ({useTheme: () => ({dark: false})}));
jest.mock('../../components/haptic-feedback/haptic', () => jest.fn());
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (text: string, vars?: {threshold: number}) =>
      vars ? text.replace('{{threshold}}', String(vars.threshold)) : text,
  }),
}));
jest.mock('../../store/watchlist/watchlist.selectors', () => ({
  selectAlertContext: (state: any) => state.context,
  selectAlertsAvailable: () => true,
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
jest.mock('./watchlistUi.effects', () => ({
  saveAlertFromUi: jest.fn(() => ({type: 'SAVE'})),
  closePriceAlert: jest.fn(() => ({type: 'CLOSE'})),
  finishPriceAlert: () => ({type: 'FINISH'}),
  showPriceAlertError: () => ({type: 'ERROR'}),
  showWatchlistFull: () => ({type: 'FULL'}),
  turnOffAlertFromUi: () => ({type: 'OFF'}),
  skipPriceAlert: () => ({type: 'SKIP'}),
}));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockSave = Promise.resolve(true);
  mockState = {
    WATCHLIST: {
      request: {status: 'ready'},
      permissionAllowed: false,
      alertSheet: {
        coin: {id: 'coin:btc', name: 'Bitcoin', selector: {coin: 'btc'}},
        context: 'Watchlist',
        nonce: 42,
        open: true,
        isEdit: false,
        afterAdd: true,
      },
    },
    context: {alerts: {}},
  };
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('keeps 10% as the default and an ordinary tap saves 5%', async () => {
  const view = render(<PriceAlertSheet />);
  expect(view.getByLabelText('10%').props.accessibilityState.checked).toBe(
    true,
  );
  expect(view.queryByText('0.1%')).toBeNull();
  fireEvent.press(view.getByText('5%'));
  expect(haptic).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(view.getByText('Save Price Alert'));
  });
  expect(saveAlertFromUi).toHaveBeenCalledWith(
    mockState.WATCHLIST.alertSheet.coin,
    5,
    'Watchlist',
    42,
  );
});

it('selects 0.1% after a three-second hold, keeps it on release and waits for Save', async () => {
  const view = render(<PriceAlertSheet />);
  const chip = view.getByLabelText('5%');
  const touch = {
    persist: jest.fn(),
    currentTarget: 1,
    dispatchConfig: {registrationName: 'onResponderGrant'},
    nativeEvent: {pageX: 10, pageY: 10, touches: [], changedTouches: []},
  };
  fireEvent(chip, 'responderGrant', touch);
  act(() => jest.advanceTimersByTime(2999));
  expect(view.queryByText('0.1%')).toBeNull();
  act(() => jest.advanceTimersByTime(1));
  fireEvent(chip, 'responderRelease', touch);
  expect(view.queryByText('5%')).toBeNull();
  expect(view.getByLabelText('0.1%').props.accessibilityState.checked).toBe(
    true,
  );
  expect(haptic).toHaveBeenCalledTimes(1);
  expect(saveAlertFromUi).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.press(view.getByText('Save Price Alert'));
  });
  expect(saveAlertFromUi).toHaveBeenCalledWith(
    mockState.WATCHLIST.alertSheet.coin,
    0.1,
    'Watchlist',
    42,
  );
});

it('restores a saved test threshold for editing and lets the tester switch back to 5%', () => {
  mockState.WATCHLIST.alertSheet.isEdit = true;
  mockState.context.alerts['coin:btc'] = {alert: {thresholdPct: 0.1}};
  const view = render(<PriceAlertSheet />);
  expect(view.getByLabelText('0.1%').props.accessibilityState.checked).toBe(
    true,
  );
  fireEvent(view.getByText('0.1%'), 'longPress');
  expect(view.getByLabelText('5%').props.accessibilityState.checked).toBe(true);
});

it('limits the hidden threshold to the first chip and the current sheet', () => {
  const view = render(<PriceAlertSheet />);
  for (const label of ['10%', '15%', '20%']) {
    fireEvent(view.getByText(label), 'longPress');
    expect(view.queryByText('0.1%')).toBeNull();
  }
  fireEvent(view.getByText('5%'), 'longPress');
  expect(view.getByText('0.1%')).toBeTruthy();
  fireEvent.press(view.getByText('15%'));
  expect(view.getByLabelText('15%').props.accessibilityState.checked).toBe(
    true,
  );
  fireEvent(view.getByText('5%'), 'longPress');
  const eth = {
    id: 'coin:eth',
    name: 'Ethereum',
    symbol: 'ETH',
    selector: {coin: 'eth'},
    image: {builtin: 'eth'},
  };
  mockState.WATCHLIST.alertSheet = bindAlertSheet(
    {...mockState.WATCHLIST, items: []},
    eth,
    'Watchlist',
  );
  view.rerender(<PriceAlertSheet />);
  expect(view.queryByText('0.1%')).toBeNull();
  expect(view.getByLabelText('10%').props.accessibilityState.checked).toBe(
    true,
  );
});

it('preserves the exact contract and draft when another network shares a market', () => {
  let confirmed = false;
  const market = {marketId: 'usd-coin', marketCapUsd: 100, isStableCoin: true};
  const token = {symbol: 'USDC', name: 'USD Coin', decimals: 6};
  const catalog = buildCoinCatalog(
    [],
    {
      tokenOptionsByAddress: {
        '0xabc_e': {...token, address: '0xabc'},
        '0xdef_m': {...token, address: '0xdef'},
      },
      tokenDataByAddress: {},
    },
    {'token:eth:0xabc': market, 'token:matic:0xdef': market},
    () => confirmed,
  );
  const eth = catalog.fromSelector({chain: 'eth', tokenAddress: '0xabc'})!;
  const polygon = catalog.fromSelector({
    chain: 'matic',
    tokenAddress: '0xdef',
  })!;
  mockState.context.alerts[eth.id] = {
    alert: {...eth.selector, thresholdPct: 20},
  };
  mockState.context.unresolved = [];
  mockState.WATCHLIST = {
    ...mockState.WATCHLIST,
    items: [eth],
    activeContext: 'active',
    contexts: {active: mockState.context},
  };
  mockState.WATCHLIST.alertSheet = bindAlertSheet(
    mockState.WATCHLIST,
    polygon,
    'PriceChart',
  );
  const service = new PriceAlerts({
    catalog: () => catalog,
    read: () => mockState.WATCHLIST,
    write: value => {
      mockState.WATCHLIST = value;
    },
    environment: () => ({
      context: 'active',
      pushEnabled: false,
      currency: 'USD',
    }),
    getBrazeDeviceId: async () => null,
    api: () => {
      throw new Error('Confirmation must not submit an alert');
    },
  });
  const view = render(<PriceAlertSheet />);
  expect(view.getByText('Set Price Alert')).toBeTruthy();
  expect(view.getByLabelText('10%').props.accessibilityState.checked).toBe(
    true,
  );
  fireEvent.press(view.getByText('5%'));
  confirmed = true;
  service.catalogChanged();
  view.rerender(<PriceAlertSheet />);
  expect(view.getByText('Set Price Alert')).toBeTruthy();
  expect(view.getByLabelText('5%').props.accessibilityState.checked).toBe(true);
  expect(view.queryByText('Turn Off Price Alert')).toBeNull();
  expect(mockState.WATCHLIST.alertSheet.coin.id).toBe(polygon.id);
  expect(saveAlertFromUi).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('15%'));
  service.catalogChanged();
  view.rerender(<PriceAlertSheet />);
  expect(view.getByLabelText('15%').props.accessibilityState.checked).toBe(
    true,
  );
});

it('keeps Set mode through a confirmed first save and dismisses only after success', async () => {
  let resolve!: (saved: boolean) => void;
  mockSave = new Promise(done => {
    resolve = done;
  });
  const view = render(<PriceAlertSheet />);
  fireEvent.press(view.getByText('Save Price Alert'));
  expect(view.getByTestId('loading')).toBeTruthy();
  fireEvent(view.getByText('5%'), 'longPress');
  expect(haptic).not.toHaveBeenCalled();
  expect(view.queryByText('0.1%')).toBeNull();
  expect(closePriceAlert).not.toHaveBeenCalled();
  mockState.context.alerts['coin:btc'] = {alert: {thresholdPct: 10}};
  await act(async () => {
    resolve(true);
    await mockSave;
  });
  view.rerender(<PriceAlertSheet />);
  expect(view.getByTestId('success')).toBeTruthy();
  expect(view.getByText('Set Price Alert')).toBeTruthy();
  expect(view.queryByText('Edit Price Alert')).toBeNull();
  expect(view.queryByText('Turn Off Price Alert')).toBeNull();
  act(() => jest.advanceTimersByTime(899));
  expect(closePriceAlert).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(closePriceAlert).toHaveBeenCalledWith(true, 42);
});
