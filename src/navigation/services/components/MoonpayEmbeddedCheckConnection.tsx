import React, {useState, useCallback, useEffect, useRef} from 'react';
import {MoonPayWebView, FrameMessage} from './MoonPayWebView';
import {
  decryptClientCredentials,
  generateChannelId,
  generateKeyPair,
  MoonpayClientCredentials,
} from '../utils/moonpayFrameCrypto';
import {MOONPAY_DEFAULT_FRAME_ORIGIN} from '../buy-crypto/utils/moonpay-utils';
import {getErrorString} from '../../../utils/helper-methods';

export const MOONPAY_CHECK_TIMEOUT_MS = 10_000;

interface CheckFrameError {
  code: string;
  message: string;
}

interface CheckFrameProps {
  sessionToken: string;
  onActive: (credentials: MoonpayClientCredentials, channelId: string) => void;
  onConnectionRequired: (credentials: MoonpayClientCredentials) => void;
  onError: (error: CheckFrameError) => void;
  onPending?: () => void;
  onUnavailable?: (reason?: string) => void;
  onTermsAcceptanceRequired?: () => void;
}

export function MoonPayCheckFrame({
  sessionToken,
  onActive,
  onConnectionRequired,
  onError,
  onPending,
  onUnavailable,
  onTermsAcceptanceRequired,
}: CheckFrameProps) {
  const [channelId] = useState(generateChannelId);
  const [keyPair] = useState(generateKeyPair);
  const settledRef = useRef(false);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const fail = useCallback((error: CheckFrameError) => {
    if (settledRef.current) {
      return;
    }
    settledRef.current = true;
    onErrorRef.current(error);
  }, []);

  useEffect(() => {
    const timeout = setTimeout(
      () =>
        fail({
          code: 'timeout',
          message: `No result after ${MOONPAY_CHECK_TIMEOUT_MS} ms`,
        }),
      MOONPAY_CHECK_TIMEOUT_MS,
    );
    return () => clearTimeout(timeout);
  }, [fail]);

  const frameUrl = `${MOONPAY_DEFAULT_FRAME_ORIGIN}/platform/v1/check-connection?${new URLSearchParams(
    {
      sessionToken,
      publicKey: keyPair.publicKeyHex,
      channelId,
    },
  ).toString()}`;

  const handleMessage = useCallback(
    (data: FrameMessage) => {
      if (settledRef.current) {
        return;
      }
      switch (data.kind) {
        case 'complete':
          settledRef.current = true;
          const payload = data.payload as {
            status: string;
            credentials?: string;
            reason?: string;
          };

          try {
            switch (payload.status) {
              case 'active':
                const credentials = decryptClientCredentials(
                  payload.credentials!,
                  keyPair.privateKeyHex,
                );
                // Check payload.capabilities.ramps.requirements.paymentDisclosures
                // to determine if payment disclosures are required before transacting
                onActive(credentials, channelId);
                break;
              case 'connectionRequired':
                const anonymousCredentials = decryptClientCredentials(
                  payload.credentials!,
                  keyPair.privateKeyHex,
                );
                onConnectionRequired(anonymousCredentials);
                break;
              case 'pending':
                onPending?.();
                break;
              case 'unavailable':
                onUnavailable?.(payload.reason);
                break;
              case 'termsAcceptanceRequired':
                onTermsAcceptanceRequired?.();
                break;
              case 'failed':
                onError({
                  code: 'failed',
                  message: payload.reason || 'Check failed',
                });
                break;
              default:
                onError({
                  code: 'unexpectedStatus',
                  message: `Unexpected status: ${payload.status}`,
                });
                break;
            }
          } catch (err) {
            onError({
              code: 'invalidCredentials',
              message: getErrorString(err),
            });
          }
          break;

        case 'error':
          settledRef.current = true;
          onError(data.payload as CheckFrameError);
          break;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- channelId is useState with no setter, so it never changes after mount
    [
      keyPair,
      onActive,
      onConnectionRequired,
      onError,
      onPending,
      onUnavailable,
      onTermsAcceptanceRequired,
    ],
  );

  return (
    <MoonPayWebView
      url={frameUrl}
      channelId={channelId}
      onMessage={handleMessage}
      onHandshake={() => {}}
      onLoadError={fail}
      style={{width: 0, height: 0, position: 'absolute'}}
    />
  );
}
