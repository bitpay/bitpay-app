import {Network} from '../../../../constants';

export interface SpenderDataWhitelist {
  address: string;
  // The chain the entry vouches for the address on. BWS sends it from
  // bitcore #4419; older BWS entries have none
  chain?: string;
  contractName: string;
  name: string;
  url: string;
}

// Every entry BWS served before it scoped the list to a chain is an Ethereum
// contract, so an entry with no chain is read as one
const UNSCOPED_ENTRY_CHAIN = 'eth';

/**
 * Finds the whitelist entry that vouches for a spender on the wallet's chain.
 *
 * An address is a known contract only on the chain it was checked on: the same
 * address on another chain, or on a testnet, can belong to anyone. So the
 * address and the chain must both match, and only mainnet wallets match.
 */
export const findWhitelistedSpender = (
  whitelist: SpenderDataWhitelist[],
  spender: {address: string; chain: string; network: string},
): SpenderDataWhitelist | undefined => {
  if (spender.network !== Network.mainnet || !spender.address) {
    return undefined;
  }
  const address = spender.address.toLowerCase();
  const chain = spender.chain?.toLowerCase();
  return whitelist.find(
    entry =>
      typeof entry?.address === 'string' &&
      entry.address.toLowerCase() === address &&
      (typeof entry.chain === 'string'
        ? entry.chain.toLowerCase()
        : UNSCOPED_ENTRY_CHAIN) === chain,
  );
};
