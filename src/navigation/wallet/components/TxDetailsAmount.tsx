import React, {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {H2} from '../../../components/styled/Text';
import {RoundAmountStrToTwoDecimals} from '../../../store/wallet/effects/amount/amount';

interface TxDetailsAmountProps {
  amountStr: string | undefined;
  isFiatStableCoin: boolean;
}

// Fiat-pegged stablecoin amounts are shown rounded to 2 decimals like fiat. Tapping the
// amount toggles the full precision value for users who need the exact figure.
const TxDetailsAmount = ({
  amountStr,
  isFiatStableCoin,
}: TxDetailsAmountProps) => {
  const {t} = useTranslation();
  const [showFullAmount, setShowFullAmount] = useState(false);

  const roundedAmountStr =
    isFiatStableCoin && amountStr
      ? RoundAmountStrToTwoDecimals(amountStr)
      : amountStr;

  if (roundedAmountStr === amountStr) {
    return <H2 medium={true}>{amountStr}</H2>;
  }

  return (
    <TouchableOpacity
      testID="tx-details-amount-toggle"
      accessibilityRole="button"
      accessibilityHint={
        showFullAmount ? t('Show rounded amount') : t('Show full amount')
      }
      onPress={() => setShowFullAmount(prev => !prev)}>
      <H2 medium={true}>{showFullAmount ? amountStr : roundedAmountStr}</H2>
    </TouchableOpacity>
  );
};

export default TxDetailsAmount;
