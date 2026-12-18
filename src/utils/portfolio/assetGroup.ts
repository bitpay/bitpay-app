import {getPow10BigInt} from '../../portfolio/core/format';
import {BitpaySupportedTokens} from '../../constants/currencies';
import {selectorKey, type CoinCatalog} from '../../store/watchlist/coins';

export type PortfolioMarketKey = CoinCatalog['groupKey'];

type Asset = {
  currencyAbbreviation?: string;
  chain?: string;
  tokenAddress?: string | null;
};

// The bundled token list is a trusted fallback for offline startup. A token
// outside that list must never join a group just because its ticker matches.
let builtIns: Map<string, string> | undefined;
function bundledTokenGroup(contract: string) {
  if (!builtIns && BitpaySupportedTokens) {
    builtIns = new Map();
    for (const {chain, address, coin} of Object.values(BitpaySupportedTokens)) {
      if (chain && address)
        builtIns.set(
          selectorKey({chain, tokenAddress: address}),
          'builtin:' + coin,
        );
    }
  }
  return builtIns?.get(contract);
}

// Display-only identity shared by balances, history and allocation.
// Wallet and transaction selection still require the exact contract.
export const portfolioAssetKey = (
  asset: Asset,
  marketKey?: PortfolioMarketKey,
) => {
  const {tokenAddress, chain} = asset;
  if (!tokenAddress) return (asset.currencyAbbreviation || '').toLowerCase();
  const selector = {chain: chain || '', tokenAddress};
  const market = marketKey?.(selector);
  if (market?.startsWith('market:')) return market;
  const contract = selectorKey(selector);
  return bundledTokenGroup(contract) ?? contract;
};

// Contracts in the same market can use different atomic units.
export function addPortfolioAmount(
  total: {totalAtomic: bigint; decimals: number},
  amount: bigint,
  decimals: number,
) {
  if (decimals > total.decimals) {
    total.totalAtomic *= getPow10BigInt(decimals - total.decimals);
    total.decimals = decimals;
  }
  total.totalAtomic +=
    total.decimals === decimals
      ? amount
      : amount * getPow10BigInt(total.decimals - decimals);
}
