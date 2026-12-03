import React, {
  createContext,
  RefObject,
  useContext,
  useEffect,
  useState,
} from 'react';
import {Platform, ScrollView} from 'react-native';
import {SafeAreaListener} from 'react-native-safe-area-context';
import {ScrollViewMarker} from 'react-native-screens/experimental';
import {
  EventArg,
  NavigationContext,
  NavigationProp,
  NavigationRouteContext,
  ParamListBase,
} from '@react-navigation/native';

type TabBarInsets = {top: number; bottom: number};

const NO_INSETS: TabBarInsets = {top: 0, bottom: 0};

const NativeTabBarInsetsContext = createContext<TabBarInsets>(NO_INSETS);

// True only inside a screen of the native (iPhone) tab bar.
const InNativeTabsContext = createContext(false);

// Safe-area insets of the native tab screen, which include the floating
// tab bar. The root SafeAreaProvider only knows the window insets, and
// useBottomTabBarHeight throws under the native navigator. Outside the native
// tab bar (Android, iPad) this is always 0.
export const useNativeTabBarInsets = () =>
  useContext(NativeTabBarInsetsContext);

export const NativeTabBarInsetsProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [insets, setInsets] = useState<TabBarInsets>(NO_INSETS);

  return (
    <SafeAreaListener
      onChange={({insets: next}) =>
        setInsets(prev =>
          prev.top === next.top && prev.bottom === next.bottom
            ? prev
            : {top: next.top, bottom: next.bottom},
        )
      }>
      <InNativeTabsContext.Provider value={true}>
        <NativeTabBarInsetsContext.Provider value={insets}>
          {children}
        </NativeTabBarInsetsContext.Provider>
      </InNativeTabsContext.Provider>
    </SafeAreaListener>
  );
};

// Registers the wrapped ScrollView (its only, direct child) as the native
// tab's content scroll view, so UIKit can minimize the tab bar on scroll.
// Every tab root renders its header first, so UIKit can't find it alone.
// Renders the ScrollView as is outside the native tab bar (Android, iPad).
export const NativeTabsScrollViewMarker = ({
  children,
}: {
  children: React.ReactElement;
}) => {
  const inNativeTabs = useContext(InNativeTabsContext);
  if (!inNativeTabs) {
    return children;
  }
  return (
    // The JS headers sit above the ScrollView, so keep the top edge plain.
    <ScrollViewMarker style={{flex: 1}} scrollEdgeEffects={{top: 'hidden'}}>
      {children}
    </ScrollViewMarker>
  );
};

const MissingContext = createContext<undefined>(undefined);

type TabPressEvent = EventArg<
  'tabPress',
  false,
  {origin?: string; behavior?: {scrollToTop?: boolean}} | undefined
>;

// useScrollToTop ignores presses that come from the native tab bar and leaves
// them to UIKit, which only finds a ScrollView on the first-child path. Every
// tab root renders its header first, so do it here for native presses only.
export const useNativeTabsScrollToTop = (ref: RefObject<ScrollView | null>) => {
  // Read the contexts directly: unlike useNavigation, they don't throw when a
  // screen is rendered outside a navigator. Unit tests that partially mock
  // @react-navigation/native may not export them at all.
  const navigation = useContext(NavigationContext ?? MissingContext) as
    | NavigationProp<ParamListBase>
    | undefined;
  const routeKey = useContext(NavigationRouteContext ?? MissingContext)?.key;

  useEffect(() => {
    if (Platform.OS !== 'ios' || !navigation) {
      return;
    }
    let tabNavigation: NavigationProp<ParamListBase> | undefined = navigation;
    while (tabNavigation && tabNavigation.getState()?.type !== 'tab') {
      tabNavigation = tabNavigation.getParent();
    }
    if (!tabNavigation) {
      return;
    }
    const isTabRoot =
      tabNavigation === navigation ||
      navigation.getState()?.routes[0]?.key === routeKey;

    return tabNavigation.addListener(
      // @ts-expect-error tabPress only exists on tab navigators
      'tabPress',
      (e: TabPressEvent) => {
        if (e.data?.origin !== 'native' || !e.data?.behavior?.scrollToTop) {
          return;
        }
        if (!isTabRoot || !navigation.isFocused()) {
          return;
        }
        requestAnimationFrame(() =>
          ref.current?.scrollTo({y: 0, animated: true}),
        );
      },
    );
  }, [navigation, ref, routeKey]);
};
