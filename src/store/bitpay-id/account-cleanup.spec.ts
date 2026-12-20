import configureTestStore from '@test/store';
import {Network} from '../../constants';
import AuthApi from '../../api/auth';
import BitPayIdApi from '../../api/bitpay';
import {startDisconnectBitPayId} from './bitpay-id.effects';
import {
  successPairingBitPayId,
  successFetchBasicInfo,
} from './bitpay-id.actions';
import {
  startFindBillPayments,
  startGetBillPayAccounts,
} from '../shop/shop.effects';
import {ShopActions} from '../shop';

jest.mock('../../api/auth', () => ({
  __esModule: true,
  default: {fetchSession: jest.fn(), logout: jest.fn()},
}));
jest.mock('../../utils/cookieAuth', () => ({
  clearAllCookiesEverywhere: jest.fn(),
}));
jest.mock('../../managers/OngoingProcessManager', () => ({
  ongoingProcessManager: {show: jest.fn(), hide: jest.fn()},
}));
jest.mock('../analytics/analytics.effects', () => ({
  Analytics: {track: () => ({type: 'TRACK'}), resetIdentity: jest.fn()},
}));

const network = Network.mainnet;
const makeStore = () =>
  configureTestStore({
    BITPAY_ID: {
      apiToken: {[network]: 'old'},
      user: {[network]: {eid: 'first', methodEntityId: 'old'}},
    },
    APP: {network, showKycGetVerifiedModal: true},
    SHOP: {
      billPayPayments: {[network]: [{id: 'old', payments: []}]},
      billPayAccounts: {[network]: [{id: 'old'}]},
    },
    SUMSUB: {
      kyc: {[network]: {status: 'approved'}},
      sdkStatus: {[network]: 'Approved'},
    },
  });
afterEach(() => jest.restoreAllMocks());

it('clears network-scoped data before waiting for logout and leaves the next account intact', async () => {
  const store = makeStore();
  let release!: () => void;
  jest.mocked(AuthApi.fetchSession).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        release = () =>
          resolve({
            isAuthenticated: false,
            csrfToken: '',
            captchaKey: '',
            noCaptchaKey: '',
          } as any);
      }),
  );
  const pending = store.dispatch(startDisconnectBitPayId());
  const cleared = store.getState();
  expect(cleared.SHOP.billPayPayments[network]).toEqual([]);
  expect(cleared.SHOP.billPayAccounts[network]).toEqual([]);
  expect(cleared.SUMSUB.kyc[network]).toBeNull();
  expect(cleared.SUMSUB.sdkStatus[network]).toBeNull();
  expect(cleared.APP.showKycGetVerifiedModal).toBe(false);
  store.dispatch(successPairingBitPayId(network, 'new'));
  store.dispatch(successFetchBasicInfo(network, {eid: 'second'} as any));
  store.dispatch(
    ShopActions.setBillPayPayments({
      network,
      billPayPayments: [{id: 'new', payments: []}] as any,
    }),
  );
  release();
  await pending;
  expect(store.getState().BITPAY_ID.user[network]?.eid).toBe('second');
  expect(store.getState().SHOP.billPayPayments[network].map(p => p.id)).toEqual(
    ['new'],
  );
});

it('drops delayed bills and payment history from an earlier account', async () => {
  const store = makeStore();
  const request = jest
    .fn()
    .mockResolvedValueOnce({
      data: {data: [{id: 'stale', type: 'loan', loan: {}}]},
    })
    .mockResolvedValueOnce({data: {data: [{id: 'stale', payments: []}]}});
  jest.spyOn(BitPayIdApi, 'getInstance').mockReturnValue({request} as any);
  const accounts = store.dispatch(startGetBillPayAccounts());
  const payments = store.dispatch(startFindBillPayments());
  expect(request).toHaveBeenCalledTimes(2);
  store.dispatch(successPairingBitPayId(network, 'new'));
  store.dispatch(ShopActions.clearedBillPayAccounts({network}));
  store.dispatch(ShopActions.clearedBillPayPayments({network}));
  await expect(accounts).resolves.toEqual([]);
  await expect(payments).resolves.toEqual([]);
  expect(store.getState().SHOP.billPayAccounts[network]).toEqual([]);
  expect(store.getState().SHOP.billPayPayments[network]).toEqual([]);
});
