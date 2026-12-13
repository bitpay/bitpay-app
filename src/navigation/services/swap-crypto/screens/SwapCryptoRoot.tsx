import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ethers} from 'ethers';
import {
  ActivityIndicator,
  ScrollView,
  View,
  StyleSheet,
  ViewProps,
} from 'react-native';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../../components/safe-area/SafeAreaView';
import {findTokenByCoinAndChain} from '../../utils/token-lookup';
import {useTheme, useNavigation, useRoute} from '@react-navigation/native';
import {useTheme as useStyledTheme} from '../../../../contexts';
import {CommonActions, RouteProp} from '@react-navigation/core';
import {cloneDeep} from '../../../../utils/object';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {SupportedCurrencyOptions} from '../../../../constants/SupportedCurrencyOptions';
import {
  BitpaySupportedCoins,
  BitpaySupportedTokens,
  SUPPORTED_COINS,
  SUPPORTED_TOKENS,
} from '../../../../constants/currencies';
import {
  Action,
  White,
  ProgressBlue,
  Black,
  Slate,
  SlateDark,
  LinkBlue,
  LightBlack,
  Slate10,
  Caution,
} from '../../../../styles/colors';
import {
  SwapCryptoCard,
  ArrowContainer,
  SelectedOptionCol,
  DataText,
  BottomDataText,
  SpinnerContainer,
  BalanceContainer,
  AmountText,
  SwapCardAmountAndWalletContainer,
  WalletSelector,
  WalletSelectorLeft,
  WalletSelectorName,
  WalletSelectorRight,
  SwapCardHeaderContainer,
  SwapCardHeaderTitle,
  SwapCardBottomRowContainer,
  SwapCardAccountChainsContainer,
  WalletBalanceContainer,
  AmountClickableContainer,
  ArrowBox,
  ArrowBoxContainer,
  OfferContainer,
  ItemDivisor,
  SwapCardAccountText,
  SwapCurrenciesButton,
  SwapRecoveryContainer,
} from '../styled/SwapCryptoRoot.styled';
import {SwapCryptoGroupParamList, SwapCryptoScreens} from '../SwapCryptoGroup';
import {CurrencyImage} from '../../../../components/currency-image/CurrencyImage';
import FromWalletSelectorModal from '../components/FromWalletSelectorModal';
import {WalletRowProps} from '../../../../components/list/WalletRow';
import {
  changellyGetPairsParams,
  getChangellyCurrenciesFixedProps,
  getChangellyFixedCurrencyAbbreviation,
  getChangellySupportedChains,
  getChainFromChangellyBlockchain,
  changellyCreateFixTransaction,
  changellyGetFixRateForAmount,
  generateMessageId,
} from '../utils/changelly-utils';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import {
  getBadgeImg,
  getChainFromTokenByAddressKey,
  getCurrencyAbbreviation,
  addTokenChainSuffix,
  sleep,
  formatFiatAmount,
  getCWCChain,
  SolanaTokenData,
  getSolanaATAs,
  getOrCreateAssociatedTokenAddress,
} from '../../../../utils/helper-methods';
import {useLogger} from '../../../../utils/hooks/useLogger';
import {useStore} from 'react-redux';
import type {RootState} from '../../../../store';
import {
  GetName,
  GetPrecision,
  IsERCToken,
  IsEVMChain,
  IsSVMChain,
  IsVMChain,
} from '../../../../store/wallet/utils/currency';
import {getFeeRatePerKb} from '../../../../store/wallet/effects/fee/fee';
import {
  Wallet,
  SendMaxInfo,
  Key,
  TransactionProposal,
  TSSSigningStatus,
  TSSSigningProgress,
} from '../../../../store/wallet/wallet.models';
import {changellyGetCurrencies} from '../../../../store/swap-crypto/effects/changelly/changelly';
import {
  dismissBottomNotificationModal,
  showBottomNotificationModal,
} from '../../../../store/app/app.actions';
import SwapWalletBalanceSvg from '../../../../../assets/img/swap-crypto/swap-wallet-balance.svg';
import ArrowDown from '../../../../../assets/img/swap-crypto/down-arrow.svg';
import InfoSvg from '../../../../../assets/img/info.svg';
import {AppActions} from '../../../../store/app';
import {useTranslation} from 'react-i18next';
import {
  createTxProposal,
  getEstimateGas,
  getSendMaxInfo,
  handleCreateTxProposalError,
  publishAndSign,
} from '../../../../store/wallet/effects/send/send';
import {
  FormatAmountStr,
  GetExcludedUtxosMessage,
  parseAmountToStringIfBN,
  SatToUnit,
  SatToUnitString,
  ToBaseUnits,
} from '../../../../store/wallet/effects/amount/amount';
import {uniqBy} from '../../../../utils/array';
import {
  addWallet,
  AddWalletData,
  getDecryptPassword,
} from '../../../../store/wallet/effects/create/create';
import {
  CustomErrorMessage,
  WrongPasswordError,
} from '../../../wallet/components/ErrorMessages';
import {startUpdateWalletStatus} from '../../../../store/wallet/effects/status/status';
import ExternalServicesLoadingWalletSkeleton from '../../components/ExternalServicesLoadingWalletSkeleton';
import SwapCryptoBalanceSkeleton from './SwapCryptoBalanceSkeleton';
import BalanceDetailsModal from '../../../wallet/components/BalanceDetailsModal';
import SelectorArrowRight from '../../../../../assets/img/selector-arrow-right.svg';
import {
  ExternalServicesConfig,
  SwapCryptoConfig,
} from '../../../../store/external-services/external-services.types';
import {
  getExternalServicesConfig,
  getCachedExternalServicesConfig,
  isExternalServicesConfigCacheFresh,
} from '../../../../store/external-services/external-services.effects';
import {StackActions} from '@react-navigation/native';
import {Analytics} from '../../../../store/analytics/analytics.effects';
import SheetModal from '../../../../components/modal/base/sheet/SheetModal';
import GlobalSelect from '../../../wallet/screens/GlobalSelect';
import {getExternalServiceSymbol} from '../../utils/external-services-utils';
import usePreloadedCustomGlobalSelectList from '../../../wallet/screens/usePreloadedCustomGlobalSelectList';
import {
  ChangellyCurrency,
  ChangellyCurrencyBlockchain,
  ChangellyRateResult,
} from '../../../../store/swap-crypto/models/changelly.models';
import {thorswapGetCurrencies} from '../../../../store/swap-crypto/effects/thorswap/thorswap';
import {
  getNameFromThorswapFullName,
  thorswapEnv,
} from '../utils/thorswap-utils';
import {
  ThorswapCurrency,
  ThorswapGetCurrenciesRequestData,
} from '../../../../store/swap-crypto/models/thorswap.models';
import {
  isSwapPartnerEligibleForWallets,
  isUnsupportedSwapMultisig,
  SwapCryptoExchangeKey,
  SwapCryptoSupportedExchanges,
} from '../utils/swap-crypto-utils';
import {
  canKeepSwapAmount,
  CombinedSwapLimits,
  combineSwapLimits,
  createSwapLimitsLoader,
  getSwapAmountError,
  getSwapLimitsCacheKey,
  getSwapSendMaxCap,
  isQuotedSwapAmount,
  isSameWalletPick,
  isSwapAssetListed,
  isSwapToStillSupported,
  shouldAutoOpenSwapAmount,
} from '../utils/swap-limits';
import {
  formatSwapCryptoAmount,
  sortSwapCoinsBySupportedOrder,
} from '../utils/swap-crypto-format-utils';
import {moonpaySwapGetTokenList} from '../../../../store/swap-crypto/effects/moonpay-swap/moonpay-swap';
import {
  getChainFromMoonpaySwapChainId,
  getMoonpaySwapChainId,
  getMoonpaySwapError,
  getMoonpaySwapActionMismatch,
  getMoonpaySwapReceiveFiat,
  getMoonpaySwapShownTxData,
  getMoonpaySwapSourceTokenFee,
  getMoonpaySwapErrorMessage,
  getMoonpaySwapErrorKind,
  getMoonpaySwapTokenAddress,
  isMoonpaySwapDepositFlow,
  isMoonpaySwapDepositTx,
  isMoonpaySwapEvmTx,
  MOONPAY_SWAP_DEFAULT_SLIPPAGE,
  moonpaySwapEnv,
  moonpaySwapToUnitAmount,
  getMoonpayApproveTxOutcome,
  moonpayAllowanceCovers,
  MoonpayApproveTxOutcome,
  parseMoonpayAllowance,
} from '../utils/moonpay-swap-utils';
import {
  AmountActionStamp,
  FromBalanceRefresh,
  getLatestWallet,
  getPreselectedWalletSide,
  getPercentPillAmount,
  getRefreshedPreselectedWalletSide,
  getSheetWalletLimit,
  getSpendableForFundsCheck,
  isAmountActionCurrent,
  isFromBalanceConfirmed,
  nextPreselectRecheck,
  shouldMovePreselectedWalletToTo,
} from '../utils/swap-from-balance';
import {createPaymentGate} from '../utils/payment-gate';
import {getOfferSelection} from '../utils/swap-offer-selection';
import {
  MoonpaySwapActionData,
  MoonpaySwapActionRequestData,
  MoonpaySwapEvmTransaction,
  MoonpaySwapPathsData,
  MoonpaySwapStatus,
  MoonpaySwapTokenListByChain,
} from '../../../../store/swap-crypto/models/moonpay-swap.models';
import {
  getDecodedTransactionsByHash,
  getERC20TokenAllowance,
} from '../../../../store/moralis/moralis.effects';
import {
  changellyTxData,
  moonpaySwapTxData,
  SwapCryptoLimits,
} from '../../../../store/swap-crypto/swap-crypto.models';
import Blockie from '../../../../components/blockie/Blockie';
import {
  buildUIFormattedWallet,
  getEVMAccountName,
  GetProtocolPrefixAddress,
  toFiat,
} from '../../../../store/wallet/utils/wallet';
import {
  useOngoingProcess,
  usePaymentSent,
  useTokenContext,
} from '../../../../contexts';
import {
  isTSSKey,
  isTSSWallet,
} from '../../../../store/wallet/effects/tss-send/tss-send';
import SwapCryptoOfferSelector, {
  OfferSelectorContainerLeft,
  OfferSelectorContainerRight,
  OfferSelectorText,
  SwapCryptoOffer,
} from '../components/SwapCryptoOfferSelector';
import {createWalletAddress} from '../../../../store/wallet/effects/address/address';
import {BwcProvider} from '../../../../lib/bwc';
import {HEIGHT, WIDTH} from '../../../../components/styled/Containers';
import ChangellyPoliciesModal from '../components/ChangellyPoliciesModal';
import {useTSSCallbacks} from '../../../../utils/hooks/useTSSCalbacks';
import {RootStacks} from '../../../../Root';
import {TabsScreens} from '../../../tabs/TabsStack';
import {ExternalServicesSettingsScreens} from '../../../tabs/settings/external-services/ExternalServicesGroup';
import {BWCErrorMessage} from '../../../../constants/BWCError';
import {SwapCryptoActions} from '../../../../store/swap-crypto';
import SwipeButton from '../../../../components/swipe-button/SwipeButton';
import {
  CheckBoxTextContainer,
  PoliciesText,
  RowLabel,
  SwapCheckBoxContainer,
  SwapCheckboxText,
} from '../styled/SwapCryptoCheckout.styled';
import Checkbox from '../../../../components/checkbox/Checkbox';
import SwapCryptoTxDataSkeleton from './SwapCryptoTxDataSkeleton';
import TSSProgressTracker from '../../../wallet/components/TSSProgressTracker';
import SwapCryptoFiatSwitcherIcon from '../../../../components/icons/external-services/swap/SwapCryptoFiatSwitcherIcon';
import BottomAmountModal from '../components/BottomAmountModal';
import SwapCryptoCountdown from '../components/SwapCryptoCountdown';
import Button from '../../../../components/button/Button';
import {H5, Paragraph} from '../../../../components/styled/Text';
import {waitUntil} from '../utils/wait-until';
import {
  SwapErrorStage,
  captureGenerations,
  classifySwapError,
  getMoonpayCheckoutErrorStage,
  getSwapCreateTxErrorMessage,
  getSwapErrorRecovery,
  getSwapErrorText,
  getSwapErrorUserMessage,
  getSwapUserErrorMessage,
  isSwapQuoteExpired,
  parseSwapExpiry,
  QuoteExpiryKey,
  SwapErrorKind,
  createCheckoutLock,
  runAfterBroadcast,
  runSwapRetry,
  shouldHandleQuoteExpiry,
  swapUserError,
} from '../utils/swap-error-recovery';
import {
  SWAP_CRYPTO_CACHE_TTL,
  getSwapCryptoPrefetchedData,
  setSwapCryptoPrefetchedData,
} from '../../../../store/swap-crypto/swap-crypto.effects';

export type SwapCryptoRootScreenParams =
  | {
      selectedWallet?: Wallet;
      selectedAccount?: string;
      partner?: SwapCryptoExchangeKey;
    }
  | undefined;

export interface SwapLimits {
  minAmount?: number;
  maxAmount?: number;
}

export interface SwapCryptoCoin {
  currencyAbbreviation: string;
  symbol: string;
  chain: string;
  name: string;
  protocol?: string;
  logoUri?: any;
  badgeUri?: any;
  tokenAddress?: string;
  supportedBy?: {
    changelly?: boolean;
    thorswap?: boolean;
    moonpay?: boolean;
  };
}

export interface SwapCryptoExchange {
  key: SwapCryptoExchangeKey;
  showOffer: boolean;
  supportedCoins: SwapCryptoCoin[] | undefined;
  disabled: boolean; // The offer card is shown but with an error message
  offerError: string | undefined;
  limits?: SwapCryptoLimits;
}

export type PreLoadPartnersData = {
  [key in SwapCryptoExchangeKey]: SwapCryptoExchange;
};

const swapCryptoExchangesDefault: PreLoadPartnersData = {
  changelly: {
    key: 'changelly',
    showOffer: true,
    supportedCoins: undefined,
    disabled: false,
    offerError: undefined,
    limits: {
      min: undefined,
      max: undefined,
    },
  },
  thorswap: {
    key: 'thorswap',
    showOffer: true,
    supportedCoins: undefined,
    disabled: false,
    offerError: undefined,
    limits: undefined,
  },
  moonpay: {
    key: 'moonpay',
    showOffer: true,
    supportedCoins: undefined,
    disabled: false,
    offerError: undefined,
    limits: undefined,
  },
};

const styles = StyleSheet.create({
  swapCryptoContainer: {
    flex: 1,
  },
  globalSelectContainer: {
    flex: 1,
  },
  offerSelectorItemRow: {
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 48,
  },
  offerSelectorContainer: {
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 0,
    marginRight: 15,
    marginBottom: 15,
    marginLeft: 15,
    paddingVertical: 0,
    paddingHorizontal: 16,
  },
});

const SwapCryptoContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <SafeAreaView
    style={[styles.swapCryptoContainer, style]}
    edges={ALL_EDGES}
    {...rest}
  />
);

const GlobalSelectContainer: React.FC<ViewProps> = ({style, ...rest}) => {
  const theme = useStyledTheme();
  return (
    <View
      style={[
        styles.globalSelectContainer,
        {backgroundColor: theme.dark ? Black : White},
        style,
      ]}
      {...rest}
    />
  );
};

const OfferSelectorItemRow: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.offerSelectorItemRow, style]} {...rest} />
);

const OfferSelectorContainer: React.FC<
  ViewProps & {isSmallScreen?: boolean}
> = ({style, isSmallScreen: _isSmallScreen, ...rest}) => {
  const theme = useStyledTheme();
  return (
    <View
      style={[
        styles.offerSelectorContainer,
        {
          borderColor: theme.dark ? LightBlack : '#eaeaea',
          backgroundColor: theme.dark ? LightBlack : Slate10,
        },
        style,
      ]}
      {...rest}
    />
  );
};

let swapCryptoConfig: SwapCryptoConfig | undefined;

// Our supported currencies in display order, keyed like swap coin symbols.
const getSupportedCurrencyOrder = (): string[] =>
  SupportedCurrencyOptions.map(currency =>
    currency.chain
      ? getCurrencyAbbreviation(currency.currencyAbbreviation, currency.chain)
      : currency.currencyAbbreviation,
  );

const SwapCryptoRoot: React.FC = () => {
  const {t} = useTranslation();
  const theme = useTheme();
  const _isSmallScreen = HEIGHT < 700;
  const navigation = useNavigation();
  const dispatch = useAppDispatch();

  // The status reducer stores a copy of the wallet, so a wallet object held
  // from before a forced refresh keeps the old balance. Read it back from the
  // store when the balance matters
  const getStoreWallet = (wallet: Wallet): Wallet =>
    dispatch<Wallet>((_dispatch, getState) =>
      getLatestWallet(getState().WALLET.keys, wallet),
    );
  const logger = useLogger();
  const BWC = BwcProvider.getInstance();
  const scrollViewRef = useRef<ScrollView>(null);
  const {showOngoingProcess, hideOngoingProcess} = useOngoingProcess();
  const keys: {[key: string]: Key} = useAppSelector(({WALLET}) => WALLET.keys);
  const selectedSwapToChainFilter = useAppSelector(
    ({APP}) => APP.selectedLocalChainFilterOption,
  );
  const bottomNotificationVisible = useAppSelector(
    ({APP}) => APP.showBottomNotificationModal,
  );
  const {tokenOptionsByAddress, tokenDataByAddress} = useTokenContext();
  const rates = useAppSelector(({RATE}) => RATE.rates);
  const defaultAltCurrency = useAppSelector(({APP}) => APP.defaultAltCurrency);
  const prefetchedOpts = getSwapCryptoPrefetchedData();
  const route =
    useRoute<
      RouteProp<SwapCryptoGroupParamList, SwapCryptoScreens.SWAP_CRYPTO_ROOT>
    >();
  const [amountModalVisible, setAmountModalVisible] = useState(false);
  const [fromWalletSelectorModalVisible, setFromWalletSelectorModalVisible] =
    useState(false);
  const [toWalletSelectorModalVisible, setToWalletSelectorModalVisible] =
    useState(false);
  const [balanceDetailsModalVisible, setBalanceDetailsModalVisible] =
    useState<boolean>(false);
  const [fromWalletSelected, setFromWalletSelected] = useState<Wallet>();
  const [uiFormattedWallet, setUiFormattedWallet] = useState<WalletRowProps>();
  const [useDefaultToWallet, setUseDefaultToWallet] = useState<boolean>(false);
  const [toWalletSelected, setToWalletSelected] = useState<Wallet>();
  const [amountFrom, setAmountFrom] = useState<number>(0);
  const [displayAmount, setDisplayAmount] = useState<string>();
  const [confirmedAmountFrom, setConfirmedAmountFrom] = useState<number>();
  // Bumped when an edited amount is confirmed, so re-entering the same amount
  // still re-quotes
  const [quoteRequestId, setQuoteRequestId] = useState(0);
  // Set by every edit in the amount sheet (keys and pills). Closing the sheet
  // (or backgrounding the app with it open) without an edit must not re-quote:
  // that would drop the chosen offer and create a new checkout.
  const amountDirtyRef = useRef(false);
  const [amountTo, setAmountTo] = useState<number>();
  // The header's fiat value. Worked out from amountFrom, so it always shows
  // the amount the rows below it and the checkout use, whatever set it
  const formatedAmountFrom = useMemo(() => {
    if (!fromWalletSelected || !amountFrom) {
      return '';
    }
    const {currencyAbbreviation, chain, tokenAddress} = fromWalletSelected;
    const precision = dispatch(
      GetPrecision(currencyAbbreviation, chain, tokenAddress),
    );
    if (!precision) {
      return '';
    }
    return formatFiatAmount(
      dispatch(
        toFiat(
          amountFrom * precision.unitToSatoshi,
          defaultAltCurrency.isoCode,
          currencyAbbreviation,
          chain,
          rates,
          tokenAddress,
        ),
      ),
      defaultAltCurrency.isoCode,
    );
  }, [
    amountFrom,
    fromWalletSelected,
    rates,
    defaultAltCurrency.isoCode,
    dispatch,
  ]);
  const [swapCryptoSupportedCoinsFrom, setSwapCryptoSupportedCoinsFrom] =
    useState<SwapCryptoCoin[]>();
  const [swapCryptoSupportedCoinsTo, setSwapCryptoSupportedCoinsTo] = useState<
    SwapCryptoCoin[]
  >([]);
  const pendingToWalletSelectionRef = useRef<
    | {
        toWallet?: Wallet;
        createToWalletData?: AddWalletData;
      }
    | undefined
  >(undefined);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingEnterAmountBtn, setLoadingEnterAmountBtn] =
    useState<boolean>(false);
  const [loadingWalletFromStatus, setLoadingWalletFromStatus] =
    useState<boolean>(false);
  const [useSendMax, setUseSendMax] = useState<boolean>(false);
  const [sendMaxInfo, setSendMaxInfo] = useState<SendMaxInfo | undefined>();
  const [selectedOffer, setSelectedOffer] = useState<
    SwapCryptoOffer | undefined
  >();
  const [offersLoading, setOffersLoading] = useState<boolean>(false);
  let selectedWallet = route.params?.selectedWallet;
  const selectedAccountAddress = route.params?.selectedAccount;
  // ~21k token symbols: built once per token list, not on every render
  // (each rebuild was ~60-90 ms of JS on every keypress and modal toggle).
  // Set so the per-currency filters below are O(1) instead of scanning 21k.
  const allSupportedTokens: Set<string> = useMemo(
    () =>
      new Set<string>([
        ...Object.entries(tokenOptionsByAddress).map(([k, {symbol}]) => {
          const chain = getChainFromTokenByAddressKey(k);
          return getExternalServiceSymbol(symbol.toLowerCase(), chain);
        }),
        ...SUPPORTED_TOKENS,
      ]),
    [tokenOptionsByAddress],
  );
  const preSetPartner: SwapCryptoExchangeKey | undefined =
    route.params?.partner &&
    SwapCryptoSupportedExchanges.includes(
      route.params.partner.toLowerCase() as SwapCryptoExchangeKey,
    )
      ? (route.params.partner.toLowerCase() as SwapCryptoExchangeKey)
      : undefined;
  const SupportedChains: string[] = SUPPORTED_COINS;
  const [swapLimits, setSwapLimits] = useState<SwapLimits>({
    minAmount: undefined,
    maxAmount: undefined,
  });
  // false while the limits for the current pair are on their way: quoting
  // then would use the previous pair's limits
  const [swapLimitsReady, setSwapLimitsReady] = useState(false);
  // Limits per pair and partner set for the life of the screen
  const [swapLimitsLoader] = useState(() =>
    createSwapLimitsLoader<SwapCryptoExchangeKey>(),
  );
  const [selectedPillValue, setSelectedPillValue] = useState<number | string>();
  // Set by a From or To pick that changes the wallet: the amount sheet opens
  // by itself once that pick leaves both wallets selected and no amount
  const autoOpenAmountRef = useRef(false);
  // What is selected now, for code that runs after an await
  const latestSelectionRef = useRef({
    fromWalletSelected,
    toWalletSelected,
    useDefaultToWallet,
    confirmedAmountFrom,
    useSendMax,
    selectedOffer,
  });
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: setFromWallet reads the selection as it is after its balance refresh, not as it was when the pick started
  latestSelectionRef.current = {
    fromWalletSelected,
    toWalletSelected,
    useDefaultToWallet,
    confirmedAmountFrom,
    useSendMax,
    selectedOffer,
  };

  // Refs to capture raw API responses during conventional fetch (for cache write-back)
  const changellyRawRef = useRef<ChangellyCurrency[] | undefined>(undefined);
  const thorswapRawRef = useRef<ThorswapCurrency[] | undefined>(undefined);
  const moonpayRawRef = useRef<MoonpaySwapTokenListByChain | undefined>(
    undefined,
  );

  // Checkout props
  // Unix seconds the Changelly order must be paid by. The countdown itself
  // ticks in SwapCryptoCountdown, so the screen does not re-render every second
  const [paymentExpiresAt, setPaymentExpiresAt] = useState<number>();
  const [paymentExpired, setPaymentExpired] = useState(false);
  // A checkout that failed before anything was signed. The user stays here and
  // either asks for a new quote for the same pair and amount (retry) or, when
  // the amount itself was refused, picks another one (editAmount)
  const [checkoutError, setCheckoutError] = useState<{
    msg: string;
    action: 'retry' | 'editAmount';
  }>();
  // Held once publishAndSign was started for the current checkout, or once
  // the ERC-20 approve swipe was committed. A tx may be on its way, so from
  // then on nothing may sign again or start a new checkout: no expiry or error
  // offers one, the slide, amount, wallet and offer pickers are locked, and an
  // offer change is ignored. Released only when signing stopped before
  // anything was signed, or (approve) once the allowance is confirmed. The
  // state mirrors the lock for rendering
  const [checkoutLockState, setCheckoutLockState] = useState({
    signAttempted: false,
    approveAttempted: false,
  });
  const [checkoutLock] = useState(() =>
    createCheckoutLock(setCheckoutLockState),
  );
  const checkoutLocked =
    checkoutLockState.signAttempted || checkoutLockState.approveAttempted;
  // The checkout and expiry the "Get new quote" panel was already opened for,
  // so a remounted countdown does not report (and track) the same expiry twice
  const expiryHandledForRef = useRef<QuoteExpiryKey | undefined>(undefined);
  // retrySwapQuote is running (the sheet and the panel both offer it)
  const retryInFlightRef = useRef(false);
  // Whether the checkout the recovery panel was opened for was replaced since
  const recoveryPanelReplacedRef = useRef<(() => boolean) | undefined>(
    undefined,
  );
  const [resetSwipeButton, setResetSwipeButton] = useState(false);
  // The offer selector's way to change the offer. Ignored while a sign may be
  // under way, so the checkout being signed is never swapped for another.
  // getOfferSelection says which amount goes with the offer, and drops a
  // quote that finishes while the amount is being edited
  const onSelectOffer = useCallback(
    (offer: SwapCryptoOffer | undefined) => {
      if (checkoutLock.isLocked()) {
        return;
      }
      const {selectedOffer: current, confirmedAmountFrom: entered} =
        latestSelectionRef.current;
      const selection = getOfferSelection({
        offer,
        current,
        confirmedAmountFrom: entered,
        amountDirty: amountDirtyRef.current,
      });
      if (selection.amountFrom !== undefined) {
        setAmountFrom(selection.amountFrom);
      }
      setSelectedOffer(selection.offer);
    },
    [checkoutLock],
  );
  // const [amountExpectedFrom, setAmountExpectedFrom] =
  //     useState<number>(amountFrom);
  // The Solana token-account owner each built proposal needs, keyed by
  // proposal id, so a payment never uses the owner of another checkout
  const ataOwnerByTxpIdRef = useRef<Record<string, string>>({});
  const [ctxp, setCtxp] = useState<Partial<TransactionProposal>>();
  const [txData, setTxData] = useState<any>();
  const {showPaymentSent, hidePaymentSent} = usePaymentSent();
  const [loadingCreateTx, setLoadingCreateTx] = useState(false);
  const [displayInFiat, setDisplayInFiat] = useState(true);

  let addressFrom: string; // Refund address
  let addressTo: string; // Receiving address
  let payinExtraId: string;
  let status: string;
  let payinAddress: string;

  // Changelly
  const [changellyPoliciesModalVisible, setChangellyPoliciesModalVisible] =
    useState(false);
  const [exchangeTxId, setExchangeTxId] = useState<string>();
  // Same id, readable from callbacks made before it was set
  const exchangeTxIdRef = useRef<string | undefined>(undefined);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showCheckTermsMsg, setShowCheckTermsMsg] = useState(false);

  // MoonPay
  const [moonpayActionData, setMoonpayActionData] =
    useState<MoonpaySwapActionData>();
  // An ERC-20 quote whose router still needs an allowance. The approval is
  // asked for when the user slides, not as soon as the offer is picked
  const [moonpayPendingApproval, setMoonpayPendingApproval] = useState<{
    checkoutKey: string;
    spenderAddress: string;
    ownerAddress: string;
    actionData: MoonpaySwapActionData;
    walletDecimals: number;
    // What the quote already tells, shown while the swap proposal can't exist
    quote: {
      totalExchangeFee?: number;
      totalExchangeFeeFiat?: string;
      totalExchangeFeeCoin: string;
    };
  }>();
  // A MoonPay checkout drops its results if a newer one started, or if the
  // pair, amount or offer changed while it waited on the network
  const moonpayCheckoutGenRef = useRef(0);
  const moonpayCheckoutKeyRef = useRef('');
  const selectedOfferRef = useRef<typeof selectedOffer>(undefined);
  // A Changelly checkout drops its results once the offer changes, so a late
  // reply cannot overwrite the proposal of the offer now on screen
  const changellyCheckoutGenRef = useRef(0);
  // Stops the approval poll, and what follows it, once the screen is gone
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      // A limits reply still on its way would write the partners' limits,
      // which are module state, for the next swap screen
      swapLimitsLoader.cancel();
    };
  }, [swapLimitsLoader]);

  // From-wallet balance. Picking a From wallet forces a status refresh, since
  // the stored balance can be minutes old, but the screen no longer waits for
  // it: it shows the stored balance and the refresh lands in the store.
  // Balance reads go through the store wallet (getStoreWallet, or
  // fromWalletBalance in render), never fromWalletSelected.balance, and the
  // amount check and MAX wait for a refresh that is still running.
  // fromWalletSelected itself is never replaced by the refreshed copy: a new
  // object re-fetches limits and re-quotes, which drops the chosen offer and
  // creates a new Changelly order.
  // fromServer: getStatus answered, so a 0 balance is real (see
  // getSpendableForFundsCheck)
  const fromBalanceRefreshRef = useRef<
    FromBalanceRefresh & {promise: Promise<boolean>}
  >(undefined);
  // The latest From refresh. A new object on every change, so effects that
  // wait for a refresh to finish run even if start and end render together
  const [fromBalanceRefreshState, setFromBalanceRefreshState] =
    useState<FromBalanceRefresh>();
  // An amount check is waiting for that refresh. Owned by the latest check of
  // the current From pick
  const [awaitingFromBalance, setAwaitingFromBalance] = useState(false);
  // The pill waiting for that refresh (MAX, or 50%/75%) or for its send-max
  // figure (MAX). Owned by the latest amount action of the current From pick
  const [loadingPill, setLoadingPill] = useState<string>();
  // On from the swipe (straight to signing, or to the MoonPay approval
  // first) until the swap is sent or the swipe is abandoned
  const [paymentInProgress, setPaymentInProgress] = useState(false);
  const [paymentGate] = useState(() => createPaymentGate(setPaymentInProgress));
  // A pre-selected wallet put on From from its stored balance: checked again
  // when its refresh is done. Any wallet the user picks disarms it
  const preselectRecheckWalletIdRef = useRef<string>(undefined);
  const checkAmountRunRef = useRef(0);
  // Counts From picks, so an async wait can tell its pick was replaced. A
  // wallet id can't: picking A, then B, then A again gives the same id
  const fromPickRef = useRef(0);
  // Counts the user's amount actions (pills, keypad, closing the sheet), so a
  // MAX still waiting can tell the user has moved on
  const amountActionRef = useRef(0);
  // Counts To picks, so a pre-selected wallet's late refresh can tell the
  // user has chosen a destination meanwhile
  const toPickRef = useRef(0);
  // A To pick is being applied after its sheet closed (password, addWallet)
  const applyingToWalletSelectionRef = useRef(false);
  const getAmountActionStamp = (): AmountActionStamp => ({
    action: amountActionRef.current,
    pick: fromPickRef.current,
  });
  const fromWalletBalance = fromWalletSelected
    ? getLatestWallet(keys, fromWalletSelected).balance
    : undefined;
  // The From refresh is still running: the stored balance may be stale
  const fromBalancePending =
    !!fromWalletSelected &&
    fromBalanceRefreshState?.walletId === fromWalletSelected.id &&
    !fromBalanceRefreshState.done;

  // Resolves fromServer: true when getStatus answered
  const refreshFromWalletBalance = (wallet: Wallet): Promise<boolean> => {
    const key = keys[wallet.keyId];
    const refresh = {
      walletId: wallet.id,
      done: false,
      fromServer: false,
      promise: Promise.resolve(false),
    };
    refresh.promise = (async () => {
      let fromServer = false;
      try {
        // false when getStatus failed and the stored status was kept
        fromServer =
          (await dispatch(
            startUpdateWalletStatus({key, wallet, force: true}),
          )) === true;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logger.warn('Failed to update balances from Swap Crypto: ' + errMsg);
      }
      refresh.fromServer = fromServer;
      refresh.done = true;
      // A later pick started its own refresh, so this result is for a wallet
      // that is no longer selected. Its balance is in the store; nothing else
      // here depends on it
      if (isMountedRef.current && fromBalanceRefreshRef.current === refresh) {
        setFromBalanceRefreshState({
          walletId: wallet.id,
          done: true,
          fromServer,
        });
      }
      return fromServer;
    })();
    fromBalanceRefreshRef.current = refresh;
    setFromBalanceRefreshState({
      walletId: wallet.id,
      done: false,
      fromServer: false,
    });
    return refresh.promise;
  };

  const isFromBalanceRefreshPending = (wallet: Wallet): boolean => {
    const refresh = fromBalanceRefreshRef.current;
    return refresh?.walletId === wallet.id && !refresh.done;
  };

  // The store wallet once its refresh, if still running, is done
  const getFreshFromWallet = async (wallet: Wallet): Promise<Wallet> => {
    const refresh = fromBalanceRefreshRef.current;
    if (refresh?.walletId === wallet.id && !refresh.done) {
      await refresh.promise;
    }
    return getStoreWallet(wallet);
  };

  // Threshold Signature Scheme (TSS)
  const [showTSSProgressModal, setShowTSSProgressModal] = useState(false);
  const [tssStatus, setTssStatus] = useState<TSSSigningStatus>('initializing');
  const [tssProgress, setTssProgress] = useState<TSSSigningProgress>({
    currentRound: 0,
    totalRounds: 4,
    status: 'pending',
  });
  const [tssCopayers, setTssCopayers] = useState<
    Array<{id: string; name: string; signed: boolean}>
  >([]);

  // Whether the TSS progress sheet is still on its way out. A TSS sign error
  // closes it right before the error sheet opens, which iOS would drop, so
  // showError waits for its onModalHide as it does for the amount sheet
  const tssSheetStateRef = useRef<'shown' | 'hiding' | 'hidden'>('hidden');
  const tssSheetListenersRef = useRef(new Set<() => void>());
  const setTssProgressModalVisible = useCallback((visible: boolean) => {
    if (visible) {
      tssSheetStateRef.current = 'shown';
    } else if (tssSheetStateRef.current === 'shown') {
      tssSheetStateRef.current = 'hiding';
    }
    setShowTSSProgressModal(visible);
  }, []);
  const onTssSheetHide = () => {
    tssSheetStateRef.current = 'hidden';
    tssSheetListenersRef.current.forEach(listener => listener());
  };

  const tssCallbacks = useTSSCallbacks({
    setTssStatus,
    setTssProgress,
    setTssCopayers,
    tssCopayers,
    setShowTSSProgressModal: setTssProgressModalVisible,
    setResetSwipeButton,
  });

  // Whether the amount sheet is still on its way out. An error sheet opened
  // while it closes is dropped on iOS, so showError waits for its onModalHide
  const amountSheetStateRef = useRef<'shown' | 'hiding' | 'hidden'>('hidden');
  const amountSheetListenersRef = useRef(new Set<() => void>());
  const onAmountSheetHide = () => {
    amountSheetStateRef.current = 'hidden';
    amountSheetListenersRef.current.forEach(listener => listener());
  };

  // react-redux store, read directly so a wait can follow APP changes
  const store = useStore<RootState>();
  const DISMISS_WAIT_TIMEOUT_MS = 1500;
  const waitOngoingProcessHidden = () =>
    waitUntil(
      () => store.getState().APP.activeModalId !== 'ongoingProcess',
      store.subscribe,
      DISMISS_WAIT_TIMEOUT_MS,
    );
  const waitAmountSheetHidden = () =>
    waitUntil(
      () => amountSheetStateRef.current !== 'hiding',
      listener => {
        amountSheetListenersRef.current.add(listener);
        return () => {
          amountSheetListenersRef.current.delete(listener);
        };
      },
      DISMISS_WAIT_TIMEOUT_MS,
    );
  const waitTssSheetHidden = () =>
    waitUntil(
      () => tssSheetStateRef.current !== 'hiding',
      listener => {
        tssSheetListenersRef.current.add(listener);
        return () => {
          tssSheetListenersRef.current.delete(listener);
        };
      },
      DISMISS_WAIT_TIMEOUT_MS,
    );

  const showModal = (id: string) => {
    if (checkoutLock.isLocked()) {
      // Amount and wallets are locked while a swap tx may be on its way
      return;
    }
    switch (id) {
      case 'fromWalletSelector':
        setFromWalletSelectorModalVisible(true);
        break;
      case 'toWalletSelector':
        setToWalletSelectorModalVisible(true);
        break;
      case 'amount':
        amountSheetStateRef.current = 'shown';
        setAmountModalVisible(true);
        break;
      default:
        break;
    }
  };

  const hideModal = (id: string) => {
    switch (id) {
      case 'fromWalletSelector':
        setFromWalletSelectorModalVisible(false);
        break;
      case 'toWalletSelector':
        setToWalletSelectorModalVisible(false);
        break;
      case 'amount':
        if (amountSheetStateRef.current === 'shown') {
          amountSheetStateRef.current = 'hiding';
        }
        setAmountModalVisible(false);
        break;
      default:
        break;
    }
  };

  const {
    preloadedListRef: swapToGlobalSelectCacheRef,
    preload: preloadSwapToGlobalSelect,
  } = usePreloadedCustomGlobalSelectList({
    navigation,
    keys,
    customToSelectCurrencies: swapCryptoSupportedCoinsTo,
    selectedChainFilterOption: selectedSwapToChainFilter,
    livenetOnly: true,
  });

  // undefined only when the balance is unknown: 0 is an empty wallet
  const getSpendableUnits = useCallback(
    (wallet: Wallet): number | undefined =>
      wallet.balance?.satSpendable != null
        ? dispatch(
            SatToUnit(
              wallet.balance.satSpendable,
              wallet.currencyAbbreviation,
              wallet.chain,
              wallet.tokenAddress,
            ),
          )
        : undefined,
    [dispatch],
  );

  // The latest checkAmount, for a check deferred until the balance refresh
  const checkAmountRef =
    useRef<(amountToCheck: number, balanceRefreshed?: boolean) => void>(
      undefined,
    );
  const checkAmount = useCallback(
    (amountToCheck: number, balanceRefreshed?: boolean) => {
      const run = ++checkAmountRunRef.current;
      if (
        !balanceRefreshed &&
        fromWalletSelected &&
        amountToCheck &&
        isFromBalanceRefreshPending(fromWalletSelected)
      ) {
        // The refresh started when the wallet was picked is still running:
        // check against its balance, not the stored one
        const pick = fromPickRef.current;
        setAwaitingFromBalance(true);
        getFreshFromWallet(fromWalletSelected).then(() => {
          // A later check or From pick replaces this one and owns the
          // spinner: a new pick clears it, a later check sets or clears it
          if (
            !isMountedRef.current ||
            run !== checkAmountRunRef.current ||
            pick !== fromPickRef.current
          ) {
            return;
          }
          checkAmountRef.current?.(amountToCheck, true);
        });
        return;
      }
      // This is the latest check: nothing is waiting any more
      setAwaitingFromBalance(false);
      const amountEdited = amountDirtyRef.current;
      amountDirtyRef.current = false;
      if (!fromWalletSelected || !amountToCheck) {
        setLoading(false);
        return;
      }

      // The store wallet: fromWalletSelected keeps the balance it was picked
      // with. A 0 counts only once this screen's refresh got it from the
      // server: the default balance is 0 and a failed refresh keeps the stored
      // one. Reads the ref: a check run right after the refresh is ahead of
      // render
      const spendableAmount = getSpendableForFundsCheck(
        getSpendableUnits(getStoreWallet(fromWalletSelected)),
        isFromBalanceConfirmed(
          fromBalanceRefreshRef.current,
          fromWalletSelected.id,
        ),
      );

      const amountError = getSwapAmountError({
        amount: amountToCheck,
        spendable: spendableAmount,
        limits: swapLimits,
      });
      logger.debug(
        `Checking amountFrom ${amountToCheck} against spendableAmount ${spendableAmount} and swap limits ${JSON.stringify(
          swapLimits,
        )}: ${amountError ?? 'valid'}`,
      );

      // Keep an out-of-range amount as typed instead of wiping it: the offer
      // row says what is wrong, and checks again once this pair's limits load
      if (amountError) {
        setLoading(false);
        setSelectedOffer(undefined);
        setCtxp(undefined);
        setTxData(undefined);
      }
      setConfirmedAmountFrom(amountToCheck);
      if (amountEdited) {
        setQuoteRequestId(id => id + 1);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getStoreWallet is recreated every render; it is read when checkAmount runs
    [fromWalletSelected, swapLimits, getSpendableUnits, logger],
  );
  useEffect(() => {
    checkAmountRef.current = checkAmount;
  }, [checkAmount]);

  // Handle real-time amount changes from AmountModal
  const handleAmountChange = useCallback(
    (
      newAmount: number,
      newDisplayAmount?: string,
      fromPill?: boolean,
      _isValid?: boolean,
    ) => {
      amountDirtyRef.current = true;
      setAmountFrom(newAmount);
      setDisplayAmount(newDisplayAmount);

      // Clear previous offer data when amount changes
      setSelectedOffer(undefined);
      setCtxp(undefined);
      setTxData(undefined);
      setMoonpayActionData(undefined);

      if (fromPill) {
        hideModal('amount');
        checkAmount(newAmount);
      }
    },
    [checkAmount],
  );

  const handleOnBackdropPress = useCallback(() => {
    // Closing the sheet settles the amount: a pill still waiting must not
    // replace it. Waiting pills change nothing before their amount is known,
    // so the amount, offer and pill from before stay
    amountActionRef.current++;
    setLoadingPill(undefined);
    hideModal('amount');
    checkAmount(amountFrom);
  }, [amountFrom, checkAmount]);

  // Built from this render's values, so a callback from an older render
  // (like the approval's onDismiss) can tell its inputs are out of date
  const moonpayCheckoutKey = [
    fromWalletSelected?.id,
    toWalletSelected?.id,
    amountFrom,
    selectedOffer?.key,
  ].join('|');
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: async MoonPay callbacks compare against the checkout key of the current render
  moonpayCheckoutKeyRef.current = moonpayCheckoutKey;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: a late approval callback checks whether an offer is selected now
  selectedOfferRef.current = selectedOffer;

  // An ERC-20 quote waiting on its approval has no proposal, so no txData.
  // Its receive amount and exchange fee are known: show them before the slide
  const txDataShown = getMoonpaySwapShownTxData(
    txData,
    moonpayPendingApproval,
    selectedOffer?.key,
    moonpayCheckoutKey,
  );
  const moonpayApprovalQuote = txData ? undefined : txDataShown;
  // The slide opens the approval first, as the old Thorswap Approve step did
  const swipeTitle = moonpayApprovalQuote
    ? t('Slide to approve')
    : t('Slide to swap');

  const canContinue = useMemo(() => {
    return (
      !!toWalletSelected &&
      !!fromWalletSelected &&
      amountFrom > 0 &&
      !!amountTo &&
      amountTo > 0 &&
      !offersLoading &&
      !!selectedOffer &&
      (selectedOffer.key !== 'changelly' ||
        (!!exchangeTxId &&
          !!termsAccepted &&
          !!ctxp &&
          !loadingCreateTx &&
          ctxp.customData?.service !== 'moonpaySwap')) &&
      (selectedOffer.key !== 'moonpay' ||
        (!loadingCreateTx &&
          ((!!moonpayActionData &&
            !!ctxp &&
            ctxp.customData?.service !== 'changelly') ||
            moonpayPendingApproval?.checkoutKey === moonpayCheckoutKey)))
    );
  }, [
    toWalletSelected,
    fromWalletSelected,
    amountFrom,
    amountTo,
    offersLoading,
    selectedOffer,
    termsAccepted,
    exchangeTxId,
    moonpayActionData,
    moonpayPendingApproval,
    moonpayCheckoutKey,
    ctxp,
    loadingCreateTx,
  ]);

  const setSelectedWallet = async (supportedCoins: SwapCryptoCoin[]) => {
    if (selectedWallet) {
      if (
        !supportedCoins.find(
          coin =>
            coin.symbol ===
            getExternalServiceSymbol(
              selectedWallet!.currencyAbbreviation,
              selectedWallet!.chain,
            ),
        )
      ) {
        const msg = t(
          'Our providers have temporarily disabled exchanges involving coin(chain). Please try a different currency.',
          {
            coin: `${selectedWallet.currencyAbbreviation.toUpperCase()}`,
            chain: `${selectedWallet.chain.toUpperCase()}`,
          },
        );
        logger.warn('It was not possible to set the selected wallet');
        showError({msg});
        selectedWallet = undefined;
        await sleep(600);
        setLoadingWalletFromStatus(false);
        return;
      }

      selectedWallet = getStoreWallet(selectedWallet);
      if (
        getPreselectedWalletSide(selectedWallet.balance?.satSpendable) ===
        'from'
      ) {
        // Funded in the store: show it now and refresh in the background. If
        // the refresh finds it empty, it moves to To (see the effect below)
        preselectRecheckWalletIdRef.current = nextPreselectRecheck({
          type: 'preselectedOnStoredBalance',
          walletId: selectedWallet.id,
        });
        setFromWallet(selectedWallet);
      } else {
        // A stored zero can be stale (funds received since the last refresh),
        // and a funded wallet must not land on To: wait for the refresh here
        const fromPick = fromPickRef.current;
        const toPick = toPickRef.current;
        const fromServer = await refreshFromWalletBalance(selectedWallet);
        selectedWallet = getStoreWallet(selectedWallet);
        // Only a balance the server confirmed moves the wallet to To. After a
        // failed refresh it stays on From with the stored balance
        const side = getRefreshedPreselectedWalletSide(
          selectedWallet.balance?.satSpendable,
          fromServer,
        );
        if (
          !isMountedRef.current ||
          fromPick !== fromPickRef.current ||
          toPick !== toPickRef.current
        ) {
          // The user picked a wallet while this one refreshed: keep theirs.
          // A To pick alone leaves the From skeleton on, so stop it here
          logger.debug('Pre-selected wallet refreshed after a user pick');
          if (isMountedRef.current) {
            setLoadingWalletFromStatus(false);
          }
        } else if (side === 'from') {
          setFromWallet(selectedWallet, true);
        } else if (side === 'to') {
          setToWallet(selectedWallet);
          setUseDefaultToWallet(true);
          setLoadingWalletFromStatus(false);
        } else {
          logger.warn('It was not possible to set the selected wallet');
          setLoadingWalletFromStatus(false);
        }
      }
    } else {
      // No pre-selected wallet: pick the wallet with the highest fiat balance
      // pre-selected account: pick the wallet in the account with the highest fiat balance
      // from all keys, only considering wallets whose coin is in supportedCoins
      let bestWallet: Wallet | undefined;
      let bestFiatBalance = 0;

      Object.values(keys).forEach(key => {
        key.wallets.forEach(wallet => {
          if (
            !wallet.balance?.fiatSpendable ||
            wallet.balance.fiatSpendable <= 0
          ) {
            return;
          }

          if (
            selectedAccountAddress &&
            wallet.receiveAddress !== selectedAccountAddress
          ) {
            return;
          }

          const symbol = getExternalServiceSymbol(
            wallet.currencyAbbreviation,
            wallet.chain,
          );
          const isSupported = supportedCoins.some(
            coin => coin.symbol === symbol,
          );
          if (!isSupported) {
            return;
          }

          const fiatBalance = wallet.balance.fiatSpendable;

          if (fiatBalance > bestFiatBalance) {
            bestFiatBalance = fiatBalance;
            bestWallet = wallet;
          }
        });
      });

      if (bestWallet) {
        logger.debug(
          `Best Wallet (${bestWallet.chain}-${bestWallet.currencyAbbreviation}) found with balance: ${bestFiatBalance} ${defaultAltCurrency.isoCode}`,
        );
        setFromWallet(bestWallet);
      } else {
        logger.debug(
          'No wallet with positive balance found among supported coins',
        );
        // Nothing to preselect: stop the From skeleton, or it loads forever.
        setLoadingWalletFromStatus(false);
      }
    }
    hideOngoingProcess();
  };

  const setFromWallet = (
    selectedFromWallet: Wallet,
    skipStatusUpdate?: boolean,
  ) => {
    if (!swapCryptoSupportedCoinsFrom) {
      return;
    }

    // Re-picking the wallet in use changes nothing: keep its quote, its
    // checkout and the wallet object the selector is quoting with
    if (
      isSameWalletPick(
        selectedFromWallet,
        latestSelectionRef.current.fromWalletSelected,
      )
    ) {
      setLoadingWalletFromStatus(false);
      return;
    }
    const fromWallet = getStoreWallet(selectedFromWallet);

    // A new pick: waits for the previous From wallet are stale, and their
    // spinners go with them
    fromPickRef.current++;
    setAwaitingFromBalance(false);
    setLoadingPill(undefined);

    // Not awaited: the screen shows the stored balance meanwhile, and the
    // amount check and MAX wait for this refresh if it is still running
    if (!skipStatusUpdate) {
      refreshFromWalletBalance(fromWallet);
    }

    // The selection as it is now, not as this render's closure saw it
    const {
      fromWalletSelected: previousFrom,
      toWalletSelected: currentTo,
      useDefaultToWallet: currentUseDefaultTo,
      confirmedAmountFrom: currentAmount,
      useSendMax: currentUseSendMax,
    } = latestSelectionRef.current;

    let possibleCoinsTo: SwapCryptoCoin[] = [];

    // Only include possible pairs in coinsTo.
    // Do not show exchange offer if coinFrom is not supported.
    Object.values(swapCryptoExchangesDefault).forEach(exchange => {
      if (exchange.supportedCoins && exchange.supportedCoins.length > 0) {
        // The symbol alone can name another token: match the contract too
        const isCoinPresentedInExchange = isSwapAssetListed(
          getExternalServiceSymbol(
            fromWallet.currencyAbbreviation,
            fromWallet.chain,
          ),
          fromWallet.tokenAddress,
          exchange.supportedCoins,
        );

        const isUnsupportedMultisig = isUnsupportedSwapMultisig(
          exchange.key,
          fromWallet,
        );

        // Start from the BWS config on every pick: showOffer is overwritten
        // here, so reading it back would keep an exchange hidden for good
        const isRemovedByConfig = !!swapCryptoConfig?.[exchange.key]?.removed;

        if (
          !isRemovedByConfig &&
          isCoinPresentedInExchange &&
          !isUnsupportedMultisig
        ) {
          possibleCoinsTo = possibleCoinsTo.concat(exchange.supportedCoins);
          swapCryptoExchangesDefault[exchange.key].showOffer = true;
        } else {
          swapCryptoExchangesDefault[exchange.key].showOffer = false;
        }
      }
    });

    possibleCoinsTo = uniqBy(possibleCoinsTo, 'symbol');

    // Only includes coins already included in swapCryptoSupportedCoinsFrom.
    // Compare by symbol: swapCryptoSupportedCoinsFrom keeps a single exchange's
    // object for coins that several exchanges support
    possibleCoinsTo = possibleCoinsTo.filter(coin =>
      swapCryptoSupportedCoinsFrom.some(
        supportedCoin => supportedCoin.symbol === coin.symbol,
      ),
    );

    // Remove coinsFrom from possible coinsTo
    const coinsTo = cloneDeep(possibleCoinsTo).filter(
      coin =>
        coin.symbol !==
        getExternalServiceSymbol(
          fromWallet.currencyAbbreviation,
          fromWallet.chain,
        ),
    );

    // Our supported coins first, then the unsupported ones sorted alphabetically
    let coinsToOrdered = sortSwapCoinsBySupportedOrder(
      coinsTo,
      getSupportedCurrencyOrder(),
    );

    // Changing From keeps the To pick (the default To too) only if a partner
    // that the limits request would ask can quote the new pair, and the
    // amount if it is the same asset and the new wallet covers it. The amount
    // is the one the user entered (and the selector quotes), not the one a
    // Changelly checkout moved amountFrom to
    const keepToWallet =
      !!currentTo &&
      isSwapToStillSupported(
        getExternalServiceSymbol(
          currentTo.currencyAbbreviation,
          currentTo.chain,
        ),
        getExternalServiceSymbol(
          fromWallet.currencyAbbreviation,
          fromWallet.chain,
        ),
        coinsToOrdered.map(coin => coin.symbol),
      ) &&
      getEligibleSwapExchanges(fromWallet, currentTo).length > 0;
    const keepAmount =
      keepToWallet &&
      canKeepSwapAmount({
        previousFrom,
        nextFrom: fromWallet,
        amount: currentAmount ?? 0,
        spendable: getSpendableUnits(fromWallet),
        useSendMax: currentUseSendMax,
      });

    if (!keepToWallet) {
      setToWalletSelected(undefined);
      if (currentUseDefaultTo && currentTo) {
        // No partner swaps the new From into it: let the user pick a To
        logger.debug(
          'Releasing the default To wallet: no partner for the pair',
        );
        setUseDefaultToWallet(false);
      }
    }
    if (keepAmount && currentAmount) {
      // The next checkout sends amountFrom with a rate quoted for the entered
      // amount: they must be the same number
      setAmountFrom(currentAmount);
    } else {
      setAmountFrom(0);
      setConfirmedAmountFrom(undefined);
      setDisplayAmount(undefined);
    }
    setSelectedOffer(undefined);
    setCtxp(undefined);
    setTxData(undefined);
    // The From wallet always changes here (re-picking it returned early), so
    // the limits effect runs again: hold quoting until it has this pair's
    setSwapLimits({minAmount: undefined, maxAmount: undefined});
    setSwapLimitsReady(false);
    setUseSendMax(false);
    setSendMaxInfo(undefined);
    setSelectedPillValue(undefined);
    setLoading(false);
    setLoadingEnterAmountBtn(false);

    setSwapCryptoSupportedCoinsTo(coinsToOrdered);
    setFromWalletSelected(fromWallet);
    setLoadingWalletFromStatus(false);
  };

  const setToWallet = (toWallet: Wallet) => {
    // Re-picking the wallet in use changes nothing: nothing would re-quote,
    // so clearing the offer would leave no way to continue
    if (
      isSameWalletPick(toWallet, latestSelectionRef.current.toWalletSelected)
    ) {
      return;
    }
    setSelectedOffer(undefined);
    setCtxp(undefined);
    setTxData(undefined);
    setSwapLimits({minAmount: undefined, maxAmount: undefined});
    setSwapLimitsReady(false);
    setToWalletSelected(toWallet);
  };

  const applySwapLimits = (
    combined: CombinedSwapLimits<SwapCryptoExchangeKey>,
  ) => {
    // Every partner's own range: a partner left out of this pair or whose
    // call failed must not keep the range of the previous pair
    SwapCryptoSupportedExchanges.forEach(exchange => {
      swapCryptoExchangesDefault[exchange].limits =
        combined.byExchange[exchange];
    });
    const {minAmount, maxAmount} = combined.limits;
    setSwapLimits(prev =>
      prev.minAmount === minAmount && prev.maxAmount === maxAmount
        ? prev
        : {minAmount, maxAmount},
    );
    setSwapLimitsReady(true);
    setLoadingEnterAmountBtn(false);
  };

  // The partners that can quote this pair now: the offer selector quotes by
  // the same rule. The limits request and the keep-To check on a From change
  // share it, so a kept To always has one. A partner disabled by config shows
  // its message in the selector but is never asked for limits
  const getEligibleSwapExchanges = (
    from: Wallet,
    to: Wallet,
  ): SwapCryptoExchangeKey[] =>
    Object.values(swapCryptoExchangesDefault)
      .filter(
        exchange =>
          !exchange.disabled &&
          isSwapPartnerEligibleForWallets({
            exchange: exchange.key,
            fromWallet: from,
            toWallet: to,
            supportedCoins: exchange.supportedCoins,
            preSetPartner,
            removed: !!swapCryptoConfig?.[exchange.key]?.removed,
          }),
      )
      .map(exchange => exchange.key);

  const swapGetLimits = async () => {
    // Any reply still on its way is for a pair the user has left
    const requestId = swapLimitsLoader.start();
    if (!fromWalletSelected || !toWalletSelected) {
      setLoadingEnterAmountBtn(false);
      return;
    }

    const pair =
      getExternalServiceSymbol(
        fromWalletSelected.currencyAbbreviation,
        fromWalletSelected.chain,
      ) +
      '_' +
      getExternalServiceSymbol(
        toWalletSelected.currencyAbbreviation,
        toWalletSelected.chain,
      );

    const enabledExchanges = getEligibleSwapExchanges(
      fromWalletSelected,
      toWalletSelected,
    );
    if (!enabledExchanges.length) {
      // No range to load, and nothing worth caching: the selector reports
      // that no partner has an offer
      logger.warn('No partner can quote the pair: ' + pair);
      applySwapLimits(combineSwapLimits<SwapCryptoExchangeKey>([]));
      return;
    }

    const cacheKey = getSwapLimitsCacheKey(
      fromWalletSelected,
      toWalletSelected,
      enabledExchanges,
    );
    const cached = swapLimitsLoader.getCached(cacheKey);
    if (cached) {
      logger.debug('Using cached max and min for pair: ' + pair);
      applySwapLimits(cached);
      return;
    }

    logger.debug('Updating max and min with pair: ' + pair);
    setSwapLimitsReady(false);
    setLoadingEnterAmountBtn(true);

    const getLimitsPromiseByExchange = (exchange: SwapCryptoExchangeKey) => {
      switch (exchange) {
        case 'changelly':
          return changellyGetLimits(fromWalletSelected, toWalletSelected);
        case 'thorswap':
          return thorswapGetLimits();
        case 'moonpay':
          return moonpayGetLimits(fromWalletSelected, toWalletSelected);
        default:
          return Promise.reject('No getLimits function for this partner');
      }
    };

    try {
      // A partner without limits (Thorswap) or whose call failed or timed out
      // leaves the range open: each partner's quote then reports its own min
      // and max. Only a complete reply is cached
      const combined = await swapLimitsLoader.load(
        requestId,
        cacheKey,
        enabledExchanges,
        exchange =>
          getLimitsPromiseByExchange(exchange).catch(err => {
            logger.debug(
              `Swap crypto getLimits[${exchange}] Rejected: + ${JSON.stringify(
                err instanceof Error ? err.message : err,
              )}`,
            );
            throw err;
          }),
        {minWaitMs: 400},
      );
      if (!combined) {
        logger.debug('Dropping stale max and min for pair: ' + pair);
        return;
      }
      applySwapLimits(combined);
    } catch (err) {
      if (!swapLimitsLoader.isCurrent(requestId)) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('Swap crypto getLimits Error: ' + errMsg);
      // No range then: let each partner's own quote gate the amount instead
      // of leaving the selector waiting on limits that won't come
      applySwapLimits(combineSwapLimits<SwapCryptoExchangeKey>([]));
      const msg = t(
        'Swap Crypto feature is not available at this moment. Please try again later.',
      );
      hideOngoingProcess();
      await sleep(200);
      showError({msg});
    }
  };

  const changellyGetLimits = async (
    fromWallet: Wallet,
    toWallet: Wallet,
  ): Promise<SwapLimits | undefined> => {
    const data = {
      coinFrom: getChangellyFixedCurrencyAbbreviation(
        fromWallet.currencyAbbreviation.toLowerCase(),
        fromWallet.chain,
      ),
      coinTo: getChangellyFixedCurrencyAbbreviation(
        toWallet.currencyAbbreviation.toLowerCase(),
        toWallet.chain,
      ),
    };
    try {
      const pairParamsData = await changellyGetPairsParams(fromWallet, data);
      if (pairParamsData.error) {
        logger.debug(
          'Changelly getPairsParams Error: ' +
            JSON.stringify(pairParamsData.error),
        );
        return;
      }

      if (
        pairParamsData.result &&
        (pairParamsData.result.length === 0 ||
          (pairParamsData.result[0] &&
            (!pairParamsData.result[0].maxAmountFixed ||
              Number(pairParamsData.result[0].maxAmountFixed) <= 0)))
      ) {
        const errMsg = `Changelly has temporarily disabled ${fromWallet.currencyAbbreviation}(${fromWallet.chain})-${toWallet.currencyAbbreviation}(${toWallet.chain}) pair. If you have further questions please reach out to them.`;
        logger.debug('Changelly getPairsParams Error: ' + errMsg);
        return;
      }

      const changellySwapLimits: SwapLimits = {
        minAmount: Number(pairParamsData.result[0].minAmountFixed),
        maxAmount: Number(pairParamsData.result[0].maxAmountFixed),
      };

      logger.debug(
        `[Changelly] Min amount: ${changellySwapLimits.minAmount} - Max amount: ${changellySwapLimits.maxAmount}`,
      );
      return changellySwapLimits;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('Changelly getPairsParams Error: ' + errMsg);
    }
  };

  const thorswapGetLimits = (): Promise<SwapLimits | undefined> => {
    // By supporting multiple providers with different dust theresholds and limits considerations, Thorswap no longer maintains an endpoint to obtain the limits for a swap.
    // It was replaced by messages inside the getQuote function
    const thorswapSwapLimits: SwapLimits = {
      minAmount: undefined,
      maxAmount: undefined,
    };

    logger.debug('[Thorswap] Min amount: No limit - Max amount: No limit');
    return Promise.resolve(thorswapSwapLimits);
  };

  const moonpayGetLimits = async (
    fromWallet: Wallet,
    toWallet: Wallet,
  ): Promise<SwapLimits> => {
    const srcChainId = getMoonpaySwapChainId(fromWallet.chain);
    const dstChainId = getMoonpaySwapChainId(toWallet.chain);
    const precisionFrom = dispatch(
      GetPrecision(
        fromWallet.currencyAbbreviation,
        fromWallet.chain,
        fromWallet.tokenAddress,
      ),
    );
    if (!srcChainId || !dstChainId || !precisionFrom) {
      return Promise.reject('[Moonpay Swap] Unsupported chain');
    }

    const _data = await fromWallet.moonpaySwapGetPaths({
      env: moonpaySwapEnv,
      srcChainId,
      srcToken: getMoonpaySwapTokenAddress(fromWallet.tokenAddress),
      dstChainId,
      dstToken: getMoonpaySwapTokenAddress(toWallet.tokenAddress),
    });
    const pathsData: MoonpaySwapPathsData = (_data as any)?.body ?? _data;

    if (!pathsData?.paths?.length) {
      return Promise.reject(
        '[Moonpay Swap] getPaths Error: No paths available',
      );
    }

    // Swaps between named VMs (EVM, Solana) take any amount, so swaps.xyz only
    // returns limits for deposit routes. No minimum then: the amount screen
    // and the selector both treat a missing bound as open
    const moonpaySwapLimits: SwapLimits = {
      minAmount: pathsData.srcToken?.minAmount
        ? Number(pathsData.srcToken.minAmount)
        : undefined,
      maxAmount: pathsData.srcToken?.maxAmount
        ? Number(pathsData.srcToken.maxAmount)
        : undefined,
    };

    logger.debug(
      `[Moonpay Swap] Min amount: ${
        moonpaySwapLimits.minAmount
      } - Max amount: ${moonpaySwapLimits.maxAmount ?? 'No limit'}`,
    );
    return moonpaySwapLimits;
  };

  const getSendMaxData = (): Promise<any> => {
    return new Promise(async (resolve, reject) => {
      if (!fromWalletSelected) {
        return resolve(undefined);
      }
      try {
        const feeLevel = ['btc', 'eth', 'matic'].includes(
          fromWalletSelected.chain,
        )
          ? 'priority'
          : 'normal';

        const feeRate = await getFeeRatePerKb({
          wallet: fromWalletSelected,
          feeLevel,
        });

        const res = await getSendMaxInfo({
          wallet: fromWalletSelected,
          opts: {
            feePerKb: feeRate,
            excludeUnconfirmedUtxos: true, // Do not use unconfirmed UTXOs
            returnInputs: true,
          },
        });
        return resolve(res);
      } catch (err) {
        return reject(err);
      }
    });
  };

  const showError = async (opts: {
    title?: string;
    msg?: string;
    actions?: any[];
    goBack?: boolean;
    // Where the swap failed. 'quote' and 'checkout' errors keep the user here
    // with a way to try again; 'config', 'approval' and 'broadcast' leave
    stage?: SwapErrorStage;
    // What the provider error was about. An amount the partner refused (or a
    // balance too low) fails the same way again, so it asks for a new amount
    // instead of offering Try again
    kind?: SwapErrorKind;
    reason?: string;
    errorMsgLog?: string;
    fireAnalytics?: boolean;
  }) => {
    const recovery = opts.stage
      ? getSwapErrorRecovery(opts.stage, {
          signAttempted: checkoutLock.isLocked(),
          kind: opts.kind,
        })
      : undefined;
    const canRetry = recovery === 'retry';
    const editAmount = recovery === 'editAmount';
    const staysOnScreen = canRetry || editAmount;
    const goBack = recovery === 'eject' || (!recovery && !!opts.goBack);
    const msg = opts?.msg ?? t('Unknown Error');
    // True once the checkout this error belongs to was replaced (a retry, a
    // new offer or new inputs) while the sheet waited to open
    const checkoutReplaced = captureGenerations([
      changellyCheckoutGenRef,
      moonpayCheckoutGenRef,
    ]);

    hideOngoingProcess();
    setLoading(false);
    setLoadingEnterAmountBtn(false);
    setLoadingCreateTx(false);

    if (opts?.fireAnalytics) {
      dispatch(
        Analytics.track('Failed Crypto Swap', {
          exchange: selectedOffer?.key || 'unknown',
          context: 'SwapCryptoRoot',
          reasonForFailure: opts?.reason || 'unknown',
          errorMsg: opts?.errorMsgLog || 'unknown',
          amountFrom: amountFrom || '',
          fromCoin:
            fromWalletSelected?.currencyAbbreviation?.toLowerCase() || '',
          fromChain: fromWalletSelected?.chain?.toLowerCase() || '',
          toCoin: toWalletSelected?.currencyAbbreviation?.toLowerCase() || '',
          toChain: toWalletSelected?.chain?.toLowerCase() || '',
        }),
      );
    }

    // iOS drops a sheet presented while another modal is still dismissing.
    // Wait for the overlay (and the amount or TSS progress sheet, if one was
    // just closed) to be gone rather than guessing with a fixed delay
    await Promise.all([
      waitOngoingProcessHidden(),
      waitAmountSheetHidden(),
      waitTssSheetHidden(),
    ]);
    if (!isMountedRef.current) {
      return;
    }
    if (staysOnScreen && checkoutReplaced()) {
      // A newer checkout is on screen. Its Try again would throw it away, and
      // its own errors report themselves. Eject errors are always shown
      return;
    }
    if (staysOnScreen) {
      // Stays on screen after the sheet closes, in place of the slide
      recoveryPanelReplacedRef.current = checkoutReplaced;
      setCheckoutError({msg, action: editAmount ? 'editAmount' : 'retry'});
    }

    const retryAction = {
      text: t('Try again'),
      action: () => {
        retrySwapQuote(checkoutReplaced);
      },
      primary: true,
    };
    const leaveSwap = async () => {
      dispatch(dismissBottomNotificationModal());
      await sleep(1000);
      if (isMountedRef.current) {
        navigation.goBack();
      }
    };
    const defaultActions = canRetry
      ? [
          retryAction,
          {
            text: t('Cancel'),
            action: () => {},
          },
        ]
      : [
          {
            text: t('OK'),
            action: async () => {
              if (goBack) {
                await leaveSwap();
              }
            },
            primary: true,
          },
        ];
    // An error's own buttons (e.g. Buy Crypto) leave the swap too when it
    // ejects. Leave first: those buttons navigate from the root
    const ownActions =
      opts?.actions && goBack
        ? opts.actions.map(a => ({
            ...a,
            action: async (state: RootState) => {
              await leaveSwap();
              await a.action?.(state);
            },
          }))
        : opts?.actions;

    dispatch(
      showBottomNotificationModal({
        type: 'error',
        title: opts?.title ?? t('Error'),
        message: msg,
        onBackdropDismiss: goBack ? () => navigation.goBack() : () => {},
        enableBackdropDismiss: true,
        // Errors with their own actions (e.g. Buy Crypto for a missing fee)
        // still offer the retry the panel shows
        actions: ownActions
          ? canRetry
            ? [...ownActions, {...retryAction, primary: false}]
            : ownActions
          : defaultActions,
      }),
    );
  };

  // Drops everything the failed checkout built. Bumping both generations makes
  // any reply still in flight for it land on nothing
  const resetSwapCheckout = () => {
    changellyCheckoutGenRef.current++;
    moonpayCheckoutGenRef.current++;
    if (exchangeTxIdRef.current) {
      // Changelly already opened this order (the BWS proposal failed after
      // it). It is left unpaid and expires; the retry opens a new one
      logger.warn(
        `Swap retry: abandoning unpaid Changelly order ${exchangeTxIdRef.current}`,
      );
      exchangeTxIdRef.current = undefined;
    }
    setCtxp(undefined);
    setTxData(undefined);
    setExchangeTxId(undefined);
    setMoonpayActionData(undefined);
    setMoonpayPendingApproval(undefined);
    setPaymentExpired(false);
    setPaymentExpiresAt(undefined);
    setCheckoutError(undefined);
    recoveryPanelReplacedRef.current = undefined;
    expiryHandledForRef.current = undefined;
    setSelectedOffer(undefined);
  };

  // Only for errors before anything was signed (see getSwapErrorRecovery):
  // quotes again for the same wallets and amount
  // Never while the checkout is locked. One run at a time: the sheet and the
  // panel can both ask for it. isReplaced is the caller's own check: true once
  // the checkout its button belonged to was replaced. A checkout replaced
  // while this waits for the sheet is never reset either
  const retrySwapQuote = (isReplaced?: () => boolean) =>
    runSwapRetry({
      inFlightRef: retryInFlightRef,
      isLocked: checkoutLock.isLocked,
      isMounted: () => isMountedRef.current,
      generations: [changellyCheckoutGenRef, moonpayCheckoutGenRef],
      isReplaced,
      // Re-quoting can open the error sheet again, so let this one close first
      waitForSheet: () =>
        waitUntil(
          () => {
            const {APP} = store.getState();
            return (
              !APP.showBottomNotificationModal &&
              !APP.bottomNotificationModalConfig
            );
          },
          store.subscribe,
          DISMISS_WAIT_TIMEOUT_MS,
        ),
      restart: () => {
        resetSwapCheckout();
        setQuoteRequestId(id => id + 1);
      },
    });

  const filterChangellyCurrenciesConditions = (
    currency: ChangellyCurrency,
  ): boolean => {
    // TODO: accept all Changelly supported tokens => If no wallets: create a custom token wallet

    const changellySupportedChains = getChangellySupportedChains() ?? [];
    const changellySupportedEvmChains =
      getChangellySupportedChains('evm') ?? [];
    const changellySupportedSvmChains =
      getChangellySupportedChains('svm') ?? [];
    const currencyBlockchain = currency.blockchain
      ? currency.blockchain.toLowerCase()
      : undefined;

    return (
      currency.enabled &&
      currency.fixRateEnabled &&
      !!currencyBlockchain &&
      changellySupportedChains.includes(currencyBlockchain) &&
      // If currency is not EVM => return true
      // If currency is EVM => check tokens
      (!changellySupportedEvmChains.includes(currencyBlockchain) ||
        allSupportedTokens.has(
          getExternalServiceSymbol(
            currency.name,
            getChainFromChangellyBlockchain(currency.name, currency.blockchain),
          ),
        )) &&
      ((currencyBlockchain === 'solana' && currency.ticker === 'sol') ||
        // If currency is not SVM => return true
        // If currency is SVM => check tokens
        !changellySupportedSvmChains.includes(currencyBlockchain) ||
        allSupportedTokens.has(
          getExternalServiceSymbol(
            currency.name,
            getChainFromChangellyBlockchain(currency.name, currency.blockchain),
          ),
        ))
    );
  };

  const getLogoUri = (_currencyAbbreviation: string, _chain: string) => {
    const foundToken = findTokenByCoinAndChain(
      tokenDataByAddress,
      _currencyAbbreviation,
      _chain,
    );
    if (
      SupportedCurrencyOptions.find(
        ({currencyAbbreviation, chain}) =>
          currencyAbbreviation === _currencyAbbreviation &&
          (!chain || chain === _chain),
      )
    ) {
      return SupportedCurrencyOptions.find(
        ({currencyAbbreviation, chain}) =>
          currencyAbbreviation === _currencyAbbreviation &&
          (!chain || chain === _chain),
      )!.img;
    } else if (foundToken?.logoURI) {
      return foundToken?.logoURI;
    } else {
      return undefined;
    }
  };

  const getChangellyCurrencies = async (
    cachedRawCurrencies?: ChangellyCurrency[],
  ) => {
    let rawResult: ChangellyCurrency[] | undefined;

    if (cachedRawCurrencies?.length) {
      rawResult = cachedRawCurrencies;
    } else {
      const changellyCurrenciesData = await changellyGetCurrencies(true);
      rawResult = changellyCurrenciesData?.result;
    }

    // Store raw data for cache write-back
    changellyRawRef.current = rawResult;

    if (rawResult?.length) {
      const changellyCurrenciesDataFixedNames: ChangellyCurrency[] =
        getChangellyCurrenciesFixedProps(rawResult as ChangellyCurrency[]);

      const supportedCoinsWithFixRateEnabled: SwapCryptoCoin[] =
        changellyCurrenciesDataFixedNames
          .filter((changellyCurrency: ChangellyCurrency) =>
            filterChangellyCurrenciesConditions(changellyCurrency),
          )
          .map(
            ({
              name,
              fullName,
              protocol,
              blockchain,
              contractAddress,
            }: {
              name: string;
              fullName: string;
              protocol?: string;
              blockchain?: ChangellyCurrencyBlockchain;
              contractAddress?: string;
            }) => {
              const chain = getChainFromChangellyBlockchain(name, blockchain);
              return {
                currencyAbbreviation: name.toLowerCase(),
                symbol: getExternalServiceSymbol(name, chain),
                name: fullName,
                chain,
                protocol,
                blockchain: blockchain?.toLowerCase(),
                logoUri: getLogoUri(name.toLowerCase(), chain),
                badgeUri: getBadgeImg(name.toLowerCase(), chain),
                tokenAddress: contractAddress,
                supportedBy: {changelly: true},
              };
            },
          );

      // TODO: add support to float-rate coins supported by Changelly

      // Our supported coins first, then the unsupported ones sorted alphabetically
      let supportedCoins = sortSwapCoinsBySupportedOrder(
        supportedCoinsWithFixRateEnabled,
        getSupportedCurrencyOrder(),
      );

      return supportedCoins;
    }
  };

  const filterThorswapCurrenciesConditions = (
    currency: ThorswapCurrency,
  ): boolean => {
    // TODO: accept all Thorswap supported tokens => If no wallets: create a custom token wallet

    return (
      currency.enabled &&
      !!currency.protocol &&
      !!currency.ticker &&
      [...SupportedChains].includes(currency.protocol.toLowerCase()) &&
      (currency.ticker === 'eth' ||
        (['eth', 'matic', 'polygon', 'arb', 'base', 'op'].includes(
          currency.protocol.toLowerCase(),
        )
          ? allSupportedTokens.has(
              getExternalServiceSymbol(
                currency.ticker.toLowerCase(),
                currency.protocol.toLowerCase(),
              ),
            )
          : true))
    );
  };

  const getThorswapCurrencies = async (
    cachedRawCurrencies?: ThorswapCurrency[],
  ) => {
    let thorswapCurrenciesData: ThorswapCurrency[];

    if (cachedRawCurrencies?.length) {
      thorswapCurrenciesData = cachedRawCurrencies;
    } else {
      const reqData: ThorswapGetCurrenciesRequestData = {
        env: thorswapEnv,
        categories: 'all',
        includeDetails: true,
      };
      thorswapCurrenciesData = await thorswapGetCurrencies(reqData);
    }

    // Store raw data for cache write-back
    thorswapRawRef.current = thorswapCurrenciesData;

    if (thorswapCurrenciesData?.length) {
      let supportedCoinsWithFixRateEnabled: SwapCryptoCoin[] =
        thorswapCurrenciesData
          .filter((thorswapCurrency: ThorswapCurrency) =>
            filterThorswapCurrenciesConditions(thorswapCurrency),
          )
          .map(
            ({
              name,
              fullName,
              ticker,
              protocol,
              address,
            }: {
              name: string;
              fullName: string;
              ticker: string;
              protocol: string;
              address?: string;
            }) => {
              const getName = (
                tokenTicker: string,
                tokenProtocol: string,
                tokenAddress: string | undefined,
              ): string | undefined => {
                let _name: string | undefined;
                if (tokenAddress && tokenAddress !== '') {
                  const tokenAddressSuffix = addTokenChainSuffix(
                    tokenAddress.toLowerCase(),
                    tokenProtocol.toLowerCase(),
                  );
                  _name = BitpaySupportedTokens[tokenAddressSuffix]
                    ? BitpaySupportedTokens[tokenAddressSuffix].name
                    : undefined;
                } else {
                  _name = BitpaySupportedCoins[tokenTicker.toLowerCase()]
                    ? BitpaySupportedCoins[tokenTicker.toLowerCase()].name
                    : undefined;
                }

                return _name;
              };
              return {
                currencyAbbreviation: ticker.toLowerCase(),
                symbol: getExternalServiceSymbol(
                  ticker.toLowerCase(),
                  protocol.toLowerCase(),
                ),
                name:
                  getName(ticker, protocol, address) ??
                  getNameFromThorswapFullName(fullName) ??
                  name,
                chain: protocol.toLowerCase(),
                protocol,
                logoUri: getLogoUri(
                  ticker.toLowerCase(),
                  protocol.toLowerCase(),
                ),
                badgeUri: getBadgeImg(
                  ticker.toLowerCase(),
                  protocol.toLowerCase(),
                ),
                tokenAddress: address && address !== '' ? address : undefined,
                supportedBy: {thorswap: true},
              };
            },
          );

      supportedCoinsWithFixRateEnabled = uniqBy(
        supportedCoinsWithFixRateEnabled,
        'symbol',
      );

      // Our supported coins first, then the unsupported ones sorted alphabetically
      let supportedCoins = sortSwapCoinsBySupportedOrder(
        supportedCoinsWithFixRateEnabled,
        getSupportedCurrencyOrder(),
      );

      return supportedCoins;
    }
  };

  const getMoonpayCurrencies = async (
    cachedRawCurrencies?: MoonpaySwapTokenListByChain,
  ) => {
    let moonpayTokenList: MoonpaySwapTokenListByChain;

    if (cachedRawCurrencies && Object.keys(cachedRawCurrencies).length) {
      moonpayTokenList = cachedRawCurrencies;
    } else {
      moonpayTokenList = await moonpaySwapGetTokenList({env: moonpaySwapEnv});
    }

    // Store raw data for cache write-back
    moonpayRawRef.current = moonpayTokenList;

    const supportedCoins: SwapCryptoCoin[] = [];
    Object.entries(moonpayTokenList ?? {}).forEach(([chainId, tokenList]) => {
      const chain = getChainFromMoonpaySwapChainId(Number(chainId));
      if (!chain || !SupportedChains.includes(chain)) {
        return;
      }
      (tokenList?.tokens ?? []).forEach(token => {
        let currencyAbbreviation: string | undefined;
        let name: string | undefined;
        let tokenAddress: string | undefined;
        if (token.isNative) {
          currencyAbbreviation = BitpaySupportedCoins[chain]?.coin;
          name = BitpaySupportedCoins[chain]?.name;
        } else {
          // Match by contract address so tokens sharing a ticker (USDC / USDC.e) are not mixed up
          const tokenKey = addTokenChainSuffix(token.address, chain);
          const appToken =
            BitpaySupportedTokens[tokenKey] ?? tokenDataByAddress[tokenKey];
          if (!appToken) {
            return;
          }
          currencyAbbreviation = appToken.coin.toLowerCase();
          name = appToken.name;
          tokenAddress = token.address;
        }
        if (!currencyAbbreviation) {
          return;
        }
        supportedCoins.push({
          currencyAbbreviation,
          symbol: getExternalServiceSymbol(currencyAbbreviation, chain),
          name: name ?? token.name,
          chain,
          protocol: chain,
          logoUri: getLogoUri(currencyAbbreviation, chain),
          badgeUri: getBadgeImg(currencyAbbreviation, chain),
          tokenAddress,
          supportedBy: {moonpay: true},
        });
      });
    });

    const supportedCoinsUnique = uniqBy(supportedCoins, 'symbol');

    // Our supported coins first, then the unsupported ones sorted alphabetically
    return sortSwapCoinsBySupportedOrder(
      supportedCoinsUnique,
      getSupportedCurrencyOrder(),
    );
  };

  const openWalletBalanceModal = () => {
    if (!fromWalletSelected) {
      return;
    }
    const formattedWallet = buildUIFormattedWallet(
      getStoreWallet(fromWalletSelected),
      defaultAltCurrency.isoCode,
      rates,
      dispatch,
      'symbol',
    );

    setUiFormattedWallet(formattedWallet);
    setBalanceDetailsModalVisible(true);
  };

  const init = async () => {
    const isCacheFresh =
      !!prefetchedOpts?.fetchedAt &&
      Date.now() - prefetchedOpts.fetchedAt < SWAP_CRYPTO_CACHE_TTL;

    if (!isCacheFresh) {
      await sleep(100);
      showOngoingProcess('GENERAL_AWAITING');
    } else {
      setLoadingWalletFromStatus(true);
    }

    // Try caches first, then fall back to a network call
    if (isCacheFresh && prefetchedOpts?.swapCryptoConfig !== undefined) {
      swapCryptoConfig = prefetchedOpts.swapCryptoConfig;
      logger.debug('Using cached swapCryptoConfig (prefetch)');
    } else if (isExternalServicesConfigCacheFresh()) {
      swapCryptoConfig = getCachedExternalServicesConfig()?.config?.swapCrypto;
      logger.debug('Using cached swapCryptoConfig (external-services)');
    } else {
      try {
        const config: ExternalServicesConfig = await dispatch(
          getExternalServicesConfig(),
        );
        swapCryptoConfig = config?.swapCrypto;
        logger.debug('swapCryptoConfig: ' + JSON.stringify(swapCryptoConfig));
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logger.error('getSwapCryptoConfig Error: ' + errMsg);
      }
    }

    if (swapCryptoConfig?.disabled) {
      hideOngoingProcess();
      await sleep(600);
      dispatch(
        AppActions.showBottomNotificationModal({
          title: swapCryptoConfig?.disabledTitle
            ? swapCryptoConfig.disabledTitle
            : t('Out of service'),
          message: swapCryptoConfig?.disabledMessage
            ? swapCryptoConfig.disabledMessage
            : t(
                'This feature is temporarily out of service. Please try again later.',
              ),
          type: 'warning',
          actions: [
            {
              text: t('OK'),
              action: () => {
                navigation.dispatch(StackActions.popToTop());
              },
            },
          ],
          enableBackdropDismiss: true,
          onBackdropDismiss: () => {
            navigation.dispatch(StackActions.popToTop());
          },
        }),
      );
      return;
    }

    const supportedExchanges: SwapCryptoExchangeKey[] = Object.keys(
      swapCryptoExchangesDefault,
    ) as SwapCryptoExchangeKey[];

    // prevent "getCurrencies" from deleted or disabled exchanges
    supportedExchanges.forEach(exchange => {
      if (swapCryptoConfig && swapCryptoConfig[exchange]) {
        swapCryptoExchangesDefault[exchange].showOffer =
          !swapCryptoConfig[exchange]?.removed;
        swapCryptoExchangesDefault[exchange].disabled =
          !!swapCryptoConfig[exchange]?.disabled;
      }
    });

    const enabledExchanges = Object.values(swapCryptoExchangesDefault)
      .filter(
        exchange =>
          exchange.showOffer &&
          !exchange.disabled &&
          (!preSetPartner || exchange.key === preSetPartner),
      )
      .map(exchange => exchange.key);

    const getCurrenciesPromiseByExchange = (
      exchange: SwapCryptoExchangeKey,
    ) => {
      switch (exchange) {
        case 'changelly':
          return getChangellyCurrencies(
            isCacheFresh ? prefetchedOpts?.changellyRawCurrencies : undefined,
          );
        case 'thorswap':
          return getThorswapCurrencies(
            isCacheFresh ? prefetchedOpts?.thorswapRawCurrencies : undefined,
          );
        case 'moonpay':
          return getMoonpayCurrencies(
            isCacheFresh ? prefetchedOpts?.moonpayRawCurrencies : undefined,
          );
        default:
          return Promise.resolve([]);
      }
    };

    const getCurrenciesPromises = enabledExchanges.map(exchange =>
      getCurrenciesPromiseByExchange(exchange),
    );

    try {
      const responseByExchange = await Promise.allSettled([
        ...getCurrenciesPromises,
        ...(isCacheFresh ? [] : [sleep(400)]),
      ]);
      const responseByExchangeKey = responseByExchange.map((res, index) => {
        const exchangeKey: SwapCryptoExchangeKey | undefined =
          enabledExchanges[index] ?? undefined;
        return {exchangeKey, promiseRes: res};
      });

      let allSupportedCoins: SwapCryptoCoin[] = [];

      if (responseByExchangeKey instanceof Array) {
        responseByExchangeKey.forEach((e, index) => {
          if (e.promiseRes.status === 'rejected') {
            logger.error(
              `Swap crypto getCurrencies[${index}] Rejected: + ${JSON.stringify(
                e.promiseRes.reason,
              )}`,
            );
            if (e.promiseRes.reason instanceof Error) {
              switch (e.exchangeKey) {
                case 'changelly':
                  logger.debug(
                    'getChangellyCurrencies Error: ' +
                      e.promiseRes.reason.message,
                  );
                  swapCryptoExchangesDefault.changelly.showOffer = false;
                  break;
                case 'thorswap':
                  logger.debug(
                    'getThorswapCurrencies Error: ' +
                      e.promiseRes.reason.message,
                  );
                  swapCryptoExchangesDefault.thorswap.showOffer = false;
                  break;
                case 'moonpay':
                  logger.debug(
                    'getMoonpayCurrencies Error: ' +
                      e.promiseRes.reason.message,
                  );
                  swapCryptoExchangesDefault.moonpay.showOffer = false;
                  break;
                default:
                  logger.debug('Error: ' + e.promiseRes.reason.message);
                  break;
              }
            }
          } else if (e.promiseRes.status === 'fulfilled') {
            switch (e.exchangeKey) {
              case 'changelly':
                swapCryptoExchangesDefault.changelly.supportedCoins = e
                  .promiseRes.value as SwapCryptoCoin[];
                break;
              case 'thorswap':
                swapCryptoExchangesDefault.thorswap.supportedCoins = e
                  .promiseRes.value as SwapCryptoCoin[];
                break;
              case 'moonpay':
                swapCryptoExchangesDefault.moonpay.supportedCoins = e.promiseRes
                  .value as SwapCryptoCoin[];
                break;
              default:
                break;
            }

            allSupportedCoins = [
              ...allSupportedCoins,
              ...((e.promiseRes.value as SwapCryptoCoin[]) || []),
            ];
          }
        });
        if (allSupportedCoins.length > 0) {
          const coinsToRemove: string[] = ['busd'];

          if (coinsToRemove.length > 0) {
            logger.debug(
              `Removing ${JSON.stringify(
                coinsToRemove,
              )} from Swap supported coins`,
            );
            allSupportedCoins = allSupportedCoins.filter(
              supportedCoin =>
                !coinsToRemove.includes(supportedCoin.currencyAbbreviation),
            );
          }

          allSupportedCoins = uniqBy(allSupportedCoins, 'symbol');
        }

        // Our supported coins first, then the unsupported ones sorted alphabetically
        let allSupportedCoinsOrdered = sortSwapCoinsBySupportedOrder(
          allSupportedCoins,
          getSupportedCurrencyOrder(),
        );

        if (allSupportedCoinsOrdered?.length > 0) {
          setSwapCryptoSupportedCoinsFrom(allSupportedCoinsOrdered);

          // Write back to cache so subsequent opens skip network calls
          if (!isCacheFresh) {
            setSwapCryptoPrefetchedData({
              swapCryptoConfig,
              changellyRawCurrencies: changellyRawRef.current,
              thorswapRawCurrencies: thorswapRawRef.current,
              moonpayRawCurrencies: moonpayRawRef.current,
              fetchedAt: Date.now(),
            });
          }
        } else {
          const reason =
            'Swap crypto getCurrencies Error: allSupportedCoins array is empty';
          logger.error(reason);
          const msg = t(
            'Swap Crypto feature is not available at this moment. Please try again later.',
          );
          showError({msg, reason, stage: 'config', fireAnalytics: true});
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      const reason = 'Swap crypto getCurrencies catch Error';
      logger.error(reason + ': ' + errMsg);
      const msg = t(
        'Swap Crypto feature is not available at this moment. Please try again later.',
      );
      showError({msg, reason, stage: 'config', fireAnalytics: true});
    }
  };

  const applyToWalletSelection = async (
    toWallet?: Wallet,
    createToWalletData?: AddWalletData,
  ) => {
    if (toWallet?.currencyAbbreviation) {
      if (
        !isSameWalletPick(toWallet, latestSelectionRef.current.toWalletSelected)
      ) {
        autoOpenAmountRef.current = true;
      }
      setToWallet(toWallet);
    } else if (createToWalletData && isTSSKey(createToWalletData.key)) {
      await dispatch(
        showBottomNotificationModal(
          CustomErrorMessage({
            errMsg: t(
              'You cannot add new wallets to a TSS wallet key. To create another wallet, please start a new TSS wallet setup.',
            ),
            title: t('TSS Wallet Limitation'),
          }),
        ),
      );
    } else if (createToWalletData) {
      try {
        if (createToWalletData.key?.isPrivKeyEncrypted) {
          if (
            !(
              createToWalletData.currency?.isToken &&
              createToWalletData.associatedWallet
            )
          ) {
            logger.debug('Key is Encrypted. Trying to decrypt...');
            await sleep(500);
            const password = await dispatch(
              getDecryptPassword(createToWalletData.key),
            );
            createToWalletData.options.password = password;
          } else {
            logger.debug(
              'Key is Encrypted, but not necessary for tokens. Trying to create wallet...',
            );
          }
        }

        await sleep(500);
        showOngoingProcess('ADDING_WALLET');

        const createdToWallet = await dispatch(addWallet(createToWalletData));
        logger.debug(
          `Added ${createdToWallet?.currencyAbbreviation} wallet from Swap Crypto`,
        );
        dispatch(
          Analytics.track('Created Basic Wallet', {
            coin: createToWalletData.currency.currencyAbbreviation,
            chain: createToWalletData.currency.chain,
            isErc20Token: createToWalletData.currency.isToken,
            context: 'swapCrypto',
          }),
        );
        autoOpenAmountRef.current = true;
        setToWallet(createdToWallet);
        await sleep(300);
        hideOngoingProcess();
      } catch (err: any) {
        hideOngoingProcess();
        await sleep(500);
        if (err.message === 'invalid password') {
          dispatch(showBottomNotificationModal(WrongPasswordError()));
        } else {
          showError({msg: err.message});
        }
      }
    }
  };

  const onDismiss = (toWallet?: Wallet, createToWalletData?: AddWalletData) => {
    pendingToWalletSelectionRef.current =
      toWallet || createToWalletData
        ? {toWallet, createToWalletData}
        : undefined;
    if (pendingToWalletSelectionRef.current) {
      // The user chose a destination: a pre-selected wallet's late refresh
      // must not move it or take its place
      toPickRef.current++;
      preselectRecheckWalletIdRef.current = nextPreselectRecheck({
        type: 'userPickedTo',
      });
    }
    hideModal('toWalletSelector');
  };

  const handleToWalletSelectorModalHide = () => {
    const pendingSelection = pendingToWalletSelectionRef.current;
    pendingToWalletSelectionRef.current = undefined;

    if (pendingSelection) {
      applyingToWalletSelectionRef.current = true;
      applyToWalletSelection(
        pendingSelection.toWallet,
        pendingSelection.createToWalletData,
      ).finally(() => {
        applyingToWalletSelectionRef.current = false;
      });
    }
  };

  const paymentTimeControl = (expires: string): void => {
    setPaymentExpired(false);
    // An unparseable payTill means no known expiry: show none rather than a
    // skeleton that never resolves
    setPaymentExpiresAt(parseSwapExpiry(expires));
  };

  // SwapCryptoCountdown owns the tick and calls this once it runs out. Also
  // called at swipe time, so a slide at 00:00 does not beat the tick
  const onPaymentExpired = (): void => {
    const checkoutGen = changellyCheckoutGenRef.current;
    if (
      paymentExpiresAt === undefined ||
      !shouldHandleQuoteExpiry({
        signAttempted: checkoutLock.isLocked(),
        expiresAt: paymentExpiresAt,
        checkoutGen,
        handledFor: expiryHandledForRef.current,
      })
    ) {
      // Signing is under way (its own result decides what comes next), or
      // this expiry was already handled for this checkout
      return;
    }
    expiryHandledForRef.current = {checkoutGen, expiresAt: paymentExpiresAt};
    recoveryPanelReplacedRef.current = captureGenerations([
      changellyCheckoutGenRef,
      moonpayCheckoutGenRef,
    ]);
    setPaymentExpired(true);
    if (!fromWalletSelected || !toWalletSelected) {
      return;
    }
    dispatch(
      Analytics.track('Failed Crypto Swap', {
        exchange: 'changelly',
        context: 'SwapCryptoRoot - ChangellyCheckout',
        reasonForFailure: 'Time to make the payment expired',
        amountFrom: amountFrom || '',
        fromCoin: fromWalletSelected.currencyAbbreviation?.toLowerCase() || '',
        fromChain: fromWalletSelected.chain?.toLowerCase() || '',
        toCoin: toWalletSelected.currencyAbbreviation?.toLowerCase() || '',
        toChain: toWalletSelected.chain?.toLowerCase() || '',
      }),
    );
  };

  const isChangellyStale = (gen: number) =>
    !isMountedRef.current || gen !== changellyCheckoutGenRef.current;

  const createChangellyTransaction = async (gen: number) => {
    if (
      !fromWalletSelected ||
      !toWalletSelected ||
      !amountFrom ||
      !selectedOffer
    ) {
      return;
    }

    dispatch(
      Analytics.track('Requested Swap Crypto', {
        exchange: 'changelly',
        amountFrom: amountFrom,
        amountTo: selectedOffer.amountReceiving || '',
        coinFrom: fromWalletSelected.currencyAbbreviation?.toLowerCase() || '',
        chainFrom: fromWalletSelected.chain?.toLowerCase() || '',
        coinTo: toWalletSelected.currencyAbbreviation?.toLowerCase() || '',
        chainTo: toWalletSelected.chain?.toLowerCase() || '',
      }),
    );

    try {
      await createFixTransaction(1, gen);
    } catch (err) {
      if (isChangellyStale(gen)) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('Create Changelly Transaction Error: ' + errMsg);
      const msg = t(
        'There was an error while creating the exchange transaction. Please try again later.',
      );
      showError({msg, stage: 'checkout'});
    }
  };

  const createFixTransaction = async (
    tries: number,
    gen: number,
    fixedRateId?: string,
  ) => {
    if (
      !fromWalletSelected ||
      !toWalletSelected ||
      !amountFrom ||
      !selectedOffer
    ) {
      return;
    }

    const quoteData = selectedOffer.quoteData as
      | ChangellyRateResult
      | undefined;
    // The offer's rate id is only good for the amount it was quoted for:
    // quote the amount about to be sent instead of sending a mismatch
    if (
      !fixedRateId &&
      !isQuotedSwapAmount(quoteData?.amountFrom, amountFrom)
    ) {
      logger.debug(
        `Changelly rate was quoted for ${quoteData?.amountFrom}, not ${amountFrom}. Getting a new one`,
      );
      await changellyUpdateReceivingAmount(tries, gen);
      return;
    }
    // quoteData is untyped (it holds any partner's quote), as before
    const _fixedRateId = fixedRateId ?? selectedOffer.quoteData?.id;

    try {
      addressFrom = (await dispatch<any>(
        createWalletAddress({wallet: fromWalletSelected, newAddress: false}),
      )) as string;
      addressTo = (await dispatch<any>(
        createWalletAddress({wallet: toWalletSelected, newAddress: false}),
      )) as string;
    } catch (err) {
      if (isChangellyStale(gen)) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('createFixTransaction: ' + errMsg);
      // Nothing was ordered yet. Clears the loading state and offers a retry
      showError({
        msg: t('Could not prepare the swap. Please try again.'),
        stage: 'checkout',
      });
      return;
    }
    if (isChangellyStale(gen)) {
      return;
    }

    if (
      fromWalletSelected.currencyAbbreviation.toLowerCase() === 'bch' &&
      fromWalletSelected.chain.toLowerCase() === 'bch'
    ) {
      addressFrom = dispatch(
        GetProtocolPrefixAddress(
          fromWalletSelected.currencyAbbreviation,
          fromWalletSelected.network,
          addressFrom,
          fromWalletSelected.chain,
        ),
      );
    }

    const createFixTxData = {
      amountFrom: amountFrom,
      coinFrom: getChangellyFixedCurrencyAbbreviation(
        fromWalletSelected.currencyAbbreviation.toLowerCase(),
        fromWalletSelected.chain,
      ),
      coinTo: getChangellyFixedCurrencyAbbreviation(
        toWalletSelected.currencyAbbreviation.toLowerCase(),
        toWalletSelected.chain,
      ),
      addressTo: addressTo,
      refundAddress: addressFrom,
      fixedRateId: _fixedRateId,
    };

    try {
      const data = await changellyCreateFixTransaction(
        fromWalletSelected,
        createFixTxData,
      );
      if (isChangellyStale(gen)) {
        return;
      }
      if (data.error) {
        logger.error(
          'Changelly createFixTransaction Error: ' + data.error.message,
        );

        if (data.error.message.includes("Can't exchange this currencies")) {
          const msg = t(
            "Can't exchange this currencies, please try again later.",
          );
          const reason = `Can't exchange this currencies error. Trying to exchange from ${fromWalletSelected.currencyAbbreviation.toLowerCase()}_${
            fromWalletSelected.chain
          } to ${toWalletSelected.currencyAbbreviation.toLowerCase()}_${
            toWalletSelected.chain
          }`;
          showError({msg, reason, stage: 'checkout', fireAnalytics: true});
        } else if (classifySwapError(data.error) === 'rateExpired') {
          // -32602 / -32603 unless the wording names another reason, such
          // as a minimal amount
          logger.debug(
            'Changelly rateId was expired or already used. Generating a new one',
          );
          if (tries < 2) {
            changellyUpdateReceivingAmount(tries, gen);
          } else {
            const msg = t('This quote expired. Get a new quote to continue.');
            const reason = 'Rate expired or already used';
            showError({msg, reason, stage: 'checkout', fireAnalytics: true});
          }
        } else {
          const reason = 'createFixTransaction Error';
          showError({
            msg: getSwapErrorUserMessage(data.error),
            kind: classifySwapError(data.error),
            reason,
            errorMsgLog: getSwapErrorText(data.error),
            stage: 'checkout',
            fireAnalytics: true,
          });
        }
        return;
      }

      let changellyFee = 0;
      let apiExtraFee = 0;
      let totalExchangeFee = 0;
      let totalExchangeFeeFiat: string | undefined;

      if (data.result.changellyFee && data.result.apiExtraFee) {
        changellyFee = Number(data.result.changellyFee);
        apiExtraFee = Number(data.result.apiExtraFee);
      } else {
        try {
          const _txRaw = await fromWalletSelected.changellyGetTransactions({
            id: generateMessageId(fromWalletSelected.id),
            exchangeTxId: data.result.id,
            useV2: true,
          });
          const transactionData = _txRaw?.body ?? _txRaw;
          if (transactionData.result[0]) {
            if (Number(transactionData.result[0].changellyFee) > 0) {
              changellyFee = Number(transactionData.result[0].changellyFee);
            }
            if (Number(transactionData.result[0].apiExtraFee) > 0) {
              apiExtraFee = Number(transactionData.result[0].apiExtraFee);
            }
          }
        } catch {
          logger.warn(
            `Error getting transactionData with id: ${data.result.id}`,
          );
        }
        if (isChangellyStale(gen)) {
          return;
        }
      }

      if (changellyFee >= 0 && apiExtraFee >= 0) {
        // changellyFee and apiExtraFee (Bitpay fee) are in percents
        const receivingPercentage = 100 - changellyFee - apiExtraFee;
        let exchangeFee =
          (changellyFee * data.result.amountExpectedTo) / receivingPercentage;
        let bitpayFee =
          (apiExtraFee * data.result.amountExpectedTo) / receivingPercentage;
        totalExchangeFee = exchangeFee + bitpayFee;
        logger.debug(
          `Changelly fee: ${exchangeFee} - BitPay fee: ${bitpayFee} - Total fee: ${
            exchangeFee + bitpayFee
          }`,
        );
      }

      if (
        fromWalletSelected.currencyAbbreviation.toLowerCase() === 'bch' &&
        fromWalletSelected.chain.toLowerCase() === 'bch'
      ) {
        payinAddress = BWC.getBitcoreCash()
          .Address(data.result.payinAddress)
          .toString(true);
      } else {
        payinAddress = data.result.payinAddress;
      }

      payinExtraId = data.result.payinExtraId
        ? data.result.payinExtraId
        : undefined; // (destinationTag) Used for coins like: XRP, XLM, EOS, IGNIS, BNB, XMR, ARDOR, DCT, XEM
      setExchangeTxId(data.result.id);
      exchangeTxIdRef.current = data.result.id;
      // setAmountExpectedFrom(Number(data.result.amountExpectedFrom));
      setAmountFrom(Number(data.result.amountExpectedFrom));
      setDisplayAmount(undefined);
      setAmountTo(Number(data.result.amountExpectedTo));
      // Raw amount: the UI formats it on render
      // eslint-disable-next-line react-hooks/immutability -- same in-place offer update the MoonPay path uses
      selectedOffer.amountReceiving = String(data.result.amountExpectedTo);

      const precisionTo = dispatch(
        GetPrecision(
          toWalletSelected.currencyAbbreviation,
          toWalletSelected.chain,
          toWalletSelected.tokenAddress,
        ),
      );
      if (precisionTo) {
        selectedOffer.amountReceivingFiat = formatFiatAmount(
          dispatch(
            toFiat(
              Number(data.result.amountExpectedTo) * precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              toWalletSelected.currencyAbbreviation,
              toWalletSelected.chain,
              rates,
              toWalletSelected.tokenAddress,
            ),
          ),
          defaultAltCurrency.isoCode,
          {
            currencyDisplay:
              defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
          },
        );

        try {
          if (totalExchangeFee >= 0) {
            totalExchangeFeeFiat = formatFiatAmount(
              dispatch(
                toFiat(
                  totalExchangeFee * precisionTo.unitToSatoshi,
                  defaultAltCurrency.isoCode,
                  toWalletSelected.currencyAbbreviation,
                  toWalletSelected.chain,
                  rates,
                  toWalletSelected.tokenAddress,
                ),
              ),
              defaultAltCurrency.isoCode,
              {
                currencyDisplay:
                  defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
              },
            );
          }
        } catch (err) {
          const errMsg =
            err instanceof Error ? err.message : JSON.stringify(err);
          logger.error('toFiat Error for totalExchangeFeeFiat: ' + errMsg);
          // continue anyways
        }
      }
      status = data.result.status;

      paymentTimeControl(data.result.payTill);
      const expirationTime = data.result.payTill;

      const precision = dispatch(
        GetPrecision(
          fromWalletSelected.currencyAbbreviation,
          fromWalletSelected.chain,
          fromWalletSelected.tokenAddress,
        ),
      );
      const depositSat = ToBaseUnits(amountFrom, precision!.unitDecimals);

      try {
        const newCtxp = await createTx(
          fromWalletSelected,
          payinAddress,
          depositSat,
          payinExtraId,
        );
        if (isChangellyStale(gen)) {
          return;
        }
        setCtxp(newCtxp);
        const minerFee = newCtxp.fee;
        let minerFeeFiat: string | undefined;

        try {
          if (minerFee >= 0) {
            minerFeeFiat = formatFiatAmount(
              dispatch(
                toFiat(
                  minerFee,
                  defaultAltCurrency.isoCode,
                  BitpaySupportedCoins[fromWalletSelected.chain]?.feeCurrency,
                  fromWalletSelected.chain,
                  rates,
                  undefined,
                ),
              ),
              defaultAltCurrency.isoCode,
              {
                currencyDisplay:
                  defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
              },
            );
          }
        } catch (err) {
          const errMsg =
            err instanceof Error ? err.message : JSON.stringify(err);
          logger.error('toFiat Error for minerFee: ' + errMsg);
          // continue anyways
        }

        const _txData = {
          addressFrom,
          addressTo,
          payinExtraId,
          status,
          payinAddress,
          totalExchangeFee,
          totalExchangeFeeFiat,
          minerFee,
          minerFeeFiat,
          expirationTime,
        };
        setTxData(_txData);

        setLoadingCreateTx(false);
        hideOngoingProcess();
        await sleep(400);
        if (isChangellyStale(gen)) {
          return;
        }

        if (useSendMax) {
          showSendMaxWarning(
            newCtxp.coin,
            newCtxp.chain,
            fromWalletSelected.tokenAddress,
          );
        }
        return;
      } catch (err: any) {
        if (isChangellyStale(gen)) {
          return;
        }
        const reason = 'createTx Error';
        if (err.code) {
          showError({
            title: err.title,
            msg: err.message,
            reason,
            errorMsgLog: err.code,
            actions: err.actions,
            kind: classifySwapError(err),
            stage: 'checkout',
            fireAnalytics: true,
          });
          return;
        }

        // The proposal's own error text goes to the logs, not on screen
        const errorMsgLog = err ? getSwapErrorText(err) : undefined;
        logger.error(reason + ': ' + errorMsgLog);
        showError({
          msg: getSwapCreateTxErrorMessage(err),
          kind: classifySwapError(err),
          reason,
          errorMsgLog,
          stage: 'checkout',
          fireAnalytics: true,
        });
        return;
      }
    } catch (err) {
      if (isChangellyStale(gen)) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      const reason = 'createFixTransaction Catch Error';
      logger.error('Changelly createFixTransaction Error: ' + errMsg);
      const msg = t(
        'Changelly is not available at this moment. Please try again later.',
      );
      showError({msg, reason, stage: 'checkout', fireAnalytics: true});
      return;
    }
  };

  const createTx = async (
    wallet: Wallet,
    txPayinAddress: string,
    depositSat: string,
    destTag?: string,
    service: 'changelly' | 'moonpaySwap' = 'changelly',
  ): Promise<TransactionProposal> => {
    if (!fromWalletSelected || !toWalletSelected) {
      return Promise.reject(
        'createTx: fromWalletSelected or toWalletSelected is undefined',
      );
    }
    let ataOwnerAddress: string | undefined;
    try {
      const message =
        fromWalletSelected.currencyAbbreviation.toUpperCase() +
        ' ' +
        t('to') +
        ' ' +
        toWalletSelected.currencyAbbreviation.toUpperCase();
      let outputs = [];

      outputs.push({
        toAddress: txPayinAddress,
        amount: depositSat,
        message: message,
      });

      let txp: Partial<TransactionProposal> = {
        toAddress: txPayinAddress,
        amount: depositSat,
        chain: wallet.chain,
        outputs,
        message: message,
        excludeUnconfirmedUtxos: true, // Do not use unconfirmed UTXOs
        customData: {
          [service]: txPayinAddress,
          service,
        },
      };

      if (IsERCToken(wallet.currencyAbbreviation, wallet.chain)) {
        if (wallet.tokenAddress) {
          txp.tokenAddress = wallet.tokenAddress;
          if (IsEVMChain(txp.chain!)) {
            if (txp.outputs) {
              for (const output of txp.outputs) {
                if (output.amount) {
                  output.amount = parseAmountToStringIfBN(output.amount);
                }
                if (!output.data) {
                  output.data = BWC.getCore()
                    .Transactions.get({chain: getCWCChain(wallet.chain)})
                    .encodeData({
                      recipients: [
                        {address: output.toAddress, amount: output.amount},
                      ],
                      tokenAddress: wallet.tokenAddress,
                    });
                }
              }
            }
          } else if (IsSVMChain(txp.chain!)) {
            const receiveAddressSolanaTokens: SolanaTokenData[] =
              await getSolanaATAs(wallet?.receiveAddress!, wallet?.network);

            let ataReceiveAddress: SolanaTokenData | undefined;
            if (receiveAddressSolanaTokens) {
              ataReceiveAddress = receiveAddressSolanaTokens.find(
                (item: SolanaTokenData) => {
                  return item.mintAddress === txp.tokenAddress;
                },
              );
            }

            if (ataReceiveAddress) {
              txp.fromAta = ataReceiveAddress.ataAddress;
              txp.decimals = ataReceiveAddress.decimals;
            } else {
              const _ataReceiveAddress =
                await getOrCreateAssociatedTokenAddress({
                  mint: txp.tokenAddress,
                  feePayer: wallet?.receiveAddress!,
                });
              txp.fromAta = _ataReceiveAddress;
              logger.debug(
                `Using ATA Address from getOrCreateAssociatedTokenAddress: ${_ataReceiveAddress}`,
              );
            }

            if (txp.outputs) {
              const payinAddressSolanaTokens: SolanaTokenData[] =
                await getSolanaATAs(txPayinAddress, wallet?.network);

              let ataPayinAddress: string | undefined;
              if (payinAddressSolanaTokens) {
                ataPayinAddress = payinAddressSolanaTokens.find(
                  (item: SolanaTokenData) => {
                    return item.mintAddress === txp.tokenAddress;
                  },
                )?.ataAddress;
              }

              if (!ataPayinAddress) {
                ataPayinAddress = await getOrCreateAssociatedTokenAddress({
                  mint: txp.tokenAddress,
                  feePayer: txPayinAddress,
                });
                ataOwnerAddress = txPayinAddress;
                logger.debug(
                  `Using ATA PayinAddress from getOrCreateAssociatedTokenAddress: ${ataPayinAddress}`,
                );
              }

              for (const output of txp.outputs) {
                if (output.toAddress === txPayinAddress) {
                  output.toAddress = ataPayinAddress;
                }
              }
            }
          }
        }
      }
      if (useSendMax && sendMaxInfo) {
        txp.inputs = sendMaxInfo.inputs;
        txp.fee = sendMaxInfo.fee;
        txp.feePerKb = undefined;
      } else {
        if (['btc', 'eth', 'matic'].includes(wallet.chain)) {
          txp.feeLevel = 'priority';
        } // Avoid expired order due to slow TX confirmation
      }

      if (destTag) {
        txp.destinationTag = Number(destTag);
      }

      const createdTxp = await dispatch(createTxProposal(wallet, txp));
      if (ataOwnerAddress && createdTxp?.id) {
        ataOwnerByTxpIdRef.current[createdTxp.id] = ataOwnerAddress;
      }
      return Promise.resolve(createdTxp);
    } catch (err: any) {
      const errStr =
        err instanceof Error
          ? err.message
          : err?.err?.message ?? JSON.stringify(err);
      const log = `${service}Checkout createTxProposal error: ${errStr}`;
      logger.error(log);
      const errorMessageConfig = await dispatch(
        handleCreateTxProposalError(err, undefined, 'swap'),
      );
      return Promise.reject(errorMessageConfig);
    }
  };

  // afterApproval: the ERC-20 approve tx for this swap is already out, so no
  // error from here on may offer a new checkout
  // A getAction rejection as translated text, and what it was about. A swaps.xyz
  // error (amount limits, no route) has its own mapping; anything else goes
  // through the shared classifier. The provider wording only reaches the logs
  const getMoonpayGetActionError = (
    err: unknown,
  ): {msg: string; kind: SwapErrorKind} => {
    const moonpayError = getMoonpaySwapError(err);
    if (moonpayError) {
      return {
        msg: getMoonpaySwapErrorMessage(
          moonpayError,
          fromWalletSelected?.currencyAbbreviation,
        ),
        kind: getMoonpaySwapErrorKind(moonpayError),
      };
    }
    return {
      msg: getSwapErrorUserMessage(
        err,
        t('Could not get crypto offer. Please try again later.'),
      ),
      kind: classifySwapError(err),
    };
  };

  const createMoonpayTransaction = async (opts?: {afterApproval?: boolean}) => {
    const errorStage = getMoonpayCheckoutErrorStage(opts?.afterApproval);
    if (
      !fromWalletSelected ||
      !toWalletSelected ||
      !amountFrom ||
      !selectedOffer
    ) {
      return;
    }
    const checkoutKey = moonpayCheckoutKey;
    if (checkoutKey !== moonpayCheckoutKeyRef.current) {
      // Inputs changed since this closure was made. Leave the current checkout alone
      logger.debug('Moonpay Swap: not starting a checkout for old inputs');
      return;
    }
    const checkoutGen = ++moonpayCheckoutGenRef.current;
    const isStale = () =>
      !isMountedRef.current ||
      checkoutGen !== moonpayCheckoutGenRef.current ||
      checkoutKey !== moonpayCheckoutKeyRef.current;

    dispatch(
      Analytics.track('Requested Swap Crypto', {
        exchange: 'moonpay',
        amountFrom: amountFrom,
        amountTo: selectedOffer.amountReceiving || '',
        coinFrom: fromWalletSelected.currencyAbbreviation?.toLowerCase() || '',
        chainFrom: fromWalletSelected.chain?.toLowerCase() || '',
        coinTo: toWalletSelected.currencyAbbreviation?.toLowerCase() || '',
        chainTo: toWalletSelected.chain?.toLowerCase() || '',
      }),
    );

    let moonpayAddressFrom: string;
    let moonpayAddressTo: string;
    try {
      moonpayAddressFrom = (await dispatch<any>(
        createWalletAddress({wallet: fromWalletSelected, newAddress: false}),
      )) as string;
      moonpayAddressTo = (await dispatch<any>(
        createWalletAddress({wallet: toWalletSelected, newAddress: false}),
      )) as string;
    } catch (err) {
      if (isStale()) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('createMoonpayTransaction: ' + errMsg);
      // Clears the loading state. Before an approval nothing was ordered yet,
      // so this offers a retry
      showError({
        msg: t('Could not prepare the swap. Please try again.'),
        stage: errorStage,
      });
      return;
    }
    if (isStale()) {
      return;
    }

    const srcChainId = getMoonpaySwapChainId(fromWalletSelected.chain);
    const dstChainId = getMoonpaySwapChainId(toWalletSelected.chain);
    const precisionFrom = dispatch(
      GetPrecision(
        fromWalletSelected.currencyAbbreviation,
        fromWalletSelected.chain,
        fromWalletSelected.tokenAddress,
      ),
    );
    if (!srcChainId || !dstChainId || !precisionFrom) {
      const reason = 'createMoonpayTransaction Error. Unsupported chain.';
      showError({
        msg: t('Could not get crypto offer. Please try again later.'),
        reason,
        stage: errorStage,
        fireAnalytics: true,
      });
      return;
    }

    const slippage = selectedOffer.slippage ?? MOONPAY_SWAP_DEFAULT_SLIPPAGE;
    const requestData: MoonpaySwapActionRequestData = {
      env: moonpaySwapEnv,
      sender: moonpayAddressFrom,
      recipient: moonpayAddressTo,
      refundTo: moonpayAddressFrom,
      srcChainId,
      srcToken: getMoonpaySwapTokenAddress(fromWalletSelected.tokenAddress),
      dstChainId,
      dstToken: getMoonpaySwapTokenAddress(toWalletSelected.tokenAddress),
      amount: ToBaseUnits(amountFrom, precisionFrom.unitDecimals),
      swapDirection: 'exact-amount-in',
      slippage: slippage * 100, // bps
      returnDepositAddress: isMoonpaySwapDepositFlow(fromWalletSelected.chain),
    };

    let actionData: MoonpaySwapActionData;
    try {
      const _data = await fromWalletSelected.moonpaySwapGetAction(requestData);
      actionData = (_data as any)?.body ?? _data;
    } catch (err) {
      if (isStale()) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      // A swap that can't be made (amount limits, no route) is a rejection too
      const moonpayError = getMoonpaySwapError(err);
      const reason = moonpayError
        ? 'moonpaySwapGetAction Error. ' + moonpayError.code
        : 'moonpaySwapGetAction Catch Error';
      logger.error('Moonpay Swap getAction Error: ' + errMsg);
      showError({
        ...getMoonpayGetActionError(err),
        reason,
        errorMsgLog: errMsg,
        stage: errorStage,
        fireAnalytics: true,
      });
      return;
    }

    if (isStale()) {
      logger.debug('Moonpay Swap: dropping a stale checkout');
      return;
    }

    if (!actionData?.tx || !actionData?.txId) {
      const reason = 'moonpaySwapGetAction Error. Necessary data not included.';
      logger.error('Moonpay Swap getAction Error: ' + reason);
      showError({
        msg: t('Could not get crypto offer. Please try again later.'),
        reason,
        stage: errorStage,
        fireAnalytics: true,
      });
      return;
    }

    const mismatch = getMoonpaySwapActionMismatch(requestData, actionData, {
      chain: fromWalletSelected.chain,
      isNative: !fromWalletSelected.tokenAddress,
      decimals: precisionFrom.unitDecimals,
    });
    if (mismatch) {
      logger.error(`Moonpay Swap getAction ${mismatch} does not match request`);
      showError({
        msg: t('Could not get crypto offer. Please try again later.'),
        reason: 'moonpaySwapGetAction Error. Mismatched ' + mismatch,
        stage: errorStage,
        fireAnalytics: true,
      });
      return;
    }

    // Native MAX on EVM: the send-max amount only leaves gas for a plain transfer
    // (21,000). The swap is a contract call (54k on Base→BTC, ~575k EVM→EVM), so
    // BWS rejected the proposal with "Not enough gas". Quote again on what is left
    // after the swap's own gas
    if (
      useSendMax &&
      !fromWalletSelected.tokenAddress &&
      isMoonpaySwapEvmTx(actionData.tx)
    ) {
      let maxAmount: string | undefined;
      try {
        maxAmount = await getMoonpayNativeMaxAmount(
          fromWalletSelected,
          actionData.tx,
          moonpayAddressFrom,
        );
      } catch (err) {
        if (isStale()) {
          return;
        }
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logger.error('Moonpay Swap native max: ' + errMsg);
        showError({
          // Only our own messages. Anything else (e.g. a bad value from the
          // partner) goes to the log
          msg:
            getSwapUserErrorMessage(err) ??
            t('Could not get crypto offer. Please try again later.'),
          reason: 'moonpaySwap native max gas reserve Error',
          errorMsgLog: errMsg,
          stage: errorStage,
          fireAnalytics: true,
        });
        return;
      }
      if (isStale()) {
        return;
      }
      if (maxAmount) {
        logger.debug(
          `Moonpay Swap native max: re-quoting ${requestData.amount} -> ${maxAmount} to leave room for gas`,
        );
        const maxRequestData = {...requestData, amount: maxAmount};
        try {
          const _data = await fromWalletSelected.moonpaySwapGetAction(
            maxRequestData,
          );
          actionData = (_data as any)?.body ?? _data;
        } catch (err) {
          if (isStale()) {
            return;
          }
          const errMsg =
            err instanceof Error ? err.message : JSON.stringify(err);
          const moonpayError = getMoonpaySwapError(err);
          logger.error('Moonpay Swap getAction (native max) Error: ' + errMsg);
          showError({
            ...getMoonpayGetActionError(err),
            reason: moonpayError
              ? 'moonpaySwapGetAction Error. ' + moonpayError.code
              : 'moonpaySwapGetAction Catch Error',
            errorMsgLog: errMsg,
            stage: errorStage,
            fireAnalytics: true,
          });
          return;
        }
        if (isStale()) {
          return;
        }
        const maxMismatch =
          !actionData?.tx || !actionData?.txId
            ? 'tx'
            : getMoonpaySwapActionMismatch(maxRequestData, actionData, {
                chain: fromWalletSelected.chain,
                isNative: true,
                decimals: precisionFrom.unitDecimals,
              });
        if (maxMismatch) {
          logger.error(
            `Moonpay Swap getAction (native max) ${maxMismatch} does not match request`,
          );
          showError({
            msg: t('Could not get crypto offer. Please try again later.'),
            reason: 'moonpaySwapGetAction Error. Mismatched ' + maxMismatch,
            stage: errorStage,
            fireAnalytics: true,
          });
          return;
        }
      }
    }

    const amountReceiving = moonpaySwapToUnitAmount(actionData.amountOut);
    setAmountTo(amountReceiving);
    // eslint-disable-next-line react-hooks/immutability -- same in-place offer update the Changelly and Thorswap paths use
    selectedOffer.amountReceiving = String(amountReceiving);

    const precisionTo = dispatch(
      GetPrecision(
        toWalletSelected.currencyAbbreviation,
        toWalletSelected.chain,
        toWalletSelected.tokenAddress,
      ),
    );
    if (precisionTo) {
      // Priced from what is actually sent: native MAX re-quotes a lower amount
      const receiveFiat = getMoonpaySwapReceiveFiat(
        dispatch(
          toFiat(
            moonpaySwapToUnitAmount(actionData.amountIn) *
              precisionFrom.unitToSatoshi,
            defaultAltCurrency.isoCode,
            fromWalletSelected.currencyAbbreviation,
            fromWalletSelected.chain,
            rates,
            fromWalletSelected.tokenAddress,
          ),
        ),
        actionData,
      );
      selectedOffer.amountReceivingFiat = formatFiatAmount(
        receiveFiat ??
          dispatch(
            toFiat(
              amountReceiving * precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              toWalletSelected.currencyAbbreviation,
              toWalletSelected.chain,
              rates,
              toWalletSelected.tokenAddress,
            ),
          ),
        defaultAltCurrency.isoCode,
        {
          currencyDisplay:
            defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
        },
      );
    }

    const totalExchangeFee = getMoonpaySwapSourceTokenFee(actionData);
    let totalExchangeFeeFiat: string | undefined;
    try {
      if (totalExchangeFee === undefined) {
        throw new Error('Moonpay Swap fee is not in the source token');
      }
      totalExchangeFeeFiat = formatFiatAmount(
        dispatch(
          toFiat(
            totalExchangeFee * precisionFrom.unitToSatoshi,
            defaultAltCurrency.isoCode,
            fromWalletSelected.currencyAbbreviation,
            fromWalletSelected.chain,
            rates,
            fromWalletSelected.tokenAddress,
          ),
        ),
        defaultAltCurrency.isoCode,
        {
          currencyDisplay:
            defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
        },
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('toFiat Error for totalExchangeFeeFiat: ' + errMsg);
      // continue anyways
    }

    // ERC20 swaps pull the funds through the router, which needs an allowance
    // first. Show the quote now and ask for the approval when the user slides
    if (
      isMoonpaySwapEvmTx(actionData.tx) &&
      actionData.requiresTokenApproval &&
      fromWalletSelected.tokenAddress
    ) {
      const allowance = await getMoonpayTokenAllowance(
        moonpayAddressFrom,
        actionData.tx.to,
      );
      if (isStale()) {
        return;
      }
      if (
        !moonpayAllowanceCovers(
          allowance,
          BigInt(actionData.amountInMax.amount),
        )
      ) {
        logger.debug(
          `Moonpay Swap: allowance (${allowance}) is lower than the swap amount (${actionData.amountInMax.amount}). Approval needed before the swap`,
        );
        setMoonpayPendingApproval({
          checkoutKey,
          spenderAddress: actionData.tx.to,
          ownerAddress: moonpayAddressFrom,
          actionData,
          walletDecimals: precisionFrom.unitDecimals,
          quote: {
            totalExchangeFee,
            totalExchangeFeeFiat,
            totalExchangeFeeCoin: fromWalletSelected.currencyAbbreviation,
          },
        });
        hideOngoingProcess();
        setLoadingCreateTx(false);
        return;
      }
    }

    let moonpayPayinAddress: string;
    let moonpayPayinExtraId: string | undefined;
    try {
      let moonpayCtxp: TransactionProposal;
      if (isMoonpaySwapEvmTx(actionData.tx)) {
        moonpayPayinAddress = actionData.tx.to;
        moonpayCtxp = await createMoonpayEvmTx(
          fromWalletSelected,
          actionData.tx,
          moonpayAddressFrom,
        );
      } else if (isMoonpaySwapDepositTx(actionData.tx)) {
        moonpayPayinAddress =
          fromWalletSelected.chain.toLowerCase() === 'bch'
            ? BWC.getBitcoreCash().Address(actionData.tx.to).toString(true)
            : actionData.tx.to;
        // (destinationTag) Only XRP sends carry the memo. Sending without a
        // memo MoonPay asked for would leave the deposit uncredited, so stop
        if (
          actionData.tx.toExtra &&
          (fromWalletSelected.chain.toLowerCase() !== 'xrp' ||
            !/^\d+$/.test(actionData.tx.toExtra))
        ) {
          throw new Error(
            `Unsupported Moonpay Swap deposit memo for ${fromWalletSelected.chain}`,
          );
        }
        moonpayPayinExtraId = actionData.tx.toExtra || undefined;
        moonpayCtxp = await createTx(
          fromWalletSelected,
          moonpayPayinAddress,
          actionData.tx.value,
          moonpayPayinExtraId,
          'moonpaySwap',
        );
      } else {
        throw new Error(
          `Unsupported Moonpay Swap transaction type: ${actionData.vmId}`,
        );
      }
      if (isStale()) {
        return;
      }
      // Set together so a swipe never pairs one checkout's txId with another's proposal
      setMoonpayActionData(actionData);
      setCtxp(moonpayCtxp);
      const minerFee = moonpayCtxp.fee;
      let minerFeeFiat: string | undefined;

      try {
        if (minerFee >= 0) {
          minerFeeFiat = formatFiatAmount(
            dispatch(
              toFiat(
                minerFee,
                defaultAltCurrency.isoCode,
                BitpaySupportedCoins[fromWalletSelected.chain]?.feeCurrency,
                fromWalletSelected.chain,
                rates,
                undefined,
              ),
            ),
            defaultAltCurrency.isoCode,
            {
              currencyDisplay:
                defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
            },
          );
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logger.error('toFiat Error for minerFee: ' + errMsg);
        // continue anyways
      }

      const _txData = {
        addressFrom: moonpayAddressFrom,
        addressTo: moonpayAddressTo,
        payinExtraId: moonpayPayinExtraId,
        status: MoonpaySwapStatus.notYetCreated,
        payinAddress: moonpayPayinAddress,
        totalExchangeFee,
        totalExchangeFeeFiat,
        totalExchangeFeeCoin: fromWalletSelected.currencyAbbreviation,
        minerFee,
        minerFeeFiat,
      };
      setTxData(_txData);

      setLoadingCreateTx(false);
      hideOngoingProcess();
      await sleep(400);
      if (isStale()) {
        return;
      }

      if (useSendMax) {
        showSendMaxWarning(
          moonpayCtxp.coin,
          moonpayCtxp.chain,
          fromWalletSelected.tokenAddress,
        );
      }
    } catch (err: any) {
      if (isStale()) {
        return;
      }
      const reason = 'createTx Error';
      if (err.code) {
        showError({
          title: err.title,
          msg: err.message,
          reason,
          errorMsgLog: err.code,
          actions: err.actions,
          kind: classifySwapError(err),
          stage: errorStage,
          fireAnalytics: true,
        });
        return;
      }

      // The proposal's own error text goes to the logs, not on screen
      const errorMsgLog = err ? getSwapErrorText(err) : undefined;
      logger.error(reason + ': ' + errorMsgLog);
      showError({
        msg: getSwapCreateTxErrorMessage(err),
        kind: classifySwapError(err),
        reason,
        errorMsgLog,
        stage: errorStage,
        fireAnalytics: true,
      });
    }
  };

  // For a native MAX swap: the amount (base units) that leaves room for the swap's
  // gas, or undefined when tx.value already fits. Mirrors createMoonpayEvmTx: same
  // gas estimate + 25% and the fee level BWS will use, then 20% more for gas price
  // movement before the proposal is made. BWS's EVM fee is gasPrice (feePerKb) * gasLimit
  const getMoonpayNativeMaxAmount = async (
    wallet: Wallet,
    tx: MoonpaySwapEvmTransaction,
    from: string,
  ): Promise<string | undefined> => {
    const feeError = swapUserError(
      t('Could not estimate the network fee for this swap. Please try again.'),
    );
    let gasLimit: bigint;
    let gasPrice: bigint;
    try {
      // Independent BWS calls: run them together, not one after the other.
      const [estimatedGas, feePerKb] = await Promise.all([
        getEstimateGas({
          wallet,
          network: wallet.network,
          value: tx.value,
          from,
          to: tx.to,
          data: tx.data,
          chain: wallet.chain,
        }),
        getFeeRatePerKb({
          wallet,
          feeLevel: ['eth', 'matic'].includes(wallet.chain)
            ? 'priority'
            : 'normal',
        }),
      ]);
      gasLimit = BigInt(Math.ceil(Number(estimatedGas) * 1.25));
      gasPrice = BigInt(Math.ceil(Number(feePerKb)));
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('Moonpay Swap native max: gas estimate failed: ' + errMsg);
      throw feeError;
    }
    if (gasLimit <= BigInt(0) || gasPrice <= BigInt(0)) {
      throw feeError;
    }
    const gasReserve = (gasLimit * gasPrice * BigInt(12)) / BigInt(10);
    const freshBalance = (await getFreshFromWallet(wallet)).balance;
    const spendable = BigInt(
      Math.floor(Number(freshBalance?.satSpendable ?? 0)),
    );
    const value = BigInt(tx.value);
    if (value + gasReserve <= spendable) {
      return undefined;
    }
    const maxAmount = spendable - gasReserve;
    if (maxAmount <= BigInt(0)) {
      throw swapUserError(t('Insufficient funds for fee.'));
    }
    return maxAmount.toString();
  };

  const createMoonpayEvmTx = async (
    wallet: Wallet,
    tx: MoonpaySwapEvmTransaction,
    from: string,
  ): Promise<TransactionProposal> => {
    if (!toWalletSelected) {
      return Promise.reject(
        'createMoonpayEvmTx: toWalletSelected is undefined',
      );
    }
    // swaps.xyz does not include gas. Estimate it and add 25%, like the THORSwap checkout did.
    // Stop if the estimate fails: BWS would fall back to a fixed 60,000, which is too
    // low for a contract call (an ERC-20 transfer to a deposit address needs ~63,000),
    // and the proposal then reverts in BWS's pre-broadcast check
    let gasLimit: number;
    try {
      const estimatedGas = await getEstimateGas({
        wallet,
        network: wallet.network,
        // Keep wei as a string: Number() loses precision on large values
        value: tx.value,
        from,
        to: tx.to,
        data: tx.data,
        chain: wallet.chain,
      });
      gasLimit = Math.ceil(Number(estimatedGas) * 1.25);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('Moonpay Swap gas estimation failed: ' + errMsg);
      return Promise.reject(
        new Error(
          t(
            'Could not estimate the network fee for this swap. Please try again.',
          ),
        ),
      );
    }
    if (!Number.isFinite(gasLimit) || gasLimit <= 0) {
      logger.error(`Moonpay Swap gas estimation returned ${gasLimit}`);
      return Promise.reject(
        new Error(
          t(
            'Could not estimate the network fee for this swap. Please try again.',
          ),
        ),
      );
    }

    try {
      const message =
        wallet.currencyAbbreviation.toUpperCase() +
        ' ' +
        t('to') +
        ' ' +
        toWalletSelected.currencyAbbreviation.toUpperCase();

      const outputs = [
        {
          toAddress: tx.to,
          amount: tx.value,
          message: message,
          data: tx.data,
          gasLimit,
        },
      ];

      let txp: Partial<TransactionProposal> = {
        toAddress: tx.to,
        amount: tx.value,
        chain: wallet.chain,
        outputs,
        message: message,
        customData: {
          moonpaySwap: tx.to,
          service: 'moonpaySwap',
        },
      };

      // ERC20 funds are moved in calldata. The proposal is a contract call, not a token transfer
      if (IsERCToken(wallet.currencyAbbreviation, wallet.chain)) {
        txp.isTokenSwap = true;
      }

      if (['eth', 'matic'].includes(wallet.chain)) {
        txp.feeLevel = 'priority';
      } // Avoid expired order due to slow TX confirmation

      const createdTxp = await dispatch(createTxProposal(wallet, txp));
      return Promise.resolve(createdTxp);
    } catch (err: any) {
      const errStr =
        err instanceof Error
          ? err.message
          : err?.err?.message ?? JSON.stringify(err);
      const log = `moonpaySwapCheckout createTxProposal error: ${errStr}`;
      logger.error(log);
      const errorMessageConfig = await dispatch(
        handleCreateTxProposalError(err, undefined, 'swap'),
      );
      return Promise.reject(errorMessageConfig);
    }
  };

  // isStale stops the Moralis fallback (and its paging) once the caller no
  // longer needs the answer, e.g. the screen closed during the approval poll
  const getMoonpayTokenAllowance = async (
    ownerAddress: string,
    spenderAddress: string,
    isStale?: () => boolean,
  ): Promise<bigint> => {
    if (!fromWalletSelected?.tokenAddress) {
      return BigInt(0);
    }

    // Read the live on-chain allowance from BWS first. Moralis is an indexer that
    // can lag behind or still report an approval the router has already spent,
    // which would skip the approve step and make the swap revert
    // bwc requests have no client-side deadline, so a hung BWS call would stall
    // the approval poll indefinitely. Give up on it and fall back to Moralis.
    let bwsTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const allowance = await Promise.race([
        fromWalletSelected.getTokenAllowance({
          chain: fromWalletSelected.chain,
          network: fromWalletSelected.network,
          tokenAddress: fromWalletSelected.tokenAddress,
          ownerAddress,
          spenderAddress,
        }),
        new Promise<never>((_, reject) => {
          bwsTimer = setTimeout(
            () => reject(new Error('BWS allowance request timed out')),
            8000,
          );
        }),
      ]);
      const parsed = parseMoonpayAllowance(allowance);
      if (parsed !== undefined) {
        return parsed;
      }
      logger.debug(
        'Moonpay Swap: unexpected BWS allowance response: ' +
          JSON.stringify(allowance),
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.debug(
        'Moonpay Swap BWS getTokenAllowance Error, falling back to Moralis: ' +
          errMsg,
      );
    } finally {
      if (bwsTimer) {
        clearTimeout(bwsTimer);
      }
    }

    if (isStale?.()) {
      return BigInt(0);
    }

    const reqData: {
      chain: string;
      ownerAddress: string;
      cursor?: string | null;
    } = {
      chain: fromWalletSelected.chain,
      ownerAddress,
      cursor: null,
    };

    try {
      // Approvals are paginated. Keep fetching until the spender shows up
      while (true) {
        const approvesData = await dispatch(getERC20TokenAllowance(reqData));
        const spenderData = Array.isArray(approvesData?.result)
          ? approvesData.result.find(
              s =>
                s.spender?.address?.toLowerCase() ===
                  spenderAddress.toLowerCase() &&
                s.token?.address?.toLowerCase() ===
                  fromWalletSelected.tokenAddress?.toLowerCase(),
            )
          : undefined;
        if (spenderData) {
          return BigInt(spenderData.value ?? '0');
        }
        if (!approvesData?.cursor || isStale?.()) {
          return BigInt(0);
        }
        reqData.cursor = approvesData.cursor;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.debug('Moonpay Swap getTokenAllowance Error: ' + errMsg);
      return BigInt(0);
    }
  };

  // How the approve tx ended, from Moralis. 'unknown' while it is pending, not
  // yet indexed, or the lookup failed: the caller keeps polling the allowance
  const getMoonpayApproveTxOutcomeByHash = async (
    txid: string,
    chain: string,
  ): Promise<MoonpayApproveTxOutcome> => {
    // bwc requests have no client-side deadline. A hung lookup must not hold
    // up the allowance poll, which works without it
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const tx = await Promise.race([
        dispatch(getDecodedTransactionsByHash({chain, transactionHash: txid})),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('approve tx lookup timed out')),
            8000,
          );
        }),
      ]);
      return getMoonpayApproveTxOutcome(tx);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.debug(`Moonpay Swap: approve tx status not known yet: ${errMsg}`);
      return 'unknown';
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  };

  // Waits for the allowance to cover the swap. Also watches the approve tx
  // itself: if it reverted, the allowance will never rise, so stop then
  // instead of polling out the full timeout
  const waitForMoonpayApproval = async (
    ownerAddress: string,
    spenderAddress: string,
    amountRequired: bigint,
    approveTxid: string,
    chain: string,
    isStale: () => boolean,
  ): Promise<'approved' | 'reverted' | 'pending'> => {
    const MAX_TRIES = 36; // ~3 minutes
    // Look the approve tx up every third check (~15s) rather than every 5s
    const TX_CHECK_EVERY = 3;
    for (let i = 0; i < MAX_TRIES; i++) {
      if (isStale()) {
        return 'pending';
      }
      const allowance = await getMoonpayTokenAllowance(
        ownerAddress,
        spenderAddress,
        isStale,
      );
      if (isStale()) {
        return 'pending';
      }
      if (moonpayAllowanceCovers(allowance, amountRequired)) {
        return 'approved';
      }
      if (i % TX_CHECK_EVERY === TX_CHECK_EVERY - 1) {
        const outcome = await getMoonpayApproveTxOutcomeByHash(
          approveTxid,
          chain,
        );
        if (isStale()) {
          return 'pending';
        }
        if (outcome === 'reverted') {
          logger.debug(`Moonpay Swap: approve tx ${approveTxid} reverted`);
          return 'reverted';
        }
      }
      logger.debug(
        `Moonpay Swap: waiting approve tx confirmation. Checking again in 5000ms... (${
          i + 1
        }/${MAX_TRIES})`,
      );
      await sleep(5000);
    }
    return 'pending';
  };

  const askMoonpayApproval = (
    spenderAddress: string,
    ownerAddress: string,
    actionData: MoonpaySwapActionData,
    walletDecimals: number,
    paymentHolder: number,
  ) => {
    if (!fromWalletSelected) {
      paymentGate.release(paymentHolder);
      return;
    }
    // The checkout this approval belongs to. A retry with the same inputs
    // starts a new one, which the poll below must not complete
    const approvalCheckoutGen = moonpayCheckoutGenRef.current;
    hideOngoingProcess();
    const coin = fromWalletSelected.currencyAbbreviation.toUpperCase();
    // The chain the approve tx is sent on, for looking up how it ended
    const approveChain = fromWalletSelected.chain;
    // Exact decimal string: a float here can approve a few wei too little.
    // The approve screen parses it with the wallet's decimals, so format with those
    const amountToApprove = ethers.utils.formatUnits(
      actionData.amountInMax.amount,
      walletDecimals,
    );
    dispatch(
      showBottomNotificationModal({
        type: 'info',
        title: t('Approve Swap'),
        message: t(
          'To complete the swap, you will need to allow the exchange ({{exchange}}) to spend your {{coin}}.',
          {exchange: 'MoonPay', coin},
        ),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('Approve'),
            action: () => {
              dispatch(dismissBottomNotificationModal());
              navigation.navigate(SwapCryptoScreens.SWAP_CRYPTO_APPROVE, {
                context: 'swapCrypto',
                // From the approve swipe on, an approve may be signed or out:
                // the swap screen is locked as for a swap sign. It comes off
                // only if the approve stopped before signing, or once the
                // allowance is confirmed. Anything else leaves the swap
                onSignStart: () => checkoutLock.setApproveAttempted(true),
                onSignStopped: () => checkoutLock.setApproveAttempted(false),
                onDismiss: async (approveTxSent, err) => {
                  if (err) {
                    paymentGate.release(paymentHolder);
                    await sleep(1000);
                    showError({
                      title: t('Approve method Error'),
                      msg: err,
                      reason: 'Moonpay Swap approve Error',
                      stage: 'approval',
                      fireAnalytics: true,
                    });
                    return;
                  }
                  if (!approveTxSent?.txid) {
                    paymentGate.release(paymentHolder);
                    if (!checkoutLock.isApproveAttempted()) {
                      // Closed before the approve swipe, or the sign stopped
                      // before signing. Stay on the swap so the user can
                      // slide again or pick another offer
                      return;
                    }
                    // Signed, but no tx came back: it may still be out
                    await sleep(1000);
                    showError({
                      title: t('Approve method Error'),
                      msg: t('Could not send transaction'),
                      reason: 'Moonpay Swap approve sent no tx',
                      stage: 'approval',
                      fireAnalytics: true,
                    });
                    return;
                  }
                  setLoadingCreateTx(true);
                  const isStale = () =>
                    !isMountedRef.current ||
                    approvalCheckoutGen !== moonpayCheckoutGenRef.current ||
                    moonpayCheckoutKey !== moonpayCheckoutKeyRef.current;
                  const approval = await waitForMoonpayApproval(
                    ownerAddress,
                    spenderAddress,
                    BigInt(actionData.amountInMax.amount),
                    approveTxSent.txid,
                    approveChain,
                    isStale,
                  );
                  paymentGate.release(paymentHolder);
                  if (!isMountedRef.current) {
                    return;
                  }
                  if (isStale()) {
                    // The swap is locked from the approve swipe on, so its
                    // checkout should not have changed. If it did, the lock
                    // stays and the swap is left as for any approval error
                    setLoadingCreateTx(false);
                    showError({
                      title: t('Approve method Error'),
                      msg: t(
                        'Could not get crypto offer. Please try again later.',
                      ),
                      reason: 'Moonpay Swap approve checkout changed',
                      stage: 'approval',
                      fireAnalytics: true,
                    });
                    return;
                  }
                  if (approval === 'reverted') {
                    setLoadingCreateTx(false);
                    showError({
                      title: t('Approval failed'),
                      msg: t(
                        'The approval transaction failed on the network, so {{exchange}} cannot use your {{coin}}. No swap was made. The network fee for the approval was still charged.',
                        {exchange: 'MoonPay', coin},
                      ),
                      reason: 'Moonpay Swap approve tx reverted',
                      stage: 'approval',
                      fireAnalytics: true,
                    });
                    return;
                  }
                  if (approval === 'pending') {
                    setLoadingCreateTx(false);
                    showError({
                      title: t('Approval still pending'),
                      msg: t(
                        'The approval transaction has not confirmed yet. Check its status in your wallet before trying the swap again.',
                      ),
                      reason: 'Moonpay Swap approve tx not confirmed in time',
                      stage: 'approval',
                      fireAnalytics: true,
                    });
                    return;
                  }
                  setMoonpayPendingApproval(undefined);
                  // The allowance is confirmed: the user may slide for the
                  // swap itself. The approve tx is out, so errors from here
                  // on are terminal
                  checkoutLock.setApproveAttempted(false);
                  createMoonpayTransaction({afterApproval: true});
                },
                // The store copy, as makePayment uses: the held object keeps
                // the balance from when it was picked, and publishAndSign's
                // post-broadcast balance wait counts from this one
                wallet: getStoreWallet(fromWalletSelected),
                spenderData: {
                  offerKey: 'moonpay',
                  offerName: 'MoonPay',
                  spenderKey: 'MoonPay',
                  address: spenderAddress,
                  amount: amountToApprove,
                },
              });
            },
            primary: true,
          },
          {
            text: t('Cancel'),
            action: () => {
              dispatch(dismissBottomNotificationModal());
              paymentGate.release(paymentHolder);
            },
          },
        ],
        onBackdropDismiss: () => paymentGate.release(paymentHolder),
      }),
    );
  };

  const registerMoonpayTx = async (txHash: string) => {
    if (!fromWalletSelected || !moonpayActionData) {
      return;
    }
    if (!moonpayActionData.requiresRegisterTransaction) {
      return;
    }
    // swaps.xyz needs the hash to credit a deposit, so retry before giving up.
    // BWS rejects a registration swaps.xyz answered with success: false
    const MAX_TRIES = 4;
    for (let i = 1; i <= MAX_TRIES; i++) {
      try {
        const _data = await fromWalletSelected.moonpaySwapRegisterTxs({
          env: moonpaySwapEnv,
          txId: moonpayActionData.txId,
          txHash,
        });
        const result = (_data as any)?.body ?? _data;
        if (Array.isArray(result) && result.every(r => r?.success)) {
          logger.debug(
            'Moonpay Swap registerTxs result: ' + JSON.stringify(result),
          );
          return;
        }
        throw new Error('Registration not accepted: ' + JSON.stringify(result));
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logger.error(
          `Moonpay Swap registerTxs Error (${i}/${MAX_TRIES}): ${errMsg}`,
        );
      }
      if (i < MAX_TRIES) {
        await sleep(2000 * 2 ** (i - 1));
      }
    }
  };

  const showSendMaxWarning = async (
    coin: string,
    chain: string,
    tokenAddress: string | undefined,
  ) => {
    if (!sendMaxInfo || !coin) {
      return;
    }

    const warningMsg = dispatch(
      GetExcludedUtxosMessage(coin, chain, tokenAddress, sendMaxInfo),
    );
    const fee = dispatch(
      SatToUnitString(sendMaxInfo.fee, coin, chain, tokenAddress),
    );

    const msg =
      t(
        'Because you are sending the maximum amount contained in this wallet, the {{chain}} miner fee ({{fee}} {{coin}}) will be deducted from the total.',
        {
          chain: dispatch(GetName(chain, chain)) || chain.toUpperCase(),
          fee,
          coin: coin.toUpperCase(),
        },
      ) + `\n${warningMsg}`;

    await sleep(400);
    dispatch(
      showBottomNotificationModal({
        type: 'warning',
        title: t('Miner Fee Notice'),
        message: msg,
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('OK'),
            action: async () => {
              dispatch(dismissBottomNotificationModal());
            },
            primary: true,
          },
        ],
      }),
    );
  };

  const changellyUpdateReceivingAmount = async (tries: number, gen: number) => {
    logger.debug(`changellyUpdateReceivingAmount. tries: ${tries}`);
    if (
      !fromWalletSelected ||
      !toWalletSelected ||
      !amountFrom ||
      !selectedOffer
    ) {
      return;
    }
    const fixRateForAmountData = {
      amountFrom: amountFrom,
      coinFrom: getChangellyFixedCurrencyAbbreviation(
        fromWalletSelected.currencyAbbreviation.toLowerCase(),
        fromWalletSelected.chain,
      ),
      coinTo: getChangellyFixedCurrencyAbbreviation(
        toWalletSelected.currencyAbbreviation.toLowerCase(),
        toWalletSelected.chain,
      ),
    };

    try {
      const data = await changellyGetFixRateForAmount(
        fromWalletSelected,
        fixRateForAmountData,
      );
      if (isChangellyStale(gen)) {
        return;
      }
      if (data.error) {
        const reason = 'getFixRateForAmount Error';
        const errorMsgLog = getSwapErrorText(data.error);
        logger.error(reason + ': ' + errorMsgLog);
        showError({
          msg: getSwapErrorUserMessage(data.error),
          kind: classifySwapError(data.error),
          reason,
          errorMsgLog,
          stage: 'checkout',
          fireAnalytics: true,
        });
        return;
      }
      const fixedRateId = data.result[0].id;
      setAmountTo(Number(data.result[0].amountTo));
      // Raw amount: the UI formats it on render
      // eslint-disable-next-line react-hooks/immutability -- same in-place offer update the MoonPay path uses
      selectedOffer.amountReceiving = String(data.result[0].amountTo);

      const precisionTo = dispatch(
        GetPrecision(
          toWalletSelected.currencyAbbreviation,
          toWalletSelected.chain,
          toWalletSelected.tokenAddress,
        ),
      );
      if (precisionTo) {
        selectedOffer.amountReceivingFiat = formatFiatAmount(
          dispatch(
            toFiat(
              Number(data.result[0].amountTo) * precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              toWalletSelected.currencyAbbreviation,
              toWalletSelected.chain,
              rates,
              toWalletSelected.tokenAddress,
            ),
          ),
          defaultAltCurrency.isoCode,
          {
            currencyDisplay:
              defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
          },
        );
      }

      await createFixTransaction(++tries, gen, fixedRateId);
    } catch (err) {
      if (isChangellyStale(gen)) {
        return;
      }
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      const reason = 'getFixRateForAmount Error';
      logger.error(reason + ': ' + errMsg);
      let msg = t(
        'Changelly is not available at this moment. Please try again later.',
      );
      showError({msg, reason, stage: 'checkout', fireAnalytics: true});
    }
  };

  const makePayment = async () => {
    if (checkoutLock.isLocked()) {
      // A sign for this screen already started (e.g. the TSS sheet was swiped
      // away mid-sign), or an approve is under way. Never sign a second time
      logger.warn('makePayment: the checkout is locked');
      return;
    }
    if (!fromWalletSelected || !ctxp) {
      throw new Error(`No necessary data to make the payment`);
    }
    const expectedService =
      selectedOffer?.key === 'moonpay' ? 'moonpaySwap' : 'changelly';
    if (
      ctxp.customData?.service &&
      ctxp.customData.service !== expectedService
    ) {
      throw new Error('Swap proposal does not match the selected partner');
    }

    const key = keys[fromWalletSelected.keyId];

    // From here the swap tx may go out: no retry and no new quote
    checkoutLock.setSignAttempted(true);
    // ...and the offer must stay as it is: the balance check in the offer
    // selector no longer drops it. Released only if signing stops before
    // anything is broadcast
    const paymentHolder = paymentGate.hold();

    let broadcastedTx: Partial<TransactionProposal> | undefined;
    try {
      broadcastedTx = (await dispatch(
        publishAndSign({
          txp: ctxp! as TransactionProposal,
          key,
          // The store copy: the held object keeps the balance from when it
          // was picked, and the post-send balance wait counts from this one
          wallet: getStoreWallet(fromWalletSelected),
          ataOwnerAddress: ctxp.id
            ? ataOwnerByTxpIdRef.current[ctxp.id]
            : undefined,
          ...(isTSSWallet(fromWalletSelected) && {tssCallbacks}),
          ...(isTSSWallet(fromWalletSelected) && {
            setShowTSSProgressModal: setTssProgressModalVisible,
          }),
        }),
      )) as Partial<TransactionProposal>;
    } catch (err: any) {
      await onPublishAndSignError(err, paymentHolder);
      return;
    }

    // The swap tx is out. Nothing below may report a failure, and the lock
    // stays on: a throw is logged and the user still sees the tx was sent
    await runAfterBroadcast(
      [
        {
          name: 'record',
          run: () => {
            if (selectedOffer?.key === 'moonpay') {
              const txHash = broadcastedTx?.txid;
              saveMoonpayTx(txHash);
              if (txHash) {
                // Save first and don't hold the success screen.
                // registerMoonpayTx retries in the background and never throws
                registerMoonpayTx(txHash);
              }
            } else {
              saveChangellyTx();
            }
          },
        },
        {
          name: 'paymentSent',
          run: () =>
            showPaymentSent({
              onCloseModal,
              title:
                fromWalletSelected?.credentials?.n > 1
                  ? t('Payment Sent')
                  : t('Swap submitted'),
            }),
          fallback: () =>
            dispatch(
              showBottomNotificationModal({
                type: 'success',
                title: t('Payment Sent'),
                message: t(
                  'Transaction sent from bitpay wallet. The swap process may take a few minutes, please wait.',
                ),
                enableBackdropDismiss: true,
                actions: [{text: t('OK'), action: () => {}, primary: true}],
              }),
            ),
        },
        {
          name: 'leave',
          run: async () => {
            await sleep(1200);
            navigation.dispatch(
              CommonActions.reset({
                index: 1,
                routes: [
                  {
                    name: RootStacks.TABS,
                    params: {screen: TabsScreens.HOME},
                  },
                  {
                    name:
                      selectedOffer?.key === 'moonpay'
                        ? ExternalServicesSettingsScreens.MOONPAY_SWAP_SETTINGS
                        : ExternalServicesSettingsScreens.CHANGELLY_SETTINGS,
                  },
                ],
              }),
            );
          },
        },
      ],
      (step, err) => {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logger.error(`Swap sent, but ${step} failed: ${errMsg}`);
      },
    );
  };

  // publishAndSign rejected. Some rejections stop it before anything is signed;
  // any other one may come after the swap tx went out
  const onPublishAndSignError = async (err: any, paymentHolder: number) => {
    // These stop publishAndSign before it publishes or signs anything, so the
    // checkout is as it was before the slide. Anything else (including a
    // device rejecting the signature) keeps the guard on
    const stoppedBeforeSign = [
      'invalid password',
      'password canceled',
      'biometric check failed',
    ].includes(err);
    if (stoppedBeforeSign) {
      // Reset the slide first: the lock comes off only once the slide is
      // back, so a half-finished gesture can't start a new sign
      await sleep(500);
      setResetSwipeButton(true);
      checkoutLock.setSignAttempted(false);
      paymentGate.release(paymentHolder);
      if (isSwapQuoteExpired(paymentExpiresAt)) {
        // The quote ran out while the password or biometric prompt was open
        onPaymentExpired();
      }
    }
    // Otherwise the slide stays locked: the error sheet below leaves the swap
    if (
      !stoppedBeforeSign &&
      fromWalletSelected &&
      isTSSWallet(fromWalletSelected) &&
      tssSheetStateRef.current === 'shown'
    ) {
      // Some TSS failures (e.g. a Solana simulation failure) reject before
      // the TSS callbacks report the error, so the progress sheet is still
      // up. Close it so the error sheet below waits for it, not under it
      setTssProgressModalVisible(false);
    }
    switch (err) {
      case 'invalid password':
        dispatch(showBottomNotificationModal(WrongPasswordError()));
        break;
      case 'password canceled':
        break;
      case 'biometric check failed':
        break;
      case 'user denied transaction':
        // publishAndSign never throws this today; kept in case it starts
        // to. Not known to stop before signing, so the guard stays on.
        // Leave the swap rather than strand the user on a locked screen
        logger.warn('publishAndSign: user denied transaction');
        showError({
          msg: t('Could not send transaction'),
          reason: 'publishAndSign user denied',
          errorMsgLog: err,
          stage: 'broadcast',
          fireAnalytics: true,
        });
        break;
      default:
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        let msg = t('Uh oh, something went wrong. Please try again later');
        const reason = 'publishAndSign Error';
        logger.error(reason + ': ' + errMsg);
        let errorMsgLog: string | undefined;
        if (typeof err === 'string') {
          errorMsgLog = err;
          msg = `${msg}.\n${BWCErrorMessage(err)}`;
        } else if (typeof err?.message === 'string') {
          errorMsgLog = err.message;
          msg = `${msg}.\n${BWCErrorMessage(err)}`;
        }
        showError({
          msg,
          reason,
          errorMsgLog,
          stage: 'broadcast',
          fireAnalytics: true,
        });
    }
  };

  const onCloseModal = async () => {
    hidePaymentSent();
  };

  const onSwipeComplete = async () => {
    if (checkoutLock.isLocked()) {
      // The slide is locked once a sign or approve started; a stale gesture
      return;
    }
    if (
      selectedOffer?.key === 'moonpay' &&
      moonpayPendingApproval &&
      moonpayPendingApproval.checkoutKey === moonpayCheckoutKeyRef.current
    ) {
      setResetSwipeButton(true);
      // The approval is part of the payment: keep the offer through it.
      // Released when the approval is dismissed, fails, or confirms
      askMoonpayApproval(
        moonpayPendingApproval.spenderAddress,
        moonpayPendingApproval.ownerAddress,
        moonpayPendingApproval.actionData,
        moonpayPendingApproval.walletDecimals,
        paymentGate.hold(),
      );
      return;
    }
    if (
      selectedOffer?.key === 'changelly' &&
      isSwapQuoteExpired(paymentExpiresAt)
    ) {
      // The countdown ticks once a second, so it may not have caught up yet
      setResetSwipeButton(true);
      onPaymentExpired();
      return;
    }
    try {
      logger.debug('Swipe completed. Making payment...');
      await makePayment();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logger.error('onSwipeComplete Error: ' + errMsg);
    }
  };

  const saveChangellyTx = () => {
    if (!toWalletSelected || !fromWalletSelected) {
      logger.error(
        'saveChangellyTx: toWalletSelected or fromWalletSelected is undefined',
      );
      return;
    }
    if (!txData || !selectedOffer) {
      logger.error('saveChangellyTx: txData is undefined');
      return;
    }
    const newData: changellyTxData = {
      exchangeTxId: exchangeTxId!,
      date: Date.now(),
      amountTo: amountTo!,
      coinTo: toWalletSelected.currencyAbbreviation.toLowerCase(),
      chainTo: toWalletSelected.chain.toLowerCase(),
      addressTo: txData.addressTo,
      walletIdTo: toWalletSelected.id,
      amountFrom: amountFrom!,
      coinFrom: fromWalletSelected.currencyAbbreviation.toLowerCase(),
      chainFrom: fromWalletSelected.chain.toLowerCase(),
      refundAddress: txData.addressFrom,
      payinAddress: txData.payinAddress,
      payinExtraId: txData.payinExtraId,
      totalExchangeFee: txData.totalExchangeFee!,
      status: txData.status,
      isTSSWallet: isTSSWallet(fromWalletSelected),
    };

    dispatch(
      SwapCryptoActions.successTxChangelly({
        changellyTxData: newData,
      }),
    );

    logger.debug('Saved swap with: ' + JSON.stringify(newData));

    dispatch(
      Analytics.track('Successful Crypto Swap', {
        fromCoin: fromWalletSelected.currencyAbbreviation,
        fromChain: fromWalletSelected.chain || '',
        toCoin: toWalletSelected.currencyAbbreviation,
        toChain: toWalletSelected.chain || '',
        amountFrom: amountFrom,
        exchange: 'changelly',
      }),
    );
  };

  const saveMoonpayTx = (txHash: string | undefined) => {
    if (!toWalletSelected || !fromWalletSelected) {
      logger.error(
        'saveMoonpayTx: toWalletSelected or fromWalletSelected is undefined',
      );
      return;
    }
    if (!txData || !moonpayActionData) {
      logger.error('saveMoonpayTx: txData is undefined');
      return;
    }
    const newData: moonpaySwapTxData = {
      txId: moonpayActionData.txId,
      txHash: txHash ?? '',
      date: Date.now(),
      amountTo: amountTo!,
      coinTo: toWalletSelected.currencyAbbreviation.toLowerCase(),
      chainTo: toWalletSelected.chain.toLowerCase(),
      addressTo: txData.addressTo,
      walletIdTo: toWalletSelected.id,
      walletIdFrom: fromWalletSelected.id,
      // amountFrom comes from a fiat conversion and can carry 18 decimals
      amountFrom: Number(amountFrom!.toFixed(8)),
      coinFrom: fromWalletSelected.currencyAbbreviation.toLowerCase(),
      chainFrom: fromWalletSelected.chain.toLowerCase(),
      refundAddress: txData.addressFrom,
      payinAddress: txData.payinAddress,
      payinExtraId: txData.payinExtraId,
      totalExchangeFee: txData.totalExchangeFee,
      slippage: selectedOffer?.slippage,
      status: MoonpaySwapStatus.submitted,
      isTSSWallet: isTSSWallet(fromWalletSelected),
      env: __DEV__ ? 'dev' : 'prod',
    };

    dispatch(
      SwapCryptoActions.successTxMoonpay({
        moonpaySwapTxData: newData,
      }),
    );

    logger.debug('Saved swap with: ' + JSON.stringify(newData));

    dispatch(
      Analytics.track('Successful Crypto Swap', {
        fromCoin: fromWalletSelected.currencyAbbreviation,
        fromChain: fromWalletSelected.chain || '',
        toCoin: toWalletSelected.currencyAbbreviation,
        toChain: toWalletSelected.chain || '',
        amountFrom: amountFrom,
        exchange: 'moonpay',
      }),
    );
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time init; loads cached swap options or fetches them
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount
  }, []);

  useEffect(() => {
    if (swapCryptoSupportedCoinsFrom) {
      setSelectedWallet(swapCryptoSupportedCoinsFrom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the supported "from" coins list changes
  }, [swapCryptoSupportedCoinsFrom]);

  useEffect(() => {
    swapGetLimits();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-fetches limits only when the selected wallets change
  }, [fromWalletSelected, toWalletSelected]);

  // A pre-selected wallet went to From on its stored balance. Once its refresh
  // is done, put it on To if it turned out empty, as the old blocking refresh
  // would have, unless the user has already moved on
  useEffect(() => {
    const walletId = preselectRecheckWalletIdRef.current;
    if (
      !walletId ||
      (fromBalanceRefreshState?.walletId === walletId &&
        !fromBalanceRefreshState.done)
    ) {
      return;
    }
    preselectRecheckWalletIdRef.current = undefined;
    if (
      !fromWalletSelected ||
      !shouldMovePreselectedWalletToTo({
        armedWalletId: walletId,
        fromWalletId: fromWalletSelected.id,
        freshSatSpendable: fromWalletBalance?.satSpendable,
        freshBalanceConfirmed: isFromBalanceConfirmed(
          fromBalanceRefreshState,
          walletId,
        ),
        hasToWallet: !!toWalletSelected,
        isToSelectionPending:
          !!pendingToWalletSelectionRef.current ||
          applyingToWalletSelectionRef.current,
        hasAmount: amountFrom > 0,
        isSelectorOpen:
          fromWalletSelectorModalVisible ||
          toWalletSelectorModalVisible ||
          amountModalVisible,
      })
    ) {
      return;
    }
    logger.debug(
      'Pre-selected wallet has no spendable balance after refresh: moving it to To',
    );
    const emptyWallet = getStoreWallet(fromWalletSelected);
    // No From wallet now: anything still waiting on it is stale
    fromPickRef.current++;
    setAwaitingFromBalance(false);
    setLoadingPill(undefined);
    setFromWalletSelected(undefined);
    setSwapCryptoSupportedCoinsTo([]);
    setToWallet(emptyWallet);
    setUseDefaultToWallet(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the From refresh finishes; the other values are read at that time
  }, [fromBalanceRefreshState]);

  // The From coin's decimals, for capping MAX at the pair's maximum
  const fromUnitDecimals = (): number | undefined =>
    fromWalletSelected
      ? dispatch(
          GetPrecision(
            fromWalletSelected.currencyAbbreviation,
            fromWalletSelected.chain,
            fromWalletSelected.tokenAddress,
          ),
        )?.unitDecimals
      : undefined;

  // MAX pressed before this pair's limits arrived used the whole balance:
  // once they are here, cap it the way MAX does with the limits in hand
  useEffect(() => {
    if (!useSendMax || !swapLimitsReady || !confirmedAmountFrom) {
      return;
    }
    const cap = getSwapSendMaxCap(
      confirmedAmountFrom,
      swapLimits.maxAmount,
      fromUnitDecimals(),
    );
    if (cap === undefined) {
      return;
    }
    logger.debug(`Capping the MAX amount to the pair's maximum: ${cap}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the limits arrive after MAX was pressed: the amount is corrected once they do
    setUseSendMax(false);
    setSendMaxInfo(undefined);
    handleAmountChange(cap);
    checkAmount(cap);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the limits or the send-max amount change; the handlers are read at that time
  }, [useSendMax, swapLimitsReady, swapLimits.maxAmount, confirmedAmountFrom]);

  // eslint-disable-next-line react-hooks/immutability -- resets the countdown and pending proposal whenever a new offer is selected
  useEffect(() => {
    if (checkoutLock.isLocked()) {
      // The checkout being signed must stay as it is. Offer changes are
      // blocked at the source; this only guards against one slipping through
      return;
    }
    // Any offer change, including to none, makes a running Changelly checkout stale
    const changellyGen = ++changellyCheckoutGenRef.current;
    // A Changelly expiry or a checkout error must not hide the slide for the next offer
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the previous offer's checkout state whenever the offer changes
    setPaymentExpired(false);
    setPaymentExpiresAt(undefined);
    setCheckoutError(undefined);
    if (selectedOffer) {
      setLoadingCreateTx(true);
      // Never keep the previous partner's proposal around for the new offer
      setCtxp(undefined);
      setTxData(undefined);
      setMoonpayActionData(undefined);
      setMoonpayPendingApproval(undefined);
      setExchangeTxId(undefined);
      exchangeTxIdRef.current = undefined;
      logger.debug(`${selectedOffer.key} offer selected. Creating Tx...`);
      switch (selectedOffer.key) {
        case 'changelly':
          createChangellyTransaction(changellyGen);
          return;

        case 'thorswap':
          return;

        case 'moonpay':
          createMoonpayTransaction();
          return;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- creates the tx only when the selected offer changes; createChangellyTransaction is read at that time
  }, [selectedOffer, logger]);

  // Picking the second wallet goes straight to the amount. The wait lets the
  // selector sheet finish closing: iOS drops a sheet that opens during
  // another's close animation
  useEffect(() => {
    if (
      !shouldAutoOpenSwapAmount({
        pendingPick: autoOpenAmountRef.current,
        hasFrom: !!fromWalletSelected,
        hasTo: !!toWalletSelected,
        amount: confirmedAmountFrom || amountFrom,
        useSendMax,
        loading: loadingWalletFromStatus || loadingEnterAmountBtn,
        anotherSheetVisible:
          amountModalVisible ||
          fromWalletSelectorModalVisible ||
          toWalletSelectorModalVisible ||
          bottomNotificationVisible,
      })
    ) {
      // An amount already in place settles the pick: nothing to open later
      if (
        autoOpenAmountRef.current &&
        fromWalletSelected &&
        toWalletSelected &&
        (useSendMax || (confirmedAmountFrom || amountFrom) > 0)
      ) {
        autoOpenAmountRef.current = false;
      }
      return;
    }
    const timer = setTimeout(() => {
      autoOpenAmountRef.current = false;
      showModal('amount');
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- showModal is recreated every render; listing it would reset the 600ms timer on each render
  }, [
    fromWalletSelected,
    toWalletSelected,
    confirmedAmountFrom,
    amountFrom,
    useSendMax,
    loadingWalletFromStatus,
    loadingEnterAmountBtn,
    amountModalVisible,
    fromWalletSelectorModalVisible,
    toWalletSelectorModalVisible,
    bottomNotificationVisible,
  ]);

  useEffect(() => {
    if (!resetSwipeButton) {
      return;
    }
    const timer = setTimeout(() => {
      setResetSwipeButton(false);
    }, 500);

    return () => clearTimeout(timer);
  }, [resetSwipeButton]);

  return (
    <>
      <SwapCryptoContainer>
        <ScrollView ref={scrollViewRef}>
          <SwapCryptoCard style={{marginTop: 8}}>
            <SwapCardHeaderContainer
              noMargin={
                !fromWalletSelected ||
                (!IsVMChain(fromWalletSelected.chain) && !toWalletSelected)
              }>
              <SwapCardHeaderTitle>{t('From')}</SwapCardHeaderTitle>
              {fromWalletSelected && IsVMChain(fromWalletSelected.chain) ? (
                <SwapCardAccountChainsContainer>
                  {loadingWalletFromStatus ? (
                    <SelectedOptionCol>
                      <ExternalServicesLoadingWalletSkeleton />
                    </SelectedOptionCol>
                  ) : (
                    <>
                      <Blockie
                        size={12}
                        seed={fromWalletSelected.receiveAddress}
                      />
                      <SwapCardAccountText
                        ellipsizeMode="tail"
                        numberOfLines={1}
                        style={{flexShrink: 1, marginLeft: 6}}>
                        {getEVMAccountName(fromWalletSelected, keys)
                          ? getEVMAccountName(fromWalletSelected, keys)
                          : `${
                              IsSVMChain(fromWalletSelected.chain)
                                ? t('Solana Account')
                                : t('EVM Account')
                            }${
                              Number(fromWalletSelected.credentials.account) ===
                              0
                                ? ''
                                : ` (${fromWalletSelected.credentials.account})`
                            }`}
                      </SwapCardAccountText>
                    </>
                  )}
                </SwapCardAccountChainsContainer>
              ) : null}
            </SwapCardHeaderContainer>
            <SwapCardAmountAndWalletContainer>
              <WalletSelector
                testID="swap-crypto-from-wallet-selector"
                accessibilityLabel={t('Select wallet to swap from')}
                style={
                  !fromWalletSelected && !loadingWalletFromStatus
                    ? {backgroundColor: Action}
                    : {}
                }
                isBigScreen={WIDTH > 500}
                disabled={swapCryptoSupportedCoinsFrom?.length === 0}
                key={
                  swapCryptoSupportedCoinsFrom?.length === 0
                    ? 'swapFromEnabled'
                    : 'swapFromDisabled'
                }
                onPress={() => {
                  showModal('fromWalletSelector');
                }}>
                <WalletSelectorLeft
                  style={fromWalletSelected ? {maxWidth: '85%'} : {}}>
                  {loadingWalletFromStatus ? (
                    <SelectedOptionCol>
                      <ExternalServicesLoadingWalletSkeleton />
                    </SelectedOptionCol>
                  ) : (
                    <>
                      {fromWalletSelected ? (
                        <>
                          <CurrencyImage
                            img={fromWalletSelected.img}
                            badgeUri={getBadgeImg(
                              getCurrencyAbbreviation(
                                fromWalletSelected.currencyAbbreviation,
                                fromWalletSelected.chain,
                              ),
                              fromWalletSelected.chain,
                            )}
                            size={20}
                          />
                          <WalletSelectorName
                            ellipsizeMode="tail"
                            numberOfLines={2}
                            style={{marginRight: 12}}>
                            {fromWalletSelected.walletName
                              ? fromWalletSelected.walletName
                              : fromWalletSelected.currencyName}
                          </WalletSelectorName>
                        </>
                      ) : (
                        <WalletSelectorName
                          ellipsizeMode="tail"
                          numberOfLines={2}
                          style={{fontWeight: '500', color: White}}>
                          {t('Choose Wallet')}
                        </WalletSelectorName>
                      )}
                    </>
                  )}
                </WalletSelectorLeft>
                <WalletSelectorRight>
                  {loadingWalletFromStatus ? null : (
                    <ArrowContainer style={{marginRight: 5, marginLeft: 5}}>
                      <SelectorArrowRight
                        {...{
                          width: 7,
                          height: 11,
                          color: fromWalletSelected
                            ? theme.dark
                              ? Slate
                              : SlateDark
                            : White,
                        }}
                      />
                    </ArrowContainer>
                  )}
                </WalletSelectorRight>
              </WalletSelector>
              {fromWalletSelected ? (
                <>
                  {loadingEnterAmountBtn || awaitingFromBalance ? (
                    <SpinnerContainer style={{height: 40}}>
                      <ActivityIndicator color={ProgressBlue} />
                    </SpinnerContainer>
                  ) : (
                    <>
                      {!loadingWalletFromStatus ? (
                        <AmountClickableContainer
                          testID="swap-crypto-enter-amount-button"
                          accessibilityLabel={t('Enter amount')}
                          disabled={checkoutLocked}
                          onPress={() => {
                            if (!fromWalletSelected || !toWalletSelected) {
                              return;
                            }
                            showModal('amount');
                          }}>
                          {displayInFiat ? (
                            <AmountText
                              numberOfLines={1}
                              ellipsizeMode="tail"
                              textLength={
                                !amountFrom || amountFrom === 0
                                  ? formatFiatAmount(
                                      0,
                                      defaultAltCurrency.isoCode,
                                    )?.length
                                  : formatedAmountFrom?.length
                              }>
                              {!amountFrom || amountFrom === 0
                                ? formatFiatAmount(
                                    0,
                                    defaultAltCurrency.isoCode,
                                  )
                                : formatedAmountFrom}
                            </AmountText>
                          ) : (
                            <>
                              {amountModalVisible && displayAmount ? (
                                <AmountText
                                  numberOfLines={1}
                                  ellipsizeMode="tail"
                                  textLength={displayAmount?.length}>
                                  {displayAmount}
                                </AmountText>
                              ) : (
                                <AmountText
                                  numberOfLines={1}
                                  ellipsizeMode="tail"
                                  textLength={
                                    !amountFrom || amountFrom === 0
                                      ? 4
                                      : amountFrom
                                          .toFixed(6)
                                          .replace(/\.?0+$/, '')?.length
                                  }>
                                  {!amountFrom || amountFrom === 0
                                    ? '0'
                                    : amountFrom
                                        .toFixed(6)
                                        .replace(/\.?0+$/, '')}
                                </AmountText>
                              )}
                            </>
                          )}
                        </AmountClickableContainer>
                      ) : (
                        <View />
                      )}
                    </>
                  )}
                </>
              ) : (
                <View />
              )}
            </SwapCardAmountAndWalletContainer>
            {fromWalletSelected ? (
              <SwapCardBottomRowContainer>
                <>
                  <SelectedOptionCol justifyContent="left">
                    {fromWalletBalance?.cryptoSpendable ? (
                      !loadingWalletFromStatus ? (
                        <>
                          <WalletBalanceContainer>
                            <SwapWalletBalanceSvg />
                          </WalletBalanceContainer>
                          <BalanceContainer>
                            <BottomDataText>
                              {/* TODO: cut the cryptoSpendable to limit the decimals that are displayed */}
                              {fromWalletBalance.cryptoSpendable}{' '}
                              {fromWalletSelected.currencyAbbreviation.toUpperCase()}{' '}
                            </BottomDataText>
                            {fromWalletBalance.cryptoSpendable !==
                            fromWalletBalance.crypto ? (
                              <TouchableOpacity
                                testID="swap-crypto-balance-info-button"
                                accessibilityLabel={t('Wallet balance info')}
                                onPress={() => {
                                  logger.debug('Balance info clicked');
                                  openWalletBalanceModal();
                                }}
                                style={{marginRight: 8}}>
                                <InfoSvg width={20} height={20} />
                              </TouchableOpacity>
                            ) : null}
                          </BalanceContainer>
                        </>
                      ) : (
                        <SwapCryptoBalanceSkeleton />
                      )
                    ) : null}
                  </SelectedOptionCol>
                </>
                <>
                  <SelectedOptionCol justifyContent="right">
                    {fromWalletSelected &&
                    !loadingWalletFromStatus &&
                    toWalletSelected ? (
                      <>
                        {displayInFiat ? (
                          <DataText
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            style={{
                              marginRight: 8,
                            }}>
                            {!amountFrom || amountFrom === 0
                              ? '0.00' +
                                ` ${fromWalletSelected.currencyAbbreviation.toUpperCase()}`
                              : amountFrom.toFixed(6).replace(/\.?0+$/, '') +
                                ` ${fromWalletSelected.currencyAbbreviation.toUpperCase()}`}
                          </DataText>
                        ) : (
                          <DataText
                            style={{
                              marginRight: 8,
                            }}>
                            {!amountFrom || amountFrom === 0
                              ? formatFiatAmount(0, defaultAltCurrency.isoCode)
                              : formatedAmountFrom}
                          </DataText>
                        )}
                      </>
                    ) : null}
                    {fromWalletSelected &&
                    !loadingWalletFromStatus &&
                    toWalletSelected ? (
                      <SwapCurrenciesButton
                        testID="swap-crypto-toggle-fiat-display-button"
                        accessibilityLabel={t('Toggle fiat display')}
                        disabled={checkoutLocked}
                        onPress={() => {
                          setDisplayAmount(undefined);
                          setDisplayInFiat(!displayInFiat);
                        }}>
                        <SwapCryptoFiatSwitcherIcon width={24} height={24} />
                      </SwapCurrenciesButton>
                    ) : null}
                  </SelectedOptionCol>
                </>
              </SwapCardBottomRowContainer>
            ) : null}
          </SwapCryptoCard>

          <ArrowBoxContainer>
            <ArrowBox>
              <ArrowDown fill={theme.dark ? LinkBlue : Action} />
            </ArrowBox>
          </ArrowBoxContainer>

          <SwapCryptoCard style={{marginTop: 0}}>
            <SwapCardHeaderContainer
              noMargin={
                !toWalletSelected ||
                (!IsVMChain(toWalletSelected.chain) && !selectedOffer)
              }>
              <SwapCardHeaderTitle
                style={{
                  opacity: !fromWalletSelected && !useDefaultToWallet ? 0.2 : 1,
                }}>
                {t('To')}
              </SwapCardHeaderTitle>
              {toWalletSelected && IsVMChain(toWalletSelected.chain) ? (
                <SwapCardAccountChainsContainer>
                  <Blockie size={12} seed={toWalletSelected.receiveAddress} />
                  <SwapCardAccountText
                    ellipsizeMode="tail"
                    numberOfLines={1}
                    style={{flexShrink: 1, marginLeft: 6}}>
                    {getEVMAccountName(toWalletSelected, keys)
                      ? getEVMAccountName(toWalletSelected, keys)
                      : `${
                          IsSVMChain(toWalletSelected.chain)
                            ? t('Solana Account')
                            : t('EVM Account')
                        }${
                          Number(toWalletSelected.credentials.account) === 0
                            ? ''
                            : ` (${toWalletSelected.credentials.account})`
                        }`}
                  </SwapCardAccountText>
                </SwapCardAccountChainsContainer>
              ) : null}
            </SwapCardHeaderContainer>
            <SwapCardAmountAndWalletContainer>
              <WalletSelector
                testID="swap-crypto-to-wallet-selector"
                accessibilityLabel={t('Select wallet to swap to')}
                style={
                  !toWalletSelected
                    ? {
                        backgroundColor: Action,
                      }
                    : {}
                }
                disabled={
                  !fromWalletSelected ||
                  swapCryptoSupportedCoinsTo?.length === 0
                }
                isBigScreen={WIDTH > 500}
                key={fromWalletSelected ? 'swapToEnabled' : 'swapToDisabled'}
                onPressIn={preloadSwapToGlobalSelect}
                onPress={() => {
                  if (useDefaultToWallet || !fromWalletSelected) {
                    return;
                  }
                  showModal('toWalletSelector');
                }}>
                <WalletSelectorLeft
                  style={toWalletSelected ? {maxWidth: '85%'} : {}}>
                  {toWalletSelected ? (
                    <>
                      <CurrencyImage
                        img={toWalletSelected.img}
                        badgeUri={getBadgeImg(
                          getCurrencyAbbreviation(
                            toWalletSelected.currencyAbbreviation,
                            toWalletSelected.chain,
                          ),
                          toWalletSelected.chain,
                        )}
                        size={20}
                      />
                      <WalletSelectorName
                        ellipsizeMode="tail"
                        numberOfLines={2}
                        style={{marginRight: 12}}>
                        {toWalletSelected.walletName
                          ? toWalletSelected.walletName
                          : toWalletSelected.currencyName}
                      </WalletSelectorName>
                    </>
                  ) : (
                    <WalletSelectorName
                      ellipsizeMode="tail"
                      numberOfLines={2}
                      style={{fontWeight: '500', color: White}}>
                      {t('Choose Crypto')}
                    </WalletSelectorName>
                  )}
                </WalletSelectorLeft>
                <WalletSelectorRight>
                  {loadingWalletFromStatus ||
                  (selectedWallet &&
                    !getLatestWallet(keys, selectedWallet).balance
                      ?.satSpendable) ? null : (
                    <ArrowContainer style={{marginRight: 5, marginLeft: 5}}>
                      <SelectorArrowRight
                        {...{
                          width: 7,
                          height: 11,
                          color: toWalletSelected
                            ? theme.dark
                              ? Slate
                              : SlateDark
                            : White,
                        }}
                      />
                    </ArrowContainer>
                  )}
                </WalletSelectorRight>
              </WalletSelector>
              {fromWalletSelected ? (
                offersLoading ||
                // Next line is a workaround
                // The `getQuote` received amount from changelly is not exactly the same as the amount after `createFixTransaction`. This prevents an exchange of amounts between when the quote is obtained and when the transaction is successfully created.
                (!!selectedOffer &&
                  ['changelly', 'moonpay'].includes(selectedOffer.key) &&
                  (loadingCreateTx || !txDataShown)) ? (
                  <SpinnerContainer style={{height: 40}}>
                    <ActivityIndicator color={ProgressBlue} />
                  </SpinnerContainer>
                ) : displayInFiat ? (
                  <>
                    {selectedOffer?.amountReceivingFiat ? (
                      <AmountText
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        textLength={selectedOffer.amountReceivingFiat?.length}>
                        {selectedOffer.amountReceivingFiat}
                      </AmountText>
                    ) : (
                      <AmountText
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        textLength={
                          formatFiatAmount(0, defaultAltCurrency.isoCode)
                            ?.length
                        }>
                        {formatFiatAmount(0, defaultAltCurrency.isoCode)}
                      </AmountText>
                    )}
                  </>
                ) : (
                  <>
                    {selectedOffer ? (
                      <AmountClickableContainer onPress={() => {}}>
                        {selectedOffer.amountReceiving ? (
                          <AmountText
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            textLength={
                              formatSwapCryptoAmount(
                                selectedOffer.amountReceiving,
                              ).length
                            }>
                            {formatSwapCryptoAmount(
                              selectedOffer.amountReceiving,
                            )}
                          </AmountText>
                        ) : null}
                      </AmountClickableContainer>
                    ) : (
                      <View>
                        <AmountText
                          numberOfLines={1}
                          ellipsizeMode="tail"
                          textLength={4}>
                          {'0'}
                        </AmountText>
                      </View>
                    )}
                  </>
                )
              ) : (
                <View />
              )}
            </SwapCardAmountAndWalletContainer>
            {toWalletSelected ? (
              <SwapCardBottomRowContainer>
                <>
                  <SelectedOptionCol justifyContent="left">
                    {toWalletSelected?.balance?.cryptoSpendable &&
                    !loadingWalletFromStatus ? (
                      <>
                        <WalletBalanceContainer>
                          <SwapWalletBalanceSvg />
                        </WalletBalanceContainer>
                        <BalanceContainer>
                          <BottomDataText>
                            {/* TODO: cut the cryptoSpendable to limit the decimals that are displayed */}
                            {toWalletSelected.balance.cryptoSpendable}{' '}
                            {toWalletSelected.currencyAbbreviation.toUpperCase()}{' '}
                          </BottomDataText>
                        </BalanceContainer>
                      </>
                    ) : null}
                  </SelectedOptionCol>
                </>
                <>
                  <SelectedOptionCol justifyContent="right">
                    {offersLoading ||
                    // Next line is a workaround
                    (!!selectedOffer &&
                      ['changelly', 'moonpay'].includes(selectedOffer.key) &&
                      (loadingCreateTx || !txDataShown)) ? (
                      <SwapCryptoTxDataSkeleton />
                    ) : (
                      <>
                        {displayInFiat ? (
                          <>
                            {selectedOffer ? (
                              <>
                                {selectedOffer?.amountReceiving ? (
                                  <DataText
                                    numberOfLines={1}
                                    ellipsizeMode="tail">
                                    {formatSwapCryptoAmount(
                                      selectedOffer?.amountReceiving,
                                    ) +
                                      ` ${toWalletSelected.currencyAbbreviation.toUpperCase()}`}
                                  </DataText>
                                ) : null}
                              </>
                            ) : (
                              <DataText numberOfLines={1} ellipsizeMode="tail">
                                {'0.00' +
                                  ` ${toWalletSelected.currencyAbbreviation.toUpperCase()}`}
                              </DataText>
                            )}
                          </>
                        ) : (
                          <>
                            {selectedOffer?.amountReceivingFiat ? (
                              <DataText>
                                {selectedOffer.amountReceivingFiat}
                              </DataText>
                            ) : (
                              <DataText numberOfLines={1} ellipsizeMode="tail">
                                {formatFiatAmount(
                                  0,
                                  defaultAltCurrency.isoCode,
                                )}
                              </DataText>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </SelectedOptionCol>
                </>
              </SwapCardBottomRowContainer>
            ) : null}
            {loading && (
              <SpinnerContainer>
                <ActivityIndicator color={ProgressBlue} />
              </SpinnerContainer>
            )}
          </SwapCryptoCard>

          {fromWalletSelected &&
          toWalletSelected &&
          isTSSWallet(fromWalletSelected) &&
          amountFrom ? (
            <TSSProgressTracker
              status={tssStatus}
              progress={tssProgress}
              createdBy={fromWalletSelected?.walletName || 'You'}
              date={new Date()}
              wallet={fromWalletSelected}
              copayers={tssCopayers}
              onCopayersInitialized={setTssCopayers}
              isModalVisible={showTSSProgressModal}
              onModalVisibilityChange={setTssProgressModalVisible}
              onModalHide={onTssSheetHide}
              context={'swapCrypto'}
            />
          ) : null}

          <OfferContainer>
            {fromWalletSelected &&
            toWalletSelected &&
            amountFrom &&
            confirmedAmountFrom ? (
              <OfferSelectorContainer isSmallScreen={_isSmallScreen}>
                <SwapCryptoOfferSelector
                  amountFrom={confirmedAmountFrom}
                  quoteRequestId={quoteRequestId}
                  coinFrom={fromWalletSelected.currencyAbbreviation}
                  chainFrom={fromWalletSelected.chain}
                  coinTo={toWalletSelected.currencyAbbreviation}
                  chainTo={toWalletSelected.chain}
                  selectedWalletFrom={fromWalletSelected}
                  selectedWalletFromBalance={fromWalletBalance}
                  selectedWalletTo={toWalletSelected}
                  swapCryptoConfig={swapCryptoConfig}
                  // country={country ?? 'US'}
                  preSetPartner={preSetPartner}
                  preLoadPartnersData={swapCryptoExchangesDefault}
                  useSendMax={useSendMax}
                  sendMaxInfo={sendMaxInfo}
                  onSelectOffer={onSelectOffer}
                  locked={checkoutLocked}
                  selectedWalletFromBalanceConfirmed={isFromBalanceConfirmed(
                    fromBalanceRefreshState,
                    fromWalletSelected.id,
                  )}
                  paymentInProgress={paymentInProgress}
                  setOffersLoading={setOffersLoading}
                  // getWarnMsg={getWarnMsg}
                  swapLimits={swapLimits}
                  swapLimitsReady={swapLimitsReady}
                />
                {fromWalletSelected && toWalletSelected ? (
                  <>
                    {/* The swap tx can't be estimated before the allowance
                    exists. Like the other approval flows, its fee row only
                    appears once the approval is done; the approval's own fee
                    is on the approve screen */}
                    {!moonpayApprovalQuote ? (
                      <>
                        <ItemDivisor />
                        <OfferSelectorItemRow>
                          <OfferSelectorContainerLeft>
                            <OfferSelectorText>
                              {t('Network Fee')}
                            </OfferSelectorText>
                          </OfferSelectorContainerLeft>
                          <OfferSelectorContainerRight>
                            {txData && !loadingCreateTx && !offersLoading ? (
                              <OfferSelectorText style={{textAlign: 'right'}}>
                                {displayInFiat && txData.minerFeeFiat ? (
                                  <>{txData.minerFeeFiat}</>
                                ) : (
                                  <>
                                    {dispatch(
                                      FormatAmountStr(
                                        // @ts-ignore
                                        BitpaySupportedCoins[
                                          fromWalletSelected.chain
                                        ]?.feeCurrency,
                                        fromWalletSelected.chain,
                                        undefined,
                                        txData.minerFee,
                                      ),
                                    )}
                                  </>
                                )}
                              </OfferSelectorText>
                            ) : (
                              <SwapCryptoTxDataSkeleton />
                            )}
                          </OfferSelectorContainerRight>
                        </OfferSelectorItemRow>
                      </>
                    ) : null}
                    <ItemDivisor />
                    <OfferSelectorItemRow>
                      <OfferSelectorContainerLeft>
                        <OfferSelectorText>
                          {t('Exchange Fee')}
                        </OfferSelectorText>
                      </OfferSelectorContainerLeft>
                      <OfferSelectorContainerRight>
                        {txDataShown && !loadingCreateTx && !offersLoading ? (
                          <OfferSelectorText style={{textAlign: 'right'}}>
                            {displayInFiat &&
                            txDataShown.totalExchangeFeeFiat ? (
                              <>{txDataShown.totalExchangeFeeFiat}</>
                            ) : (
                              <>
                                {txDataShown.totalExchangeFee === undefined
                                  ? '-'
                                  : `${formatSwapCryptoAmount(
                                      txDataShown.totalExchangeFee,
                                    )} ${(
                                      txDataShown.totalExchangeFeeCoin ??
                                      toWalletSelected.currencyAbbreviation
                                    ).toUpperCase()}`}
                              </>
                            )}
                          </OfferSelectorText>
                        ) : (
                          <SwapCryptoTxDataSkeleton />
                        )}
                      </OfferSelectorContainerRight>
                    </OfferSelectorItemRow>
                    {selectedOffer?.key !== 'moonpay' ? (
                      <>
                        <ItemDivisor />
                        <OfferSelectorItemRow>
                          <OfferSelectorContainerLeft>
                            <OfferSelectorText>
                              {t('Expires')}
                            </OfferSelectorText>
                          </OfferSelectorContainerLeft>
                          <OfferSelectorContainerRight>
                            {txData && !loadingCreateTx && !offersLoading ? (
                              paymentExpiresAt ? (
                                <SwapCryptoCountdown
                                  key={paymentExpiresAt}
                                  expiresAt={paymentExpiresAt}
                                  onExpired={onPaymentExpired}
                                />
                              ) : (
                                // The partner gave no usable expiry
                                <OfferSelectorText style={{textAlign: 'right'}}>
                                  -
                                </OfferSelectorText>
                              )
                            ) : (
                              <SwapCryptoTxDataSkeleton />
                            )}
                          </OfferSelectorContainerRight>
                        </OfferSelectorItemRow>
                      </>
                    ) : null}
                  </>
                ) : null}
              </OfferSelectorContainer>
            ) : null}
          </OfferContainer>

          {selectedOffer?.key === 'changelly' ? (
            <>
              {!termsAccepted && showCheckTermsMsg ? (
                <RowLabel style={{color: Caution, marginLeft: 15}}>
                  {t('Tap the checkbox to accept and continue.')}
                </RowLabel>
              ) : null}
              <SwapCheckBoxContainer>
                <Checkbox
                  testID="swap-crypto-changelly-terms-checkbox"
                  // @ts-ignore
                  accessibilityLabel={t('Accept Changelly terms')}
                  radio={false}
                  onPress={() => {
                    setTermsAccepted(prevTermsAccepted => {
                      const nextTermsAccepted = !prevTermsAccepted;
                      setShowCheckTermsMsg(!nextTermsAccepted);
                      return nextTermsAccepted;
                    });
                  }}
                  checked={termsAccepted}
                />
                <CheckBoxTextContainer>
                  <SwapCheckboxText>
                    {t(
                      'I acknowledge completion of my transaction may be subject to AML/KYC verification by Changelly. Review Changelly policies ',
                    )}
                    <PoliciesText
                      testID="swap-crypto-changelly-policies-link"
                      accessibilityLabel={t('View Changelly policies')}
                      onPress={() => setChangellyPoliciesModalVisible(true)}>
                      {t('here')}
                    </PoliciesText>
                    .
                  </SwapCheckboxText>
                </CheckBoxTextContainer>
              </SwapCheckBoxContainer>
            </>
          ) : null}
        </ScrollView>

        {(paymentExpired || checkoutError) && !checkoutLocked ? (
          // Never while a sign or approval is under way or after one: a tx may
          // be out
          <SwapRecoveryContainer testID="swap-crypto-recovery">
            <H5>{paymentExpired ? t('Quote expired') : t('Error')}</H5>
            <Paragraph style={{marginTop: 8, marginBottom: 16}}>
              {paymentExpired
                ? t('This quote expired. Get a new quote to continue.')
                : checkoutError?.msg}
            </Paragraph>
            {!paymentExpired && checkoutError?.action === 'editAmount' ? (
              // The same amount would fail again: send the user to the editor
              <Button
                testID="swap-crypto-recovery-button"
                buttonStyle={'primary'}
                onPress={() => showModal('amount')}>
                {t('Enter amount')}
              </Button>
            ) : (
              <Button
                testID="swap-crypto-recovery-button"
                buttonStyle={'primary'}
                onPress={() =>
                  retrySwapQuote(recoveryPanelReplacedRef.current)
                }>
                {paymentExpired ? t('Get new quote') : t('Try again')}
              </Button>
            )}
          </SwapRecoveryContainer>
        ) : (
          <>
            {!canContinue ? (
              <TouchableOpacity
                testID="swap-crypto-slide-to-swap-button"
                accessibilityLabel={swipeTitle}
                onPress={() => {
                  scrollViewRef?.current?.scrollToEnd({animated: true});
                  setShowCheckTermsMsg(true);
                }}>
                <SwipeButton
                  title={swipeTitle}
                  disabled={true}
                  onSwipeComplete={() => {}}
                />
              </TouchableOpacity>
            ) : (
              <SwipeButton
                title={swipeTitle}
                // Locked from the first sign on: the slide resets itself after
                // a swipe, and a second one must never sign again
                disabled={checkoutLocked}
                // eslint-disable-next-line react-hooks/immutability -- the slide can start a MoonPay checkout after an approval, which updates the offer in place like the offer-change path
                onSwipeComplete={onSwipeComplete}
                forceReset={resetSwipeButton}
              />
            )}
          </>
        )}

        <ChangellyPoliciesModal
          isVisible={changellyPoliciesModalVisible}
          onDismiss={() => {
            setChangellyPoliciesModalVisible(false);
          }}
        />
      </SwapCryptoContainer>

      {uiFormattedWallet ? (
        <BalanceDetailsModal
          isVisible={balanceDetailsModalVisible}
          closeModal={() => setBalanceDetailsModalVisible(false)}
          wallet={uiFormattedWallet}
        />
      ) : null}

      <FromWalletSelectorModal
        route={route}
        navigation={navigation as any}
        isVisible={fromWalletSelectorModalVisible}
        customSupportedCurrencies={
          useDefaultToWallet && toWalletSelected
            ? swapCryptoSupportedCoinsFrom?.filter(
                coin =>
                  coin.symbol !==
                  getExternalServiceSymbol(
                    toWalletSelected.currencyAbbreviation,
                    toWalletSelected.chain,
                  ),
              )
            : swapCryptoSupportedCoinsFrom
        }
        livenetOnly={true}
        modalContext={'swapFrom'}
        modalTitle={t('Crypto to Swap')}
        onDismiss={(fromWallet: Wallet) => {
          hideModal('fromWalletSelector');
          if (fromWallet?.currencyAbbreviation) {
            if (
              !isSameWalletPick(
                fromWallet,
                latestSelectionRef.current.fromWalletSelected,
              )
            ) {
              autoOpenAmountRef.current = true;
            }
            // The user's own pick, even of the pre-selected wallet, is not
            // moved to To by that wallet's refresh
            preselectRecheckWalletIdRef.current = nextPreselectRecheck({
              type: 'userPickedFrom',
            });
            setFromWallet(fromWallet);
          }
        }}
      />

      <SheetModal
        modalLibrary="bottom-sheet"
        isVisible={toWalletSelectorModalVisible}
        onBackdropPress={() => onDismiss()}
        onModalHide={handleToWalletSelectorModalHide}
        fullscreen>
        <GlobalSelectContainer>
          <GlobalSelect
            route={route}
            navigation={navigation as any}
            modalContext={'swapTo'}
            livenetOnly={true}
            useAsModal={true}
            modalTitle={t('Swap To')}
            customToSelectCurrencies={swapCryptoSupportedCoinsTo}
            preloadedCustomToSelectCurrenciesList={
              swapToGlobalSelectCacheRef.current
            }
            globalSelectOnDismiss={onDismiss}
          />
        </GlobalSelectContainer>
      </SheetModal>

      <BottomAmountModal
        onModalHide={onAmountSheetHide}
        amountEnteredIsFiat={displayInFiat}
        isVisible={amountModalVisible}
        modalTitle={t('Swap Amount')}
        context={'swapCrypto'}
        limitsOpts={{
          // Exact units from the satoshi balance: the display string is
          // rounded, which would turn away the last digits of a full balance
          // The store copy: the background refresh lands there, never on
          // fromWalletSelected
          maxWalletAmount:
            (fromWalletSelected &&
              fromWalletBalance?.satSpendable != null &&
              dispatch(
                SatToUnitString(
                  fromWalletBalance.satSpendable,
                  fromWalletSelected.currencyAbbreviation,
                  fromWalletSelected.chain,
                  fromWalletSelected.tokenAddress,
                ),
              )) ||
            // @ts-ignore
            fromWalletBalance?.cryptoSpendable?.replaceAll(',', ''),
          maxWalletAmountPending: fromBalancePending,
          maxWalletAmountConfirmed: isFromBalanceConfirmed(
            fromBalanceRefreshState,
            fromWalletSelected?.id,
          ),
          limits: swapLimits,
        }}
        cryptoCurrencyAbbreviation={fromWalletSelected?.currencyAbbreviation.toUpperCase()}
        tokenAddress={fromWalletSelected?.tokenAddress}
        chain={fromWalletSelected?.chain}
        initialAmount={amountFrom}
        onAmountChange={handleAmountChange}
        onBackdropPress={handleOnBackdropPress}
        pillsOpts={{
          selectedValue: selectedPillValue,
          loadingPillValue: loadingPill,
          onPillPress: async pillValue => {
            // Every pill and every keypad press (BottomAmount reports keys as
            // a pill of undefined) is a new amount action: a pill still
            // waiting must not replace it, and its spinner stops here
            amountActionRef.current++;
            setLoadingPill(undefined);

            // MAX, and 50%/75% while the From refresh runs (the sheet then
            // leaves them to this handler), wait for the refreshed balance.
            // They change nothing until their amount is known: closing the
            // sheet meanwhile keeps the amount, offer and pill from before
            const percentPill = pillValue === '50' || pillValue === '75';
            if (percentPill && fromBalancePending) {
              if (!fromWalletSelected) {
                return;
              }
              const started = getAmountActionStamp();
              const isStillCurrent = () =>
                isMountedRef.current &&
                isAmountActionCurrent(started, getAmountActionStamp());
              setLoadingPill(pillValue);
              let freshWallet: Wallet;
              try {
                freshWallet = await getFreshFromWallet(fromWalletSelected);
              } finally {
                if (isStillCurrent()) {
                  setLoadingPill(undefined);
                }
              }
              if (!isStillCurrent()) {
                return;
              }
              const refresh = fromBalanceRefreshRef.current;
              const amount = getPercentPillAmount(
                getSheetWalletLimit({
                  maxWalletAmount: freshWallet.balance?.cryptoSpendable,
                  pending: false,
                  confirmed:
                    refresh?.walletId === freshWallet.id &&
                    refresh.done &&
                    refresh.fromServer,
                }),
                swapLimits?.maxAmount,
                pillValue === '50' ? 0.5 : 0.75,
              );
              setUseSendMax(false);
              setSendMaxInfo(undefined);
              setSelectedPillValue(pillValue);
              handleAmountChange(Number(amount), undefined, true);
              return;
            }

            if (pillValue !== 'max') {
              // Clean previous state related to amount when a pill is pressed
              setUseSendMax(false);
              setSendMaxInfo(undefined);
              setConfirmedAmountFrom(undefined);
              setSelectedOffer(undefined);
              setCtxp(undefined);
              setTxData(undefined);
              setSelectedPillValue(pillValue);
              return;
            }

            if (fromWalletSelected) {
              let newAmount: number | undefined;
              let maxSendInfo: SendMaxInfo | undefined;

              // MAX is the fresh balance: wait for a refresh still running
              // rather than take the stored one. The spinner stays on until
              // the amount is known, so a second press can't start a second
              // calculation. After each wait, give up if the user has since
              // pressed a pill or key, closed the sheet, picked another From
              // wallet or left the screen
              const started = getAmountActionStamp();
              const isStillCurrent = () =>
                isMountedRef.current &&
                isAmountActionCurrent(started, getAmountActionStamp());
              setLoadingPill('max');
              try {
                const maxWallet = await getFreshFromWallet(fromWalletSelected);
                if (!isStillCurrent()) {
                  return;
                }

                if (
                  IsERCToken(
                    fromWalletSelected.currencyAbbreviation,
                    fromWalletSelected.chain,
                  )
                ) {
                  newAmount = Number(
                    // @ts-ignore
                    maxWallet.balance.cryptoSpendable.replaceAll(',', ''),
                  );
                } else {
                  let data: SendMaxInfo | undefined;
                  try {
                    data = await getSendMaxData();
                  } catch (err) {
                    if (!isStillCurrent()) {
                      return;
                    }
                    // Unhandled, this left the pill selected and the amount empty
                    logger.error(
                      `Swap MAX: getSendMaxData failed: ${
                        err instanceof Error ? err.message : JSON.stringify(err)
                      }`,
                    );
                    // Nothing was changed: the amount from before stays
                    hideModal('amount');
                    showError({
                      msg: t(
                        'Could not calculate the maximum amount. Please enter an amount.',
                      ),
                    });
                    return;
                  }
                  if (!isStillCurrent()) {
                    return;
                  }
                  maxSendInfo = data;
                  if (data?.amount) {
                    newAmount = dispatch(
                      SatToUnit(
                        data.amount,
                        fromWalletSelected.currencyAbbreviation,
                        fromWalletSelected.chain,
                        fromWalletSelected.tokenAddress,
                      ),
                    );
                  }
                }
              } finally {
                // A newer action or pick has already stopped it, and may own
                // a spinner of its own
                if (isStillCurrent()) {
                  setLoadingPill(undefined);
                }
              }

              // More than the pair's maximum is no longer the whole balance:
              // swap the maximum instead, as an amount the user entered
              const cap = newAmount
                ? getSwapSendMaxCap(
                    newAmount,
                    swapLimits.maxAmount,
                    fromUnitDecimals(),
                  )
                : undefined;
              // Capped, MAX is not a send-max: no fee taken from it and no
              // send-max warning
              const capped = cap !== undefined;
              if (capped) {
                newAmount = cap;
              }
              if (newAmount) {
                // Set only now: set before the wait, the send-max flag outlived
                // a newer amount and would have sent the whole balance
                setUseSendMax(!capped);
                setSendMaxInfo(capped ? undefined : maxSendInfo);
                setSelectedPillValue('max');
                handleAmountChange(newAmount, undefined, true);
              }
            }
          },
        }}
      />
    </>
  );
};

export default SwapCryptoRoot;
