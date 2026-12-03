jest.mock('ethers', () => {
  const {BigNumber, constants, utils} = jest.requireActual('ethers');

  return {BigNumber, constants, ethers: {BigNumber, constants, utils}, utils};
});

import configureTestStore from '@test/store';
import {BwcProvider} from '../../../../lib/bwc';
import {Network} from '../../../../constants';
import {BASE_BITPAY_URLS} from '../../../../constants/config';
import * as Sentry from '@sentry/react-native';
import {
  GetPayProDetails,
  GetPayProOptions,
  isBwcPayProVerificationFailureLog,
  pushSignaturesWithPayProFallback,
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

describe('pushSignaturesWithPayProFallback', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const INVOICE = '0x5217493257fCbF209580342E6929e20d2AC914f1';
  const APPROVE =
    '0x095ea7b30000000000000000000000005217493257fcbf209580342e6929e20d2ac914f10000000000000000000000000000000031333830363233333130303030303030';
  const PAY =
    '0xb6b4af050000000000000000000000000000000000000000000000000000000042ee66400000000000000000000000000000000000000000000000000000000053160cb9000000000000000000000000000000000000000000000000000000006aeb711a60be0c3b154f628afed0c9924e2ef63c87a6690d5b6e4736b19f309d16f52f6312010a9ca74a46f5f02d4c4d7167078bbf2420efab12bf5d3a1c564a87fa66f8000000000000000000000000000000000000000000000000000000000000001bb7eb92fc211993fb0810f50e45a5a23fbe719e055b6ad3fc48c9ce6a1c18479d725f7ea8810aeb492ad58e11b51142d977bb78adb4f3019bcfbf38e381f832da000000000000000000000000a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  const PAY_REQUOTED = PAY.replace('53160cb9', '59682f00');
  const PENDING = Symbol('pending');

  const instruction = (to: string, data: string, value: any = 0) => ({
    to,
    value,
    data,
    toAddress: to,
    amount: value,
  });
  const approve = instruction(USDC, APPROVE);
  const pay = instruction(INVOICE, PAY);
  const output = ({to, value, data}: any) => ({
    toAddress: to,
    amount: value,
    data,
    message: 'not for Sentry',
  });
  const evmTxp: any = {
    id: 'txp-1',
    payProUrl: 'https://bitpay.com/i/abc',
    chain: 'eth',
    coin: 'usdc',
    network: 'livenet',
    amount: 0,
    outputs: [output(approve), output(pay)],
  };
  const verificationError = Object.assign(
    new Error('Server response could not be verified.'),
    {name: 'bwc.ErrorSERVER_COMPROMISED'},
  );
  const signatures = ['sig'];

  const makeWallet = (instructions: any, pushResults: any[] = []) => {
    const wallet: any = {
      doNotVerifyPayPro: undefined,
      pushes: [],
      getPayProV2: jest.fn().mockResolvedValue({
        chain: 'eth',
        currency: 'USDC',
        network: 'livenet',
        instructions,
      }),
      pushSignatures: jest.fn(function (
        this: any,
        _txp: any,
        _signatures: any,
        cb: any,
      ) {
        wallet.pushes.push({
          onWallet: this === wallet,
          doNotVerifyPayPro: this.doNotVerifyPayPro,
        });
        const result = pushResults.shift();
        if (result === PENDING) {
          wallet.finishPush = () => cb(undefined, {id: 'signed'});
          return;
        }
        cb(result, result ? undefined : {id: 'signed'});
      }),
    };
    return wallet;
  };

  const sentryCall = () => (Sentry.captureException as jest.Mock).mock.calls[0];
  const sentSummary = () => sentryCall()[1].extra.summary;

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('pushes once and reports nothing when BWC accepts', async () => {
    const wallet = makeWallet([approve, pay]);

    await expect(
      pushSignaturesWithPayProFallback(wallet, evmTxp, signatures),
    ).resolves.toEqual({id: 'signed'});

    expect(wallet.pushes).toHaveLength(1);
    expect(wallet.getPayProV2).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports the changed field and pushes again without BWC PayPro check on EVM', async () => {
    const wallet = makeWallet(
      [approve, instruction(INVOICE, PAY_REQUOTED)],
      [verificationError],
    );

    await expect(
      pushSignaturesWithPayProFallback(wallet, evmTxp, signatures),
    ).resolves.toEqual({id: 'signed'});

    expect(wallet.pushes).toEqual([
      {onWallet: true, doNotVerifyPayPro: undefined},
      {onWallet: false, doNotVerifyPayPro: true},
    ]);
    expect(wallet.doNotVerifyPayPro).toBeUndefined();
    expect(sentryCall()).toEqual([
      verificationError,
      expect.objectContaining({
        fingerprint: ['paypro-verification-failed'],
        tags: {paypro: 'verification-bypassed', chain: 'eth', coin: 'usdc'},
      }),
    ]);
    expect(sentSummary()).toBe(
      [
        'Signature push rejected for PayPro proposal txp-1 (https://bitpay.com/i/abc, eth / usdc / livenet)',
        'Proposal passed to pushSignatures: approve, pay',
        'BitPay response to the diagnostic requery: approve, pay (eth / USDC / livenet)',
        'Differences (proposal → BitPay):',
        '  #2 pay.gasPrice: 1393953977 → 1500000000',
        "Outcome: signature push succeeded on retry without BWC's PayPro check (14.47 total-amount rule passed)",
      ].join('\n'),
    );
    expect(sentryCall()[1].extra.proposal).toEqual([
      {toAddress: USDC, amount: 0, data: APPROVE},
      {toAddress: INVOICE, amount: 0, data: PAY},
    ]);
  });

  it('leaves the shared wallet untouched while the retry is pending', async () => {
    const wallet = makeWallet([approve, pay], [verificationError, PENDING]);

    const push = pushSignaturesWithPayProFallback(wallet, evmTxp, signatures);
    for (let i = 0; i < 10 && !wallet.finishPush; i++) {
      await Promise.resolve();
    }

    expect(wallet.pushes[1]).toEqual({
      onWallet: false,
      doNotVerifyPayPro: true,
    });
    expect(wallet.doNotVerifyPayPro).toBeUndefined();
    wallet.finishPush();
    await expect(push).resolves.toEqual({id: 'signed'});
  });

  it('reports and rethrows the retry error when the retry is rejected', async () => {
    const retryError = new Error('retry boom');
    const wallet = makeWallet([approve, pay], [verificationError, retryError]);

    await expect(
      pushSignaturesWithPayProFallback(wallet, evmTxp, signatures),
    ).rejects.toBe(retryError);

    expect(sentSummary()).toContain(
      'Outcome: signature push rejected again on retry (retry boom)',
    );
    expect(sentryCall()[1].tags.paypro).toBe('verification-retry-failed');
  });

  it('reports a different instruction list', async () => {
    const wallet = makeWallet([pay], [verificationError]);

    await pushSignaturesWithPayProFallback(wallet, evmTxp, signatures);

    expect(sentSummary()).toContain('instructions: 2 (approve, pay) → 1 (pay)');
  });

  it('keeps blocking when the total amount differs', async () => {
    const ethTxp = {
      ...evmTxp,
      coin: 'eth',
      amount: 1000,
      outputs: [output(instruction(INVOICE, PAY, 1000))],
    };
    const wallet = makeWallet(
      [instruction(INVOICE, PAY, 2000)],
      [verificationError],
    );

    await expect(
      pushSignaturesWithPayProFallback(wallet, ethTxp, signatures),
    ).rejects.toBe(verificationError);

    expect(wallet.pushes).toHaveLength(1);
    expect(sentSummary()).toContain('#1 pay amount: 1000 → 2000');
    expect(sentSummary()).toContain('Outcome: blocked');
    expect(sentryCall()[1].tags.paypro).toBe('verification-failed');
  });

  it.each([
    ['a hex amount', '0x0', 0, 2],
    ['a large decimal string', '1000000000000000000', '1000000000000000000', 2],
    ['a missing amount', undefined, 0, 1],
    ['a decimal with a leading zero', '01', 1, 1],
    ['an unsafe number', 2 ** 53 + 2, 2 ** 53 + 2, 1],
  ])(
    'applies the total-amount rule to %s',
    async (_, instructionAmount, proposalAmount, pushes) => {
      const wallet = makeWallet(
        [
          {
            ...pay,
            value: instructionAmount,
            amount: instructionAmount,
          },
        ],
        [verificationError],
      );

      await pushSignaturesWithPayProFallback(
        wallet,
        {
          ...evmTxp,
          amount: proposalAmount,
          outputs: [output(instruction(INVOICE, PAY, proposalAmount))],
        },
        signatures,
      ).catch(() => {});

      expect(wallet.pushes).toHaveLength(pushes);
    },
  );

  it('names a calldata change the decoded arguments do not show', async () => {
    const wallet = makeWallet(
      [approve, instruction(INVOICE, `${PAY}00`)],
      [verificationError],
    );

    await pushSignaturesWithPayProFallback(wallet, evmTxp, signatures);

    expect(sentSummary()).toContain(
      '#2 pay calldata bytes: pay (292 bytes) → pay (293 bytes)',
    );
  });

  it('says when the EVM fields match BitPay', async () => {
    const wallet = makeWallet([approve, pay], [verificationError]);

    await pushSignaturesWithPayProFallback(wallet, evmTxp, signatures);

    expect(sentSummary()).toContain(
      "No differences in the EVM fields compared with BitPay's latest reply.",
    );
  });

  it('blocks and reports when BitPay cannot be asked again', async () => {
    const wallet = makeWallet([], [verificationError]);
    wallet.getPayProV2.mockRejectedValue(new Error('offline'));

    await expect(
      pushSignaturesWithPayProFallback(wallet, evmTxp, signatures),
    ).rejects.toBe(verificationError);

    expect(sentSummary()).toContain(
      'BitPay response to the diagnostic requery: unavailable (offline)',
    );
  });

  it('blocks and reports when BitPay answers without PayPro data', async () => {
    const wallet = makeWallet([], [verificationError]);
    wallet.getPayProV2.mockResolvedValue(undefined);

    await expect(
      pushSignaturesWithPayProFallback(wallet, evmTxp, signatures),
    ).rejects.toBe(verificationError);

    expect(sentSummary()).toContain('unavailable (no PayPro data)');
  });

  it('stops waiting for BitPay after the timeout', async () => {
    jest.useFakeTimers();
    const wallet = makeWallet([], [verificationError]);
    wallet.getPayProV2.mockReturnValue(new Promise(() => {}));

    const pushError = pushSignaturesWithPayProFallback(
      wallet,
      evmTxp,
      signatures,
    ).catch(e => e);
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
    jest.advanceTimersByTime(10000);

    expect(await pushError).toBe(verificationError);
    expect(sentSummary()).toContain('unavailable (no reply after 10s)');
  });

  it('keeps the report when the difference cannot be described', async () => {
    const wallet = makeWallet({}, [verificationError]);

    await expect(
      pushSignaturesWithPayProFallback(wallet, evmTxp, signatures),
    ).rejects.toBe(verificationError);

    expect(sentSummary()).toContain('Could not describe the difference:');
    expect(sentSummary()).toContain('Outcome: blocked');
  });

  it('lists the outputs and keeps blocking on UTXO chains', async () => {
    const btcTxp = {
      ...evmTxp,
      chain: 'btc',
      coin: 'btc',
      amount: 3000,
      outputs: [{toAddress: 'bc1first', amount: 3000}],
    };
    const wallet = makeWallet(
      [
        {
          amount: 3000,
          outputs: [
            {address: 'bc1first', amount: 1000},
            {address: 'bc1second', amount: 2000},
          ],
        },
      ],
      [verificationError],
    );

    await expect(
      pushSignaturesWithPayProFallback(wallet, btcTxp, signatures),
    ).rejects.toBe(verificationError);

    expect(wallet.pushes).toHaveLength(1);
    expect(sentSummary()).toContain(
      'Field-by-field comparison is only done for EVM chains.',
    );
    expect(sentryCall()[1].extra.bitpayRequery).toEqual([
      {toAddress: 'bc1first', amount: 1000},
      {toAddress: 'bc1second', amount: 2000},
    ]);
  });

  it.each([
    [
      'a proposal without PayPro',
      {...evmTxp, payProUrl: undefined},
      verificationError,
    ],
    ['another error', evmTxp, new Error('boom')],
  ])('rethrows %s without reporting', async (_, txp, pushErr) => {
    const wallet = makeWallet([approve, pay], [pushErr]);

    await expect(
      pushSignaturesWithPayProFallback(wallet, txp, signatures),
    ).rejects.toBe(pushErr);

    expect(wallet.pushes).toHaveLength(1);
    expect(wallet.getPayProV2).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});

describe('isBwcPayProVerificationFailureLog', () => {
  it.each([
    [
      '[TXP txp-1] PayPro verification failed: ETH outputs do not match PayPro instructions',
      true,
    ],
    [
      '[TXP txp-1] prePublishRaw is not bound to this proposal; possible server tampering',
      false,
    ],
  ])('%s → %s', (message, expected) => {
    expect(isBwcPayProVerificationFailureLog(message)).toBe(expected);
  });
});
