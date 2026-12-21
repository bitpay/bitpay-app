import {Platform} from 'react-native';

/**
 * From iOS 26 the system search bar of the native header can sit at the
 * bottom of the screen in Liquid Glass (placement `integrated`), like the
 * system Mail and Contacts apps. Older iOS versions and Android keep the
 * search box inside the screen, under the app's JS header.
 */
export const hasNativeSearchBar = (): boolean =>
  Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;
