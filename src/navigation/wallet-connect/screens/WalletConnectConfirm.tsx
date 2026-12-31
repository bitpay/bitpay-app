import React, {useCallback, useLayoutEffect, useState, useEffect} from 'react';
import {useNavigation, useRoute} from '@react-navigation/native';
import {View, StyleSheet, StyleProp, ViewStyle} from 'react-native';
import {RouteProp} from '@react-navigation/core';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {
  Recipient,
  TransactionProposal,
  TxDetails,
  Wallet,
  TSSSigningStatus,
  TSSSigningProgress,
} from '../../../store/wallet/wallet.models';
import SwipeButton from '../../../components/swipe-button/SwipeButton';
import {IS_DESKTOP} from '../../../constants';
import {sleep} from '../../../utils/helper-methods';
import {
  dismissBottomNotificationModal,
  showBottomNotificationModal,
} from '../../../store/app/app.actions';
import {WalletConnectGroupParamList} from '../WalletConnectGroup';
import Button from '../../../components/button/Button';
import haptic from '../../../components/haptic-feedback/haptic';
import {
  CustomErrorMessage,
  WrongPasswordError,
} from '../../wallet/components/ErrorMessages';
import {BWCErrorMessage} from '../../../constants/BWCError';
import {BottomNotificationConfig} from '../../../components/modal/bottom-notification/BottomNotification';
import {
  Amount,
  ConfirmContainer,
  DetailsList,
  ExchangeRate,
  Fee,
  Header,
  SendingFrom,
  SendingTo,
  SharedDetailRow,
} from '../../wallet/screens/send/confirm/Shared';
import {ALL_EDGES} from '../../../components/safe-area/SafeAreaView';
import {GetFeeOptions} from '../../../store/wallet/effects/fee/fee';
import {Trans, useTranslation} from 'react-i18next';
import Banner from '../../../components/banner/Banner';
import {BaseText, H7} from '../../../components/styled/Text';
import {Hr} from '../../../components/styled/Containers';
import {Analytics} from '../../../store/analytics/analytics.effects';
import {
  walletConnectV2ApproveCallRequest,
  walletConnectV2OnUpdateSession,
  walletConnectV2RejectCallRequest,
} from '../../../store/wallet-connect-v2/wallet-connect-v2.effects';
import {
  createProposalAndBuildTxDetails,
  handleCreateTxProposalError,
  startSendPayment,
} from '../../../store/wallet/effects/send/send';
import {IconContainer, ItemContainer} from '../styled/WalletConnectContainers';
import {
  ClipboardContainer,
  NoteContainer,
  NoteLabel,
} from './WalletConnectHome';
import FastImage from 'react-native-fast-image';
import CopiedSvg from '../../../../assets/img/copied-success.svg';
import Clipboard from '@react-native-clipboard/clipboard';
import {SvgProps} from 'react-native-svg';
import {
  WCV2RequestType,
  WCV2SessionType,
  TokenApproval,
  TokenTransfer,
} from '../../../store/wallet-connect-v2/wallet-connect-v2.models';
import {Caution25, Success25, Warning25} from '../../../styles/colors';
import WarningOutlineSvg from '../../../../assets/img/warning-outline.svg';
import TrustedDomainSvg from '../../../../assets/img/trusted-domain.svg';
import InvalidDomainSvg from '../../../../assets/img/invalid-domain.svg';
import DefaultImage from '../../../../assets/img/wallet-connect/default-icon.svg';
import VerifyContextModal from '../../../components/modal/wallet-connect/VerifyModalContext';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {EIP155_SIGNING_METHODS} from '../../../constants/WalletConnectV2';
import {formatJsonRpcResult} from '@json-rpc-tools/utils';
import {GetPrecision} from '../../../store/wallet/utils/currency';
import {usePaymentSent} from '../../../contexts';
import {isTSSWallet} from '../../../store/wallet/effects/tss-send/tss-send';
import TSSProgressTracker from '../../wallet/components/TSSProgressTracker';
import {useTSSCallbacks} from '../../../utils/hooks/useTSSCalbacks';

const styles = StyleSheet.create({
  verifyIconContainer: {
    padding: 10,
    borderRadius: 50,
  },
});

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

export interface WalletConnectConfirmParamList {
  wallet: Wallet;
  recipient: Recipient;
  peerName?: string;
  peerUrl?: string;
  icons?: string[];
  request: any;
  topic: string;
  selectedAccountAddress: string;
}

const WalletConnectConfirm = () => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const navigation = useNavigation();
  const {showPaymentSent, hidePaymentSent} = usePaymentSent();

  const route =
    useRoute<RouteProp<WalletConnectGroupParamList, 'WalletConnectConfirm'>>();
  const {
    wallet,
    request,
    peerName,
    peerUrl,
    icons,
    recipient,
    topic,
    selectedAccountAddress,
  } = route.params;
  const tokenApproval: TokenApproval | undefined = request.tokenApproval;
  const tokenTransfer: TokenTransfer | undefined = request.tokenTransfer;
  const peerIcon = icons && icons[0];
  const [resetSwipeButton, setResetSwipeButton] = useState(false);
  const [clipboardObj, setClipboardObj] = useState({copied: false, type: ''});
  const [showVerifyContextBottomModal, setShowVerifyContextBottomModal] =
    useState<boolean>(false);
  const [accountDisconnected, setAccountDisconnected] = useState(false);
  const [requestDismissed, setRequestDismissed] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [showTSSProgressModal, setShowTSSProgressModal] = useState(false);

  const [txDetails, setTxDetails] = useState<TxDetails>();
  const [txp, setTxp] = useState<Partial<TransactionProposal> | undefined>();
  const allKeys = useAppSelector(({WALLET}) => WALLET.keys);
  const key = allKeys[wallet?.keyId!];

  const showErrorMessage = useCallback(
    async (msg: BottomNotificationConfig) => {
      await sleep(500);
      dispatch(showBottomNotificationModal(msg));
    },
    [dispatch],
  );

  const [tssStatus, setTssStatus] = useState<TSSSigningStatus>('initializing');
  const [tssProgress, setTssProgress] = useState<TSSSigningProgress>({
    currentRound: 0,
    totalRounds: 4,
    status: 'pending',
  });
  const [tssCopayers, setTssCopayers] = useState<
    Array<{id: string; name: string; signed: boolean}>
  >([]);
  const tssCallbacks = useTSSCallbacks({
    setTssStatus,
    setTssProgress,
    setTssCopayers,
    tssCopayers,
    setShowTSSProgressModal,
    setResetSwipeButton,
  });

  const sessionV2: WCV2SessionType | undefined = useAppSelector(
    ({WALLET_CONNECT_V2}) =>
      WALLET_CONNECT_V2.sessions.find(session => session.topic === topic),
  );

  const requestV2: WCV2RequestType | undefined = useAppSelector(
    ({WALLET_CONNECT_V2}) =>
      WALLET_CONNECT_V2.requests.find(req => req.topic === topic),
  );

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

  const _setTxDetails = async () => {
    try {
      const {unitToSatoshi} = dispatch(
        GetPrecision(
          wallet.currencyAbbreviation,
          wallet.chain,
          wallet.tokenAddress,
        ),
      ) || {
        unitToSatoshi: 100000000,
      };
      const {txDetails: _txDetails, txp: newTxp} = await dispatch(
        createProposalAndBuildTxDetails({
          wallet,
          recipient,
          context: 'walletConnect',
          request,
          amount: request.swapAmount ? request.swapAmount / unitToSatoshi : 0,
        }),
      );
      setTxDetails(_txDetails);
      setTxp(newTxp);
    } catch (err: any) {
      const errorMessageConfig = await dispatch(
        handleCreateTxProposalError(err),
      );
      dispatch(
        showBottomNotificationModal({
          ...errorMessageConfig,
          enableBackdropDismiss: true,
        }),
      );
    }
  };

  useEffect(() => {
    _setTxDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount to build the initial tx proposal
  }, []);

  const feeOptions = GetFeeOptions(wallet.chain);

  const approveCallRequest = async () => {
    try {
      const {params, id} = request as WCV2RequestType;
      const {request: requestProps} = params;
      // if method is eth_sendTransaction, use bitcore to sign/broadcast transaction
      if (
        requestProps.method === EIP155_SIGNING_METHODS.ETH_SEND_TRANSACTION &&
        txp
      ) {
        await dispatch(
          walletConnectV2ApproveCallRequest(request, wallet, async () => {
            const broadcastedTx = await dispatch(
              startSendPayment({
                txp,
                key,
                wallet,
                recipient,
                ...(isTSSWallet(wallet) && {tssCallbacks}),
                ...(isTSSWallet(wallet) && {setShowTSSProgressModal}),
              }),
            );

            return formatJsonRpcResult(id, broadcastedTx.txid);
          }),
        );
      } else {
        await dispatch(walletConnectV2ApproveCallRequest(request, wallet));
      }

      dispatch(
        Analytics.track('Sent Crypto', {
          context: 'WalletConnect Confirm',
          coin: wallet?.currencyAbbreviation || '',
        }),
      );
      showPaymentSent({
        onCloseModal,
        title:
          wallet?.credentials.n > 1 ? t('Proposal created') : t('Payment Sent'),
      });
    } catch (err) {
      await sleep(500);
      setResetSwipeButton(true);
      switch (err) {
        case 'invalid password':
          dispatch(showBottomNotificationModal(WrongPasswordError()));
          break;
        case 'password canceled':
          break;
        case 'biometric check failed':
          break;
        case 'user denied transaction':
          break;
        default:
          await showErrorMessage(
            CustomErrorMessage({
              errMsg: BWCErrorMessage(err),
              title: t('Uh oh, something went wrong'),
            }),
          );
      }
    }
  };

  const rejectCallRequest = useCallback(async () => {
    haptic('impactLight');
    try {
      await dispatch(walletConnectV2RejectCallRequest(request));
      navigation.goBack();
    } catch (err) {
      await showErrorMessage(
        CustomErrorMessage({
          errMsg: BWCErrorMessage(err),
          title: t('Uh oh, something went wrong'),
        }),
      );
    }
  }, [dispatch, navigation, request, showErrorMessage, t]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View>
          <Button
            onPress={rejectCallRequest}
            buttonStyle="danger"
            buttonType="pill"
            buttonOutline={true}>
            {t('Reject')}
          </Button>
        </View>
      ),
    });
  }, [navigation, rejectCallRequest, t]);

  useEffect(() => {
    if (!resetSwipeButton) {
      return;
    }
    const timer = setTimeout(() => {
      setResetSwipeButton(false);
    }, 500);

    return () => clearTimeout(timer);
  }, [resetSwipeButton]);

  useEffect(() => {
    if (!clipboardObj.copied) {
      return;
    }
    const timer = setTimeout(() => {
      setClipboardObj({copied: false, type: clipboardObj.type});
    }, 3000);

    return () => clearTimeout(timer);
  }, [clipboardObj]);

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

  const closeModal = () => {
    setShowVerifyContextBottomModal(false);
  };

  const disconnectAccount = async () => {
    haptic('impactLight');
    dispatch(
      showBottomNotificationModal({
        type: 'question',
        title: t('Confirm delete'),
        message: t(
          'Are you sure you want to delete this account from the connection?',
        ),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('DELETE'),
            action: async () => {
              dispatch(dismissBottomNotificationModal());
              await sleep(600);
              try {
                if (sessionV2) {
                  await dispatch(
                    walletConnectV2OnUpdateSession({
                      session: sessionV2,
                      address: selectedAccountAddress,
                      action: 'disconnect',
                    }),
                  );
                  setAccountDisconnected(true);
                }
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
  };

  const onCloseModal = async () => {
    hidePaymentSent();
  };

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
    if (!requestV2) {
      setRequestDismissed(true);
    }
  }, [requestV2]);

  useEffect(() => {
    const handleRequestDismiss = async () => {
      if (requestDismissed) {
        await sleep(2000); // if request is dismissed, wait for 2 seconds - probably was approved
        navigation.goBack();
      }
    };
    handleRequestDismiss();
  }, [requestDismissed, navigation]);

  return (
    <ConfirmContainer edges={ALL_EDGES}>
      <DetailsList>
        <Header>{t('Summary')}</Header>
        {wallet && isTSSWallet(wallet) && (
          <TSSProgressTracker
            status={tssStatus}
            progress={tssProgress}
            createdBy={txDetails?.sendingFrom?.walletName || 'You'}
            date={new Date()}
            wallet={wallet}
            copayers={tssCopayers}
            onCopayersInitialized={setTssCopayers}
            isModalVisible={showTSSProgressModal}
            onModalVisibilityChange={setShowTSSProgressModal}
          />
        )}
        <Banner
          height={100}
          type={'warning'}
          title={t('Waiting for approval')}
          transComponent={
            <Trans
              i18nKey="WalletConnectBannerConfirm"
              values={{peerName}}
              components={[<BaseText style={{fontWeight: 'bold'}} />]}
            />
          }
        />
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
                      style={{width: 18, height: 18}}
                      onError={() => setImageError(true)}
                    />
                  ) : (
                    <DefaultImage />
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
        {request?.params?.request?.method ? (
          <ItemContainer>
            <H7>{t('Method')}</H7>
            <NoteLabel numberOfLines={1} ellipsizeMode={'tail'}>
              {request?.params?.request?.method}
            </NoteLabel>
          </ItemContainer>
        ) : null}
        <Hr />
        <SendingTo recipient={txDetails?.sendingTo} hr />
        <SendingFrom sender={txDetails?.sendingFrom} hr />
        {txDetails?.rateStr ? (
          <ExchangeRate
            description={t('Exchange rate')}
            rateStr={txDetails?.rateStr}
          />
        ) : null}
        <Fee
          fee={txDetails?.fee}
          feeOptions={feeOptions}
          hideFeeOptions={true}
          hr
        />
        {txDetails?.gasPrice !== undefined ? (
          <SharedDetailRow
            description={t('Gas price')}
            value={txDetails?.gasPrice.toFixed(2) + ' Gwei'}
            hr
          />
        ) : null}
        {txDetails?.gasLimit !== undefined ? (
          <SharedDetailRow
            description={t('Gas limit')}
            value={txDetails?.gasLimit}
            hr
          />
        ) : null}
        {request.tokenApprovalDecodeError ? (
          <Banner
            height={100}
            type={'warning'}
            title={t('Unable to read token approval')}
            description={t(
              'We cannot decode the permission details of this transaction. Approve it only if you fully trust this site.',
            )}
          />
        ) : null}
        {tokenApproval ? (
          <>
            <SharedDetailRow
              description={t('Approval function')}
              value={tokenApproval.functionName}
              secondary
              hr
            />
            {[
              {
                label: t('Token contract'),
                value: request.params.request.params[0].to,
                type: 'approvalContract',
              },
              {
                label:
                  tokenApproval.functionName === 'setApprovalForAll'
                    ? t('Operator')
                    : t('Spender'),
                value: tokenApproval.spender,
                type: 'approvalSpender',
              },
              ...(tokenApproval.owner
                ? [
                    {
                      label: t('Token owner'),
                      value: tokenApproval.owner,
                      type: 'approvalOwner',
                    },
                  ]
                : []),
            ].map(({label, value, type}) => (
              <TouchableOpacity
                key={type}
                accessibilityRole="button"
                accessibilityLabel={t('Copy {{label}}: {{address}}', {
                  label,
                  address: value,
                })}
                disabled={clipboardObj.copied}
                onPress={() => copyToClipboard(value, type)}>
                <SharedDetailRow
                  description={
                    clipboardObj.copied && clipboardObj.type === type
                      ? t('{{label}} (copied)', {label})
                      : t('{{label}} (tap to copy)', {label})
                  }
                  value={value}
                  secondary
                  hr
                />
              </TouchableOpacity>
            ))}
            {tokenApproval.amount !== undefined ? (
              <SharedDetailRow
                description={
                  tokenApproval.functionName === 'increaseAllowance'
                    ? t('Allowance increase (base units)')
                    : tokenApproval.functionName === 'approve'
                    ? t('Amount (base units) / NFT token ID')
                    : t('Allowance (base units)')
                }
                value={tokenApproval.amount}
                secondary
                hr
              />
            ) : null}
            {tokenApproval.approved !== undefined ? (
              <SharedDetailRow
                description={t('Permission')}
                value={
                  tokenApproval.approved
                    ? t('Grant access to all NFTs in this contract')
                    : t('Revoke access to all NFTs in this contract')
                }
                secondary
                hr
              />
            ) : null}
            {tokenApproval.deadline !== undefined ? (
              <SharedDetailRow
                description={t('Permit submission deadline (Unix seconds)')}
                value={tokenApproval.deadline}
                secondary
                hr
              />
            ) : null}
            {tokenApproval.isUnlimited ? (
              <Banner
                height={100}
                type={'warning'}
                title={t('Unlimited token approval')}
                description={
                  tokenApproval.functionName === 'setApprovalForAll'
                    ? t(
                        'This operator can transfer all your NFTs in this contract. Approve only if you fully trust this operator.',
                      )
                    : t(
                        'This value grants unlimited spending for fungible tokens. Approve only if you fully trust this spender.',
                      )
                }
              />
            ) : null}
          </>
        ) : null}
        {tokenTransfer ? (
          <>
            <SharedDetailRow
              description={t('Transfer function')}
              value={tokenTransfer.functionName}
              secondary
              hr
            />
            {tokenTransfer.symbol ? (
              <SharedDetailRow
                description={t('Token')}
                value={tokenTransfer.symbol.toUpperCase()}
                secondary
                hr
              />
            ) : null}
            {[
              {
                label: t('Token contract'),
                value: request.params.request.params[0].to,
                type: 'transferContract',
              },
              ...(tokenTransfer.from
                ? [
                    {
                      label: t('From'),
                      value: tokenTransfer.from,
                      type: 'transferFrom',
                    },
                  ]
                : []),
              {
                label: t('Recipient'),
                value: tokenTransfer.recipient,
                type: 'transferRecipient',
              },
            ].map(({label, value, type}) => (
              <TouchableOpacity
                key={type}
                accessibilityRole="button"
                accessibilityLabel={t('Copy {{label}}: {{address}}', {
                  label,
                  address: value,
                })}
                disabled={clipboardObj.copied}
                onPress={() => copyToClipboard(value, type)}>
                <SharedDetailRow
                  description={
                    clipboardObj.copied && clipboardObj.type === type
                      ? t('{{label}} (copied)', {label})
                      : t('{{label}} (tap to copy)', {label})
                  }
                  value={value}
                  secondary
                  hr
                />
              </TouchableOpacity>
            ))}
            {tokenTransfer.formattedAmount !== undefined ? (
              <SharedDetailRow
                description={t('Amount')}
                value={
                  tokenTransfer.symbol
                    ? `${
                        tokenTransfer.formattedAmount
                      } ${tokenTransfer.symbol.toUpperCase()}`
                    : tokenTransfer.formattedAmount
                }
                secondary
                hr
              />
            ) : null}
            <SharedDetailRow
              description={t('Amount (base units)')}
              value={tokenTransfer.amount}
              secondary
              hr
            />
          </>
        ) : null}
        {request.unknownContractCall &&
        !tokenApproval &&
        !tokenTransfer &&
        !request.tokenApprovalDecodeError ? (
          <Banner
            height={100}
            type={'warning'}
            title={t('Unrecognized contract call')}
            description={t(
              "This request calls a contract method the app can't summarize. The real effect is in the data below — only approve if you trust this site.",
            )}
          />
        ) : null}
        {txDetails?.data ? (
          <>
            <ItemContainer>
              <H7>{t('Encoded Data')}</H7>
              <ClipboardContainer>
                {clipboardObj.copied && clipboardObj.type === 'contractData' ? (
                  <CopiedSvg width={17} />
                ) : null}

                <NoteContainer
                  isDappUri={true}
                  disabled={clipboardObj.copied}
                  onPress={() =>
                    copyToClipboard(txDetails.data!, 'contractData')
                  }>
                  <NoteLabel numberOfLines={1} ellipsizeMode={'tail'}>
                    {txDetails.data}
                  </NoteLabel>
                </NoteContainer>
              </ClipboardContainer>
            </ItemContainer>
            <Hr />
          </>
        ) : null}
        {txDetails?.nonce !== undefined && txDetails?.nonce !== null ? (
          <SharedDetailRow description={'Nonce'} value={txDetails?.nonce} hr />
        ) : null}
        <Amount description={t('SubTotal')} amount={txDetails?.subTotal} />
        <Amount description={t('Total')} amount={txDetails?.total} />
      </DetailsList>
      <SwipeButton
        title={IS_DESKTOP ? t('Approve') : t('Slide to approve')}
        disabled={!txDetails}
        onSwipeComplete={approveCallRequest}
        forceReset={resetSwipeButton}
      />

      <VerifyContextModal
        isVisible={showVerifyContextBottomModal}
        closeModal={closeModal}
        sessionV2={sessionV2}
        onRemovePress={disconnectAccount}
      />
    </ConfirmContainer>
  );
};

export default WalletConnectConfirm;
