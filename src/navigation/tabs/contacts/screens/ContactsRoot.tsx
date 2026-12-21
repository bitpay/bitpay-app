import React, {useState, useCallback, useLayoutEffect, useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {useTheme} from '../../../../contexts';
import {FlatList, Pressable, StyleSheet, View} from 'react-native';
import {SafeAreaView} from '../../../../components/safe-area/SafeAreaView';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {useSelector} from 'react-redux';
import {
  StackActions,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/core';
import {
  NativeStackNavigationOptions,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import AddContactIcon from '../../../../../assets/img/addcontact-icon.svg';
import AddContactIconWhite from '../../../../../assets/img/addcontact-icon-white.svg';
import {
  ActiveOpacity,
  HeaderRightContainer,
} from '../../../../components/styled/Containers';
import {H4, HeaderTitle} from '../../../../components/styled/Text';
import {LightBlack, NeutralSlate} from '../../../../styles/colors';
import BoxInput from '../../../../components/form/BoxInput';
import {RootState} from '../../../../store';
import ContactRow, {
  ContactRowProps,
} from '../../../../components/list/ContactRow';
import {ContactsScreens, ContactsGroupParamList} from '../ContactsGroup';
import {hasNativeSearchBar} from '../utils/nativeSearchBar';

const horizontalPadding = 20;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchContainer: {
    paddingHorizontal: horizontalPadding,
    paddingTop: 8,
    paddingBottom: 12,
  },
  listContent: {
    paddingHorizontal: horizontalPadding,
    paddingBottom: 40,
  },
  noResultsContainer: {
    alignItems: 'center',
    paddingTop: 40,
  },
  noResultsHeader: {
    fontSize: 17,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeAddButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const AddContactButton: React.FC<{
  onPress: () => void;
  nativeHeader: boolean;
}> = ({onPress, nativeHeader}) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const Icon = theme.dark ? AddContactIconWhite : AddContactIcon;

  // The native iOS 26 header already wraps bar items in a Liquid Glass
  // capsule, so the button there is the bare icon. Gesture handler touchables
  // do not get touches inside native header items, hence Pressable.
  if (nativeHeader) {
    return (
      <Pressable
        testID="contacts-add-contact-button"
        accessibilityRole="button"
        accessibilityLabel={t('Add Contact')}
        hitSlop={8}
        onPress={onPress}
        style={({pressed}) => [
          styles.nativeAddButton,
          {opacity: pressed ? ActiveOpacity : 1},
        ]}>
        <Icon width={18} height={18} />
      </Pressable>
    );
  }

  return (
    <HeaderRightContainer>
      <TouchableOpacity
        activeOpacity={ActiveOpacity}
        testID="contacts-add-contact-button"
        accessibilityRole="button"
        accessibilityLabel={t('Add Contact')}
        onPress={onPress}>
        <View
          style={[
            styles.addButton,
            {backgroundColor: theme.dark ? LightBlack : NeutralSlate},
          ]}>
          <Icon width={16} height={16} />
        </View>
      </TouchableOpacity>
    </HeaderRightContainer>
  );
};

const ContactsRoot = ({}: NativeStackScreenProps<
  ContactsGroupParamList,
  ContactsScreens.ROOT
>) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const contacts = useSelector(({CONTACT}: RootState) => CONTACT.list);
  const navigation = useNavigation();
  const [searchVal, setSearchVal] = useState('');
  const nativeSearchBar = hasNativeSearchBar();

  const contactList = contacts as Array<ContactRowProps>;

  const goToCreateContact = useCallback(() => {
    navigation.navigate('ContactsAdd');
  }, [navigation]);

  useLayoutEffect(() => {
    const headerSearchBarOptions: NativeStackNavigationOptions['headerSearchBarOptions'] =
      nativeSearchBar
        ? {
            placement: 'integrated',
            placeholder: t('Search Contacts'),
            autoCapitalize: 'none',
            hideWhenScrolling: false,
            textColor: theme.colors.text,
            onChangeText: e => setSearchVal(e.nativeEvent.text),
            onCancelButtonPress: () => setSearchVal(''),
          }
        : undefined;

    navigation.setOptions({
      // Plain title for the native header (accessibility, back menu); the
      // visible title is headerTitle.
      title: t('My Contacts'),
      headerTitle: () => {
        return contacts.length ? (
          <HeaderTitle>{t('My Contacts')}</HeaderTitle>
        ) : null;
      },
      headerRight: () => (
        <AddContactButton
          onPress={goToCreateContact}
          nativeHeader={nativeSearchBar}
        />
      ),
      headerSearchBarOptions,
    });
  }, [
    navigation,
    contacts,
    t,
    goToCreateContact,
    nativeSearchBar,
    theme.colors.text,
  ]);

  const filteredContacts = useMemo(() => {
    const query = searchVal.trim().toLowerCase();
    if (!query) {
      return contactList;
    }
    return contactList.filter(contact =>
      contact.name.toLowerCase().includes(query),
    );
  }, [contactList, searchVal]);

  const keyExtractor = (item: ContactRowProps, index: number) => {
    return item.address + item.coin + item.network + index;
  };

  const renderItem = useCallback(
    ({item}: {item: ContactRowProps}) => (
      <ContactRow
        contact={item}
        onPress={() => {
          navigation.navigate('ContactsDetails', {contact: item});
        }}
      />
    ),
    [navigation],
  );

  useFocusEffect(
    useCallback(() => {
      if (!contactList.length) {
        navigation.canGoBack()
          ? navigation.goBack()
          : navigation.dispatch(StackActions.replace(ContactsScreens.ADD));
      }
    }, [contactList.length, navigation]),
  );

  if (!contactList.length) {
    return null;
  }

  const list = (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.listContent}
      data={filteredContacts}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      // The native header is transparent: let UIKit inset the list under the
      // glass header and above the search bar at the bottom.
      contentInsetAdjustmentBehavior={nativeSearchBar ? 'automatic' : 'never'}
      ListEmptyComponent={
        <View style={styles.noResultsContainer}>
          <H4 style={styles.noResultsHeader}>{t('No Results')}</H4>
        </View>
      }
    />
  );

  if (nativeSearchBar) {
    return list;
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.searchContainer}>
        <BoxInput
          testID="contacts-search-input"
          placeholder={t('Search Contacts')}
          onChangeText={setSearchVal}
          value={searchVal}
          type="search"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {list}
    </SafeAreaView>
  );
};

export default ContactsRoot;
