import React from 'react';
import {Alert, AppState, Linking} from 'react-native';
import {checkNotifications, RESULTS} from 'react-native-permissions';
import {act, fireEvent, render} from '@testing-library/react-native';
import PushNotifications from './PushNotifications';
import {AppEffects} from '../../../../../store/app';
import {Analytics} from '../../../../../store/analytics/analytics.effects';
import {showNotificationsDisabled} from '../notificationPermission';

let mockState = {
  APP: {notificationsAccepted: false},
  WATCHLIST: {
    priceAlertsEnabled: true,
    request: undefined as {status: string} | undefined,
  },
};
const mockListeners = new Set<() => void>();
const mockSubscribe = (listener: () => void) => {
  mockListeners.add(listener);
  return () => mockListeners.delete(listener);
};
const mockDispatch = jest.fn(action => {
  if (action?.type === 'PUSH') {
    mockState = {...mockState, APP: {notificationsAccepted: action.value}};
    mockListeners.forEach(listener => listener());
  }
  return action;
});
jest.mock('../../../../../utils/hooks', () => ({
  useAppSelector: (selector: any) =>
    selector(
      require('react').useSyncExternalStore(mockSubscribe, () => mockState),
    ),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../../../../store/app/app.selectors', () => ({
  selectNotificationsAccepted: (s: any) => s.APP.notificationsAccepted,
}));
jest.mock('../../../../../store/watchlist/watchlist.selectors', () => ({
  selectAlertsAvailable: () => true,
  selectAlertContext: () => ({registration: {registered: true}}),
}));
jest.mock('../../../../../store/watchlist/watchlist.effects', () => ({}));
jest.mock('../../../../../store/app', () => ({
  AppEffects: {
    checkNotificationsPermissions: jest.fn(),
    requestNotificationsPermissions: jest.fn(),
    setNotifications: jest.fn(value => ({type: 'PUSH', value})),
  },
}));
jest.mock('../../../../../store/app/app.actions', () => ({}));
jest.mock('../../../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: jest.fn()},
}));
jest.mock('../notificationPermission', () => ({
  showNotificationsDisabled: jest.fn(),
}));
jest.mock('../../../../watchlist/watchlistUi.effects', () => ({
  changePriceAlertsFromUi: jest.fn(() => ({type: 'TOGGLE'})),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (s: string) => s}),
}));
jest.mock('../../../../../components/styled/Containers', () => ({
  Hr: () => null,
  SettingTitle: require('react-native').Text,
}));
jest.mock(
  '../../../../../components/toggle-switch/ToggleSwitch',
  () => () => null,
);
jest.mock('../../SettingsRoot', () => ({
  SettingsContainer: require('react-native').View,
}));
jest.mock('@components/base/TouchableOpacity', () => ({
  TouchableOpacity: require('react-native').TouchableOpacity,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockState.APP.notificationsAccepted = false;
  mockState.WATCHLIST.request = undefined;
  jest
    .mocked(AppEffects.checkNotificationsPermissions)
    .mockResolvedValue(false);
});
async function press() {
  const screen = render(<PushNotifications />);
  await act(async () => {
    await fireEvent.press(screen.getByText('Push Notifications'));
  });
}
it('tracks the allowed prompt from Settings once', async () => {
  (AppEffects.requestNotificationsPermissions as jest.Mock).mockReturnValue(
    Promise.resolve(true),
  );
  await press();
  expect(Analytics.track).toHaveBeenCalledWith(
    'Push Permission Prompt Result',
    {result: 'allowed', context: 'PushNotifications'},
  );
  expect(Analytics.track).toHaveBeenCalledTimes(1);
  expect(AppEffects.setNotifications).toHaveBeenCalledWith(true);
});
it.each(['denied', 'dismissed', 'allowed'] as const)(
  'tracks %s from a Settings recovery prompt once',
  async result => {
    (AppEffects.requestNotificationsPermissions as jest.Mock).mockReturnValue(
      Promise.resolve(false),
    );
    jest
      .mocked(showNotificationsDisabled)
      .mockImplementationOnce(answer => answer?.(result));
    await press();
    expect(Analytics.track).toHaveBeenCalledTimes(1);
    expect(Analytics.track).toHaveBeenCalledWith(
      'Push Permission Prompt Result',
      {result, context: 'PushNotifications'},
    );
    if (result === 'allowed') {
      expect(AppEffects.setNotifications).toHaveBeenCalledWith(true);
    } else {
      expect(AppEffects.setNotifications).not.toHaveBeenCalled();
    }
  },
);
it.each([true, false])(
  'skips tracking when toggling from %s without a permission prompt',
  async enabled => {
    mockState.APP.notificationsAccepted = enabled;
    jest
      .mocked(AppEffects.checkNotificationsPermissions)
      .mockResolvedValue(true);
    await press();
    expect(Analytics.track).not.toHaveBeenCalled();
    expect(AppEffects.setNotifications).toHaveBeenCalledWith(!enabled);
  },
);

it.each(['loading', 'saving'])(
  'allows existing users to opt out during %s',
  async status => {
    mockState.APP.notificationsAccepted = true;
    mockState.WATCHLIST.request = {status};
    const screen = render(<PushNotifications />);
    await act(async () => {
      fireEvent.press(screen.getByText('Price Alerts'));
    });
    const {
      changePriceAlertsFromUi,
    } = require('../../../../watchlist/watchlistUi.effects');
    expect(changePriceAlertsFromUi).toHaveBeenCalledWith(false);
  },
);

it.each(['mounted', 'reopened', 'unmounted'] as const)(
  'ignores a delayed Settings grant after a newer choice or screen exit (%s)',
  async screenState => {
    let change!: Parameters<typeof AppState.addEventListener>[1];
    let finish!: (v: Awaited<ReturnType<typeof checkNotifications>>) => void;
    const response = new Promise<
      Awaited<ReturnType<typeof checkNotifications>>
    >(resolve => {
      finish = resolve;
    });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_kind, listener) => {
        change = listener;
        return {remove: jest.fn()};
      });
    jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    jest.mocked(checkNotifications).mockReturnValueOnce(response);
    jest
      .mocked(showNotificationsDisabled)
      .mockImplementationOnce(
        jest.requireActual('../notificationPermission')
          .showNotificationsDisabled,
      );
    (AppEffects.requestNotificationsPermissions as jest.Mock).mockReturnValue(
      Promise.resolve(false),
    );
    try {
      let view = render(<PushNotifications />);
      const toggle = async () => {
        await act(async () => {
          await fireEvent.press(view.getByText('Push Notifications'));
        });
      };
      await toggle();
      expect(alert).toHaveBeenCalledTimes(1);
      alert.mock.calls[0][2]![1].onPress!();
      await change('background');
      const onResume = change('active');
      expect(checkNotifications).toHaveBeenCalled();
      if (screenState !== 'mounted') view.unmount();
      if (screenState !== 'unmounted') {
        if (screenState === 'reopened') view = render(<PushNotifications />);
        jest
          .mocked(AppEffects.checkNotificationsPermissions)
          .mockResolvedValue(true);
        await toggle();
        expect(AppEffects.setNotifications).toHaveBeenCalledWith(true);
        expect(mockState.APP.notificationsAccepted).toBe(true);
        await toggle();
        expect(AppEffects.setNotifications).toHaveBeenLastCalledWith(false);
        expect(mockState.APP.notificationsAccepted).toBe(false);
      }
      await act(async () => {
        finish({status: RESULTS.GRANTED, settings: {}});
        await onResume;
      });
      expect(mockState.APP.notificationsAccepted).toBe(false);
      expect(jest.mocked(AppEffects.setNotifications).mock.calls).toEqual(
        screenState === 'unmounted' ? [] : [[true], [false]],
      );
    } finally {
      jest.restoreAllMocks();
    }
  },
);
