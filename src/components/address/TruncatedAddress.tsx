import React from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

export const ADDRESS_TAIL_LENGTH = 6;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexShrink: 1,
  },
  head: {
    flexShrink: 1,
  },
  tail: {
    flexShrink: 0,
  },
});

interface Props {
  address: string;
  /** Text component used for both parts, so callers keep their font and color. */
  TextComponent?: React.ComponentType<TextProps>;
  textStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
  tailLength?: number;
}

/**
 * Shows an address on one line with as much of its start as fits, then an
 * ellipsis, and always its last `tailLength` characters: the start and the end
 * are what people compare to check an address. An address that fits is shown
 * whole.
 */
export const TruncatedAddress: React.FC<Props> = ({
  address,
  TextComponent = Text,
  textStyle,
  style,
  tailLength = ADDRESS_TAIL_LENGTH,
}) => {
  if (address.length <= tailLength * 2) {
    return (
      <TextComponent numberOfLines={1} style={textStyle}>
        {address}
      </TextComponent>
    );
  }

  const head = address.slice(0, -tailLength);
  const tail = address.slice(-tailLength);

  return (
    <View style={[styles.row, style]} accessibilityLabel={address}>
      <TextComponent
        numberOfLines={1}
        ellipsizeMode="tail"
        style={[textStyle, styles.head]}>
        {head}
      </TextComponent>
      <TextComponent numberOfLines={1} style={[textStyle, styles.tail]}>
        {tail}
      </TextComponent>
    </View>
  );
};

export default TruncatedAddress;
