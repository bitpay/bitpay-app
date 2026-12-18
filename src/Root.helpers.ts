import type {AppStateStatus} from 'react-native';
import {LOCK_AUTHORIZED_TIME} from './constants/Lock';
import * as AppActions from './store/app/app.actions';
import type {AppState} from './store/app/app.reducer';
import type {AppActionType} from './store/app/app.types';
import {logManager} from './managers/LogManager';
import {formatUnknownError} from './utils/errors/formatUnknownError';

type BooleanRef = {
  current: boolean;
};

type AppLockLifecycleOptions = {
  dispatch: (action: AppActionType) => void;
  getAppState: () => AppState;
  getRelativeTime: () => Promise<string>;
  getAppStatus: () => AppStateStatus | null;
  isIOS: boolean;
  isNavigationReady: () => boolean;
  setInAppMessagesReady: (ready: boolean) => void;
  shouldBlurCurrentScreen: () => boolean;
};

export const createAppLockLifecycle = ({
  dispatch,
  getAppState,
  getRelativeTime,
  getAppStatus,
  isIOS,
  isNavigationReady,
  setInAppMessagesReady,
  shouldBlurCurrentScreen,
}: AppLockLifecycleOptions) => {
  let activeTransition = 0;
  let needsBackgroundCheck = getAppStatus() === 'background';
  let inactiveSince: number | undefined;
  let foregroundReady = false;
  const pendingLinks: Array<() => void> = [];

  const hasAppLock = ({pinLockActive, biometricLockActive}: AppState) =>
    pinLockActive || biometricLockActive;

  const isLockModalVisible = ({
    showBiometricModal,
    biometricModalConfig,
    showPinModal,
    pinModalConfig,
  }: AppState) =>
    (showBiometricModal && !biometricModalConfig?.onClose) ||
    (showPinModal &&
      pinModalConfig?.type === 'check' &&
      !pinModalConfig.onClose);

  const onOnboardingCompleted = () => {
    const state = getAppState();
    if (
      foregroundReady &&
      state.onboardingCompleted &&
      !isLockModalVisible(state)
    ) {
      setInAppMessagesReady(true);
    }
  };

  const onUnlocked = () => {
    if (isLockModalVisible(getAppState())) {
      return;
    }
    inactiveSince = undefined;
    if (getAppStatus() !== 'active') {
      return;
    }
    activeTransition += 1;
    needsBackgroundCheck = false;
    foregroundReady = true;
    onOnboardingCompleted();
    pendingLinks.splice(0).forEach(openLink => openLink());
  };

  const finishResume = () => {
    dispatch(AppActions.showBlur(false));
    onUnlocked();
  };

  const requestLock = () => {
    needsBackgroundCheck = false;
    foregroundReady = false;
    const state = getAppState();
    dispatch(AppActions.lockAuthorizedUntil(undefined));

    if (state.biometricLockActive) {
      dispatch(AppActions.showBiometricModal({}));
    } else {
      dispatch(AppActions.showPinModal({type: 'check'}));
      state.pinModalConfig?.onClose?.(false);
    }
  };

  const onAppStateChange = async (status: AppStateStatus) => {
    const transition = ++activeTransition;
    const state = getAppState();
    const navigationReady = isNavigationReady();

    if (status !== 'active') {
      foregroundReady = false;
      setInAppMessagesReady(false);
      if (status === 'background') {
        needsBackgroundCheck = true;
      }
      if (isIOS && status === 'inactive') {
        inactiveSince ??= performance.now();
      }
      if (navigationReady && state.onboardingCompleted) {
        dispatch(
          AppActions.showBlur(
            !state.failedAppInit &&
              !(status === 'inactive' && state.checkingBiometricForSending) &&
              shouldBlurCurrentScreen(),
          ),
        );
      }
      return;
    }

    const inactiveStartedAt = inactiveSince;
    inactiveSince = undefined;

    if (!navigationReady) {
      return;
    }
    if (!state.onboardingCompleted) {
      if (
        !hasAppLock(state) ||
        (state.lockAuthorizedUntil && !isLockModalVisible(state))
      ) {
        onUnlocked();
      }
      return;
    }
    if (state.checkingBiometricForSending) {
      dispatch(AppActions.checkingBiometricForSending(false));
    }
    if (state.failedAppInit) {
      dispatch(AppActions.showBlur(false));
      return;
    }
    if (!hasAppLock(state)) {
      finishResume();
      return;
    }
    if (isLockModalVisible(state)) {
      return;
    }
    if (!state.lockAuthorizedUntil) {
      requestLock();
      return;
    }
    if (state.checkingBiometricForSending && !needsBackgroundCheck) {
      finishResume();
      return;
    }
    if (isIOS && !needsBackgroundCheck && inactiveStartedAt !== undefined) {
      if (performance.now() - inactiveStartedAt < LOCK_AUTHORIZED_TIME * 1000) {
        finishResume();
      } else {
        requestLock();
      }
      return;
    }

    const timeSinceBoot = Number(await getRelativeTime().catch(() => NaN));
    if (transition !== activeTransition || getAppStatus() !== 'active') {
      return;
    }
    const currentState = getAppState();
    if (!hasAppLock(currentState)) {
      finishResume();
      return;
    }
    if (isLockModalVisible(currentState)) {
      return;
    }

    if (
      Number.isFinite(timeSinceBoot) &&
      timeSinceBoot >= 0 &&
      Number(currentState.lockAuthorizedUntil) >= timeSinceBoot
    ) {
      dispatch(
        AppActions.lockAuthorizedUntil(timeSinceBoot + LOCK_AUTHORIZED_TIME),
      );
      finishResume();
    } else {
      requestLock();
    }
  };

  const runWhenUnlocked = (openLink: () => void) => {
    const state = getAppState();
    if (foregroundReady || !hasAppLock(state) || state.inAppBrowserOpen) {
      openLink();
    } else {
      pendingLinks.push(openLink);
    }
  };

  return {onAppStateChange, onOnboardingCompleted, onUnlocked, runWhenUnlocked};
};

type LaunchPopulateArgs = {
  dispatch: (action: any) => any;
  failedAppInit: boolean;
  launchPopulateStartedRef: BooleanRef;
  onboardingCompleted: boolean;
  populatePortfolioActionCreator: () => any;
  logger?: Pick<typeof logManager, 'warn'>;
};

type PostUnlockStartupWorkArgs = {
  accountEvmCreationMigrationComplete: boolean;
  accountSvmCreationMigrationComplete: boolean;
  runAddressFix: () => Promise<void>;
  runCompleteEvmWalletsAccountFix: () => Promise<void>;
  runCompleteSvmWalletsAccountFix: () => Promise<void>;
  runPortfolioPopulateOnAppLaunch: () => void;
  runSvmAddressCreationFix: () => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  svmAddressFixComplete: boolean;
  urlHandler: () => unknown;
};

export const runPortfolioPopulateOnAppLaunch = ({
  dispatch,
  failedAppInit,
  launchPopulateStartedRef,
  logger = logManager,
  onboardingCompleted,
  populatePortfolioActionCreator,
}: LaunchPopulateArgs): void => {
  if (
    launchPopulateStartedRef.current ||
    !onboardingCompleted ||
    failedAppInit
  ) {
    return;
  }

  launchPopulateStartedRef.current = true;

  setTimeout(() => {
    try {
      const result = dispatch(populatePortfolioActionCreator() as any);
      void Promise.resolve(result).catch(error => {
        logger.warn(
          `[portfolio] Launch populate failed: ${formatUnknownError(error)}`,
        );
      });
    } catch (error: unknown) {
      logger.warn(
        `[portfolio] Launch populate failed: ${formatUnknownError(error)}`,
      );
    }
  }, 0);
};

export const runPostUnlockStartupWork = async ({
  accountEvmCreationMigrationComplete,
  accountSvmCreationMigrationComplete,
  runAddressFix,
  runCompleteEvmWalletsAccountFix,
  runCompleteSvmWalletsAccountFix,
  runPortfolioPopulateOnAppLaunch: runPortfolioPopulate,
  runSvmAddressCreationFix,
  sleep,
  svmAddressFixComplete,
  urlHandler,
}: PostUnlockStartupWorkArgs): Promise<void> => {
  await runAddressFix();
  if (!accountEvmCreationMigrationComplete) {
    await sleep(1000);
    await runCompleteEvmWalletsAccountFix();
  }
  if (!accountSvmCreationMigrationComplete) {
    await sleep(1000);
    await runCompleteSvmWalletsAccountFix();
  }
  if (!svmAddressFixComplete) {
    await sleep(1000);
    await runSvmAddressCreationFix();
  }
  void urlHandler();
  runPortfolioPopulate();
};
