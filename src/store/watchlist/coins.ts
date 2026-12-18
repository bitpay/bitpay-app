import type {AssetMetadata} from './asset-metadata';
import type {SupportedCurrencyOption} from '../../constants/SupportedCurrencyOptions';
import type {TokenData} from '../../managers/TokenManager';
import type {PriceAlertSelector} from '../../api/price-alerts/price-alerts.types';
import type {WatchlistAsset, WatchlistCoin} from './watchlist.models';

export const DEFAULT_WATCHLIST = [
  'btc',
  'eth',
  'bch',
  'sol',
  'xrp',
  'doge',
  'ltc',
  'pol',
];
const CHAIN_ORDER = ['eth', 'matic', 'arb', 'base', 'op', 'sol', 'arc'];
const SUFFIX_CHAIN: Record<string, string> = {
  e: 'eth',
  m: 'matic',
  arb: 'arb',
  base: 'base',
  op: 'op',
  sol: 'sol',
  arc: 'arc',
};

export const coinSymbol = (symbol: string) => {
  const s = symbol.toLowerCase();
  return s === 'matic' ? 'pol' : s === 'euroc' ? 'eurc' : s;
};
const address = (chain: string, value: string) =>
  chain === 'sol'
    ? value
    : value.toLowerCase().replace(/^([0-9a-f]{40})$/, '0x$1');
export const matchesTokenContract = (
  chain: string,
  tokenAddress: string,
  candidate: {chain?: string; tokenAddress?: string | null},
) => {
  const network = chain.toLowerCase();
  return (
    network === candidate.chain?.toLowerCase() &&
    !!candidate.tokenAddress &&
    address(network, tokenAddress) === address(network, candidate.tokenAddress)
  );
};

export const assetKey = (asset: WatchlistAsset) =>
  `${asset.chain.toLowerCase()}:${
    asset.tokenAddress
      ? address(asset.chain.toLowerCase(), asset.tokenAddress)
      : coinSymbol(asset.currencyAbbreviation)
  }`;
export const isWatchlistImage = (
  value: unknown,
): value is WatchlistCoin['image'] =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  ('uri' in value
    ? typeof value.uri === 'string'
    : 'builtin' in value &&
      typeof value.builtin === 'string' &&
      !!value.builtin.trim());

export const isPriceAlertSelector = (
  value: unknown,
): value is PriceAlertSelector =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  ('coin' in value
    ? typeof value.coin === 'string' && !!value.coin
    : 'chain' in value &&
      typeof value.chain === 'string' &&
      !!value.chain &&
      'tokenAddress' in value &&
      typeof value.tokenAddress === 'string' &&
      !!value.tokenAddress);

export const selectorKey = (selector: PriceAlertSelector) =>
  'coin' in selector
    ? `native:${coinSymbol(selector.coin)}`
    : `token:${selector.chain.toLowerCase()}:${address(
        selector.chain.toLowerCase(),
        selector.tokenAddress,
      )}`;

export interface WatchlistSearchEntry extends WatchlistCoin {
  // A transient React/search key. Never persisted or used as a BWS selector.
  displayKey: string;
  aliases?: {name: string; symbol: string}[];
}
export interface CatalogAsset {
  asset: WatchlistAsset;
  name: string;
  symbol: string;
  image: WatchlistCoin['image'];
  builtIn: boolean;
}
export interface CoinCatalog {
  metadata?: AssetMetadata;
  isMetadataConfirmed: () => boolean;
  coins: WatchlistSearchEntry[];
  groupKey: (selector: PriceAlertSelector) => string;
  match: (
    asset: WatchlistAsset | PriceAlertSelector,
  ) => WatchlistCoin | undefined;
  resolveAsset: (
    asset: WatchlistAsset | PriceAlertSelector,
  ) => CatalogAsset | undefined;
  fromSelector: (selector: PriceAlertSelector) => WatchlistCoin | undefined;
}

export const watchlistCoin = ({
  id,
  name,
  symbol,
  image,
  selector,
}: WatchlistCoin): WatchlistCoin => ({
  id,
  name,
  symbol,
  image,
  // Each addition owns a distinct selector, even when reusing a catalog row.
  selector: {...selector},
});
const assetSelector = (asset: WatchlistAsset): PriceAlertSelector =>
  asset.tokenAddress
    ? {
        chain: asset.chain,
        tokenAddress: address(asset.chain, asset.tokenAddress),
      }
    : {coin: coinSymbol(asset.currencyAbbreviation)};
const compareAssets = (a: CatalogAsset, b: CatalogAsset) =>
  Number(!!a.asset.tokenAddress) - Number(!!b.asset.tokenAddress) ||
  Number(b.builtIn) - Number(a.builtIn) ||
  CHAIN_ORDER.indexOf(a.asset.chain) - CHAIN_ORDER.indexOf(b.asset.chain) ||
  (a.asset.tokenAddress || '').localeCompare(b.asset.tokenAddress || '');

// Membership follows BWS market IDs. Operations and persisted rows always use
// the exact asset, even when a different chain represents its market in search.
export const watchlistId = (selector: PriceAlertSelector) =>
  'coin' in selector
    ? `coin:${coinSymbol(selector.coin)}`
    : selectorKey(selector);

export const buildCoinCatalog = (
  options: SupportedCurrencyOption[],
  data: TokenData,
  metadata?: AssetMetadata,
  isMetadataConfirmed: CoinCatalog['isMetadataConfirmed'] = () => !!metadata,
): CoinCatalog => {
  const groupKey = (selector: PriceAlertSelector) => {
    const key = selectorKey(selector);
    const id = metadata?.[key]?.marketId;
    return typeof id === 'string' && id.trim() ? `market:${id}` : key;
  };
  const exact = new Map<string, CatalogAsset>();
  for (const opt of options) {
    const asset = {
      currencyAbbreviation: opt.currencyAbbreviation,
      chain: opt.chain,
      tokenAddress: opt.tokenAddress,
    };
    exact.set(assetKey(asset), {
      asset,
      name: opt.currencyName,
      symbol: coinSymbol(opt.currencyAbbreviation).toUpperCase(),
      image: {builtin: opt.currencyAbbreviation},
      builtIn: true,
    });
  }
  for (const [key, token] of Object.entries(data.tokenOptionsByAddress)) {
    const chain =
      data.tokenDataByAddress[key]?.chain ||
      SUFFIX_CHAIN[key.split('_').pop() || ''];
    if (!CHAIN_ORDER.includes(chain) || !token.address) continue;
    if (typeof token.symbol !== 'string' || !token.symbol.trim()) continue;
    const asset = {
      currencyAbbreviation: token.symbol.toLowerCase(),
      chain,
      tokenAddress: address(chain, token.address),
    };
    const keyForAsset = assetKey(asset);
    if (exact.has(keyForAsset)) continue;
    exact.set(keyForAsset, {
      asset,
      name: token.name,
      symbol: token.symbol.toUpperCase(),
      image: {uri: token.logoURI || ''},
      builtIn: false,
    });
  }

  // Only addressless legacy links can use an unambiguous ticker or a built-in default.
  const defaults = new Map<string, CatalogAsset>();
  const symbolChains = new Map<string, CatalogAsset | null>();
  const groups = new Map<string, CatalogAsset[]>();
  for (const resolved of exact.values()) {
    const {asset, builtIn} = resolved;
    const symbol = coinSymbol(asset.currencyAbbreviation);
    const prior = defaults.get(symbol);
    if (builtIn && (!prior || compareAssets(resolved, prior) < 0))
      defaults.set(symbol, resolved);
    const key = `${asset.chain}:${symbol}`;
    const previous = symbolChains.get(key);
    if (previous === undefined || builtIn) symbolChains.set(key, resolved);
    else if (!previous?.builtIn) symbolChains.set(key, null);

    const group = groupKey(assetSelector(asset));
    const members = groups.get(group);
    if (members) members.push(resolved);
    else groups.set(group, [resolved]);
  }
  const resolveAsset = (
    input: WatchlistAsset | PriceAlertSelector,
  ): CatalogAsset | undefined => {
    if ('coin' in input) return defaults.get(coinSymbol(input.coin));
    if (
      'network' in input &&
      input.network &&
      !['livenet', 'mainnet'].includes(input.network)
    )
      return undefined;
    const asset = {
      ...input,
      currencyAbbreviation:
        'currencyAbbreviation' in input ? input.currencyAbbreviation : '',
    };
    return (
      exact.get(assetKey(asset)) ||
      (!asset.tokenAddress
        ? symbolChains.get(
            `${asset.chain.toLowerCase()}:${coinSymbol(
              asset.currencyAbbreviation,
            )}`,
          ) || undefined
        : undefined)
    );
  };

  const toCoin = (resolved: CatalogAsset): WatchlistCoin => {
    const {name, symbol, image, asset} = resolved;
    const selector = assetSelector(asset);
    return {id: watchlistId(selector), name, symbol, image, selector};
  };
  const match = (input: WatchlistAsset | PriceAlertSelector) => {
    const resolved = resolveAsset(input);
    return resolved && toCoin(resolved);
  };
  const coins: WatchlistSearchEntry[] = [];
  for (const [displayKey, members] of groups) {
    const [preferred, ...others] = members.sort(compareAssets);
    const coin = toCoin(preferred);
    const aliases = others
      .filter(a => a.name !== coin.name || a.symbol !== coin.symbol)
      .map(({name, symbol}) => ({name, symbol}));
    coins.push({...coin, displayKey, ...(aliases.length ? {aliases} : {})});
  }
  return {
    coins,
    metadata,
    isMetadataConfirmed,
    groupKey,
    resolveAsset,
    match,
    fromSelector: match,
  };
};

export const findWatchlistRow = (
  catalog: CoinCatalog,
  items: WatchlistCoin[],
  input: WatchlistAsset | PriceAlertSelector,
) => {
  const coin = catalog.match(input);
  if (!coin) return undefined;
  const exact = selectorKey(coin.selector);
  return items.find(item => selectorKey(item.selector) === exact);
};

export function contractLabel({selector}: WatchlistCoin) {
  if ('coin' in selector) return;
  const {chain, tokenAddress} = selector;
  const abbreviated =
    tokenAddress.length > 12
      ? tokenAddress.slice(0, 6) + '…' + tokenAddress.slice(-4)
      : tokenAddress;
  return chain.toUpperCase() + ' · ' + abbreviated;
}

export const alertCurrency = (code: string) =>
  [
    'USD',
    'INR',
    'GBP',
    'EUR',
    'CAD',
    'COP',
    'NGN',
    'BRL',
    'ARS',
    'AUD',
    'JPY',
    'NZD',
  ].includes(code.toUpperCase())
    ? code.toUpperCase()
    : 'USD';

export const alertsDeliverable = (
  permissionAllowed: boolean,
  pushEnabled: boolean,
  priceAlertsEnabled: boolean,
) => permissionAllowed && pushEnabled && priceAlertsEnabled;
