import type {Network} from '../../constants';
import type {RootState} from '..';

type ReadState = () => RootState;

// Requests belong to one store and one account transition, even when a
// subsequent login happens to reuse the same token. Never persist this marker.
const transitions = new WeakMap<ReadState, symbol>();

export const invalidateAccountRequests = (getState: ReadState) => {
  transitions.set(getState, Symbol());
};

export const accountGuard = (getState: ReadState, network: Network) => {
  const transition = transitions.get(getState);
  const initialToken = getState().BITPAY_ID.apiToken[network];
  return (token = initialToken) => {
    const {APP, BITPAY_ID} = getState();
    return (
      transitions.get(getState) === transition &&
      APP.network === network &&
      BITPAY_ID.apiToken[network] === token
    );
  };
};
