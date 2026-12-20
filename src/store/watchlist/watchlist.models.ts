import type {
  PriceAlert,
  PriceAlertRegistration,
  PriceAlertSelector,
  PriceAlertThreshold,
} from '../../api/price-alerts/price-alerts.types';

export interface WatchlistAsset {
  currencyAbbreviation: string;
  chain: string;
  tokenAddress?: string;
  network?: string;
}

export interface WatchlistCoin {
  id: string;
  name: string;
  symbol: string;
  image: {builtin: string} | {uri: string};
  selector: PriceAlertSelector;
}

// Only data acknowledged by BWS is cached across launches.
export interface AlertContextState {
  registration?: PriceAlertRegistration;
  alerts: Record<string, {alert: PriceAlert}>;
  unresolved: PriceAlert[];
}

export interface AlertRequest {
  key: string;
  user?: string;
  status:
    | 'loading'
    | 'ready'
    | 'saving'
    | 'deleting'
    | 'preferences'
    | 'error'
    | 'disabled';
  targetId?: string;
  checkedAt?: number;
  uncertain?: boolean;
}

export interface WatchlistState {
  items: WatchlistCoin[];
  defaultOrderSet?: boolean;
  contexts: Record<string, AlertContextState>;
  priceAlertsEnabled: boolean;
  permissionPromptShown: boolean;
  // Runtime fields are excluded from persistence.
  activeContext?: string;
  confirmedDeviceId?: string;
  request?: AlertRequest;
  permissionAllowed: boolean | undefined;
  alertSheet?: {
    coin: WatchlistCoin;
    identity?: string;
    expected?: PriceAlert;
    draftThreshold?: PriceAlertThreshold;
    context: 'Watchlist' | 'PriceChart' | 'WalletDetails';
    afterAdd: boolean;
    isEdit: boolean;
    open: boolean;
    saved?: boolean;
    nonce: number;
  };
  lastAdded?: {id: string; nonce: number};
  pendingNotificationPrompt?: 'Watchlist' | 'PriceChart' | 'WalletDetails';
}

export const emptyAlertContext = (): AlertContextState => ({
  alerts: {},
  unresolved: [],
});
