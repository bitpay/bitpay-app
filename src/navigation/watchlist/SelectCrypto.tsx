import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useRef,
} from 'react';
import {FlatList, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {StackActions, useNavigation} from '@react-navigation/native';
import {useTranslation} from 'react-i18next';
import {useTheme} from '../../contexts';
import {useAppDispatch, useAppSelector} from '../../utils/hooks';
import {HeaderTitle, BaseText, H4} from '../../components/styled/Text';
import {HEIGHT} from '../../components/styled/Containers';
import SearchComponent from '../../components/chain-search/ChainSearch';
import {CurrencyImage} from '../../components/currency-image/CurrencyImage';
import {TouchableOpacity} from '../../components/base/TouchableOpacity';
import {
  getCoinCatalog,
  loadCoinMarkets,
  subscribeCoinCatalog,
} from '../../store/watchlist/coin-registry';
import {addCoinFromUi} from './watchlistUi.effects';
import {indexWatchlistCoins, searchWatchlistCoins} from './coinSearch';
import {watchlistImage} from './watchlistRows';
import {Slate, Slate30, SlateDark} from '../../styles/colors';
import AngleRight from '../../../assets/img/angle-right.svg';
import Close from '../../components/modal/close/Close';
import {startGetRates} from '../../store/wallet/effects/rates/rates';
import {
  findWatchlistRow,
  watchlistCoin,
  type WatchlistSearchEntry,
} from '../../store/watchlist/coins';

const EMPTY: [] = [];
const PAGE_SIZE = 100;
const ignoreResults = () => {};

export default function SelectCrypto() {
  const {t} = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const dispatch = useAppDispatch();
  const catalog = useSyncExternalStore(subscribeCoinCatalog, getCoinCatalog);
  const items = useAppSelector(state => state.WATCHLIST.items);
  const [query, setQuery] = useState('');
  const picked = useRef(false);
  const list = useRef<FlatList>(null);
  useEffect(() => {
    void loadCoinMarkets();
  }, []);
  const rows = useMemo(
    () => indexWatchlistCoins(catalog, items),
    [catalog, items],
  );
  const results = useMemo(
    () => searchWatchlistCoins(rows, query, catalog.metadata),
    [rows, query, catalog.metadata],
  );
  // Keep the full search index out of FlatList's prop comparisons. A new
  // result set starts at page one even if the previous list was expanded.
  const [page, setPage] = useState<{results: typeof results; limit: number}>();
  const limit = page?.results === results ? page.limit : PAGE_SIZE;
  const visible = useMemo(() => results.slice(0, limit), [results, limit]);
  useEffect(() => {
    list.current?.scrollToOffset({offset: 0, animated: false});
  }, [results]);
  useLayoutEffect(() => {
    navigation.setOptions({headerShown: false});
  }, [navigation]);
  const pick = (entry: WatchlistSearchEntry) => {
    const coin = watchlistCoin(entry);
    if (picked.current || findWatchlistRow(catalog, items, coin.selector)) {
      return;
    }
    if (!dispatch(addCoinFromUi(coin, 'GlobalSelect'))) {
      return;
    }
    picked.current = true;
    // Reuse the Watchlist when present, or replace the picker if opened from Home.
    navigation.dispatch(StackActions.popTo('Watchlist'));
    void dispatch(startGetRates({force: true}));
  };
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}>
      <View
        style={{height: 50, marginHorizontal: 10, justifyContent: 'center'}}>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            alignItems: 'center',
          }}>
          <HeaderTitle
            style={{fontSize: 18, lineHeight: 24, fontWeight: '700'}}>
            {t('Select Crypto')}
          </HeaderTitle>
        </View>
        <TouchableOpacity
          touchableLibrary="react-native"
          accessibilityRole="button"
          accessibilityLabel={t('Close')}
          style={{
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          onPress={() => navigation.goBack()}>
          <View
            style={{
              width: 41,
              height: 41,
              borderRadius: 50,
              backgroundColor: `${Slate}33`,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <Close />
          </View>
        </TouchableOpacity>
      </View>
      <View style={{flex: 1, paddingHorizontal: 12}}>
        <View style={{marginBottom: 16, marginTop: 12}}>
          <SearchComponent
            context="buy"
            hideFilter
            autoCorrect={false}
            autoCapitalize="none"
            searchVal={query}
            setSearchVal={setQuery}
            searchFullList={EMPTY}
            searchResults={EMPTY}
            setSearchResults={ignoreResults}
          />
        </View>
        <FlatList
          ref={list}
          data={visible}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (limit < results.length) {
              setPage({results, limit: limit + PAGE_SIZE});
            }
          }}
          ListEmptyComponent={
            query.trim() ? (
              <View
                style={{
                  alignItems: 'center',
                  minHeight: HEIGHT - 300,
                  paddingTop: 20,
                }}>
                <H4 style={{fontSize: 17}}>{t('No Results')}</H4>
              </View>
            ) : null
          }
          keyExtractor={({coin}) => coin.displayKey}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{paddingBottom: 150}}
          renderItem={({item: {coin: item, watched, label}}) => {
            return (
              <TouchableOpacity
                accessible
                accessibilityRole="button"
                accessibilityState={{disabled: watched}}
                disabled={watched}
                accessibilityLabel={
                  watched
                    ? t('{{name}} {{symbol}}, on watchlist, dimmed', {
                        name: item.name,
                        symbol: label,
                      })
                    : `${item.name} ${label}`
                }
                onPress={() => pick(item)}
                style={{
                  opacity: watched ? 0.5 : 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 10,
                  paddingHorizontal: 4,
                  marginHorizontal: 6,
                }}>
                <View
                  style={{
                    width: 50,
                    height: 50,
                    justifyContent: 'center',
                    marginRight: 3,
                  }}>
                  <CurrencyImage img={watchlistImage(item)} size={40} />
                </View>
                <View style={{flex: 1, marginLeft: 8}}>
                  <BaseText
                    style={{fontSize: 18, lineHeight: 24, fontWeight: '500'}}>
                    {item.name}
                  </BaseText>
                  <BaseText
                    style={{
                      fontSize: 14,
                      lineHeight: 18,
                      marginTop: 6,
                      color: theme.dark ? Slate30 : SlateDark,
                    }}>
                    {label}
                  </BaseText>
                </View>
                {watched ? (
                  <View
                    style={{
                      borderWidth: 1,
                      borderColor: Slate30,
                      borderRadius: 2.4,
                      paddingHorizontal: 4,
                      marginRight: 4,
                    }}>
                    <BaseText style={{fontSize: 10}}>
                      {t('On Watchlist')}
                    </BaseText>
                  </View>
                ) : (
                  <AngleRight />
                )}
              </TouchableOpacity>
            );
          }}
        />
      </View>
    </View>
  );
}
