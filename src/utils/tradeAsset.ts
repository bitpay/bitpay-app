import {matchesTokenContract} from '../store/watchlist/coins';

export type TradeAsset = {
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string | null;
};

// Explicit null denotes a native asset. Omitted means the caller hasn't
// constrained the picker to a contract or native coin.
export const tradeAssetParams = ({
  currencyAbbreviation,
  chain,
  tokenAddress,
}: TradeAsset) => ({
  currencyAbbreviation,
  chain,
  tokenAddress: tokenAddress ?? null,
});

export const sameTradeAsset = (requested: TradeAsset, candidate: TradeAsset) =>
  !!requested.currencyAbbreviation &&
  !!requested.chain &&
  requested.currencyAbbreviation.toLowerCase() ===
    candidate.currencyAbbreviation?.toLowerCase() &&
  (requested.tokenAddress
    ? matchesTokenContract(requested.chain, requested.tokenAddress, candidate)
    : !candidate.tokenAddress &&
      requested.chain.toLowerCase() === candidate.chain?.toLowerCase());
