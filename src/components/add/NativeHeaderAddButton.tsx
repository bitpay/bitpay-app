import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import AddIcon from '../../../assets/img/addcontact-icon.svg';
import AddIconWhite from '../../../assets/img/addcontact-icon-white.svg';
import {useTheme} from '../../contexts';
import {ActiveOpacity} from '../styled/Containers';

const styles = StyleSheet.create({
  button: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

interface Props {
  accessibilityLabel: string;
  onPress: () => void;
  testID?: string;
}

/**
 * "+" button for the right side of the native iOS 26 header. That header
 * already wraps bar items in a Liquid Glass capsule, so this is the bare icon.
 * Gesture handler touchables do not get touches inside native header items,
 * hence Pressable.
 */
const NativeHeaderAddButton: React.FC<Props> = ({
  accessibilityLabel,
  onPress,
  testID,
}) => {
  const theme = useTheme();
  const Icon = theme.dark ? AddIconWhite : AddIcon;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={({pressed}) => [
        styles.button,
        {opacity: pressed ? ActiveOpacity : 1},
      ]}>
      <Icon width={18} height={18} />
    </Pressable>
  );
};

export default NativeHeaderAddButton;
