import type {PriceAlert} from '../../api/price-alerts/price-alerts.types';
import {selectorKey} from './coins';
import type {WatchlistCoin, WatchlistState} from './watchlist.models';

export const sameRule = (a?: PriceAlert, b?: PriceAlert) =>
  a === b ||
  (!!a &&
    !!b &&
    selectorKey(a) === selectorKey(b) &&
    a.thresholdPct === b.thresholdPct &&
    a.code === b.code);

// An open sheet stays on its original contract even when market metadata changes.
let nextSheet = 0;
type Sheet = NonNullable<WatchlistState['alertSheet']>;
export function bindAlertSheet(
  state: WatchlistState,
  coin: WatchlistCoin,
  context: Sheet['context'],
  afterAdd = false,
): Sheet {
  const expected = state.activeContext
    ? state.contexts[state.activeContext]?.alerts[coin.id]?.alert
    : undefined;
  return {
    coin,
    identity: state.activeContext,
    expected,
    isEdit: !!expected,
    context,
    afterAdd,
    open: true,
    nonce: ++nextSheet,
  };
}

export function reviewSheet(state: WatchlistState) {
  const sheet = state.alertSheet;
  if (!sheet?.open || sheet.saved) return state;
  const next = bindAlertSheet(state, sheet.coin, sheet.context, sheet.afterAdd);
  if (
    next.identity === sheet.identity &&
    sameRule(next.expected, sheet.expected)
  )
    return state;
  if (!next.expected) next.draftThreshold = sheet.draftThreshold;
  return {...state, alertSheet: next};
}
