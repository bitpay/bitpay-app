import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import RNSwipeButton from 'rn-swipe-button';
import {useTheme} from '../../contexts';
import SlideArrowSVG from '../../../assets/img/slide-arrow.svg';
import haptic from '../haptic-feedback/haptic';
import * as Svg from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import ButtonSpinner from '../button/ButtonSpinner';
import * as Icons from '../button/ButtonIcons';

export interface SwipeButtonConfig {
  title: string;
  onSwipeComplete: () => void;
  forceReset?: boolean;
  disabled?: boolean;
  onSwipeFail?: () => void;
}

const buttonHeight = 77;

const styles = StyleSheet.create({
  swipeButtonBackground: {
    borderRadius: 50,
  },
  swipeButtonContainer: {
    paddingVertical: 5,
    paddingHorizontal: '10%',
  },
  slideArrow: {
    position: 'absolute',
    right: 30,
    top: 31,
    zIndex: -1,
  },
  overlayContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
});

const SwipeBitpayLogo = (disabled?: boolean) => {
  const theme = useTheme();

  return (
    <Svg.Svg width="24" height="36" viewBox="0 0 24 36" fill="none">
      <Svg.Path
        fill={disabled ? theme.colors.bgDisabled : theme.colors.iconOnFill}
        d="M19.3795 11.666C18.3321 11.1497 17.0915 10.8912 15.6558 10.8912C14.9676 10.8912 14.3248 10.9673 13.7271 11.119C13.1284 11.2715 12.5645 11.4681 11.9668 11.7414L14.7142 0L7.76066 1.09356L0 34.2228C0.867115 34.6486 1.78641 34.9825 2.75891 35.2252C3.73039 35.4682 4.65003 35.6503 5.51748 35.7721C6.38459 35.8933 7.15514 35.9614 7.82809 35.9773C8.50105 35.9921 8.97204 36 9.24109 36C11.3342 36 13.2785 35.5969 15.0727 34.7922C16.8672 33.9877 18.4219 32.8942 19.7383 31.5115C21.054 30.1291 22.0933 28.5038 22.856 26.6354C23.6188 24.767 24 22.7847 24 20.6885C24 19.3216 23.835 18.0456 23.5063 16.8608C23.1769 15.6757 22.6687 14.6434 21.9811 13.7619C21.2929 12.8811 20.4258 12.1827 19.3795 11.666ZM13.2915 30.2153C12.3375 30.7388 11.3218 31 10.2451 31H9.41423C9.1984 31 8.89017 30.9822 8 30.8263L11.0098 18.1613C11.5635 17.6692 12.1607 17.3498 12.8532 17.1953C13.5457 17.0415 13.9916 17 14.4229 17C15.7455 17 16.7688 17.3798 17.2615 18.2112C17.7535 19.0419 18 20.1962 18 21.6735C18 22.8743 17.7995 24.0286 17.3999 25.1366C16.9997 26.2445 16.4536 27.237 15.7615 28.1145C15.069 28.9916 14.2451 29.6922 13.2915 30.2153Z"
      />
    </Svg.Svg>
  );
};

const SwipeButtonOverlay: React.FC<{
  isVisible: boolean;
  state: 'loading' | 'success' | 'failed';
}> = ({isVisible, state}) => {
  const theme = useTheme();
  const opacity = useSharedValue(0);

  React.useEffect(() => {
    opacity.set(
      withTiming(isVisible ? 1 : 0, {
        duration: 180,
        easing: Easing.inOut(Easing.ease),
      }),
    );
  }, [isVisible, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
  }));

  const getBackgroundColor = () => {
    switch (state) {
      case 'success':
        return theme.colors.iconSuccess;
      case 'failed':
        return theme.colors.iconDanger;
      default:
        return theme.colors.bgAction;
    }
  };

  const getIcon = () => {
    switch (state) {
      case 'success':
        return <Icons.Check />;
      case 'failed':
        return <Icons.Close />;
      case 'loading':
        return <ButtonSpinner color={theme.colors.textOnAction} />;
      default:
        return null;
    }
  };

  return (
    <Animated.View
      style={[
        animatedStyle,
        {
          position: 'absolute',
          width: '100%',
          height: '100%',
          zIndex: 10,
        },
      ]}
      pointerEvents={isVisible ? 'auto' : 'none'}>
      <View
        style={[
          styles.overlayContainer,
          {backgroundColor: getBackgroundColor()},
        ]}>
        {getIcon()}
      </View>
    </Animated.View>
  );
};

const SwipeButton = ({
  title,
  onSwipeComplete,
  forceReset,
  disabled = false,
  onSwipeFail,
}: SwipeButtonConfig) => {
  const theme = useTheme();
  const [state, setState] = useState<'loading' | null>(null);

  const isLoading = state === 'loading';

  return (
    <View style={styles.swipeButtonContainer}>
      <View
        style={[
          styles.swipeButtonBackground,
          // Gray when disabled too, so no blue edge shows around the gray track.
          {
            backgroundColor: disabled
              ? theme.colors.bgDisabled
              : theme.colors.bgAction,
          },
        ]}>
        <RNSwipeButton
          containerStyles={{
            borderRadius: 50,
            margin: 0,
            borderWidth: 0,
            height: buttonHeight,
          }}
          height={buttonHeight}
          onSwipeFail={onSwipeFail}
          onSwipeStart={() => haptic('longPress')}
          onSwipeSuccess={async () => {
            setState('loading');
            try {
              await onSwipeComplete();
            } catch {
            } finally {
              setState(null);
            }
          }}
          swipeSuccessThreshold={75}
          railBackgroundColor={'transparent'}
          railFillBorderColor={theme.colors.bgActionStrong}
          railStyles={{borderWidth: 2, borderRadius: 50}}
          railFillBackgroundColor={theme.colors.bgActionStrong}
          thumbIconStyles={{borderRadius: 50}}
          thumbIconBackgroundColor={theme.colors.bgActionStrong}
          thumbIconBorderColor={theme.colors.bgActionStrong}
          // Disabled: same grays as a disabled button.
          disabledRailBackgroundColor={theme.colors.bgDisabled}
          disabledThumbIconBackgroundColor={theme.colors.textDisabled}
          disabledThumbIconBorderColor={theme.colors.textDisabled}
          // @ts-ignore
          thumbIconComponent={() => SwipeBitpayLogo(disabled)}
          thumbIconWidth={buttonHeight}
          title={title}
          titleColor={
            disabled ? theme.colors.textDisabled : theme.colors.textOnAction
          }
          titleStyles={{fontWeight: '500'}}
          // Fixed-height rail with a full-height thumb: the label is capped so
          // it stays inside the track instead of running under the thumb.
          titleMaxFontScale={1.3}
          titleMaxLines={2}
          shouldResetAfterSuccess={true} // Button resets automatically after swipe success
          resetAfterSuccessAnimDelay={1000} // Reset after 1s
          forceReset={(reset: any) => {
            if (forceReset) {
              reset(); // Calling "reset" will reset the swipe thumb.
            }
          }}
          disabled={disabled}
        />
        <SlideArrowSVG style={styles.slideArrow} />
        <SwipeButtonOverlay isVisible={isLoading} state="loading" />
      </View>
    </View>
  );
};

export default SwipeButton;
