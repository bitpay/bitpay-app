// The source belongs to the navigation flow and, for delayed callbacks, the
// local order. Never infer it from the most recent page or push.
export type TradeSource = 'PriceAlertPush' | 'Watchlist' | 'HomeRoot';

export const tradeSourceProperties = (source?: TradeSource) =>
  source === 'HomeRoot' || source === 'Watchlist' || source === 'PriceAlertPush'
    ? {source}
    : {};
