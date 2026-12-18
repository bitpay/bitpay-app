import {SupportedCurrencyOptions} from '@/constants/SupportedCurrencyOptions';
import {selectorKey} from '@/store/watchlist/coins';
import type {Wallet} from '@/store/wallet/wallet.models';

// The two market IDs and network-specific contract addresses follow the
// local BitPay asset-metadata snapshot with updatedAt 1797536518518.
export const daiWallets = ['eth', 'matic'].map((chain, index) => {
  const option = SupportedCurrencyOptions.find(
    c => c.currencyAbbreviation === 'dai' && c.chain === chain,
  )!;
  const quantity = 10 * (index + 1);
  return {
    currencyAbbreviation: 'dai',
    currencyName: 'DAI',
    chain,
    id: chain,
    keyId: 'key',
    tokenAddress: option.tokenAddress!,
    network: 'livenet',
    receiveAddress: 'same-account',
    credentials: {
      walletId: chain,
      account: 0,
      n: 1,
      m: 1,
      isComplete: () => true,
    },
    isComplete: () => true,
    balance: {
      sat: quantity * 1e18,
      fiat: quantity,
      satPending: 0,
      satLocked: 0,
      satConfirmedLocked: 0,
      satSpendable: quantity * 1e18,
    },
  } as unknown as Wallet;
});

export const daiMarkets = Object.fromEntries(
  daiWallets.map(w => [
    selectorKey({chain: w.chain, tokenAddress: w.tokenAddress!}),
    {
      marketId:
        w.chain === 'eth' ? 'dai' : 'polygon-pos-bridged-dai-polygon-pos',
      marketCapUsd: null,
      isStableCoin: true,
    },
  ]),
);
