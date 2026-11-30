import React from 'react';
import {StyleSheet, Switch, View} from 'react-native';
import {useTheme} from '../../contexts';

interface Props {
  onChange: ((value: boolean) => any) | undefined;
  isEnabled: boolean;
  isDisabled?: boolean;
}

const styles = StyleSheet.create({
  switchContainer: {
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
});

const ToggleSwitch = ({onChange, isEnabled, isDisabled}: Props) => {
  const theme = useTheme();
  return (
    <View style={styles.switchContainer}>
      <Switch
        onValueChange={onChange}
        value={isEnabled}
        trackColor={{
          true: theme.colors.controlOn,
          false: theme.colors.controlOff,
        }}
        ios_backgroundColor={theme.colors.controlOff}
        thumbColor={theme.colors.iconOnFill}
        thumbTintColor={theme.colors.iconOnFill}
        disabled={isDisabled}
      />
    </View>
  );
};

export default ToggleSwitch;
