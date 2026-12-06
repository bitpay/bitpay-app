import React, {memo, useEffect, useMemo, useRef, useState} from 'react';
import {useTheme} from '../../../../contexts';
import {Caution, Slate, SlateDark, White} from '../../../../styles/colors';
import {useTranslation} from 'react-i18next';
import {StyleSheet, Text, View, ViewProps} from 'react-native';
import SelectorArrowRight from '../../../../../assets/img/selector-arrow-right.svg';
import {cloneDeep} from '../../../../utils/object';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import {BaseText} from '../../../../components/styled/Text';
import {useLogger} from '../../../../utils/hooks/useLogger';
import {
  GetPrecision,
  IsERCToken,
} from '../../../../store/wallet/utils/currency';
import {SendMaxInfo, Wallet} from '../../../../store/wallet/wallet.models';
import {
  SatToUnit,
  ToBaseUnits,
} from '../../../../store/wallet/effects/amount/amount';
import {SwapCryptoConfig} from '../../../../store/external-services/external-services.types';
import {Analytics} from '../../../../store/analytics/analytics.effects';
import {AppActions} from '../../../../store/app';
import SheetModal from '../../../../components/modal/base/sheet/SheetModal';
import {TouchableOpacity} from '../../../../components/base/TouchableOpacity';
import SwapCryptoOfferSelectorModal from './SwapCryptoOfferSelectorModal';
import {getErrorMessage} from '../../utils/external-services-utils';
import {
  calculateSlippageMinAmount,
  isPairSupported,
  SwapCryptoExchangeKey,
  SwapCryptoSupportedExchanges,
} from '../utils/swap-crypto-utils';
import {formatSwapCryptoLimit} from '../utils/swap-crypto-format-utils';
import {SwapCryptoLimits} from '../../../../store/swap-crypto/swap-crypto.models';
import {
  ThorswapGetSwapQuoteData,
  ThorswapGetSwapQuoteRequestData,
  ThorswapProvider,
  ThorswapQuoteRoute,
} from '../../../../store/swap-crypto/models/thorswap.models';
import ChangellyLogo from '../../../../components/icons/external-services/changelly/changelly-logo';
import ThorswapLogo from '../../../../components/icons/external-services/thorswap/thorswap-logo';
import {THORSWAP_DEFAULT_SLIPPAGE} from '../constants/ThorswapConstants';
import {
  PreLoadPartnersData,
  SwapCryptoCoin,
  SwapLimits,
} from '../screens/SwapCryptoRoot';
import {
  ChangellyGetRateData,
  ChangellyGetRateRequestData,
} from '../../../../store/swap-crypto/models/changelly.models';
import {
  changellyGetFixRateForAmount,
  getChangellyFixedCurrencyAbbreviation,
} from '../utils/changelly-utils';
import {formatFiatAmount} from '../../../../utils/helper-methods';
import {toFiat} from '../../../../store/wallet/utils/wallet';
import {
  getEstimatedTimeStrFromRoute,
  getProvidersPathFromRoute,
  getThorswapFixedCoin,
  getThorswapRouteBySpenderKey,
  thorswapEnv,
} from '../utils/thorswap-utils';
import {createWalletAddress} from '../../../../store/wallet/effects/address/address';
import {
  getSwapErrorText,
  getSwapErrorUserMessage,
} from '../utils/swap-error-recovery';
import {isTSSWallet} from '../../../../store/wallet/effects/tss-send/tss-send';
import MoonpayLogo from '../../../../components/icons/external-services/moonpay/moonpay-logo';
import {
  MoonpaySwapQuoteData,
  MoonpaySwapQuoteRequestData,
} from '../../../../store/swap-crypto/models/moonpay-swap.models';
import {
  getEstimatedTimeStrFromSeconds,
  getMoonpaySwapChainId,
  getMoonpaySwapError,
  getMoonpaySwapErrorMessage,
  getMoonpaySwapTokenAddress,
  isMoonpaySwapDepositFlow,
  MOONPAY_SWAP_DEFAULT_SLIPPAGE,
  moonpaySwapEnv,
  moonpaySwapToUnitAmount,
  getMoonpaySwapSourceTokenFee,
} from '../utils/moonpay-swap-utils';

const styles = StyleSheet.create({
  offerSelectorClickableRow: {
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 48,
  },
  offerSelectorContainerLeft: {
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  offerSelectorContainerRight: {
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  offerSelectorText: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 24,
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  offerSelectedLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  warnMsgText: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 24,
    color: Caution,
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  activityIndicatorContainer: {
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  arrowContainer: {
    marginLeft: 10,
  },
});

export const SwapCryptoOfferSelectorContainer: React.FC<ViewProps> = ({
  style,
  ...rest
}) => <View style={style} {...rest} />;

const OfferSelectorClickableRow: React.FC<
  React.ComponentProps<typeof TouchableOpacity>
> = ({style, ...rest}) => (
  <TouchableOpacity
    style={[styles.offerSelectorClickableRow, style]}
    {...rest}
  />
);

export const OfferSelectorContainerLeft: React.FC<ViewProps> = ({
  style,
  ...rest
}) => <View style={[styles.offerSelectorContainerLeft, style]} {...rest} />;

export const OfferSelectorContainerRight: React.FC<ViewProps> = ({
  style,
  ...rest
}) => <View style={[styles.offerSelectorContainerRight, style]} {...rest} />;

export const OfferSelectorText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <BaseText
      ref={ref}
      style={[
        styles.offerSelectorText,
        {color: theme.dark ? White : SlateDark},
        style,
      ]}
      {...rest}
    />
  );
});
OfferSelectorText.displayName = 'OfferSelectorText';

const OfferSelectedLabel = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <BaseText
      ref={ref}
      style={[
        styles.offerSelectedLabel,
        {color: theme.dark ? White : SlateDark},
        style,
      ]}
      {...rest}
    />
  );
});
OfferSelectedLabel.displayName = 'OfferSelectedLabel';

const WarnMsgText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => (
  <BaseText ref={ref} style={[styles.warnMsgText, style]} {...rest} />
));
WarnMsgText.displayName = 'WarnMsgText';

const ArrowContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.arrowContainer, style]} {...rest} />
);

export type SwapCryptoOffer = {
  key: SwapCryptoExchangeKey;
  name: string;
  showOffer: boolean;
  logo: React.JSX.Element;
  expanded: boolean;
  swapClicked: boolean;
  rate: string | undefined;
  rateFiat: string | undefined;
  amountReceiving?: string;
  amountReceivingFiat?: string;
  fee?: number;
  showApprove?: boolean;
  approveConfirming?: boolean;
  amountLimits?: SwapCryptoLimits;
  quoteData?: any; // Changelly | Thorswap | Moonpay
  hasExtraOpts?: boolean;
  selectedSpenderKey?: ThorswapProvider;
  selectedProvidersPath?: string;
  spenderSelectorExpanded?: boolean;
  slippage?: number;
  slippageOpts?: {
    steps: number;
    max: number;
    min: number;
    minLimit: number;
    maxLimit: number;
  };
  estimatedTime?: string;
  estimatedMinAmountReceiving?: string;
  errorMsg?: string;
  outOfLimitMsg?: string;
};

const offersDefault: {
  [key in SwapCryptoExchangeKey]: SwapCryptoOffer;
} = {
  changelly: {
    key: 'changelly',
    name: 'Changelly',
    amountReceiving: undefined,
    showOffer: true,
    logo: <ChangellyLogo iconOnly={true} width={25} height={25} />,
    expanded: false,
    swapClicked: false,
    showApprove: false,
    approveConfirming: false,
    rate: undefined,
    rateFiat: undefined,
    hasExtraOpts: false,
    slippage: undefined,
    estimatedTime: undefined,
    estimatedMinAmountReceiving: undefined,
    errorMsg: undefined,
    outOfLimitMsg: undefined,
  },
  thorswap: {
    key: 'thorswap',
    name: 'THORSwap',
    amountReceiving: undefined,
    showOffer: true,
    logo: <ThorswapLogo iconOnly={true} widthIcon={25} heightIcon={25} />,
    expanded: false,
    swapClicked: false,
    showApprove: false,
    approveConfirming: false,
    rate: undefined,
    rateFiat: undefined,
    hasExtraOpts: true,
    slippage: THORSWAP_DEFAULT_SLIPPAGE,
    slippageOpts: {
      steps: 0.5,
      max: 10,
      min: 0,
      minLimit: 0.5,
      maxLimit: 10,
    },
    estimatedTime: undefined,
    estimatedMinAmountReceiving: undefined,
    errorMsg: undefined,
    outOfLimitMsg: undefined,
  },
  moonpay: {
    key: 'moonpay',
    name: 'MoonPay',
    amountReceiving: undefined,
    showOffer: true,
    logo: <MoonpayLogo iconOnly={true} widthIcon={25} heightIcon={25} />,
    expanded: false,
    swapClicked: false,
    showApprove: false,
    approveConfirming: false,
    rate: undefined,
    rateFiat: undefined,
    hasExtraOpts: false,
    slippage: MOONPAY_SWAP_DEFAULT_SLIPPAGE,
    estimatedTime: undefined,
    estimatedMinAmountReceiving: undefined,
    errorMsg: undefined,
    outOfLimitMsg: undefined,
  },
};

interface SwapCryptoOfferSelectorProps {
  amountFrom: number;
  coinFrom: string;
  chainFrom: string;
  coinTo: string;
  chainTo: string;
  selectedWalletFrom: Wallet;
  selectedWalletTo: Wallet;
  swapCryptoConfig: SwapCryptoConfig | undefined;
  country?: string | undefined;
  preSetPartner?: SwapCryptoExchangeKey | undefined;
  preLoadPartnersData?: PreLoadPartnersData;
  useSendMax?: boolean;
  sendMaxInfo?: SendMaxInfo | undefined;
  onSelectOffer?: (offer: SwapCryptoOffer | undefined) => void;
  setOffersLoading?: (offersLoading: boolean) => void;
  getWarnMsg?: string;
  swapLimits?: SwapLimits;
  // Changes each time the amount is confirmed, even to the same value
  quoteRequestId?: number;
  // A swap tx is being signed (or was) for the selected offer: no re-quote and
  // no other offer may replace it
  locked?: boolean;
}

const SwapCryptoOfferSelector: React.FC<SwapCryptoOfferSelectorProps> = ({
  amountFrom,
  coinFrom,
  chainFrom,
  coinTo,
  chainTo,
  selectedWalletFrom,
  selectedWalletTo,
  swapCryptoConfig,
  country,
  preSetPartner,
  preLoadPartnersData,
  onSelectOffer,
  setOffersLoading,
  getWarnMsg,
  swapLimits,
  quoteRequestId,
  locked,
}) => {
  const {t} = useTranslation();
  const logger = useLogger();
  const dispatch = useAppDispatch();
  const rates = useAppSelector(({RATE}) => RATE.rates);
  const defaultAltCurrency = useAppSelector(({APP}) => APP.defaultAltCurrency);

  // Same rule as SwapCryptoRoot: a MoonPay deposit can't wait on multisig
  // co-signers, so only single-signer and TSS wallets get a MoonPay offer
  const isUnsupportedMoonpayMultisig =
    selectedWalletFrom.credentials?.n > 1 && !isTSSWallet(selectedWalletFrom);

  SwapCryptoSupportedExchanges.forEach((exchange: SwapCryptoExchangeKey) => {
    if (offersDefault[exchange]) {
      let supportedCoins: SwapCryptoCoin[] | undefined;
      if (preLoadPartnersData && preLoadPartnersData[exchange]) {
        supportedCoins = preLoadPartnersData[exchange].supportedCoins;

        offersDefault[exchange].amountLimits =
          preLoadPartnersData[exchange].limits;
      }

      if (
        preSetPartner &&
        SwapCryptoSupportedExchanges.includes(preSetPartner)
      ) {
        offersDefault[exchange].showOffer =
          preSetPartner === exchange
            ? isPairSupported(
                preSetPartner,
                coinFrom,
                chainFrom,
                coinTo,
                chainTo,
                supportedCoins,
                country,
              ) &&
              (!swapCryptoConfig?.[preSetPartner] ||
                !swapCryptoConfig?.[preSetPartner]?.removed)
            : false;
      } else {
        offersDefault[exchange].showOffer =
          isPairSupported(
            exchange,
            coinFrom,
            chainFrom,
            coinTo,
            chainTo,
            supportedCoins,
            country,
          ) &&
          (!swapCryptoConfig?.[exchange] ||
            !swapCryptoConfig?.[exchange]?.removed);
      }
      if (exchange === 'moonpay' && isUnsupportedMoonpayMultisig) {
        // eslint-disable-next-line react-hooks/immutability -- offersDefault is module scope and is recomputed here each render, like the other partners
        offersDefault.moonpay.showOffer = false;
      }
    }
    if (exchange === 'thorswap') {
      // eslint-disable-next-line react-hooks/immutability -- offersDefault is module scope and is recomputed here each render, like the other partners
      offersDefault.thorswap.showApprove = IsERCToken(
        selectedWalletFrom.currencyAbbreviation,
        selectedWalletFrom.chain,
      )
        ? true
        : false;
    }
  });

  const theme = useTheme();
  const initialOffers = useMemo(
    () => cloneDeep(offersDefault),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- these props are a recompute key: offersDefault (module scope) is mutated above during render based on them
    [swapCryptoConfig, country, coinFrom, chainFrom, coinTo, chainTo],
  );
  const [offers, setOffers] = useState(cloneDeep(initialOffers));
  const [, setSwitchingThorswapProvider] = useState(false);
  const [finishedChangelly, setFinishedChangelly] = useState<boolean | null>(
    null,
  );
  const [finishedThorswap, setFinishedThorswap] = useState<boolean | null>(
    null,
  );
  const [finishedMoonpay, setFinishedMoonpay] = useState<boolean | null>(null);
  const [updateView] = useState<number>(0);
  const [offerWarnMsg, setOfferWarnMsg] = useState<string | undefined>(
    getWarnMsg,
  );
  // Spendable from satoshis: cryptoSpendable is a display string rounded to 6
  // decimals, so an exact MAX amount (e.g. 0.004652316) compared against it
  // ("0.004652") read as insufficient funds and no partner was asked to quote
  const maxWalletAmount = useMemo(() => {
    if (!selectedWalletFrom) {
      return undefined;
    }
    const {balance, currencyAbbreviation, chain, tokenAddress} =
      selectedWalletFrom;
    if (balance?.satSpendable) {
      return dispatch(
        SatToUnit(
          balance.satSpendable,
          currencyAbbreviation,
          chain,
          tokenAddress,
        ),
      );
    }
    const spendable = Number(
      // @ts-ignore
      balance?.cryptoSpendable?.replaceAll(',', ''),
    );
    return spendable || undefined;
  }, [selectedWalletFrom, dispatch]);
  const [selectedOffer, setSelectedOffer] = useState<
    SwapCryptoOffer | undefined
  >();
  const [selectedOfferLoading, setSelectedOfferLoading] =
    useState<boolean>(false);
  const [offerSelectorModalVisible, setOfferSelectorModalVisible] =
    useState(false);

  // Get Swap Quotes

  // Each re-quote starts a new round; a reply from an earlier round (old
  // amount or pair) must not overwrite the offers of the current one
  const quoteRoundRef = useRef(0);
  const isStaleQuoteRound = (round: number) => round !== quoteRoundRef.current;

  const getChangellyQuote = async (
    quoteWalletFrom: Wallet,
    quoteWalletTo: Wallet,
    round: number,
  ): Promise<void> => {
    logger.debug('Changelly getting quote');

    if (swapCryptoConfig?.changelly?.disabled) {
      let err = swapCryptoConfig?.changelly?.disabledMessage
        ? swapCryptoConfig?.changelly?.disabledMessage
        : t("Can't get rates at this moment. Please try again later");
      const reason = 'changellyGetQuote Error. Exchange disabled from config.';
      showChangellyError(err, reason);
      return;
    }

    if (
      (offers.changelly.amountLimits?.min &&
        amountFrom < offers.changelly.amountLimits.min) ||
      (offers.changelly.amountLimits?.max &&
        amountFrom > offers.changelly.amountLimits.max)
    ) {
      const {min, max} = offers.changelly.amountLimits;
      const coin = coinFrom.toUpperCase();
      // Drop the previous amount's quote so it can't stay selectable
      offers.changelly.amountReceiving = undefined;
      offers.changelly.amountReceivingFiat = undefined;
      const minStr = formatSwapCryptoLimit(min, 'min');
      const maxStr = formatSwapCryptoLimit(max, 'max');
      // Only one limit may be known: don't render "between X and undefined"
      offers.changelly.outOfLimitMsg =
        min && max
          ? t(
              'There are no Changelly offers available, as the current swap limits for this exchange must be between and',
              {min: minStr, max: maxStr, coin},
            )
          : min && amountFrom < min
          ? t('The minimum amount for this swap is {{min}} {{coin}}.', {
              min: minStr,
              coin,
            })
          : t('The maximum amount for this swap is {{max}} {{coin}}.', {
              max: maxStr,
              coin,
            });
      setFinishedChangelly(true);
      return;
    }

    const reqData: ChangellyGetRateRequestData = {
      amountFrom: amountFrom,
      coinFrom: getChangellyFixedCurrencyAbbreviation(
        quoteWalletFrom.currencyAbbreviation.toLowerCase(),
        quoteWalletFrom.chain,
      ),
      coinTo: getChangellyFixedCurrencyAbbreviation(
        quoteWalletTo.currencyAbbreviation.toLowerCase(),
        quoteWalletTo.chain,
      ),
    };
    try {
      const changellyQuoteData: ChangellyGetRateData =
        await changellyGetFixRateForAmount(quoteWalletFrom, reqData);
      if (isStaleQuoteRound(round)) {
        return;
      }

      if (changellyQuoteData.error) {
        // The partner's own wording goes to the logs, a short message to the user
        logger.error(
          'Changelly getFixRateForAmount Error: ' +
            getSwapErrorText(changellyQuoteData.error),
        );
        const msg = getSwapErrorUserMessage(
          changellyQuoteData.error,
          t('Could not get crypto offer. Please try again later.'),
        );
        showChangellyError(msg, 'changellyGetFixRateForAmount Error');
        return;
      }

      if (changellyQuoteData.result?.length === 0) {
        const msg = t(
          'Changelly has temporarily disabled - pair. If you have further questions please reach out to them.',
          {
            fromWalletSelected: `${quoteWalletFrom.currencyAbbreviation.toUpperCase()}(${quoteWalletFrom.chain.toUpperCase()})`,
            toWalletSelected: `${quoteWalletTo.currencyAbbreviation.toUpperCase()}(${quoteWalletTo.chain.toUpperCase()})`,
          },
        );
        showChangellyError(msg);
        return;
      }

      offers.changelly.outOfLimitMsg = undefined;
      offers.changelly.errorMsg = undefined;
      offers.changelly.quoteData = changellyQuoteData.result[0];
      offers.changelly.amountReceiving = changellyQuoteData.result[0].amountTo;
      offers.changelly.rate = Number(changellyQuoteData.result[0].result) // result == rate
        .toFixed(6)
        .replace(/\.?0+$/, '');

      const precisionTo = dispatch(
        GetPrecision(coinTo, chainTo, quoteWalletTo.tokenAddress),
      );
      if (precisionTo) {
        offers.changelly.rateFiat = formatFiatAmount(
          dispatch(
            toFiat(
              Number(changellyQuoteData.result[0].result) *
                precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              quoteWalletTo.currencyAbbreviation,
              quoteWalletTo.chain,
              rates,
              quoteWalletTo.tokenAddress,
            ),
          ),
          defaultAltCurrency.isoCode,
          {
            currencyDisplay:
              defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
          },
        );

        offers.changelly.amountReceivingFiat = formatFiatAmount(
          dispatch(
            toFiat(
              Number(changellyQuoteData.result[0].amountTo) *
                precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              quoteWalletTo.currencyAbbreviation,
              quoteWalletTo.chain,
              rates,
              quoteWalletTo.tokenAddress,
            ),
          ),
          defaultAltCurrency.isoCode,
          {
            currencyDisplay:
              defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
          },
        );
      }

      logger.debug('Changelly getting quote: SUCCESS');
      setFinishedChangelly(true);
    } catch (err) {
      if (isStaleQuoteRound(round)) {
        return;
      }
      logger.error(
        'Changelly getFixRateForAmount Error: ' + JSON.stringify(err),
      );
      const title = t('Changelly Error');
      const msg = t(
        'Changelly is not available at this moment. Please try again later.',
      );
      showChangellyError(msg, title);
    }
  };

  const showChangellyError = (err?: any, reason?: string) => {
    let msg = getErrorMessage(err);
    logger.error('Changelly error: ' + msg + ' | Reason: ' + reason);

    dispatch(
      Analytics.track('Failed Swap Crypto', {
        exchange: 'changelly',
        context: 'SwapCryptoOffers',
        reason: reason || 'unknown',
        amountFrom: amountFrom,
        amountTo: offers.changelly.amountReceiving || '',
        coinFrom: coinFrom?.toLowerCase() || '',
        chainFrom: chainFrom?.toLowerCase() || '',
        coinTo: coinTo?.toLowerCase() || '',
        chainTo: chainTo?.toLowerCase() || '',
      }),
    );

    offers.changelly.errorMsg = msg;
    offers.changelly.amountReceiving = undefined;
    offers.changelly.expanded = false;
    setFinishedChangelly(true);
  };

  const getThorswapQuote = async (
    quoteWalletFrom: Wallet,
    quoteWalletTo: Wallet,
    round: number,
  ): Promise<void> => {
    logger.debug('Thorswap getting quote');

    if (swapCryptoConfig?.thorswap?.disabled) {
      let err = swapCryptoConfig?.thorswap?.disabledMessage
        ? swapCryptoConfig?.thorswap?.disabledMessage
        : t("Can't get rates at this moment. Please try again later");
      const reason = 'thorswapGetQuote Error. Exchange disabled from config.';
      showThorswapError(err, reason);
      return;
    }

    if (
      (offers.thorswap.amountLimits?.min &&
        amountFrom < offers.thorswap.amountLimits?.min) ||
      (offers.thorswap.amountLimits?.max &&
        amountFrom > offers.thorswap.amountLimits?.max)
    ) {
      const {min, max} = offers.thorswap.amountLimits;
      const coin = coinFrom.toUpperCase();
      // Drop the previous amount's quote so it can't stay selectable
      offers.thorswap.amountReceiving = undefined;
      offers.thorswap.amountReceivingFiat = undefined;
      const minStr = formatSwapCryptoLimit(min, 'min');
      const maxStr = formatSwapCryptoLimit(max, 'max');
      // Only one limit may be known: don't render "between X and undefined"
      offers.thorswap.outOfLimitMsg =
        min && max
          ? t(
              'There are no THORSwap offers available, as the current swap limits for this exchange must be between and',
              {min: minStr, max: maxStr, coin},
            )
          : min && amountFrom < min
          ? t('The minimum amount for this swap is {{min}} {{coin}}.', {
              min: minStr,
              coin,
            })
          : t('The maximum amount for this swap is {{max}} {{coin}}.', {
              max: maxStr,
              coin,
            });
      setFinishedThorswap(true);
      return;
    }

    const requestData: ThorswapGetSwapQuoteRequestData = {
      env: thorswapEnv,
      sellAsset: getThorswapFixedCoin(
        quoteWalletFrom.currencyAbbreviation,
        quoteWalletFrom.chain,
        quoteWalletFrom.tokenAddress,
      ),
      buyAsset: getThorswapFixedCoin(
        quoteWalletTo.currencyAbbreviation,
        quoteWalletTo.chain,
        quoteWalletTo.tokenAddress,
      ),
      sellAmount: amountFrom,
    };

    if (swapCryptoConfig?.thorswap?.config) {
      if (swapCryptoConfig.thorswap.config.affiliateAddress) {
        requestData.affiliateAddress =
          swapCryptoConfig.thorswap.config.affiliateAddress;
        if (swapCryptoConfig.thorswap.config.affiliateBasisPoints) {
          requestData.affiliateBasisPoints =
            swapCryptoConfig.thorswap.config.affiliateBasisPoints ?? 100; // 100 = 1%
          requestData.isAffiliateFeeFlat =
            swapCryptoConfig.thorswap.config.isAffiliateFeeFlat !== undefined
              ? swapCryptoConfig.thorswap.config.isAffiliateFeeFlat
              : true;
        }
      }
    }

    try {
      const THORSWAP_TIMEOUT = 20000; // 20 seconds
      const timeoutPromise = new Promise((_resolve, reject) =>
        setTimeout(
          () => reject(new Error(t('THORSwap request timed out'))),
          THORSWAP_TIMEOUT,
        ),
      );
      const requestPromise = quoteWalletFrom.thorswapGetSwapQuote(requestData);
      const _data = await Promise.race([requestPromise, timeoutPromise]);
      if (isStaleQuoteRound(round)) {
        return;
      }
      const thorswapQuoteData: ThorswapGetSwapQuoteData =
        (_data as any)?.body ?? _data;

      // TODO: remove this if(...) when Thorswap team fix the 1inch issue
      // Workaround to prevent an issue from Thorswap in which 1inch v4 is the spender and 1inch v5 is the destination address
      if (
        thorswapQuoteData?.routes &&
        Array.isArray(thorswapQuoteData.routes)
      ) {
        logger.debug('Removing ONEINCH from available Thorswap routes');
        thorswapQuoteData.routes = thorswapQuoteData.routes.filter(
          r => r.providers[0] !== 'ONEINCH',
        );
      }

      if (thorswapQuoteData?.routes && thorswapQuoteData?.routes[0]) {
        let bestRoute: ThorswapQuoteRoute = thorswapQuoteData.routes[0];
        if (
          offers.thorswap.selectedSpenderKey &&
          offers.thorswap.approveConfirming
        ) {
          const confirmingRoute = getThorswapRouteBySpenderKey(
            thorswapQuoteData.routes,
            offers.thorswap.selectedSpenderKey,
          );

          if (!confirmingRoute) {
            logger.debug(
              'Route not present in the new Thorswap quote for the confirming allowance provider',
            );
            return;
          }
          bestRoute = confirmingRoute;
        }

        offers.thorswap.outOfLimitMsg = undefined;
        offers.thorswap.errorMsg = undefined;
        offers.thorswap.selectedSpenderKey = bestRoute.providers[0];
        offers.thorswap.selectedProvidersPath =
          getProvidersPathFromRoute(bestRoute);
        offers.thorswap.quoteData = thorswapQuoteData.routes;

        offers.thorswap.amountReceiving = bestRoute.expectedOutput;

        if (
          bestRoute.fees[chainFrom.toUpperCase()] &&
          bestRoute.fees[chainFrom.toUpperCase()][0]
        ) {
          offers.thorswap.fee = Number(
            bestRoute.fees[chainFrom.toUpperCase()][0].totalFee,
          );
        }

        if (bestRoute.timeEstimates) {
          offers.thorswap.estimatedTime = getEstimatedTimeStrFromRoute(
            bestRoute.timeEstimates,
          );
        }

        if (
          bestRoute.meta?.slippagePercentage &&
          offers.thorswap.slippageOpts
        ) {
          const slippageFromRoute = Number(bestRoute.meta.slippagePercentage);
          if (slippageFromRoute <= 10 && slippageFromRoute >= 0.5) {
            offers.thorswap.slippage = slippageFromRoute;
          } else {
            offers.thorswap.slippage = THORSWAP_DEFAULT_SLIPPAGE;
          }
        }

        if (offers.thorswap.amountReceiving && offers.thorswap.slippage) {
          const newMin = calculateSlippageMinAmount(
            offers.thorswap.amountReceiving,
            offers.thorswap.slippage,
          );
          offers.thorswap.estimatedMinAmountReceiving = newMin
            .toFixed(4)
            .replace(/\.?0+$/, '');
        }

        if (bestRoute.expectedOutput && amountFrom) {
          const newRate = Number(bestRoute.expectedOutput) / amountFrom;
          offers.thorswap.rate = newRate.toFixed(6).replace(/\.?0+$/, '');

          const precisionTo = dispatch(
            GetPrecision(coinTo, chainTo, quoteWalletTo.tokenAddress),
          );
          if (precisionTo) {
            offers.thorswap.rateFiat = formatFiatAmount(
              dispatch(
                toFiat(
                  newRate * precisionTo.unitToSatoshi,
                  defaultAltCurrency.isoCode,
                  quoteWalletTo.currencyAbbreviation,
                  quoteWalletTo.chain,
                  rates,
                  quoteWalletTo.tokenAddress,
                ),
              ),
              defaultAltCurrency.isoCode,
              {
                currencyDisplay:
                  defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
              },
            );
          }
        } else {
          logger.error(
            `Thorswap error: Could not get precision for ${coinFrom}`,
          );
        }

        logger.debug('Thorswap getting quote: SUCCESS');
        setFinishedThorswap(true);
        // }
      } else {
        if (!thorswapQuoteData) {
          logger.error('Thorswap error: No thorswapQuoteData received');
        }
        if (
          thorswapQuoteData.message &&
          typeof thorswapQuoteData.message === 'string'
        ) {
          logger.error('Thorswap error: ' + thorswapQuoteData.message);
        }
        if (
          thorswapQuoteData.error &&
          typeof thorswapQuoteData.error === 'string'
        ) {
          logger.error('Thorswap error: ' + thorswapQuoteData.error);
        }
        if (thorswapQuoteData.errors) {
          logger.error(thorswapQuoteData.errors);
        }
        let err = t("Can't get rates at this moment. Please try again later");
        if (
          thorswapQuoteData.code &&
          thorswapQuoteData.type &&
          thorswapQuoteData.message
        ) {
          // Already logged above. Show a short message instead
          err = getSwapErrorUserMessage(thorswapQuoteData.message, err);
        }
        const reason = 'thorswapGetQuote Error. Necessary data not included.';
        showThorswapError(err, reason);
      }
    } catch (err) {
      if (isStaleQuoteRound(round)) {
        return;
      }
      const reason = 'thorswapGetQuote Error';
      logger.error(reason + ': ' + getSwapErrorText(err));
      showThorswapError(
        getSwapErrorUserMessage(
          err,
          t('Could not get crypto offer. Please try again later.'),
        ),
        reason,
      );
    }
  };

  const showThorswapError = (err?: any, reason?: string) => {
    let msg = t('Could not get crypto offer. Please try again later.');
    if (err) {
      if (typeof err === 'string') {
        msg = err;
      } else {
        if (err.error && err.error.error) {
          msg = err.error.error;
        } else if (err.message) {
          msg = err.message;
        }
      }
    }

    logger.error('Thorswap error: ' + msg);

    dispatch(
      Analytics.track('Failed Swap Crypto', {
        exchange: 'thorswap',
        context: 'SwapCryptoOffers',
        reason: reason || 'unknown',
        amountFrom: amountFrom,
        amountTo: offers.thorswap.amountReceiving || '',
        coinFrom: coinFrom?.toLowerCase() || '',
        chainFrom: chainFrom?.toLowerCase() || '',
        coinTo: coinTo?.toLowerCase() || '',
        chainTo: chainTo?.toLowerCase() || '',
      }),
    );

    offers.thorswap.errorMsg = msg;
    offers.thorswap.amountReceiving = undefined;
    offers.thorswap.expanded = false;
    setSwitchingThorswapProvider(false);
    setFinishedThorswap(true);
  };

  const getMoonpayQuote = async (
    quoteWalletFrom: Wallet,
    quoteWalletTo: Wallet,
    round: number,
  ): Promise<void> => {
    logger.debug('Moonpay Swap getting quote');

    if (swapCryptoConfig?.moonpay?.disabled) {
      let err = swapCryptoConfig?.moonpay?.disabledMessage
        ? swapCryptoConfig?.moonpay?.disabledMessage
        : t("Can't get rates at this moment. Please try again later");
      const reason =
        'moonpaySwapGetQuote Error. Exchange disabled from config.';
      showMoonpayError(err, reason);
      return;
    }

    if (
      (offers.moonpay.amountLimits?.min &&
        amountFrom < offers.moonpay.amountLimits.min) ||
      (offers.moonpay.amountLimits?.max &&
        amountFrom > offers.moonpay.amountLimits.max)
    ) {
      const {min, max} = offers.moonpay.amountLimits;
      const coin = coinFrom.toUpperCase();
      // Deposit routes can have only one of the two limits
      // eslint-disable-next-line react-hooks/immutability -- offers is updated in place, as the Changelly and Thorswap quote paths do
      offers.moonpay.outOfLimitMsg =
        min && max
          ? t(
              'There are no MoonPay offers available, as the current swap limits for this exchange must be between {{min}} {{coin}} and {{max}} {{coin}}',
              {
                min: formatSwapCryptoLimit(min, 'min'),
                max: formatSwapCryptoLimit(max, 'max'),
                coin,
              },
            )
          : min && amountFrom < min
          ? t('The minimum amount for this swap is {{min}} {{coin}}.', {
              min: formatSwapCryptoLimit(min, 'min'),
              coin,
            })
          : t('The maximum amount for this swap is {{max}} {{coin}}.', {
              max: formatSwapCryptoLimit(max, 'max'),
              coin,
            });
      clearMoonpayQuote();
      setFinishedMoonpay(true);
      return;
    }

    const srcChainId = getMoonpaySwapChainId(quoteWalletFrom.chain);
    const dstChainId = getMoonpaySwapChainId(quoteWalletTo.chain);
    const precisionFrom = dispatch(
      GetPrecision(
        quoteWalletFrom.currencyAbbreviation,
        quoteWalletFrom.chain,
        quoteWalletFrom.tokenAddress,
      ),
    );
    if (!srcChainId || !dstChainId || !precisionFrom) {
      const reason = 'moonpaySwapGetQuote Error. Unsupported chain.';
      showMoonpayError(undefined, reason);
      return;
    }

    const getQuote = async () => {
      // getAction always sends refundTo, and swaps.xyz picks a route with a
      // different minimum when it is set, so quote with it too
      const refundTo = (await dispatch<any>(
        createWalletAddress({wallet: quoteWalletFrom, newAddress: false}),
      )) as string;

      const requestData: MoonpaySwapQuoteRequestData = {
        env: moonpaySwapEnv,
        refundTo,
        srcChainId,
        srcToken: getMoonpaySwapTokenAddress(quoteWalletFrom.tokenAddress),
        dstChainId,
        dstToken: getMoonpaySwapTokenAddress(quoteWalletTo.tokenAddress),
        amount: ToBaseUnits(amountFrom, precisionFrom.unitDecimals),
        swapDirection: 'exact-amount-in',
        slippage:
          (offers.moonpay.slippage ?? MOONPAY_SWAP_DEFAULT_SLIPPAGE) * 100, // bps
        returnDepositAddress: isMoonpaySwapDepositFlow(quoteWalletFrom.chain),
      };
      return quoteWalletFrom.moonpaySwapGetQuote(requestData);
    };

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      // Every offer waits for the slowest exchange, so the address lookup
      // shares the quote's deadline
      const MOONPAY_TIMEOUT = 20000; // 20 seconds
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error(t('MoonPay request timed out'))),
          MOONPAY_TIMEOUT,
        );
      });
      const _data = await Promise.race([getQuote(), timeoutPromise]);
      if (isStaleQuoteRound(round)) {
        return;
      }
      const moonpayQuoteData: MoonpaySwapQuoteData =
        (_data as any)?.body ?? _data;

      if (!moonpayQuoteData?.amountOut?.amount) {
        const reason =
          'moonpaySwapGetQuote Error. Necessary data not included.';
        showMoonpayError(undefined, reason);
        return;
      }

      const amountReceiving = moonpaySwapToUnitAmount(
        moonpayQuoteData.amountOut,
      );
      offers.moonpay.outOfLimitMsg = undefined;
      offers.moonpay.errorMsg = undefined;
      offers.moonpay.quoteData = moonpayQuoteData;
      offers.moonpay.amountReceiving = amountReceiving.toString();
      offers.moonpay.fee = getMoonpaySwapSourceTokenFee(moonpayQuoteData);
      offers.moonpay.estimatedTime = getEstimatedTimeStrFromSeconds(
        moonpayQuoteData.estimatedTxTime,
      );
      offers.moonpay.estimatedMinAmountReceiving = moonpaySwapToUnitAmount(
        moonpayQuoteData.amountOutMin,
      )
        .toFixed(4)
        .replace(/\.?0+$/, '');

      const newRate = amountReceiving / amountFrom;
      offers.moonpay.rate = newRate.toFixed(6).replace(/\.?0+$/, '');

      const precisionTo = dispatch(
        GetPrecision(coinTo, chainTo, quoteWalletTo.tokenAddress),
      );
      if (precisionTo) {
        offers.moonpay.rateFiat = formatFiatAmount(
          dispatch(
            toFiat(
              newRate * precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              quoteWalletTo.currencyAbbreviation,
              quoteWalletTo.chain,
              rates,
              quoteWalletTo.tokenAddress,
            ),
          ),
          defaultAltCurrency.isoCode,
          {
            currencyDisplay:
              defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
          },
        );

        offers.moonpay.amountReceivingFiat = formatFiatAmount(
          dispatch(
            toFiat(
              amountReceiving * precisionTo.unitToSatoshi,
              defaultAltCurrency.isoCode,
              quoteWalletTo.currencyAbbreviation,
              quoteWalletTo.chain,
              rates,
              quoteWalletTo.tokenAddress,
            ),
          ),
          defaultAltCurrency.isoCode,
          {
            currencyDisplay:
              defaultAltCurrency.isoCode === 'USD' ? 'symbol' : 'code',
          },
        );
      }

      logger.debug('Moonpay Swap getting quote: SUCCESS');
      setFinishedMoonpay(true);
    } catch (err) {
      if (isStaleQuoteRound(round)) {
        return;
      }
      // A swap that can't be quoted (amount limits, no route) is a rejection too
      const moonpayError = getMoonpaySwapError(err);
      if (moonpayError) {
        const msg = getMoonpaySwapErrorMessage(moonpayError, coinFrom);
        if (['AMOUNT_TOO_LOW', 'AMOUNT_TOO_HIGH'].includes(moonpayError.code)) {
          offers.moonpay.outOfLimitMsg = msg;
          clearMoonpayQuote();
          setFinishedMoonpay(true);
          return;
        }
        showMoonpayError(
          msg,
          'moonpaySwapGetQuote Error. ' + moonpayError.code,
        );
        return;
      }
      const reason = 'moonpaySwapGetQuote Error';
      logger.error(reason + ': ' + getSwapErrorText(err));
      showMoonpayError(
        getSwapErrorUserMessage(
          err,
          t('Could not get crypto offer. Please try again later.'),
        ),
        reason,
      );
    } finally {
      clearTimeout(timeoutId);
    }
  };

  // A rejected amount must not leave the previous quote behind to be picked
  const clearMoonpayQuote = () => {
    // eslint-disable-next-line react-hooks/immutability -- offers is updated in place, as the Changelly and Thorswap quote paths do
    offers.moonpay.amountReceiving = undefined;
    offers.moonpay.amountReceivingFiat = undefined;
    offers.moonpay.quoteData = undefined;
    offers.moonpay.fee = undefined;
    offers.moonpay.rate = undefined;
    offers.moonpay.rateFiat = undefined;
    offers.moonpay.estimatedMinAmountReceiving = undefined;
    offers.moonpay.expanded = false;
  };

  const showMoonpayError = (err?: any, reason?: string) => {
    let msg = t('Could not get crypto offer. Please try again later.');
    if (err) {
      if (typeof err === 'string') {
        msg = err;
      } else if (err.message) {
        msg = err.message;
      }
    }

    logger.error('Moonpay Swap error: ' + msg + ' | Reason: ' + reason);

    dispatch(
      Analytics.track('Failed Swap Crypto', {
        exchange: 'moonpay',
        context: 'SwapCryptoOffers',
        reason: reason || 'unknown',
        amountFrom: amountFrom,
        amountTo: offers.moonpay.amountReceiving || '',
        coinFrom: coinFrom?.toLowerCase() || '',
        chainFrom: chainFrom?.toLowerCase() || '',
        coinTo: coinTo?.toLowerCase() || '',
        chainTo: chainTo?.toLowerCase() || '',
      }),
    );

    // eslint-disable-next-line react-hooks/immutability -- offers is updated in place, as the Changelly and Thorswap error paths do
    offers.moonpay.errorMsg = msg;
    offers.moonpay.amountReceiving = undefined;
    offers.moonpay.expanded = false;
    setFinishedMoonpay(true);
  };

  // No partner can quote this pair or amount. Keep the user on the swap screen
  // with From/To and the amount intact, so they can change them and quote again
  const showError = (title: string, msg: string) => {
    setOfferWarnMsg(msg);
    setSelectedOfferLoading(false);
    setOffersLoading?.(false);
    dispatch(
      AppActions.showBottomNotificationModal({
        title: title ?? t('Error'),
        message: msg,
        type: 'error',
        actions: [
          {
            text: t('OK'),
            action: () => {},
            primary: true,
          },
        ],
        enableBackdropDismiss: true,
      }),
    );
  };

  const init = (
    initWalletFrom: Wallet,
    initWalletTo: Wallet,
    round: number,
  ) => {
    const showedOffersCount = Object.values(cloneDeep(offers)).filter(
      offer => offer.showOffer,
    ).length;
    if (showedOffersCount === 0) {
      const title = t('No offers');
      const msg = t(
        'There are currently no offers that satisfy your request. Please try again later.',
      );

      logger.error(msg);
      showError(title, msg);
    } else {
      // Reset finished states before starting new quotes
      if (offers.changelly.showOffer) {
        setFinishedChangelly(false);
        // eslint-disable-next-line react-hooks/immutability -- offers is updated in place before each partner is re-quoted
        offers.changelly.swapClicked = false;
        getChangellyQuote(initWalletFrom, initWalletTo, round);
      } else {
        setFinishedChangelly(null); // Not participating
      }
      if (offers.thorswap.showOffer) {
        setFinishedThorswap(false);
        offers.thorswap.swapClicked = false;
        getThorswapQuote(initWalletFrom, initWalletTo, round);
      } else {
        setFinishedThorswap(null); // Not participating
      }
      if (offers.moonpay.showOffer) {
        setFinishedMoonpay(false);
        offers.moonpay.swapClicked = false;
        getMoonpayQuote(selectedWalletFrom, selectedWalletTo, round);
      } else {
        setFinishedMoonpay(null); // Not participating
      }
    }
  };

  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  // eslint-disable-next-line react-hooks/immutability -- re-quote effect; offers is updated in place by the quote functions it calls
  useEffect(() => {
    if (locked) {
      // Not a dependency: unlocking (a canceled password prompt) keeps the
      // offer and checkout the user was about to sign
      return;
    }
    const round = ++quoteRoundRef.current;
    if (!amountFrom || amountFrom === 0 || isNaN(amountFrom)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the offers synchronously when the amount is emptied
      setOfferWarnMsg(undefined);
      setSelectedOffer(undefined);
      onSelectOffer?.(undefined);
      setSelectedOfferLoading(false);
      setOffersLoading?.(false);
      setOffers(cloneDeep(initialOffers));
      setFinishedChangelly(null);
      setFinishedThorswap(null);
      setFinishedMoonpay(null);
      return;
    }

    if (
      !(selectedWalletFrom || selectedWalletTo) ||
      !(swapLimits?.minAmount || swapLimits?.maxAmount)
    ) {
      setSelectedOffer(undefined);
      onSelectOffer?.(undefined);
      setSelectedOfferLoading(false);
      setOffersLoading?.(false);
      setOffers(cloneDeep(initialOffers));
      setFinishedChangelly(null);
      setFinishedThorswap(null);
      setFinishedMoonpay(null);
      return;
    }

    if (swapLimits) {
      const coin = coinFrom.toUpperCase();
      // Say why there is no offer: a blank row reads as a quote still loading
      const outOfRangeMsg =
        maxWalletAmount && amountFrom > maxWalletAmount
          ? t('Insufficient funds')
          : swapLimits.minAmount && amountFrom < swapLimits.minAmount
          ? t('The minimum amount for this swap is {{min}} {{coin}}.', {
              min: formatSwapCryptoLimit(swapLimits.minAmount, 'min'),
              coin,
            })
          : swapLimits.maxAmount && amountFrom > swapLimits.maxAmount
          ? t('The maximum amount for this swap is {{max}} {{coin}}.', {
              max: formatSwapCryptoLimit(swapLimits.maxAmount, 'max'),
              coin,
            })
          : undefined;
      if (outOfRangeMsg) {
        setOfferWarnMsg(outOfRangeMsg);
        setSelectedOffer(undefined);
        onSelectOffer?.(undefined);
        setSelectedOfferLoading(false);
        setOffersLoading?.(false);
        setOffers(cloneDeep(initialOffers));
        setFinishedChangelly(null);
        setFinishedThorswap(null);
        setFinishedMoonpay(null);
        return;
      }
    }

    setOfferWarnMsg(undefined);
    setSelectedOffer(undefined);
    onSelectOffer?.(undefined);
    setSelectedOfferLoading(true);
    setOffersLoading?.(true);

    // Clean up the previous timeout if the value changes
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      init(cloneDeep(selectedWalletFrom), cloneDeep(selectedWalletTo), round);
    }, 100);

    // Clean up the timeout on unmount
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-quotes only when wallets, amount, limits or the quote request change; init and callbacks are read at that time
  }, [
    selectedWalletFrom,
    selectedWalletTo,
    amountFrom,
    swapLimits,
    quoteRequestId,
  ]);

  useEffect(() => {
    setOffers(offers);

    if (
      !selectedWalletFrom ||
      !selectedWalletTo ||
      !amountFrom ||
      !(swapLimits?.minAmount || swapLimits?.maxAmount)
    ) {
      return;
    }
    if (
      (swapLimits.minAmount && amountFrom < swapLimits.minAmount) ||
      (swapLimits.maxAmount && amountFrom > swapLimits.maxAmount) ||
      (maxWalletAmount && amountFrom > maxWalletAmount)
    ) {
      return;
    }

    // Check if all participating exchanges have finished
    // finishedChangelly/finishedThorswap/finishedMoonpay: null = not participating, false = loading, true = finished
    const changellyReady =
      finishedChangelly === null || finishedChangelly === true;
    const thorswapReady =
      finishedThorswap === null || finishedThorswap === true;
    const moonpayReady = finishedMoonpay === null || finishedMoonpay === true;
    const allExchangesFinished =
      changellyReady && thorswapReady && moonpayReady;

    // At least one exchange must be participating (not null)
    const hasParticipatingExchange =
      finishedChangelly !== null ||
      finishedThorswap !== null ||
      finishedMoonpay !== null;

    if (!allExchangesFinished || !hasParticipatingExchange) {
      return;
    }

    // All exchanges have finished, evaluate offers
    const offersArray = Object.values(offers);
    const filteredOffers = offersArray.filter(
      offer =>
        offer.showOffer &&
        offer.amountReceiving &&
        offer.amountReceiving !== '0',
    );
    if (filteredOffers.length === 0) {
      setOfferWarnMsg(
        t(
          'There are currently no offers that satisfy your request. Please try again later.',
        ),
      );
      setSelectedOffer(undefined);
      onSelectOffer?.(undefined);
      setSelectedOfferLoading(false);
      setOffersLoading?.(false);
      return;
    }
    const _selectedOffer = [...filteredOffers].reduce((prev, curr) =>
      parseFloat(curr.amountReceiving || '0') >
      parseFloat(prev.amountReceiving || '0')
        ? curr
        : prev,
    );

    const amountReceiving = Number(_selectedOffer.amountReceiving);
    if (amountReceiving !== 0 && !isNaN(amountReceiving)) {
      setSelectedOffer(_selectedOffer);
      onSelectOffer?.(_selectedOffer);
      setOfferWarnMsg(undefined);

      dispatch(
        Analytics.track('Swap - Our Best Offer Loaded', {
          exchange: _selectedOffer?.key || 'unknown',
          fiatAmount: Number(_selectedOffer?.amountReceiving) || '',
          amountFrom: amountFrom,
          amountTo: offers.changelly.amountReceiving || '',
          coinFrom: coinFrom?.toLowerCase() || '',
          chainFrom: chainFrom?.toLowerCase() || '',
          coinTo: coinTo?.toLowerCase() || '',
          chainTo: chainTo?.toLowerCase() || '',
        }),
      );
    } else {
      setSelectedOffer(undefined);
      onSelectOffer?.(undefined);
    }
    setSelectedOfferLoading(false);
    setOffersLoading?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- picks the best offer only when a partner finishes quoting; other values are read at that time
  }, [
    finishedChangelly,
    finishedThorswap,
    finishedMoonpay,
    updateView,
    dispatch,
  ]);

  // Skip the mount run: it ran after the re-quote effect and wiped the warning
  // that effect had just set (the selector mounts once the amount is confirmed)
  const warnMsgPropMountedRef = useRef(false);
  useEffect(() => {
    if (!warnMsgPropMountedRef.current) {
      warnMsgPropMountedRef.current = true;
      return;
    }
    setOfferWarnMsg(getWarnMsg);
  }, [getWarnMsg]);

  useEffect(() => {
    return () => {
      logger.debug('SwapCryptoOfferSelector cleanup on unmount...');
    };
  }, [logger]);

  useEffect(() => {
    return () => {
      // Makes every quote still in flight stale, so none of them reports an
      // error or fires analytics after the selector is gone
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the round counter, not a DOM ref: bumping it on unmount is the point
      quoteRoundRef.current++;
    };
  }, []);

  const onBackdropPress = () => {
    setOfferSelectorModalVisible(false);
  };

  return (
    <SwapCryptoOfferSelectorContainer>
      <>
        {offerWarnMsg ? (
          <WarnMsgText>{offerWarnMsg}</WarnMsgText>
        ) : (
          <OfferSelectorClickableRow
            disabled={locked}
            onPress={() => {
              if (
                locked ||
                amountFrom === 0 ||
                !amountFrom ||
                isNaN(amountFrom) ||
                !selectedWalletFrom ||
                !selectedWalletTo
              ) {
                return;
              }
              if (
                swapLimits &&
                ((swapLimits.minAmount && amountFrom < swapLimits.minAmount) ||
                  (swapLimits.maxAmount && amountFrom > swapLimits.maxAmount) ||
                  (maxWalletAmount && amountFrom > maxWalletAmount))
              ) {
                return;
              }
              setOfferSelectorModalVisible(true);
              dispatch(
                Analytics.track('Swap Crypto Offers', {
                  fromCoin:
                    selectedWalletFrom.currencyAbbreviation?.toLowerCase(),
                  fromChain: selectedWalletFrom.chain?.toLowerCase(),
                  toCoin: selectedWalletTo.currencyAbbreviation?.toLowerCase(),
                  toChain: selectedWalletTo.chain?.toLowerCase(),
                  amountFrom: amountFrom,
                }),
              );
            }}>
            <OfferSelectorContainerLeft>
              <OfferSelectorText>{t('Partner')}</OfferSelectorText>
            </OfferSelectorContainerLeft>
            <OfferSelectorContainerRight>
              <View style={{marginRight: 5}}>
                {selectedOffer?.logo ? selectedOffer.logo : null}
              </View>
              <OfferSelectedLabel>{selectedOffer?.name}</OfferSelectedLabel>
              <ArrowContainer>
                <SelectorArrowRight
                  {...{
                    width: 14,
                    height: 14,
                    color: selectedWalletFrom
                      ? theme.dark
                        ? Slate
                        : SlateDark
                      : White,
                  }}
                />
              </ArrowContainer>
            </OfferSelectorContainerRight>
          </OfferSelectorClickableRow>
        )}
      </>

      <SheetModal
        modalLibrary="bottom-sheet"
        isVisible={offerSelectorModalVisible}
        onBackdropPress={onBackdropPress}
        fullscreen>
        <SwapCryptoOfferSelectorModal
          modalTitle={t('Partners')}
          offers={offers}
          selectedWalletFrom={selectedWalletFrom}
          selectedWalletTo={selectedWalletTo}
          amountFrom={amountFrom}
          showOffersLoading={selectedOfferLoading}
          selectedOffer={selectedOffer}
          country={country}
          preSetPartner={preSetPartner}
          offerSelectorOnDismiss={dismissedOffer => {
            if (dismissedOffer) {
              setSelectedOffer(dismissedOffer);
              onSelectOffer?.(dismissedOffer);
            }
            setOfferSelectorModalVisible(false);
          }}
        />
      </SheetModal>
    </SwapCryptoOfferSelectorContainer>
  );
};

export default memo(SwapCryptoOfferSelector);
