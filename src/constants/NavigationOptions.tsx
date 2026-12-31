import React from 'react';
import {NativeStackNavigationOptions} from '@react-navigation/native-stack';
import Back from '../components/back/Back';
import {WIDTH} from '../components/styled/Containers';
import {IS_DESKTOP} from './index';
import {StackNavigationOptions} from '@react-navigation/stack';

export const baseNavigatorOptions: NativeStackNavigationOptions = {
  headerTitle: '',
  headerBackTitleVisible: false,
  headerTitleAlign: 'center',
  headerShown: true,
  headerTransparent: false,
  headerShadowVisible: false,
  headerBackButtonMenuEnabled: false,
  headerBackVisible: false,
  // Sliding between screens is a phone pattern; switch instantly on desktop.
  animation: IS_DESKTOP ? 'none' : 'default',
  fullScreenGestureEnabled: false,
  freezeOnBlur: true,
};

export const oldBaseNavigatorOptions: StackNavigationOptions = {
  headerBackImage: () => <Back opacity={1} stackNavigation={true} />,
  headerTitle: '',
  headerBackTitleVisible: false,
  headerTitleAlign: 'center',
  headerStyle: {
    backgroundColor: 'transparent',
  },
  headerShadowVisible: false,
  headerTitleStyle: {maxWidth: WIDTH - 150},
};
