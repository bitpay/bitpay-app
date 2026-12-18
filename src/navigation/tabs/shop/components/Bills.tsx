import {useFocusEffect, useNavigation} from '@react-navigation/native';
import React, {useEffect, useState} from 'react';
import {useTheme} from '../../../../contexts';
import {Trans, useTranslation} from 'react-i18next';
import {Platform, StyleSheet, View} from 'react-native';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import Button, {ButtonState} from '../../../../components/button/Button';
import {
  ActiveOpacity,
  HEIGHT,
  WIDTH,
} from '../../../../components/styled/Containers';
import {H5, Paragraph} from '../../../../components/styled/Text';
import {BillScreens} from '../bill/BillGroup';
import {
  SectionContainer,
  SectionHeader,
  SectionHeaderButton,
  SectionHeaderContainer,
  SectionSpacer,
} from './styled/ShopTabComponents';
import {LinkBlue, Slate30, SlateDark} from '../../../../styles/colors';
import CautionIconSvg from '../../../../../assets/img/bills/caution.svg';
import {BillList} from '../bill/components/BillList';
import {
  useAppDispatch,
  useAppSelector,
  useLogger,
} from '../../../../utils/hooks';
import {BillPayAccount} from '../../../../store/shop/shop.models';
import {BASE_BITPAY_URLS} from '../../../../constants/config';
import {ShopEffects} from '../../../../store/shop';
import {AppActions, AppEffects} from '../../../../store/app';
import BillPitch from '../bill/components/BillPitch';
import BillAlert from '../bill/components/BillAlert';
import {Analytics} from '../../../../store/analytics/analytics.effects';
import {getBillAccountEventParams} from '../bill/utils';
import {sleep} from '../../../../utils/helper-methods';
import {BWCErrorMessage} from '../../../../constants/BWCError';
import {showBottomNotificationModal} from '../../../../store/app/app.actions';
import {CustomErrorMessage} from '../../../wallet/components/ErrorMessages';
import {joinWaitlist} from '../../../../store/app/app.effects';
import UserInfo from './UserInfo';
import {BitPayIdEffects} from '../../../../store/bitpay-id';
import {PaymentList} from '../bill/components/PaymentList';

let hasFetchedRuntimeSettingsOnThisLaunch = false;

const styles = StyleSheet.create({
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    width: 310,
    marginTop: 10,
    textAlign: 'center',
    marginBottom: 20,
  },
  billsValueProp: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cautionIcon: {
    marginBottom: 24,
  },
  billsHeaderContainer: {
    marginTop: 15,
  },
  billsHeader: {
    marginTop: 0,
  },
  joinWaitlistButton: {
    width: WIDTH - 32,
    marginTop: 24,
  },
  billsHeaderButton: {
    marginTop: 0,
  },
});

const Subtitle = ({style, ...rest}: React.ComponentProps<typeof Paragraph>) => {
  const theme = useTheme();
  return (
    <Paragraph
      style={[
        styles.subtitle,
        {color: theme.dark ? Slate30 : SlateDark},
        style,
      ]}
      {...rest}
    />
  );
};

const BillsValueProp = ({
  style,
  ...rest
}: React.ComponentProps<typeof View>) => (
  <View style={[styles.billsValueProp, style]} {...rest} />
);

const CautionIcon = ({
  style,
  ...rest
}: React.ComponentProps<typeof CautionIconSvg>) => (
  <CautionIconSvg style={[styles.cautionIcon, style]} {...rest} />
);

const BillsHeaderContainer = ({
  style,
  ...rest
}: React.ComponentProps<typeof SectionHeaderContainer>) => (
  <SectionHeaderContainer
    style={[styles.billsHeaderContainer, style]}
    {...rest}
  />
);

const BillsHeader = ({
  style,
  ...rest
}: React.ComponentProps<typeof SectionHeader>) => (
  <SectionHeader style={[styles.billsHeader, style]} {...rest} />
);

const JoinWaitlistButton = ({
  style,
  ...rest
}: React.ComponentProps<typeof Button>) => (
  <Button style={[styles.joinWaitlistButton, style]} {...rest} />
);

const BillsHeaderButton = ({
  style,
  ...rest
}: React.ComponentProps<typeof SectionHeaderButton>) => (
  <SectionHeaderButton style={[styles.billsHeaderButton, style]} {...rest} />
);

export const Bills = () => {
  const dispatch = useAppDispatch();
  const navigation = useNavigation();
  const {t} = useTranslation();
  const logger = useLogger();

  const appNetwork = useAppSelector(({APP}) => APP.network);

  const accounts = useAppSelector(
    ({SHOP}) => SHOP.billPayAccounts[appNetwork],
  ) as BillPayAccount[];

  const apiToken = useAppSelector(
    ({BITPAY_ID}) => BITPAY_ID.apiToken[appNetwork],
  );

  const isBillPayEnabled = useAppSelector(({SHOP}) => SHOP.isBillPayEnabled);

  const isJoinedWaitlist = useAppSelector(({SHOP}) => SHOP.isJoinedWaitlist);

  const verificationBaseUrl = `${BASE_BITPAY_URLS[appNetwork]}/wallet-verify?product=billpay`;

  const [connected, setConnected] = useState(!!accounts.length);

  const user = useAppSelector(
    ({APP, BITPAY_ID}) => BITPAY_ID.user[APP.network],
  );
  const isVerified = !!(user && user.country);

  const [available, setAvailable] = useState(user && user.country === 'US');
  const [waitlistButtonState, setWaitlistButtonState] = useState<ButtonState>();
  const [connectButtonState, setConnectButtonState] = useState<ButtonState>();

  useEffect(() => {
    const billsConnected = !!accounts.length && !!user?.methodEntityId;
    setConnected(billsConnected);
    const isAvailable = async () => {
      if (user && user.country === 'US' && !connected) {
        const billPayAvailable = await dispatch(
          ShopEffects.startCheckIfBillPayAvailable(),
        ).catch(_ => false);
        setAvailable(billPayAvailable);
        await dispatch(ShopEffects.startGetBillPayAccounts()).catch(() => {});
      }
    };
    isAvailable();
  }, [accounts.length, connected, dispatch, user]);

  useFocusEffect(() => {
    dispatch(AppActions.setHasViewedBillsTab());

    if (!hasFetchedRuntimeSettingsOnThisLaunch) {
      hasFetchedRuntimeSettingsOnThisLaunch = true;
      dispatch(ShopEffects.startFetchRuntimeSettings()).catch(() => {});
    }
  });

  const onSubmit = async () => {
    try {
      if (!user) {
        dispatch(AppEffects.openExternalUrl('https://bitpay.com/bill-pay'));
      } else {
        setWaitlistButtonState('loading');
        if (!isJoinedWaitlist) {
          await dispatch(
            joinWaitlist(user.email, 'BillPay Waitlist', 'bill-pay'),
          );
        }
        await sleep(500);
        setWaitlistButtonState('success');
      }
    } catch (err) {
      setWaitlistButtonState('failed');
      logger.warn('Error joining waitlist: ' + BWCErrorMessage(err));
      await sleep(500);
      await dispatch(
        showBottomNotificationModal(
          CustomErrorMessage({
            errMsg: BWCErrorMessage(err),
            title: t('Error joining waitlist'),
          }),
        ),
      );
      await sleep(500);
      setWaitlistButtonState(undefined);
    }
  };

  const connectBills = async () => {
    if (user?.methodVerified) {
      navigation.navigate(BillScreens.CONNECT_BILLS_OPTIONS, {});
      return;
    }
    setConnectButtonState('loading');
    try {
      const userInfo = await dispatch(
        BitPayIdEffects.startFetchBasicInfo(apiToken, {
          includeExternalData: true,
        }),
      );
      setConnectButtonState(undefined);
      if (!userInfo) return;
      if (userInfo.methodVerified) {
        navigation.navigate(BillScreens.CONNECT_BILLS_OPTIONS, {});
        return;
      }
    } catch {
      setConnectButtonState(undefined);
    }
    verifyUserInfo();
  };

  const verifyUserInfo = async () => {
    dispatch(
      AppActions.showBottomNotificationModal({
        type: 'info',
        title: t('Confirm Your Info'),
        message: '',
        message2: <UserInfo />,
        modalLibrary: 'bottom-sheet',
        enableBackdropDismiss: true,
        onBackdropDismiss: () => {},
        actions: [
          {
            text: t('THIS IS CORRECT'),
            action: () => {
              navigation.navigate(BillScreens.CONNECT_BILLS, {
                tokenType: 'auth',
              });
              dispatch(Analytics.track('Bill Pay - Confirmed User Info'));
              if (!user?.methodVerified) {
                dispatch(Analytics.track('Bill Pay - Started Application'));
              }
            },
            primary: true,
          },
          {
            text: t('UPDATE INFO'),
            action: () => {
              dispatch(
                AppEffects.openExternalUrl(
                  'https://bitpay.com/request-help/wizard',
                ),
              );
              dispatch(Analytics.track('Bill Pay - Clicked Update User Info'));
            },
          },
        ],
      }),
    );
  };

  return (
    <SectionContainer
      style={{minHeight: HEIGHT - (Platform.OS === 'android' ? 200 : 225)}}>
      {!user ? (
        !isBillPayEnabled ? (
          <>
            <BillPitch />
            <JoinWaitlistButton
              state={waitlistButtonState}
              height={50}
              buttonStyle="secondary"
              onPress={onSubmit}>
              {t('Join waitlist')}
            </JoinWaitlistButton>
          </>
        ) : (
          <>
            <BillPitch />
            <Button
              height={50}
              onPress={() => {
                dispatch(
                  AppEffects.openUrlWithInAppBrowser(
                    `${verificationBaseUrl}&context=createAccount`,
                  ),
                );
                dispatch(Analytics.track('Bill Pay - Clicked Sign Up'));
              }}>
              {t('Sign Up')}
            </Button>
            <View style={{height: 10}} />
            <Button
              height={50}
              buttonStyle="secondary"
              onPress={() => {
                dispatch(
                  AppEffects.openUrlWithInAppBrowser(
                    `${verificationBaseUrl}&context=login`,
                  ),
                );
                dispatch(
                  Analytics.track(
                    'Bill Pay - Clicked I Already Have an Account',
                  ),
                );
              }}>
              {t('I already have an account')}
            </Button>
          </>
        )
      ) : !isVerified ? (
        !isBillPayEnabled ? (
          <>
            <BillPitch />
            <JoinWaitlistButton
              state={waitlistButtonState}
              height={50}
              buttonStyle="secondary"
              onPress={onSubmit}>
              {t('Join waitlist')}
            </JoinWaitlistButton>
          </>
        ) : (
          <>
            <BillPitch />
            <Button
              height={50}
              onPress={() => {
                dispatch(
                  AppEffects.openUrlWithInAppBrowser(
                    `${verificationBaseUrl}&context=createAccount`,
                  ),
                );
                dispatch(Analytics.track('Bill Pay - Clicked Sign Up'));
              }}>
              {t('Sign Up')}
            </Button>
            <View style={{height: 10}} />
            <Button
              height={50}
              buttonStyle="secondary"
              onPress={() => {
                dispatch(
                  AppEffects.openUrlWithInAppBrowser(
                    `${verificationBaseUrl}&context=login`,
                  ),
                );
                dispatch(
                  Analytics.track(
                    'Bill Pay - Clicked I Already Have an Account',
                  ),
                );
              }}>
              {t('I already have an account')}
            </Button>
          </>
        )
      ) : (
        <>
          {!isBillPayEnabled ? (
            <>
              {connected ? (
                <>
                  <View style={{marginTop: 16}}>
                    <BillAlert variant={'servicePaused'} />
                  </View>
                  <View style={{marginTop: 25}}>
                    <PaymentList
                      accounts={accounts}
                      variation={'small'}
                      onPress={(accountObj, payment) => {
                        navigation.navigate(BillScreens.PAYMENT, {
                          account: accountObj,
                          payment,
                        });
                      }}
                    />
                  </View>
                  <SectionSpacer />
                </>
              ) : (
                <>
                  <BillPitch />
                  <JoinWaitlistButton
                    state={waitlistButtonState}
                    height={50}
                    buttonStyle="secondary"
                    onPress={onSubmit}>
                    {t('Join waitlist')}
                  </JoinWaitlistButton>
                </>
              )}
            </>
          ) : available ? (
            <>
              {!connected ? (
                <>
                  <BillPitch />
                  <Button
                    state={connectButtonState}
                    height={50}
                    onPress={async () => {
                      connectBills();
                      dispatch(
                        Analytics.track('Bill Pay - Clicked Connect My Bills'),
                      );
                    }}>
                    {t('Connect My Bills')}
                  </Button>
                </>
              ) : (
                <>
                  <BillsHeaderContainer>
                    <BillsHeader>{t('My Bills')}</BillsHeader>
                    <TouchableOpacity
                      activeOpacity={ActiveOpacity}
                      onPress={() => {
                        navigation.navigate(BillScreens.PAYMENTS, {});
                        dispatch(
                          Analytics.track(
                            'Bill Pay - Clicked View All Payments',
                          ),
                        );
                      }}>
                      <BillsHeaderButton>
                        {t('View All Payments')}
                      </BillsHeaderButton>
                    </TouchableOpacity>
                  </BillsHeaderContainer>
                  <BillList
                    accounts={accounts}
                    variation={'pay'}
                    onPress={account => {
                      navigation.navigate(BillScreens.PAY_BILL, {account});
                      dispatch(
                        Analytics.track(
                          'Bill Pay - Clicked Pay Bill',
                          getBillAccountEventParams(account),
                        ),
                      );
                    }}
                  />
                  {accounts.some(account => account.isPayable) ? (
                    <>
                      <Button
                        style={{marginTop: 20, marginBottom: 10}}
                        height={50}
                        buttonStyle="secondary"
                        onPress={() => {
                          navigation.navigate(BillScreens.PAY_ALL_BILLS, {
                            accounts,
                          });
                          dispatch(
                            Analytics.track('Bill Pay — Clicked Pay All Bills'),
                          );
                        }}>
                        {t('Pay All Bills')}
                      </Button>
                      <Button
                        buttonType={'link'}
                        onPress={() => {
                          connectBills();
                          dispatch(
                            Analytics.track(
                              'Bill Pay - Clicked Connect More Bills',
                            ),
                          );
                        }}>
                        {connectButtonState
                          ? t('Loading...')
                          : t('Connect More Bills')}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        style={{marginTop: 20, marginBottom: 10}}
                        state={connectButtonState}
                        height={50}
                        buttonStyle="secondary"
                        onPress={() => {
                          connectBills();
                          dispatch(
                            Analytics.track(
                              'Bill Pay - Clicked Connect More Bills',
                            ),
                          );
                        }}>
                        {t('Connect More Bills')}
                      </Button>
                    </>
                  )}
                  <SectionSpacer />
                </>
              )}
            </>
          ) : (
            <>
              <BillsValueProp>
                <CautionIcon />
                <H5>{t("Bill Pay isn't available in your area")}</H5>
                <Subtitle>
                  <Trans
                    i18nKey="BillPayUnavailableInYourLocation"
                    values={{states: t('states')}}
                    components={[
                      <Subtitle
                        style={{color: LinkBlue}}
                        onPress={() =>
                          dispatch(
                            AppActions.showBottomNotificationModal({
                              type: 'info',
                              title: t('Available States'),
                              message: t(
                                'Bill Pay is available in Alabama, Alaska, Delaware, District of Columbia, Florida, Georgia, Illinois, Iowa, Kansas, Maine, Massachusetts, Mississippi, Nebraska, New Jersey, New Mexico, Ohio, Oregon, South Dakota, Tennessee, Washington',
                              ),
                              enableBackdropDismiss: true,
                              onBackdropDismiss: () => {},
                              actions: [
                                {
                                  text: t('GOT IT'),
                                  action: () => {},
                                  primary: true,
                                },
                              ],
                            }),
                          )
                        }
                      />,
                    ]}
                  />
                </Subtitle>
                <JoinWaitlistButton
                  state={waitlistButtonState}
                  height={50}
                  buttonStyle="secondary"
                  onPress={onSubmit}>
                  {t('Join waitlist')}
                </JoinWaitlistButton>
              </BillsValueProp>
            </>
          )}
        </>
      )}
    </SectionContainer>
  );
};
