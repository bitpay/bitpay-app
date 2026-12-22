import {Platform} from 'react-native';
import type {NativeStackNavigationOptions} from '@react-navigation/native-stack';

type SearchBarOptions = NonNullable<
  NativeStackNavigationOptions['headerSearchBarOptions']
>;

/**
 * From iOS 26 the system search bar of the native header can sit at the
 * bottom of the screen in Liquid Glass (placement `integrated`), like the
 * system Mail and Contacts apps. Older iOS versions and Android keep the
 * search box inside the screen, under the app's JS header.
 */
export const hasNativeSearchBar = (): boolean =>
  Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;

/**
 * Header options for a screen that uses the system search bar. They replace
 * the app's JS header with the native one: it is transparent, the list scrolls
 * under it, and the back button is the native glass chevron. The list needs
 * `contentInsetAdjustmentBehavior="automatic"`.
 */
export const nativeSearchHeaderOptions: NativeStackNavigationOptions = {
  header: undefined,
  headerTransparent: true,
  headerStyle: undefined,
  headerBackVisible: true,
  headerBackButtonDisplayMode: 'minimal',
};

/** Options for the system search bar, floating at the bottom of the screen. */
export const createNativeSearchBarOptions = ({
  onSearch,
  ...options
}: Pick<SearchBarOptions, 'placeholder' | 'textColor' | 'ref'> & {
  onSearch: (text: string) => void;
}): SearchBarOptions => ({
  placement: 'integrated',
  autoCapitalize: 'none',
  hideWhenScrolling: false,
  onChangeText: e => onSearch(e.nativeEvent.text),
  onCancelButtonPress: () => onSearch(''),
  ...options,
});
