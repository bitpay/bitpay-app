import configureTestStore from '@test/store';
import {BwcProvider} from '../../../../lib/bwc';
import {Network} from '../../../../constants';
import {BASE_BITPAY_URLS} from '../../../../constants/config';
import * as Sentry from '@sentry/react-native';
import {
  GetPayProDetails,
  GetPayProOptions,
  reportPayProVerificationFailure,
} from './paypro';

// The real BWC PayProV2 class, so the trusted domains come from BWC itself.
const PayProV2 = BwcProvider.getInstance().getPayProV2();

const REJECTED_URLS = [
  'http://bitpay.com/i/abc',
  'https://evil.com/i/abc',
  'https://www.bitpay.com/i/abc',
  'https://pay.bitpay.com/i/abc',
  'https://evilbitpay.com/i/abc',
  'https://bitpay.com.evil.com/i/abc',
  // parser differential: the RN polyfill sees bitpay.com, BWC sees evil.com
  'https://bitpay.com\\@evil.com/i/abc',
  'https://bitpay.com@evil.com/i/abc',
  'https://evil.com@bitpay.com/i/abc',
  'https://bitpay.com\t.evil.com/i/abc',
  'bitcoin:?r=https://evil.com/i/abc',
  'not a url',
  '',
];

const ACCEPTED_URLS = [
  'https://bitpay.com/i/abc',
  'https://test.bitpay.com/i/abc',
  'https://staging.bitpay.com/i/abc',
  'https://BitPay.com/i/abc',
];

describe('PayPro host check', () => {
  let getPaymentOptions: jest.SpyInstance;
  let selectPaymentOption: jest.SpyInstance;

  beforeEach(() => {
    getPaymentOptions = jest
      .spyOn(PayProV2, 'getPaymentOptions')
      .mockResolvedValue({paymentOptions: []} as any);
    selectPaymentOption = jest
      .spyOn(PayProV2, 'selectPaymentOption')
      .mockResolvedValue({instructions: []} as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const getDetails = (paymentUrl: string) =>
    GetPayProDetails({paymentUrl, coin: 'btc', chain: 'btc'});

  describe('GetPayProOptions', () => {
    it.each(REJECTED_URLS)('does not contact %j', async url => {
      const store = configureTestStore({});
      await expect(store.dispatch(GetPayProOptions(url))).rejects.toThrow(
        'This payment request does not come from BitPay',
      );
      expect(getPaymentOptions).not.toHaveBeenCalled();
    });

    it.each(ACCEPTED_URLS)('contacts %s', async url => {
      const store = configureTestStore({});
      await store.dispatch(GetPayProOptions(url));
      expect(getPaymentOptions).toHaveBeenCalledWith({paymentUrl: url});
    });
  });

  describe('GetPayProDetails', () => {
    it.each(REJECTED_URLS)('does not contact %j', async url => {
      const store = configureTestStore({});
      await expect(store.dispatch(getDetails(url))).rejects.toThrow(
        'This payment request does not come from BitPay',
      );
      expect(selectPaymentOption).not.toHaveBeenCalled();
    });

    it.each(ACCEPTED_URLS)('contacts %s', async url => {
      const store = configureTestStore({});
      await store.dispatch(getDetails(url));
      expect(selectPaymentOption).toHaveBeenCalledWith(
        expect.objectContaining({paymentUrl: url}),
      );
    });
  });

  it('accepts a domain added to the trusted keys', async () => {
    const originalKeys = PayProV2.trustedKeys;
    PayProV2.trustedKeys = {
      ...originalKeys,
      regtestKey: {domains: ['bitpay.regtest']},
    } as any;
    try {
      const store = configureTestStore({});
      await store.dispatch(GetPayProOptions('https://bitpay.regtest/i/abc'));
      expect(getPaymentOptions).toHaveBeenCalledTimes(1);
    } finally {
      PayProV2.trustedKeys = originalKeys;
    }
  });

  describe('regtest BitPay over http', () => {
    const originalKeys = PayProV2.trustedKeys;
    const originalBase = BASE_BITPAY_URLS[Network.regtest];

    beforeEach(() => {
      PayProV2.trustedKeys = {
        ...originalKeys,
        regtestKey: {domains: ['localhost']},
      } as any;
      BASE_BITPAY_URLS[Network.regtest] = 'http://localhost:8088';
    });

    afterEach(() => {
      PayProV2.trustedKeys = originalKeys;
      BASE_BITPAY_URLS[Network.regtest] = originalBase;
    });

    it('accepts http on the configured regtest host', async () => {
      const store = configureTestStore({});
      await store.dispatch(GetPayProOptions('http://localhost:8088/i/abc'));
      expect(getPaymentOptions).toHaveBeenCalledTimes(1);
    });

    it('still rejects http on any other trusted host', async () => {
      const store = configureTestStore({});
      await expect(
        store.dispatch(GetPayProOptions('http://bitpay.com/i/abc')),
      ).rejects.toThrow('This payment request does not come from BitPay');
      expect(getPaymentOptions).not.toHaveBeenCalled();
    });
  });
});

describe('reportPayProVerificationFailure', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const INVOICE = '0x5217493257fCbF209580342E6929e20d2AC914f1';
  const APPROVE =
    '0x095ea7b30000000000000000000000005217493257fcbf209580342e6929e20d2ac914f10000000000000000000000000000000031333830363233333130303030303030';
  const PAY =
    '0xb6b4af050000000000000000000000000000000000000000000000000000000042ee66400000000000000000000000000000000000000000000000000000000053160cb9000000000000000000000000000000000000000000000000000000006aeb711a60be0c3b154f628afed0c9924e2ef63c87a6690d5b6e4736b19f309d16f52f6312010a9ca74a46f5f02d4c4d7167078bbf2420efab12bf5d3a1c564a87fa66f8000000000000000000000000000000000000000000000000000000000000001bb7eb92fc211993fb0810f50e45a5a23fbe719e055b6ad3fc48c9ce6a1c18479d725f7ea8810aeb492ad58e11b51142d977bb78adb4f3019bcfbf38e381f832da000000000000000000000000a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  const PAY_REQUOTED = PAY.replace('53160cb9', '59682f00');

  const approve = {toAddress: USDC, amount: 0, data: APPROVE};
  const pay = {toAddress: INVOICE, amount: 0, data: PAY};
  const txp: any = {
    payProUrl: 'https://bitpay.com/i/abc',
    chain: 'eth',
    coin: 'usdc',
    network: 'livenet',
    outputs: [approve, pay],
  };
  const verificationError = Object.assign(
    new Error('Server response could not be verified.'),
    {name: 'bwc.ErrorSERVER_COMPROMISED'},
  );

  const report = async (instructions: any[], proposal = txp) => {
    const wallet: any = {
      getPayProV2: jest.fn().mockResolvedValue({
        chain: 'ETH',
        currency: 'USDC',
        network: 'livenet',
        instructions,
      }),
    };
    await reportPayProVerificationFailure(wallet, proposal, verificationError);
    return wallet.getPayProV2;
  };

  const sentSummary = () =>
    (Sentry.captureException as jest.Mock).mock.calls[0][1].extra.summary;

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('names each field that changed between what we built and what BitPay sent', async () => {
    await report([approve, {...pay, data: PAY_REQUOTED}]);

    expect(Sentry.captureException).toHaveBeenCalledWith(
      verificationError,
      expect.objectContaining({
        fingerprint: ['paypro-verification-failed'],
        tags: {paypro: 'verification-failed', chain: 'eth', coin: 'usdc'},
      }),
    );
    expect(sentSummary()).toBe(
      [
        'PayPro verification failed for https://bitpay.com/i/abc (eth / usdc / livenet)',
        'BitPay sent: approve, pay (ETH / USDC / livenet)',
        'We built:    approve, pay',
        'Changed (we built → BitPay sent):',
        '  #2 pay.gasPrice: 1393953977 → 1500000000',
      ].join('\n'),
    );
  });

  it('reports a different instruction list', async () => {
    await report([pay]);

    expect(sentSummary()).toContain(
      'instruction count: 2 (approve, pay) → 1 (pay)',
    );
  });

  it('says when the PayPro instructions did not change', async () => {
    await report([approve, pay]);

    expect(sentSummary()).toContain(
      'No change in the PayPro instructions: the failure came from another check',
    );
  });

  it.each([
    [
      'a proposal without PayPro',
      {...txp, payProUrl: undefined},
      verificationError,
    ],
    ['another error', txp, new Error('boom')],
  ])('ignores %s', async (_, proposal, err) => {
    const wallet: any = {getPayProV2: jest.fn()};

    await reportPayProVerificationFailure(wallet, proposal, err as Error);

    expect(wallet.getPayProV2).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
