import {getRampCheckoutHost} from './ramp-sell-utils';

describe('getRampCheckoutHost', () => {
  it.each([
    ['https://app.ramp.network/?hostAppName=BitPay', 'app.ramp.network'],
    ['https://app.demo.ramp.network/', 'app.demo.ramp.network'],
    ['https://ramp.network/', 'ramp.network'],
    ['https://APP.Ramp.Network/', 'app.ramp.network'],
    ['https://app.rampnetwork.com/?hostApiKey=key', 'app.rampnetwork.com'],
    ['https://rampnetwork.com/', 'rampnetwork.com'],
    ['https://App.RampNetwork.com/', 'app.rampnetwork.com'],
    [
      'https://app.dev.ramp-network.org/?hostApiKey=key',
      'app.dev.ramp-network.org',
    ],
    ['https://ramp-network.org/', 'ramp-network.org'],
  ])('accepts %s', (url, host) => {
    expect(getRampCheckoutHost(url)).toBe(host);
  });

  it.each([
    'http://app.ramp.network/',
    'https://evil.com/',
    'https://ramp.network.evil.com/',
    'https://evilramp.network/',
    'https://app.ramp.network@evil.com/',
    'https://evil.com\\@app.ramp.network/',
    'https://evil.com/?r=https://app.ramp.network/',
    'http://app.rampnetwork.com/',
    'https://rampnetwork.com.evil.com/',
    'https://evilrampnetwork.com/',
    'https://app.rampnetwork.com@evil.com/',
    'http://app.dev.ramp-network.org/',
    'https://ramp-network.org.evil.com/',
    'https://evilramp-network.org/',
    'https://app.dev.ramp-network.org@evil.com/',
    'https://ramp-network.com/',
    'https://rampnetwork.org/',
    'about:blank',
    'not a url',
    '',
    undefined,
    null,
  ])('rejects %p', url => {
    expect(getRampCheckoutHost(url)).toBeUndefined();
  });
});
