import React, {useLayoutEffect, useState} from 'react';
import {RefreshControl, ScrollView} from 'react-native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useTheme} from '../../../../../contexts';
import {useTranslation} from 'react-i18next';
import {BillGroupParamList, BillScreens} from '../BillGroup';
import {Bills} from '../../components/Bills';
import {SlateDark, White} from '../../../../../styles/colors';
import {ShopEffects} from '../../../../../store/shop';
import {useAppDispatch, useAppSelector} from '../../../../../utils/hooks';
import {sleep} from '../../../../../utils/helper-methods';
import {withErrorFallback} from '../../../../../navigation/tabs/TabScreenErrorFallback';
import TabContainer from '../../../../../navigation/tabs/TabContainer';
import {HeaderContainer} from '../../../../tabs/home/components/Styled';
import {HeaderTitle} from '../../../../../components/styled/Text';

const BillsHome = ({
  navigation,
}: NativeStackScreenProps<BillGroupParamList, BillScreens.BILLS_HOME>) => {
  const theme = useTheme();
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const appNetwork = useAppSelector(({APP}) => APP.network);
  const user = useAppSelector(
    ({APP, BITPAY_ID}) => BITPAY_ID.user[APP.network],
  );
  const isBillPayEnabled = useAppSelector(({SHOP}) => SHOP.isBillPayEnabled);
  const accounts = useAppSelector(({SHOP}) => SHOP.billPayAccounts[appNetwork]);
  const [refreshing, setRefreshing] = useState(false);

  const shouldShowPaymentList = !!(
    user &&
    !isBillPayEnabled &&
    accounts.length > 0
  );
  const title = shouldShowPaymentList ? t('All Payments') : t('Pay Bills');

  // BillsHome is the root of the Bills tab (BillStack) and is also pushed on
  // the root stack (BillGroup). Pushed, its native header already covers the
  // top safe area, so the title goes in that header instead of adding the
  // tab's own inset and title below it.
  const isTabRoot = !!navigation.getParent();

  useLayoutEffect(() => {
    if (!isTabRoot) {
      navigation.setOptions({headerTitle: title});
    }
  }, [isTabRoot, navigation, title]);

  const content = (
    <ScrollView
      refreshControl={
        user ? (
          <RefreshControl
            tintColor={theme.dark ? White : SlateDark}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([
                dispatch(ShopEffects.startGetBillPayAccounts()).catch(_ => {}),
                sleep(600),
              ]);
              setRefreshing(false);
            }}
          />
        ) : undefined
      }>
      <Bills />
    </ScrollView>
  );

  if (!isTabRoot) {
    return content;
  }

  return (
    <TabContainer>
      <HeaderContainer>
        <HeaderTitle>{title}</HeaderTitle>
      </HeaderContainer>
      {content}
    </TabContainer>
  );
};

export default withErrorFallback(BillsHome);
