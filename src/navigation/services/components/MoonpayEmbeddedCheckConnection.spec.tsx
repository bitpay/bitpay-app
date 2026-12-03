import React from 'react';
import {act, render} from '@testing-library/react-native';
import {
  MoonPayCheckFrame,
  MOONPAY_CHECK_TIMEOUT_MS,
} from './MoonpayEmbeddedCheckConnection';
import {decryptClientCredentials} from '../utils/moonpayFrameCrypto';

jest.mock('../utils/moonpayFrameCrypto', () => ({
  generateChannelId: () => 'channel-1',
  generateKeyPair: () => ({publicKeyHex: 'public', privateKeyHex: 'private'}),
  decryptClientCredentials: jest.fn(() => ({
    accessToken: 'access',
    clientToken: 'client',
  })),
}));

jest.mock('../../../managers/LogManager', () => ({
  logManager: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const renderCheckFrame = () => {
  const props = {
    sessionToken: 'session',
    onActive: jest.fn(),
    onConnectionRequired: jest.fn(),
    onError: jest.fn(),
    onPending: jest.fn(),
    onUnavailable: jest.fn(),
    onTermsAcceptanceRequired: jest.fn(),
  };
  const screen = render(<MoonPayCheckFrame {...props} />);
  const webView = screen.UNSAFE_getByType('WebView' as any);
  const send = (kind: string, payload?: object) =>
    act(() => {
      webView.props.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            version: 2,
            meta: {channelId: 'channel-1'},
            kind,
            payload,
          }),
        },
      });
    });
  return {props, webView, send};
};

describe('MoonPayCheckFrame', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports an active connection', () => {
    const {props, send} = renderCheckFrame();
    send('complete', {status: 'active', credentials: 'encrypted'});
    expect(props.onActive).toHaveBeenCalledWith(
      {accessToken: 'access', clientToken: 'client'},
      'channel-1',
    );
    act(() => {
      jest.advanceTimersByTime(MOONPAY_CHECK_TIMEOUT_MS);
    });
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('reports that MoonPay terms must be accepted again', () => {
    const {props, send} = renderCheckFrame();
    send('complete', {status: 'termsAcceptanceRequired'});
    expect(props.onTermsAcceptanceRequired).toHaveBeenCalledTimes(1);
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('passes the unavailable reason', () => {
    const {props, send} = renderCheckFrame();
    send('complete', {status: 'unavailable', reason: 'duplicateAccount'});
    expect(props.onUnavailable).toHaveBeenCalledWith('duplicateAccount');
  });

  it('fails on a status it does not know', () => {
    const {props, send} = renderCheckFrame();
    send('complete', {status: 'somethingNew'});
    expect(props.onError).toHaveBeenCalledWith(
      expect.objectContaining({code: 'unexpectedStatus'}),
    );
  });

  it('fails when the credentials cannot be read', () => {
    (decryptClientCredentials as jest.Mock).mockImplementationOnce(() => {
      throw new Error('bad credentials');
    });
    const {props, send} = renderCheckFrame();
    send('complete', {status: 'active', credentials: 'encrypted'});
    expect(props.onActive).not.toHaveBeenCalled();
    expect(props.onError).toHaveBeenCalledWith(
      expect.objectContaining({code: 'invalidCredentials'}),
    );
  });

  it('fails once when the frame does not answer in time', () => {
    const {props, send} = renderCheckFrame();
    act(() => {
      jest.advanceTimersByTime(MOONPAY_CHECK_TIMEOUT_MS);
    });
    expect(props.onError).toHaveBeenCalledTimes(1);
    expect(props.onError).toHaveBeenCalledWith(
      expect.objectContaining({code: 'timeout'}),
    );
    send('complete', {status: 'active', credentials: 'encrypted'});
    expect(props.onActive).not.toHaveBeenCalled();
  });

  it('fails once when the frame cannot be loaded', () => {
    const {props, webView} = renderCheckFrame();
    act(() => {
      webView.props.onError({nativeEvent: {description: 'offline'}});
    });
    act(() => {
      jest.advanceTimersByTime(MOONPAY_CHECK_TIMEOUT_MS);
    });
    expect(props.onError).toHaveBeenCalledTimes(1);
    expect(props.onError).toHaveBeenCalledWith({
      code: 'loadError',
      message: 'offline',
    });
  });
});
