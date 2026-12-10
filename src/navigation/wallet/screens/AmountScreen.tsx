import {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {useTranslation} from 'react-i18next';
import {StyleSheet} from 'react-native';
import {SafeAreaView} from '../../../components/safe-area/SafeAreaView';
import Amount from '../../../components/amount/Amount';
import Button, {ButtonState} from '../../../components/button/Button';
import {HeaderRightContainer} from '../../../components/styled/Containers';
import {WalletScreens, WalletGroupParamList} from '../WalletGroup';
import type {HeaderTitleProps} from '@react-navigation/elements';
import {gestureHandlerRootHOC} from 'react-native-gesture-handler';
import {Wallet} from '../../../store/wallet/wallet.models';
import {IsUtxoChain} from '../../../store/wallet/utils/currency';
import OptionsSheet, {
  Option,
} from '../../../navigation/wallet/components/OptionsSheet';
import WalletIcons from '../../../navigation/wallet/components/WalletIcons';
import Settings from '../../../components/settings/Settings';

const styles = StyleSheet.create({
  headerContainer: {
    justifyContent: 'center',
  },
  walletScreenContainer: {
    flex: 1,
  },
  walletScreenContainerWithHeaderTitle: {
    flex: 1,
    marginTop: 30,
  },
});

const HeaderContainer: React.FC<
  React.ComponentProps<typeof HeaderRightContainer>
> = ({style, ...rest}) => (
  <HeaderRightContainer style={[styles.headerContainer, style]} {...rest} />
);

const WalletScreenContainer: React.FC<
  React.ComponentProps<typeof SafeAreaView> & {hasHeaderTitle: boolean}
> = ({hasHeaderTitle, style, ...rest}) => (
  <SafeAreaView
    style={[
      hasHeaderTitle
        ? styles.walletScreenContainerWithHeaderTitle
        : styles.walletScreenContainer,
      style,
    ]}
    {...rest}
  />
);

export interface AmountScreenParamList {
  /**
   * @param amount Crypto amount
   * @param setButtonState Setter to control the Amount component's button UI state.
   * @param opts Optional. Other options relevant to amount selection.
   */
  onAmountSelected: (
    amount: string,
    setButtonState: (state: ButtonState) => void,
    opts?: {sendMax?: boolean},
  ) => void;
  sendMaxEnabled?: boolean;
  cryptoCurrencyAbbreviation?: string;
  fiatCurrencyAbbreviation?: string;
  customAmountSublabel?: any;
  chain?: string;
  tokenAddress?: string;
  context?: string;
  headerTitle?:
    | string
    | ((props: HeaderTitleProps) => React.ReactNode)
    | undefined;
  wallet?: Wallet;
  sendTo?: {
    name: string | undefined;
    type: string;
    address: string;
    destinationTag: number | undefined;
  };
}

const AmountModalContainerHOC = gestureHandlerRootHOC(
  (props: React.PropsWithChildren<{}>) => {
    return <>{props.children}</>;
  },
);

const AmountScreen: React.FC<
  NativeStackScreenProps<WalletGroupParamList, WalletScreens.AMOUNT>
> = ({navigation, route}) => {
  const {t} = useTranslation();
  const [buttonState, _setButtonState] = useState<ButtonState>();
  const [showWalletOptions, setShowWalletOptions] = useState(false);
  const [isSendMax, setIsSendMax] = useState(false);

  // A failed send-max attempt releases the send-max lock so the user can
  // retry or type an amount; handled here rather than in an effect.
  const setButtonState = useCallback((state: ButtonState) => {
    _setButtonState(state);
    if (state === 'failed') {
      setIsSendMax(false);
    }
  }, []);

  const {
    wallet,
    sendTo,
    onAmountSelected,
    sendMaxEnabled,
    cryptoCurrencyAbbreviation,
    fiatCurrencyAbbreviation,
    customAmountSublabel,
    chain,
    tokenAddress,
    context,
    headerTitle,
  } = route.params || {};

  const onSendMaxPressed = () => {
    setIsSendMax(true);
    return onAmountSelected?.('', setButtonState, {sendMax: true});
  };
  const onSendMaxPressedRef = useRef(onSendMaxPressed);
  useLayoutEffect(() => {
    onSendMaxPressedRef.current = onSendMaxPressed;
  });

  useEffect(
    () => navigation.addListener('focus', () => setIsSendMax(false)),
    [navigation],
  );

  const getHeaderRight = useCallback(
    () => (
      <HeaderContainer style={{flexDirection: 'row'}}>
        <Button
          buttonType="pill"
          buttonStyle="cancel"
          disabled={isSendMax}
          onPress={() => onSendMaxPressedRef.current()}
          style={{marginRight: chain && IsUtxoChain(chain) && wallet ? 10 : 0}}>
          {t('Send Max')}
        </Button>
        {chain && IsUtxoChain(chain) && wallet && sendTo?.address && (
          <Settings
            onPress={() => {
              setShowWalletOptions(true);
            }}
          />
        )}
      </HeaderContainer>
    ),
    [chain, isSendMax, sendTo?.address, t, wallet],
  );

  const assetOptions: Array<Option> =
    chain && IsUtxoChain(chain) && wallet && sendTo?.address
      ? [
          {
            img: <WalletIcons.SelectInputs />,
            title: t('Select Inputs for this Transaction'),
            description: t(
              "Choose which inputs you'd like to use to send crypto.",
            ),
            onPress: () => {
              navigation.navigate('SendToOptions', {
                title: t('Select Inputs'),
                wallet,
                sendTo,
                context: 'selectInputs',
              });
            },
          },
        ]
      : [];

  useLayoutEffect(() => {
    navigation.setOptions({
      ...(headerTitle && {headerTitle}),
      headerRight: sendMaxEnabled ? getHeaderRight : undefined,
    });
  }, [getHeaderRight, headerTitle, navigation, sendMaxEnabled]);

  return (
    <AmountModalContainerHOC>
      <WalletScreenContainer hasHeaderTitle={!!headerTitle}>
        <Amount
          buttonState={buttonState}
          isSendMax={isSendMax}
          context={context}
          cryptoCurrencyAbbreviation={cryptoCurrencyAbbreviation}
          customAmountSublabel={customAmountSublabel}
          fiatCurrencyAbbreviation={fiatCurrencyAbbreviation}
          chain={chain}
          tokenAddress={tokenAddress}
          onSubmit={amt => {
            onAmountSelected?.(amt.toString(), setButtonState);
          }}
        />
        <OptionsSheet
          isVisible={showWalletOptions}
          closeModal={() => setShowWalletOptions(false)}
          options={assetOptions}
        />
      </WalletScreenContainer>
    </AmountModalContainerHOC>
  );
};

export default AmountScreen;
