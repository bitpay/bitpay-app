import React, {useLayoutEffect, useState} from 'react';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useTranslation} from 'react-i18next';
import {BillScreens, BillGroupParamList} from '../BillGroup';
import {H5, Paragraph} from '../../../../../components/styled/Text';
import {useTheme} from '../../../../../contexts';
import Button from '../../../../../components/button/Button';
import {ScrollView, StyleSheet, View} from 'react-native';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {
  LightBlack,
  LuckySevens,
  Slate30,
  SlateDark,
} from '../../../../../styles/colors';
import {
  BillOption,
  ScreenContainer,
  SectionContainer,
  SectionHeader,
} from '../../components/styled/ShopTabComponents';
import {formatFiatAmount, sleep} from '../../../../../utils/helper-methods';
import moment from 'moment';
import {useAppDispatch} from '../../../../../utils/hooks';
import Checkbox from '../../../../../components/checkbox/Checkbox';
import {
  ActiveOpacity,
  HeaderRightContainer,
} from '../../../../../components/styled/Containers';
import FooterButtonContainer from '../../../../../components/footer/FooterButtonContainer';
import {SectionHeaderContainer} from '../../components/styled/ShopTabComponents';
import Settings from '../../../../../components/settings/Settings';
import OptionsSheet, {Option} from '../../../../wallet/components/OptionsSheet';
import {BillPayAccount} from '../../../../../store/shop/shop.models';
import {AppActions} from '../../../../../store/app';
import {CustomErrorMessage} from '../../../../wallet/components/ErrorMessages';
import {BillAccountPill} from '../components/BillAccountPill';
import {Analytics} from '../../../../../store/analytics/analytics.effects';
import {getBillAccountEventParams} from '../utils';
import {ShopEffects} from '../../../../../store/shop';
import {useOngoingProcess} from '../../../../../contexts';
import {openExternalUrl} from '../../../../../store/app/app.effects';

const styles = StyleSheet.create({
  billPayOption: {
    flexDirection: 'row',
    paddingVertical: 20,
    paddingHorizontal: 0,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  billPayOptionAmount: {
    fontSize: 16,
    fontWeight: '600',
  },
  checkboxContainer: {
    marginRight: 20,
  },
  lineItemLabelContainer: {
    flexGrow: 1,
  },
  lineItemSublabel: {
    fontSize: 14,
  },
  amountSublabel: {
    paddingVertical: 7,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderRadius: 35,
  },
  amountSublabelText: {
    fontSize: 14,
  },
});

const BillPayOption = ({
  hasBorderTop,
  style,
  ...rest
}: {hasBorderTop?: boolean} & React.ComponentProps<typeof View>) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.billPayOption,
        hasBorderTop ? {borderTopWidth: 1} : null,
        {borderColor: theme.dark ? LightBlack : Slate30},
        style,
      ]}
      {...rest}
    />
  );
};

const BillPayOptionAmount = ({
  style,
  ...rest
}: React.ComponentProps<typeof Paragraph>) => (
  <Paragraph style={[styles.billPayOptionAmount, style]} {...rest} />
);

const CheckboxContainer = ({
  style,
  ...rest
}: React.ComponentProps<typeof View>) => (
  <View style={[styles.checkboxContainer, style]} {...rest} />
);

const LineItemLabelContainer = ({
  style,
  ...rest
}: React.ComponentProps<typeof View>) => (
  <View style={[styles.lineItemLabelContainer, style]} {...rest} />
);

const LineItemSublabel = ({
  style,
  ...rest
}: React.ComponentProps<typeof Paragraph>) => {
  const theme = useTheme();
  return (
    <Paragraph
      style={[
        styles.lineItemSublabel,
        {color: theme.dark ? LuckySevens : SlateDark},
        style,
      ]}
      {...rest}
    />
  );
};

const AmountSublabel = ({
  style,
  ...rest
}: React.ComponentProps<typeof View>) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.amountSublabel,
        {borderColor: theme.dark ? LightBlack : Slate30},
        style,
      ]}
      {...rest}
    />
  );
};

const AmountSublabelText = ({
  style,
  ...rest
}: React.ComponentProps<typeof Paragraph>) => (
  <Paragraph style={[styles.amountSublabelText, style]} {...rest} />
);

const getCustomAmountSublabel = (
  account: BillPayAccount,
  t: (key: string) => string,
) => {
  return () => (
    <AmountSublabel>
      <AmountSublabelText>
        {t('Current Balance:')}{' '}
        <AmountSublabelText style={{fontWeight: '500'}}>
          {formatFiatAmount(account[account.type].balance, 'USD', {
            customPrecision: 'minimal',
          })}
        </AmountSublabelText>
      </AmountSublabelText>
    </AmountSublabel>
  );
};

const PayBill = ({
  navigation,
  route,
}: NativeStackScreenProps<BillGroupParamList, BillScreens.PAY_BILL>) => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const {showOngoingProcess, hideOngoingProcess} = useOngoingProcess();
  const {account} = route.params;
  const [isOptionsSheetVisible, setIsOptionsSheetVisible] = useState(false);
  const [removingBill, setRemovingBill] = useState(false);

  const initialSelectedAmount = account[account.type].nextPaymentMinimumAmount
    ? 'nextPaymentMinimumAmount'
    : account[account.type].lastStatementBalance
      ? 'lastStatementBalance'
      : account[account.type].lastStatementBalance
        ? 'balance'
        : 'other';
  const [selectedAmount, setSelectedAmount] = useState(initialSelectedAmount);

  const baseEventParams = getBillAccountEventParams(account);

  const removeBill = async () => {
    setRemovingBill(true);
    showOngoingProcess('REMOVING_BILL');
    await dispatch(ShopEffects.startHideBillPayAccount(account.id));
    await dispatch(ShopEffects.startGetBillPayAccounts());
    hideOngoingProcess();
    navigation.pop();
    dispatch(Analytics.track('Bill Pay - Removed Bill', baseEventParams));
  };

  const sheetOptions: Array<Option> = [
    {
      onPress: () => {
        navigation.navigate(BillScreens.PAYMENTS, {
          account,
        });
        dispatch(
          Analytics.track(
            'Bill Pay - Viewed Bill Payment History',
            baseEventParams,
          ),
        );
      },
      optionElement: () => {
        return (
          <BillOption isLast={false}>
            <H5>{t('View Payment History')}</H5>
          </BillOption>
        );
      },
    },
    {
      onPress: async () => {
        removeBill().catch(async err => {
          hideOngoingProcess();
          await sleep(500);
          dispatch(
            AppActions.showBottomNotificationModal(
              CustomErrorMessage({
                title: t('Could not remove bill'),
                errMsg: err?.message || t('Please try again later.'),
              }),
            ),
          );
          setRemovingBill(false);
        });
      },
      optionElement: () => {
        return (
          <BillOption isLast={false}>
            <H5>{t('Remove Bill')}</H5>
          </BillOption>
        );
      },
    },
    {
      onPress: () => {
        dispatch(openExternalUrl('https://bitpay.com/request-help/wizard'));
        dispatch(
          Analytics.track('Bill Pay - Clicked Contact Support', {
            ...baseEventParams,
            context: 'Pay Bill',
          }),
        );
      },
      optionElement: () => {
        return (
          <BillOption isLast={true}>
            <H5>{t('Contact Support')}</H5>
          </BillOption>
        );
      },
    },
  ];

  const onAmountScreenSubmit = (amount: number) => {
    const minAmount = 1;
    if (amount < minAmount) {
      dispatch(
        AppActions.showBottomNotificationModal(
          CustomErrorMessage({
            title: t('Below Minimum Amount'),
            errMsg: t(
              'The payment amount must be at least {{amount}}. Please modify your amount.',
              {
                amount: formatFiatAmount(minAmount, 'USD', {
                  customPrecision: 'minimal',
                  currencyDisplay: 'symbol',
                }),
              },
            ),
          }),
        ),
      );
      return;
    }
    dispatch(
      Analytics.track('Bill Pay - Submitted Custom Bill Amount', {
        ...baseEventParams,
        amount,
      }),
    );
    goToConfirmScreen(amount);
  };

  const goToConfirmScreen = async (amount: number) => {
    navigation.navigate(BillScreens.BILL_CONFIRM, {
      billPayments: [
        {
          amount,
          amountType: selectedAmount,
          billPayAccount: account,
        },
      ],
    });
  };

  const headerTitle = () => {
    return <BillAccountPill account={account} />;
  };

  const goToAmountScreen = () => {
    navigation.navigate(BillScreens.BILL_AMOUNT, {
      headerTitle,
      fiatCurrencyAbbreviation: 'USD',
      customAmountSublabel: getCustomAmountSublabel(account, t),
      onAmountSelected: submittedAmount =>
        onAmountScreenSubmit(+submittedAmount),
    });
  };

  const selectPaymentOption = (option: string) => {
    setSelectedAmount(option);
    dispatch(
      Analytics.track('Bill Pay - Selected Amount Type', {
        ...baseEventParams,
        amountType: option,
      }),
    );
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle,
      headerRight: () => {
        return (
          <>
            <HeaderRightContainer>
              <Settings
                onPress={() => {
                  setIsOptionsSheetVisible(true);
                }}
              />
            </HeaderRightContainer>
          </>
        );
      },
    });
  });
  return (
    <ScreenContainer>
      <ScrollView>
        <SectionContainer style={{flexGrow: 1}}>
          <SectionHeaderContainer>
            <SectionHeader>{t('Select payment amount')}</SectionHeader>
          </SectionHeaderContainer>
          <View>
            {account[account.type].nextPaymentMinimumAmount ? (
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={() => selectPaymentOption('nextPaymentMinimumAmount')}>
                <BillPayOption hasBorderTop={true}>
                  <CheckboxContainer>
                    <Checkbox
                      checked={selectedAmount === 'nextPaymentMinimumAmount'}
                      radio={true}
                      onPress={() =>
                        selectPaymentOption('nextPaymentMinimumAmount')
                      }
                    />
                  </CheckboxContainer>
                  <LineItemLabelContainer>
                    <Paragraph>{t('Minimum Payment Due')}</Paragraph>
                    {account[account.type].paddedNextPaymentDueDate ? (
                      <LineItemSublabel>
                        {t('Due {{date}}', {
                          date: moment(
                            new Date(
                              account[account.type].paddedNextPaymentDueDate!,
                            ),
                          )
                            .utc()
                            .format('MMMM D, YYYY'),
                        })}
                      </LineItemSublabel>
                    ) : null}
                  </LineItemLabelContainer>
                  <BillPayOptionAmount>
                    {formatFiatAmount(
                      account[account.type].nextPaymentMinimumAmount,
                      'USD',
                      {
                        customPrecision: 'minimal',
                      },
                    )}
                  </BillPayOptionAmount>
                </BillPayOption>
              </TouchableOpacity>
            ) : null}
            {account[account.type].lastStatementBalance ? (
              <TouchableOpacity
                activeOpacity={ActiveOpacity}
                onPress={() => selectPaymentOption('lastStatementBalance')}>
                <BillPayOption>
                  <CheckboxContainer>
                    <Checkbox
                      checked={selectedAmount === 'lastStatementBalance'}
                      radio={true}
                      onPress={() =>
                        selectPaymentOption('lastStatementBalance')
                      }
                    />
                  </CheckboxContainer>
                  <LineItemLabelContainer>
                    <Paragraph>{t('Last Statement Balance')}</Paragraph>
                  </LineItemLabelContainer>
                  <BillPayOptionAmount>
                    {formatFiatAmount(
                      account[account.type].lastStatementBalance!,
                      'USD',
                      {
                        customPrecision: 'minimal',
                      },
                    )}
                  </BillPayOptionAmount>
                </BillPayOption>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              onPress={() => selectPaymentOption('balance')}>
              <BillPayOption>
                <CheckboxContainer>
                  <Checkbox
                    checked={selectedAmount === 'balance'}
                    radio={true}
                    onPress={() => selectPaymentOption('balance')}
                  />
                </CheckboxContainer>
                <LineItemLabelContainer>
                  <Paragraph>{t('Current Balance')}</Paragraph>
                </LineItemLabelContainer>
                <BillPayOptionAmount>
                  {formatFiatAmount(account[account.type].balance || 0, 'USD', {
                    customPrecision: 'minimal',
                  })}
                </BillPayOptionAmount>
              </BillPayOption>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={ActiveOpacity}
              onPress={() => selectPaymentOption('other')}>
              <BillPayOption>
                <CheckboxContainer>
                  <Checkbox
                    checked={selectedAmount === 'other'}
                    radio={true}
                    onPress={() => selectPaymentOption('other')}
                  />
                </CheckboxContainer>
                <LineItemLabelContainer>
                  <Paragraph>{t('Other Amount')}</Paragraph>
                </LineItemLabelContainer>
              </BillPayOption>
            </TouchableOpacity>
            <LineItemSublabel style={{textAlign: 'right', marginTop: 10}}>
              {account[account.type].lastSuccessfulSync
                ? t('Balance as of {{date}}', {
                    date: moment(
                      new Date(account[account.type].lastSuccessfulSync!),
                    ).format('l, h:mm a'),
                  })
                : t('Balance may be out of date')}
            </LineItemSublabel>
          </View>
        </SectionContainer>
      </ScrollView>
      <FooterButtonContainer>
        <Button
          disabled={removingBill}
          onPress={() => {
            selectedAmount === 'other'
              ? goToAmountScreen()
              : onAmountScreenSubmit(
                  account[account.type][selectedAmount] as number,
                );
            dispatch(
              Analytics.track('Bill Pay - Submitted Amount Type', {
                ...baseEventParams,
                paymentOption: selectedAmount,
              }),
            );
          }}
          buttonStyle={'primary'}>
          {t('Continue')}
        </Button>
      </FooterButtonContainer>
      <OptionsSheet
        isVisible={isOptionsSheetVisible}
        closeModal={() => setIsOptionsSheetVisible(false)}
        options={sheetOptions}
        paddingHorizontal={0}
      />
    </ScreenContainer>
  );
};

export default PayBill;
