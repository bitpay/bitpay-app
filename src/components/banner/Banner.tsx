import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../../contexts';
import Info from '../icons/info/Info';
import {BitPayTheme} from '../../themes/bitpay';
import {BaseText} from '../styled/Text';
import {ActionContainer, ActiveOpacity} from '../styled/Containers';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {SvgProps} from 'react-native-svg';

const BANNER_HEIGHT = 80;

const styles = StyleSheet.create({
  bannerContainer: {
    borderRadius: 10,
    marginVertical: 10,
    marginHorizontal: 0,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  description: {
    marginVertical: 0,
    marginHorizontal: 10,
    flex: 1,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleText: {
    fontWeight: '500',
    lineHeight: 24,
    paddingBottom: 6,
  },
  descriptionText: {
    fontWeight: '400',
    lineHeight: 20,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '400',
    lineHeight: 20,
  },
});

interface BannerProps {
  title?: string;
  description?: string;
  type: string;
  link?: {onPress: () => void; text: string};
  transComponent?: JSX.Element;
  height?: number;
  hasBackgroundColor?: boolean;
  icon?: React.FC<SvgProps> | null;
  titleFontSize?: number;
  descriptionFontSize?: number;
}

// Circle color of the info icon (its "i" is cut out, showing the banner).
const getIconColor = (type: string, colors: BitPayTheme['colors']) => {
  switch (type) {
    case 'warning':
      return colors.iconWarning;
    case 'error':
      return colors.iconDanger;
    case 'success':
      return colors.iconSuccess;
    default:
      return colors.iconInfo;
  }
};

// Title color on a tinted banner.
const getTitleOnTintColor = (type: string, colors: BitPayTheme['colors']) => {
  switch (type) {
    case 'info':
      return colors.textLink;
    case 'warning':
      return colors.textWarning;
    case 'error':
      return colors.textDanger;
    case 'success':
      return colors.textSuccess;
    default:
      return colors.textSecondary;
  }
};

const getTintColor = (type: string, colors: BitPayTheme['colors']) => {
  switch (type) {
    case 'info':
      return colors.bgHighlight;
    case 'warning':
      return colors.bgWarningTint;
    case 'error':
      return colors.bgDangerTint;
    case 'success':
      return colors.bgSuccessTint;
    default:
      return colors.bgSubtle;
  }
};

const Banner = ({
  title,
  description,
  type,
  link,
  transComponent,
  height,
  hasBackgroundColor,
  icon,
  titleFontSize,
  descriptionFontSize,
}: BannerProps) => {
  const theme = useTheme();
  const titleOnTintColor = getTitleOnTintColor(type, theme.colors);
  const containerBgColor = hasBackgroundColor
    ? getTintColor(type, theme.colors)
    : undefined;

  return (
    <View
      style={[
        styles.bannerContainer,
        {
          backgroundColor: containerBgColor || theme.colors.bgSubtle,
          minHeight: height || BANNER_HEIGHT,
        },
      ]}>
      <View style={styles.bannerRow}>
        {icon ? (
          // On a tint, a custom (outline) icon takes the title color so it
          // stays readable on the dark tints; otherwise it takes the status
          // color, like the default icon.
          React.createElement(icon, {
            color: containerBgColor
              ? titleOnTintColor
              : getIconColor(type, theme.colors),
          })
        ) : (
          <Info bgColor={getIconColor(type, theme.colors)} />
        )}
        <View style={styles.description}>
          {title ? (
            <BaseText
              style={[
                styles.titleText,
                {
                  fontSize: titleFontSize || 16,
                  color: theme.colors.textPrimary,
                },
                containerBgColor ? {color: titleOnTintColor} : {},
              ]}>
              {title}
            </BaseText>
          ) : null}
          {description ? (
            <BaseText
              style={[
                styles.descriptionText,
                {
                  fontSize: descriptionFontSize || 13,
                  color: theme.colors.textSecondary,
                },
                containerBgColor ? {color: theme.colors.textPrimary} : {},
              ]}>
              {description}
            </BaseText>
          ) : null}
          {transComponent ? (
            <BaseText
              style={[
                styles.descriptionText,
                {
                  fontSize: descriptionFontSize || 13,
                  color: theme.colors.textSecondary,
                },
              ]}>
              {transComponent}
            </BaseText>
          ) : null}
          {link ? (
            <ActionContainer>
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={link.onPress}>
                <BaseText
                  style={[styles.linkText, {color: theme.colors.textLink}]}>
                  {link.text}
                </BaseText>
              </TouchableOpacity>
            </ActionContainer>
          ) : null}
        </View>
      </View>
    </View>
  );
};

export default Banner;
