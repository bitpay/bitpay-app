import React, {useLayoutEffect, useState} from 'react';
import {
  BaseText,
  HeaderTitle,
  InfoDescription,
  InfoHeader,
  InfoTitle,
  Link,
} from '../../../components/styled/Text';
import {KeyboardAwareScrollView} from 'react-native-keyboard-aware-scroll-view';
import {
  AdvancedOptionsButton,
  AdvancedOptionsButtonText,
  AdvancedOptionsContainer,
  AdvancedOptions,
  Column,
  ScreenGutter,
  Info,
  InfoTriangle,
  InfoImageContainer,
} from '../../../components/styled/Containers';
import {Key, Wallet} from '../../../store/wallet/wallet.models';
import BoxInput from '../../../components/form/BoxInput';
import Button from '../../../components/button/Button';
import {openUrlWithInAppBrowser} from '../../../store/app/app.effects';
import {showBottomNotificationModal} from '../../../store/app/app.actions';
import {
  addWallet,
  getDecryptPassword,
  startGetRates,
} from '../../../store/wallet/effects';
import {Controller, useForm, useWatch} from 'react-hook-form';
import {yupResolver} from '@hookform/resolvers/yup';
import yup from '../../../lib/yup';
import {NeutralSlate, SlateDark, White} from '../../../styles/colors';
import {StyleSheet, View} from 'react-native';
import {SafeAreaView} from '../../../components/safe-area/SafeAreaView';
import {
  TouchableOpacity,
  TouchableOpacityProps,
} from '@components/base/TouchableOpacity';
import {getProtocolName, sleep} from '../../../utils/helper-methods';
import Haptic from '../../../components/haptic-feedback/haptic';
import ChevronUpSvg from '../../../../assets/img/chevron-up.svg';
import ChevronDownSvg from '../../../../assets/img/chevron-down.svg';
import Checkbox from '../../../components/checkbox/Checkbox';
import {Network} from '../../../constants';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {selectShowTestnetWallets} from '../../../store/wallet/utils/testnet';
import {WrongPasswordError} from '../components/ErrorMessages';
import {startUpdateAllWalletStatusForKey} from '../../../store/wallet/effects/status/status';
import {createWalletAddress} from '../../../store/wallet/effects/address/address';
import {BitpaySupportedCoins} from '../../../constants/currencies';
import InfoSvg from '../../../../assets/img/info.svg';
import {URL} from '../../../constants';
import {useTranslation} from 'react-i18next';
import i18next from 'i18next';
import {BitpayIdScreens} from '../../bitpay-id/BitpayIdGroup';
import {
  IsSegwitCoin,
  IsTaprootCoin,
  IsUtxoChain,
} from '../../../store/wallet/utils/currency';
import {updatePortfolioBalance} from '../../../store/wallet/wallet.actions';
import {CommonActions, useTheme} from '@react-navigation/native';
import {Analytics} from '../../../store/analytics/analytics.effects';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {WalletGroupParamList, WalletScreens} from '../WalletGroup';
import {RootStacks, getNavigationTabName} from '../../../Root';
import {BWCErrorMessage} from '../../../constants/BWCError';
import {useOngoingProcess} from '../../../contexts';
import {logManager} from '../../../managers/LogManager';

export type AddWalletParamList = {
  key: Key;
  currencyAbbreviation: string;
  currencyName: string;
};

const styles = StyleSheet.create({
  createWalletContainer: {
    flex: 1,
  },
  scrollView: {
    marginTop: 20,
    paddingHorizontal: parseInt(ScreenGutter, 10),
  },
  buttonContainer: {
    marginTop: 40,
  },
  checkBoxContainer: {
    flexDirection: 'column',
    justifyContent: 'center',
  },
  optionTitle: {
    fontSize: 16,
  },
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
  },
  walletAdvancedOptionsContainer: {
    marginTop: 20,
  },
  verticalPadding: {
    paddingVertical: parseInt(ScreenGutter, 10),
  },
  addPillContainer: {
    flexDirection: 'row',
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    height: '100%',
    maxWidth: 200,
  },
});

const ScrollView: React.FC<
  React.ComponentProps<typeof KeyboardAwareScrollView>
> = ({style, ...props}) => (
  <KeyboardAwareScrollView style={[styles.scrollView, style]} {...props} />
);

const schema = yup.object().shape({
  walletName: yup
    .string()
    .required(() => i18next.t('Wallet name is required'))
    .trim(),
});

const CheckBoxContainer: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => <View style={styles.checkBoxContainer}>{children}</View>;

const OptionTitle: React.FC<React.ComponentProps<typeof BaseText>> = props => {
  const theme = useTheme();
  return (
    <BaseText
      {...props}
      style={[
        styles.optionTitle,
        {color: theme.dark ? White : SlateDark},
        props.style,
      ]}
    />
  );
};

const RowContainer: React.FC<TouchableOpacityProps> = ({style, ...props}) => (
  <TouchableOpacity style={[styles.rowContainer, style]} {...props} />
);

const WalletAdvancedOptionsContainer: React.FC<{
  children?: React.ReactNode;
}> = ({children}) => (
  <AdvancedOptionsContainer style={styles.walletAdvancedOptionsContainer}>
    {children}
  </AdvancedOptionsContainer>
);

const VerticalPadding: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => <View style={styles.verticalPadding}>{children}</View>;

export const AddPillContainer: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.addPillContainer,
        {backgroundColor: theme.dark ? SlateDark : NeutralSlate},
      ]}>
      {children}
    </View>
  );
};

const isWithinReceiveSettings = (parent: any): boolean => {
  return parent
    ?.getState()
    .routes.some(
      (r: any) => r.params?.screen === BitpayIdScreens.RECEIVE_SETTINGS,
    );
};

const AddWallet = ({
  route,
  navigation,
}: NativeStackScreenProps<WalletGroupParamList, WalletScreens.ADD_WALLET>) => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const {showOngoingProcess, hideOngoingProcess} = useOngoingProcess();
  const {currencyAbbreviation, currencyName, key: _key} = route.params;
  const keys = useAppSelector(({WALLET}) => WALLET.keys);
  const key = keys[_key.id];
  const filteredWallets = key.wallets.filter(
    ({currencyAbbreviation: c}) => currencyAbbreviation === c && IsUtxoChain(c),
  );
  let nextAccountNumber;
  if (filteredWallets.length > 0) {
    nextAccountNumber = (
      Math.max(...filteredWallets.map(wallet => wallet.credentials.account)) + 1
    ).toString();
  }
  // temporary until advanced settings is finished
  const [showOptions, setShowOptions] = useState(false);
  const [isTestnet, setIsTestnet] = useState(false);
  const [isRegtest, setIsRegtest] = useState(false);
  const [singleAddress, setSingleAddress] = useState(false);
  const network = useAppSelector(({APP}) => APP.network);
  const showTestnetWallets = useAppSelector(selectShowTestnetWallets);
  const singleAddressCurrency =
    BitpaySupportedCoins[currencyAbbreviation?.toLowerCase() as string]
      ?.properties?.singleAddress;
  const nativeSegwitCurrency = IsSegwitCoin(currencyAbbreviation);
  const taprootCurrency = IsTaprootCoin(currencyAbbreviation);
  const [useNativeSegwit, setUseNativeSegwit] = useState(nativeSegwitCurrency);
  const [segwitVersion, setSegwitVersion] = useState(0);

  const withinReceiveSettings = isWithinReceiveSettings(navigation.getParent());

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => {
        return (
          <HeaderTitle>
            {t('AddWallet', {
              currencyAbbreviation: currencyAbbreviation?.toUpperCase(),
            })}
          </HeaderTitle>
        );
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- header is set when navigation or t change; currencyAbbreviation (route param) is read at that time
  }, [navigation, t]);

  const toggleUseNativeSegwit = () => {
    setUseNativeSegwit(!(useNativeSegwit && segwitVersion === 0));
    setSegwitVersion(0);
  };

  const toggleUseTaproot = () => {
    setUseNativeSegwit(!(useNativeSegwit && segwitVersion === 1));
    setSegwitVersion(1);
  };

  const {
    control,
    handleSubmit,
    formState: {errors, isSubmitting},
  } = useForm<{walletName: string}>({
    resolver: yupResolver(schema),
    defaultValues: {
      walletName: nextAccountNumber
        ? `${currencyName} (${nextAccountNumber})`
        : currencyName,
    },
  });

  const walletNameValue = useWatch({
    control,
    name: 'walletName',
  });

  const _addWallet = async ({
    walletName,
    password,
  }: {
    walletName: string;
    password?: string;
  }): Promise<Wallet> => {
    return new Promise(async (resolve, reject) => {
      try {
        let account: number | undefined;
        let customAccount = false;

        // adds wallet and binds to key obj - creates eth wallet if needed
        const wallet = await dispatch(
          addWallet({
            key,
            currency: {
              chain: currencyAbbreviation,
              currencyAbbreviation: currencyAbbreviation!,
              isToken: false,
            },
            options: {
              password,
              network: isTestnet
                ? Network.testnet
                : isRegtest
                  ? Network.regtest
                  : network,
              useNativeSegwit,
              segwitVersion,
              singleAddress,
              walletName,
              ...(account !== undefined && {
                account,
                customAccount,
              }),
            },
          }),
        );

        if (!wallet.receiveAddress) {
          const walletAddress = (await dispatch<any>(
            createWalletAddress({wallet, newAddress: true}),
          )) as string;
          logManager.info(`new address generated: ${walletAddress}`);
        }

        try {
          // new wallet might have funds
          await dispatch(startGetRates({force: true}));
          await dispatch(startUpdateAllWalletStatusForKey({key, force: true}));
          await sleep(1000);
          dispatch(updatePortfolioBalance());
        } catch {
          // ignore error
        }

        dispatch(
          Analytics.track('Created Basic Wallet', {
            coin: currencyAbbreviation!.toLowerCase(),
            isErc20Token: false,
          }),
        );

        hideOngoingProcess();
        resolve(wallet);
      } catch (err: any) {
        reject(err);
      }
    });
  };

  const add = handleSubmit(async ({walletName}) => {
    try {
      let password: string | undefined;
      if (key.isPrivKeyEncrypted) {
        password = await dispatch(getDecryptPassword(key));
      }
      showOngoingProcess('ADDING_WALLET');
      await sleep(500);
      const wallet = await _addWallet({walletName, password});

      if (!withinReceiveSettings) {
        navigation.dispatch(
          CommonActions.reset({
            index: 2,
            routes: [
              {
                name: RootStacks.TABS,
                params: {screen: getNavigationTabName()},
              },
              {
                name: WalletScreens.KEY_OVERVIEW,
                params: {
                  id: key.id,
                },
              },
              {
                name: WalletScreens.WALLET_DETAILS,
                params: {
                  walletId: wallet.id,
                  skipInitializeHistory: false, // new wallet might have transactions
                },
              },
            ],
          }),
        );
      }
    } catch (err: any) {
      hideOngoingProcess();
      await sleep(500);
      if (err.message === 'invalid password') {
        dispatch(showBottomNotificationModal(WrongPasswordError()));
      } else {
        showErrorModal(BWCErrorMessage(err));
      }
      const errstring =
        err instanceof Error
          ? err.message
          : err !== undefined
            ? JSON.stringify(err)
            : 'An unknown error occurred';

      logManager.debug(`Error adding wallet: ${errstring}`);
    }
  });

  const showErrorModal = (e: string) => {
    dispatch(
      showBottomNotificationModal({
        type: 'warning',
        title: t('Something went wrong'),
        message: e,
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('OK'),
            action: () => {},
            primary: true,
          },
        ],
      }),
    );
  };

  return (
    <SafeAreaView style={styles.createWalletContainer}>
      <ScrollView>
        {currencyAbbreviation && currencyName ? (
          <Controller
            control={control}
            render={({field: {onChange, onBlur, value}}) => (
              <BoxInput
                placeholder={`${currencyAbbreviation.toUpperCase()} Wallet`}
                label={t('WALLET NAME')}
                onBlur={onBlur}
                onChangeText={(text: string) => onChange(text)}
                error={errors.walletName?.message}
                value={value}
              />
            )}
            name="walletName"
          />
        ) : null}

        <WalletAdvancedOptionsContainer>
          <AdvancedOptionsButton
            testID="add-wallet-advanced-options-toggle-button"
            accessibilityLabel={t('Show Advanced Options')}
            onPress={() => {
              Haptic('impactLight');
              setShowOptions(!showOptions);
            }}>
            {showOptions ? (
              <>
                <AdvancedOptionsButtonText>
                  {t('Hide Advanced Options')}
                </AdvancedOptionsButtonText>
                <ChevronUpSvg />
              </>
            ) : (
              <>
                <AdvancedOptionsButtonText>
                  {t('Show Advanced Options')}
                </AdvancedOptionsButtonText>
                <ChevronDownSvg />
              </>
            )}
          </AdvancedOptionsButton>

          {showOptions && nativeSegwitCurrency && (
            <AdvancedOptions>
              <RowContainer
                testID="add-wallet-segwit-toggle"
                accessibilityLabel={t('Use native SegWit')}
                onPress={() => toggleUseNativeSegwit()}>
                <Column>
                  <OptionTitle>Segwit</OptionTitle>
                </Column>
                <CheckBoxContainer>
                  <Checkbox
                    checked={useNativeSegwit && segwitVersion === 0}
                    onPress={() => toggleUseNativeSegwit()}
                  />
                </CheckBoxContainer>
              </RowContainer>
            </AdvancedOptions>
          )}

          {showOptions && taprootCurrency && (
            <AdvancedOptions>
              <RowContainer
                testID="add-wallet-taproot-toggle"
                accessibilityLabel={t('Use Taproot')}
                onPress={() => toggleUseTaproot()}>
                <Column>
                  <OptionTitle>Taproot</OptionTitle>
                </Column>
                <CheckBoxContainer>
                  <Checkbox
                    checked={useNativeSegwit && segwitVersion === 1}
                    onPress={() => toggleUseTaproot()}
                  />
                </CheckBoxContainer>
              </RowContainer>
            </AdvancedOptions>
          )}

          {showOptions && showTestnetWallets && (
            <AdvancedOptions>
              <RowContainer
                testID="add-wallet-testnet-toggle"
                accessibilityLabel={t('Use testnet')}
                activeOpacity={1}
                onPress={() => {
                  setIsTestnet(!isTestnet);
                  setIsRegtest(false);
                }}
                onLongPress={() => {
                  setIsTestnet(false);
                  setIsRegtest(!isRegtest);
                }}>
                <Column>
                  <OptionTitle>
                    {getProtocolName(
                      currencyAbbreviation || '',
                      isRegtest ? 'regtest' : 'testnet',
                    )}
                  </OptionTitle>
                </Column>
                <CheckBoxContainer>
                  <Checkbox
                    checked={isTestnet || isRegtest}
                    onPress={() => {
                      setIsTestnet(!isTestnet);
                      setIsRegtest(false);
                    }}
                  />
                </CheckBoxContainer>
              </RowContainer>
            </AdvancedOptions>
          )}

          {showOptions && !singleAddressCurrency && (
            <AdvancedOptions>
              <RowContainer
                testID="add-wallet-single-address-toggle"
                accessibilityLabel={t('Single address mode')}
                activeOpacity={1}
                onPress={() => {
                  setSingleAddress(!singleAddress);
                }}>
                <Column>
                  <OptionTitle>{t('Single Address')}</OptionTitle>
                </Column>
                <CheckBoxContainer>
                  <Checkbox
                    checked={singleAddress}
                    onPress={() => {
                      setSingleAddress(!singleAddress);
                    }}
                  />
                </CheckBoxContainer>
              </RowContainer>

              {singleAddress && (
                <>
                  <Info style={{marginHorizontal: 10}}>
                    <InfoTriangle />

                    <InfoHeader>
                      <InfoImageContainer infoMargin={'0 8px 0 0'}>
                        <InfoSvg />
                      </InfoImageContainer>

                      <InfoTitle>{t('Single Address Wallet')}</InfoTitle>
                    </InfoHeader>
                    <InfoDescription>
                      {t(
                        'The single address feature will force the wallet to only use one address rather than generating new addresses.',
                      )}
                    </InfoDescription>

                    <VerticalPadding>
                      <TouchableOpacity
                        testID="add-wallet-single-address-learn-more-button"
                        accessibilityLabel={t(
                          'Learn more about single address mode',
                        )}
                        onPress={() => {
                          Haptic('impactLight');
                          dispatch(
                            openUrlWithInAppBrowser(URL.HELP_SINGLE_ADDRESS),
                          );
                        }}>
                        <Link>{t('Learn More')}</Link>
                      </TouchableOpacity>
                    </VerticalPadding>
                  </Info>
                </>
              )}
            </AdvancedOptions>
          )}
        </WalletAdvancedOptionsContainer>

        <View style={styles.buttonContainer}>
          <Button
            testID="add-wallet-submit-button"
            accessibilityLabel={t('Add Wallet')}
            disabled={!walletNameValue || isSubmitting}
            onPress={add}
            buttonStyle={'primary'}>
            {t('Add Wallet')}
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default AddWallet;
