import {debounce} from '../../utils/debounce';
import React, {memo, useLayoutEffect, useMemo, useRef} from 'react';
import {BaseButtonProps} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  withDelay,
} from 'react-native-reanimated';
import {useTheme} from '../../contexts';
import {StyleProp, StyleSheet, TextStyle, View, ViewStyle} from 'react-native';
import Haptic from '../haptic-feedback/haptic';
import {ActiveOpacity} from '../styled/Containers';
import {BaseText} from '../styled/Text';
import * as Icons from './ButtonIcons';
import ButtonOverlay from './ButtonOverlay';
import ButtonSpinner from './ButtonSpinner';
import {
  TouchableOpacity,
  TouchableOpacityProps,
} from '@components/base/TouchableOpacity';
import type {BitPayTheme} from '../../themes/bitpay';

export type ButtonState = 'loading' | 'success' | 'failed' | null | undefined;
export type ButtonStyle =
  | 'primary'
  | 'secondary'
  | 'cancel'
  | 'danger'
  | undefined;
export type ButtonType = 'button' | 'link' | 'pill' | undefined;

interface ButtonProps extends BaseButtonProps {
  buttonStyle?: ButtonStyle;
  buttonType?: ButtonType;
  backgroundColor?: string;
  borderRadius?: number;
  buttonOutline?: boolean;
  onPress?: () => any;
  onPressDisabled?: () => any;
  disabled?: boolean;
  debounceTime?: number;
  height?: number;
  state?: ButtonState;
  style?: StyleProp<ViewStyle>;
  action?: boolean;
  accessibilityLabel?: string;
  touchableLibrary?: TouchableOpacityProps['touchableLibrary'];
  icon?: React.ReactNode;
}

interface ButtonOptionProps {
  secondary?: boolean;
  backgroundColor?: string;
  borderRadius?: number;
  outline?: boolean;
  cancel?: boolean;
  danger?: boolean;
  disabled?: boolean;
  action?: boolean;
  height?: number;
  children?: React.ReactNode;
}

export const DURATION = 100;
export const BUTTON_RADIUS = 6;
export const BUTTON_HEIGHT = 63;
export const PILL_RADIUS = 50;
export const LINK_RADIUS = 0;

const styles = StyleSheet.create({
  buttonBaseText: {
    lineHeight: 25,
    textAlign: 'center',
  },
  buttonContent: {
    borderWidth: 2,
    paddingVertical: 8,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 18,
    fontWeight: '500',
  },
  buttonIconContainer: {
    marginRight: 10,
    flexShrink: 0,
  },
  buttonTextContainer: {
    flexShrink: 1,
  },
  pillContent: {
    borderStyle: 'solid',
    borderWidth: 1,
    borderRadius: PILL_RADIUS,
    paddingVertical: 8,
    paddingHorizontal: 15,
    flexShrink: 1,
  },
  pillText: {
    fontSize: 15,
    fontWeight: '400',
    lineHeight: 22.03,
    textAlign: 'center',
  },
  linkContent: {
    padding: 10,
  },
  linkText: {
    fontSize: 18,
    fontWeight: '500',
  },
});

const ButtonBaseText: React.FC<
  React.PropsWithChildren<{style?: StyleProp<TextStyle>}>
> = ({style, ...rest}) => (
  <BaseText style={[styles.buttonBaseText, style]} {...rest} />
);

type ButtonContainerProps = Pick<ButtonProps, 'buttonType' | 'borderRadius'> &
  TouchableOpacityProps;

const ButtonContainer: React.FC<
  React.PropsWithChildren<ButtonContainerProps>
> = ({borderRadius, buttonType, style, children, ...rest}) => {
  const computedBorderRadius =
    borderRadius ??
    (buttonType === 'link'
      ? LINK_RADIUS
      : buttonType === 'pill'
      ? PILL_RADIUS
      : BUTTON_RADIUS);
  return (
    <TouchableOpacity
      style={[
        {
          maxWidth: '100%',
          borderRadius: computedBorderRadius,
          position: 'relative',
          overflow: 'hidden',
        },
        style,
      ]}
      {...rest}>
      {children}
    </TouchableOpacity>
  );
};

const getButtonContentBackground = ({
  disabled,
  theme,
  outline,
  danger,
  secondary,
  backgroundColor,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (disabled) {
    return theme.colors.bgDisabled;
  }
  if (secondary) {
    return 'transparent';
  }
  if (danger) {
    return outline ? 'transparent' : theme.colors.bgDanger;
  }
  if (backgroundColor) {
    return backgroundColor;
  }
  return theme.colors.bgAction;
};

const getButtonContentBorderColor = ({
  danger,
  disabled,
  secondary,
  outline,
  theme,
  backgroundColor,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (disabled) {
    return theme.colors.bgDisabled;
  }
  if (secondary) {
    return backgroundColor || theme.colors.borderSelected;
  }
  if (danger) {
    return outline ? theme.colors.borderDanger : 'transparent';
  }
  if (backgroundColor) {
    return backgroundColor;
  }
  return theme.colors.bgAction;
};

const ButtonContent: React.FC<ButtonOptionProps> = ({
  height,
  danger,
  secondary,
  outline,
  disabled,
  backgroundColor,
  borderRadius,
  children,
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.buttonContent,
        {
          backgroundColor: getButtonContentBackground({
            disabled,
            theme,
            outline,
            danger,
            secondary,
            backgroundColor,
          }),
          borderColor: getButtonContentBorderColor({
            danger,
            disabled,
            secondary,
            outline,
            theme,
            backgroundColor,
          }),
          borderRadius: borderRadius ?? BUTTON_RADIUS,
          minHeight: height || BUTTON_HEIGHT,
        },
      ]}>
      {children}
    </View>
  );
};

const getButtonTextColor = ({
  danger,
  disabled,
  secondary,
  outline,
  theme,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (disabled) {
    return theme.colors.textDisabled;
  }
  if (secondary) {
    return theme.colors.textLink;
  }
  if (danger) {
    return outline ? theme.colors.textDanger : theme.colors.textOnDanger;
  }
  return theme.colors.textOnAction;
};

const ButtonText: React.FC<ButtonOptionProps> = ({
  danger,
  disabled,
  secondary,
  outline,
  children,
}) => {
  const theme = useTheme();
  return (
    <ButtonBaseText
      style={[
        styles.buttonText,
        {
          color: getButtonTextColor({
            danger,
            disabled,
            secondary,
            outline,
            theme,
          }),
        },
      ]}>
      {children}
    </ButtonBaseText>
  );
};

const ButtonIconContainer: React.FC<React.PropsWithChildren<{}>> = ({
  children,
}) => <View style={styles.buttonIconContainer}>{children}</View>;

const ButtonContainerFlex: React.FC<
  React.PropsWithChildren<{hasIcon: boolean}>
> = ({hasIcon, children}) => (
  <View
    style={{
      flexDirection: 'row',
      justifyContent: hasIcon ? 'space-between' : 'center',
      paddingLeft: hasIcon ? 10 : 0,
      alignItems: 'center',
      flexShrink: 1,
    }}>
    {children}
  </View>
);

const ButtonTextContainer: React.FC<React.PropsWithChildren<{}>> = ({
  children,
}) => <View style={styles.buttonTextContainer}>{children}</View>;

const StatefulButtonContent: React.FC<
  React.PropsWithChildren<{hidden: boolean}>
> = ({hidden, children}) => {
  const childOpacity = useSharedValue(hidden ? 0 : 1);
  const previousHiddenRef = useRef(hidden);

  useLayoutEffect(() => {
    if (previousHiddenRef.current === hidden) {
      return;
    }

    previousHiddenRef.current = hidden;
    childOpacity.set(
      withDelay(
        hidden ? 0 : DURATION,
        withTiming(hidden ? 0 : 1, {duration: 0, easing: Easing.linear}),
      ),
    );
  }, [childOpacity, hidden]);

  const childrenStyle = useAnimatedStyle(() => ({
    opacity: childOpacity.get(),
  }));

  return <Animated.View style={childrenStyle}>{children}</Animated.View>;
};

const getPillBackground = ({
  secondary,
  cancel,
  theme,
  action,
  outline,
  danger,
  disabled,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (secondary) {
    return outline ? 'transparent' : theme.colors.bgHighlight;
  }
  if (cancel) {
    // The sheet-safe subtle fill: in dark mode bgSubtle matches the sheet
    // color, so the pill shape would disappear inside a sheet.
    return theme.colors.bgSubtleOnSheet;
  }
  // A red pill sits in a row of same-size pills, so it gets the same weight as
  // its neighbors: a red tint with red text (like the default pill's blue
  // tint). Solid red with white text is only for the main danger button.
  if (danger) {
    return outline ? 'transparent' : theme.colors.bgDangerTint;
  }
  if (action) {
    return disabled ? theme.colors.bgDisabled : theme.colors.bgAction;
  }
  return theme.colors.bgHighlight;
};

const getPillBorderColor = ({
  secondary,
  outline,
  cancel,
  danger,
  theme,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (danger) {
    return outline ? theme.colors.borderDanger : 'transparent';
  }
  if (secondary) {
    return outline ? theme.colors.borderSelected : 'transparent';
  }
  if (cancel) {
    return theme.colors.bgSubtleOnSheet;
  }
  return theme.colors.bgHighlight;
};

const PillContent: React.FC<ButtonOptionProps> = ({
  secondary,
  cancel,
  action,
  outline,
  danger,
  disabled,
  children,
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.pillContent,
        {
          backgroundColor: getPillBackground({
            secondary,
            cancel,
            theme,
            action,
            outline,
            danger,
            disabled,
          }),
          borderColor: getPillBorderColor({
            secondary,
            outline,
            cancel,
            danger,
            theme,
          }),
        },
      ]}>
      {children}
    </View>
  );
};

const getPillTextColor = ({
  disabled,
  cancel,
  theme,
  danger,
  action,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (disabled) {
    return theme.colors.textDisabled;
  }
  if (cancel) {
    return theme.colors.textOnSubtle;
  }
  if (action) {
    return theme.colors.textOnAction;
  }
  if (danger) {
    return theme.colors.textDanger;
  }
  return theme.colors.textOnHighlight;
};

const PillText: React.FC<ButtonOptionProps> = ({
  disabled,
  cancel,
  danger,
  action,
  children,
}) => {
  const theme = useTheme();
  return (
    <BaseText
      maxFontSizeMultiplier={1.4}
      style={[
        styles.pillText,
        {
          color: getPillTextColor({
            disabled,
            cancel,
            theme,
            danger,
            action,
          }),
        },
      ]}>
      {children}
    </BaseText>
  );
};

const LinkContent: React.FC<React.PropsWithChildren<{}>> = ({children}) => (
  <View style={styles.linkContent}>{children}</View>
);

const getLinkTextColor = ({
  disabled,
  danger,
  theme,
}: ButtonOptionProps & {theme: BitPayTheme}): string => {
  if (disabled) {
    return theme.colors.textDisabled;
  }
  if (danger) {
    return theme.colors.textDanger;
  }
  return theme.colors.textLink;
};

const LinkText: React.FC<ButtonOptionProps> = ({
  disabled,
  danger,
  children,
}) => {
  const theme = useTheme();
  return (
    <ButtonBaseText
      style={[
        styles.linkText,
        {color: getLinkTextColor({disabled, danger, theme})},
      ]}>
      {children}
    </ButtonBaseText>
  );
};

const Button: React.FC<React.PropsWithChildren<ButtonProps>> = props => {
  const {
    onPress,
    onPressDisabled,
    buttonStyle = 'primary',
    buttonType = 'button',
    buttonOutline,
    backgroundColor,
    borderRadius,
    children,
    disabled,
    debounceTime,
    height,
    state,
    style,
    action,
    accessibilityLabel,
    touchableLibrary,
    icon,
    testID,
  } = props;
  const theme = useTheme();
  const secondary = buttonStyle === 'secondary';
  const outline = buttonOutline;
  const cancel = buttonStyle === 'cancel';
  const danger = buttonStyle === 'danger';

  // The loading spinner takes the color of the label it replaces, so it shows
  // on every fill (white on blue, red on pink, blue on pale blue or white).
  const spinnerColor =
    buttonType === 'pill'
      ? getPillTextColor({disabled, cancel, theme, danger, outline, action})
      : buttonType === 'link'
      ? getLinkTextColor({disabled, danger, theme})
      : getButtonTextColor({danger, disabled, secondary, outline, theme});

  const isLoading = state === 'loading';
  const isSuccess = state === 'success';
  const isFailure = state === 'failed';
  const hideContent = !!state;
  const supportsAnimatedState = Object.prototype.hasOwnProperty.call(
    props,
    'state',
  );

  let ButtonTypeContainer: React.FC<ButtonOptionProps>;
  let ButtonTypeText: React.FC<ButtonOptionProps>;

  if (buttonType === 'pill') {
    ButtonTypeContainer = PillContent;
    ButtonTypeText = PillText;
  } else if (buttonType === 'link') {
    ButtonTypeContainer = LinkContent;
    ButtonTypeText = LinkText;
  } else {
    ButtonTypeContainer = ButtonContent;
    ButtonTypeText = ButtonText;
  }

  // useRef to preserve memoized debounce
  const _onPress = () => {
    if (!onPress || disabled || !!state) {
      return;
    }

    Haptic('impactLight');
    onPress();
  };
  const _onPressDisabled = () => {
    if (!onPressDisabled) {
      return;
    }

    Haptic('impactLight');
    onPressDisabled();
  };
  const onPressRef = useRef(disabled ? _onPressDisabled : _onPress);
  onPressRef.current = disabled ? _onPressDisabled : _onPress;

  const debouncedOnPress = useMemo(
    () =>
      debounce(
        () => {
          onPressRef.current();
        },
        debounceTime || 0,
        {
          leading: true,
          trailing: false,
        },
      ),
    [debounceTime],
  );

  return (
    <ButtonContainer
      touchableLibrary={touchableLibrary || 'react-native-gesture-handler'}
      accessibilityLabel={accessibilityLabel}
      style={style as any}
      buttonType={buttonType}
      onPress={debouncedOnPress}
      activeOpacity={disabled ? 1 : ActiveOpacity}
      testID={testID || 'button'}>
      <ButtonTypeContainer
        height={height}
        danger={danger}
        secondary={secondary}
        outline={outline}
        cancel={cancel}
        disabled={disabled}
        action={action}
        backgroundColor={backgroundColor}
        borderRadius={borderRadius}>
        {supportsAnimatedState ? (
          <StatefulButtonContent hidden={hideContent}>
            <ButtonContainerFlex hasIcon={!!icon}>
              <ButtonTextContainer>
                <ButtonTypeText
                  secondary={secondary}
                  cancel={cancel}
                  danger={danger}
                  disabled={disabled}
                  outline={outline}
                  action={action}>
                  {children}
                </ButtonTypeText>
              </ButtonTextContainer>
              {icon && <ButtonIconContainer>{icon}</ButtonIconContainer>}
            </ButtonContainerFlex>
          </StatefulButtonContent>
        ) : (
          <View>
            <ButtonContainerFlex hasIcon={!!icon}>
              <ButtonTextContainer>
                <ButtonTypeText
                  secondary={secondary}
                  cancel={cancel}
                  danger={danger}
                  disabled={disabled}
                  outline={outline}
                  action={action}>
                  {children}
                </ButtonTypeText>
              </ButtonTextContainer>
              {icon && <ButtonIconContainer>{icon}</ButtonIconContainer>}
            </ButtonContainerFlex>
          </View>
        )}
      </ButtonTypeContainer>

      {isLoading ? (
        <ButtonOverlay isVisible buttonType={buttonType}>
          <ButtonSpinner color={spinnerColor} />
        </ButtonOverlay>
      ) : null}

      {isSuccess ? (
        <ButtonOverlay
          isVisible
          buttonType={buttonType}
          backgroundColor={theme.colors.iconSuccess}
          animate>
          <Icons.Check />
        </ButtonOverlay>
      ) : null}

      {isFailure ? (
        <ButtonOverlay
          isVisible
          buttonType={buttonType}
          backgroundColor={theme.colors.iconDanger}
          animate>
          <Icons.Close />
        </ButtonOverlay>
      ) : null}
    </ButtonContainer>
  );
};

export default memo(Button);
