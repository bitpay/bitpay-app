import React from 'react';
import {useTranslation} from 'react-i18next';
import {View} from 'react-native';
import {RoundedCheckbox} from 'react-native-rounded-checkbox';
import Check from '../../../assets/img/check.svg';
import {useTheme} from '../../contexts';

interface Props {
  onPress: () => any;
  checked: boolean;
  disabled?: boolean;
  radio?: boolean;
  radioHeight?: number;
  checkHeight?: number;
  testID?: string;
  accessibilityLabel?: string;
}

interface BorderProps {
  checked: boolean;
  disabled: boolean | undefined;
  radio?: boolean;
}

const Border: React.FC<BorderProps & React.ComponentProps<typeof View>> = ({
  checked,
  disabled,
  radio,
  style,
  ...rest
}) => {
  const theme = useTheme();
  const borderColor = disabled
    ? 'transparent'
    : checked
    ? theme.colors.controlOn
    : theme.colors.iconDefault;
  return (
    <View
      style={[
        {
          borderWidth: 1,
          borderColor,
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          borderRadius: radio ? 50 : 5,
        },
        style,
      ]}
      {...rest}
    />
  );
};

const baseCheckboxStyles = {
  borderRadius: 5,
  width: 30,
  height: 30,
};

const baseRadioStyles = {
  width: 33,
  height: 33,
};

const Checkbox: React.FC<Props> = ({
  onPress,
  checked,
  disabled,
  radio,
  radioHeight,
  checkHeight,
  testID,
  accessibilityLabel,
}) => {
  const {t} = useTranslation();
  const radioStyles = radioHeight
    ? {height: radioHeight, width: radioHeight}
    : baseRadioStyles;
  const baseStyles = radio ? radioStyles : baseCheckboxStyles;
  const theme = useTheme();

  return (
    <RoundedCheckbox
      onPress={() => !disabled && onPress()}
      active={checked}
      // Disabled boxes use the disabled fill; without a color the library
      // falls back to a bright #f0f0f0, even in dark mode.
      uncheckedColor={
        disabled ? theme.colors.bgDisabled : theme.colors.bgSubtle
      }
      checkedColor={theme.colors.controlOn}
      innerStyle={{
        ...baseStyles,
      }}
      // @ts-ignore --> testing
      testID={testID || 'checkbox'}
      accessibilityLabel={accessibilityLabel || t('Checkbox')}
      outerStyle={{
        ...baseStyles,
        borderColor: 'transparent',
      }}>
      <Border
        checked={checked}
        disabled={disabled}
        radio={radio}
        testID="checkboxBorder"
      />
      {checked ? (
        checkHeight ? (
          <Check height={checkHeight} />
        ) : (
          <Check />
        )
      ) : null}
    </RoundedCheckbox>
  );
};

export default Checkbox;
