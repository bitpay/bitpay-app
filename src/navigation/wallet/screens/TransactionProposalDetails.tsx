import {
  DetailLabel,
  BaseText,
  H7,
  H6,
  HeaderTitle,
  H4,
} from '../../../components/styled/Text';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {StyleSheet, Text, TextProps, View, ViewProps} from 'react-native';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../components/safe-area/SafeAreaView';
import {useNavigation, useRoute} from '@react-navigation/native';
import {RouteProp} from '@react-navigation/core';
import {WalletGroupParamList} from '../WalletGroup';
import {
  useAppDispatch,
  useAppSelector,
  useLatestCallback,
  useLogger,
} from '../../../utils/hooks';
import {
  buildTransactionDetails,
  getDetailsTitle,
  IsMultisigEthInfo,
  IsReceived,
  TxForPaymentFeeEVM,
  TxActions,
  RemoveTxProposal,
  RejectTxProposal,
} from '../../../store/wallet/effects/transactions/transactions';
import {createWalletAddress} from '../../../store/wallet/effects/address/address';
import {useTheme} from '../../../contexts';
import {Hr} from '../../../components/styled/Containers';
import TxDetailsAmount from '../components/TxDetailsAmount';
import {
  IsCustomERCToken,
  IsFiatStableCoin,
} from '../../../store/wallet/utils/currency';
import {TransactionIcons} from '../../../constants/TransactionIcons';
import Button from '../../../components/button/Button';
import MultipleOutputsTx from '../components/MultipleOutputsTx';
import {
  Black,
  Caution,
  LightBlack,
  NeutralSlate,
  SlateDark,
  White,
} from '../../../styles/colors';
import {KeyboardAwareScrollView} from 'react-native-keyboard-aware-scroll-view';
import Banner from '../../../components/banner/Banner';
import Info from '../../../components/icons/info/Info';
import TransactionDetailSkeleton from '../components/TransactionDetailSkeleton';
import {
  getBadgeImg,
  getCurrencyAbbreviation,
  sleep,
} from '../../../utils/helper-methods';
import {GetAmFormatDate, GetAmTimeAgo} from '../../../store/wallet/utils/time';
import SendToPill from '../components/SendToPill';
import SecureLockIcon from '../../../../assets/img/secure-lock.svg';
import {showBottomNotificationModal} from '../../../store/app/app.actions';
import SwipeButton from '../../../components/swipe-button/SwipeButton';
import {
  broadcastTx,
  publishAndSign,
} from '../../../store/wallet/effects/send/send';
import {
  CustomErrorMessage,
  WrongPasswordError,
} from '../components/ErrorMessages';
import {BWCErrorMessage} from '../../../constants/BWCError';
import {BottomNotificationConfig} from '../../../components/modal/bottom-notification/BottomNotification';
import {startUpdateWalletStatus} from '../../../store/wallet/effects/status/status';
import {waitForTargetAmountAndUpdateWallet} from '../../../store/wallet/effects/status/waitForTargetAmountAndUpdateWallet';
import {useTranslation} from 'react-i18next';
import {findWalletById} from '../../../store/wallet/utils/wallet';
import {
  Key,
  TransactionProposal,
  Wallet,
  TSSSigningStatus,
  TSSSigningProgress,
} from '../../../store/wallet/wallet.models';
import {
  ConfirmSubText,
  DetailColumn,
  DetailContainer,
  DetailRow,
  SendingTo,
  SendToPillContainer,
} from './send/confirm/Shared';
import {Analytics} from '../../../store/analytics/analytics.effects';
import {GetPayProDetails} from '../../../store/wallet/effects/paypro/paypro';
import {CurrencyImage} from '../../../components/currency-image/CurrencyImage';
import {useOngoingProcess, usePaymentSent} from '../../../contexts';
import {logManager} from '../../../managers/LogManager';
import {DeviceEventEmitter} from 'react-native';
import {DeviceEmitterEvents} from '../../../constants/device-emitter-events';
import {
  isTSSWallet,
  joinTSSSigningSession,
} from '../../../store/wallet/effects/tss-send/tss-send';
import TSSProgressTracker from '../components/TSSProgressTracker';
import {useTSSCallbacks} from '../../../utils/hooks/useTSSCalbacks';

const styles = StyleSheet.create({
  txpDetailsContainer: {
    flex: 1,
  },
  scrollView: {
    marginTop: 20,
    paddingHorizontal: 12,
  },
  subTitle: {
    fontSize: 14,
    fontWeight: '300',
  },
  timelineContainer: {
    paddingVertical: 15,
  },
  timelineItem: {
    paddingVertical: 10,
  },
  timelineDescription: {
    marginHorizontal: 10,
  },
  timelineBorderLeft: {
    position: 'absolute',
    left: 18,
    width: 1,
    zIndex: -1,
  },
  iconBackground: {
    height: 35,
    width: 35,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txDescriptionMsgContainer: {
    marginVertical: 20,
    justifyContent: 'flex-start',
  },
  txDescriptionMsgText: {
    fontSize: 16,
    marginTop: 10,
    justifyContent: 'flex-start',
  },
  secureLockIcon: {
    marginTop: -2,
  },
});

const TransactionProposalHeaderTitle = ({children}: {children: string}) => (
  <HeaderTitle>{children}</HeaderTitle>
);

const PayProSecureIcon = () => (
  <SecureLockIcon height={18} width={18} style={styles.secureLockIcon} />
);

const TxpDetailsContainer = ({
  style,
  ...rest
}: React.ComponentProps<typeof SafeAreaView>) => (
  <SafeAreaView
    style={[styles.txpDetailsContainer, style]}
    edges={ALL_EDGES}
    {...rest}
  />
);

const ScrollView = ({
  style,
  ...rest
}: React.ComponentProps<typeof KeyboardAwareScrollView>) => (
  <KeyboardAwareScrollView style={[styles.scrollView, style]} {...rest} />
);

const SubTitle = React.forwardRef<Text, TextProps>(({style, ...rest}, ref) => (
  <BaseText ref={ref} style={[styles.subTitle, style]} {...rest} />
));

const TimelineContainer = ({style, ...rest}: ViewProps) => (
  <View style={[styles.timelineContainer, style]} {...rest} />
);

const TimelineItem = ({style, ...rest}: ViewProps) => (
  <View style={[styles.timelineItem, style]} {...rest} />
);

const TimelineDescription = ({style, ...rest}: ViewProps) => (
  <View style={[styles.timelineDescription, style]} {...rest} />
);

const TimelineBorderLeft = ({
  isFirst,
  isLast,
}: {
  isFirst: boolean;
  isLast: boolean;
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.timelineBorderLeft,
        {
          backgroundColor: theme.dark ? LightBlack : NeutralSlate,
          top: isFirst ? 45 : 0,
          bottom: isLast ? 15 : 0,
        },
      ]}
    />
  );
};

const TimelineTime = React.forwardRef<Text, TextProps>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <H7
        ref={ref}
        style={[{color: theme.dark ? White : SlateDark}, style]}
        {...rest}
      />
    );
  },
);

const IconBackground = ({
  style,
  children,
}: {
  style?: React.ComponentProps<typeof View>['style'];
  children?: React.ReactNode;
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.iconBackground,
        {backgroundColor: theme.dark ? Black : White},
        style,
      ]}>
      {children}
    </View>
  );
};

const NumberIcon = ({children}: {children?: React.ReactNode}) => {
  const theme = useTheme();
  return (
    <IconBackground
      style={{backgroundColor: theme.dark ? LightBlack : NeutralSlate}}>
      {children}
    </IconBackground>
  );
};

const TxDescriptionMsgContainer = ({style, ...rest}: ViewProps) => (
  <View style={[styles.txDescriptionMsgContainer, style]} {...rest} />
);

// The description / merchant message is a value (label above it): primary text.
const TxDescriptionMsgText = React.forwardRef<Text, TextProps>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <BaseText
        ref={ref}
        style={[
          styles.txDescriptionMsgText,
          {color: theme.colors.textPrimary},
          style,
        ]}
        {...rest}
      />
    );
  },
);

const TimelineList = ({actions}: {actions: TxActions[]}) => {
  return (
    <>
      {actions.map(
        (
          {type, time, description, by}: TxActions,
          index: number,
          {length}: {length: number},
        ) => {
          return (
            <DetailRow key={index}>
              <TimelineBorderLeft
                isFirst={index === 0}
                isLast={index === length - 1}
              />
              <TimelineItem>
                <DetailRow>
                  {type === 'rejected' ? (
                    <IconBackground>
                      <Info size={35} bgColor={Caution} />
                    </IconBackground>
                  ) : null}

                  {type === 'broadcasted' ? (
                    <IconBackground>
                      {TransactionIcons.broadcast}
                    </IconBackground>
                  ) : null}

                  {type !== 'broadcasted' && type !== 'rejected' ? (
                    <NumberIcon>
                      <H7>{length - index}</H7>
                    </NumberIcon>
                  ) : null}

                  <TimelineDescription>
                    <H7>{description}</H7>
                    {by ? <H7>{by}</H7> : null}
                  </TimelineDescription>
                </DetailRow>
              </TimelineItem>

              <TimelineTime>{GetAmTimeAgo(time * 1000)}</TimelineTime>
            </DetailRow>
          );
        },
      )}
    </>
  );
};

let countDown: NodeJS.Timeout | undefined;

const TransactionProposalDetails = () => {
  // React Compiler opt-out: render reads `Date.now()` (the TSS "older than 10
  // minutes" delete-button check and the TSSProgressTracker `date` fallback,
  // a fresh Date each render). Memoizing would freeze those time-dependent
  // values. Also writes the module-level `countDown` interval handle.
  'use no memo';
  const theme = useTheme();
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const logger = useLogger();
  const navigation = useNavigation();
  const {
    params: {transactionId, walletId, keyId},
  } = useRoute<RouteProp<WalletGroupParamList, 'TransactionProposalDetails'>>();
  const defaultAltCurrency = useAppSelector(({APP}) => APP.defaultAltCurrency);
  const key = useAppSelector(({WALLET}) => WALLET.keys[keyId]) as Key;
  const wallet = findWalletById(key.wallets, walletId) as Wallet;
  const transaction = wallet.pendingTxps.find(txp => txp.id === transactionId);
  const [txp, setTxp] = useState<any>();
  const [payProDetails, setPayProDetails] = useState<any>();
  const [paymentExpired, setPaymentExpired] = useState<boolean>(false);
  const [remainingTimeStr, setRemainingTimeStr] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [payproIsLoading, setPayproIsLoading] = useState(true);
  const [resetSwipeButton, setResetSwipeButton] = useState(false);
  const [lastSigner, setLastSigner] = useState(false);
  const [isForFee, setIsForFee] = useState(false);
  const {showPaymentSent, hidePaymentSent} = usePaymentSent();
  const {showOngoingProcess, hideOngoingProcess} = useOngoingProcess();

  const showErrorMessage = useCallback(
    async (msg: BottomNotificationConfig) => {
      await sleep(500);
      dispatch(showBottomNotificationModal(msg));
    },
    [dispatch],
  );

  const [showTSSProgressModal, setShowTSSProgressModal] = useState(false);
  const [hasSwiped, setHasSwiped] = useState(false);
  const [tssStatus, setTssStatus] = useState<TSSSigningStatus>(
    'waiting_for_cosigners',
  );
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

  const title = getDetailsTitle(transaction, wallet);
  let {currencyAbbreviation, chain, network, tokenAddress} = wallet;
  currencyAbbreviation = currencyAbbreviation.toLowerCase();
  const isTestnet = network === 'testnet';

  useLayoutEffect(() => {
    navigation.setOptions({
      gestureEnabled: false,
      title,
      headerTitle: TransactionProposalHeaderTitle,
    });
  }, [navigation, title]);

  const init = useLatestCallback(async () => {
    try {
      if (!transaction) {
        navigation.goBack();
        return;
      }
      const _transaction = await dispatch(
        buildTransactionDetails({
          transaction,
          wallet,
          defaultAltCurrencyIsoCode: defaultAltCurrency.isoCode,
        }),
      );
      setTxp(_transaction);
      if (_transaction.actions) {
        setLastSigner(
          _transaction.actions.filter((a: any) => a?.type === 'accept')
            .length ===
            (_transaction.requiredSignatures as number) - 1,
        );
      }
      setIsForFee(
        _transaction.action !== 'received' &&
          TxForPaymentFeeEVM(
            wallet.currencyAbbreviation,
            transaction.coin,
            transaction.chain,
            Number(transaction.amount),
          ),
      );
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      const e = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error('[TransactionProposalDetails] ', e);
    }
  });

  const paymentTimeControl = (expires: string): void => {
    const expirationTime = Math.floor(new Date(expires).getTime() / 1000);
    setPaymentExpired(false);
    setExpirationTime(expirationTime);

    // Only called from the async checkPayPro handler, never during render.
    // eslint-disable-next-line react-hooks/globals -- see 'use no memo' above
    countDown = setInterval(() => {
      setExpirationTime(expirationTime, countDown);
    }, 1000);
  };

  const setExpirationTime = (
    expirationTime: number,
    interval?: NodeJS.Timeout,
  ): void => {
    const now = Math.floor(Date.now() / 1000);

    if (now > expirationTime) {
      setPaymentExpired(true);
      setRemainingTimeStr(t('Expired'));
      if (interval) {
        clearInterval(interval);
      }
      return;
    }
    const totalSecs = expirationTime - now;
    const m = Math.floor(totalSecs / 60);
    const s = totalSecs % 60;
    setRemainingTimeStr(('0' + m).slice(-2) + ':' + ('0' + s).slice(-2));
  };

  const checkPayPro = useLatestCallback(async () => {
    try {
      setPayproIsLoading(true);
      showOngoingProcess('FETCHING_PAYMENT_INFO');
      const address = (await dispatch<Promise<string>>(
        createWalletAddress({wallet: wallet, newAddress: false}),
      )) as string;
      const payload = {
        address,
      };
      const _payProDetails = await dispatch(
        GetPayProDetails({
          paymentUrl: txp.payProUrl,
          coin: txp.coin,
          chain: txp.chain,
          payload,
        }),
      );
      paymentTimeControl(_payProDetails.expires);
      setPayProDetails(_payProDetails);
      setPayproIsLoading(false);
      hideOngoingProcess();
    } catch (err) {
      setPayproIsLoading(false);
      await sleep(1000);
      hideOngoingProcess();
      logger.warn('Error fetching this invoice: ' + BWCErrorMessage(err));
      await sleep(600);
      await dispatch(
        showBottomNotificationModal(
          CustomErrorMessage({
            errMsg: BWCErrorMessage(err),
            title: t('Error fetching this invoice'),
          }),
        ),
      );
    }
  });

  const broadcastTxp = async (proposal: TransactionProposal) => {
    showOngoingProcess('BROADCASTING_TXP');

    try {
      logger.debug('Trying to broadcast Txp');
      const broadcastedTx = await broadcastTx(wallet, proposal);
      logger.debug(`Transaction broadcasted: ${broadcastedTx.txid}`);
      const {fee, amount} = broadcastedTx as {
        fee: number | string;
        amount: number | string;
      };
      const targetAmount = wallet.balance.sat - (Number(fee) + Number(amount));
      setTimeout(() => {
        DeviceEventEmitter.emit(DeviceEmitterEvents.SET_REFRESHING, true);
        dispatch(
          waitForTargetAmountAndUpdateWallet({
            key,
            wallet,
            targetAmount,
          }),
        );
      }, 3000);
      await sleep(300);
      hideOngoingProcess();
      showPaymentSent({
        onCloseModal,
        title: lastSigner ? t('Payment Sent') : t('Payment Accepted'),
      });
      await sleep(1000);
      navigation.goBack();
    } catch (err: any) {
      logger.error(
        `Could not broadcast Txp. Coin: ${proposal.coin} - Chain: ${proposal.chain} - Network: ${wallet.network} - Raw: ${proposal.raw}`,
      );
      let msg: string = t('Could not broadcast payment');
      if (typeof err?.message === 'string') {
        msg = msg + `: ${err.message}`;
      }
      await sleep(1000);
      hideOngoingProcess();
      await sleep(600);
      await dispatch(
        showBottomNotificationModal(
          CustomErrorMessage({
            errMsg: msg,
            title: t('Error'),
          }),
        ),
      );
    }
  };

  const removePaymentProposal = async () => {
    try {
      dispatch(
        showBottomNotificationModal({
          type: 'warning',
          title: t('Warning!'),
          message: t('Are you sure you want to delete this transaction?'),
          enableBackdropDismiss: true,
          actions: [
            {
              text: t('DELETE'),
              action: async () => {
                try {
                  await RemoveTxProposal(wallet, txp);
                } catch (err) {
                  const errMsg =
                    err instanceof Error ? err.message : String(err);
                  logManager.warn(
                    `[removePaymentProposal] TxP may already be removed on server: ${errMsg}`,
                  );
                }
                dispatch(startUpdateWalletStatus({key, wallet, force: true}));
                navigation.goBack();
              },
              primary: true,
            },
            {
              text: t('CANCEL'),
              action: () => {},
            },
          ],
        }),
      );
    } catch (err) {
      const e = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error('[removePaymentProposal] ', e);
    }
  };

  const rejectPaymentProposal = async () => {
    try {
      dispatch(
        showBottomNotificationModal({
          type: 'warning',
          title: t('Warning!'),
          message: t('Are you sure you want to reject this transaction?'),
          enableBackdropDismiss: true,
          actions: [
            {
              text: t('REJECT'),
              action: async () => {
                await RejectTxProposal(wallet, txp);
                dispatch(startUpdateWalletStatus({key, wallet, force: true}));
                navigation.goBack();
              },
              primary: true,
            },
            {
              text: t('CANCEL'),
              action: () => {},
            },
          ],
        }),
      );
    } catch (err) {
      const e = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error('[rejectPaymentProposal] ', e);
    }
  };

  const joinTSSSigning = async () => {
    logManager.debug(
      `[TxpDetails] Joining TSS signing session for txp: ${txp.id}`,
    );
    const result = await dispatch(
      joinTSSSigningSession({
        key,
        wallet,
        txp,
        callbacks: tssCallbacks,
        setShowTSSProgressModal,
      }),
    );

    // Update wallet status
    const {fee, amount} = result as {
      fee: number | string;
      amount: number | string;
    };
    const targetAmount = wallet.balance.sat - (Number(fee) + Number(amount));
    setTimeout(() => {
      DeviceEventEmitter.emit(DeviceEmitterEvents.SET_REFRESHING, true);
      dispatch(
        waitForTargetAmountAndUpdateWallet({
          key,
          wallet,
          targetAmount,
        }),
      );
    }, 3000);

    showPaymentSent({
      onCloseModal,
      title: lastSigner ? t('Payment Sent') : t('Payment Accepted'),
    });

    await sleep(1000);
    navigation.goBack();
  };

  const onSwipeComplete = async () => {
    try {
      if (isTSSWallet(wallet)) {
        setHasSwiped(true);
        await joinTSSSigning();
        return;
      }

      await sleep(400);
      await dispatch(
        publishAndSign({
          txp,
          key,
          wallet,
        }),
      );
      dispatch(
        Analytics.track('Sent Crypto', {
          context: 'Transaction Proposal Details',
          coin: currencyAbbreviation || '',
        }),
      );
      showPaymentSent({
        onCloseModal,
        title: lastSigner ? t('Payment Sent') : t('Payment Accepted'),
      });
      await sleep(1000);
      navigation.goBack();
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

  const onCloseModal = async () => {
    hidePaymentSent();
  };

  useEffect(() => {
    init();
  }, [init, transaction, wallet]);

  useEffect(() => {
    if (txp?.payProUrl) {
      checkPayPro();
    }
  }, [checkPayPro, txp]);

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
    return () => {
      if (countDown) {
        clearInterval(countDown);
      }
    };
  }, []);
  return (
    <TxpDetailsContainer>
      {isLoading ? (
        <TransactionDetailSkeleton />
      ) : txp ? (
        <ScrollView>
          <>
            {!isForFee ? (
              <TxDetailsAmount
                amountStr={txp.amountStr}
                isFiatStableCoin={IsFiatStableCoin(
                  currencyAbbreviation,
                  chain,
                  tokenAddress,
                )}
              />
            ) : null}

            {!IsCustomERCToken(tokenAddress, chain) && !isForFee ? (
              <SubTitle>
                {!txp.fiatRateStr
                  ? '...'
                  : isTestnet
                  ? t('Test Only - No Value')
                  : txp.fiatRateStr}
              </SubTitle>
            ) : null}

            {isForFee ? <H4>{t('Interaction with contract')}</H4> : null}
          </>

          {txp.removed ? (
            <Banner
              type={'info'}
              height={60}
              description={t('The payment was removed by creator.')}
            />
          ) : null}

          {txp.status === 'broadcasted' ? (
            <Banner
              type={'success'}
              height={60}
              description={t('Payment was successfully sent.')}
            />
          ) : null}

          {txp.status === 'rejected' ? (
            <Banner
              type={'success'}
              height={60}
              description={t('Payment Rejected.')}
            />
          ) : null}

          {txp.status === 'accepted' &&
          (!txp.payProUrl ||
            (payProDetails && !payproIsLoading && !paymentExpired)) ? (
            <>
              <Banner
                type={'info'}
                height={60}
                description={t('Payment accepted, but not yet broadcasted.')}
              />
              <Button
                testID="txp-details-broadcast-payment-button"
                accessibilityLabel={t('Broadcast Payment')}
                onPress={() => {
                  broadcastTxp(txp);
                }}
                buttonType={'link'}>
                {t('Broadcast Payment')}
              </Button>
            </>
          ) : null}

          {!isTSSWallet(wallet) &&
          ((!txp.removed && txp.canBeRemoved) ||
            (txp.status === 'accepted' && !txp.broadcastedOn)) ? (
            <>
              {!txp.payProUrl && wallet.credentials.n > 1 ? (
                <Banner
                  height={110}
                  type={'info'}
                  description={t(
                    '* A payment proposal can be deleted if 1) you are the creator, and no other copayer has signed, or 2) 10 minutes have passed since the proposal was created.',
                  )}
                />
              ) : null}
              {txp.payProUrl &&
              !payproIsLoading &&
              (!payProDetails || paymentExpired) ? (
                <Banner
                  type={'warning'}
                  description={t(
                    'Your payment proposal expired or was rejected by the receiver. Please, delete it and try again.',
                  )}
                />
              ) : null}
              <Button
                testID="txp-details-delete-proposal-button"
                accessibilityLabel={t('Delete proposal')}
                style={{marginTop: 10}}
                onPress={removePaymentProposal}
                buttonType={'link'}
                buttonStyle={'danger'}>
                {t('Delete payment proposal')}
              </Button>
            </>
          ) : null}

          {isTSSWallet(wallet) ? (
            <>
              {(txp.creatorId === wallet.credentials.copayerId ||
                // eslint-disable-next-line react-hooks/purity -- see 'use no memo' above
                Math.floor(Date.now() / 1000) - txp.createdOn > 10 * 60) &&
                !key.isReadOnly && (
                  <Button
                    testID="txp-details-tss-delete-proposal-button"
                    accessibilityLabel={t('Delete proposal')}
                    style={{marginTop: 10}}
                    onPress={removePaymentProposal}
                    buttonType={'link'}
                    buttonStyle={'danger'}>
                    {t('Delete payment proposal')}
                  </Button>
                )}
            </>
          ) : null}

          {!txp.removed &&
          txp.pendingForUs &&
          !paymentExpired &&
          !txp.multisigContractAddress &&
          wallet.credentials.n > 1 ? (
            <Button
              testID="txp-details-reject-proposal-button"
              accessibilityLabel={t('Reject proposal')}
              onPress={rejectPaymentProposal}
              buttonType={'link'}
              buttonStyle={'danger'}>
              {t('Reject Payment Proposal')}
            </Button>
          ) : null}

          <DetailContainer>
            <H6>{t('DETAILS')}</H6>
          </DetailContainer>
          {!isTSSWallet(wallet) && <Hr />}

          {isTSSWallet(wallet) && transaction && (
            <TSSProgressTracker
              status={tssStatus}
              progress={tssProgress}
              createdBy={wallet.walletName || 'You'}
              date={
                new Date(
                  // eslint-disable-next-line react-hooks/purity -- see 'use no memo' above
                  (txp.createdOn ?? txp.time ?? Date.now() / 1000) * 1000,
                )
              }
              wallet={wallet}
              copayers={tssCopayers}
              onCopayersInitialized={setTssCopayers}
              isModalVisible={showTSSProgressModal}
              onModalVisibilityChange={setShowTSSProgressModal}
              txpCreatorId={transaction.creatorId}
              hideTracker={!hasSwiped}
            />
          )}

          {txp.nonce ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Nonce')}</DetailLabel>
                  <H7>{txp.nonce}</H7>
                </DetailRow>
              </DetailContainer>
              <Hr />
            </>
          ) : null}

          {txp.feeStr && !IsReceived(txp.action) ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Miner fee')}</DetailLabel>
                  <DetailColumn>
                    <H6>{txp.feeStr}</H6>
                    {/* Lines under the fee value: supporting text, as on the confirm screen. */}
                    {!isTestnet ? (
                      <ConfirmSubText>
                        {txp.feeFiatStr}{' '}
                        {txp.feeRateStr
                          ? '(' +
                            txp.feeRateStr +
                            ' ' +
                            t('of total amount') +
                            ')'
                          : null}
                      </ConfirmSubText>
                    ) : (
                      <SubTitle style={{color: theme.colors.textSecondary}}>
                        {t('Test Only - No Value')}
                      </SubTitle>
                    )}
                  </DetailColumn>
                </DetailRow>
              </DetailContainer>
              <Hr />
            </>
          ) : null}

          {txp.payProUrl ? (
            <SendingTo
              recipient={{
                recipientName: txp.payProUrl
                  .replace('https://', '')
                  .split('/')[0],
                img: PayProSecureIcon,
              }}
              hr
            />
          ) : (
            <MultipleOutputsTx tx={txp} tokenAddress={wallet.tokenAddress} />
          )}

          <>
            <DetailContainer>
              <DetailRow>
                <DetailLabel>{t('Sending from')}</DetailLabel>
                <SendToPillContainer>
                  <SendToPill
                    icon={
                      <CurrencyImage
                        img={wallet.img}
                        size={18}
                        badgeUri={getBadgeImg(
                          getCurrencyAbbreviation(
                            wallet.currencyAbbreviation,
                            wallet.chain,
                          ),
                          wallet.chain,
                        )}
                      />
                    }
                    description={
                      wallet.walletName || wallet.credentials.walletName
                    }
                  />
                </SendToPillContainer>
              </DetailRow>
            </DetailContainer>
            <Hr />
          </>

          {txp.creatorName ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Created by')}</DetailLabel>
                  <H7>{txp.creatorName}</H7>
                </DetailRow>
              </DetailContainer>
              <Hr />
            </>
          ) : null}

          <DetailContainer>
            <DetailRow>
              <DetailLabel>{t('Date')}</DetailLabel>
              <H7>
                {GetAmFormatDate((txp.ts || txp.createdOn || txp.time) * 1000)}
              </H7>
            </DetailRow>
          </DetailContainer>

          <Hr />

          {txp.message &&
          (!payProDetails || payProDetails.memo !== txp.message) ? (
            <>
              <TxDescriptionMsgContainer>
                <DetailLabel>{t('Tx Description')}</DetailLabel>
                <TxDescriptionMsgText>{txp.message}</TxDescriptionMsgText>
              </TxDescriptionMsgContainer>
              <Hr />
            </>
          ) : null}

          {payProDetails ? (
            <>
              <DetailContainer>
                <H6>{t('Payment request')}</H6>
              </DetailContainer>
              <Hr />
              {paymentExpired ? (
                <DetailContainer>
                  <DetailRow>
                    <DetailLabel>{t('Expired')}</DetailLabel>
                    <H7>
                      {GetAmTimeAgo(new Date(payProDetails.expires).getTime())}
                    </H7>
                  </DetailRow>
                </DetailContainer>
              ) : (
                <DetailContainer>
                  <DetailRow>
                    <DetailLabel>{t('Expires')}</DetailLabel>
                    <H7>{remainingTimeStr}</H7>
                  </DetailRow>
                </DetailContainer>
              )}

              {payProDetails.memo ? (
                <>
                  <Hr />
                  <TxDescriptionMsgContainer>
                    <DetailLabel>{t('Merchant Message')}</DetailLabel>
                    <TxDescriptionMsgText>
                      {payProDetails.memo}
                    </TxDescriptionMsgText>
                  </TxDescriptionMsgContainer>
                </>
              ) : null}
              <Hr />
            </>
          ) : null}

          {!IsMultisigEthInfo(wallet) && txp.actionsList?.length ? (
            <>
              <TimelineContainer>
                <DetailContainer>
                  <H6>{t('Timeline')}</H6>
                </DetailContainer>

                <TimelineList actions={txp.actionsList} />
              </TimelineContainer>

              <Hr />
            </>
          ) : null}
        </ScrollView>
      ) : null}

      {txp &&
      !txp.removed &&
      txp.pendingForUs &&
      !key.isReadOnly &&
      (!txp.payProUrl ||
        (payProDetails && !payproIsLoading && !paymentExpired)) ? (
        <SwipeButton
          title={
            isTSSWallet(wallet)
              ? t('Slide to send')
              : lastSigner
              ? t('Slide to send')
              : t('Slide to accept')
          }
          forceReset={resetSwipeButton}
          onSwipeComplete={onSwipeComplete}
        />
      ) : null}
    </TxpDetailsContainer>
  );
};

export default TransactionProposalDetails;
