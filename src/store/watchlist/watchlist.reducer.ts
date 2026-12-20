import type {AnyAction} from 'redux';
import {createTransform} from 'redux-persist';
import {WATCHLIST_MAX_ASSETS} from '../../constants/watchlist';
import {
  DEFAULT_WATCHLIST,
  buildCoinCatalog,
  isPriceAlertSelector,
  isWatchlistImage,
  watchlistCoin,
  watchlistId,
} from './coins';
import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import type {
  PriceAlert,
  PriceAlertRegistration,
} from '../../api/price-alerts/price-alerts.types';
import {emptyAlertContext} from './watchlist.models';
import type {WatchlistCoin, WatchlistState} from './watchlist.models';

const initialCatalog = buildCoinCatalog(SupportedCurrencyOptions, {
  tokenOptionsByAddress: {},
  tokenDataByAddress: {},
});
export const initialWatchlistState: WatchlistState = {
  items: DEFAULT_WATCHLIST.slice(0, WATCHLIST_MAX_ASSETS).map(
    symbol => initialCatalog.fromSelector({coin: symbol})!,
  ),
  contexts: {},
  priceAlertsEnabled: true,
  permissionPromptShown: false,
  permissionAllowed: undefined,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validId = (id: unknown): id is string =>
  typeof id === 'string' && (id.startsWith('coin:') || id.startsWith('token:'));

const hasText = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim();

// Restore local membership and the last confirmed rules. Old queued mutations
// are intentionally discarded. Only a fresh BWS list can authorize new writes.
export const resetLegacyWatchlistState = (state: unknown): WatchlistState => {
  const saved = isRecord(state) ? state : {};
  const fresh = (): WatchlistState => ({
    ...initialWatchlistState,
    items: initialWatchlistState.items.map(watchlistCoin),
    contexts: {},
    priceAlertsEnabled:
      typeof saved.priceAlertsEnabled === 'boolean'
        ? saved.priceAlertsEnabled
        : initialWatchlistState.priceAlertsEnabled,
    permissionPromptShown:
      typeof saved.permissionPromptShown === 'boolean'
        ? saved.permissionPromptShown
        : initialWatchlistState.permissionPromptShown,
  });
  if (!Array.isArray(saved.items) || !isRecord(saved.contexts)) return fresh();
  const items: WatchlistCoin[] = [];
  for (const item of saved.items) {
    if (
      !isRecord(item) ||
      !validId(item.id) ||
      !isPriceAlertSelector(item.selector)
    )
      return fresh();
    const id = watchlistId(item.selector);
    const {selector, symbol, name, image} = item;
    const identity = {id, selector};
    if (hasText(symbol) && hasText(name) && isWatchlistImage(image)) {
      items.push({...identity, name, symbol, image});
      continue;
    }
    // Repair display fields before token lists load.
    const known = initialCatalog.fromSelector(selector);
    if (known) {
      items.push({...known, ...identity});
    } else if (hasText(symbol)) {
      // Token lists load after rehydration and will refresh these fields.
      items.push({
        ...identity,
        symbol,
        name: hasText(name) ? name : symbol,
        image: isWatchlistImage(image) ? image : {uri: ''},
      });
    }
  }

  const contexts: WatchlistState['contexts'] = {};
  for (const [key, value] of Object.entries(saved.contexts)) {
    if (!isRecord(value) || !isRecord(value.alerts)) return fresh();
    const context = emptyAlertContext();
    for (const [oldId, entry] of Object.entries(value.alerts)) {
      if (
        !validId(oldId) ||
        !isRecord(entry) ||
        !isPriceAlertSelector(entry.alert)
      )
        return fresh();
      const alert = entry.alert as PriceAlert;
      context.alerts[watchlistId(alert)] = {alert};
    }
    if (Array.isArray(value.unresolved))
      context.unresolved = value.unresolved.filter(
        isPriceAlertSelector,
      ) as PriceAlert[];
    if (
      isRecord(value.registration) &&
      typeof value.registration.registered === 'boolean'
    )
      context.registration = value.registration as PriceAlertRegistration;
    contexts[key] = context;
  }
  return {
    ...fresh(),
    items,
    contexts,
    ...(saved.defaultOrderSet === true ? {defaultOrderSet: true} : {}),
  };
};

export const watchlistPersistTransform = createTransform<
  WatchlistState,
  WatchlistState
>(state => state, resetLegacyWatchlistState, {whitelist: ['WATCHLIST']});

export const needsDefaultOrder = ({items, defaultOrderSet}: WatchlistState) =>
  !defaultOrderSet &&
  items.length === initialWatchlistState.items.length &&
  items.every(
    (item, index) =>
      item.id === initialWatchlistState.items[index].id &&
      isRecord(item.selector) &&
      'coin' in item.selector &&
      item.selector.coin === DEFAULT_WATCHLIST[index],
  );

export const watchlistReducer = (
  state = initialWatchlistState,
  action: AnyAction,
): WatchlistState => {
  if (action.type === 'WATCHLIST/DRAFT_THRESHOLD') {
    const sheet = state.alertSheet;
    if (!sheet?.open || sheet.saved || sheet.nonce !== action.nonce)
      return state;
    return {...state, alertSheet: {...sheet, draftThreshold: action.threshold}};
  }
  if (action.type !== 'WATCHLIST/UPDATE') return state;
  const next: WatchlistState = action.payload;
  // Once customized, even a list manually reordered back to the defaults is user-owned.
  return next.defaultOrderSet || needsDefaultOrder(next)
    ? next
    : {...next, defaultOrderSet: true};
};

export const updateWatchlist = (payload: WatchlistState) => ({
  type: 'WATCHLIST/UPDATE' as const,
  payload,
});
