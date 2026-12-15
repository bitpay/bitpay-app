import React, {memo, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useTheme} from '@react-navigation/native';
import {Caution, Slate30, SlateDark} from '../../../../styles/colors';
import {useLatestCallback} from '../../../../utils/hooks/useLatestCallback';
import {OfferSelectorText} from './SwapCryptoOfferSelector';
import {isSwapQuoteExpired} from '../utils/swap-error-recovery';

const nowSecs = () => Math.floor(Date.now() / 1000);

// mm:ss left, or undefined once the expiry is reached
export const getSwapCountdownText = (
  expiresAt: number,
  now: number,
): string | undefined => {
  if (isSwapQuoteExpired(expiresAt, now)) {
    return undefined;
  }
  const totalSecs = expiresAt - now;
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
};

interface SwapCryptoCountdownProps {
  // Unix seconds. Remount (key) the component when it changes
  expiresAt: number;
  // May run again for the same expiresAt if the component remounts. The
  // caller dedupes (see shouldHandleQuoteExpiry)
  onExpired: () => void;
}

// Owns the per-second tick, so only this text re-renders while it counts down
const SwapCryptoCountdown: React.FC<SwapCryptoCountdownProps> = ({
  expiresAt,
  onExpired,
}) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const [now, setNow] = useState(nowSecs);
  const notifyExpired = useLatestCallback(onExpired);

  useEffect(() => {
    const tick = () => {
      const current = nowSecs();
      setNow(current);
      if (isSwapQuoteExpired(expiresAt, current)) {
        clearInterval(interval);
        notifyExpired();
      }
    };
    const interval = setInterval(tick, 1000);
    // Already past it on mount (e.g. the app was in the background)
    if (isSwapQuoteExpired(expiresAt, nowSecs())) {
      clearInterval(interval);
      notifyExpired();
    }
    return () => clearInterval(interval);
  }, [expiresAt, notifyExpired]);

  const text = getSwapCountdownText(expiresAt, now);
  return (
    <OfferSelectorText
      style={{
        textAlign: 'right',
        color: !text ? Caution : theme.dark ? Slate30 : SlateDark,
      }}>
      {text ?? t('Expired')}
    </OfferSelectorText>
  );
};

export default memo(SwapCryptoCountdown);
