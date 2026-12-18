import {
  tradeSourceProperties,
  type TradeSource,
} from '../../../store/analytics/trade-source';
import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextProps,
  View,
  ViewProps,
} from 'react-native';
import Modal from 'react-native-modal';
import WebView from 'react-native-webview';
import {
  CommonActions,
  RouteProp,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import {useTranslation} from 'react-i18next';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {cloneDeep} from '../../../utils/object';
import {
  TransakApplePay,
  TransakCard,
  TransakCardRef,
} from '@transak/ui-components-rn';
import {useTheme, usePaymentSent} from '../../../contexts';
import {useAppDispatch, useLogger} from '../../../utils/hooks';
import {
  Action,
  Black,
  Caution,
  LinkBlue,
  Slate30,
  SlateDark,
  White,
} from '../../../styles/colors';
import {BaseText, H7} from '../../../components/styled/Text';
import {CurrencyImage} from '../../../components/currency-image/CurrencyImage';
import Button, {ButtonState} from '../../../components/button/Button';
import {TouchableOpacity} from '../../../components/base/TouchableOpacity';
import {HEIGHT, WIDTH} from '../../../components/styled/Containers';
import TransakLogo from '../../../components/icons/external-services/transak/transak-logo';
import {
  formatFiatAmount,
  getBadgeImg,
  getCurrencyAbbreviation,
  getErrorString,
  sleep,
} from '../../../utils/helper-methods';
import {
  ItemDivisor,
  SelectedOptionCol,
  SelectedOptionContainer,
  SelectedOptionText,
} from '../swap-crypto/styled/SwapCryptoCheckout.styled';
import {
  dismissBottomNotificationModal,
  showBottomNotificationModal,
} from '../../../store/app/app.actions';
import {Analytics} from '../../../store/analytics/analytics.effects';
import {BuyCryptoActions} from '../../../store/buy-crypto';
import {Wallet} from '../../../store/wallet/wallet.models';
import {
  TransakHeadlessGetQuoteRequestData,
  TransakHeadlessOrderData,
  TransakHeadlessQuoteData,
  TransakHeadlessSavedCard,
  TransakHeadlessUserAuthData,
  TransakPaymentData,
  TransakStatusKey,
} from '../../../store/buy-crypto/buy-crypto.models';
import {
  forgetTransakHeadlessUserAuth,
  getTransakHeadlessCustomerMessage,
  isTransakHeadlessUnauthorized,
  TRANSAK_HEADLESS_CANCEL_REASON,
  TransakHeadlessError,
  transakHeadlessCancelOrder,
  transakHeadlessCreateOrder,
  transakHeadlessCreateTransactionSession,
  transakHeadlessGetOrderDetails,
  transakHeadlessGetOrderQuote,
  TransakHeadlessPreparation,
} from '../../../store/buy-crypto/effects/transak/transak-headless';
import {
  getTransakHeadlessConfirmButtonKind,
  getTransakHeadlessExchangeRate,
  getTransakHeadlessQuoteFee,
  getTransakHeadlessRedirectResult,
  getTransakHeadlessRedirectUrls,
  getTransakSavedCardLabel,
  isSameTransakHeadlessQuoteForCustomer,
  isTransakHeadlessPaidStatus,
  transakEnv,
  transakHeadlessEnvironment,
} from '../buy-crypto/utils/transak-utils';
import TransakHeadlessDisclaimers from '../components/TransakHeadlessDisclaimers';
import TransakGooglePayFrame from '../components/TransakGooglePayFrame';
import TransakSelectCardModal from '../components/TransakSelectCardModal';
import {PaymentMethod} from '../buy-crypto/constants/BuyCryptoConstants';
import {CryptoOffer} from '../components/externalServicesOfferSelector';
import {TransakSettingsProps} from '../../tabs/settings/external-services/screens/TransakSettings';
import {ExternalServicesSettingsScreens} from '../../tabs/settings/external-services/ExternalServicesGroup';
import {RootStacks} from '../../../Root';
import {TabsScreens} from '../../tabs/TabsStack';
import {APP_DEEPLINK_PREFIX} from '../../../constants/config';

// Transak refreshes quotes every minute; anything older is re-fetched before
// it is used to create a session or a saved-card order.
const QUOTE_MAX_AGE_MS = 30 * 1000;
// Same as the SDK's own iframe timeout on web, which the RN components lack.
const PAYMENT_FORM_LOAD_TIMEOUT_MS = 30 * 1000;
const CARD_FORM_HEIGHT = 340;
// Same sheet as the MoonPay embedded card selector. The new card form instead
// grows the sheet to the full screen.
const CARD_SELECTOR_MODAL_HEIGHT = Math.min(560, HEIGHT * 0.55);
const WALLET_BUTTON_HEIGHT = 50;
// The order may come back without the 3DS URL yet.
const ORDER_POLL_INTERVAL_MS = 2000;
const ORDER_POLL_ATTEMPTS = 10;

const FINAL_FAILED_STATUSES: TransakStatusKey[] = [
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'REFUNDED',
];

const styles = StyleSheet.create({
  root: {flex: 1},
  container: {
    flex: 1,
    margin: 14,
  },
  headerContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 39,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 22,
    fontWeight: '400',
    textAlign: 'center',
  },
  rowText: {
    fontSize: 13,
  },
  totalContainer: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  cryptoTotalText: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 12,
  },
  fiatTotalText: {
    fontSize: 13,
    fontWeight: '400',
  },
  cardLink: {
    alignItems: 'center',
    marginTop: 12,
  },
  rowDataContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 15,
  },
  cardForm: {
    height: CARD_FORM_HEIGHT,
    marginTop: 8,
  },
  cardSheetContent: {
    flex: 1,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  walletButton: {
    height: WALLET_BUTTON_HEIGHT,
  },
  formLoading: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardError: {
    fontSize: 12,
    color: Caution,
    marginTop: 6,
  },
  bottomSection: {
    paddingTop: 16,
  },
  poweredByContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  poweredByText: {
    fontSize: 11,
    marginRight: 4,
  },
  webViewModalContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  cardSheetHeader: {
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 15,
    borderBottomWidth: 1,
  },
  webViewModalHeader: {
    height: 50,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 15,
    borderBottomWidth: 1,
  },
  webViewCloseButton: {
    padding: 10,
  },
  webViewCloseText: {
    fontSize: 24,
  },
});

const ThemedText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText> & {secondary?: boolean}
>(({style, secondary, ...rest}, ref) => {
  const theme = useTheme();
  const color = secondary
    ? theme.dark
      ? Slate30
      : SlateDark
    : theme.dark
    ? White
    : Black;
  return <BaseText ref={ref} style={[{color}, style]} {...rest} />;
});
ThemedText.displayName = 'ThemedText';

const RowDataContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.rowDataContainer, style]} {...rest} />
);

const LinkText = React.forwardRef<Text, TextProps>(({style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <Text
      ref={ref}
      style={[{color: theme.dark ? LinkBlue : Action}, style]}
      {...rest}
    />
  );
});
LinkText.displayName = 'LinkText';

export interface TransakBuyHeadlessCheckoutProps {
  tradeSource?: TradeSource;
  wallet: Wallet;
  toAddress: string;
  offer: CryptoOffer;
  paymentMethod: PaymentMethod;
  userAuth: TransakHeadlessUserAuthData;
  transakExternalId: string;
  quoteRequestData: TransakHeadlessGetQuoteRequestData;
  preparation: Extract<TransakHeadlessPreparation, {status: 'ready'}>;
  // Leaves this screen and continues with the Transak widget.
  onFallback: (reason: string) => void;
}

const isSavedCardExpired = (card: TransakHeadlessSavedCard): boolean => {
  if (!card.expiryMonth || !card.expiryYear) {
    return false;
  }
  const now = new Date();
  const year = card.expiryYear < 100 ? 2000 + card.expiryYear : card.expiryYear;
  return (
    year < now.getFullYear() ||
    (year === now.getFullYear() && card.expiryMonth < now.getMonth() + 1)
  );
};

const getOrderRedirectUrl = (
  order: TransakHeadlessOrderData | undefined,
): string | undefined =>
  order?.paymentDetails?.find(detail => !!detail?.redirectUrl)?.redirectUrl;

const TransakBuyHeadlessCheckout: React.FC = () => {
  const {
    params: {
      tradeSource,
      wallet,
      toAddress,
      offer,
      paymentMethod,
      userAuth,
      transakExternalId,
      quoteRequestData,
      preparation,
      onFallback,
    },
  } = useRoute<RouteProp<{params: TransakBuyHeadlessCheckoutProps}>>();
  const {t} = useTranslation();
  const logger = useLogger();
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {showPaymentSent, hidePaymentSent} = usePaymentSent();

  const coin = cloneDeep(wallet.currencyAbbreviation).toLowerCase();
  const headlessPaymentMethod = quoteRequestData.paymentMethod;
  // Apple Pay and Google Pay are paid from their own button, inside the
  // Transak component, instead of the card form and the Buy button.
  const isWalletPayment = headlessPaymentMethod !== 'credit_debit_card';
  const usableSavedCards = preparation.savedCards.filter(
    card => !isSavedCardExpired(card),
  );
  const {successUrl, failureUrl} =
    getTransakHeadlessRedirectUrls(transakExternalId);

  const [quote, setQuote] = useState<TransakHeadlessQuoteData>(
    preparation.quote,
  );
  const quoteFetchedAtRef = useRef<number>(preparation.quoteFetchedAt);
  const [selectedCard, setSelectedCard] = useState<
    TransakHeadlessSavedCard | undefined
  >(usableSavedCards[0]);
  const [showSelectCardModal, setShowSelectCardModal] = useState(false);
  const [showAddCardModal, setShowAddCardModal] = useState(false);
  // From opening the new card form until its order is settled, the purchase
  // is not paid with the selected saved card.
  const [usingNewCard, setUsingNewCard] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [sessionId, setSessionId] = useState<string>();
  const [formReady, setFormReady] = useState(false);
  const [cardValid, setCardValid] = useState(false);
  const [cardStateError, setCardStateError] = useState<string>();
  const [buttonState, setButtonState] = useState<ButtonState>();
  const [redirectUrl, setRedirectUrl] = useState<string>();

  const cardRef = useRef<TransakCardRef>(null);
  const creatingSessionRef = useRef(false);
  const sessionRetriedRef = useRef(false);
  const submittingCardRef = useRef(false);
  const orderRequestedRef = useRef(false);
  const orderRef = useRef<TransakHeadlessOrderData | undefined>(undefined);
  const finalizingRef = useRef(false);
  const mountedRef = useRef(true);
  const payButtonClickedRef = useRef(false);
  const challengeStartedRef = useRef(false);
  const addCardOpenRef = useRef(false);

  // Whether there is a saved card other than the selected one: without one,
  // the link below the pay button goes straight to the new card form.
  const hasOtherSelectableCards = usableSavedCards.some(
    card => card.paymentIdentifierId !== selectedCard?.paymentIdentifierId,
  );

  useEffect(() => {
    const keyboardSubs =
      Platform.OS === 'android'
        ? [
            Keyboard.addListener('keyboardDidShow', e =>
              setKeyboardHeight(e.endCoordinates.height),
            ),
            Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0)),
          ]
        : [];
    return () => {
      mountedRef.current = false;
      keyboardSubs.forEach(sub => sub.remove());
    };
  }, []);

  // Closing the form drops its session, unless the card was already accepted
  // and its order is on the way.
  const closeAddCard = () => {
    addCardOpenRef.current = false;
    setShowAddCardModal(false);
    if (!orderRequestedRef.current) {
      setUsingNewCard(false);
      setSessionId(undefined);
      setFormReady(false);
      setCardValid(false);
      setCardStateError(undefined);
      submittingCardRef.current = false;
    }
  };

  const closeCardModals = () => {
    closeAddCard();
    setShowSelectCardModal(false);
  };

  const forgetUserSession = () => {
    dispatch(forgetTransakHeadlessUserAuth(transakEnv, userAuth.accessToken));
  };

  const getAnalyticsData = () => ({
    exchange: 'transak',
    context: 'TransakBuyHeadlessCheckout',
    paymentMethod: paymentMethod?.method || '',
    amount: Number(offer.fiatAmount) || '',
    coin,
    chain: wallet.chain?.toLowerCase() || '',
    fiatCurrency: offer.fiatCurrency || '',
    isEmbedded: true,
  });

  const showError = async ({
    err,
    reason,
    title,
    allowFallback,
  }: {
    err?: unknown;
    reason: string;
    title?: string;
    allowFallback: boolean;
  }) => {
    const errMsg = err === undefined ? '' : getErrorString(err);
    logger.error(`[TransakHeadlessCheckout] ${reason}: ${errMsg}`);
    if (isTransakHeadlessUnauthorized(err)) {
      forgetUserSession();
    }
    setButtonState('loading');
    submittingCardRef.current = false;
    // The error is another modal: the card sheet cannot stay open under it.
    closeCardModals();

    dispatch(
      Analytics.track('Failed Buy Crypto', {
        ...getAnalyticsData(),
        reason: errMsg ? `[${reason}]: ${errMsg}` : reason,
      }),
    );

    await sleep(700);
    if (!mountedRef.current) {
      return;
    }
    setButtonState(undefined);
    const nextStep = allowFallback
      ? t(
          'We could not complete your purchase in the app. You can continue on Transak instead.',
        )
      : t('Your payment was not completed.');
    const transakMessage = getTransakHeadlessCustomerMessage(err);
    dispatch(
      showBottomNotificationModal({
        type: 'error',
        title: title ?? t('Error'),
        message: transakMessage ? `${transakMessage}\n\n${nextStep}` : nextStep,
        enableBackdropDismiss: false,
        actions: [
          ...(allowFallback
            ? [
                {
                  text: t('Continue on Transak'),
                  action: () => {
                    dispatch(dismissBottomNotificationModal());
                    onFallback(reason);
                  },
                  primary: true,
                },
              ]
            : []),
          {
            text: allowFallback ? t('Cancel') : t('OK'),
            action: async () => {
              dispatch(dismissBottomNotificationModal());
              await sleep(500);
              navigation.goBack();
            },
            primary: !allowFallback,
          },
        ],
      }),
    );
  };

  const showPriceUpdated = async (afterCardSheet?: boolean) => {
    if (afterCardSheet) {
      setButtonState('loading');
      await sleep(700);
      if (!mountedRef.current) {
        return;
      }
    }
    setButtonState(undefined);
    dispatch(
      showBottomNotificationModal({
        type: 'info',
        title: t('Price updated'),
        message: t(
          'The quote has been updated. Please review it and confirm your order again.',
        ),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('OK'),
            action: () => dispatch(dismissBottomNotificationModal()),
            primary: true,
          },
        ],
      }),
    );
  };

  const getFreshQuote = async (
    force?: boolean,
  ): Promise<TransakHeadlessQuoteData> => {
    if (!force && Date.now() - quoteFetchedAtRef.current < QUOTE_MAX_AGE_MS) {
      return quote;
    }
    const {quote: newQuote} = await transakHeadlessGetOrderQuote(
      wallet,
      quoteRequestData,
      userAuth.accessToken,
    );
    quoteFetchedAtRef.current = Date.now();
    if (mountedRef.current) {
      setQuote(newQuote);
    }
    return newQuote;
  };

  const createSession = async (forceNewQuote?: boolean) => {
    if (creatingSessionRef.current) {
      return;
    }
    creatingSessionRef.current = true;
    setSessionId(undefined);
    setFormReady(false);
    setCardValid(false);
    setCardStateError(undefined);
    try {
      const freshQuote = await getFreshQuote(forceNewQuote);
      if (
        !isWalletPayment &&
        !isSameTransakHeadlessQuoteForCustomer(quote, freshQuote)
      ) {
        if (mountedRef.current && addCardOpenRef.current) {
          closeCardModals();
          showPriceUpdated(true);
        }
        return;
      }
      const session = await transakHeadlessCreateTransactionSession(wallet, {
        env: transakEnv,
        userAccessToken: userAuth.accessToken,
        quoteId: freshQuote.quoteId,
        walletAddress: toAddress,
        // Apple Pay has no 3DS page to come back from.
        ...(headlessPaymentMethod !== 'apple_pay' && {successUrl, failureUrl}),
        config: {
          colorMode: theme.dark ? 'DARK' : 'LIGHT',
          ...(isWalletPayment && {
            height: `${WALLET_BUTTON_HEIGHT}px`,
            borderRadius: `${WALLET_BUTTON_HEIGHT / 2}px`,
          }),
        },
      });
      if (!session?.sessionId) {
        throw new Error('No sessionId returned');
      }
      if (mountedRef.current && (isWalletPayment || addCardOpenRef.current)) {
        setSessionId(session.sessionId);
      }
    } catch (err) {
      if (!isWalletPayment && !addCardOpenRef.current) {
        logger.warn(
          `[TransakHeadlessCheckout] createSession failed after the card form was closed: ${getErrorString(
            err,
          )}`,
        );
        return;
      }
      showError({err, reason: 'createSession', allowFallback: true});
    } finally {
      creatingSessionRef.current = false;
    }
  };

  // The wallet button needs its session as soon as the screen shows; the card
  // form only while its sheet is open, so a new card always gets a fresh
  // quote. A failed session is not retried on its own, the customer is
  // offered the widget instead.
  useEffect(() => {
    if (isWalletPayment) {
      createSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openAddCard = () => {
    addCardOpenRef.current = true;
    setUsingNewCard(true);
    sessionRetriedRef.current = false;
    setShowAddCardModal(true);
    createSession();
  };

  useEffect(() => {
    if (!sessionId || formReady) {
      return;
    }
    const timeout = setTimeout(() => {
      showError({
        reason: 'payment form load timeout',
        allowFallback: true,
      });
    }, PAYMENT_FORM_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, formReady]);

  const recordOrder = (order: TransakHeadlessOrderData) => {
    const fiatTotalAmount = order.fiatAmount ?? quote.fiatAmount;
    const fee = order.totalFeeInFiat ?? quote.totalFee;
    const newData: TransakPaymentData = {
      tradeSource,
      address: toAddress,
      chain: wallet.chain,
      created_on: Date.now(),
      crypto_amount: order.cryptoAmount ?? quote.cryptoAmount,
      coin: coin.toUpperCase(),
      env: __DEV__ ? 'dev' : 'prod',
      fiat_base_amount: fiatTotalAmount - fee,
      fiat_total_amount: fiatTotalAmount,
      fiat_total_amount_currency: offer.fiatCurrency,
      external_id: transakExternalId,
      status: order.status ?? 'AWAITING_PAYMENT_FROM_USER',
      user_id: wallet.id,
      order_id: order.orderId,
      payment_method: paymentMethod?.method,
      is_headless: true,
    };
    dispatch(
      BuyCryptoActions.successPaymentRequestTransak({
        transakPaymentData: newData,
      }),
    );
  };

  const goToTransakSettings = (status?: string) => {
    const transakSettingsParams: TransakSettingsProps = {
      incomingPaymentRequest: {
        transakExternalId,
        walletId: wallet.id,
        status,
      },
    };
    navigation.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [
          {
            name: RootStacks.TABS,
            params: {screen: TabsScreens.HOME},
          },
          {
            name: ExternalServicesSettingsScreens.TRANSAK_SETTINGS,
            params: transakSettingsParams,
          },
        ],
      }),
    );
  };

  const cancelAbandonedOrder = async (
    orderId: string,
  ): Promise<TransakStatusKey | undefined> => {
    try {
      const cancelled = await transakHeadlessCancelOrder(wallet, {
        env: transakEnv,
        userAccessToken: userAuth.accessToken,
        orderId,
        cancelReason: TRANSAK_HEADLESS_CANCEL_REASON,
      });
      return cancelled?.status ?? 'CANCELLED';
    } catch (err) {
      logger.warn(
        `[TransakHeadlessCheckout] could not cancel order ${orderId}: ${getErrorString(
          err,
        )}`,
      );
      return undefined;
    }
  };

  const finalize = async (
    result: 'success' | 'failure' | 'cancelled' | 'unconfirmed',
  ) => {
    const order = orderRef.current;
    if (finalizingRef.current || !order) {
      return;
    }
    finalizingRef.current = true;
    setRedirectUrl(undefined);
    logger.debug(
      `[TransakHeadlessCheckout] order ${order.orderId} finished: ${result}`,
    );

    let status = order.status;
    try {
      const details = await transakHeadlessGetOrderDetails(wallet, {
        env: transakEnv,
        userAccessToken: userAuth.accessToken,
        orderId: order.orderId,
      });
      status = details?.status ?? status;
    } catch (err) {
      logger.warn(
        `[TransakHeadlessCheckout] could not refresh order ${
          order.orderId
        }: ${getErrorString(err)}`,
      );
    }

    // Closing the 3DS page after paying, but before Transak redirected, still
    // leaves a paid order behind.
    const paid =
      !FINAL_FAILED_STATUSES.includes(status) &&
      (result === 'success' ||
        (result === 'cancelled' && status !== 'AWAITING_PAYMENT_FROM_USER'));

    if (
      !paid &&
      result !== 'unconfirmed' &&
      status === 'AWAITING_PAYMENT_FROM_USER'
    ) {
      status = (await cancelAbandonedOrder(order.orderId)) ?? status;
    }
    logger.debug(
      `[TransakHeadlessCheckout] order ${order.orderId} status: ${status}`,
    );

    if (challengeStartedRef.current && (paid || result !== 'cancelled')) {
      dispatch(
        Analytics.track('Buy Crypto Challenge Completed', {
          ...getAnalyticsData(),
          transactionId: order.orderId,
          transactionStatus: status,
        }),
      );
    }

    dispatch(
      BuyCryptoActions.updatePaymentRequestTransak({
        transakIncomingData: {
          transakExternalId,
          status,
          order_id: order.orderId,
        },
      }),
    );

    if (result === 'unconfirmed') {
      goToTransakSettings(status);
      return;
    }

    if (paid) {
      const cryptoAmount = order.cryptoAmount ?? quote.cryptoAmount;
      const fiatTotalAmount = order.fiatAmount ?? quote.fiatAmount;
      const fee = order.totalFeeInFiat ?? quote.totalFee;
      dispatch(
        Analytics.track('Purchased Buy Crypto', {
          ...tradeSourceProperties(tradeSource),
          exchange: 'transak',
          fiatAmount: fiatTotalAmount || '',
          feeAmount: fee || '',
          fiatCurrency: offer.fiatCurrency || '',
          coin,
          chain: wallet.chain?.toLowerCase() || '',
          cryptoAmount: cryptoAmount || '',
          paymentMethod: paymentMethod?.method || '',
          exchangeRate:
            (cryptoAmount && (fiatTotalAmount - fee) / cryptoAmount) || '',
          isEmbedded: true,
        }),
      );
      showPaymentSent({
        onCloseModal: () => hidePaymentSent(),
        title: t('Transaction Submitted'),
      });
      await sleep(1200);
      goToTransakSettings(status);
      return;
    }

    showError({
      reason:
        result === 'cancelled'
          ? 'Challenge cancelled by user'
          : `order ${result} (${status})`,
      title: t('Payment not completed'),
      allowFallback: false,
    });
  };

  const handleOrderCreated = async (order: TransakHeadlessOrderData) => {
    if (!order?.orderId) {
      throw new Error('No orderId returned');
    }
    orderRef.current = order;
    recordOrder(order);
    logger.debug(
      `[TransakHeadlessCheckout] order ${order.orderId} created (${headlessPaymentMethod}): ${order.status}`,
    );

    // The customer left the checkout while the order was being created or its
    // payment page was being fetched: nothing will show the 3DS page, so the
    // unpaid order is cancelled instead of being left open on Transak. An
    // Apple Pay order has no such page: the customer already authorized it.
    const abandonIfUnmounted = async (
      status: TransakStatusKey,
    ): Promise<boolean> => {
      if (mountedRef.current) {
        return false;
      }
      if (
        status === 'AWAITING_PAYMENT_FROM_USER' &&
        headlessPaymentMethod !== 'apple_pay'
      ) {
        const cancelledStatus = await cancelAbandonedOrder(order.orderId);
        if (cancelledStatus) {
          dispatch(
            BuyCryptoActions.updatePaymentRequestTransak({
              transakIncomingData: {
                transakExternalId,
                status: cancelledStatus,
                order_id: order.orderId,
              },
            }),
          );
        }
      }
      return true;
    };

    let url = getOrderRedirectUrl(order);
    let status = order.status;
    if (await abandonIfUnmounted(status)) {
      return;
    }
    for (
      let attempt = 0;
      !url &&
      !FINAL_FAILED_STATUSES.includes(status) &&
      !isTransakHeadlessPaidStatus(status) &&
      attempt < ORDER_POLL_ATTEMPTS;
      attempt++
    ) {
      await sleep(ORDER_POLL_INTERVAL_MS);
      if (await abandonIfUnmounted(status)) {
        return;
      }
      try {
        const details = await transakHeadlessGetOrderDetails(wallet, {
          env: transakEnv,
          userAccessToken: userAuth.accessToken,
          orderId: order.orderId,
        });
        orderRef.current = {...order, ...details};
        url = getOrderRedirectUrl(details);
        status = details?.status ?? status;
      } catch (err) {
        logger.warn(
          `[TransakHeadlessCheckout] order poll failed: ${getErrorString(err)}`,
        );
      }
    }

    if (await abandonIfUnmounted(status)) {
      return;
    }
    if (url) {
      logger.debug(
        `[TransakHeadlessCheckout] order ${order.orderId}: 3DS page opened`,
      );
      challengeStartedRef.current = true;
      dispatch(
        Analytics.track('Buy Crypto Challenge Started', getAnalyticsData()),
      );
      setRedirectUrl(url);
    } else if (isTransakHeadlessPaidStatus(status)) {
      finalize('success');
    } else {
      finalize(
        FINAL_FAILED_STATUSES.includes(status) ? 'failure' : 'unconfirmed',
      );
    }
  };

  const payWithSavedCard = async (card: TransakHeadlessSavedCard) => {
    setButtonState('loading');
    try {
      const freshQuote = await getFreshQuote();
      // The screen now shows the fresh quote: the customer confirms it again
      // instead of paying an amount or disclaimers they have not seen.
      if (!isSameTransakHeadlessQuoteForCustomer(quote, freshQuote)) {
        showPriceUpdated();
        return;
      }
      // A second tap before the button showed as loading got here too.
      if (orderRequestedRef.current) {
        return;
      }
      orderRequestedRef.current = true;
      const order = await transakHeadlessCreateOrder(wallet, {
        env: transakEnv,
        userAccessToken: userAuth.accessToken,
        quoteId: freshQuote.quoteId,
        walletAddress: toAddress,
        paymentIdentifierId: card.paymentIdentifierId,
        successUrl,
        failureUrl,
      });
      await handleOrderCreated(order);
    } catch (err) {
      showError({
        err,
        reason: 'createOrder (saved card)',
        allowFallback: !orderRef.current,
      });
    }
  };

  const payWithNewCard = () => {
    if (!formReady || !cardValid) {
      return;
    }
    setButtonState('loading');
    submittingCardRef.current = true;
    cardRef.current?.submit();
  };

  // The card form only succeeds after the Buy button submits it; Apple Pay and
  // Google Pay are confirmed in their own sheet.
  const onPaymentSuccess = async ({requestId}: {requestId: string}) => {
    if (
      (!isWalletPayment && !submittingCardRef.current) ||
      orderRequestedRef.current
    ) {
      return;
    }
    orderRequestedRef.current = true;
    submittingCardRef.current = false;
    setButtonState('loading');
    closeCardModals();
    try {
      const order = await transakHeadlessCreateOrder(wallet, {
        env: transakEnv,
        userAccessToken: userAuth.accessToken,
        requestId,
      });
      await handleOrderCreated(order);
    } catch (err) {
      showError({
        err,
        reason: `createOrder (${
          isWalletPayment ? headlessPaymentMethod : 'new card'
        })`,
        allowFallback: !orderRef.current,
      });
    }
  };

  const onPaymentFormError = ({code}: {code: string}) => {
    if (orderRequestedRef.current) {
      return;
    }
    // An expired or invalid session: one new session is worth a try before
    // giving up, since the customer has not paid anything yet. Its quote may
    // be what Transak rejected, so the new session gets a new quote too.
    if (code === 'CONFIG_LOAD_FAILED' && !sessionRetriedRef.current) {
      sessionRetriedRef.current = true;
      logger.warn(
        '[TransakHeadlessCheckout] payment form config failed, new session',
      );
      setButtonState(undefined);
      submittingCardRef.current = false;
      createSession(true);
      return;
    }
    showError({
      err: new TransakHeadlessError(code),
      reason: `${headlessPaymentMethod} form error`,
      allowFallback: true,
    });
  };

  const onPayButtonClick = () => {
    if (payButtonClickedRef.current) {
      return;
    }
    payButtonClickedRef.current = true;
    logger.debug(
      `[TransakHeadlessCheckout] ${headlessPaymentMethod} button clicked`,
    );
    dispatch(
      Analytics.track('Clicked Buy Crypto Pay Button', getAnalyticsData()),
    );
  };

  const onPressPay = () => {
    if (orderRequestedRef.current) {
      return;
    }
    const card =
      selectedCard &&
      usableSavedCards.find(
        c => c.paymentIdentifierId === selectedCard.paymentIdentifierId,
      );
    if (card) {
      payWithSavedCard(card);
      return;
    }
    setSelectedCard(undefined);
    openAddCard();
  };

  const handleRedirectNavigation = (url: string): boolean => {
    const result = getTransakHeadlessRedirectResult(url);
    if (result) {
      finalize(result);
      return false;
    }
    // Nothing on the 3DS page may take the customer out of the app.
    return !url.startsWith(APP_DEEPLINK_PREFIX);
  };

  const confirmButtonKind = getTransakHeadlessConfirmButtonKind(quote.termsIds);
  // The first-order texts name this button, so Transak's wording wins over
  // ours whenever the quote comes with them.
  const confirmButtonText =
    confirmButtonKind === 'agreeAndConfirm'
      ? 'Agree and Confirm order'
      : confirmButtonKind === 'confirm'
      ? 'Confirm order'
      : undefined;

  const fiatCurrency = offer.fiatCurrency;
  const exchangeRate = getTransakHeadlessExchangeRate(quote);
  const networkFee = getTransakHeadlessQuoteFee(quote, 'network_fee');
  const transakFee = getTransakHeadlessQuoteFee(quote, 'transak_fee');
  const bitpayFee = getTransakHeadlessQuoteFee(quote, 'partner_fee');
  const currencyBadge = getBadgeImg(
    getCurrencyAbbreviation(wallet.currencyAbbreviation, wallet.chain),
    wallet.chain,
  );

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.container}>
        <ScrollView>
          <TransakHeadlessDisclaimers
            termsIds={quote.termsIds}
            paymentMethod={headlessPaymentMethod}
            placement={'banner'}
          />
          <View style={styles.headerContainer}>
            <View style={styles.iconRow}>
              <CurrencyImage
                img={wallet.img}
                badgeUri={currencyBadge}
                size={40}
              />
            </View>
            <ThemedText style={styles.title}>
              {formatFiatAmount(Number(quote.fiatAmount), fiatCurrency)}
            </ThemedText>
            <ThemedText secondary style={styles.subtitle}>
              {quote.cryptoAmount} {coin.toUpperCase()}
            </ThemedText>
          </View>

          <RowDataContainer>
            <ThemedText style={styles.rowText}>{t('Using')}</ThemedText>
            <ThemedText style={styles.rowText}>
              {t('Transak using')}{' '}
              {!isWalletPayment && selectedCard && !usingNewCard
                ? getTransakSavedCardLabel(selectedCard)
                : paymentMethod?.label}
            </ThemedText>
          </RowDataContainer>
          <ItemDivisor />
          <RowDataContainer style={{paddingTop: 10, paddingBottom: 10}}>
            <ThemedText style={styles.rowText}>{t('Destination')}</ThemedText>
            <SelectedOptionContainer style={{minHeight: 30}}>
              <SelectedOptionCol>
                <CurrencyImage
                  img={wallet.img}
                  badgeUri={currencyBadge}
                  size={12}
                />
                <SelectedOptionText
                  numberOfLines={1}
                  ellipsizeMode={'tail'}
                  style={{marginLeft: 5}}>
                  {wallet.walletName ? wallet.walletName : wallet.currencyName}
                </SelectedOptionText>
              </SelectedOptionCol>
            </SelectedOptionContainer>
          </RowDataContainer>
          <ItemDivisor />
          {exchangeRate ? (
            <>
              <RowDataContainer>
                <ThemedText style={styles.rowText}>
                  {t('Exchange Rate')}
                </ThemedText>
                <ThemedText style={styles.rowText}>
                  {'1 ' + coin.toUpperCase() + ' @ '}
                  {formatFiatAmount(exchangeRate, fiatCurrency)}
                </ThemedText>
              </RowDataContainer>
              <ItemDivisor />
            </>
          ) : null}
          {networkFee ? (
            <>
              <RowDataContainer>
                <ThemedText style={styles.rowText}>
                  {t('Network Fee')}
                </ThemedText>
                <ThemedText style={styles.rowText}>
                  {formatFiatAmount(networkFee, fiatCurrency)}
                </ThemedText>
              </RowDataContainer>
              <ItemDivisor />
            </>
          ) : null}
          {transakFee ? (
            <>
              <RowDataContainer>
                <ThemedText style={styles.rowText}>
                  {t('Partner Fee')}
                </ThemedText>
                <ThemedText style={styles.rowText}>
                  {formatFiatAmount(transakFee, fiatCurrency)}
                </ThemedText>
              </RowDataContainer>
              <ItemDivisor />
            </>
          ) : null}
          {bitpayFee ? (
            <>
              <RowDataContainer>
                <ThemedText style={styles.rowText}>
                  {t('BitPay Fee')}
                </ThemedText>
                <ThemedText style={styles.rowText}>
                  {formatFiatAmount(bitpayFee, fiatCurrency)}
                </ThemedText>
              </RowDataContainer>
              <ItemDivisor />
            </>
          ) : null}
          {!networkFee && !transakFee && !bitpayFee && quote.totalFee > 0 ? (
            <>
              <RowDataContainer>
                <ThemedText style={styles.rowText}>{t('Fees')}</ThemedText>
                <ThemedText style={styles.rowText}>
                  {formatFiatAmount(Number(quote.totalFee), fiatCurrency)}
                </ThemedText>
              </RowDataContainer>
              <ItemDivisor />
            </>
          ) : null}
          <RowDataContainer>
            <H7>{t('Receiving')}</H7>
            <View style={styles.totalContainer}>
              <ThemedText style={styles.cryptoTotalText}>
                {quote.cryptoAmount} {coin.toUpperCase()}
              </ThemedText>
              <ThemedText secondary style={styles.fiatTotalText}>
                {'≈ '}
                {formatFiatAmount(
                  Number(quote.fiatAmount) - Number(quote.totalFee),
                  fiatCurrency,
                )}
              </ThemedText>
            </View>
          </RowDataContainer>
        </ScrollView>

        <View style={styles.bottomSection}>
          <TransakHeadlessDisclaimers
            termsIds={quote.termsIds}
            paymentMethod={headlessPaymentMethod}
            placement={'aboveButton'}
          />
          {isWalletPayment ? (
            <View style={styles.walletButton}>
              {sessionId && headlessPaymentMethod === 'apple_pay' ? (
                <TransakApplePay
                  key={sessionId}
                  sessionId={sessionId}
                  environment={transakHeadlessEnvironment}
                  onReady={() => setFormReady(true)}
                  onClick={onPayButtonClick}
                  onSuccess={onPaymentSuccess}
                  onError={onPaymentFormError}
                />
              ) : null}
              {sessionId && headlessPaymentMethod === 'google_pay' ? (
                <TransakGooglePayFrame
                  key={sessionId}
                  sessionId={sessionId}
                  environment={transakHeadlessEnvironment}
                  onReady={() => setFormReady(true)}
                  onClick={onPayButtonClick}
                  onSuccess={onPaymentSuccess}
                  onError={onPaymentFormError}
                />
              ) : null}
              {!formReady || buttonState ? (
                <View
                  style={[
                    styles.formLoading,
                    {backgroundColor: theme.colors.background},
                  ]}>
                  <ActivityIndicator />
                </View>
              ) : null}
            </View>
          ) : (
            <>
              <Button
                onPress={onPressPay}
                disabled={!!buttonState}
                state={buttonState}
                borderRadius={100}
                height={50}>
                {selectedCard
                  ? confirmButtonText ??
                    t('Pay with card ending in') + ' ' + selectedCard.last4
                  : t('Add a card to continue')}
              </Button>
              {usableSavedCards.length ? (
                <TouchableOpacity
                  disabled={!!buttonState}
                  onPress={() =>
                    hasOtherSelectableCards || !selectedCard
                      ? setShowSelectCardModal(true)
                      : openAddCard()
                  }
                  style={styles.cardLink}>
                  <LinkText>
                    {!selectedCard
                      ? t('Transak linked cards')
                      : hasOtherSelectableCards
                      ? t('Select a different card')
                      : t('Use a different card')}
                  </LinkText>
                </TouchableOpacity>
              ) : null}
            </>
          )}
          <View style={styles.poweredByContainer}>
            <ThemedText secondary style={styles.poweredByText}>
              {t('Powered by')}
            </ThemedText>
            <TransakLogo width={64} height={16} />
          </View>
        </View>
      </SafeAreaView>

      {/* One modal for both the saved cards and the new card form: two
          react-native-modal instances shown at once don't stack on iOS. */}
      <Modal
        deviceHeight={HEIGHT}
        deviceWidth={WIDTH}
        backdropTransitionOutTiming={0}
        backdropOpacity={0.85}
        useNativeDriverForBackdrop={true}
        useNativeDriver={true}
        animationIn={'fadeInUp'}
        animationOut={'fadeOutDown'}
        isVisible={showAddCardModal || showSelectCardModal}
        onBackButtonPress={() => {
          if (buttonState) {
            return;
          }
          if (showAddCardModal) {
            closeAddCard();
          } else {
            setShowSelectCardModal(false);
          }
        }}
        onBackdropPress={() => {
          // The card form fills the screen: a stray tap must not lose it.
          if (showSelectCardModal && !showAddCardModal) {
            setShowSelectCardModal(false);
          }
        }}
        style={{margin: 0, padding: 0, justifyContent: 'flex-end'}}>
        <View
          style={{
            height: showAddCardModal
              ? HEIGHT - keyboardHeight - insets.top
              : CARD_SELECTOR_MODAL_HEIGHT,
            width: '100%',
            backgroundColor: theme.dark ? Black : White,
          }}>
          <View
            style={[
              styles.cardSheetHeader,
              {
                backgroundColor: theme.dark ? '#1a1a1a' : '#f8f8f8',
                borderBottomColor: theme.dark ? '#333' : '#ddd',
              },
            ]}>
            <TouchableOpacity
              style={styles.webViewCloseButton}
              disabled={!!buttonState}
              onPress={() =>
                showAddCardModal
                  ? closeAddCard()
                  : setShowSelectCardModal(false)
              }>
              <ThemedText style={styles.webViewCloseText}>✕</ThemedText>
            </TouchableOpacity>
          </View>
          {showAddCardModal ? (
            <View style={styles.cardSheetContent}>
              <ScrollView keyboardShouldPersistTaps={'handled'}>
                <View style={styles.cardForm}>
                  {sessionId ? (
                    <TransakCard
                      key={sessionId}
                      ref={cardRef}
                      sessionId={sessionId}
                      environment={transakHeadlessEnvironment}
                      onReady={() => setFormReady(true)}
                      onChange={({isValid, errorCode}) => {
                        setCardValid(isValid);
                        setCardStateError(
                          errorCode === 'BIN_BLOCKED'
                            ? t(
                                'This card is not supported. Please use a different card.',
                              )
                            : undefined,
                        );
                      }}
                      onSuccess={onPaymentSuccess}
                      onError={onPaymentFormError}
                    />
                  ) : null}
                  {!formReady ? (
                    <View style={styles.formLoading}>
                      <ActivityIndicator />
                    </View>
                  ) : null}
                </View>
                {cardStateError ? (
                  <Text style={styles.cardError}>{cardStateError}</Text>
                ) : null}
              </ScrollView>
              <View style={styles.bottomSection}>
                <TransakHeadlessDisclaimers
                  termsIds={quote.termsIds}
                  paymentMethod={headlessPaymentMethod}
                  placement={'aboveButton'}
                />
                <Button
                  onPress={payWithNewCard}
                  disabled={!!buttonState || !formReady || !cardValid}
                  state={buttonState}
                  borderRadius={100}
                  height={50}>
                  {confirmButtonText ??
                    t('Pay') +
                      ' ' +
                      formatFiatAmount(Number(quote.fiatAmount), fiatCurrency)}
                </Button>
              </View>
            </View>
          ) : showSelectCardModal ? (
            <TransakSelectCardModal
              cards={usableSavedCards}
              selectedCardId={selectedCard?.paymentIdentifierId}
              paymentMethodId={paymentMethod?.method ?? 'debitCard'}
              onSelectCard={card => {
                setShowSelectCardModal(false);
                setSelectedCard(card);
              }}
              onAddCard={openAddCard}
            />
          ) : null}
        </View>
      </Modal>

      <Modal
        deviceHeight={HEIGHT}
        deviceWidth={WIDTH}
        backdropTransitionOutTiming={0}
        backdropOpacity={0.85}
        useNativeDriverForBackdrop={true}
        useNativeDriver={true}
        animationIn={'fadeInUp'}
        animationOut={'fadeOutDown'}
        isVisible={!!redirectUrl}
        onBackButtonPress={() => finalize('cancelled')}
        style={{margin: 0, padding: 0}}>
        <View style={styles.webViewModalContainer}>
          <View
            style={[
              styles.webViewModalHeader,
              {
                marginTop: insets.top,
                backgroundColor: theme.dark ? '#1a1a1a' : '#f8f8f8',
                borderBottomColor: theme.dark ? '#333' : '#ddd',
              },
            ]}>
            <TouchableOpacity
              style={styles.webViewCloseButton}
              onPress={() => finalize('cancelled')}>
              <ThemedText style={styles.webViewCloseText}>✕</ThemedText>
            </TouchableOpacity>
          </View>
          {redirectUrl ? (
            <WebView
              source={{uri: redirectUrl}}
              style={{paddingBottom: insets.bottom}}
              originWhitelist={['*']}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              setSupportMultipleWindows={false}
              onShouldStartLoadWithRequest={event =>
                handleRedirectNavigation(event.url)
              }
              // Android does not always ask before following a redirect.
              onNavigationStateChange={event => {
                if (getTransakHeadlessRedirectResult(event.url)) {
                  handleRedirectNavigation(event.url);
                }
              }}
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
};

export default TransakBuyHeadlessCheckout;
