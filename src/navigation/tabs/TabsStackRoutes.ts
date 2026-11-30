import type {NavigatorScreenParams} from '@react-navigation/native';
import type {ShopStackParamList} from './shop/ShopStack';

// Shared by the JS tab bar (Android, iPad) and the native tab bar (iPhone), so
// neither navigator module has to import the other.
export enum TabsScreens {
  HOME = 'Home',
  SHOP = 'Shop',
  TRANSACT_BUTTON = 'TransactButton',
  BILLS = 'Bills',
  SETTINGS = 'Settings',
  CAMERA = 'Camera',
}

export type TabsStackParamList = {
  Home:
    | {
        currencyAbbreviation?: string;
      }
    | undefined;
  Shop: NavigatorScreenParams<ShopStackParamList> | undefined;
  TransactButton: undefined;
  Bills: undefined;
  Settings: undefined;
  Camera: undefined;
};
