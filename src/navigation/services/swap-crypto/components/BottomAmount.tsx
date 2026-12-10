import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {StyleSheet, Text, View, ViewProps} from 'react-native';
import {SafeAreaView} from '../../../../components/safe-area/SafeAreaView';
import {useTheme} from '../../../../contexts';
import {ButtonState} from '../../../../components/button/Button';
import haptic from '../../../../components/haptic-feedback/haptic';
import {ScreenGutter} from '../../../../components/styled/Containers';
import {BaseText} from '../../../../components/styled/Text';
import VirtualKeyboard from '../../../../components/virtual-keyboard/VirtualKeyboard';
import {ParseAmount} from '../../../../store/wallet/effects/amount/amount';
import {Caution, NeutralSlate, White} from '../../../../styles/colors';
import {
  formatFiatAmount,
  getRateByCurrencyName,
} from '../../../../utils/helper-methods';
import {useAppDispatch} from '../../../../utils/hooks';
import useAppSelector from '../../../../utils/hooks/useAppSelector';
import {useLogger} from '../../../../utils/hooks/useLogger';
import KeyEvent from 'react-native-keyevent';
import {AltCurrenciesRowProps} from '../../../../components/list/AltCurrenciesRow';
import BottomAmountPills, {BottomAmountPillsProps} from './BottomAmountPills';
import {formatSwapLimit, getSwapAmountError} from '../utils/swap-limits';
import {
  getPercentPillAmount,
  getSheetWalletLimit,
} from '../utils/swap-from-balance';

const styles = StyleSheet.create({
  // The keypad sits in a sheet sized to its content, so these containers
  // must not flex or take a percentage height: either measures as 0 there.
  amountContainer: {},
  testContainer: {
    display: 'flex',
    alignItems: 'flex-start',
    flexDirection: 'column',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 8,
  },
  testText: {
    marginTop: 2,
    fontSize: 10,
    fontWeight: '700',
  },
  ctaContainer: {
    display: 'flex',
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    height: 46.7,
    paddingVertical: 16,
    paddingHorizontal: 8,
    shadowColor: 'rgba(0, 0, 0, 0.05)',
    shadowOffset: {width: 0, height: -4},
    shadowRadius: 4,
    shadowOpacity: 1,
  },
  amountHeroContainer: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: 0,
    paddingHorizontal: parseInt(ScreenGutter, 10),
  },
  actionContainer: {
    marginBottom: 15,
    width: '100%',
  },
  viewContainer: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
  },
  virtualKeyboardContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  limitsHint: {
    alignItems: 'center',
    paddingTop: 8,
    paddingHorizontal: parseInt(ScreenGutter, 10),
  },
  warnMsgText: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '700',
    color: Caution,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
});

const AmountContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <SafeAreaView style={[styles.amountContainer, style]} {...rest} />
);

const TestText = React.forwardRef<Text, React.ComponentProps<typeof BaseText>>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <BaseText
        ref={ref}
        style={[
          styles.testText,
          {color: theme.dark ? White : '#000000'},
          style,
        ]}
        {...rest}
      />
    );
  },
);
TestText.displayName = 'TestText';

const CtaContainer: React.FC<ViewProps & {isSmallScreen?: boolean}> = ({
  style,
  isSmallScreen,
  ...rest
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.ctaContainer,
        {
          marginTop: isSmallScreen ? 0 : 20,
          backgroundColor: theme.dark ? '#121212' : NeutralSlate,
        },
        style,
      ]}
      {...rest}
    />
  );
};

export const AmountHeroContainer: React.FC<
  ViewProps & {isSmallScreen: boolean}
> = ({style, isSmallScreen, ...rest}) => (
  <View
    style={[
      styles.amountHeroContainer,
      {marginTop: isSmallScreen ? 0 : 20},
      style,
    ]}
    {...rest}
  />
);

const ActionContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.actionContainer, style]} {...rest} />
);

const ViewContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.viewContainer, style]} {...rest} />
);

const VirtualKeyboardContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.virtualKeyboardContainer, style]} {...rest} />
);

const WarnMsgText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => (
  <BaseText ref={ref} style={[styles.warnMsgText, style]} {...rest} />
));
WarnMsgText.displayName = 'WarnMsgText';

export interface Limits {
  min?: number;
  max?: number;
}

export interface LimitsOpts {
  maxWalletAmount?: string;
  // The wallet's balance refresh is still running, so maxWalletAmount is the
  // stored figure. It is not a limit then, and in swap context the 50%/75%
  // pills, like MAX, are worked out by the parent from the refreshed balance
  maxWalletAmountPending?: boolean;
  // The server confirmed maxWalletAmount. A 0 it never confirmed is not a
  // limit (see getSpendableForFundsCheck). Treated as confirmed if left out
  maxWalletAmountConfirmed?: boolean;
  limits: {
    minAmount?: number;
    maxAmount?: number;
  };
}

export type BottomAmountContext = 'swapCrypto';

export interface BottomAmountProps {
  amountEnteredIsFiat: boolean;
  cryptoCurrencyAbbreviation?: string;
  fiatCurrencyAbbreviation?: string;
  tokenAddress?: string;
  chain?: string;
  context?: BottomAmountContext;
  buttonState?: ButtonState;
  limitsOpts?: LimitsOpts;
  pillsOpts?: BottomAmountPillsProps;
  onSendMaxPressed?: () => any;
  /** Initial amount to display (used for reverting on invalid close) */
  initialAmount?: number;
  /** Callback fired on each amount change with validity status */
  onAmountChange?: (
    amount: number,
    displayAmount: string,
    fromPill?: boolean,
    isValid?: boolean,
  ) => void;

  /**
   * @param amount crypto amount
   */
  onSubmit?: (amount: number) => void;
}

const BottomAmount: React.FC<BottomAmountProps> = ({
  amountEnteredIsFiat,
  cryptoCurrencyAbbreviation,
  fiatCurrencyAbbreviation,
  chain,
  tokenAddress,
  context,
  buttonState,
  limitsOpts,
  pillsOpts,
  onSendMaxPressed,
  onAmountChange,
  onSubmit,
  initialAmount,
}) => {
  const dispatch = useAppDispatch();
  const {t} = useTranslation();
  const logger = useLogger();
  const defaultAltCurrency: AltCurrenciesRowProps = useAppSelector(
    ({APP}) => APP.defaultAltCurrency,
  );
  const allRates = useAppSelector(({RATE}) => RATE.rates);
  const curValRef = useRef('');
  const _isSmallScreen = true;

  const fiatCurrency = useMemo<string>(() => {
    if (fiatCurrencyAbbreviation) {
      return fiatCurrencyAbbreviation;
    }

    return defaultAltCurrency.isoCode;
  }, [defaultAltCurrency.isoCode, fiatCurrencyAbbreviation]);

  const [continueEnabled, setContinueEnabled] = useState(false);
  // In swap context the parent works out MAX, and 50%/75% while the balance
  // refresh runs, from the refreshed balance: the sheet writes nothing for them
  const parentComputesPills = context === 'swapCrypto';
  const maxWalletAmountPending = !!limitsOpts?.maxWalletAmountPending;
  // Undefined while the wallet's amount is unknown: no limit then
  const walletLimit = getSheetWalletLimit({
    maxWalletAmount: limitsOpts?.maxWalletAmount,
    pending: maxWalletAmountPending,
    confirmed: limitsOpts?.maxWalletAmountConfirmed ?? true,
  });

  // flag for primary selector type
  const [rate, setRate] = useState(0);
  const [primaryIsFiat] = useState(amountEnteredIsFiat);
  const [, setDisplayAmount] = useState('0');
  const [, setDisplayEquivalentAmount] = useState(
    !amountEnteredIsFiat
      ? formatFiatAmount(0, fiatCurrency, {
          currencyDisplay: 'symbol',
        })
      : '0',
  );
  const [amount, setAmount] = useState('0');
  // The crypto amount last shown, read synchronously by the prefill below
  const amountRef = useRef('0');
  // The rate the shown amount was converted with: a From change brings a new
  // rate, and a fiat amount shown with the old one no longer matches it
  const shownRateRef = useRef(0);
  const [, setUseSendMax] = useState(false);
  // Read live: the limits for the pair can arrive while the keypad is open
  const minLimit = limitsOpts?.limits?.minAmount;
  const maxLimit = limitsOpts?.limits?.maxAmount;
  const [, setIsAmountValid] = useState(false);

  const updateAmount = (
    _val: string,
    fromPill?: boolean,
    skipOnAmountChange?: boolean,
  ) => {
    const val = Number(_val);
    shownRateRef.current = rate;

    if (isNaN(val) || !cryptoCurrencyAbbreviation || !chain) {
      setDisplayAmount(_val);
      setAmount(_val);
      amountRef.current = _val;
      return;
    }

    const cryptoAmount =
      val === 0 || !cryptoCurrencyAbbreviation
        ? '0'
        : dispatch(
            ParseAmount(
              primaryIsFiat ? val / rate : val,
              cryptoCurrencyAbbreviation.toLowerCase(),
              chain,
              tokenAddress,
            ),
          ).amount;

    const fiatAmount = formatFiatAmount(val * rate, fiatCurrency, {
      currencyDisplay: 'symbol',
      currencyAbbreviation: primaryIsFiat
        ? undefined
        : cryptoCurrencyAbbreviation,
    });
    setDisplayAmount(_val);
    setDisplayEquivalentAmount(primaryIsFiat ? cryptoAmount : fiatAmount);
    setAmount(cryptoAmount);
    amountRef.current = cryptoAmount;

    // Notify parent of amount change in real-time (for swapCrypto context)
    if (context === 'swapCrypto' && onAmountChange && !skipOnAmountChange) {
      const numericCryptoAmount = Number(cryptoAmount);
      // Check validity based on limits
      const isValid = checkAmountValidity(numericCryptoAmount);
      setIsAmountValid(isValid);
      onAmountChange(numericCryptoAmount, _val, fromPill, isValid);
    }
  };
  const updateAmountRef = useRef(updateAmount);
  updateAmountRef.current = updateAmount;

  // Helper function to check if amount is within valid limits
  const checkAmountValidity = useCallback(
    (cryptoAmount: number): boolean => {
      if (!cryptoAmount || cryptoAmount <= 0) {
        return false;
      }
      if (minLimit && cryptoAmount < minLimit) {
        return false;
      }
      if (walletLimit !== undefined && cryptoAmount > walletLimit) {
        return false;
      }
      if (maxLimit && cryptoAmount > maxLimit) {
        return false;
      }
      return true;
    },
    [minLimit, maxLimit, walletLimit],
  );

  const onCellPress = useCallback((val: string) => {
    haptic('soft');
    setUseSendMax(false);
    pillsOpts?.onPillPress?.(undefined);
    let newValue;
    switch (val) {
      case 'reset':
        newValue = '';
        break;
      case 'backspace':
        if (curValRef.current.length === 0) {
          curValRef.current = '0';
          updateAmountRef.current('0');
          return;
        }
        newValue = curValRef.current.slice(0, -1);
        break;
      case '.':
        newValue = curValRef.current.includes('.')
          ? curValRef.current
          : curValRef.current + val;
        break;
      default:
        const hasExactlyTwoDecimals = /\.\d{2}$/.test(curValRef.current);
        const hasExactlySixDecimals = /\.\d{6}$/.test(curValRef.current);
        if (primaryIsFiat && hasExactlyTwoDecimals) {
          newValue = curValRef.current;
        } else if (hasExactlySixDecimals) {
          newValue = curValRef.current;
        } else {
          newValue = curValRef.current + val;
        }
    }
    curValRef.current = newValue;
    updateAmountRef.current(newValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoised once (KeyEvent listener and keypad call it); primaryIsFiat never changes (no setter) and amount updates go through updateAmountRef
  }, []);

  const swapCryptoSendMax = () => {
    logger.debug(
      `Handling swapCryptoSendMax with: ${JSON.stringify(limitsOpts)}`,
    );

    let sendMaxAmount: string;
    if (limitsOpts?.limits?.maxAmount && limitsOpts?.maxWalletAmount) {
      if (limitsOpts.limits.maxAmount >= Number(limitsOpts.maxWalletAmount)) {
        sendMaxAmount = limitsOpts.maxWalletAmount;
        if (primaryIsFiat && rate) {
          sendMaxAmount = (+limitsOpts.maxWalletAmount * rate).toFixed(2);
        }
        setUseSendMax(true);
        // curValRef.current = sendMaxAmount;
        // updateAmountRef.current(sendMaxAmount);
      } else {
        sendMaxAmount = limitsOpts.limits.maxAmount.toString();
        if (primaryIsFiat && rate) {
          sendMaxAmount = (+limitsOpts.limits.maxAmount * rate).toFixed(2);
        }
        curValRef.current = sendMaxAmount;
        updateAmountRef.current(sendMaxAmount);
        setUseSendMax(false);
      }
    } else if (limitsOpts?.maxWalletAmount) {
      sendMaxAmount = limitsOpts.maxWalletAmount;
      if (primaryIsFiat && rate) {
        sendMaxAmount = (+limitsOpts.maxWalletAmount * rate).toFixed(2);
      }
      setUseSendMax(true);
      // curValRef.current = sendMaxAmount;
      // updateAmountRef.current(sendMaxAmount);
    } else {
      setUseSendMax(false);
    }
  };

  useEffect(() => {
    if (minLimit && +amount > 0 && +amount < minLimit) {
      setContinueEnabled(false);
    } else if (
      walletLimit !== undefined &&
      +amount > 0 &&
      +amount > walletLimit
    ) {
      setContinueEnabled(false);
    } else if (maxLimit && +amount > 0 && +amount > maxLimit) {
      setContinueEnabled(false);
    } else if (!+amount && buttonState !== 'loading') {
      setContinueEnabled(false); // Default case
    } else {
      setContinueEnabled(true);
    }
  }, [amount, maxLimit, minLimit, buttonState, walletLimit]);

  // The fiat rate of the coin being swapped. The sheet stays mounted, so it
  // is read again when the From coin changes
  const updateRate = () => {
    if (
      (!primaryIsFiat || context === 'swapCrypto') &&
      cryptoCurrencyAbbreviation &&
      getRateByCurrencyName(
        allRates,
        cryptoCurrencyAbbreviation.toLowerCase(),
        chain!,
        tokenAddress,
      )
    ) {
      const rateByCurrencyName = getRateByCurrencyName(
        allRates,
        cryptoCurrencyAbbreviation.toLowerCase(),
        chain!,
        tokenAddress,
      );
      const fiatRateData = rateByCurrencyName.find(
        r => r.code === fiatCurrency,
      );

      if (!fiatRateData) {
        logger.warn(
          `There is no fiatRateData for: ${cryptoCurrencyAbbreviation.toLowerCase()} (${chain}) and ${fiatCurrency}. Setting rate to 0.`,
        );
        setRate(0);
        return;
      }

      const fiatRate = fiatRateData.rate;
      setRate(fiatRate);
    } else {
      // No rate for this coin: don't convert it with the previous coin's
      setRate(0);
    }
  };
  const updateRateRef = useRef(updateRate);
  // eslint-disable-next-line react-hooks/refs -- latest-callback ref, as updateAmountRef and initRef: the effect below reads the current coin through it
  updateRateRef.current = updateRate;

  const init = () => {
    updateAmount('0', false, true);
    updateRate();
  };
  const initRef = useRef(init);
  initRef.current = init;

  useEffect(() => {
    try {
      initRef.current();
    } catch (err: any) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error(`[Amount] could not initialize view: ${errStr}`);
    }
  }, [logger]);

  const rateKeyRef = useRef(
    `${cryptoCurrencyAbbreviation}|${chain}|${tokenAddress}`,
  );
  useEffect(() => {
    const key = `${cryptoCurrencyAbbreviation}|${chain}|${tokenAddress}`;
    if (key === rateKeyRef.current) {
      return; // init has read it
    }
    rateKeyRef.current = key;
    try {
      updateRateRef.current();
    } catch (err: any) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error(`[Amount] could not update the rate: ${errStr}`);
    }
  }, [cryptoCurrencyAbbreviation, chain, tokenAddress, logger]);

  // The sheet stays mounted, so init runs once: show the amount the swap
  // screen holds (one kept across a From change, or set by the max pill)
  // instead of the last thing typed, and 0 once the screen resets it
  useEffect(() => {
    if (context !== 'swapCrypto' || initialAmount === undefined) {
      return;
    }
    const target = initialAmount > 0 ? initialAmount : 0;
    if (
      target === Number(amountRef.current) &&
      (!primaryIsFiat || shownRateRef.current === rate)
    ) {
      return;
    }
    if (target === 0) {
      curValRef.current = '';
      updateAmountRef.current('0', false, true);
      return;
    }
    if (primaryIsFiat && !rate) {
      // Shown in fiat: wait for the rate init sets
      return;
    }
    const cryptoStr = /e/i.test(String(target))
      ? target.toFixed(18).replace(/\.?0+$/, '')
      : String(target);
    const displayStr = primaryIsFiat ? (target * rate).toFixed(2) : cryptoStr;
    curValRef.current = displayStr;
    updateAmountRef.current(displayStr, false, true);
    if (primaryIsFiat) {
      // The fiat shown is rounded to cents: converted back it can sit just
      // over the balance or a bound. The hint and the Continue check judge
      // the exact amount the swap screen holds
      // eslint-disable-next-line react-hooks/set-state-in-effect -- replaces, in the same pass, the amount updateAmount derived from the rounded fiat
      setAmount(cryptoStr);
      amountRef.current = cryptoStr;
    }
  }, [context, initialAmount, primaryIsFiat, rate]);

  useEffect(() => {
    KeyEvent.onKeyUpListener((keyEvent: any) => {
      if (keyEvent.pressedKey === '\b') {
        onCellPress('backspace');
      } else if (keyEvent.pressedKey === '\r' && continueEnabled) {
        onSubmit?.(+curValRef.current);
      } else if (keyEvent.pressedKey === 'UIKeyInputEscape') {
        onCellPress('reset');
      } else if (keyEvent.pressedKey === '0') {
        onCellPress('0');
      } else if (keyEvent.pressedKey === '.') {
        onCellPress('.');
      } else if (Number(keyEvent.pressedKey)) {
        onCellPress(keyEvent.pressedKey);
      }
    });
    return () => KeyEvent.removeKeyUpListener();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-subscribes only when continueEnabled changes; onCellPress is memoised once and onSubmit is read at subscription time
  }, [continueEnabled]);

  // Shown while typing when the amount is out of range or over the balance.
  // Nothing is wiped; the amount stays as typed
  const getLimitsHint = (): string | undefined => {
    if (context !== 'swapCrypto') {
      return undefined;
    }
    const coin = cryptoCurrencyAbbreviation?.toUpperCase() ?? '';
    const min = formatSwapLimit(minLimit, 'min');
    const max = formatSwapLimit(maxLimit, 'max');
    switch (
      getSwapAmountError({
        amount: Number(amount),
        spendable: limitsOpts?.maxWalletAmount
          ? Number(limitsOpts.maxWalletAmount)
          : undefined,
        limits: limitsOpts?.limits,
      })
    ) {
      case 'insufficient':
        return t('Insufficient funds');
      case 'belowMin':
        if (min) {
          return t('The minimum amount for this swap is {{min}} {{coin}}.', {
            min,
            coin,
          });
        }
        break;
      case 'aboveMax':
        if (max) {
          return t('The maximum amount for this swap is {{max}} {{coin}}.', {
            max,
            coin,
          });
        }
        break;
    }
    return undefined;
  };
  const limitsHint = getLimitsHint();

  return (
    <AmountContainer>
      <ViewContainer
        style={{
          marginTop: 0,
        }}>
        {/* Uncomment this section to run amount tests */}
        {/* <TestContainer>
          <TestText>{`primaryIsFiat: ${primaryIsFiat}`}</TestText>
          <TestText>{`curValRef.current: ${curValRef.current}`}</TestText>
          <TestText>{`amount: ${amount}`}</TestText>
          <TestText>{`displayAmount: ${displayAmount}`}</TestText>
          <TestText>{`displayEquivalentAmount: ${displayEquivalentAmount}`}</TestText>
          <TestText>{`limitsOpts: ${JSON.stringify(limitsOpts)}`}</TestText>
        </TestContainer> */}
        <CtaContainer isSmallScreen={_isSmallScreen}>
          {pillsOpts ? (
            <BottomAmountPills
              selectedValue={pillsOpts.selectedValue}
              showMinPill={true}
              showMaxPill={true}
              minPillDisabled={!limitsOpts?.maxWalletAmount && !minLimit}
              maxPillDisabled={!limitsOpts?.maxWalletAmount && !maxLimit}
              loadingPillValue={pillsOpts.loadingPillValue}
              hideFiatPills={false}
              onPillPress={(pillValue: string | undefined) => {
                try {
                  setUseSendMax(false);
                  const pillValueStr = pillValue?.toString();
                  pillsOpts.onPillPress?.(pillValueStr);
                  // A share of what can be swapped: the balance, capped by
                  // the range's max when there is one
                  const setShareAmount = (decimalValue: number) => {
                    const maxAmountToUse = getPercentPillAmount(
                      walletLimit,
                      limitsOpts?.limits?.maxAmount,
                      decimalValue,
                    );
                    if (primaryIsFiat && rate) {
                      const maxAmountFiat = (
                        Number(maxAmountToUse) * rate
                      ).toFixed(2);
                      curValRef.current = maxAmountFiat;
                      updateAmountRef.current(maxAmountFiat, true);
                    } else {
                      curValRef.current = maxAmountToUse;
                      updateAmountRef.current(maxAmountToUse, true);
                    }
                  };
                  if (pillValueStr) {
                    switch (pillValueStr) {
                      case 'min': {
                        // +5% over the pair's minimum to avoid edge cases
                        const rangeMin = limitsOpts?.limits?.minAmount;
                        const _minAmount = rangeMin
                          ? Number(rangeMin) * 1.05
                          : undefined;
                        // No minimum for the pair (a partner sends none, or
                        // a limits call failed), or one the balance can't
                        // cover: MIN is the same as 50%
                        if (
                          _minAmount === undefined ||
                          (walletLimit !== undefined &&
                            _minAmount > walletLimit)
                        ) {
                          setShareAmount(0.5);
                          return;
                        }
                        if (primaryIsFiat && rate) {
                          // Up to the next cent: rounded to the nearest, a
                          // small minimum converts back under itself
                          const minAmountFiat = (
                            Math.ceil(_minAmount * rate * 100) / 100
                          ).toFixed(2);
                          curValRef.current = minAmountFiat;
                          updateAmountRef.current(minAmountFiat, true);
                        } else {
                          const minAmount = _minAmount.toString();
                          curValRef.current = minAmount;
                          updateAmountRef.current(minAmount, true);
                        }
                        return;
                      }
                      case '50':
                      case '75':
                        // While the From refresh runs, the parent waits for
                        // the fresh balance and sets the amount itself
                        if (parentComputesPills && maxWalletAmountPending) {
                          return;
                        }
                        setShareAmount(pillValueStr === '50' ? 0.5 : 0.75);
                        return;
                      case 'max':
                        // Writing the stored figure here settled on the
                        // wrong amount if the sheet was closed before the
                        // refreshed one arrived
                        if (!parentComputesPills) {
                          swapCryptoSendMax();
                        }
                        onSendMaxPressed?.();
                        return;
                      default:
                        return;
                    }
                  }
                } catch (err) {
                  const errorMsg =
                    err instanceof Error ? err.message : JSON.stringify(err);
                  logger.warn(
                    `An error occurred tapping bottomAmount pill: ${errorMsg}`,
                  );
                }
              }}
            />
          ) : null}
        </CtaContainer>

        {limitsHint ? (
          <View style={styles.limitsHint}>
            <WarnMsgText style={{marginTop: 0, paddingVertical: 0}}>
              {limitsHint}
            </WarnMsgText>
          </View>
        ) : null}

        <ActionContainer>
          <VirtualKeyboardContainer>
            <VirtualKeyboard
              onCellPress={onCellPress}
              showDot={!primaryIsFiat || fiatCurrency !== 'JPY'}
              context={'swapCrypto'}
            />
          </VirtualKeyboardContainer>
        </ActionContainer>
      </ViewContainer>
    </AmountContainer>
  );
};

export default BottomAmount;
