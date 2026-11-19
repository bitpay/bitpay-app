import React, {memo} from 'react';
import {StyleSheet} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {White} from '../../styles/colors';

const styles = StyleSheet.create({
  spinner: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 3,
    borderStyle: 'solid',
    borderLeftColor: 'rgba(255,255,255,.01)',
    borderRightColor: 'rgba(255,255,255,.01)',
  },
});

/**
 * Spinner shown inside a button while it loads. `color` should be the
 * button's own text color, so the spinner is as visible as the label it
 * replaces on every button type (filled, outline, pill, link, danger).
 * Defaults to White for filled buttons.
 */
const Spinner = ({color = White}: {color?: string}) => {
  const angle = useSharedValue(0);
  angle.set(
    withRepeat(
      withTiming(180, {duration: 250, easing: Easing.linear}),
      -1,
      false,
    ),
  );

  const spin = useAnimatedStyle(() => ({
    transform: [{rotate: `${angle.get()}deg`}],
  }));

  return (
    <Animated.View
      style={[
        styles.spinner,
        spin,
        {borderTopColor: color, borderBottomColor: color},
      ]}
    />
  );
};

export default memo(Spinner);
