import React from 'react';
import {TouchableHighlight, View} from 'react-native';
import {Carousel} from 'react-native-reanimated-carousel';
import {
  CardConfig,
  DirectIntegrationApiObject,
} from '../../../../store/shop/shop.models';
import {ActiveOpacity} from '../../../../components/styled/Containers';

interface SlideContainerParams {
  inLastSlide: boolean;
  isSingleSlide: boolean;
  marginLeft?: number;
  nextColumnVisiblePixels: number;
}

const SlideContainer = ({
  inLastSlide,
  isSingleSlide,
  marginLeft,
  nextColumnVisiblePixels,
  style,
  ...rest
}: SlideContainerParams & React.ComponentProps<typeof View>) => (
  <View
    style={[
      {
        paddingRight: isSingleSlide ? 0 : nextColumnVisiblePixels / 2,
        marginRight: inLastSlide
          ? -nextColumnVisiblePixels * 2
          : -nextColumnVisiblePixels / 2,
      },
      marginLeft ? {marginLeft} : null,
      style,
    ]}
    {...rest}
  />
);

interface TouchableHighlightParams {
  width: number;
}

const ItemTouchableHighlight = ({
  width,
  style,
  ...rest
}: TouchableHighlightParams &
  React.ComponentProps<typeof TouchableHighlight>) => (
  <TouchableHighlight style={[{width}, style]} {...rest} />
);

export type ShopCarouselItem = CardConfig | DirectIntegrationApiObject;

export default ({
  items,
  itemComponent,
  itemWidth,
  itemHeight,
  itemWidthInLastSlide,
  itemUnderlayColor,
  marginLeft,
  maxItemsPerColumn,
  screenWidth,
  windowSize,
  onItemPress,
}: {
  items: ShopCarouselItem[];
  itemComponent: (item: ShopCarouselItem, index: number) => React.JSX.Element;
  itemWidth?: number;
  itemHeight: number;
  itemWidthInLastSlide?: number;
  itemUnderlayColor?: string;
  marginLeft?: number;
  maxItemsPerColumn: number;
  screenWidth: number;
  windowSize: number;
  onItemPress: (item: ShopCarouselItem) => any;
}) => {
  const nextColumnVisiblePixels = 100;
  const carouselItemWidth =
    itemWidth || Math.round(screenWidth - nextColumnVisiblePixels);
  const carouselItemWidthInLastSlide =
    itemWidthInLastSlide || carouselItemWidth;

  const slides = items.reduce((all, one, i) => {
    const ch = Math.floor(i / maxItemsPerColumn);
    all[ch] = [].concat(all[ch] || [], one as any);
    return all;
  }, [] as any);

  const isSingleSlide = slides.length === 1;
  const numRows = (slides[0] && slides[0].length) || 0;

  return (
    <Carousel
      onConfigurePanGesture={gestureChain => {
        gestureChain.activeOffsetX([-10, 10]);
        gestureChain.failOffsetY([-10, 10]);
      }}
      style={{width: screenWidth, height: numRows * itemHeight}}
      itemSize={isSingleSlide ? screenWidth : carouselItemWidth}
      data={slides}
      renderWindowSize={windowSize}
      animation={{type: 'timing', duration: 1000}}
      scrollEnabled={!isSingleSlide}
      renderItem={({
        item,
        index,
      }: {
        item: ShopCarouselItem[];
        index: number;
      }) => {
        return (
          <SlideContainer
            inLastSlide={index === slides.length - 1}
            isSingleSlide={isSingleSlide}
            marginLeft={marginLeft}
            nextColumnVisiblePixels={nextColumnVisiblePixels}>
            {item.map((listItem: ShopCarouselItem) => (
              <ItemTouchableHighlight
                width={
                  index === slides.length - 1
                    ? carouselItemWidthInLastSlide
                    : carouselItemWidth
                }
                activeOpacity={ActiveOpacity}
                key={listItem.displayName}
                onPress={() => onItemPress(listItem)}
                underlayColor={itemUnderlayColor || 'transparent'}>
                {itemComponent(listItem, index)}
              </ItemTouchableHighlight>
            ))}
          </SlideContainer>
        );
      }}
    />
  );
};
