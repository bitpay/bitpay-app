import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../../../../contexts';

const styles = StyleSheet.create({
  itemDivisor: {
    borderBottomWidth: 1,
  },
});

export const ItemDivisor = React.forwardRef<
  View,
  React.ComponentProps<typeof View> & {onHighlight?: boolean}
>(({onHighlight, style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <View
      ref={ref}
      style={[
        styles.itemDivisor,
        {
          borderBottomColor: onHighlight
            ? theme.colors.borderOnHighlight
            : theme.colors.borderDefault,
        },
        style,
      ]}
      {...rest}
    />
  );
});
ItemDivisor.displayName = 'ItemDivisor';
