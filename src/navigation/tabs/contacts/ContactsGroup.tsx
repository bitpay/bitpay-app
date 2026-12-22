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
import {
  hasNativeSearchBar,
  nativeSearchHeaderOptions,
} from '../../utils/nativeSearchBar';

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
