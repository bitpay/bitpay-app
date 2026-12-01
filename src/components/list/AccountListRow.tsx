import React, {memo, ReactElement} from 'react';
import {useTranslation} from 'react-i18next';
import {
  Column,
  CurrencyImageContainer,
  Row,
  ActiveOpacity,
  RowContainer,
  BadgeContainer,
} from '../styled/Containers';
import {Badge, H5, ListItemSubText} from '../styled/Text';
import {CurrencyImage} from '../currency-image/CurrencyImage';
import {
  formatCurrencyAbbreviation,
  getProtocolName,
} from '../../utils/helper-methods';
import {ActivityIndicator, StyleSheet, View} from 'react-native';
import {useTheme} from '../../contexts';
import {WalletRowProps} from './WalletRow';
import {SearchableItem} from '../chain-search/ChainSearch';
import Animated, {FadeIn} from 'react-native-reanimated';
import {IsSVMChain} from '../../store/wallet/utils/currency';
import {CurrencyListIcons} from '../../constants/SupportedCurrencyOptions';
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
});

export interface AccountRowListBase extends SearchableItem {}

export type AccountRowListProps = AccountRowListBase & AccountRowProps[];
export interface AccountRowProps extends SearchableItem {
  id: string;
  keyId: string;
  copayerId?: string;
  chains: string[];
  wallets: WalletRowProps[];
  accountName: string;
  accountNumber: number;
  receiveAddress: string;
  isMultiNetworkSupported: boolean;
  fiatBalance: number;
  fiatLockedBalance: number;
  fiatConfirmedLockedBalance: number;
  fiatSpendableBalance: number;
  fiatPendingBalance: number;
  fiatBalanceFormat: string;
  fiatLockedBalanceFormat: string;
  fiatConfirmedLockedBalanceFormat: string;
  fiatSpendableBalanceFormat: string;
  fiatPendingBalanceFormat: string;
}

interface Props {
  id: string;
  accountItem: AccountRowProps;
  hideIcon?: boolean;
  isLast?: boolean;
  onPress: () => void;
  onPressIn?: () => void;
  hideBalance: boolean;
  animateEntrance?: boolean;
}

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

const AccountListRow = ({
  accountItem,
  hideIcon,
  onPress,
  onPressIn,
  isLast,
  hideBalance,
  animateEntrance = true,
}: Props) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const stacked = useIsLargeFont();
  const balanceColumnStyle = stacked
    ? styles.balanceColumnStacked
    : styles.balanceColumn;
  const {
    accountName,
    fiatBalanceFormat,
    receiveAddress,
    wallets,
    isMultiNetworkSupported,
  } = accountItem;
  const {
    currencyAbbreviation,
    isToken,
    network,
    multisig,
    threshold,
    isComplete,
    isScanning,
    cryptoBalance,
    chain,
  } = wallets[0];

  const _currencyAbbreviation =
    formatCurrencyAbbreviation(currencyAbbreviation);

  const showFiatBalance = Number(cryptoBalance.replaceAll(',', '')) > 0;

  return (
    <Animated.View
      entering={animateEntrance ? FadeIn.duration(800) : undefined}>
      <RowContainer
        activeOpacity={ActiveOpacity}
        onPress={onPress}
        onPressIn={onPressIn}
        stacked={stacked}
        style={{borderBottomWidth: isLast || !hideIcon ? 0 : 1}}>
        {!hideIcon ? (
          <CurrencyImageContainer>
            {isMultiNetworkSupported ? (
              <CurrencyImage
                blockie={{
                  seed: receiveAddress,
                }}
                badgeUri={
                  IsSVMChain(chain) ? CurrencyListIcons[chain] : undefined
                }
                size={40}
              />
            ) : (
              <CurrencyImage
                img={wallets[0].img}
                badgeUri={wallets[0].badgeImg}
                size={40}
              />
            )}
          </CurrencyImageContainer>
        ) : null}
        {isMultiNetworkSupported ? (
          <Column>
            <H5 ellipsizeMode={'tail'} numberOfLines={stacked ? 2 : 1}>
              {accountName}
            </H5>
          </Column>
        ) : (
          <Column>
            <Row style={{alignItems: 'center'}}>
              <H5 ellipsizeMode="tail" numberOfLines={stacked ? 2 : 1}>
                {accountName}
              </H5>
            </Row>
            <Row style={{alignItems: 'center'}}>
              <ListItemSubText
                ellipsizeMode="tail"
                numberOfLines={1}
                style={{marginTop: 0}}>
                {`${_currencyAbbreviation} ${multisig ? multisig : ''} ${
                  threshold ? threshold : ''
                }`}
              </ListItemSubText>
              <View
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginLeft: 5,
                  marginTop: 2,
                }}>
                {buildTestBadge(network, chain, isToken)}
                {buildUncompleteBadge(isComplete)}
              </View>
            </Row>
          </Column>
        )}
        {isMultiNetworkSupported ? (
          fiatBalanceFormat && (
            <Column style={balanceColumnStyle}>
              {!hideBalance ? (
                <H5 numberOfLines={stacked ? 2 : 1} ellipsizeMode="tail">
                  {fiatBalanceFormat}
                </H5>
              ) : (
                <H5 style={{marginTop: 8}}>****</H5>
              )}
            </Column>
          )
        ) : !isScanning ? (
          cryptoBalance && (
            <Column style={balanceColumnStyle}>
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
                <H5 style={{marginTop: 8}}>****</H5>
              )}
            </Column>
          )
        ) : (
          <View style={styles.spinnerContainer}>
            <ActivityIndicator color={theme.colors.spinner} />
          </View>
        )}
      </RowContainer>
    </Animated.View>
  );
};

export default memo(AccountListRow);
