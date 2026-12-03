import React from 'react';
import {Platform} from 'react-native';
import {useTranslation} from 'react-i18next';
import {createNativeBottomTabNavigator} from '@react-navigation/bottom-tabs/unstable';
import {markOnce as perfMarkOnce} from '../../perf/PerfMonitor';
import {ThemeRelay, useTheme} from '../../contexts';
import FocusGatedReduxScreen from '../../components/focus-gated-redux-screen/FocusGatedReduxScreen';
import {
  TransactMenuSheet,
  useTransactMenu,
} from '../../components/modal/transact-menu/TransactMenu';
import {fontFamily} from '../../components/styled/Text';
import {Action, CautionBright, LinkBlue} from '../../styles/colors';
import {useAppDispatch, useAppSelector} from '../../utils/hooks';
import {Analytics} from '../../store/analytics/analytics.effects';
import HomeRoot from './home/HomeRoot';
import ShopRoot from './shop/ShopStack';
import BillStack from './shop/bill/BillStack';
import SettingsStack from './settings/SettingsStack';
import {NativeTabBarInsetsProvider} from './nativeTabBarInsets';
import {TabsScreens, TabsStackParamList} from './TabsStackRoutes';

const IOS_MAJOR =
  Platform.OS === 'ios' ? parseInt(String(Platform.Version), 10) : 0;

// iOS 27+ detaches the prominent tab onto its own glass button, which stays
// visible when the bar minimizes. Earlier versions ignore the role.
const PROMINENT_TRANSACT = true;

// Minimizing hides every item but the prominent one, so only allow it where
// Transact stays reachable. Below iOS 26 the option is unsupported.
const TAB_BAR_MINIMIZE_BEHAVIOR =
  IOS_MAJOR >= 27 ? 'onScrollDown' : IOS_MAJOR >= 26 ? 'none' : undefined;

// Template images: UIKit tints them, so one asset per tab covers both states.
const ICONS = {
  home: require('../../../assets/img/tab-icons/native/home.png'),
  shop: require('../../../assets/img/tab-icons/native/shop.png'),
  transact: require('../../../assets/img/tab-icons/native/transact.png'),
  bills: require('../../../assets/img/tab-icons/native/bills.png'),
  settings: require('../../../assets/img/tab-icons/native/settings.png'),
};

const NativeTab = createNativeBottomTabNavigator<TabsStackParamList>();

// The screen never renders: its tab only opens the transact sheet.
const TransactionButton = () => null;

// No freezeOnBlur in the native navigator. Gating Redux keeps hidden tabs from
// re-rendering on store updates without hiding their native views (a
// react-freeze here would blank the tab UIKit switches to before JS unfreezes).
const nativeTabScreenLayout = ({children}: {children: React.ReactElement}) => (
  <FocusGatedReduxScreen renderWhenUnfocused>
    <ThemeRelay>
      <NativeTabBarInsetsProvider>{children}</NativeTabBarInsetsProvider>
    </ThemeRelay>
  </FocusGatedReduxScreen>
);

const NativeTabsStack = () => {
  perfMarkOnce('bp_tabs_render');
  const {t} = useTranslation();
  const theme = useTheme();
  const dispatch = useAppDispatch();
  const hasViewedBillsTab = useAppSelector(({APP}) => APP.hasViewedBillsTab);
  const transactMenu = useTransactMenu();

  return (
    <>
      <NativeTab.Navigator
        initialRouteName={TabsScreens.HOME}
        screenLayout={nativeTabScreenLayout}
        screenOptions={{
          headerShown: false,
          lazy: true,
          // Each tab root pads its own ScrollView; never let rnscreens flip
          // Home's contentInsetAdjustmentBehavior="never".
          overrideScrollViewContentInsetAdjustmentBehavior: false,
          tabBarActiveTintColor: theme.dark ? LinkBlue : Action,
          tabBarLabelStyle: {fontFamily, fontWeight: '500', fontSize: 10},
          tabBarBadgeStyle: {backgroundColor: CautionBright},
          tabBarMinimizeBehavior: TAB_BAR_MINIMIZE_BEHAVIOR,
          // Pre-Liquid Glass bar: keep today's solid background.
          tabBarStyle:
            IOS_MAJOR < 26
              ? {
                  backgroundColor: theme.colors.background,
                  shadowColor: theme.colors.border,
                }
              : undefined,
        }}>
        <NativeTab.Screen
          name={TabsScreens.HOME}
          component={HomeRoot}
          options={{
            tabBarLabel: t('Home'),
            tabBarIcon: {type: 'image', source: ICONS.home},
            tabBarButtonTestID: 'tab-home',
          }}
        />
        <NativeTab.Screen
          name={TabsScreens.SHOP}
          component={ShopRoot}
          options={{
            tabBarLabel: t('Shop'),
            tabBarIcon: {type: 'image', source: ICONS.shop},
            tabBarButtonTestID: 'tab-shop',
          }}
          listeners={{
            tabPress: () =>
              dispatch(Analytics.track('Shop - Clicked Shop Tab')),
          }}
        />
        <NativeTab.Screen
          name={TabsScreens.TRANSACT_BUTTON}
          component={TransactionButton}
          options={{
            tabBarLabel: t('Transact'),
            tabBarIcon: {type: 'image', source: ICONS.transact},
            tabBarButtonTestID: 'transact-menu-button',
            tabBarRole: PROMINENT_TRANSACT ? 'prominent' : undefined,
            // Tapping it emits tabPress without selecting the tab.
            tabBarSelectionEnabled: false,
          }}
          listeners={{tabPress: transactMenu.showModal}}
        />
        <NativeTab.Screen
          name={TabsScreens.BILLS}
          component={BillStack}
          options={{
            tabBarLabel: t('Bills'),
            tabBarIcon: {type: 'image', source: ICONS.bills},
            tabBarButtonTestID: 'tab-bills',
            // UIKit has no dot badge and drops an empty one; a blank badge is
            // the closest match to the JS bar's dot.
            tabBarBadge: hasViewedBillsTab ? undefined : ' ',
          }}
          listeners={{
            tabPress: () =>
              dispatch(Analytics.track('Bill Pay - Clicked Bill Pay')),
          }}
        />
        <NativeTab.Screen
          name={TabsScreens.SETTINGS}
          component={SettingsStack}
          options={{
            tabBarLabel: t('Settings'),
            tabBarIcon: {type: 'image', source: ICONS.settings},
            tabBarButtonTestID: 'tab-settings',
          }}
        />
      </NativeTab.Navigator>
      {/* Portalled above the native tab bar by the root BottomSheetModalProvider. */}
      <TransactMenuSheet menu={transactMenu} />
    </>
  );
};

export default NativeTabsStack;
