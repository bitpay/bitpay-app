import {
  RegistrationWriter,
  updateAlertCurrency,
} from './price-alerts.preferences';
const current = {
  externalUserId: 'A',
  priceAlertsEnabled: true,
  pushEnabled: true,
};
const previous = {...current, registered: true as const, brazeDeviceId: 'old'};
it('only suppresses unchanged fields after verification', async () => {
  const writer = new RegistrationWriter(previous);
  const api = {
    register: jest.fn().mockResolvedValue(previous),
    list: jest.fn(),
  };
  const publish = jest.fn();
  await writer.write(api, () => ({pushEnabled: true}), publish);
  expect(api.register).toHaveBeenCalledWith({pushEnabled: true});
  await writer.write(api, () => ({pushEnabled: true}), publish);
  expect(api.register).toHaveBeenCalledTimes(1);
  api.register.mockResolvedValueOnce({
    ...previous,
    brazeDeviceId: null,
    pushEnabled: false,
  });
  await writer.write(
    api,
    () => ({...current, brazeDeviceId: null, pushEnabled: false}),
    publish,
  );
  expect(api.register).toHaveBeenLastCalledWith({
    pushEnabled: false,
    brazeDeviceId: null,
  });
});
it('abandons a superseded operation before writing', async () => {
  const writer = new RegistrationWriter();
  const api = {register: jest.fn(), list: jest.fn()};
  await writer.write(api, () => undefined, jest.fn());
  expect(api.register).not.toHaveBeenCalled();
});
it('uses the confirmed threshold and case-sensitive selector on currency changes', async () => {
  const api = {save: jest.fn()};
  const alert = {
    chain: 'sol',
    tokenAddress: 'MintAbC',
    assetKey: 'token:sol:MintAbC',
    thresholdPct: 0.1 as const,
    code: 'USD',
  };
  await updateAlertCurrency(api, alert, 'EUR');
  expect(api.save).toHaveBeenCalledWith(alert, 0.1, 'EUR');
});
