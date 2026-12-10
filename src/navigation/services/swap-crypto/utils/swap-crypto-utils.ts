import {getCurrencyAbbreviation} from '../../../../utils/helper-methods';
import {Wallet} from '../../../../store/wallet/wallet.models';
import {isTSSWallet} from '../../../../store/wallet/effects/tss-send/tss-send';
import {getExternalServiceSymbol} from '../../utils/external-services-utils';
import {SwapCryptoCoin} from '../screens/SwapCryptoRoot';
import {isSwapPartnerEligible} from './swap-limits';
import {isCoinSupportedByChangelly} from './changelly-utils';
import {isCoinSupportedByThorswap} from './thorswap-utils';
import {isCoinSupportedByMoonpaySwap} from './moonpay-swap-utils';

export type SwapCryptoExchangeKey = 'changelly' | 'thorswap' | 'moonpay';

export const SwapCryptoSupportedExchanges: SwapCryptoExchangeKey[] = [
  'changelly',
  'thorswap',
  'moonpay',
];

export const isCoinSupportedToSwap = (
  coin: string,
  chain: string,
  _country?: string,
): boolean => {
  return (
    isCoinSupportedBy('changelly', coin, chain) ||
    isCoinSupportedBy('thorswap', coin, chain) ||
    isCoinSupportedBy('moonpay', coin, chain)
  );
};

const isCoinSupportedBy = (
  exchange: string,
  coin: string,
  chain: string,
): boolean => {
  switch (exchange) {
    case 'changelly':
      return isCoinSupportedByChangelly(
        coin.toLowerCase(),
        chain.toLowerCase(),
      );
    case 'thorswap':
      return isCoinSupportedByThorswap(coin.toLowerCase(), chain.toLowerCase());
    case 'moonpay':
      return isCoinSupportedByMoonpaySwap(
        coin.toLowerCase(),
        chain.toLowerCase(),
      );
    default:
      return false;
  }
};

export const isPairSupported = (
  exchange: SwapCryptoExchangeKey,
  coinFrom: string,
  chainFrom: string,
  coinTo: string,
  chainTo: string,
  supportedCoins?: SwapCryptoCoin[] | undefined,
  _country?: string,
): boolean => {
  if (!exchange && !supportedCoins) {
    return false;
  }

  const symbolFrom = getCurrencyAbbreviation(coinFrom, chainFrom);
  const symbolTo = getCurrencyAbbreviation(coinTo, chainTo);

  if (exchange && supportedCoins && supportedCoins.length > 0) {
    return !!(
      supportedCoins.find(c => c.symbol === symbolFrom) &&
      supportedCoins.find(c => c.symbol === symbolTo)
    );
  } else if (exchange) {
    return (
      isCoinSupportedBy(exchange, coinFrom, chainFrom) &&
      isCoinSupportedBy(exchange, coinTo, chainTo)
    );
  } else if (supportedCoins) {
    return !!(
      supportedCoins.find(c => c.symbol === symbolFrom) &&
      supportedCoins.find(c => c.symbol === symbolTo)
    );
  } else {
    return false;
  }
};

// isSwapPartnerEligible for the wallets picked: the symbols partners list
// them under, and MoonPay's multisig rule (its deposit has to be broadcast
// and registered right away, so it can't wait on co-signers; TSS wallets
// sign immediately)
export const isSwapPartnerEligibleForWallets = ({
  exchange,
  fromWallet,
  toWallet,
  supportedCoins,
  preSetPartner,
  removed,
}: {
  exchange: SwapCryptoExchangeKey;
  fromWallet: Wallet;
  toWallet: Wallet;
  supportedCoins: SwapCryptoCoin[] | undefined;
  preSetPartner?: SwapCryptoExchangeKey;
  removed?: boolean;
}): boolean =>
  isSwapPartnerEligible({
    exchange,
    from: {
      symbol: getExternalServiceSymbol(
        fromWallet.currencyAbbreviation,
        fromWallet.chain,
      ),
      tokenAddress: fromWallet.tokenAddress,
    },
    to: {
      symbol: getExternalServiceSymbol(
        toWallet.currencyAbbreviation,
        toWallet.chain,
      ),
      tokenAddress: toWallet.tokenAddress,
    },
    supportedCoins,
    preSetPartner,
    removed,
    unsupportedMultisig: isUnsupportedSwapMultisig(exchange, fromWallet),
  });

export const isUnsupportedSwapMultisig = (
  exchange: SwapCryptoExchangeKey,
  fromWallet: Wallet,
): boolean =>
  exchange === 'moonpay' &&
  fromWallet.credentials?.n > 1 &&
  !isTSSWallet(fromWallet);

export const calculateSlippageMinAmount = (
  originalAmount: string | number,
  slippage: number,
) => {
  const minAmount = Number(originalAmount) / (1 + slippage * 0.01);
  return minAmount;
};
