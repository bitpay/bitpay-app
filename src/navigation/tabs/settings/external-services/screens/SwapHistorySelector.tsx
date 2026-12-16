import React, {useEffect, useMemo} from 'react';
import {StyleSheet, View} from 'react-native';
import {useIsFocused, useNavigation, useTheme} from '@react-navigation/native';
import moment from 'moment';
import {useTranslation} from 'react-i18next';
import haptic from '../../../../../components/haptic-feedback/haptic';
import {SettingsComponent, SettingsContainer} from '../../SettingsRoot';
import ChangellyLogo from '../../../../../components/icons/external-services/changelly/changelly-logo';
import ThorswapLogo from '../../../../../components/icons/external-services/thorswap/thorswap-logo';
import MoonpayLogo from '../../../../../components/icons/external-services/moonpay/moonpay-logo';
import {useAppDispatch, useAppSelector} from '../../../../../utils/hooks';
import {
  changellyTxData,
  moonpaySwapTxData,
  thorswapTxData,
} from '../../../../../store/swap-crypto/swap-crypto.models';
import {
  changellyHistoryInfo,
  changellyRefreshTxStatus,
  refreshPendingOrders,
  thorswapHistoryInfo,
  thorswapRefreshTxStatus,
} from '../utils/external-services-status';
import {changellyGetStatusColor} from '../../../../services/swap-crypto/utils/changelly-utils';
import {
  thorswapGetStatusColor,
  thorswapGetStatusDetails,
} from '../../../../services/swap-crypto/utils/thorswap-utils';
import {
  moonpaySwapGetStatusColor,
  moonpaySwapGetStatusDetails,
} from '../../../../services/swap-crypto/utils/moonpay-swap-utils';
import {formatDisplayAmount} from '../../../../../store/wallet/effects/amount/amount';
import {TRANSACTION_ICON_SIZE} from '../../../../../constants/TransactionIcons';
import {LightBlack, Slate10} from '../../../../../styles/colors';
import {
  NoPrMsg,
  PrTitle,
  PrRow,
  PrRowLeft,
  PrRowRight,
  PrTxtCryptoAmount,
  PrTxtDate,
  PrTxtFiatAmount,
  PrTxtStatus,
} from '../styled/ExternalServicesSettings';
import {ExternalServiceContainer} from '../styled/ExternalServicesDetails';

const styles = StyleSheet.create({
  providerIcon: {
    width: TRANSACTION_ICON_SIZE,
    height: TRANSACTION_ICON_SIZE,
    borderRadius: TRANSACTION_ICON_SIZE / 2,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rowLeft: {
    flex: 1,
    marginRight: 10,
  },
});

type SwapHistoryItem =
  | {exchange: 'changelly'; id: string; date: number; swapTx: changellyTxData}
  | {exchange: 'thorswap'; id: string; date: number; swapTx: thorswapTxData}
  | {exchange: 'moonpay'; id: string; date: number; swapTx: moonpaySwapTxData};

const ProviderIcon = ({exchange}: {exchange: SwapHistoryItem['exchange']}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.providerIcon,
        {backgroundColor: theme.dark ? LightBlack : Slate10},
      ]}>
      {exchange === 'changelly' ? (
        <ChangellyLogo iconOnly={true} width={26} height={20} />
      ) : exchange === 'thorswap' ? (
        <ThorswapLogo iconOnly={true} widthIcon={24} heightIcon={24} />
      ) : (
        <MoonpayLogo iconOnly={true} widthIcon={26} heightIcon={25} />
      )}
    </View>
  );
};

// Every swap, from every exchange, in one list sorted by date. Each row shows
// the exchange icon and opens that exchange's details screen.
const SwapHistorySelector = () => {
  const {t} = useTranslation();
  const navigation = useNavigation();
  const dispatch = useAppDispatch();
  const isFocused = useIsFocused();
  const changellyHistory = useAppSelector(
    ({SWAP_CRYPTO}) => SWAP_CRYPTO.changelly,
  );
  const thorswapHistory = useAppSelector(
    ({SWAP_CRYPTO}) => SWAP_CRYPTO.thorswap,
  );
  const moonpayHistory = useAppSelector(({SWAP_CRYPTO}) => SWAP_CRYPTO.moonpay);

  const swapItems = useMemo<SwapHistoryItem[]>(
    () =>
      [
        ...Object.values(changellyHistory || {}).map(
          (swapTx: changellyTxData): SwapHistoryItem => ({
            exchange: 'changelly',
            id: `changelly-${swapTx.exchangeTxId}`,
            date: swapTx.date,
            swapTx,
          }),
        ),
        ...Object.values(thorswapHistory || {}).map(
          (swapTx: thorswapTxData): SwapHistoryItem => ({
            exchange: 'thorswap',
            id: `thorswap-${swapTx.orderId}`,
            date: swapTx.date,
            swapTx,
          }),
        ),
        ...Object.values(moonpayHistory || {}).map(
          (swapTx: moonpaySwapTxData): SwapHistoryItem => ({
            exchange: 'moonpay',
            id: `moonpay-${swapTx.txId}`,
            date: swapTx.date,
            swapTx,
          }),
        ),
      ].sort((a, b) => b.date - a.date),
    [changellyHistory, thorswapHistory, moonpayHistory],
  );

  useEffect(() => {
    if (!isFocused) {
      return;
    }
    let cancelled = false;
    // Same refresh as the Changelly and THORSwap history screens. MoonPay
    // swaps refresh their status on their details screen.
    refreshPendingOrders({
      history: 'changelly',
      orders: Object.values(changellyHistory || {}) as changellyTxData[],
      getInfo: changellyHistoryInfo,
      refresh: swapTx => dispatch(changellyRefreshTxStatus(swapTx)),
      shouldStop: () => cancelled,
    });
    refreshPendingOrders({
      history: 'thorswap',
      orders: Object.values(thorswapHistory || {}) as thorswapTxData[],
      getInfo: thorswapHistoryInfo,
      refresh: swapTx => dispatch(thorswapRefreshTxStatus(swapTx)),
      shouldStop: () => cancelled,
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refreshes the pending swaps each time the screen gains focus, and stops when it loses it
  }, [isFocused]);

  const openDetails = (item: SwapHistoryItem) => {
    haptic('impactLight');
    switch (item.exchange) {
      case 'changelly':
        navigation.navigate('ChangellyDetails', {swapTx: item.swapTx});
        break;
      case 'thorswap':
        navigation.navigate('ThorswapDetails', {swapTx: item.swapTx});
        break;
      case 'moonpay':
        navigation.navigate('MoonpaySwapDetails', {swapTx: item.swapTx});
        break;
    }
  };

  const getStatus = (
    item: SwapHistoryItem,
  ): {title: string; color: string} | undefined => {
    if (!item.swapTx.status) {
      return undefined;
    }
    switch (item.exchange) {
      case 'changelly':
        return {
          title: item.swapTx.status,
          color: changellyGetStatusColor(item.swapTx.status),
        };
      case 'thorswap':
        return {
          title:
            thorswapGetStatusDetails(item.swapTx.status)?.statusTitle ??
            t('Processing transaction'),
          color: thorswapGetStatusColor(item.swapTx.status),
        };
      case 'moonpay':
        return {
          title:
            moonpaySwapGetStatusDetails(item.swapTx.status)?.statusTitle ??
            t('Processing transaction'),
          color: moonpaySwapGetStatusColor(item.swapTx.status),
        };
    }
  };

  // MoonPay amounts can carry many decimals, so they are formatted like the
  // MoonPay history screen does. The rest are shown as stored.
  const formatAmount = (item: SwapHistoryItem, amount: number) =>
    item.exchange === 'moonpay' ? formatDisplayAmount(amount) : amount;

  return (
    <SettingsContainer>
      <SettingsComponent style={{paddingBottom: 500}}>
        <ExternalServiceContainer style={{paddingBottom: 50}}>
          {!!swapItems.length && <PrTitle>{t('Transactions')}</PrTitle>}
          {swapItems.map(item => {
            const status = getStatus(item);
            return (
              <PrRow key={item.id} onPress={() => openDetails(item)}>
                <ProviderIcon exchange={item.exchange} />
                <PrRowLeft style={styles.rowLeft}>
                  <PrTxtFiatAmount>
                    {formatAmount(item, item.swapTx.amountFrom)}{' '}
                    {item.swapTx.coinFrom.toUpperCase()}
                  </PrTxtFiatAmount>
                  {!!status && (
                    <PrTxtStatus
                      style={{
                        color: status.color,
                        textTransform: 'capitalize',
                      }}>
                      {status.title}
                    </PrTxtStatus>
                  )}
                </PrRowLeft>
                <PrRowRight>
                  <PrTxtCryptoAmount>
                    {formatAmount(item, item.swapTx.amountTo)}{' '}
                    {item.swapTx.coinTo.toUpperCase()}
                  </PrTxtCryptoAmount>
                  <PrTxtDate>{moment(item.date).fromNow()}</PrTxtDate>
                </PrRowRight>
              </PrRow>
            );
          })}
          {!swapItems.length && (
            <NoPrMsg>{t('There are currently no swap transactions')}</NoPrMsg>
          )}
        </ExternalServiceContainer>
      </SettingsComponent>
    </SettingsContainer>
  );
};

export default SwapHistorySelector;
