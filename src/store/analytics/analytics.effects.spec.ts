import {Analytics} from './analytics.effects';
import {MixpanelWrapper} from '../../lib/Mixpanel';
import {BrazeWrapper} from '../../lib/Braze';
import {AppsFlyerWrapper} from '../../utils/appsFlyer';
import {tradeSourceProperties} from './trade-source';

const mockSet = jest.fn();
const mockIdentify = jest.fn();
jest.mock('@env', () => ({MIXPANEL_PROJECT_TOKEN: 'test-only'}));
jest.mock('../../constants/config', () => ({
  APP_ANALYTICS_ENABLED: true,
  APP_VERSION: '1',
}));
jest.mock('mixpanel-react-native', () => ({
  Mixpanel: jest.fn(() => ({
    init: async () => {},
    identify: (id: string) => mockIdentify(id),
    reset: jest.fn(),
    getPeople: () => ({set: mockSet}),
    track: jest.fn(),
  })),
}));
jest.mock('../../lib/Braze', () => ({
  BrazeWrapper: {init: jest.fn(), identify: jest.fn(), track: jest.fn()},
}));
jest.mock('../../utils/appsFlyer', () => ({
  AppsFlyerWrapper: {init: jest.fn(), track: jest.fn()},
}));
jest.mock('../../managers/LogManager', () => ({
  logManager: {
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

const profile = {
  watchlist_assets: ['btc'],
  watchlist_count: 1,
  price_alert_count: 0,
  price_alerts_enabled: true,
};
const identify = (id: string, paired = true, traits?: Record<string, string>) =>
  (Analytics.identify(id, traits) as any)(jest.fn(), () => ({
    APP: {network: 'livenet', brazeEid: id},
    BITPAY_ID: {
      user: {livenet: paired ? {eid: id} : null},
      apiToken: {livenet: paired ? 'token' : null},
    },
  }));
beforeAll(async () => {
  await (Analytics.initialize() as any)(jest.fn());
});
beforeEach(async () => {
  Analytics.watchlistProfile(undefined, profile);
  await MixpanelWrapper.reset();
  jest.clearAllMocks();
});

it('sets only the latest profile after identification, skips duplicates, and does not emit an event', async () => {
  Analytics.watchlistProfile('A', profile);
  const latest = {...profile, price_alert_count: 1};
  Analytics.watchlistProfile('A', latest);
  expect(mockSet).not.toHaveBeenCalled();
  await identify('A');
  Analytics.watchlistProfile('A', {...latest});
  expect(mockSet).toHaveBeenCalledTimes(1);
  expect(mockSet).toHaveBeenCalledWith(latest);
  expect(BrazeWrapper.track).not.toHaveBeenCalled();
  expect(AppsFlyerWrapper.track).not.toHaveBeenCalled();
});

it('guards account transitions, account merges and logout', async () => {
  await identify('A');
  Analytics.watchlistProfile('B', profile);
  expect(mockSet).not.toHaveBeenCalled();
  await identify('B');
  Analytics.startMergingUser();
  const disabled = {...profile, price_alerts_enabled: false};
  Analytics.watchlistProfile('B', disabled);
  expect(mockSet).toHaveBeenCalledTimes(1);
  Analytics.endMergingUser();
  expect(mockSet).toHaveBeenLastCalledWith(disabled);
  await MixpanelWrapper.reset();
  Analytics.watchlistProfile('B', profile);
  expect(mockSet).toHaveBeenCalledTimes(2);
});

it('ignores a stale identify completing after another user was identified', async () => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => {
    release = resolve;
  });
  mockIdentify.mockReturnValueOnce(wait);
  const stale = identify('A');
  await Promise.resolve();
  await identify('B');
  release();
  await stale;
  Analytics.watchlistProfile('A', profile);
  expect(mockSet).not.toHaveBeenCalled();
  Analytics.watchlistProfile('B', profile);
  expect(mockSet).toHaveBeenCalledTimes(1);
});

it('keeps the push identity on a logged-out launch without identifying the previous Mixpanel user', async () => {
  await identify('previous', false);
  expect(BrazeWrapper.identify).toHaveBeenCalledWith(
    'previous',
    undefined,
    expect.any(Function),
  );
  expect(mockIdentify).not.toHaveBeenCalled();
  const anonymous = '7b0be6d3-ff64-49eb-a541-0fc671453121';
  await identify(anonymous, false);
  expect(mockIdentify).toHaveBeenCalledWith(anonymous);
});

it.each([undefined, {firstName: 'New'}])(
  'preserves pending attributes during same-account identification with %p',
  async update => {
    let release!: () => void;
    const wait = new Promise<void>(resolve => {
      release = resolve;
    });
    const applied: Record<string, unknown> = {};
    const identifyBraze = async (traits?: object, current?: () => boolean) => {
      if (current?.()) Object.assign(applied, traits);
    };
    jest
      .mocked(BrazeWrapper.identify)
      .mockImplementationOnce(async (_, traits, current) => {
        await wait;
        await identifyBraze(traits, current);
      })
      .mockImplementationOnce((_, traits, current) =>
        identifyBraze(traits, current),
      );
    const traits = {firstName: 'Old', email: 'user@example.test'};
    const account = identify('A', true, traits);
    const startup = identify('A', true, update);
    await startup;
    release();
    await account;
    expect(applied).toEqual({...traits, ...update});
    expect(mockIdentify.mock.calls).toEqual([['A']]);
  },
);

it('ignores identification still waiting for Braze when accounts switch', async () => {
  let release!: () => void;
  jest.mocked(BrazeWrapper.identify).mockReturnValueOnce(
    new Promise<void>(resolve => {
      release = resolve;
    }),
  );
  const stale = identify('A', true, {email: 'a@example.test'});
  await identify('B');
  expect(jest.mocked(BrazeWrapper.identify).mock.calls[1][1]).toBeUndefined();
  release();
  await stale;
  Analytics.watchlistProfile('B', profile);
  expect(mockIdentify.mock.calls).toEqual([['B']]);
  expect(mockSet).toHaveBeenCalledWith(profile);
});

it('invalidates pending Braze identification and the cached profile on logout', async () => {
  let release!: () => void;
  jest.mocked(BrazeWrapper.identify).mockReturnValueOnce(
    new Promise<void>(resolve => {
      release = resolve;
    }),
  );
  Analytics.watchlistProfile('A', profile);
  const stale = identify('A', true, {email: 'a@example.test'});
  const isCurrent = jest.mocked(BrazeWrapper.identify).mock.calls[0][2]!;
  expect(isCurrent()).toBe(true);
  await Analytics.resetIdentity();
  expect(isCurrent()).toBe(false);
  release();
  await stale;
  expect(mockIdentify).not.toHaveBeenCalled();
  expect(mockSet).not.toHaveBeenCalled();
  await identify('A');
  expect(jest.mocked(BrazeWrapper.identify).mock.calls[1][1]).toBeUndefined();
  expect(mockSet).not.toHaveBeenCalled();
});

it('contains SDK failures and lets the next profile write retry', async () => {
  await identify('A');
  mockSet.mockImplementationOnce(() => {
    throw new Error('offline');
  });
  expect(() => Analytics.watchlistProfile('A', profile)).not.toThrow();
  Analytics.watchlistProfile('A', profile);
  expect(mockSet).toHaveBeenCalledTimes(2);
});

it.each(['PriceAlertPush', 'Watchlist', 'HomeRoot'] as const)(
  'preserves %s on trade events',
  source => {
    expect(tradeSourceProperties(source)).toEqual({source});
  },
);
it('leaves unrelated trade events untagged', () => {
  expect(tradeSourceProperties()).toEqual({});
  expect(tradeSourceProperties('other' as any)).toEqual({});
});

it('does not publish a profile if SDK identification fails', async () => {
  mockIdentify.mockRejectedValueOnce(new Error('identify failed'));
  Analytics.watchlistProfile('A', profile);
  await identify('A');
  expect(mockSet).not.toHaveBeenCalled();
  await identify('A');
  expect(mockSet).toHaveBeenCalledWith(profile);
});
