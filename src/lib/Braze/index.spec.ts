import Braze from '@braze/react-native-sdk';
import {checkNotifications, RESULTS} from 'react-native-permissions';
import {BrazeClientWrapper} from '.';

jest.mock('@env', () => ({}));
jest.mock('@braze/react-native-sdk', () => ({
  initialize: jest.fn(),
  getDeviceId: jest.fn(),
  logCustomEvent: jest.fn(),
  changeUser: jest.fn(),
  setEmail: jest.fn(),
  requestImmediateDataFlush: jest.fn(),
  requestPushPermission: jest.fn(),
}));

jest.mock('react-native-permissions', () => ({
  checkNotifications: jest.fn(),
  RESULTS: {
    DENIED: 'denied',
    GRANTED: 'granted',
    LIMITED: 'limited',
  },
}));

jest.mock('../../managers/LogManager', () => ({
  logManager: {
    debug: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

describe('BrazeClientWrapper without SDK configuration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('disables Braze without calling the native SDK', async () => {
    const wrapper = new BrazeClientWrapper();

    await wrapper.init();

    expect(wrapper.getStatus()).toBe('disabled');
    expect(wrapper.isReady()).toBe(false);
    expect(Braze.initialize).not.toHaveBeenCalled();
  });

  it('ignores SDK operations while disabled', async () => {
    const wrapper = new BrazeClientWrapper();
    await wrapper.init();

    await wrapper.identify('user-id', {country: 'AR'});
    await wrapper.screen('Home');
    await wrapper.track('Opened App');

    expect(Braze.changeUser).not.toHaveBeenCalled();
    expect(Braze.logCustomEvent).not.toHaveBeenCalled();
    await expect(wrapper.getDeviceId()).resolves.toBeNull();
    expect(Braze.getDeviceId).not.toHaveBeenCalled();
  });
});

describe('Braze with SDK configuration', () => {
  const env = jest.requireMock('@env');
  const native = jest.mocked(Braze.getDeviceId);
  const id = 'da85e543-cfc3-4abe-a118-06c389bcca37';
  let wrapper: BrazeClientWrapper;

  beforeEach(async () => {
    Object.assign(env, {
      BRAZE_API_ENDPOINT: 'test.invalid',
      BRAZE_API_KEY_ANDROID: 'test',
      BRAZE_API_KEY_IOS: 'test',
    });
    native.mockReset();
    wrapper = new BrazeClientWrapper();
    await wrapper.init();
  });
  afterEach(() => {
    jest.useRealTimers();
    Object.keys(env).forEach(key => delete env[key]);
  });

  it('does not apply stale attributes after switching users during a permission check', async () => {
    const result = {status: RESULTS.DENIED, settings: {}};
    let release!: () => void;
    const checking = new Promise<void>(started => {
      jest.mocked(checkNotifications).mockImplementationOnce(
        () =>
          new Promise(resolve => {
            release = () => resolve(result);
            started();
          }),
      );
    });
    let current = 'A';
    const stale = wrapper.identify(
      'A',
      {email: 'a@example.com'},
      () => current === 'A',
    );
    await checking;
    current = 'B';
    jest.mocked(checkNotifications).mockResolvedValueOnce(result);
    const traits = {email: 'b@example.com'};
    await wrapper.identify('B', traits);
    release();
    await stale;
    expect(Braze.setEmail).toHaveBeenCalledTimes(1);
    expect(Braze.setEmail).toHaveBeenCalledWith(traits.email);
    await wrapper.identify('B', traits);
    expect(Braze.changeUser).toHaveBeenCalledTimes(2);
  });

  it('returns a canonical UUID and rechecks the SDK on every lookup', async () => {
    native.mockImplementationOnce(cb => cb(undefined, id.toUpperCase()));
    native.mockImplementationOnce(cb => cb({message: 'unavailable'}, id));
    await expect(wrapper.getDeviceId()).resolves.toBe(id);
    await expect(wrapper.getDeviceId()).resolves.toBeNull();
  });

  it.each([
    undefined,
    '',
    'undefined',
    'not a UUID',
    '00000000-0000-0000-0000-000000000000',
  ])('treats an unusable SDK result (%s) as no target', async value => {
    native.mockImplementationOnce(cb => cb(undefined, value));
    await expect(wrapper.getDeviceId()).resolves.toBeNull();
  });

  it('resolves without a target if the bridge throws or never calls back', async () => {
    native.mockImplementationOnce(() => {
      throw new Error('No bridge');
    });
    await expect(wrapper.getDeviceId()).resolves.toBeNull();
    jest.useFakeTimers();
    const pending = wrapper.getDeviceId();
    await Promise.resolve();
    jest.advanceTimersByTime(2000);
    await expect(pending).resolves.toBeNull();
  });
});
