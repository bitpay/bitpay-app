import React, {memo, ReactElement} from 'react';
import {useTranslation} from 'react-i18next';
import {
  Column,
  CurrencyImageContainer,
  CurrencyColumn,
  Row,
  ActiveOpacity,
  RowContainer,
  BadgeContainer,
} from '../styled/Containers';
import {Badge, H5, ListItemSubText} from '../styled/Text';
import {CurrencyImage} from '../currency-image/CurrencyImage';
import {Network} from '../../constants';
import {BitpaySupportedEvmCoins} from '../../constants/currencies';
import {TransactionProposal} from '../../store/wallet/wallet.models';
import NestedArrowIcon from '../nested-arrow/NestedArrow';
import {
  formatCryptoAddress,
  formatCurrencyAbbreviation,
  getProtocolName,
} from '../../utils/helper-methods';
import {ActivityIndicator, Platform, StyleSheet, View} from 'react-native';
import {useTheme} from '../../contexts';
import {SearchableItem} from '../chain-search/ChainSearch';
import {IsERCToken, IsVMChain} from '../../store/wallet/utils/currency';
import GasTokenSvg from '../../../assets/img/gas-token.svg';
import {getCurrencyCodeFromCoinAndChain} from '../../navigation/bitpay-id/utils/bitpay-id-utils';
import {SupportedTransactionCurrencies} from '../../store/wallet/effects/paypro/paypro';
import {useIsLargeFont} from '../../utils/hooks/useFontScale';

const styles = StyleSheet.create({
  spinnerContainer: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    paddingRight: 10,
  },
  balanceColumn: {
    alignItems: 'flex-end',
  },
  balanceColumnStacked: {
    alignItems: 'flex-start',
    alignSelf: 'stretch',
    marginTop: 6,
  },
  nestedArrowContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 15,
  },
});

export interface WalletRowProps extends SearchableItem {
  id: string;
  keyId?: string;
  copayerId?: string;
  img: string | ((props: any) => ReactElement);
  badgeImg?: string | ((props?: any) => ReactElement);
  currencyName: string;
  currencyAbbreviation: string;
  tokenAddress?: string;
  chain: string;
  chainName: string;
  walletName?: string;
  cryptoBalance: string;
  cryptoLockedBalance: string;
  cryptoConfirmedLockedBalance: string;
  cryptoSpendableBalance: string;
  cryptoPendingBalance: string;
  fiatBalance?: number;
  fiatLockedBalance?: number;
  fiatConfirmedLockedBalance?: number;
  fiatSpendableBalance?: number;
  fiatPendingBalance?: number;
  fiatBalanceFormat?: string;
  fiatLockedBalanceFormat?: string;
  fiatConfirmedLockedBalanceFormat?: string;
  fiatSpendableBalanceFormat?: string;
  fiatPendingBalanceFormat?: string;
  isToken?: boolean;
  network: Network;
  isScanning?: boolean;
  hideWallet?: boolean;
  hideWalletByAccount?: boolean;
  hideBalance?: boolean;
  pendingTxps: TransactionProposal[];
  multisig?: string;
  threshold?: string;
  isComplete?: boolean;
  receiveAddress?: string;
  account?: number;
}

interface Props {
  id: string;
  wallet: WalletRowProps;
  hideIcon?: boolean;
  isLast?: boolean;
  noBorder?: boolean;
  onPress: () => void;
  onPressIn?: () => void;
  hideBalance: boolean;
  supportedTransactionCurrencies?: SupportedTransactionCurrencies;
}

export const buildPreviewAddress = (
  chain: string,
  isComplete: boolean | undefined,
  multisig: string | undefined,
  receiveAddress: string | undefined,
  isToken: boolean | undefined,
): ReactElement | undefined => {
  const canHaveTokens = !!BitpaySupportedEvmCoins[chain];
  if (!isComplete || multisig || !receiveAddress || isToken || !canHaveTokens) {
    return;
  }

  return (
    <BadgeContainer>
      <Badge>{formatCryptoAddress(receiveAddress)}</Badge>
    </BadgeContainer>
  );
};

export const buildTestBadge = (
  network: string,
  chain: string,
  isToken: boolean | undefined,
): ReactElement | undefined => {
  if (isToken || ['livenet', 'mainnet'].includes(network)) {
    return;
  }
  // logic for mapping test networks to chain
  const badgeLabel = getProtocolName(chain, network);

  return (
    <BadgeContainer>
      <Badge>{badgeLabel}</Badge>
    </BadgeContainer>
  );
};

export const buildUncompleteBadge = (
  isComplete: boolean | undefined,
): ReactElement | undefined => {
  if (isComplete) {
    return;
  }
  // logic for mapping test networks to chain
  const badgeLabel = 'Incomplete';

  return (
    <BadgeContainer>
      <Badge>{badgeLabel}</Badge>
    </BadgeContainer>
  );
};

export const buildGasTokenBadge = (
  isVMChain: boolean | undefined,
): ReactElement | undefined => {
  if (!isVMChain) {
    return;
  }
  const badgeLabel = 'Gas Token';

  return (
    <BadgeContainer>
      <GasTokenSvg style={{marginTop: Platform.OS === 'ios' ? -1 : 0}} />
      <Badge>{badgeLabel}</Badge>
    </BadgeContainer>
  );
};

const WalletRow = ({
  wallet,
  hideIcon,
  onPress,
  onPressIn,
  isLast,
  hideBalance,
  noBorder,
  supportedTransactionCurrencies,
}: Props) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const stacked = useIsLargeFont();
  const {
    currencyName,
    currencyAbbreviation,
    chain,
    walletName,
    img,
    badgeImg,
    cryptoBalance,
    fiatBalanceFormat,
    isToken,
    network,
    multisig,
    threshold,
    isScanning,
    isComplete,
  } = wallet;

  // @ts-ignore
  const showFiatBalance = Number(cryptoBalance.replaceAll(',', '')) > 0;
  const _currencyAbbreviation =
    formatCurrencyAbbreviation(currencyAbbreviation);
  const invoiceCurrencyAbbreviation = getCurrencyCodeFromCoinAndChain(
    currencyAbbreviation?.toUpperCase(),
    chain,
  );
  const currencyConfig =
    supportedTransactionCurrencies?.[invoiceCurrencyAbbreviation];
  const isAvailable = !!currencyConfig;
  const isDisabled = currencyConfig ? !currencyConfig.enabled : false;

  return (
    <RowContainer
      activeOpacity={ActiveOpacity}
      testID={`wallet-row-${wallet.currencyAbbreviation}-${wallet.id}`}
      accessibilityLabel={t('{{wallet}} wallet', {
        wallet: walletName || currencyName,
      })}
      onPress={onPress}
      onPressIn={onPressIn}
      style={{borderBottomWidth: isLast || !hideIcon ? 0 : 1}}
      noBorder={noBorder}
      isDisabled={
        supportedTransactionCurrencies && (isDisabled || !isAvailable)
      }
      disabled={supportedTransactionCurrencies && (isDisabled || !isAvailable)}
      stacked={stacked}>
      {isToken && (
        <View style={styles.nestedArrowContainer}>
          <NestedArrowIcon />
        </View>
      )}
      {!hideIcon ? (
        <CurrencyImageContainer>
          <CurrencyImage img={img} badgeUri={badgeImg} size={45} />
        </CurrencyImageContainer>
      ) : null}
      <CurrencyColumn>
        <Row>
          <H5 ellipsizeMode="tail" numberOfLines={stacked ? 2 : 1}>
            {walletName || currencyName}
          </H5>
        </Row>
        <Row style={{alignItems: 'center'}}>
          {supportedTransactionCurrencies && !isAvailable ? (
            <BadgeContainer>
              <Badge>{t('Not supported')}</Badge>
            </BadgeContainer>
          ) : supportedTransactionCurrencies && isDisabled ? (
            <BadgeContainer>
              <Badge>{t('Temporarily disabled')}</Badge>
            </BadgeContainer>
          ) : (
            <>
              <ListItemSubText
                ellipsizeMode="tail"
                numberOfLines={1}
                style={{marginTop: Platform.OS === 'ios' ? 2 : 0}}>
                {_currencyAbbreviation} {multisig ? `${multisig} ` : null}{' '}
                {threshold ? `${threshold}` : null}
              </ListItemSubText>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginLeft: 2,
                  marginTop: 2,
                }}>
                {buildGasTokenBadge(
                  !IsERCToken(currencyAbbreviation, chain) && IsVMChain(chain),
                )}
                {buildTestBadge(network, chain, isToken)}
                {buildUncompleteBadge(isComplete)}
              </View>
            </>
          )}
        </Row>
      </CurrencyColumn>
      {!isScanning ? (
        <Column
          style={[
            styles.balanceColumn,
            stacked && styles.balanceColumnStacked,
          ]}>
          {!hideBalance ? (
            <>
              <H5 numberOfLines={stacked ? 2 : 1} ellipsizeMode="tail">
                {cryptoBalance}
              </H5>
              {showFiatBalance && (
                <ListItemSubText textAlign={stacked ? 'left' : 'right'}>
                  {network === 'testnet'
                    ? t('Test - No Value')
                    : fiatBalanceFormat}
                </ListItemSubText>
              )}
            </>
          ) : (
            <H5>****</H5>
          )}
        </Column>
      ) : (
        <View style={styles.spinnerContainer}>
          <ActivityIndicator color={theme.colors.spinner} />
        </View>
      )}
    </RowContainer>
  );
};

export default memo(WalletRow);
