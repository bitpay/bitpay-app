import {useTheme} from '../../contexts';
import React, {useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import {useTranslation} from 'react-i18next';
import IncrementArrow from '../icons/trend-arrow/IncrementArrow';
import DecrementArrow from '../icons/trend-arrow/DecrementArrow';
import {BaseText} from '../styled/Text';
import {
  ColorRoles,
  DarkColorRoles,
  LightColorRoles,
} from '../../themes/colorRoles';

const getChangeColorRoles = (isDarkMode: boolean) =>
  isDarkMode ? DarkColorRoles : LightColorRoles;

const getChangeColor = (colors: ColorRoles, percentageDifference: number) =>
  !Number.isFinite(percentageDifference) || percentageDifference === 0
    ? colors.textSecondary
    : percentageDifference >= 0
    ? colors.textGain
    : colors.textLoss;

export const getNeutralChangeColor = (isDarkMode: boolean) =>
  getChangeColorRoles(isDarkMode).textSecondary;

const styles = StyleSheet.create({
  percentageContainer: {
    fontSize: 13,
    lineHeight: 18,
    flexShrink: 1,
  },
  percentageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
    flexShrink: 1,
  },
  rangeLabel: {
    fontSize: 13,
    lineHeight: 18,
    flexShrink: 1,
    fontWeight: '400',
    marginLeft: 5,
  },
});

export interface PercentageProps {
  percentageDifference: number;
  hideArrow?: boolean;
  priceChange?: string | number;
  rangeLabel?: string;
  suffix?: string;
  textStyle?: any;
  fractionDigits?: number;
  maxFontSizeMultiplier?: number;
}

export const getDifferenceColor = (isPositive: boolean, isDarkMode: boolean) =>
  isPositive
    ? getChangeColorRoles(isDarkMode).textGain
    : getChangeColorRoles(isDarkMode).textLoss;

export const getPercentageColor = ({
  percentageDifference,
  isDarkMode,
}: {
  percentageDifference: number;
  isDarkMode: boolean;
}) => getChangeColor(getChangeColorRoles(isDarkMode), percentageDifference);

// Intl.NumberFormat shows at most 3 decimals unless fractionDigits says otherwise.
const DEFAULT_MAX_FRACTION_DIGITS = 3;

// The change as it is shown: a value that rounds to zero at the shown decimals
// counts as zero (gray, no arrow, no sign), so a tiny drop never reads "- 0.00%".
export const getShownDifference = (
  percentageDifference: number,
  fractionDigits?: number,
) => {
  if (!Number.isFinite(percentageDifference)) {
    return percentageDifference;
  }
  const digits =
    typeof fractionDigits === 'number'
      ? fractionDigits
      : DEFAULT_MAX_FRACTION_DIGITS;
  return Math.round(Math.abs(percentageDifference) * 10 ** digits) === 0
    ? 0
    : percentageDifference;
};

const Percentage = ({
  percentageDifference,
  hideArrow = false,
  priceChange,
  rangeLabel,
  suffix,
  textStyle,
  fractionDigits,
  maxFontSizeMultiplier,
}: PercentageProps) => {
  const theme = useTheme();
  const {i18n} = useTranslation();
  const locale = i18n?.language;

  const isFiniteDifference = Number.isFinite(percentageDifference);
  const shownDifference = getShownDifference(
    percentageDifference,
    fractionDigits,
  );
  const safeDifference = isFiniteDifference ? shownDifference : 0;
  const percentageColor = getPercentageColor({
    percentageDifference: shownDifference,
    isDarkMode: theme.dark,
  });

  const formatter = useMemo(() => {
    const options: Intl.NumberFormatOptions | undefined =
      typeof fractionDigits === 'number'
        ? {
            minimumFractionDigits: fractionDigits,
            maximumFractionDigits: fractionDigits,
          }
        : undefined;
    try {
      return new Intl.NumberFormat(locale || undefined, options);
    } catch {
      return new Intl.NumberFormat(undefined, options);
    }
  }, [locale, fractionDigits]);
  const formattedPriceChange =
    priceChange == null ? undefined : String(priceChange);
  const shouldShowPriceChange = Boolean(formattedPriceChange?.length);
  // A zero change is neutral: gray, no arrow and no sign.
  const signPrefix =
    !isFiniteDifference || safeDifference === 0
      ? ''
      : safeDifference < 0
      ? '- '
      : '+ ';
  const percentageValue = isFiniteDifference
    ? `${signPrefix}${formatter.format(Math.abs(safeDifference))}%`
    : '--';
  const wrappedPercentageValue = shouldShowPriceChange
    ? `(${percentageValue})`
    : percentageValue;

  return (
    <View style={styles.percentageRow}>
      {!hideArrow && isFiniteDifference && safeDifference > 0 ? (
        <IncrementArrow style={{marginRight: 5}} />
      ) : null}
      {!hideArrow && isFiniteDifference && safeDifference < 0 ? (
        <DecrementArrow style={{marginRight: 5}} />
      ) : null}
      {shouldShowPriceChange ? (
        <BaseText
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={[
            styles.percentageContainer,
            {color: percentageColor},
            textStyle,
            {marginRight: 3},
          ]}>
          {formattedPriceChange}
        </BaseText>
      ) : null}
      <BaseText
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[
          styles.percentageContainer,
          {color: percentageColor},
          textStyle,
        ]}>
        {wrappedPercentageValue}
        {suffix}
      </BaseText>
      {rangeLabel ? (
        <BaseText
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={[
            styles.rangeLabel,
            {color: getNeutralChangeColor(theme.dark)},
          ]}>
          {rangeLabel}
        </BaseText>
      ) : null}
    </View>
  );
};

export default Percentage;
