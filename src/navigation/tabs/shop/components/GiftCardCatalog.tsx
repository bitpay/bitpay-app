import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {ShopScrollContext} from '../shopScroll';
import {debounce} from '../../../../utils/debounce';
import {useTheme} from '../../../../contexts';
import {uniqBy} from '../../../../utils/array';
import {Platform, StyleSheet, View} from 'react-native';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {useForm, Controller} from 'react-hook-form';
import {
  ActiveOpacity,
  HEIGHT,
  WIDTH,
} from '../../../../components/styled/Containers';
import ShopCarouselList, {ShopCarouselItem} from './ShopCarouselList';
import {
  BaseText,
  Paragraph,
  TextAlign,
} from '../../../../components/styled/Text';
import GiftCardItem from './GiftCardItem';
import {
  CardConfig,
  CardConfigMap,
  Category,
  GiftCard,
  GiftCardCuration,
} from '../../../../store/shop/shop.models';
import {
  HideableView,
  ListItemTouchableHighlight,
  NoResultsContainer,
  NoResultsImgContainer,
  SearchBox,
  SearchResults,
  SectionContainer,
  SectionDivider,
  SectionHeader,
  SectionHeaderButton,
  SectionHeaderContainer,
  SectionSpacer,
} from './styled/ShopTabComponents';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import {GiftCardScreens} from '../gift-card/GiftCardGroup';
import MyGiftCards from './MyGiftCards';
import FilterSheet, {initializeCategoryMap} from './FilterSheet';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import GhostSvg from '../../../../../assets/img/ghost-cheeky.svg';
import {useTranslation} from 'react-i18next';
import {Analytics} from '../../../../store/analytics/analytics.effects';
import {isGiftCardDisplayable} from '../../../../lib/gift-cards/gift-card';
import {GhostWhite} from '../../../../styles/colors';

const styles = StyleSheet.create({
  zeroState: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 100,
    paddingHorizontal: 50,
    paddingBottom: 0,
  },
});

const ZeroState = ({style, ...rest}: React.ComponentProps<typeof View>) => (
  <View style={[styles.zeroState, style]} {...rest} />
);

const Curations = ({
  curations,
  underlayColor,
}: {
  curations: GiftCardCuration[];
  underlayColor: string;
}) => {
  const navigation = useNavigation();
  const itemHeight = 85;
  const maxItemsPerColumn = 3;
  const getNumRows = (giftCards: CardConfig[]) => {
    if (giftCards.length > maxItemsPerColumn) {
      return maxItemsPerColumn;
    }
    return giftCards.length;
  };
  return (
    <>
      {curations.map(curation => (
        <View
          key={curation.displayName}
          style={{height: itemHeight * getNumRows(curation.giftCards) + 70}}>
          <SectionContainer>
            <SectionHeader>{curation.displayName}</SectionHeader>
          </SectionContainer>
          <ShopCarouselList
            items={curation.giftCards}
            itemComponent={(item: ShopCarouselItem) => (
              <GiftCardItem cardConfig={item as CardConfig} />
            )}
            itemUnderlayColor={underlayColor}
            itemWidthInLastSlide={WIDTH}
            itemHeight={itemHeight}
            maxItemsPerColumn={maxItemsPerColumn}
            screenWidth={WIDTH}
            windowSize={maxItemsPerColumn}
            onItemPress={item => {
              navigation.navigate(GiftCardScreens.BUY_GIFT_CARD, {
                cardConfig: item as CardConfig,
              });
            }}
          />
        </View>
      ))}
    </>
  );
};
// "All Gift Cards" mounted every card at once — hundreds of rows, each with
// a remote image — so opening Shop produced two 500–600 ms UI-thread frames on
// a mid-range phone, almost all of it recording the draw of those views. Mount
// only the rows the user can have scrolled to, plus a buffer: enough to cover
// the scrolled distance and the viewport as if the list started at the top of
// the scroll content (it starts lower, so this errs towards rendering early).
// The scroll height is computed from the full count, so layout never moves.
const GIFT_CARD_ITEM_HEIGHT = 87; // matches ShopHome's height estimate
const GIFT_CARD_RENDER_BUFFER = 20;
const noopSubscribe = () => () => {};

const useRenderedGiftCardCount = (total: number): number => {
  const signal = useContext(ShopScrollContext);
  // High-water mark, bucketed: once rows have been rendered they stay mounted,
  // so scrolling back up never unmounts (and later re-mounts) them. getSnapshot
  // only ever grows, so a scroll-up doesn't re-render the list either — only
  // reaching a new bucket further down does.
  const maxRowsReachedRef = useRef(0);
  const getRowsReached = useCallback(() => {
    const current =
      Math.ceil(((signal?.get() ?? 0) + HEIGHT) / GIFT_CARD_ITEM_HEIGHT / 10) *
      10;
    if (current > maxRowsReachedRef.current) {
      maxRowsReachedRef.current = current;
    }
    return maxRowsReachedRef.current;
  }, [signal]);
  const rowsReached = useSyncExternalStore(
    signal?.subscribe ?? noopSubscribe,
    getRowsReached,
  );
  return Math.min(total, rowsReached + GIFT_CARD_RENDER_BUFFER);
};

interface CategoryWithGiftCards extends Category {
  giftCards: CardConfig[];
}

const getNumSelectedCategories = (
  selectedCategoryMap: ReturnType<typeof initializeCategoryMap>,
) => {
  return Object.values(selectedCategoryMap).filter(selected => selected).length;
};

const getSelectedGiftCards = (
  availableGiftCards: CardConfig[],
  categories: CategoryWithGiftCards[],
  selectedCategoryMap: ReturnType<typeof initializeCategoryMap>,
) => {
  return getNumSelectedCategories(selectedCategoryMap)
    ? uniqBy(
        Object.keys(selectedCategoryMap)
          .filter(categoryName => selectedCategoryMap[categoryName])
          .reduce((giftCards, categoryName) => {
            const categoryObj = categories.find(
              category => category.displayName === categoryName,
            ) as CategoryWithGiftCards;
            return [...giftCards, ...categoryObj.giftCards];
          }, [] as CardConfig[]),
        'name',
      )
    : availableGiftCards;
};

export default ({
  scrollViewRef,
  availableGiftCards,
  supportedGiftCards,
  supportedGiftCardMap,
  curations,
  categories,
  onSelectedGiftCardsChange,
}: {
  scrollViewRef: any;
  availableGiftCards: CardConfig[];
  supportedGiftCards: CardConfig[];
  supportedGiftCardMap: CardConfigMap;
  curations: GiftCardCuration[];
  categories: CategoryWithGiftCards[];
  onSelectedGiftCardsChange: (newNumSelectedGiftCards: number) => void;
}) => {
  const dispatch = useAppDispatch();
  const {t} = useTranslation();
  const navigation = useNavigation();
  const theme = useTheme();
  const giftCards = useAppSelector(
    ({APP, SHOP}) => SHOP.giftCards[APP.network],
  ) as GiftCard[];
  const [searchVal, setSearchVal] = useState('');
  const [searchResults, setSearchResults] = useState([] as CardConfig[]);
  const [isFilterSheetShown, setIsFilterSheetShown] = useState(false);
  const [purchasedGiftCards, setPurchasedGiftCards] = useState<GiftCard[]>([]);
  const [isScreenFocused, setIsScreenFocused] = useState(false);
  const [selectedCategoryMap, setSelectedCategoryMap] = useState(
    initializeCategoryMap(categories.map(category => category.displayName)),
  );
  const [selectedGiftCards, setSelectedGiftCards] =
    useState(availableGiftCards);
  const renderedGiftCardCount = useRenderedGiftCardCount(
    selectedGiftCards.length,
  );
  const numSelectedCategories = getNumSelectedCategories(selectedCategoryMap);
  const {control} = useForm();
  const activeGiftCards = purchasedGiftCards.filter(
    giftCard => !giftCard.archived,
  );
  const numActiveGiftCards = activeGiftCards.length;
  const activeGiftCardsHeight = numActiveGiftCards * 62 + 215;

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => {
        setIsScreenFocused(false);
      };
    }, []),
  );

  const updateSearchResults = useMemo(
    () =>
      debounce((text: string) => {
        setSearchVal(text);
        const lowerCaseText = text.toLocaleLowerCase();
        const newSearchResults = availableGiftCards.filter(giftCard => {
          const matchesDisplayName = giftCard.displayName
            .toLowerCase()
            .includes(lowerCaseText);

          const matchesSupportedBrands =
            giftCard.supportedBrands?.some(brand =>
              brand.toLowerCase().includes(lowerCaseText),
            ) ?? false;

          return matchesDisplayName || matchesSupportedBrands;
        });
        setSearchResults(newSearchResults);
        dispatch(Analytics.track('Searched Gift Cards', {search: text}));
      }, 300),
    [availableGiftCards, dispatch],
  );

  const underlayColor = theme.dark ? '#121212' : GhostWhite;

  const memoizedCurations = useMemo(
    () => <Curations curations={curations} underlayColor={underlayColor} />,
    [curations, underlayColor],
  );

  const getYPos = () => {
    const yPos = numActiveGiftCards
      ? activeGiftCardsHeight
      : purchasedGiftCards.length
        ? 270
        : 100;
    return yPos;
  };

  useEffect(
    () =>
      setPurchasedGiftCards(
        giftCards
          .filter(giftCard =>
            isGiftCardDisplayable(giftCard, supportedGiftCardMap),
          )
          .sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
          ),
      ),
    [giftCards, supportedGiftCardMap],
  );

  return (
    <>
      <FilterSheet
        isVisible={isFilterSheetShown}
        closeModal={() => setIsFilterSheetShown(false)}
        categories={selectedCategoryMap}
        onSelectionChange={newCategoryMap => {
          setSelectedCategoryMap(newCategoryMap);
          const newSelectedGiftCards = getSelectedGiftCards(
            availableGiftCards,
            categories,
            newCategoryMap,
          );
          setSelectedGiftCards(newSelectedGiftCards);
          onSelectedGiftCardsChange(newSelectedGiftCards.length);
        }}
      />
      <View>
        {purchasedGiftCards.length ? (
          <>
            <MyGiftCards supportedGiftCards={supportedGiftCards} />
            {availableGiftCards.length ? <SectionDivider /> : null}
            <SectionSpacer height={20} />
          </>
        ) : (
          <SectionSpacer height={40} />
        )}
        {availableGiftCards.length ? (
          <>
            <SectionContainer>
              <Controller
                control={control}
                render={({field: {onChange, onBlur, value}}) => (
                  <SearchBox
                    placeholder={t('Search Gift Cards')}
                    theme={theme}
                    onBlur={onBlur}
                    onFocus={() => {
                      scrollViewRef &&
                        scrollViewRef.current &&
                        scrollViewRef.current.scrollTo({
                          x: 0,
                          y: getYPos(),
                          animated: Platform.select({
                            ios: true,
                            android: !numActiveGiftCards,
                          }),
                        });
                    }}
                    onChangeText={(text: string) => {
                      onChange(text);
                      updateSearchResults(text);
                    }}
                    value={value}
                    type={'search'}
                  />
                )}
                name="search"
              />
            </SectionContainer>
            <HideableView show={!!searchVal}>
              {searchResults.length ? (
                <SearchResults>
                  <SectionSpacer height={20} />
                  {searchResults.map((cardConfig: CardConfig) => (
                    <ListItemTouchableHighlight
                      key={cardConfig.name}
                      onPress={() => {
                        navigation.navigate(GiftCardScreens.BUY_GIFT_CARD, {
                          cardConfig,
                        });
                      }}
                      underlayColor={underlayColor}>
                      <GiftCardItem cardConfig={cardConfig} />
                    </ListItemTouchableHighlight>
                  ))}
                </SearchResults>
              ) : (
                <NoResultsContainer>
                  <NoResultsImgContainer>
                    <GhostSvg />
                  </NoResultsImgContainer>
                  <Paragraph>
                    {t("We couldn't find a match for ")}
                    <BaseText style={{fontWeight: 'bold'}}>
                      {searchVal}
                    </BaseText>
                    .
                  </Paragraph>
                  <Paragraph>
                    {t('Please try searching something else.')}
                  </Paragraph>
                </NoResultsContainer>
              )}
            </HideableView>
            <HideableView show={!searchVal}>
              {memoizedCurations}
              <SectionContainer>
                <SectionHeaderContainer>
                  <SectionHeader>{t('All Gift Cards')}</SectionHeader>
                  <TouchableOpacity
                    activeOpacity={ActiveOpacity}
                    onPress={() => {
                      if (!isScreenFocused) {
                        return;
                      }
                      setIsFilterSheetShown(!isFilterSheetShown);
                    }}>
                    <SectionHeaderButton>
                      {t('Filter')}
                      {numSelectedCategories
                        ? ` (${numSelectedCategories})`
                        : null}
                    </SectionHeaderButton>
                  </TouchableOpacity>
                </SectionHeaderContainer>
              </SectionContainer>
              <SearchResults>
                {selectedGiftCards
                  .slice(0, renderedGiftCardCount)
                  .map((cardConfig: CardConfig) => (
                    <ListItemTouchableHighlight
                      key={cardConfig.name}
                      onPress={() => {
                        navigation.navigate(GiftCardScreens.BUY_GIFT_CARD, {
                          cardConfig,
                        });
                      }}
                      underlayColor={underlayColor}>
                      <GiftCardItem cardConfig={cardConfig} />
                    </ListItemTouchableHighlight>
                  ))}
              </SearchResults>
            </HideableView>
          </>
        ) : (
          <ZeroState>
            <TextAlign align={'center'}>
              <Paragraph>
                {t(
                  'No gift cards are currently available for purchase in your region. Please check back later.',
                )}
              </Paragraph>
            </TextAlign>
          </ZeroState>
        )}
      </View>
    </>
  );
};
