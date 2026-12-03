import React from 'react';
import {act, render} from '@testing-library/react-native';
import {MoonPayBuyFrame} from './MoonPayBuyFrame';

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

const renderBuyFrame = () => {
  const props = {
    clientToken: 'client',
    signature: 'signature',
    onComplete: jest.fn(),
    onChallenge: jest.fn(),
    onError: jest.fn(),
    onQuoteExpired: jest.fn(),
  };
  const screen = render(<MoonPayBuyFrame {...props} />);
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
  return {props, send};
};

describe('MoonPayBuyFrame', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports a transaction MoonPay created', () => {
    const {props, send} = renderBuyFrame();
    send('complete', {transaction: {id: 'tx-1', status: 'pending'}});
    expect(props.onComplete).toHaveBeenCalledWith({
      transaction: {id: 'tx-1', status: 'pending'},
    });
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('reports a failed payment as an error', () => {
    const {props, send} = renderBuyFrame();
    send('complete', {
      transaction: {
        status: 'failed',
        failureCode: 'authorizationDeclined',
        failureReason: 'Card declined',
      },
    });
    expect(props.onError).toHaveBeenCalledWith({
      code: 'authorizationDeclined',
      message: 'Card declined',
    });
    expect(props.onComplete).not.toHaveBeenCalled();
  });

  it('uses a generic code when a failed payment has none', () => {
    const {props, send} = renderBuyFrame();
    send('complete', {transaction: {id: 'tx-1', status: 'failed'}});
    expect(props.onError).toHaveBeenCalledWith({
      code: 'transactionFailed',
      message: '',
    });
    expect(props.onComplete).not.toHaveBeenCalled();
  });
});
