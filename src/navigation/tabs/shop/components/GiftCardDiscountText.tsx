import React from 'react';
import {useTheme} from '../../../../contexts';
import {CardConfig, GiftCardCoupon} from '../../../../store/shop/shop.models';
import {Action} from '../../../../styles/colors';
import {getContrastRatio} from '../../../../utils/color';
import ShopDiscountText from './ShopDiscountText';
import {hasVisibleBoost} from '../../../../lib/gift-cards/gift-card';

const GiftCardDiscountText = ({
  cardConfig,
  color,
  short,
  applied,
  fontSize,
  fontWeight,
}: {
  cardConfig: CardConfig;
  color?: string;
  short?: boolean;
  applied?: boolean;
  fontSize?: number;
  fontWeight?: number;
}) => {
  const theme = useTheme();
  const coupons = cardConfig.coupons as GiftCardCoupon[];
  const discount = coupons[0];
  const brandColor =
    cardConfig.brandColor || cardConfig.logoBackgroundColor || Action;
  const getDiscountTextColor = () => {
    if (hasVisibleBoost(cardConfig)) {
      return theme.colors.textSuccess;
    }
    if (brandColor.includes('linear-gradient')) {
      return theme.colors.textLink;
    }
    // Use the brand color only when it's readable on the card behind it
    // (4.5:1); otherwise fall back to the link color.
    return ['#ffffff', '#000000'].includes(brandColor) ||
      getContrastRatio(brandColor, theme.colors.bgCard) < 4.5
      ? theme.colors.textLink
      : brandColor;
  };
  return (
    <ShopDiscountText
      discount={discount}
      short={short}
      color={color || getDiscountTextColor()}
      applied={applied}
      fontSize={fontSize}
      fontWeight={fontWeight}
    />
  );
};

export default GiftCardDiscountText;
