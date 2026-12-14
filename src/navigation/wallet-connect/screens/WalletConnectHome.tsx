import {
  RouteProp,
  useNavigation,
  useRoute,
  useTheme,
} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {
  H5,
  H7,
  InfoDescription,
  ListItemSubText,
} from '../../../components/styled/Text';
import {
  Caution25,
  LightBlack,
  NeutralSlate,
  Success25,
  Warning25,
} from '../../../styles/colors';
import AngleRight from '../../../../assets/img/angle-right.svg';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {
  ActiveOpacity,
  Column,
  CtaContainerAbsolute,
  CurrencyColumn,
  CurrencyImageContainer,
  Hr,
  Info,
  Row,
  RowContainer,
} from '../../../components/styled/Containers';
import {HeaderTitle} from '../styled/WalletConnectText';
import {
  IconContainer,
  ItemContainer,
  ItemTitleContainer,
  ScrollView,
  WalletConnectContainer,
} from '../styled/WalletConnectContainers';
import {
  Platform,
  View,
  Text,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import FastImage from 'react-native-fast-image';
import {
  getFullLinkedWallet,
  isSameAddress,
  matchesRequestToken,
  sleep,
} from '../../../utils/helper-methods';
import haptic from '../../../components/haptic-feedback/haptic';
import {
  dismissBottomNotificationModal,
  showBottomNotificationModal,
} from '../../../store/app/app.actions';
import Clipboard from '@react-native-clipboard/clipboard';
import CopiedSvg from '../../../../assets/img/copied-success.svg';
import {Wallet} from '../../../store/wallet/wallet.models';
import {useTranslation} from 'react-i18next';
import {matchesAccountRoute} from '../walletConnectRouting';
import {
  walletConnectV2OnDeleteSession,
  walletConnectV2RejectCallRequest,
} from '../../../store/wallet-connect-v2/wallet-connect-v2.effects';
import {
  WCV2RequestType,
  WCV2SessionType,
} from '../../../store/wallet-connect-v2/wallet-connect-v2.models';
import {
  EIP155_SIGNING_METHODS,
  SOLANA_SIGNING_METHODS,
  WALLET_CONNECT_SUPPORTED_CHAINS,
} from '../../../constants/WalletConnectV2';
import {BottomNotificationConfig} from '../../../components/modal/bottom-notification/BottomNotification';
import {CustomErrorMessage} from '../../wallet/components/ErrorMessages';
import {BWCErrorMessage} from '../../../constants/BWCError';
import {WalletConnectHeader} from '../WalletConnectGroup';
import {InAppNotificationContextType} from '../../../store/app/app.models';
import Blockie from '../../../components/blockie/Blockie';
import {CurrencyImage} from '../../../components/currency-image/CurrencyImage';
import Button from '../../../components/button/Button';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import WarningOutlineSvg from '../../../../assets/img/warning-outline.svg';
import TrustedDomainSvg from '../../../../assets/img/trusted-domain.svg';
import InvalidDomainSvg from '../../../../assets/img/invalid-domain.svg';
import DefaultImage from '../../../../assets/img/wallet-connect/default-icon.svg';
import {SvgProps} from 'react-native-svg';
import VerifyContextModal from '../../../components/modal/wallet-connect/VerifyModalContext';
import {
  GetAmFormatDate,
  GetAmTimeAgo,
  WithinPastDay,
} from '../../../store/wallet/utils/time';
import {BitpaySupportedCoins} from '../../../constants/currencies';
import {Keys} from '../../../store/wallet/wallet.reducer';
import {IsERCToken} from '../../../store/wallet/utils/currency';
import {getRequestSummary, isTokenPayment} from './walletConnectRequestSummary';

export type WalletConnectHomeParamList = {
  topic?: string;
  selectedAccountAddress: string;
  keyId: string;
  context?: InAppNotificationContextType;
  notificationRequestId?: number;
};

const styles = StyleSheet.create({
  summaryContainerWithRequest: {
    paddingBottom: 0,
  },
  summaryContainerWithoutRequest: {
    paddingBottom: 80,
  },
  noteContainer: {
    borderRadius: 40,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  noteContainerDappUri: {
    maxWidth: 175,
  },
  noteContainerDefault: {
    maxWidth: 126,
  },
  noteLabel: {
    marginLeft: 5,
  },
  prContainer: {
    flex: 1,
  },
  clipboardContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  balanceColumn: {
    alignItems: 'flex-end',
    marginRight: 10,
  },
  verifyIconContainer: {
    padding: 10,
    borderRadius: 50,
  },
});

const SummaryContainer = ({
  hasRequest,
  children,
}: {
  hasRequest: boolean;
  children: React.ReactNode;
}) => (
  <View
    style={
      hasRequest
        ? styles.summaryContainerWithRequest
        : styles.summaryContainerWithoutRequest
    }>
    {children}
  </View>
);

export const NoteContainer = ({
  isDappUri,
  disabled,
  onPress,
  children,
}: {
  isDappUri?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  children: React.ReactNode;
}) => {
  const theme = useTheme();
  return (
    <TouchableOpacity
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.noteContainer,
        isDappUri ? styles.noteContainerDappUri : styles.noteContainerDefault,
        {backgroundColor: theme.dark ? LightBlack : NeutralSlate},
      ]}>
      {children}
    </TouchableOpacity>
  );
};

export const NoteLabel = React.forwardRef<
  Text,
  React.ComponentProps<typeof H7>
>(({style, ...rest}, ref) => (
  <H7 ref={ref} style={[styles.noteLabel, style]} {...rest} />
));
NoteLabel.displayName = 'NoteLabel';

const PRContainer = ({children}: {children: React.ReactNode}) => (
  <View style={styles.prContainer}>{children}</View>
);

export const ClipboardContainer = ({children}: {children: React.ReactNode}) => (
  <View style={styles.clipboardContainer}>{children}</View>
);

const BalanceColumn = ({children}: {children: React.ReactNode}) => (
  <Column style={styles.balanceColumn}>{children}</Column>
);

const VerifyIconContainer = ({
  style,
  onPress,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  children: React.ReactNode;
}) => (
  <TouchableOpacity
    style={[styles.verifyIconContainer, style]}
    onPress={onPress}>
    {children}
  </TouchableOpacity>
);

const processRequest = (request: WCV2RequestType, keys: Keys) => {
  const {senderAddress, swapFromCurrencyAbbreviation, swapFromChain} = request;

  const {network} =
    WALLET_CONNECT_SUPPORTED_CHAINS[request.params.chainId] || {};

  let wallet = Object.values(keys)
    .flatMap(key => key.wallets)
    .find(
      w =>
        isSameAddress(w.receiveAddress, senderAddress) &&
        w.chain === swapFromChain &&
        w.network === network &&
        w.currencyAbbreviation === swapFromCurrencyAbbreviation &&
        matchesRequestToken(w, request),
    );

  let _swapFromCurrencyAbbreviation = swapFromCurrencyAbbreviation;
  let summary = {};

  if (!wallet) {
    wallet = Object.values(keys)
      .flatMap(key => key.wallets)
      .find(w => w.chain === swapFromChain);

    if (!isTokenPayment(request)) {
      _swapFromCurrencyAbbreviation =
        // @ts-ignore
        BitpaySupportedCoins[swapFromChain]?.coin?.toLowerCase();

      summary = {
        recipientAddress: undefined,
        senderContractAddress: undefined,
        swapFormatAmount: undefined,
        swapFiatAmount: undefined,
      };
    }
  }

  const {img, badgeImg} = wallet || {};

  return {
    ...request,
    ...summary,
    swapFromCurrencyAbbreviation: _swapFromCurrencyAbbreviation,
    currencyImg: img,
    badgeImg,
  };
};

const WalletConnectHome = () => {
  const {t} = useTranslation();
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const keys = useAppSelector(({WALLET}) => WALLET.keys);
  const [accountDisconnected, setAccountDisconnected] = useState(false);
  const [clipboardObj, setClipboardObj] = useState({copied: false, type: ''});
  const [imageError, setImageError] = useState(false);
  const {
    params: {
      topic,
      selectedAccountAddress,
      keyId,
      context,
      notificationRequestId,
    },
  } = useRoute<RouteProp<{params: WalletConnectHomeParamList}>>();
  const key = (keys as Keys)[keyId];
  const keyFullWalletObjs = key.wallets.filter(
    w => w.receiveAddress === selectedAccountAddress,
  );
  const findTokenPaymentWallet = (
    request: WCV2RequestType,
    chain?: string,
    network?: string,
  ) =>
    isTokenPayment(request)
      ? keyFullWalletObjs.find(
          w =>
            w.chain === chain &&
            w.network === network &&
            !IsERCToken(w.currencyAbbreviation, w.chain),
        )
      : undefined;
  const [showVerifyContextBottomModal, setShowVerifyContextBottomModal] =
    useState<boolean>(false);

  // version 2
  const sessionV2: WCV2SessionType | undefined = useAppSelector(
    ({WALLET_CONNECT_V2}) =>
      WALLET_CONNECT_V2.sessions.find(
        (session: WCV2SessionType) => session.topic === topic,
      ),
  );
  let requestsV2: WCV2RequestType[] = useAppSelector(({WALLET_CONNECT_V2}) =>
    WALLET_CONNECT_V2.requests
      .filter((request: WCV2RequestType) =>
        matchesAccountRoute(request, {selectedAccountAddress, topic}),
      )
      .reverse(),
  );

  requestsV2 = requestsV2.map(request => processRequest(request, keys));

  useEffect(() => {
    const checkIfRequestsV2AreIncomplete = async () => {
      const incompleteRequests = requestsV2.filter(
        request =>
          request.params.request.method === 'eth_sendTransaction' &&
          !request.transactionDataName,
      );

      if (incompleteRequests.length > 0) {
        await Promise.all(
          incompleteRequests.map(async request => {
            await rejectCallRequest(request);
          }),
        );
      }
    };

    checkIfRequestsV2AreIncomplete();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when requestsV2 changes; rejectCallRequest is read at that time
  }, [requestsV2]);

  const rejectCallRequest = async (request: WCV2RequestType) => {
    haptic('impactLight');
    try {
      await dispatch(walletConnectV2RejectCallRequest(request));
    } catch (err) {
      await showErrorMessage(
        CustomErrorMessage({
          errMsg: BWCErrorMessage(err),
          title: t('Uh oh, something went wrong'),
        }),
      );
    }
  };

  const {peer} = sessionV2 || {};
  const {name: peerName, icons, url: peerUrl} = peer?.metadata || {};
  const peerIcon = icons && icons[0];
  let VerifyIcon: React.FC<SvgProps> | null = null;
  let bgColor = '';
  switch (sessionV2?.verifyContext?.verified?.validation) {
    case 'UNKNOWN':
      bgColor = Warning25;
      VerifyIcon = WarningOutlineSvg;
      break;
    case 'VALID':
      bgColor = Success25;
      VerifyIcon = TrustedDomainSvg;
      break;
    case 'INVALID':
      bgColor = Caution25;
      VerifyIcon = InvalidDomainSvg;
      break;
  }

  // if scam ignore validation
  if (sessionV2?.verifyContext?.verified?.isScam) {
    bgColor = Caution25;
    VerifyIcon = InvalidDomainSvg;
  }

  const showErrorMessage = useCallback(
    async (msg: BottomNotificationConfig) => {
      await sleep(500);
      dispatch(showBottomNotificationModal(msg));
    },
    [dispatch],
  );

  const disconnectAccount = useCallback(async () => {
    if (!sessionV2) {
      return;
    }
    haptic('impactLight');
    dispatch(
      showBottomNotificationModal({
        type: 'question',
        title: t('Confirm delete'),
        message: t('Are you sure you want to delete this session?'),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('DELETE'),
            action: async () => {
              dispatch(dismissBottomNotificationModal());
              await sleep(600);
              try {
                await dispatch(
                  walletConnectV2OnDeleteSession(
                    sessionV2.topic,
                    sessionV2.pairingTopic,
                  ),
                );
              } catch (err) {
                await showErrorMessage(
                  CustomErrorMessage({
                    errMsg: BWCErrorMessage(err),
                    title: t('Uh oh, something went wrong'),
                  }),
                );
              }
            },
            primary: true,
          },
          {
            text: t('GO BACK'),
            action: () => {},
          },
        ],
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showErrorMessage is memoized on dispatch only, so it is stable
  }, [dispatch, sessionV2, t]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => WalletConnectHeader(),
    });
  }, [navigation, disconnectAccount, t]);

  const goToConfirmView = async (request: any, wallet: Wallet) => {
    try {
      dispatch(dismissBottomNotificationModal());
      await sleep(500);

      const {method} = request.params.request;
      const isSvmRequest = Object.values(SOLANA_SIGNING_METHODS).includes(
        method,
      );
      const {to: toAddress} = request?.params?.request?.params?.[0] ?? {};

      const recipient = {
        address: isSvmRequest ? request.recipientAddress : toAddress,
      };

      if (
        !recipient.address ||
        getRequestSummary(request).kind === 'unknownToken'
      ) {
        navigation.navigate('WalletConnectRequestDetails', {
          request,
          wallet,
          peerName,
          topic,
        });
        return;
      }

      navigation.navigate('WalletConnectConfirm', {
        wallet: isSvmRequest
          ? wallet
          : getFullLinkedWallet(key, wallet) ?? wallet,
        recipient,
        request,
        peerName,
        peerUrl,
        icons,
        topic: sessionV2?.topic!,
        selectedAccountAddress,
      });
    } catch (error: any) {
      await showErrorMessage(
        CustomErrorMessage({
          errMsg: BWCErrorMessage(error.err ? error.err : error),
          title: t('Uh oh, something went wrong'),
        }),
      );
    }
  };

  const copyToClipboard = (value: string, type: string) => {
    haptic('impactLight');
    if (!clipboardObj.copied && value) {
      Clipboard.setString(value);
      setClipboardObj({copied: true, type});

      setTimeout(() => {
        setClipboardObj({copied: false, type});
      }, 3000);
    }
  };

  const handleRequestMethod = (request: WCV2RequestType, wallet: Wallet) => {
    const {method} = request.params.request;

    const excludedMethods = [
      EIP155_SIGNING_METHODS.ETH_SEND_TRANSACTION,
      EIP155_SIGNING_METHODS.ETH_SIGN_TRANSACTION,
      SOLANA_SIGNING_METHODS.SIGN_TRANSACTION,
      SOLANA_SIGNING_METHODS.SIGN_AND_SEND_TRANSACTION,
    ];

    if (!excludedMethods.includes(method)) {
      navigation.navigate('WalletConnectRequestDetails', {
        request,
        wallet,
        peerName,
        topic,
      });
    } else {
      goToConfirmView(request, wallet);
    }
  };

  useEffect(() => {
    if (!clipboardObj.copied) {
      return;
    }
    const timer = setTimeout(() => {
      setClipboardObj({copied: false, type: clipboardObj.type});
    }, 3000);

    return () => clearTimeout(timer);
  }, [clipboardObj]);

  useEffect(() => {
    if (!sessionV2) {
      setAccountDisconnected(true);
    }
  }, [sessionV2]);

  useEffect(() => {
    if (accountDisconnected) {
      navigation.goBack();
    }
  }, [accountDisconnected, navigation]);

  useEffect(() => {
    if (
      context &&
      ['notification'].includes(context) &&
      notificationRequestId
    ) {
      const requestV2 = requestsV2.find(({id}) => id === notificationRequestId);
      if (!requestV2) {
        return;
      }
      const {swapFromCurrencyAbbreviation} = requestV2;
      const {chainId} = requestV2.params;
      const {chain, network} = WALLET_CONNECT_SUPPORTED_CHAINS[chainId] || {};
      const wallet =
        keyFullWalletObjs.find(
          w =>
            w.receiveAddress === selectedAccountAddress &&
            w.chain === chain &&
            w.network === network &&
            w.currencyAbbreviation === swapFromCurrencyAbbreviation &&
            matchesRequestToken(w, requestV2),
        ) ?? findTokenPaymentWallet(requestV2, chain, network);
      if (!wallet) {
        showErrorMessage(
          CustomErrorMessage({
            errMsg: t('No wallet available for performing this action'),
            title: t('Uh oh, something went wrong'),
          }),
        );
        return;
      }
      handleRequestMethod(requestV2, wallet);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when context changes (opened from a notification); other values are read at that time
  }, [context]);

  const closeModal = () => {
    setShowVerifyContextBottomModal(false);
  };

  const renderCreatedOn = (createdOn: number | undefined) => {
    return createdOn ? (
      <ListItemSubText textAlign="right" style={{width: 500}}>
        {WithinPastDay(createdOn)
          ? t('Created ', {date: GetAmTimeAgo(createdOn)})
          : t('Created on', {date: GetAmFormatDate(createdOn)})}
      </ListItemSubText>
    ) : null;
  };

  const renderCurrencyDetails = (
    method: string,
    swapFormatAmount: string | undefined,
    transactionDataName: string | undefined,
    swapFiatAmount: string | undefined,
    createdOn: number | undefined,
  ) => (
    <>
      <H5
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{textTransform: 'uppercase', marginRight: -1}}>
        {swapFormatAmount || transactionDataName || method}
      </H5>
      {swapFiatAmount ? (
        <ListItemSubText textAlign={'right'}>{swapFiatAmount}</ListItemSubText>
      ) : (
        renderCreatedOn(createdOn)
      )}
    </>
  );

  const renderItem = useCallback(
    ({item, index}: {item: WCV2RequestType; index: number}) => {
      const isLast = index === requestsV2.length - 1;
      const {method} = item.params.request;
      const {
        swapFromCurrencyAbbreviation,
        swapFromChain,
        currencyImg,
        badgeImg,
        swapFormatAmount,
        swapFiatAmount,
        transactionDataName,
        createdOn,
      } = item;

      const {network} =
        WALLET_CONNECT_SUPPORTED_CHAINS[item.params.chainId] || {};
      const wallet =
        keyFullWalletObjs.find(
          w =>
            w.receiveAddress === selectedAccountAddress &&
            w.chain === swapFromChain &&
            w.network === network &&
            w.currencyAbbreviation === swapFromCurrencyAbbreviation &&
            matchesRequestToken(w, item),
        ) ?? findTokenPaymentWallet(item, swapFromChain, network);
      if (!wallet) {
        return <></>;
      }

      const {currencyName, walletName} = wallet;

      return (
        <RowContainer
          activeOpacity={ActiveOpacity}
          onPress={() => {
            haptic('impactLight');
            const requestV2 = requestsV2.find(
              ({id: reqId}) => reqId === item.id,
            ) as WCV2RequestType;
            handleRequestMethod(requestV2, wallet);
          }}
          style={{borderBottomWidth: isLast ? 0 : 1}}>
          <CurrencyImageContainer>
            <CurrencyImage
              img={currencyImg || ''}
              badgeUri={badgeImg}
              size={45}
            />
          </CurrencyImageContainer>
          <CurrencyColumn>
            <Row>
              <H5 ellipsizeMode="tail" numberOfLines={1}>
                {walletName || currencyName}
              </H5>
            </Row>
            {swapFromChain ? (
              <Row style={{alignItems: 'center'}}>
                <ListItemSubText
                  ellipsizeMode="tail"
                  numberOfLines={1}
                  style={{marginTop: Platform.OS === 'ios' ? 2 : 0}}>
                  {item.swapFromCurrencyAbbreviation?.toUpperCase()}
                </ListItemSubText>
              </Row>
            ) : null}
          </CurrencyColumn>
          <BalanceColumn>
            {renderCurrencyDetails(
              method,
              swapFormatAmount,
              transactionDataName,
              swapFiatAmount,
              createdOn,
            )}
          </BalanceColumn>
          <IconContainer>
            <AngleRight />
          </IconContainer>
        </RowContainer>
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memoized on requestsV2 only; other values are read when it changes
    [requestsV2],
  );

  return (
    <WalletConnectContainer>
      <ScrollView>
        <SummaryContainer hasRequest={requestsV2 && requestsV2.length > 0}>
          <HeaderTitle>{t('Summary')}</HeaderTitle>
          <Hr />
          <ItemContainer>
            <H7>{t('Connected to')}</H7>
            {peerUrl ? (
              <ClipboardContainer>
                {clipboardObj.copied && clipboardObj.type === 'dappUri' ? (
                  <CopiedSvg width={17} />
                ) : null}
                {VerifyIcon ? (
                  <VerifyIconContainer
                    style={{
                      backgroundColor: bgColor,
                    }}
                    onPress={() => setShowVerifyContextBottomModal(true)}>
                    <VerifyIcon />
                  </VerifyIconContainer>
                ) : null}
                <NoteContainer
                  isDappUri={true}
                  disabled={clipboardObj.copied}
                  onPress={() =>
                    peerUrl ? copyToClipboard(peerUrl, 'dappUri') : null
                  }>
                  <IconContainer>
                    {peerIcon && !imageError ? (
                      <FastImage
                        source={{uri: peerIcon}}
                        style={{width: 19, height: 19}}
                        onError={() => setImageError(true)}
                      />
                    ) : (
                      <DefaultImage width={19} height={19} />
                    )}
                  </IconContainer>

                  <NoteLabel numberOfLines={1} ellipsizeMode={'tail'}>
                    {peerUrl?.replace('https://', '')}
                  </NoteLabel>
                </NoteContainer>
              </ClipboardContainer>
            ) : null}
          </ItemContainer>
          <Hr />
          <ItemContainer>
            <H7>{t('Linked Wallet')}</H7>
            {selectedAccountAddress ? (
              <ClipboardContainer>
                {clipboardObj.copied && clipboardObj.type === 'address' ? (
                  <CopiedSvg width={17} />
                ) : null}
                <NoteContainer
                  disabled={clipboardObj.copied}
                  onPress={() =>
                    copyToClipboard(selectedAccountAddress!, 'address')
                  }>
                  <IconContainer>
                    <Blockie size={19} seed={selectedAccountAddress} />
                  </IconContainer>
                  <NoteLabel numberOfLines={1} ellipsizeMode={'middle'}>
                    {selectedAccountAddress}
                  </NoteLabel>
                </NoteContainer>
              </ClipboardContainer>
            ) : null}
          </ItemContainer>
          <Hr />
          {requestsV2 && requestsV2.length > 0 ? (
            <Info style={{minHeight: 80, marginTop: 20, marginBottom: 20}}>
              <InfoDescription>
                {t(
                  'Complete or clear pending requests to allow new ones to come in',
                )}
              </InfoDescription>
            </Info>
          ) : null}
        </SummaryContainer>
        <PRContainer>
          <HeaderTitle>{t('Pending Request')}</HeaderTitle>
          <Hr />
          {requestsV2 && requestsV2.length > 0 ? (
            <View style={{paddingBottom: 100, paddingTop: 20}}>
              {requestsV2.map((item, index) => (
                <React.Fragment key={item.id}>
                  {renderItem({index, item})}
                </React.Fragment>
              ))}
            </View>
          ) : (
            <ItemContainer>
              <ItemTitleContainer>
                <H7>{t('No pending request')}</H7>
              </ItemTitleContainer>
            </ItemContainer>
          )}
        </PRContainer>
      </ScrollView>
      <CtaContainerAbsolute background={true}>
        <Button
          buttonStyle="danger"
          buttonOutline={true}
          onPress={async () => {
            haptic('impactLight');
            disconnectAccount();
          }}>
          {t('Disconnect')}
        </Button>
      </CtaContainerAbsolute>

      <VerifyContextModal
        isVisible={showVerifyContextBottomModal}
        closeModal={closeModal}
        sessionV2={sessionV2}
        onRemovePress={disconnectAccount}
      />
    </WalletConnectContainer>
  );
};

export default WalletConnectHome;
