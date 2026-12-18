import React from 'react';
import {act, fireEvent, render} from '@testing-library/react-native';
import {WatchlistNotificationsBanner} from './WatchlistNotifications';
let mockPermission: boolean | undefined;
const mockDispatch = jest.fn();
const mockRetry = jest.fn(() => ({type: 'RETRY'}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn()}),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (value: string) => value}),
}));
jest.mock('../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (select: any) =>
    select({
      APP: {
        network: 'livenet',
        identity: {livenet: {pub: 'pub'}},
        notificationsAccepted: true,
      },
      WATCHLIST: {
        permissionAllowed: mockPermission,
        priceAlertsEnabled: true,
        contexts: {context: {alerts: {btc: {}}}},
      },
    }),
}));
jest.mock('../../store/watchlist/watchlist.effects', () => ({
  priceAlertsContextKey: () => 'context',
  refreshAlertPreferences: () => mockRetry(),
}));
jest.mock('./notificationPrompts.effects', () => ({}));
jest.mock('../../components/banner/Banner', () => {
  const ReactLib = require('react'),
    {Text} = require('react-native');
  return ({title, link}: any) =>
    ReactLib.createElement(
      Text,
      null,
      ReactLib.createElement(Text, null, title),
      link && ReactLib.createElement(Text, {onPress: link.onPress}, link.text),
    );
});
it('hides the delivery-off banner until permission has been checked', () => {
  mockPermission = undefined;
  const view = render(<WatchlistNotificationsBanner />);
  expect(view.queryByText('Price alerts are off')).toBeNull();
  mockPermission = false;
  view.rerender(<WatchlistNotificationsBanner />);
  expect(view.getByText('Price alerts are off')).toBeTruthy();
});

it('offers retry for an unconfirmed target without asking for permissions', async () => {
  mockPermission = true;
  const view = render(<WatchlistNotificationsBanner />);
  expect(view.queryByText('Price alerts are off')).toBeNull();
  expect(view.getByText('Price alert delivery pending')).toBeTruthy();
  await act(async () => {
    fireEvent.press(view.getByText('Retry'));
  });
  expect(mockRetry).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledWith({type: 'RETRY'});
});
