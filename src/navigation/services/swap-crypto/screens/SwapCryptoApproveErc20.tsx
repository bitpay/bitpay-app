import React, {useState, useEffect, useRef} from 'react';
import {ethers} from 'ethers';
import {
  useAppDispatch,
  useAppSelector,
  useLogger,
} from '../../../../utils/hooks';
import {
  TransactionProposal,
  Wallet,
} from '../../../../store/wallet/wallet.models';
import {
  getBadgeImg,
  getCurrencyAbbreviation,
  sleep,
} from '../../../../utils/helper-methods';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewProps,
} from 'react-native';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../../components/safe-area/SafeAreaView';
import {useTheme} from '../../../../contexts';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {TextAlign, SubText, BaseText} from '../../../../components/styled/Text';
import {
  CommonActions,
  RouteProp,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import {showBottomNotificationModal} from '../../../../store/app/app.actions';
import {useTranslation} from 'react-i18next';
import {CurrencyImage} from '../../../../components/currency-image/CurrencyImage';
import {GetPrecision} from '../../../../store/wallet/utils/currency';
import {FormatAmountStr} from '../../../../store/wallet/effects/amount/amount';
import {
  createTxProposal,
  publishAndSign,
} from '../../../../store/wallet/effects/send/send';
import {BWCErrorMessage} from '../../../../constants/BWCError';
import SwipeButton from '../../../../components/swipe-button/SwipeButton';
import {WrongPasswordError} from '../../../wallet/components/ErrorMessages';
import {RootState} from '../../../../store';
import {
  CoinIconContainer,
  ItemDivisor,
  RowData,
  RowDataContainer,
  SelectedOptionCol,
  SelectedOptionContainer,
  SelectedOptionText,
} from '../styled/SwapCryptoCheckout.styled';
import SwapCheckoutSkeleton from './SwapCheckoutSkeleton';
import {
  ContractAddressText,
  ContractHeaderContainer,
  ContractLink,
  LinkContainer,
  viewOnBlockchain,
} from '../../../wallet/components/SendingToERC20Warning';
import LinkIcon from '../../../../components/icons/link-icon/LinkIcon';
import {getSpenderApprovalWhitelist} from '../../../../store/external-services/external-services.effects';
import {isTSSWallet} from '../../../../store/wallet/effects/tss-send/tss-send';
import CopiedSvg from '../../../../../assets/img/copied-success.svg';
import haptic from '../../../../components/haptic-feedback/haptic';
import Clipboard from '@react-native-clipboard/clipboard';
import {
  LabelTip,
  LabelTipText,
} from '../../../tabs/settings/external-services/styled/ExternalServicesDetails';
import {
  ThorswapProvider,
  ThorswapProviderNames,
} from '../../../../store/swap-crypto/models/thorswap.models';
import {Black, White} from '../../../../styles/colors';
import {useOngoingProcess} from '../../../../contexts';

const CircleCheckIcon = require('../../../../../assets/img/circle-check.png');

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  viewContainer: {
    padding: 16,
  },
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dataLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
});

const SwapCryptoApproveErc20Container: React.FC<ViewProps> = ({
  style,
  ...rest
}) => (
  <SafeAreaView style={[styles.container, style]} edges={ALL_EDGES} {...rest} />
);

const ViewContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.viewContainer, style]} {...rest} />
);

const RowContainer: React.FC<React.ComponentProps<typeof TouchableOpacity>> = ({
  style,
  ...rest
}) => <TouchableOpacity style={[styles.rowContainer, style]} {...rest} />;

const DataLabel = React.forwardRef<Text, React.ComponentProps<typeof BaseText>>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <BaseText
        ref={ref}
        style={[styles.dataLabel, {color: theme.dark ? White : Black}, style]}
        {...rest}
      />
    );
  },
);
DataLabel.displayName = 'DataLabel';

interface SpenderDataWhitelist {
  address: string;
  contractName: string;
  name: string;
  url: string;
}

// Temporary: the swaps.xyz routers that MoonPay swaps approve tokens to. BWS
// lists them once bitcore 65eec980e (fix/moonpay-swap-router-whitelist) is in
// production; until then the Approve screen would call them unverified.
// Remove this list when getSpenderApprovalWhitelist returns them.
// Source: https://docs.swaps.xyz/resources/contract-addresses
const MOONPAY_ROUTERS_PENDING_BWS: SpenderDataWhitelist[] = [
  ['0x1b6257CAE4192e62B629eFCa21771be3D759183D', 'Ethereum'],
  ['0xa6f6e791C0152fb983162A216BFa9229e30896C6', 'Ethereum'],
  ['0x38630c8ec92494CF96ded12060d8136B75e7a8b5', 'Polygon'],
  ['0x186693930246ADe77266BA9192Ff91f3E7eD86a7', 'Polygon'],
  ['0x5813877Cdda5F0f56EeaB9326A42804A09e2CD8c', 'Arbitrum'],
  ['0x8Caab918EF27Ee30dC8f37cC0fc62cd8c5B07977', 'Arbitrum'],
  ['0x0929222bC7Cc533aecC1ccFe9d9Bd6ecbB0CBF43', 'Base'],
  ['0x6A75890a41CEb02CDB99942E6a555Eb81eA961Aa', 'Base'],
  ['0xA9A62213787F6e609065f20c369dBFDFD6e32bE0', 'Optimism'],
].map(([address, network]) => ({
  address,
  contractName: `swaps.xyz Router (${network})`,
  name: 'MoonPay',
  url: 'https://www.moonpay.com',
}));

export interface SwapCryptoApproveErc20Params {
  onDismiss: (
    broadcastedTx?: Partial<TransactionProposal>,
    err?: string,
  ) => void;
  // Called when the user commits the approve swipe, before anything is signed
  onSignStart?: () => void;
  // Called only when that sign was rejected before signing (wrong or cancelled
  // password, failed biometrics): nothing can have been broadcast
  onSignStopped?: () => void;
  context?: string;
  wallet: Wallet;
  spenderData: {
    offerKey: string;
    offerName: string;
    spenderKey: ThorswapProvider | string;
    address: string;
    amount: string;
  };
}

const SwapCryptoApproveErc20: React.FC = () => {
  const route = useRoute<RouteProp<{params: SwapCryptoApproveErc20Params}>>();
  const {
    params: {
      onDismiss,
      onSignStart,
      onSignStopped,
      context,
      wallet,
      spenderData,
    },
  }: {params: SwapCryptoApproveErc20Params} = route;
  const {t} = useTranslation();
  const {hideOngoingProcess} = useOngoingProcess();
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const logger = useLogger();
  const [isLoading, setIsLoading] = useState(true);
  const [spenderDataWhiteList, setSpenderDataWhiteList] = useState<{
    siteUrl?: string | undefined;
    spenderVerified?: boolean | undefined;
  }>({
    siteUrl: undefined,
    spenderVerified: false,
  });
  const [encodedData, setEncodedData] = useState<string>('');
  const [copiedEncodedData, setCopiedEncodedData] = useState(false);
  const [ctxp, setCtxp] = useState<Partial<TransactionProposal>>();
  const [resetSwipeButton, setResetSwipeButton] = useState(false);
  // Set from the swipe until the sign is known to have stopped before signing.
  // The slide resets itself after a swipe, so without this a second swipe
  // during a slow sign or broadcast would sign the same approve again
  const signInFlightRef = useRef(false);
  const [signing, setSigning] = useState(false);
  const key = useAppSelector(
    ({WALLET}: RootState) => WALLET.keys[wallet.keyId],
  );

  const copyText = (text: string) => {
    haptic('impactLight');
    Clipboard.setString(text);
  };

  // Set once the caller has been answered, by finish or by the removal below,
  // so the screen answers once and finish never pops a screen it is not on
  const finishedRef = useRef(false);
  // Set when a TSS user goes back mid-sign: the screen is gone but the caller
  // is answered only once the sign settles, since the approve may still go out
  const leftWhileSigningRef = useRef(false);

  const finish = async (
    broadcastedTx?: Partial<TransactionProposal>,
    err?: string,
  ) => {
    if (finishedRef.current) {
      // Already removed and answered: a goBack now would pop the swap screen
      return;
    }
    finishedRef.current = true;
    hideOngoingProcess();
    if (!leftWhileSigningRef.current) {
      // Pop this screen only. If something else is on top, or the screen is
      // already gone, a plain goBack would pop the wrong route
      const state = navigation.getState();
      if (state?.routes?.some(r => r.key === route.key)) {
        navigation.dispatch({
          ...CommonActions.goBack(),
          source: route.key,
          target: state.key,
        });
      }
      await sleep(1000);
    }
    onDismiss(broadcastedTx, err);
  };

  const getSpenderData = async () => {
    try {
      let bwsWhitelist: SpenderDataWhitelist[] = [];
      try {
        const data = await dispatch(getSpenderApprovalWhitelist());
        bwsWhitelist = Array.isArray(data) ? data : [];
      } catch (err) {
        const errStr = err instanceof Error ? err.message : JSON.stringify(err);
        logger.debug(`Spender approval whitelist unavailable: ${errStr}`);
      }
      const spenderDataWhitelist: SpenderDataWhitelist[] = [
        ...bwsWhitelist,
        ...MOONPAY_ROUTERS_PENDING_BWS,
      ];
      const knownContract = spenderDataWhitelist.find(contract => {
        return (
          contract?.address?.toLowerCase() === spenderData.address.toLowerCase()
        );
      });

      if (knownContract) {
        logger.debug(
          'Spender address verified: ' + JSON.stringify(knownContract),
        );
        setSpenderDataWhiteList({
          siteUrl: knownContract.url,
          spenderVerified: true,
        });
      }
    } catch (err) {
      setSpenderDataWhiteList({
        siteUrl: undefined,
        spenderVerified: false,
      });
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      const log = `Spender address could not be verified:  ${errStr}`;
      logger.debug(log);
    }
  };

  const encodeErc20DataAndCreateTx = async () => {
    // Token to approve contract address
    const tokenAddress = wallet.tokenAddress;

    // Spender contract address
    const spenderAddress = spenderData.address;

    // Allowance to approve
    const precision = dispatch(
      GetPrecision(
        wallet.currencyAbbreviation,
        wallet.chain,
        wallet.tokenAddress,
      ),
    );
    const amountToApprove = ethers.utils.parseUnits(
      spenderData.amount,
      precision!.unitDecimals,
    );

    if (!tokenAddress || !spenderAddress || !amountToApprove) {
      return;
    }

    const tokenContract = new ethers.Contract(tokenAddress, [
      // ABI ERC20 Approve function
      {
        constant: false,
        inputs: [
          {
            name: '_spender',
            type: 'address',
          },
          {
            name: '_value',
            type: 'uint256',
          },
        ],
        name: 'approve',
        outputs: [
          {
            name: 'success',
            type: 'bool',
          },
        ],
        payable: false,
        type: 'function',
      },
    ]);

    logger.debug(
      `encodeErc20DataAndCreateTx() => spenderAddress: ${spenderAddress} | amountToApprove: ${amountToApprove} | tokenAddress: ${tokenAddress}`,
    );

    const approveData = tokenContract.interface.encodeFunctionData('approve', [
      spenderAddress,
      amountToApprove,
    ]);

    setEncodedData(approveData);
    logger.debug(`Approve calldata: ${approveData}`);

    try {
      const newCtxp = await createTx(approveData);
      setCtxp(newCtxp);
      setIsLoading(false);
    } catch (err) {
      setIsLoading(false);
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      const log = `Error creating transaction: ${errStr}`;
      logger.error(log);
      const errMsg = t(
        'Uh oh, something went wrong. Error creating transaction',
      );
      finish(undefined, errMsg);
      return;
    }
  };

  const createTx = async (approveData: string) => {
    try {
      const message =
        wallet.currencyAbbreviation.toUpperCase() + ' ' + t('Approve');
      let outputs = [];

      outputs.push({
        toAddress: wallet.tokenAddress,
        amount: 0,
        message: message,
        data: approveData,
      });

      let txp: Partial<TransactionProposal> = {
        toAddress: wallet.tokenAddress,
        amount: 0,
        chain: wallet.chain,
        outputs,
        message: message,
        excludeUnconfirmedUtxos: true, // Do not use unconfirmed UTXOs
        feeLevel: 'priority', // Avoid expired order due to slow TX confirmation
        customData: {
          [spenderData.offerKey]: wallet.tokenAddress,
          service: spenderData.offerKey,
        },
      };

      const _ctxp = await dispatch(createTxProposal(wallet, txp));
      return Promise.resolve(_ctxp);
    } catch (err: any) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      const log = `swapCryptoApproveErc20 createTxProposal error: ${errStr}`;
      logger.error(log);
      return Promise.reject({
        title: t('Could not create transaction'),
        message: BWCErrorMessage(err),
      });
    }
  };

  const makePayment = async () => {
    if (signInFlightRef.current) {
      return;
    }
    signInFlightRef.current = true;
    setSigning(true);
    onSignStart?.();
    try {
      const broadcastedTx = (await dispatch(
        publishAndSign({
          txp: ctxp! as TransactionProposal,
          key,
          wallet,
        }),
      )) as TransactionProposal;
      finish(broadcastedTx);
    } catch (err) {
      setResetSwipeButton(true);
      await sleep(200);
      switch (err) {
        case 'invalid password':
        case 'password canceled':
        case 'biometric check failed':
          // Rejected before signing: nothing was broadcast, so the user may
          // swipe again
          signInFlightRef.current = false;
          setSigning(false);
          onSignStopped?.();
          if (leftWhileSigningRef.current) {
            // The user already left: answer as a back without approving
            finish(undefined);
            return;
          }
          if (err === 'invalid password') {
            dispatch(showBottomNotificationModal(WrongPasswordError()));
          }
          break;
        default:
          // The approve may have been signed or sent: stay locked while
          // finish takes the screen down
          const errStr =
            err instanceof Error ? err.message : JSON.stringify(err);
          const log = `Error making payment in publishAndSign: ${errStr}`;
          logger.error(log);
          const errMsg = t(
            'Uh oh, something went wrong. Error: publishAndSign',
          );
          finish(undefined, errMsg);
          return;
      }
    }
  };

  useEffect(() => {
    setIsLoading(true);
    encodeErc20DataAndCreateTx();
    getSpenderData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount
  }, []);

  // While a sign is under way, keep the user here: leaving would hide the
  // outcome, and the caller is answered when the sign finishes. Leaving
  // without approving still answers the caller, so the swap screen can
  // release what it holds for the approval. A TSS sign waits on the
  // co-signers with no timeout, and this screen shows no TSS progress, so a
  // TSS user can always go back: the caller is then answered when the sign
  // settles, not on leaving
  const tssWallet = isTSSWallet(wallet);
  useEffect(() => {
    navigation.setOptions({gestureEnabled: !signing || tssWallet});
    return navigation.addListener('beforeRemove', event => {
      if (finishedRef.current || leftWhileSigningRef.current) {
        return;
      }
      const {type} = event.data.action;
      if (signInFlightRef.current && (type === 'GO_BACK' || type === 'POP')) {
        if (tssWallet) {
          leftWhileSigningRef.current = true;
          return;
        }
        event.preventDefault();
        return;
      }
      finishedRef.current = true;
      onDismiss(undefined);
    });
  }, [navigation, onDismiss, signing, tssWallet]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setCopiedEncodedData(false);
    }, 3000);
    return () => clearTimeout(timer);
  }, [copiedEncodedData]);

  useEffect(() => {
    if (!resetSwipeButton) {
      return;
    }
    const timer = setTimeout(() => {
      setResetSwipeButton(false);
    }, 500);

    return () => clearTimeout(timer);
  }, [resetSwipeButton]);

  const exchangeName =
    spenderData.spenderKey &&
    ThorswapProviderNames[spenderData.spenderKey as ThorswapProvider]
      ? ThorswapProviderNames[spenderData.spenderKey as ThorswapProvider]
      : spenderData.spenderKey;
  const coinName = wallet.currencyAbbreviation.toUpperCase();

  return (
    <SwapCryptoApproveErc20Container>
      {context === 'swapCrypto' && (
        <ViewContainer>
          <TextAlign align={'left'}>
            <SubText>
              {t(
                'To complete the swap, you will need to allow the exchange ({{exchange}}) to spend your {{coin}}.',
                {exchange: exchangeName, coin: coinName},
              ) +
                '\n' +
                t(
                  'By granting this permission, {{exchange}} will be able to withdraw your {{coin}} and complete transactions for you.',
                  {exchange: exchangeName, coin: coinName},
                )}
            </SubText>
          </TextAlign>
        </ViewContainer>
      )}
      <ScrollView>
        <ViewContainer>
          <ItemDivisor />
          <RowDataContainer>
            <DataLabel>{t('Approving')}</DataLabel>
            <SelectedOptionContainer>
              <SelectedOptionCol>
                <CoinIconContainer>
                  <CurrencyImage
                    img={wallet.img}
                    badgeUri={getBadgeImg(
                      getCurrencyAbbreviation(
                        wallet.currencyAbbreviation,
                        wallet.chain,
                      ),
                      wallet.chain,
                    )}
                    size={20}
                  />
                </CoinIconContainer>
                <SelectedOptionText numberOfLines={1} ellipsizeMode={'tail'}>
                  {wallet.currencyName}
                </SelectedOptionText>
              </SelectedOptionCol>
            </SelectedOptionContainer>
          </RowDataContainer>
          <ItemDivisor />
          {isLoading ? (
            <SwapCheckoutSkeleton />
          ) : (
            <>
              <RowDataContainer>
                <DataLabel>{t('Allowance to approve')}</DataLabel>
                {spenderData?.amount ? (
                  <RowData>
                    {Number(spenderData.amount)
                      .toFixed(6)
                      .replace(/\.?0+$/, '')}{' '}
                    {wallet.currencyAbbreviation.toUpperCase()}
                  </RowData>
                ) : null}
              </RowDataContainer>
              <ItemDivisor />
              {ctxp ? (
                <>
                  <RowDataContainer>
                    <DataLabel>{t('Miner Fee')}</DataLabel>
                    {ctxp.fee ? (
                      <RowData>
                        {dispatch(
                          FormatAmountStr(
                            wallet.chain, // use chain for miner fee
                            wallet.chain,
                            undefined,
                            ctxp.fee,
                          ),
                        )}
                      </RowData>
                    ) : (
                      <RowData>...</RowData>
                    )}
                  </RowDataContainer>
                  <ItemDivisor />
                </>
              ) : null}

              <ContractHeaderContainer style={{paddingTop: 16}}>
                <DataLabel>{t('Token Contract Address')}</DataLabel>
                <LinkContainer>
                  <LinkIcon />
                  <ContractLink
                    onPress={() => dispatch(viewOnBlockchain(wallet))}>
                    {t('View Contract')}
                  </ContractLink>
                </LinkContainer>
              </ContractHeaderContainer>
              <ContractAddressText style={{marginBottom: 16}}>
                {wallet.tokenAddress}
              </ContractAddressText>
              <ItemDivisor />

              <ContractHeaderContainer style={{paddingTop: 16}}>
                <RowContainer>
                  <DataLabel>{t('Spender Contract Address')}</DataLabel>
                  {spenderDataWhiteList?.spenderVerified ? (
                    <Image
                      source={CircleCheckIcon}
                      style={{width: 20, height: 20, marginLeft: 6}}
                    />
                  ) : null}
                </RowContainer>
                <LinkContainer>
                  <LinkIcon />
                  <ContractLink
                    onPress={() =>
                      dispatch(viewOnBlockchain(wallet, spenderData.address))
                    }>
                    {t('View Contract')}
                  </ContractLink>
                </LinkContainer>
              </ContractHeaderContainer>
              <ContractAddressText
                style={{
                  marginBottom: spenderDataWhiteList?.spenderVerified ? 5 : 16,
                }}>
                {spenderData.address}
              </ContractAddressText>

              {spenderDataWhiteList?.spenderVerified ? (
                <>
                  <RowDataContainer>
                    <DataLabel>{t('Site URL')}</DataLabel>
                    <RowData>{spenderDataWhiteList.siteUrl}</RowData>
                  </RowDataContainer>
                </>
              ) : (
                <LabelTip type="warn">
                  <LabelTipText>
                    {t(
                      'We have not been able to verify the Spender Contract Address as a trusted one. Make sure you know this spender to give them access to your tokens.',
                    )}
                  </LabelTipText>
                </LabelTip>
              )}
              <ItemDivisor />

              <TouchableOpacity
                onPress={() => {
                  copyText(encodedData);
                  setCopiedEncodedData(true);
                }}>
                <ContractHeaderContainer style={{paddingTop: 16}}>
                  <DataLabel>{t('Encoded Data')}</DataLabel>
                  {copiedEncodedData ? <CopiedSvg width={17} /> : null}
                </ContractHeaderContainer>
                <ContractAddressText style={{marginBottom: 16}}>
                  {encodedData}
                </ContractAddressText>
              </TouchableOpacity>
            </>
          )}
        </ViewContainer>
      </ScrollView>
      {ctxp ? (
        <SwipeButton
          title={t('Slide to approve')}
          disabled={signing}
          onSwipeComplete={() => {
            if (signInFlightRef.current) {
              return;
            }
            logger.debug('Swipe completed. Making payment...');
            makePayment();
          }}
          forceReset={resetSwipeButton}
        />
      ) : null}
    </SwapCryptoApproveErc20Container>
  );
};

export default SwapCryptoApproveErc20;
