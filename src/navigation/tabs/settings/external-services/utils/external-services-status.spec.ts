import {BwcProvider} from '../../../../../lib/bwc';
import {
  BanxaPaymentData,
  MoonpayPaymentData,
} from '../../../../../store/buy-crypto/buy-crypto.models';
import {MoonpaySellOrderData} from '../../../../../store/sell-crypto/models/moonpay-sell.models';
import {
  banxaHistoryInfo,
  HistoryOrderInfo,
  isMoonpayOrderFinal,
  moonpayHistoryInfo,
  moonpaySellHistoryInfo,
  refreshPendingOrders,
} from './external-services-status';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

describe('refreshPendingOrders', () => {
  // The module remembers when each order was last refreshed and until when
  // requests are rate limited. Each test starts a day after the previous one
  // and uses its own history, so none of that carries over.
  let start = Date.UTC(2026, 11, 10);
  let now: number;
  let historyCount = 0;
  let history: string;

  beforeEach(() => {
    start += DAY;
    now = start;
    history = `test-${++historyCount}`;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const order = (
    id: string,
    overrides: Partial<HistoryOrderInfo> = {},
  ): HistoryOrderInfo => ({
    id,
    createdOn: start - MINUTE,
    status: 'pending',
    paymentMethod: 'creditCard',
    refreshable: true,
    ...overrides,
  });

  const run = async (
    orders: HistoryOrderInfo[],
    refresh: jest.Mock = jest.fn().mockResolvedValue(undefined),
    shouldStop: () => boolean = () => false,
    passHistory = history,
  ) => {
    await refreshPendingOrders({
      history: passHistory,
      orders,
      getInfo: o => o,
      refresh,
      shouldStop,
    });
    return refresh;
  };

  const refreshedIds = (refresh: jest.Mock) =>
    refresh.mock.calls.map(([o]: [HistoryOrderInfo]) => o.id);

  it('skips orders that are final or older than 15 days', async () => {
    const refresh = await run([
      order('recent'),
      order('final', {refreshable: false}),
      order('14-days', {createdOn: start - 14 * DAY}),
      order('16-days', {createdOn: start - 16 * DAY}),
      order('no-date', {createdOn: NaN}),
    ]);
    expect(refreshedIds(refresh)).toEqual(['recent', '14-days']);
  });

  it('gives up on checkouts that were opened and never completed', async () => {
    const refresh = await run([
      order('card-1-day', {
        status: 'paymentRequestSent',
        createdOn: start - 1 * DAY,
      }),
      order('card-3-days', {
        status: 'paymentRequestSent',
        createdOn: start - 3 * DAY,
      }),
      order('sepa-4-days', {
        status: 'paymentRequestSent',
        paymentMethod: 'sepaBankTransfer',
        createdOn: start - 4 * DAY,
      }),
      order('sepa-6-days', {
        status: 'paymentRequestSent',
        paymentMethod: 'sepaBankTransfer',
        createdOn: start - 6 * DAY,
      }),
      order('unknown-method-4-days', {
        status: 'paymentRequestSent',
        paymentMethod: undefined,
        createdOn: start - 4 * DAY,
      }),
      order('sell-3-days', {
        status: 'createdOrder',
        paymentMethod: 'debitCard',
        createdOn: start - 3 * DAY,
      }),
      order('pending-card-6-days', {createdOn: start - 6 * DAY}),
    ]);
    expect(refreshedIds(refresh)).toEqual([
      'card-1-day',
      'sepa-4-days',
      'unknown-method-4-days',
      'pending-card-6-days',
    ]);
  });

  it('refreshes at most 15 orders, newest first', async () => {
    const orders = Array.from({length: 20}, (_, i) =>
      order(`order-${i}`, {createdOn: start - (20 - i) * MINUTE}),
    );
    const refresh = await run(orders);
    expect(refreshedIds(refresh)).toEqual(
      Array.from({length: 15}, (_, i) => `order-${19 - i}`),
    );
  });

  it('passes copies of the orders', async () => {
    const original = order('a');
    const refresh = await run([original]);
    expect(refresh.mock.calls[0][0]).toEqual(original);
    expect(refresh.mock.calls[0][0]).not.toBe(original);
  });

  it('stops once the list loses focus', async () => {
    let stopped = false;
    const refresh = jest.fn().mockImplementation(async () => {
      stopped = true;
    });
    await run([order('a'), order('b')], refresh, () => stopped);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not ask again for an order refreshed in the last 3 minutes', async () => {
    const orders = [order('a')];
    expect(await run(orders)).toHaveBeenCalledTimes(1);

    now = start + 2 * MINUTE;
    expect(await run(orders)).not.toHaveBeenCalled();

    now = start + 3 * MINUTE;
    expect(await run(orders)).toHaveBeenCalledTimes(1);
  });

  it('picks up where a stopped pass left off', async () => {
    let stopped = false;
    const first = jest.fn().mockImplementation(async () => {
      stopped = true;
    });
    const orders = [
      order('a', {createdOn: start - MINUTE}),
      order('b', {createdOn: start - 2 * MINUTE}),
    ];
    await run(orders, first, () => stopped);
    expect(refreshedIds(first)).toEqual(['a']);

    expect(refreshedIds(await run(orders))).toEqual(['b']);
  });

  it('runs the passes of the same history one after the other', async () => {
    const events: string[] = [];
    let finishFirst = () => {};
    const first = jest.fn().mockImplementation(
      () =>
        new Promise<void>(resolve => {
          events.push('first started');
          finishFirst = () => {
            events.push('first finished');
            resolve();
          };
        }),
    );
    const second = jest.fn().mockImplementation(async () => {
      events.push('second started');
    });

    const firstPass = run([order('a')], first);
    const secondPass = run([order('b')], second);
    await new Promise(resolve => setImmediate(resolve));
    expect(events).toEqual(['first started']);

    finishFirst();
    await Promise.all([firstPass, secondPass]);
    expect(events).toEqual([
      'first started',
      'first finished',
      'second started',
    ]);
  });

  it('does not wait for a pass whose list lost focus', async () => {
    let stopped = false;
    const hanging = jest.fn().mockImplementation(() => new Promise(() => {}));
    void run([order('a')], hanging, () => stopped);
    await new Promise(resolve => setImmediate(resolve));
    expect(hanging).toHaveBeenCalledTimes(1);

    stopped = true;
    const refresh = await run([order('b')]);
    expect(refreshedIds(refresh)).toEqual(['b']);
  });

  it('stops every list for 5 minutes after a request is rate limited', async () => {
    const Errors = BwcProvider.getInstance().getErrors();
    const refresh = jest
      .fn()
      .mockRejectedValue(new Errors.TOO_MANY_REQUESTS_ERROR());
    await run([order('a'), order('b')], refresh);
    expect(refresh).toHaveBeenCalledTimes(1);

    const otherHistory = `${history}-other`;
    now = start + 4 * MINUTE;
    expect(
      await run([order('c')], undefined, undefined, otherHistory),
    ).not.toHaveBeenCalled();

    now = start + 5 * MINUTE;
    expect(
      await run([order('c')], undefined, undefined, otherHistory),
    ).toHaveBeenCalledTimes(1);
  });

  it('keeps going after other errors', async () => {
    const refresh = jest.fn().mockRejectedValue(new Error('Network error'));
    await run([order('a'), order('b')], refresh);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

describe('history order info', () => {
  const createdOn = Date.UTC(2026, 11, 10);

  it('treats failed MoonPay purchases as final', () => {
    const purchase = {
      external_id: 'ext',
      created_on: createdOn,
      status: 'failed',
      payment_method: 'creditCard',
    } as MoonpayPaymentData;
    expect(isMoonpayOrderFinal(purchase)).toBe(true);
    expect(moonpayHistoryInfo(purchase).refreshable).toBe(false);
    expect(
      moonpayHistoryInfo({...purchase, status: 'pending'}).refreshable,
    ).toBe(true);
  });

  it('does not refresh MoonPay sell orders canceled from the app', () => {
    const sellOrder = {
      external_id: 'ext',
      created_on: createdOn,
      status: 'bitpayCanceled',
    } as MoonpaySellOrderData;
    expect(moonpaySellHistoryInfo(sellOrder).refreshable).toBe(false);
  });

  it('does not refresh Banxa orders that are final or have no order id', () => {
    const paymentRequest = {
      external_id: 'ext',
      created_on: createdOn,
      status: 'pendingPayment',
    } as BanxaPaymentData;
    expect(banxaHistoryInfo(paymentRequest).refreshable).toBe(false);
    expect(
      banxaHistoryInfo({...paymentRequest, order_id: 'order'}).refreshable,
    ).toBe(true);
    expect(
      banxaHistoryInfo({
        ...paymentRequest,
        order_id: 'order',
        status: 'failed',
      }).refreshable,
    ).toBe(false);
  });
});
