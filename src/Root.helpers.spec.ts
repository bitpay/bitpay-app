import type {AppStateStatus} from 'react-native';
import {
  createAppLockLifecycle,
  runPortfolioPopulateOnAppLaunch,
  runPostUnlockStartupWork,
} from './Root.helpers';
import * as AppActions from './store/app/app.actions';
import type {AppState} from './store/app/app.reducer';

describe('createAppLockLifecycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  const setup = (
    overrides: Partial<AppState> = {},
    isIOS = true,
    initialStatus: AppStateStatus = 'active',
  ) => {
    const state = {
      onboardingCompleted: true,
      pinLockActive: true,
      lockAuthorizedUntil: 100,
      ...overrides,
    } as AppState;
    const dispatch = jest.fn();
    const getRelativeTime = jest.fn().mockResolvedValue('200');
    const setInAppMessagesReady = jest.fn();
    let appStatus = initialStatus;
    const appLock = createAppLockLifecycle({
      dispatch,
      getAppState: () => state,
      getRelativeTime,
      getAppStatus: () => appStatus,
      isIOS,
      isNavigationReady: () => true,
      setInAppMessagesReady,
      shouldBlurCurrentScreen: () => true,
    });
    const lifecycle = {
      ...appLock,
      onAppStateChange: (status: AppStateStatus) => {
        appStatus = status;
        return appLock.onAppStateChange(status);
      },
    };
    const setAppStatus = (status: AppStateStatus) => {
      appStatus = status;
    };
    return {
      lifecycle,
      dispatch,
      getRelativeTime,
      setInAppMessagesReady,
      state,
      setAppStatus,
    };
  };

  it('resumes an iOS interruption shorter than 20 seconds even if the background deadline expired', async () => {
    const {lifecycle, dispatch, getRelativeTime, setInAppMessagesReady} =
      setup();
    await lifecycle.onAppStateChange('inactive');
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);

    expect(openLink).not.toHaveBeenCalled();
    expect(setInAppMessagesReady).toHaveBeenLastCalledWith(false);

    jest.advanceTimersByTime(19999);
    await lifecycle.onAppStateChange('active');

    expect(dispatch.mock.calls).toEqual([
      [AppActions.showBlur(true)],
      [AppActions.showBlur(false)],
    ]);
    expect(getRelativeTime).not.toHaveBeenCalled();
    expect(setInAppMessagesReady).toHaveBeenLastCalledWith(true);
    expect(openLink).toHaveBeenCalledTimes(1);

    lifecycle.runWhenUnlocked(openLink);
    expect(openLink).toHaveBeenCalledTimes(2);
  });

  it('uses the first inactive event and asks for the PIN at 20 seconds', async () => {
    const {lifecycle, dispatch, getRelativeTime, setInAppMessagesReady} = setup(
      {
        lockAuthorizedUntil: 250,
      },
    );
    await lifecycle.onAppStateChange('inactive');
    jest.advanceTimersByTime(19000);
    await lifecycle.onAppStateChange('inactive');
    jest.advanceTimersByTime(1000);

    await lifecycle.onAppStateChange('active');

    expect(getRelativeTime).not.toHaveBeenCalled();
    expect(dispatch.mock.calls.slice(-2)).toEqual([
      [AppActions.lockAuthorizedUntil(undefined)],
      [AppActions.showPinModal({type: 'check'})],
    ]);
    expect(setInAppMessagesReady).not.toHaveBeenCalledWith(true);
  });

  it.each([
    [199, false],
    [200, true],
  ])(
    'preserves the background deadline of %s on iOS',
    async (deadline, allowed) => {
      const {lifecycle, dispatch, getRelativeTime} = setup({
        lockAuthorizedUntil: deadline,
      });
      await lifecycle.onAppStateChange('inactive');
      await lifecycle.onAppStateChange('background');
      await lifecycle.onAppStateChange('inactive');
      await lifecycle.onAppStateChange('active');

      expect(getRelativeTime).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenLastCalledWith(
        allowed
          ? AppActions.showBlur(false)
          : AppActions.showPinModal({type: 'check'}),
      );
      expect(dispatch).toHaveBeenCalledWith(
        AppActions.lockAuthorizedUntil(allowed ? 220 : undefined),
      );
    },
  );

  it('checks the background deadline during a send confirmation', async () => {
    const {lifecycle, dispatch} = setup({
      pinLockActive: false,
      biometricLockActive: true,
      checkingBiometricForSending: true,
    });
    const openLink = jest.fn();
    await lifecycle.onAppStateChange('inactive');
    await lifecycle.onAppStateChange('background');
    lifecycle.runWhenUnlocked(openLink);
    await lifecycle.onAppStateChange('inactive');
    await lifecycle.onAppStateChange('active');

    expect(dispatch).toHaveBeenCalledWith(
      AppActions.checkingBiometricForSending(false),
    );
    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showBiometricModal({}),
    );
    expect(openLink).not.toHaveBeenCalled();
  });

  it('resumes a send confirmation without checking the clock', async () => {
    const {lifecycle, dispatch, getRelativeTime} = setup({
      pinLockActive: false,
      biometricLockActive: true,
      checkingBiometricForSending: true,
    });
    const openLink = jest.fn();
    await lifecycle.onAppStateChange('inactive');
    lifecycle.runWhenUnlocked(openLink);
    jest.advanceTimersByTime(25000);
    await lifecycle.onAppStateChange('active');

    expect(getRelativeTime).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenLastCalledWith(AppActions.showBlur(false));
    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('asks for the lock on launch when a send confirmation flag was left without a deadline', async () => {
    const {lifecycle, dispatch, setInAppMessagesReady} = setup({
      checkingBiometricForSending: true,
      lockAuthorizedUntil: undefined,
    });
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);
    await lifecycle.onAppStateChange('active');

    expect(dispatch).toHaveBeenCalledWith(
      AppActions.checkingBiometricForSending(false),
    );
    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showPinModal({type: 'check'}),
    );
    expect(setInAppMessagesReady).not.toHaveBeenCalledWith(true);
    expect(openLink).not.toHaveBeenCalled();
  });

  it('asks for the lock when the clock reports a negative uptime', async () => {
    const {lifecycle, dispatch, getRelativeTime} = setup();
    getRelativeTime.mockResolvedValue('-1');
    await lifecycle.onAppStateChange('background');
    await lifecycle.onAppStateChange('active');

    expect(getRelativeTime).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showPinModal({type: 'check'}),
    );
  });

  it('opens links while the in-app browser covers the lock', async () => {
    const {lifecycle, dispatch} = setup({inAppBrowserOpen: true});
    await lifecycle.onAppStateChange('background');
    await lifecycle.onAppStateChange('active');
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);

    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showPinModal({type: 'check'}),
    );
    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('keeps a background check pending across a newer interruption and ignores the older clock reply', async () => {
    const {lifecycle, dispatch, getRelativeTime, setInAppMessagesReady} =
      setup();
    let replyToFirstCheck!: (time: string) => void;
    let replyToSecondCheck!: (time: string) => void;
    getRelativeTime
      .mockReturnValueOnce(
        new Promise<string>(resolve => {
          replyToFirstCheck = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise<string>(resolve => {
          replyToSecondCheck = resolve;
        }),
      );

    await lifecycle.onAppStateChange('background');
    const firstCheck = lifecycle.onAppStateChange('active');
    await lifecycle.onAppStateChange('inactive');
    const secondCheck = lifecycle.onAppStateChange('active');
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);

    replyToFirstCheck('99');
    await firstCheck;

    expect(getRelativeTime).toHaveBeenCalledTimes(2);
    expect(dispatch).not.toHaveBeenCalledWith(AppActions.showBlur(false));
    expect(setInAppMessagesReady).not.toHaveBeenCalledWith(true);
    expect(openLink).not.toHaveBeenCalled();

    replyToSecondCheck('200');
    await secondCheck;

    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showPinModal({type: 'check'}),
    );
    expect(openLink).not.toHaveBeenCalled();

    lifecycle.onUnlocked();

    expect(setInAppMessagesReady).toHaveBeenLastCalledWith(true);
    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('waits for onboarding before resuming Braze', async () => {
    const {lifecycle, setInAppMessagesReady, state} = setup({
      onboardingCompleted: false,
    });
    await lifecycle.onAppStateChange('inactive');
    await lifecycle.onAppStateChange('active');

    expect(setInAppMessagesReady).not.toHaveBeenCalledWith(true);

    state.onboardingCompleted = true;
    lifecycle.onOnboardingCompleted();

    expect(setInAppMessagesReady).toHaveBeenLastCalledWith(true);
  });

  it('waits for the startup lock when the session has not been authenticated', async () => {
    const {lifecycle, dispatch} = setup({lockAuthorizedUntil: undefined});
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);
    await lifecycle.onAppStateChange('inactive');
    await lifecycle.onAppStateChange('active');

    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showPinModal({type: 'check'}),
    );
    expect(openLink).not.toHaveBeenCalled();

    lifecycle.onUnlocked();

    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('uses the live AppState when authentication succeeds', () => {
    const {lifecycle, setAppStatus, setInAppMessagesReady} = setup(
      {},
      true,
      'inactive',
    );
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);

    setAppStatus('active');
    lifecycle.onUnlocked();

    expect(setInAppMessagesReady).toHaveBeenLastCalledWith(true);
    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('does not relock when Face ID succeeds before its long system sheet returns to active', async () => {
    const {lifecycle, dispatch, getRelativeTime, state} = setup({
      pinLockActive: false,
      biometricLockActive: true,
      showBiometricModal: true,
      lockAuthorizedUntil: undefined,
    });
    const openLink = jest.fn();
    lifecycle.runWhenUnlocked(openLink);
    await lifecycle.onAppStateChange('inactive');

    jest.advanceTimersByTime(25000);
    state.showBiometricModal = false;
    state.lockAuthorizedUntil = 220;
    lifecycle.onUnlocked();

    expect(openLink).not.toHaveBeenCalled();
    await lifecycle.onAppStateChange('active');

    expect(getRelativeTime).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalledWith(
      AppActions.showBiometricModal({}),
    );
    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('uses the stored deadline on Android even after a short interruption', async () => {
    const {lifecycle, dispatch, getRelativeTime} = setup({}, false);
    await lifecycle.onAppStateChange('inactive');
    await lifecycle.onAppStateChange('active');

    expect(getRelativeTime).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenLastCalledWith(
      AppActions.showPinModal({type: 'check'}),
    );
  });
});

describe('runPortfolioPopulateOnAppLaunch', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  const makeArgs = (overrides: Record<string, any> = {}) => ({
    dispatch: jest.fn(),
    failedAppInit: false,
    launchPopulateStartedRef: {current: false},
    logger: {warn: jest.fn()},
    onboardingCompleted: true,
    populatePortfolioActionCreator: jest.fn(() => ({type: 'POPULATE'})),
    ...overrides,
  });

  it('schedules populate without dispatching synchronously and fires once per launch session', () => {
    const args = makeArgs();

    runPortfolioPopulateOnAppLaunch(args);
    runPortfolioPopulateOnAppLaunch(args);

    expect(args.launchPopulateStartedRef.current).toBe(true);
    expect(args.populatePortfolioActionCreator).not.toHaveBeenCalled();
    expect(args.dispatch).not.toHaveBeenCalled();

    jest.runOnlyPendingTimers();

    expect(args.populatePortfolioActionCreator).toHaveBeenCalledTimes(1);
    expect(args.dispatch).toHaveBeenCalledTimes(1);
    expect(args.dispatch).toHaveBeenCalledWith({type: 'POPULATE'});
  });

  it('does not fire before onboarding is complete', () => {
    const args = makeArgs({onboardingCompleted: false});

    runPortfolioPopulateOnAppLaunch(args);
    jest.runOnlyPendingTimers();

    expect(args.populatePortfolioActionCreator).not.toHaveBeenCalled();
    expect(args.dispatch).not.toHaveBeenCalled();
    expect(args.launchPopulateStartedRef.current).toBe(false);
  });

  it('does not fire when app init failed', () => {
    const args = makeArgs({failedAppInit: true});

    runPortfolioPopulateOnAppLaunch(args);
    jest.runOnlyPendingTimers();

    expect(args.populatePortfolioActionCreator).not.toHaveBeenCalled();
    expect(args.dispatch).not.toHaveBeenCalled();
    expect(args.launchPopulateStartedRef.current).toBe(false);
  });

  it('logs async dispatch failures without throwing', async () => {
    const args = makeArgs({
      dispatch: jest.fn(() => Promise.reject(new Error('populate failed'))),
    });

    runPortfolioPopulateOnAppLaunch(args);
    jest.runOnlyPendingTimers();
    await Promise.resolve();
    await Promise.resolve();

    expect(args.logger.warn).toHaveBeenCalledWith(
      '[portfolio] Launch populate failed: populate failed',
    );
  });

  it('logs synchronous dispatch failures from the scheduled callback', () => {
    const args = makeArgs({
      dispatch: jest.fn(() => {
        throw new Error('sync populate failed');
      }),
    });

    runPortfolioPopulateOnAppLaunch(args);

    expect(args.logger.warn).not.toHaveBeenCalled();

    jest.runOnlyPendingTimers();

    expect(args.logger.warn).toHaveBeenCalledWith(
      '[portfolio] Launch populate failed: sync populate failed',
    );
  });
});

describe('runPostUnlockStartupWork', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('runs launch populate only after existing post-unlock startup fixes', async () => {
    const calls: string[] = [];
    const pushCall = (name: string) => async () => {
      calls.push(name);
    };

    await runPostUnlockStartupWork({
      accountEvmCreationMigrationComplete: false,
      accountSvmCreationMigrationComplete: false,
      runAddressFix: pushCall('address'),
      runCompleteEvmWalletsAccountFix: pushCall('evm'),
      runCompleteSvmWalletsAccountFix: pushCall('svm'),
      runPortfolioPopulateOnAppLaunch: () => calls.push('schedule-populate'),
      runSvmAddressCreationFix: pushCall('svm-address'),
      sleep: async () => {
        calls.push('sleep');
      },
      svmAddressFixComplete: false,
      urlHandler: () => calls.push('url'),
    });

    expect(calls).toEqual([
      'address',
      'sleep',
      'evm',
      'sleep',
      'svm',
      'sleep',
      'svm-address',
      'url',
      'schedule-populate',
    ]);
  });

  it('does not synchronously dispatch launch populate before returning', async () => {
    const calls: string[] = [];
    const dispatch = jest.fn((action: any) => {
      calls.push('dispatch');
      return action;
    });
    const launchPopulateStartedRef = {current: false};
    const populatePortfolioActionCreator = jest.fn(() => {
      calls.push('create-action');
      return {type: 'POPULATE'};
    });

    await runPostUnlockStartupWork({
      accountEvmCreationMigrationComplete: true,
      accountSvmCreationMigrationComplete: true,
      runAddressFix: async () => {
        calls.push('address');
      },
      runCompleteEvmWalletsAccountFix: async () => {
        calls.push('evm');
      },
      runCompleteSvmWalletsAccountFix: async () => {
        calls.push('svm');
      },
      runPortfolioPopulateOnAppLaunch: () => {
        calls.push('schedule-populate');
        runPortfolioPopulateOnAppLaunch({
          dispatch,
          failedAppInit: false,
          launchPopulateStartedRef,
          onboardingCompleted: true,
          populatePortfolioActionCreator,
        });
      },
      runSvmAddressCreationFix: async () => {
        calls.push('svm-address');
      },
      sleep: async () => {
        calls.push('sleep');
      },
      svmAddressFixComplete: true,
      urlHandler: () => calls.push('url'),
    });

    expect(calls).toEqual(['address', 'url', 'schedule-populate']);
    expect(populatePortfolioActionCreator).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();

    jest.runOnlyPendingTimers();

    expect(calls).toEqual([
      'address',
      'url',
      'schedule-populate',
      'create-action',
      'dispatch',
    ]);
  });
});
