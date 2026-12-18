import React from 'react';
import {Linking, Platform} from 'react-native';
import AppsFlyer from 'react-native-appsflyer';
import {Provider} from 'react-redux';
import {render} from '@test/render';
import configureTestStore from '@test/store';
import useDeeplinks from './useDeeplinks';

jest.mock('../../Root', () => ({
  RootStacks: {TABS: 'Tabs'},
  navigationRef: {dispatch: jest.fn(), reset: jest.fn()},
}));

jest.mock('../../constants', () => ({
  ...jest.requireActual('../../constants'),
  get IS_IOS() {
    return require('react-native').Platform.OS === 'ios';
  },
}));

describe('useDeeplinks on Android', () => {
  const originalOS = Platform.OS;
  const runWhenUnlocked = jest.fn();
  let urlListener: (event: {url: string}) => void;
  let deepLinkListener: (data: unknown) => void;

  beforeEach(() => {
    Platform.OS = 'android';
    runWhenUnlocked.mockClear();
    jest
      .spyOn(Linking, 'addEventListener')
      .mockImplementation((_type, callback) => {
        urlListener = callback;
        return {remove: jest.fn()} as any;
      });
    (AppsFlyer.onDeepLink as jest.Mock).mockImplementation(callback => {
      deepLinkListener = callback;
      return jest.fn();
    });
  });

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  const subscribe = () => {
    const result: {current?: ReturnType<typeof useDeeplinks>} = {};
    const Probe = () => {
      result.current = useDeeplinks(runWhenUnlocked);
      return null;
    };
    render(
      <Provider store={configureTestStore({APP: {pinLockActive: true}})}>
        <Probe />
      </Provider>,
    );
    result.current!.subscribe!(jest.fn());
  };

  it('opens a url event once the app is unlocked', () => {
    subscribe();

    urlListener({url: 'bitpay://cloud-backup'});

    expect(runWhenUnlocked).toHaveBeenCalledTimes(1);
  });

  it('opens an AppsFlyer deep link once the app is unlocked', () => {
    subscribe();

    deepLinkListener({
      status: 'success',
      deepLinkStatus: 'FOUND',
      data: {deep_link_value: 'bitpay://cloud-backup'},
    });

    expect(runWhenUnlocked).toHaveBeenCalledTimes(1);
  });
});
