import React from 'react';
import {t as i18nextT} from 'i18next';
const t = i18nextT as (key: string) => string;
import {Theme} from '@react-navigation/native';
import {HeaderTitle} from '../../../components/styled/Text';
import ContactsRoot from './screens/ContactsRoot';
import ContactsDetails from './screens/ContactsDetails';
import ContactsAdd from './screens/ContactsAdd';
import {ContactRowProps} from '../../../components/list/ContactRow';
import {Root} from '../../../Root';
import {useStackScreenOptions} from '../../utils/headerHelpers';
import {NativeStackNavigationOptions} from '@react-navigation/native-stack';
import {hasNativeSearchBar} from './utils/nativeSearchBar';

interface ContactsProps {
  Contacts: typeof Root;
  theme: Theme;
}

export type ContactsGroupParamList = {
  ContactsRoot: undefined;
  ContactsDetails: {contact: ContactRowProps};
  ContactsAdd:
    | {
        contact?: Partial<ContactRowProps>;
        context?: string;
      }
    | undefined;
};

export enum ContactsScreens {
  ROOT = 'ContactsRoot',
  DETAILS = 'ContactsDetails',
  ADD = 'ContactsAdd',
}

// iOS 26+: the contacts list uses the native header, so the system search bar
// can float at the bottom in Liquid Glass. The header is transparent and the
// list scrolls under it; the back button is the native glass chevron.
const nativeSearchHeaderOptions: NativeStackNavigationOptions = {
  header: undefined,
  headerTransparent: true,
  headerStyle: undefined,
  headerBackVisible: true,
  headerBackButtonDisplayMode: 'minimal',
};

const ContactsGroup = ({Contacts, theme}: ContactsProps) => {
  const commonOptions = useStackScreenOptions(theme);
  return (
    <Contacts.Group screenOptions={commonOptions}>
      <Contacts.Screen
        name={ContactsScreens.ROOT}
        component={ContactsRoot}
        options={hasNativeSearchBar() ? nativeSearchHeaderOptions : undefined}
      />
      <Contacts.Screen
        name={ContactsScreens.DETAILS}
        component={ContactsDetails}
        options={{
          headerTitle: () => <HeaderTitle>{t('Details')}</HeaderTitle>,
        }}
      />
      <Contacts.Screen name={ContactsScreens.ADD} component={ContactsAdd} />
    </Contacts.Group>
  );
};

export default ContactsGroup;
