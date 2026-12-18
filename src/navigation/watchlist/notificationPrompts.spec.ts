import {Platform} from 'react-native';
import {
  checkNotifications,
  requestNotifications,
  RESULTS,
} from 'react-native-permissions';
import {
  fixAlertNotifications,
  notificationFix,
} from './notificationPrompts.effects';
import {
  notificationPermissionAllowed,
  showNotificationsDisabled,
} from '../tabs/settings/notifications/notificationPermission';
import {AppEffects} from '../../store/app';
import {setPriceAlertsEnabled} from '../../store/watchlist/watchlist.effects';

jest.mock('../../store/analytics/analytics.effects', () => ({
  Analytics: {
    track: (event: string, properties: unknown) => ({
      type: 'ANALYTICS',
      event,
      properties,
    }),
  },
}));
jest.mock('../tabs/settings/notifications/notificationPermission', () => ({
  ...jest.requireActual(
    '../tabs/settings/notifications/notificationPermission',
  ),
  showNotificationsDisabled: jest.fn(),
}));

jest.mock('../../store/app', () => ({
  AppEffects: {
    setNotifications: jest.fn(value => ({type: 'PUSH', value})),
    requestNotificationsPermissions: jest.fn(async () => true),
    checkNotificationsPermissions: jest.fn(async () => true),
  },
}));
jest.mock('../../store/app/app.actions', () => ({
  showBottomNotificationModal: (payload: unknown) => ({type: 'SHEET', payload}),
}));
jest.mock('../../store/watchlist/watchlist.effects', () => ({
  markAlertPermissionPromptShown: () => ({type: 'SHOWN'}),
  setAlertPermission: (value: boolean) => ({type: 'PERMISSION', value}),
  setPriceAlertsEnabled: jest.fn(value => ({type: 'ALERTS', value})),
}));
jest.mock('../../store/watchlist/watchlist.selectors', () => ({
  selectAlertsAvailable: () => true,
  selectAlertPreferencesEnabled: (state: any) =>
    state.WATCHLIST.permissionAllowed &&
    state.APP.notificationsAccepted &&
    state.WATCHLIST.priceAlertsEnabled,
}));

it('uses granted or limited throughout, with separate in-app preferences', () => {
  expect(notificationPermissionAllowed(RESULTS.LIMITED)).toBe(true);
  expect(notificationFix(RESULTS.GRANTED, true, false)).toBe('inapp');
  expect(notificationFix(RESULTS.LIMITED, true, true)).toBe('none');
  expect(notificationFix(RESULTS.BLOCKED, true, true)).toBe('blocked');
  expect(notificationFix(RESULTS.DENIED, true, true)).toBe('os');
});
it('asks once in saved installation state and turns on push through the existing app effect', async () => {
  (checkNotifications as jest.Mock).mockResolvedValue({
    status: RESULTS.GRANTED,
  });
  const state = {
    APP: {notificationsAccepted: true},
    WATCHLIST: {
      permissionPromptShown: false,
      permissionAllowed: true,
      priceAlertsEnabled: false,
    },
  };
  const actions: any[] = [];
  const dispatch = (action: any): any => {
    if (typeof action === 'function') {
      return action(dispatch, () => state, undefined);
    }
    actions.push(action);
    if (action.type === 'SHOWN') {
      state.WATCHLIST.permissionPromptShown = true;
    }
    return action;
  };
  await dispatch(fixAlertNotifications('Watchlist', true, jest.fn()));
  const sheet = actions.find(action => action.type === 'SHEET').payload;
  expect(sheet.title).toBe('Price alerts are off');
  expect(state.WATCHLIST.permissionPromptShown).toBe(true);
  await sheet.actions[0].action();
  expect(AppEffects.setNotifications).toHaveBeenCalledWith(true);
  expect(setPriceAlertsEnabled).toHaveBeenCalledWith(true);
  await dispatch(fixAlertNotifications('Watchlist', true, jest.fn()));
  expect(actions.filter(action => action.type === 'SHEET')).toHaveLength(1);
});

describe('repair 2.3: permission request status', () => {
  const platformDescriptor = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
  afterEach(() => Object.defineProperty(Platform, 'OS', platformDescriptor));
  it.each([
    ['android', RESULTS.BLOCKED, true],
    ['android', RESULTS.UNAVAILABLE, true],
    ['android', RESULTS.DENIED, false],
    ['ios', RESULTS.BLOCKED, false],
    ['ios', RESULTS.UNAVAILABLE, false],
  ])(
    '%s request returning %s uses Settings alert: %s',
    async (platform, status, settingsAlert) => {
      jest.clearAllMocks();
      Object.defineProperty(Platform, 'OS', {
        value: platform,
        configurable: true,
      });
      (checkNotifications as jest.Mock).mockResolvedValue({
        status: RESULTS.DENIED,
      });
      (requestNotifications as jest.Mock).mockResolvedValue({
        status,
        settings: {},
      });
      (showNotificationsDisabled as jest.Mock).mockImplementation(answer => {
        answer('denied');
        answer('allowed');
      });
      const state = {
        APP: {notificationsAccepted: true},
        WATCHLIST: {
          permissionAllowed: false,
          priceAlertsEnabled: true,
          permissionPromptShown: false,
        },
      };
      const actions: any[] = [];
      const dispatch = (action: any): any => {
        if (typeof action === 'function')
          return action(dispatch, () => state, undefined);
        actions.push(action);
        if (action.type === 'PERMISSION')
          state.WATCHLIST.permissionAllowed = action.value;
        if (action.type === 'SHOWN')
          state.WATCHLIST.permissionPromptShown = true;
        return action;
      };
      await dispatch(fixAlertNotifications('Watchlist', true, jest.fn()));
      expect(showNotificationsDisabled).toHaveBeenCalledTimes(
        settingsAlert ? 1 : 0,
      );
      const events = actions.filter(action => action.type === 'ANALYTICS');
      expect(events).toEqual([
        {
          type: 'ANALYTICS',
          event: 'Push Permission Prompt Result',
          properties: {result: 'denied', context: 'Watchlist'},
        },
      ]);
      expect(state.WATCHLIST.permissionPromptShown).toBe(true);
      await dispatch(fixAlertNotifications('Watchlist', true, jest.fn()));
      expect(
        actions.filter(action => action.type === 'ANALYTICS'),
      ).toHaveLength(1);
    },
  );
});

it('does not consume the permission prompt for a registration-only problem', async () => {
  (checkNotifications as jest.Mock).mockResolvedValueOnce({
    status: RESULTS.GRANTED,
  });
  const state = {
    APP: {notificationsAccepted: true},
    WATCHLIST: {
      permissionAllowed: true,
      priceAlertsEnabled: true,
      permissionPromptShown: false,
    },
  };
  const dispatch = jest.fn();
  await (fixAlertNotifications('Watchlist', true, jest.fn()) as any)(
    dispatch,
    () => state,
  );
  expect(dispatch).not.toHaveBeenCalledWith({type: 'SHOWN'});
  expect(dispatch).not.toHaveBeenCalledWith(
    expect.objectContaining({type: 'SHEET'}),
  );
});

it('resumes in-app opt-in after a blocked user allows notifications in system settings', async () => {
  jest.clearAllMocks();
  jest.mocked(checkNotifications).mockResolvedValueOnce({
    status: RESULTS.BLOCKED,
    settings: {},
  });
  let onReturn: ((result: 'allowed') => void) | undefined;
  jest.mocked(showNotificationsDisabled).mockImplementationOnce(callback => {
    onReturn = callback;
  });
  const state = {
    APP: {notificationsAccepted: false},
    WATCHLIST: {
      permissionAllowed: false,
      priceAlertsEnabled: true,
      permissionPromptShown: false,
    },
  };
  const openSettings = jest.fn();
  const prompt = jest.fn();
  const onResult = jest.fn();
  const dispatch = (action: any): any => {
    if (typeof action === 'function') return action(dispatch, () => state);
    if (action.type === 'PUSH') state.APP.notificationsAccepted = action.value;
    if (action.type === 'PERMISSION')
      state.WATCHLIST.permissionAllowed = action.value;
    if (action.type === 'SHOWN') state.WATCHLIST.permissionPromptShown = true;
    if (action.type === 'SHEET') prompt(action.payload);
    return action;
  };
  await dispatch(
    fixAlertNotifications('Watchlist', true, openSettings, onResult),
  );
  expect(onReturn).toBeDefined();
  // The lifecycle updates OS permission independently of the in-app toggle.
  state.WATCHLIST.permissionAllowed = true;
  jest
    .mocked(checkNotifications)
    .mockResolvedValue({status: RESULTS.GRANTED, settings: {}});
  await onReturn!('allowed');
  await onReturn!('allowed');
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(openSettings).not.toHaveBeenCalled();
  expect(state.APP.notificationsAccepted).toBe(false);
  expect(setPriceAlertsEnabled).not.toHaveBeenCalled();

  const sheet = prompt.mock.calls[0][0];
  await sheet.actions[0].action();
  expect(state.APP.notificationsAccepted).toBe(true);
  expect(setPriceAlertsEnabled).toHaveBeenCalledWith(true);
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith('allowed');
});

it.each([
  ['allowed', false, true],
  ['allowed', true, false],
  ['denied', false, false],
  ['dismissed', false, false],
] as const)(
  'resumes the banner flow on %s only when an in-app toggle is off (alerts enabled: %s)',
  async (result, priceAlertsEnabled, shouldNavigate) => {
    jest.clearAllMocks();
    jest
      .mocked(checkNotifications)
      .mockResolvedValueOnce({status: RESULTS.BLOCKED, settings: {}});
    jest
      .mocked(showNotificationsDisabled)
      .mockImplementationOnce(callback => callback?.(result));
    const state = {
      APP: {notificationsAccepted: true},
      WATCHLIST: {
        permissionAllowed: false,
        priceAlertsEnabled,
        permissionPromptShown: true,
      },
    };
    const openSettings = jest.fn();
    const dispatch = (action: any): any => {
      if (typeof action === 'function') return action(dispatch, () => state);
      if (action.type === 'PERMISSION')
        state.WATCHLIST.permissionAllowed = action.value;
      return action;
    };
    await dispatch(fixAlertNotifications('Watchlist', false, openSettings));
    expect(state.WATCHLIST.permissionAllowed).toBe(result === 'allowed');
    expect(openSettings).toHaveBeenCalledTimes(shouldNavigate ? 1 : 0);
    expect(AppEffects.setNotifications).not.toHaveBeenCalled();
    expect(setPriceAlertsEnabled).not.toHaveBeenCalled();
  },
);
