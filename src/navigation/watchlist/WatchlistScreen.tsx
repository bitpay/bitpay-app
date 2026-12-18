import {selectWatchlistItems} from '../../store/watchlist/watchlist.groups';
import React, {useCallback, useLayoutEffect, useState, useRef} from 'react';
import {View, FlatList} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import ReorderableList from 'react-native-reorderable-list';
import {useTranslation} from 'react-i18next';
import {useTheme} from '../../contexts';
import {useAppDispatch, useAppSelector} from '../../utils/hooks';
import {useStackScreenOptions} from '../utils/headerHelpers';
import {HeaderTitle, H5} from '../../components/styled/Text';
import Button from '../../components/button/Button';
import AddSvg from '../tabs/home/components/AddSvg';
import CustomizeSvg from '../tabs/home/components/CustomizeSvg';
import {TouchableOpacity} from '../../components/base/TouchableOpacity';
import Ghost from '../../../assets/img/ghost-straight-face.svg';
import {syncPriceAlerts} from '../../store/watchlist/watchlist.effects';
import {useWatchlistRows} from './useWatchlistRows';
import {WatchlistNotificationsBanner} from './WatchlistNotifications';
import {
  canAddWatchlistCoin,
  consumeWatchlistAddition,
  openPriceAlert,
  reorderFromUi,
} from './watchlistUi.effects';
import {EditableWatchlistRow, WatchlistRow} from './WatchlistRow';

export const WatchlistEmpty = () => {
  const {t} = useTranslation();
  return (
    <View style={{alignItems: 'center', marginTop: 50, gap: 20}}>
      <H5>{t("It's a ghost town in here")}</H5>
      <Ghost />
    </View>
  );
};
export default function WatchlistScreen() {
  const {t} = useTranslation();
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const dispatch = useAppDispatch();
  const options = useStackScreenOptions(theme);
  const [edit, setEdit] = useState(false);
  const items = useAppSelector(selectWatchlistItems);
  const rows = useWatchlistRows();
  const listRef = useRef<FlatList>(null);
  const [highlighted, setHighlighted] = useState<string>();
  useFocusEffect(
    useCallback(() => {
      void dispatch(syncPriceAlerts());
      const added = dispatch(consumeWatchlistAddition());
      if (!added) return;
      setHighlighted(added.id);
      const scroll = setTimeout(
        () => listRef.current?.scrollToEnd({animated: true}),
        100,
      );
      // Wait for the native picker to dismiss before presenting another sheet.
      const prompt = setTimeout(
        () => dispatch(openPriceAlert(added, 'Watchlist', true)),
        700,
      );
      const clear = setTimeout(() => setHighlighted(undefined), 1500);
      return () => {
        clearTimeout(scroll);
        clearTimeout(prompt);
        clearTimeout(clear);
        setHighlighted(undefined);
      };
    }, [dispatch]),
  );
  useLayoutEffect(() => {
    navigation.setOptions({
      ...options,
      headerTitle: () => <HeaderTitle>{t('Watchlist')}</HeaderTitle>,
      headerRight: () =>
        edit ? (
          <Button buttonType="pill" onPress={() => setEdit(false)}>
            {t('Done')}
          </Button>
        ) : (
          <View style={{flexDirection: 'row', gap: 4}}>
            <TouchableOpacity
              style={{width: 44, height: 44}}
              accessibilityRole="button"
              accessibilityLabel={t('Add crypto')}
              onPress={() => {
                if (dispatch(canAddWatchlistCoin())) {
                  navigation.navigate('WatchlistSelectCrypto');
                }
              }}>
              <AddSvg width={40} height={40} />
            </TouchableOpacity>
            {items.length ? (
              <TouchableOpacity
                style={{width: 44, height: 44}}
                accessibilityRole="button"
                accessibilityLabel={t('Edit watchlist')}
                onPress={() => setEdit(true)}>
                <CustomizeSvg width={40} height={40} />
              </TouchableOpacity>
            ) : null}
          </View>
        ),
    });
  }, [dispatch, edit, items.length, navigation, options, t]);
  const renderItem = ({
    item,
    index,
  }: {
    item: (typeof items)[number];
    index: number;
  }) =>
    edit ? (
      <EditableWatchlistRow coin={item} row={rows[index]} />
    ) : (
      <WatchlistRow
        coin={item}
        row={rows[index]}
        highlighted={highlighted === item.id}
      />
    );
  return (
    <View style={{flex: 1, backgroundColor: theme.colors.background}}>
      {edit ? (
        <ReorderableList
          data={items}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          onReorder={({from, to}) =>
            dispatch(reorderFromUi(items[from].id, to))
          }
          contentContainerStyle={{paddingTop: 6, paddingBottom: 40}}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={items}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          contentContainerStyle={{paddingTop: 6, paddingBottom: 40}}
          ListHeaderComponent={WatchlistNotificationsBanner}
          ListEmptyComponent={WatchlistEmpty}
        />
      )}
    </View>
  );
}
