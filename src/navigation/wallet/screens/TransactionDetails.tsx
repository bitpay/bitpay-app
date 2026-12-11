import {
  DetailLabel,
  BaseText,
  H7,
  H6,
  HeaderTitle,
  Link,
  H4,
} from '../../../components/styled/Text';
import React, {useEffect, useLayoutEffect, useState} from 'react';
import {
  DeviceEventEmitter,
  StyleSheet,
  Text,
  TextProps,
  View,
  ViewProps,
} from 'react-native';
import {SafeAreaView} from '../../../components/safe-area/SafeAreaView';
import {useNavigation, useRoute} from '@react-navigation/native';
import {RouteProp} from '@react-navigation/core';
import {WalletGroupParamList} from '../WalletGroup';
import {useAppDispatch, useAppSelector, useLogger} from '../../../utils/hooks';
import {
  buildTransactionDetails,
  EditTxNote,
  getDetailsTitle,
  IsMoved,
  IsMultisigEthInfo,
  IsReceived,
  IsSent,
  IsShared,
  TxForPaymentFeeEVM,
  TxActions,
  IsTSSShared,
} from '../../../store/wallet/effects/transactions/transactions';
import {useTheme} from '../../../contexts';
import {ActiveOpacity, Hr} from '../../../components/styled/Containers';
import {
  GetBlockExplorerLink,
  GetBlockExplorerUrl,
  IsCustomERCToken,
  IsFiatStableCoin,
} from '../../../store/wallet/utils/currency';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import TxDetailsAmount from '../components/TxDetailsAmount';
import {TransactionIcons} from '../../../constants/TransactionIcons';
import Button from '../../../components/button/Button';
import {openUrlWithInAppBrowser} from '../../../store/app/app.effects';
import Clipboard from '@react-native-clipboard/clipboard';
import MultipleOutputsTx from '../components/MultipleOutputsTx';
import {URL} from '../../../constants';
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
import {getContactObj, sleep} from '../../../utils/helper-methods';
import {GetAmFormatDate} from '../../../store/wallet/utils/time';
import {
  createProposalAndBuildTxDetails,
  getTx,
  handleCreateTxProposalError,
} from '../../../store/wallet/effects/send/send';
import {showBottomNotificationModal} from '../../../store/app/app.actions';
import {FromBaseUnits} from '../../../store/wallet/effects/amount/amount';
import {
  Recipient,
  TransactionDetailsBuilt,
  TransactionOptionsContext,
  Wallet,
} from '../../../store/wallet/wallet.models';
import CopiedSvg from '../../../../assets/img/copied-success.svg';
import {useTranslation} from 'react-i18next';
import {TxDescription} from './send/confirm/TxDescription';
import {SUPPORTED_VM_TOKENS} from '../../../constants/currencies';
import {
  ConfirmSubText,
  DetailColumn,
  DetailContainer,
  DetailRow,
} from './send/confirm/Shared';
import {RootState} from '../../../store';
import {getDecodedTransactionsByHash} from '../../../store/moralis/moralis.effects';
import {
  LabelTip,
  LabelTipText,
} from '../../tabs/settings/external-services/styled/ExternalServicesDetails';
import {logManager} from '../../../managers/LogManager';
import {findWalletById} from '../../../store/wallet/utils/wallet';
import {
  DeviceEmitterEvents,
  WalletLoadHistoryTarget,
} from '../../../constants/device-emitter-events';

const styles = StyleSheet.create({
  txsDetailsContainer: {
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
  verticalSpace: {
    marginVertical: 10,
  },
  transactionIdText: {
    maxWidth: 150,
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
  detailLink: {
    fontSize: 16,
    fontStyle: 'normal',
    fontWeight: '500',
  },
  copyImgContainer: {
    justifyContent: 'center',
    marginRight: 5,
  },
  copyTransactionId: {
    flexDirection: 'row',
  },
});

const TxsDetailsContainer = ({
  style,
  ...rest
}: React.ComponentProps<typeof SafeAreaView>) => (
  <SafeAreaView style={[styles.txsDetailsContainer, style]} {...rest} />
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

const VerticalSpace = ({style, ...rest}: ViewProps) => (
  <View style={[styles.verticalSpace, style]} {...rest} />
);

const TransactionIdText = React.forwardRef<Text, TextProps>(
  ({style, ...rest}, ref) => (
    <H7 ref={ref} style={[styles.transactionIdText, style]} {...rest} />
  ),
);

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
  style?: ViewProps['style'];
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

const DetailLink = React.forwardRef<Text, TextProps>(
  ({style, ...rest}, ref) => (
    <Link ref={ref} style={[styles.detailLink, style]} {...rest} />
  ),
);

const CopyImgContainer = ({style, ...rest}: ViewProps) => (
  <View style={[styles.copyImgContainer, style]} {...rest} />
);

const CopyTransactionId: React.FC<
  React.ComponentProps<typeof TouchableOpacity>
> = ({style, ...rest}) => (
  <TouchableOpacity style={[styles.copyTransactionId, style]} {...rest} />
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

              <TimelineTime>{GetAmFormatDate(time * 1000)}</TimelineTime>
            </DetailRow>
          );
        },
      )}
    </>
  );
};

type TransactionDetailsContentProps = {
  transaction: any;
  wallet: Wallet;
  historyTarget: WalletLoadHistoryTarget;
};

const TransactionDetailsContent = ({
  transaction,
  wallet,
  historyTarget,
}: TransactionDetailsContentProps) => {
  // React Compiler opt-out: saveTxDescription intentionally mutates the
  // `transaction` prop in place (note/uiDescription) so the shared history
  // object reflects the edit; the compiler assumes props are immutable.
  'use no memo';
  const theme = useTheme();
  const logger = useLogger();
  const defaultAltCurrency = useAppSelector(({APP}) => APP.defaultAltCurrency);
  const contacts = useAppSelector(({CONTACT}: RootState) => CONTACT.list);
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const navigation = useNavigation();
  const [txs, setTxs] = useState<TransactionDetailsBuilt>();
  const [txDescription, setTxDescription] = useState<string>();
  const [isForFee, setIsForFee] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [failStatus, setFailStatus] = useState<{
    showFailStatus: boolean;
    failStatusMsg: string | undefined;
  }>({
    showFailStatus: false,
    failStatusMsg: undefined,
  });
  const title = getDetailsTitle(transaction, wallet);
  let {
    currencyAbbreviation,
    network,
    chain,
    tokenAddress,
    credentials: {walletId},
  } = wallet;
  currencyAbbreviation = currencyAbbreviation.toLowerCase();
  const isTestnet = network === 'testnet';

  useLayoutEffect(() => {
    navigation.setOptions({
      gestureEnabled: false,
      headerTitle: () => <HeaderTitle>{title}</HeaderTitle>,
    });
  }, [navigation, title]);

  const init = async () => {
    try {
      const _transaction = await dispatch(
        buildTransactionDetails({
          transaction,
          wallet,
          defaultAltCurrencyIsoCode: defaultAltCurrency.isoCode,
        }),
      );

      if (
        _transaction.customData?.service === 'thorswap' &&
        !!_transaction.confirmations &&
        _transaction.confirmations > 0
      ) {
        try {
          if (_transaction.txid && chain) {
            logger.debug(
              'Trying to getDecodedTransactionsByHash with: ' +
                JSON.stringify({
                  chain: chain,
                  transactionHash: _transaction.txid,
                }),
            );
            const decodedTxDetails: any = await dispatch(
              getDecodedTransactionsByHash({
                chain: chain,
                transactionHash: _transaction.txid,
              }),
            );

            if (decodedTxDetails?.logs && decodedTxDetails.logs.length === 0) {
              const description = t(
                'The internal transaction failed, probably due to an error in the execution of the contract.',
              );
              setFailStatus({
                showFailStatus: true,
                failStatusMsg: `${
                  decodedTxDetails.to_address_label
                    ? decodedTxDetails.to_address_label + ': '
                    : ''
                }${description}`,
              });
            }
          }
        } catch (err: any) {
          const error =
            err?.message && typeof err.message === 'string'
              ? err.message
              : JSON.stringify(err);
          logger.debug(
            'Error trying to getDecodedTransactionsByHash. Continue anyways. Error: ' +
              error,
          );
        }
      }

      setTxs(_transaction);
      setTxDescription(_transaction.txDescription);
      setIsForFee(
        transaction.action !== 'received' &&
          TxForPaymentFeeEVM(
            wallet.currencyAbbreviation,
            transaction.coin,
            transaction.chain,
            transaction.amount,
          ),
      );
      await sleep(500);
      setIsLoading(false);
    } catch (err) {
      await sleep(500);
      setIsLoading(false);
      const e = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error('[TransactionDetails] ', e);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async mount-time load; state is only set after awaits
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount to load the transaction details
  }, []);

  const speedup = async () => {
    try {
      const txp = await getTx(wallet, transaction.proposalId); // only way to get actual inputs and ouputs
      const toAddress = transaction.outputs[0].address;

      const contact = getContactObj(
        contacts,
        toAddress,
        currencyAbbreviation,
        network,
        chain,
      );

      const recipient = contact
        ? {...contact, ...{type: 'contact'}}
        : {
            address: toAddress,
          };

      let recipientList: Recipient[] | undefined;
      if (transaction.hasMultiplesOutputs) {
        recipientList = [];
        txp.outputs.forEach((output: any) => {
          recipientList!.push({
            address: output.toAddress,
            amount: dispatch(
              FromBaseUnits(
                output.amount,
                currencyAbbreviation,
                chain,
                tokenAddress,
              ),
            ),
          });
        });
      }
      const tx = {
        wallet,
        walletId,
        context: 'fromReplaceByFee' as TransactionOptionsContext,
        amount: dispatch(
          FromBaseUnits(
            transaction.amount,
            currencyAbbreviation,
            chain,
            tokenAddress,
          ),
        ),
        toAddress,
        currencyAbbreviation,
        network,
        inputs: txp.inputs,
        recipientList,
        feeLevel: 'priority',
        recipient,
        message: txp.message,
      };

      const {txDetails, txp: newTxp} = await dispatch(
        createProposalAndBuildTxDetails(tx),
      );

      navigation.navigate('Confirm', {
        wallet,
        recipient,
        recipientList,
        txp: newTxp,
        txDetails,
        amount: tx.amount,
        speedup: true,
      });
    } catch (err: any) {
      const [errorMessageConfig] = await Promise.all([
        dispatch(handleCreateTxProposalError(err)),
        sleep(400),
      ]);
      dispatch(
        showBottomNotificationModal({
          ...errorMessageConfig,
          enableBackdropDismiss: true,
        }),
      );
    }
  };

  const [copied, setCopied] = useState(false);

  const copyText = (text: string) => {
    if (!copied) {
      Clipboard.setString(text);
      setCopied(true);
    }
  };

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => {
      setCopied(false);
    }, 1000);

    return () => clearTimeout(timer);
  }, [copied]);

  const goToBlockchain = () => {
    let url = GetBlockExplorerUrl(network, chain);
    switch (currencyAbbreviation) {
      case 'doge':
        url =
          network === 'livenet'
            ? `https://${url}dogecoin/transaction/${txs?.txid}`
            : `https://${url}tx/DOGETEST/${txs?.txid}`;
        break;
      default:
        url = GetBlockExplorerLink(network, chain, `tx/${txs?.txid}`);
    }

    dispatch(openUrlWithInAppBrowser(url));
  };

  const saveTxDescription = async (newTxDescription: string) => {
    if (!txs?.txid) {
      logManager.error('[EditTxNote] There is no txid present');
      return;
    }

    try {
      await EditTxNote(wallet, {txid: txs.txid, body: newTxDescription});
      // eslint-disable-next-line react-hooks/immutability -- see 'use no memo' above
      transaction.note = {
        body: newTxDescription,
      };
      transaction.uiDescription = newTxDescription;
      setTxDescription(newTxDescription);
      DeviceEventEmitter.emit(
        DeviceEmitterEvents.WALLET_LOAD_HISTORY,
        historyTarget,
      );
    } catch (err) {
      const e = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error('[EditTxNote] ', e);
    }
  };

  return (
    <TxsDetailsContainer>
      {isLoading ? (
        <TransactionDetailSkeleton />
      ) : txs ? (
        <ScrollView
          keyboardShouldPersistTaps={'handled'}
          extraScrollHeight={80}>
          <>
            {!isForFee ? (
              <TxDetailsAmount
                amountStr={txs.amountStr}
                isFiatStableCoin={IsFiatStableCoin(
                  currencyAbbreviation,
                  chain,
                  tokenAddress,
                )}
              />
            ) : null}

            {!IsCustomERCToken(tokenAddress, chain) && !isForFee ? (
              <SubTitle>
                {!txs.fiatRateStr
                  ? '...'
                  : isTestnet
                  ? t('Test Only - No Value')
                  : txs.fiatRateStr}
              </SubTitle>
            ) : null}

            {isForFee ? <H4>{t('Interaction with contract')}</H4> : null}
          </>

          {/* --------- Info ----------------*/}
          {SUPPORTED_VM_TOKENS.includes(chain) && txs.error ? (
            <Banner
              type={'error'}
              title={t('Warning!')}
              description={t('Error encountered during contract execution ()', {
                error: txs.error,
              })}
            />
          ) : null}

          {currencyAbbreviation === 'btc' &&
          (IsReceived(txs.action) || IsMoved(txs.action)) &&
          txs.lowAmount ? (
            <Banner
              type={'warning'}
              title={t('Amount Too Low To Spend')}
              description={t(
                'This transaction amount is too small compared to current Bitcoin network fees.',
              )}
              link={{
                text: t('Learn More'),
                onPress: () => {
                  dispatch(openUrlWithInAppBrowser(URL.HELP_LOW_AMOUNT));
                },
              }}
            />
          ) : null}

          {currencyAbbreviation === 'btc' &&
          (!txs.customData?.service ||
            !['changelly', 'thorswap', 'moonpaySwap'].includes(
              txs.customData.service,
            )) && // It is not advisable to accelerate transactions that involve Swap operations.
          (IsSent(txs.action) || IsMoved(txs.action)) &&
          (!txs.confirmations || txs.confirmations === 0) ? (
            <Banner
              type={'info'}
              title={t('RBF transaction')}
              description={t(
                'This transaction can be accelerated using a higher fee.',
              )}
              link={{
                text: t('Speed Up'),
                onPress: speedup,
              }}
            />
          ) : null}

          {IsReceived(txs.action) && txs.lowFee ? (
            <Banner
              type={'error'}
              title={t('Low Fee')}
              description={t(
                'This transaction may take time to confirm or be dropped due to the low fee set by the sender.',
              )}
            />
          ) : null}
          {/* ------------------------------------------- */}

          <DetailContainer>
            <H6>{t('DETAILS')}</H6>
          </DetailContainer>
          <Hr />

          {txs.feeStr && !IsReceived(txs.action) ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Miner fee')}</DetailLabel>
                  <DetailColumn>
                    <H6>{txs.feeStr}</H6>
                    {/* Lines under the fee value: supporting text, as on the confirm screen. */}
                    {!isTestnet ? (
                      <ConfirmSubText>
                        {txs.feeFiatStr}{' '}
                        {txs.feeRateStr
                          ? '(' +
                            txs.feeRateStr +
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
                    {txs.feeRate ? (
                      <SubTitle style={{color: theme.colors.textSecondary}}>
                        {t('Fee rate: ') + txs.feeRate}
                      </SubTitle>
                    ) : null}
                  </DetailColumn>
                </DetailRow>
              </DetailContainer>
              <Hr />
            </>
          ) : null}

          {IsSent(txs.action) ? (
            <MultipleOutputsTx tx={txs} tokenAddress={wallet.tokenAddress} />
          ) : null}

          {txs.creatorName && (IsShared(wallet) || IsTSSShared(wallet)) ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Created by')}</DetailLabel>

                  <H7>{txs.creatorName}</H7>
                </DetailRow>
              </DetailContainer>
              <Hr />
            </>
          ) : null}

          {txs.ts || txs.createdOn || txs.time ? (
            <DetailContainer>
              <DetailRow>
                <DetailLabel>{t('Date')}</DetailLabel>
                <H7>
                  {GetAmFormatDate(
                    (txs.ts || txs.createdOn || txs.time)! * 1000,
                  )}
                </H7>
              </DetailRow>
            </DetailContainer>
          ) : null}

          <Hr />

          {txs.nonce ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Nonce')}</DetailLabel>
                  <H7>{txs.nonce}</H7>
                </DetailRow>
              </DetailContainer>
              <Hr />
            </>
          ) : null}

          <DetailContainer>
            <DetailRow>
              <DetailLabel>{t('Confirmations')}</DetailLabel>
              <DetailColumn>
                {!txs.confirmations ? (
                  <TouchableOpacity
                    activeOpacity={ActiveOpacity}
                    testID="transaction-details-unconfirmed-link"
                    accessibilityLabel={t(
                      'Learn about unconfirmed transactions',
                    )}
                    onPress={() => {
                      dispatch(
                        openUrlWithInAppBrowser(URL.HELP_TXS_UNCONFIRMED),
                      );
                    }}>
                    <DetailLink>{t('Unconfirmed')}?</DetailLink>
                  </TouchableOpacity>
                ) : null}
                {!!txs.confirmations && !txs.safeConfirmed ? (
                  <H7>{txs.confirmations}</H7>
                ) : null}
                {txs.safeConfirmed ? <H7>{txs.safeConfirmed}</H7> : null}
              </DetailColumn>
            </DetailRow>
          </DetailContainer>

          <Hr />

          {!!txs.confirmations && failStatus.showFailStatus ? (
            <>
              <DetailContainer>
                <DetailRow>
                  <DetailLabel>{t('Status')}</DetailLabel>
                  <DetailColumn>
                    <H7 style={{color: Caution}}>{t('Fail')}</H7>
                  </DetailColumn>
                </DetailRow>

                <LabelTip type="warn" style={{marginTop: 20}}>
                  <LabelTipText>{failStatus.failStatusMsg}</LabelTipText>
                </LabelTip>
              </DetailContainer>

              <Hr />
            </>
          ) : null}

          <DetailContainer>
            <DetailRow>
              <DetailLabel>{t('Transaction ID')}</DetailLabel>

              <CopyTransactionId
                testID="transaction-details-copy-txid-button"
                accessibilityLabel={t('Copy transaction ID')}
                onPress={() => copyText(txs.txid!)}>
                <CopyImgContainer>
                  {copied ? <CopiedSvg width={17} /> : null}
                </CopyImgContainer>
                <TransactionIdText numberOfLines={1} ellipsizeMode={'tail'}>
                  {txs.txid}
                </TransactionIdText>
              </CopyTransactionId>
            </DetailRow>
          </DetailContainer>

          <Hr />

          {/*  TODO: Add Notify unconfirmed transaction  row */}

          {!IsMultisigEthInfo(wallet) && txs.actionsList?.length ? (
            <>
              <TimelineContainer>
                <H7>{t('Timeline')}</H7>

                <TimelineList actions={txs.actionsList} />
              </TimelineContainer>

              <Hr />
            </>
          ) : null}

          <VerticalSpace>
            <TxDescription
              txDescription={txDescription || ''}
              onChange={text => saveTxDescription(text)}
            />
          </VerticalSpace>

          <VerticalSpace>
            <Button
              testID="transaction-details-view-on-blockchain-button"
              accessibilityLabel={t('View on blockchain')}
              buttonStyle={'secondary'}
              onPress={goToBlockchain}>
              {t('View On Blockchain')}
            </Button>
          </VerticalSpace>
        </ScrollView>
      ) : null}
    </TxsDetailsContainer>
  );
};

const TransactionDetails = () => {
  const {
    params: {transaction, keyId, walletId, copayerId, historyContext},
  } = useRoute<RouteProp<WalletGroupParamList, 'TransactionDetails'>>();
  const navigation = useNavigation();
  const wallet = useAppSelector(({WALLET}) =>
    findWalletById(WALLET.keys[keyId]?.wallets || [], walletId, copayerId),
  ) as Wallet | undefined;

  useEffect(() => {
    if (!wallet) {
      logManager.error(
        `[TransactionDetails] Wallet ${walletId} is not available`,
      );
      navigation.goBack();
    }
  }, [navigation, wallet, walletId]);

  if (!wallet) {
    return (
      <TxsDetailsContainer>
        <TransactionDetailSkeleton />
      </TxsDetailsContainer>
    );
  }

  return (
    <TransactionDetailsContent
      transaction={transaction}
      wallet={wallet}
      historyTarget={{keyId, walletId, copayerId, historyContext}}
    />
  );
};

export default TransactionDetails;
