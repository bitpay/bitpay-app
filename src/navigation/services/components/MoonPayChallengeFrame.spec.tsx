import React from 'react';
import {act, render} from '@testing-library/react-native';
import {MoonPayChallengeFrame} from './MoonPayChallengeFrame';

jest.mock('../utils/moonpayFrameCrypto', () => ({
  generateChannelId: () => 'channel-1',
}));

jest.mock('../../../managers/LogManager', () => ({
  logManager: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const renderChallengeFrame = (enableGooglePay?: boolean) => {
  const props = {
    challengeUrl:
      'https://platform.moonpay.com/platform/v1/challenge?challengeToken=token',
    clientToken: 'client',
    enableGooglePay,
    onComplete: jest.fn(),
    onCancelled: jest.fn(),
    onError: jest.fn(),
  };
  const screen = render(<MoonPayChallengeFrame {...props} />);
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

describe('MoonPayChallengeFrame', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports the transaction once the challenge is passed', () => {
    const {props, send} = renderChallengeFrame();
    send('complete', {
      flow: 'buy',
      transaction: {id: 'tx-1', status: 'pending'},
    });
    expect(props.onComplete).toHaveBeenCalledWith({
      transaction: {id: 'tx-1', status: 'pending'},
    });
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('reports a payment that failed after the challenge as an error', () => {
    const {props, send} = renderChallengeFrame();
    send('complete', {
      flow: 'buy',
      transaction: {
        status: 'failed',
        failureCode: 'transactionNotAllowed',
        failureReason: 'Not allowed',
      },
    });
    expect(props.onError).toHaveBeenCalledWith({
      code: 'transactionNotAllowed',
      message: 'Not allowed',
    });
    expect(props.onComplete).not.toHaveBeenCalled();
  });

  it('lets the WebView run Google Pay only when asked to', () => {
    const googlePay = renderChallengeFrame(true);
    expect(googlePay.webView.props.paymentRequestEnabled).toBe(true);
    expect(googlePay.webView.props.applicationNameForUserAgent).toBe(
      'GOOGLE_PAY_SUPPORTED',
    );

    const other = renderChallengeFrame();
    expect(other.webView.props.paymentRequestEnabled).toBeUndefined();
    expect(other.webView.props.applicationNameForUserAgent).toBeUndefined();
  });
});
