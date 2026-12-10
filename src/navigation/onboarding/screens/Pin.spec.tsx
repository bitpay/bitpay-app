import React from 'react';
import {NativeModules} from 'react-native';
import {act, fireEvent, render} from '@test/render';
import Pin from './Pin';

const mockDispatch = jest.fn();
const mockSimplePrompt = jest.fn();
const mockIsSensorAvailable = jest.fn();
const mockCheckFaceIdPermissions = jest.fn();
const getRelativeTime = jest.fn<Promise<string>, []>();

jest.mock('react-native-biometrics', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    isSensorAvailable: mockIsSensorAvailable,
    simplePrompt: mockSimplePrompt,
  })),
  BiometryTypes: {FaceID: 'FaceID', TouchID: 'TouchID'},
}));

const mockState = {APP: {pinLockActive: false, biometricLockActive: false}};

jest.mock('../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
  useLogger: () => ({debug: jest.fn(), error: jest.fn()}),
  useMount: jest.requireActual('../../../utils/hooks/useMount').useMount,
}));

jest.mock('../../../store/app', () => ({
  AppActions: {
    biometricLockActive: (active: boolean) => ({
      type: 'TEST/BIOMETRIC_LOCK',
      active,
    }),
    lockAuthorizedUntil: (authorizedUntil: number) => ({
      type: 'TEST/LOCK_AUTHORIZED_UNTIL',
      authorizedUntil,
    }),
    setPinInteractionDone: () => ({type: 'TEST/PIN_DONE'}),
  },
  AppEffects: {
    checkFaceIdPermissions: () => mockCheckFaceIdPermissions(),
  },
}));

jest.mock('../../../components/button/Button', () => {
  const ReactLib = require('react');
  const {Pressable} = require('react-native');
  return {
    __esModule: true,
    default: ({children, ...props}: any) =>
      ReactLib.createElement(Pressable, props, children),
  };
});

const renderPin = (navigation: object) =>
  render(
    <Pin
      navigation={navigation as any}
      route={{key: 'Pin', name: 'Pin'} as any}
    />,
  );

describe('Pin', () => {
  const originalTimer = NativeModules.Timer;

  beforeEach(() => {
    jest.clearAllMocks();
    getRelativeTime.mockResolvedValue('1000');
    NativeModules.Timer = {getRelativeTime};
    mockState.APP.pinLockActive = false;
    mockIsSensorAvailable.mockResolvedValue({
      available: true,
      biometryType: 'FaceID',
    });
  });

  afterEach(() => {
    NativeModules.Timer = originalTimer;
  });

  it.each([false, true])(
    'continues only when biometric verification succeeds (%s)',
    async success => {
      mockSimplePrompt.mockResolvedValue({success});
      const navigation = {
        replace: jest.fn(),
        isFocused: () => true,
      };
      const {getByTestId} = renderPin(navigation);
      await act(async () => undefined);
      await act(async () => fireEvent.press(getByTestId('biometric-button')));

      expect(mockCheckFaceIdPermissions).toHaveBeenCalledTimes(1);
      expect(mockSimplePrompt).toHaveBeenCalledWith({
        promptMessage: 'Verify your identity',
      });
      if (success) {
        expect(mockDispatch).toHaveBeenCalledWith({
          type: 'TEST/LOCK_AUTHORIZED_UNTIL',
          authorizedUntil: 1020,
        });
        expect(mockDispatch).toHaveBeenCalledWith({
          type: 'TEST/BIOMETRIC_LOCK',
          active: true,
        });
        expect(navigation.replace).toHaveBeenCalledWith('TermsOfUse');
      } else {
        expect(getRelativeTime).not.toHaveBeenCalled();
        expect(mockDispatch).not.toHaveBeenCalled();
        expect(navigation.replace).not.toHaveBeenCalled();
      }
    },
  );

  it('leaves the app lock unchanged if the screen loses focus before the clock responds', async () => {
    let releaseTimer: (uptime: string) => void = () => {};
    getRelativeTime.mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          releaseTimer = resolve;
        }),
    );
    mockSimplePrompt.mockResolvedValue({success: true});
    const navigation = {
      replace: jest.fn(),
      isFocused: jest.fn(() => true),
    };
    const {getByTestId} = renderPin(navigation);
    await act(async () => undefined);
    await act(async () => {
      void fireEvent.press(getByTestId('biometric-button'));
    });

    expect(getRelativeTime).toHaveBeenCalledTimes(1);
    navigation.isFocused.mockReturnValue(false);
    await act(async () => releaseTimer('1000'));

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('prompts for biometrics when tapped before sensor detection finishes', async () => {
    mockIsSensorAvailable.mockReturnValueOnce(new Promise(() => {}));
    mockSimplePrompt.mockResolvedValue({success: true});
    const navigation = {replace: jest.fn(), isFocused: () => true};
    const {getByTestId} = renderPin(navigation);

    await act(async () => fireEvent.press(getByTestId('biometric-button')));

    expect(mockSimplePrompt).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith('TermsOfUse');
  });

  it('skips to the terms when the app lock is already set up', () => {
    mockState.APP.pinLockActive = true;
    const navigation = {replace: jest.fn(), isFocused: () => true};

    const {queryByTestId} = renderPin(navigation);

    expect(navigation.replace).toHaveBeenCalledWith('TermsOfUse');
    expect(queryByTestId('pin-button')).toBeNull();
  });
});
