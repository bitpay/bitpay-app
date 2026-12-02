import React, {memo} from 'react';
import {StyleSheet, TouchableHighlight, View} from 'react-native';
import {BaseText} from '../styled/Text';
import {useTheme} from '../../contexts';
import {Column} from '../styled/Containers';
import {useTranslation} from 'react-i18next';

const styles = StyleSheet.create({
  altCurrencyContainer: {
    paddingVertical: 13,
    paddingHorizontal: 15,
  },
  altCurrencyName: {
    fontWeight: '400',
    fontSize: 14,
    lineHeight: 19,
  },
  altCurrencyNameSelected: {
    fontWeight: '500',
    fontSize: 16,
    lineHeight: 18,
  },
  altCurrencyIsoCodeContainer: {
    minWidth: 60,
    minHeight: 40,
    borderRadius: 27.5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  isoCodeNameLabel: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  },
  selectedLabel: {
    fontWeight: '400',
    paddingBottom: 2,
  },
  rowContainer: {
    flexDirection: 'row',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});

export interface AltCurrenciesRowProps {
  isoCode: string;
  name: string;
}

interface Props {
  altCurrency: AltCurrenciesRowProps;
  selected: boolean;
  onPress: () => void;
}

const AltCurrencyRow = ({altCurrency, selected, onPress}: Props) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const underlayColor = theme.colors.bgPressed;
  const {isoCode, name} = altCurrency;
  return (
    <TouchableHighlight
      style={[
        styles.altCurrencyContainer,
        selected ? {backgroundColor: theme.colors.bgHighlight} : null,
      ]}
      underlayColor={underlayColor}
      onPress={onPress}>
      <View style={styles.rowContainer}>
        <Column>
          {selected ? (
            <BaseText
              style={[styles.selectedLabel, {color: theme.colors.textPrimary}]}>
              {t('Selected')}
            </BaseText>
          ) : null}
          <BaseText
            style={[
              styles.altCurrencyName,
              {color: theme.colors.textPrimary},
              selected ? styles.altCurrencyNameSelected : null,
            ]}>
            {name}
          </BaseText>
        </Column>
        <View
          style={[
            styles.altCurrencyIsoCodeContainer,
            // Same look as Badge (outline, no fill, gray text); on the selected
            // row the outline uses the selected-card line color so it shows.
            {
              borderColor: selected
                ? theme.colors.borderOnHighlight
                : theme.colors.borderDefault,
            },
          ]}>
          <BaseText
            style={[
              styles.isoCodeNameLabel,
              {color: theme.colors.textSecondary},
            ]}>
            {isoCode}
          </BaseText>
        </View>
      </View>
    </TouchableHighlight>
  );
};

export default memo(AltCurrencyRow);
