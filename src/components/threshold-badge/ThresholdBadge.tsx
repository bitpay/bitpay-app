import React from 'react';
import {StyleProp, StyleSheet, View, ViewStyle} from 'react-native';
import {useTranslation} from 'react-i18next';
import {useTheme} from '../../contexts';
import {BaseText} from '../styled/Text';
import WalletTypeBadge, {
  WalletTypeBadgeSize,
} from '../wallet-type-badge/WalletTypeBadge';

interface Props {
  m: number;
  n: number;
  size?: WalletTypeBadgeSize;
  style?: StyleProp<ViewStyle>;
}

const styles = StyleSheet.create({
  betaBadge: {
    borderRadius: 100,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  betaBadgeText: {
    fontSize: 10,
    lineHeight: 13,
  },
});

const ThresholdBadge: React.FC<Props> = ({m, n, size = 'list', style}) => {
  const {t} = useTranslation();
  const theme = useTheme();

  // "Beta" tag: a blue tag (blue tint with blue text), like the other
  // info tags. Beta is not a warning.
  return (
    <WalletTypeBadge
      size={size}
      style={style}
      icon={
        <View
          style={[
            styles.betaBadge,
            {backgroundColor: theme.colors.bgHighlight},
          ]}>
          <BaseText
            style={[
              styles.betaBadgeText,
              {color: theme.colors.textOnHighlight},
            ]}>
            {t('Beta')}
          </BaseText>
        </View>
      }
      label={`${t('Threshold')} ${m}/${n}`}
    />
  );
};

export default ThresholdBadge;
