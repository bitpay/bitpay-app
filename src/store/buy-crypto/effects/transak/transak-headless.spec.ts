import {Wallet} from '../../../wallet/wallet.models';
import {TransakHeadlessGetQuoteRequestData} from '../../buy-crypto.models';
import {
  forgetTransakHeadlessUserAuth,
  getTransakHeadlessCustomerMessage,
  getTransakHeadlessTokenExpiresAt,
  isTransakHeadlessKycApproved,
  isTransakHeadlessKycSessionExpired,
  isTransakHeadlessOverLimit,
  prepareTransakHeadlessCheckout,
  refreshTransakHeadlessUserAuthIfNeeded,
  renewTransakHeadlessKycSession,
  shouldRefreshTransakHeadlessUserAuth,
  TransakHeadlessError,
  transakHeadlessGetOrderQuote,
  transakHeadlessGetQuoteAndKyc,
  transakHeadlessSendOtp,
  TransakHeadlessUnavailableError,
} from './transak-headless';

const quoteRequestData: TransakHeadlessGetQuoteRequestData = {
  env: 'sandbox',
  fiatCurrency: 'EUR',
  cryptoCurrency: 'ETH',
  network: 'ethereum',
  paymentMethod: 'credit_debit_card',
  fiatAmount: 100,
  partnerCustomerId: 'wallet-id',
  partnerOrderId: 'external-id',
};

const quote = {
  quoteId: 'quote-id',
  conversionPrice: 0.0003,
  fiatAmount: 100,
  cryptoAmount: 0.03,
  totalFee: 5,
  network: 'ethereum',
  termsIds: [],
};

const ok = (data: any) => Promise.resolve({body: {data}});

const createWallet = (overrides: {[method: string]: jest.Mock} = {}) => {
  const wallet = {
    transakHeadlessSendOtp: jest.fn(),
    transakHeadlessGetQuote: jest.fn(() => ok(quote)),
    transakHeadlessGetKycRequirement: jest.fn(() =>
      ok({
        status: 'APPROVED',
        kycType: 'STANDARD',
        isAllowedToPlaceOrder: true,
      }),
    ),
    transakHeadlessGetUserLimits: jest.fn(() =>
      ok({
        limits: {1: 500, 30: 1000, 365: 2000},
        remaining: {1: 500, 30: 1000, 365: 2000},
        exceeded: {1: false, 30: false, 365: false},
      }),
    ),
    transakHeadlessGetActiveOrders: jest.fn(() => ok([])),
    transakHeadlessCancelOrder: jest.fn(() => ok({status: 'CANCELLED'})),
    transakHeadlessCreateKycSession: jest.fn(() =>
      ok({sessionId: 'kyc-session-id'}),
    ),
    transakHeadlessGetSavedCards: jest.fn(() =>
      ok({
        paymentInstruments: {
          credit_debit_card: {
            cards: [{paymentIdentifierId: 'card-id', last4: '1234'}],
          },
        },
      }),
    ),
    ...overrides,
  };
  return wallet as unknown as Wallet & typeof wallet;
};

describe('Transak headless responses', () => {
  it('returns the data of a successful response', async () => {
    const wallet = createWallet({
      transakHeadlessSendOtp: jest.fn(() => ok({stateToken: 'state-token'})),
    });
    await expect(
      transakHeadlessSendOtp(wallet, {env: 'sandbox', email: 'a@b.com'}),
    ).resolves.toEqual({stateToken: 'state-token'});
  });

  it('turns a Transak error body into a TransakHeadlessError', async () => {
    const wallet = createWallet({
      transakHeadlessSendOtp: jest.fn(() =>
        Promise.resolve({
          body: {
            error: {
              statusCode: 422,
              message: 'KYC not approved',
              errorCode: 6002,
            },
          },
        }),
      ),
    });
    const promise = transakHeadlessSendOtp(wallet, {
      env: 'sandbox',
      email: 'a@b.com',
    });
    await expect(promise).rejects.toBeInstanceOf(TransakHeadlessError);
    await expect(promise).rejects.toMatchObject({
      statusCode: 422,
      errorCode: 6002,
      message: 'KYC not approved',
    });
  });

  it('turns a top level error status into a TransakHeadlessError', async () => {
    const wallet = createWallet({
      transakHeadlessSendOtp: jest.fn(() =>
        Promise.resolve({body: {statusCode: 401, message: 'Unauthorized'}}),
      ),
    });
    await expect(
      transakHeadlessSendOtp(wallet, {env: 'sandbox', email: 'a@b.com'}),
    ).rejects.toMatchObject({statusCode: 401});
  });
});

describe('transakHeadlessGetOrderQuote', () => {
  it('requests the quote as the user', async () => {
    const wallet = createWallet();
    await transakHeadlessGetOrderQuote(wallet, quoteRequestData, 'user-token');
    expect(wallet.transakHeadlessGetQuote).toHaveBeenCalledWith({
      ...quoteRequestData,
      userAccessToken: 'user-token',
    });
    expect(wallet.transakHeadlessGetKycRequirement).toHaveBeenCalledWith({
      env: 'sandbox',
      userAccessToken: 'user-token',
      quoteId: 'quote-id',
    });
  });

  it('reads the KYC status from data.kyc.status', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({kyc: {status: 'APPROVED', type: 'SIMPLE'}}),
      ),
    });
    await expect(
      transakHeadlessGetOrderQuote(wallet, quoteRequestData, 'user-token'),
    ).resolves.toMatchObject({quote: {quoteId: 'quote-id'}});
  });

  it('prefers data.kyc.status over data.status', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'APPROVED', kyc: {status: 'SUBMITTED'}}),
      ),
    });
    await expect(
      transakHeadlessGetOrderQuote(wallet, quoteRequestData, 'user-token'),
    ).rejects.toBeInstanceOf(TransakHeadlessUnavailableError);
  });

  it('rejects a KYC that is not approved even if Transak allows the order', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({
          status: 'NOT_SUBMITTED',
          kycType: 'SIMPLE',
          isAllowedToPlaceOrder: true,
        }),
      ),
    });
    await expect(
      transakHeadlessGetOrderQuote(wallet, quoteRequestData, 'user-token'),
    ).rejects.toThrow('kyc: NOT_SUBMITTED (SIMPLE)');
  });

  it('rejects an approved KYC that is not allowed to place the order', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'APPROVED', isAllowedToPlaceOrder: false}),
      ),
    });
    await expect(
      transakHeadlessGetOrderQuote(wallet, quoteRequestData, 'user-token'),
    ).rejects.toBeInstanceOf(TransakHeadlessUnavailableError);
  });

  it('rejects a quote with disclaimers the app cannot show', async () => {
    const wallet = createWallet({
      transakHeadlessGetQuote: jest.fn(() =>
        ok({...quote, termsIds: ['MICA_EEA_BUY', 'NEW_DISCLAIMER']}),
      ),
    });
    await expect(
      transakHeadlessGetOrderQuote(wallet, quoteRequestData, 'user-token'),
    ).rejects.toThrow('terms: NEW_DISCLAIMER');
    expect(wallet.transakHeadlessGetKycRequirement).not.toHaveBeenCalled();
  });
});

describe('transakHeadlessGetQuoteAndKyc', () => {
  it('returns a KYC that is not approved without rejecting it', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'NOT_SUBMITTED', isAllowedToPlaceOrder: false}),
      ),
    });
    await expect(
      transakHeadlessGetQuoteAndKyc(wallet, quoteRequestData, 'user-token'),
    ).resolves.toEqual({
      quote,
      kyc: {status: 'NOT_SUBMITTED', isAllowedToPlaceOrder: false},
    });
  });
});

describe('isTransakHeadlessKycApproved', () => {
  it('is approved only when Transak also allows the order', () => {
    expect(
      isTransakHeadlessKycApproved({
        status: 'APPROVED',
        isAllowedToPlaceOrder: true,
      }),
    ).toBe(true);
    expect(isTransakHeadlessKycApproved({kyc: {status: 'APPROVED'}})).toBe(
      true,
    );
    expect(
      isTransakHeadlessKycApproved({
        status: 'APPROVED',
        isAllowedToPlaceOrder: false,
      }),
    ).toBe(false);
    expect(isTransakHeadlessKycApproved({status: 'SUBMITTED'})).toBe(false);
    expect(isTransakHeadlessKycApproved(undefined)).toBe(false);
  });
});

describe('isTransakHeadlessOverLimit', () => {
  it('is over the limit when a period is exceeded', () => {
    expect(
      isTransakHeadlessOverLimit({exceeded: {1: false, 30: true}}, 10),
    ).toBe(true);
  });

  it('is over the limit when the amount is above what remains', () => {
    expect(isTransakHeadlessOverLimit({remaining: {1: 50, 30: 500}}, 100)).toBe(
      true,
    );
  });

  it('is within the limit otherwise', () => {
    expect(
      isTransakHeadlessOverLimit(
        {remaining: {1: 500, 30: 500}, exceeded: {1: false, 30: false}},
        100,
      ),
    ).toBe(false);
  });
});

describe('prepareTransakHeadlessCheckout', () => {
  it('is ready with the quote and the saved cards', async () => {
    const wallet = createWallet();
    const preparation = await prepareTransakHeadlessCheckout(
      wallet,
      quoteRequestData,
      'user-token',
    );
    expect(preparation).toMatchObject({
      status: 'ready',
      quote: {quoteId: 'quote-id'},
      savedCards: [{paymentIdentifierId: 'card-id', last4: '1234'}],
    });
    expect(wallet.transakHeadlessGetUserLimits).toHaveBeenCalledWith({
      env: 'sandbox',
      userAccessToken: 'user-token',
      kycType: 'STANDARD',
      fiatCurrency: 'EUR',
      paymentCategory: 'credit_debit_card',
    });
  });

  it('checks the Apple Pay limits and skips the saved cards', async () => {
    const wallet = createWallet();
    const preparation = await prepareTransakHeadlessCheckout(
      wallet,
      {...quoteRequestData, paymentMethod: 'apple_pay'},
      'user-token',
    );
    expect(preparation).toMatchObject({status: 'ready', savedCards: []});
    expect(wallet.transakHeadlessGetQuote).toHaveBeenCalledWith(
      expect.objectContaining({paymentMethod: 'apple_pay'}),
    );
    expect(wallet.transakHeadlessGetUserLimits).toHaveBeenCalledWith(
      expect.objectContaining({paymentCategory: 'apple_pay'}),
    );
    expect(wallet.transakHeadlessGetSavedCards).not.toHaveBeenCalled();
  });

  it('is unavailable when the KYC is not approved', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'ADDITIONAL_FORMS_REQUIRED', isAllowedToPlaceOrder: true}),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token'),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'kyc: ADDITIONAL_FORMS_REQUIRED (-)',
    });
  });

  it('does not create a KYC session when headless KYC is not allowed', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'NOT_SUBMITTED', kycType: 'SIMPLE'}),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token'),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'kyc: NOT_SUBMITTED (SIMPLE)',
    });
    expect(wallet.transakHeadlessCreateKycSession).not.toHaveBeenCalled();
  });

  it.each(['NOT_SUBMITTED', 'ADDITIONAL_FORMS_REQUIRED'])(
    'creates a KYC session when the KYC is %s',
    async status => {
      const wallet = createWallet({
        transakHeadlessGetKycRequirement: jest.fn(() =>
          ok({status, isAllowedToPlaceOrder: false}),
        ),
      });
      await expect(
        prepareTransakHeadlessCheckout(
          wallet,
          {...quoteRequestData, paymentMethod: 'apple_pay'},
          'user-token',
          {kycSession: {colorMode: 'DARK'}},
        ),
      ).resolves.toEqual({status: 'kyc', sessionId: 'kyc-session-id'});
      expect(wallet.transakHeadlessCreateKycSession).toHaveBeenCalledWith({
        env: 'sandbox',
        userAccessToken: 'user-token',
        quoteId: 'quote-id',
        config: {colorMode: 'DARK'},
      });
      expect(wallet.transakHeadlessGetUserLimits).not.toHaveBeenCalled();
      expect(wallet.transakHeadlessGetActiveOrders).not.toHaveBeenCalled();
    },
  );

  it.each(['SUBMITTED', 'REJECTED'])(
    'goes to the widget without a KYC session when the KYC is %s',
    async status => {
      const wallet = createWallet({
        transakHeadlessGetKycRequirement: jest.fn(() =>
          ok({status, kycType: 'STANDARD'}),
        ),
      });
      await expect(
        prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
          kycSession: {colorMode: 'LIGHT'},
        }),
      ).resolves.toEqual({
        status: 'unavailable',
        reason: `kyc: ${status} (STANDARD)`,
      });
      expect(wallet.transakHeadlessCreateKycSession).not.toHaveBeenCalled();
    },
  );

  it('goes to the widget when an approved KYC cannot place the order', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'APPROVED', isAllowedToPlaceOrder: false}),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        kycSession: {colorMode: 'LIGHT'},
      }),
    ).resolves.toEqual({status: 'unavailable', reason: 'kyc: APPROVED (-)'});
    expect(wallet.transakHeadlessCreateKycSession).not.toHaveBeenCalled();
  });

  it('is unavailable when the KYC session cannot be created', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'NOT_SUBMITTED'}),
      ),
      transakHeadlessCreateKycSession: jest.fn(() =>
        Promise.resolve({
          body: {
            error: {
              statusCode: 422,
              errorCode: 6003,
              message: 'This feature is not enabled for your account.',
            },
          },
        }),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        kycSession: {colorMode: 'LIGHT'},
      }),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: '422/6003: This feature is not enabled for your account.',
    });
  });

  it('is unavailable when Transak returns no KYC session', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'NOT_SUBMITTED'}),
      ),
      transakHeadlessCreateKycSession: jest.fn(() => ok({})),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        kycSession: {colorMode: 'LIGHT'},
      }),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'kyc session: no sessionId',
    });
  });

  it('is unauthorized when Transak rejects the session', async () => {
    const wallet = createWallet({
      transakHeadlessGetQuote: jest.fn(() =>
        Promise.resolve({
          body: {error: {statusCode: 401, message: 'Unauthorized'}},
        }),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token'),
    ).resolves.toEqual({status: 'unauthorized'});
  });

  it('is unavailable when the amount is over the user limits', async () => {
    const wallet = createWallet({
      transakHeadlessGetUserLimits: jest.fn(() =>
        ok({remaining: {1: 50, 30: 1000, 365: 2000}}),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token'),
    ).resolves.toEqual({status: 'unavailable', reason: 'limits: exceeded'});
  });

  it('goes on if the user limits cannot be read', async () => {
    const wallet = createWallet({
      transakHeadlessGetUserLimits: jest.fn(() =>
        Promise.reject(new Error('Network error')),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token'),
    ).resolves.toMatchObject({status: 'ready'});
  });

  it('is unavailable without cancelling when another active order exists', async () => {
    const wallet = createWallet({
      transakHeadlessGetActiveOrders: jest.fn(() =>
        ok([{orderId: 'widget-order', status: 'AWAITING_PAYMENT_FROM_USER'}]),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        ownOrderIds: ['headless-order'],
      }),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'active order: widget-order',
    });
    expect(wallet.transakHeadlessCancelOrder).not.toHaveBeenCalled();
  });

  it('is unavailable without cancelling its own order once it is not awaiting payment', async () => {
    const wallet = createWallet({
      transakHeadlessGetActiveOrders: jest.fn(() =>
        ok([{orderId: 'headless-order', status: 'PROCESSING'}]),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        ownOrderIds: ['headless-order'],
      }),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'active order: headless-order',
    });
    expect(wallet.transakHeadlessCancelOrder).not.toHaveBeenCalled();
  });

  it('cancels its own abandoned order and goes on', async () => {
    const onOwnOrderCancelled = jest.fn();
    const wallet = createWallet({
      transakHeadlessGetActiveOrders: jest.fn(() =>
        ok([{orderId: 'headless-order', status: 'AWAITING_PAYMENT_FROM_USER'}]),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        ownOrderIds: ['headless-order'],
        onOwnOrderCancelled,
      }),
    ).resolves.toMatchObject({status: 'ready'});
    expect(wallet.transakHeadlessCancelOrder).toHaveBeenCalledWith({
      env: 'sandbox',
      userAccessToken: 'user-token',
      orderId: 'headless-order',
      cancelReason: 'cancel',
    });
    expect(onOwnOrderCancelled).toHaveBeenCalledWith(
      'headless-order',
      'CANCELLED',
    );
  });

  it('is unavailable when its own abandoned order cannot be cancelled', async () => {
    const wallet = createWallet({
      transakHeadlessGetActiveOrders: jest.fn(() =>
        ok([{orderId: 'headless-order', status: 'AWAITING_PAYMENT_FROM_USER'}]),
      ),
      transakHeadlessCancelOrder: jest.fn(() =>
        Promise.resolve({
          body: {error: {statusCode: 400, message: 'Invalid Order id'}},
        }),
      ),
    });
    await expect(
      prepareTransakHeadlessCheckout(wallet, quoteRequestData, 'user-token', {
        ownOrderIds: ['headless-order'],
      }),
    ).resolves.toMatchObject({status: 'unavailable'});
  });
});

describe('isTransakHeadlessKycSessionExpired', () => {
  it('is expired when the quote of the session is gone', () => {
    expect(
      isTransakHeadlessKycSessionExpired({
        code: 'STEP_SUBMIT_FAILED',
        message: 'Quote not found',
      }),
    ).toBe(true);
  });

  it('is expired when the session cannot be loaded', () => {
    expect(
      isTransakHeadlessKycSessionExpired({code: 'CONFIG_LOAD_FAILED'}),
    ).toBe(true);
  });

  it('is not expired for a step the customer can retry', () => {
    expect(
      isTransakHeadlessKycSessionExpired({
        code: 'STEP_SUBMIT_FAILED',
        message: 'Invalid postal code',
      }),
    ).toBe(false);
    expect(
      isTransakHeadlessKycSessionExpired({code: 'STEP_SUBMIT_FAILED'}),
    ).toBe(false);
  });
});

describe('renewTransakHeadlessKycSession', () => {
  it('creates a KYC session with a new quote', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'ADDITIONAL_FORMS_REQUIRED'}),
      ),
    });
    await expect(
      renewTransakHeadlessKycSession(
        wallet,
        quoteRequestData,
        'user-token',
        'DARK',
      ),
    ).resolves.toEqual({status: 'kyc', sessionId: 'kyc-session-id'});
    expect(wallet.transakHeadlessGetQuote).toHaveBeenCalledTimes(1);
    expect(wallet.transakHeadlessCreateKycSession).toHaveBeenCalledWith({
      env: 'sandbox',
      userAccessToken: 'user-token',
      quoteId: 'quote-id',
      config: {colorMode: 'DARK'},
    });
  });

  it('is approved without a KYC session once Transak approves the KYC', async () => {
    const wallet = createWallet();
    await expect(
      renewTransakHeadlessKycSession(
        wallet,
        quoteRequestData,
        'user-token',
        'LIGHT',
      ),
    ).resolves.toEqual({status: 'approved'});
    expect(wallet.transakHeadlessCreateKycSession).not.toHaveBeenCalled();
  });

  it('is unavailable when the KYC has no forms left to fill in', async () => {
    const wallet = createWallet({
      transakHeadlessGetKycRequirement: jest.fn(() =>
        ok({status: 'SUBMITTED', kycType: 'STANDARD'}),
      ),
    });
    await expect(
      renewTransakHeadlessKycSession(
        wallet,
        quoteRequestData,
        'user-token',
        'LIGHT',
      ),
    ).resolves.toEqual({
      status: 'unavailable',
      reason: 'kyc: SUBMITTED (STANDARD)',
    });
    expect(wallet.transakHeadlessCreateKycSession).not.toHaveBeenCalled();
  });

  it('rejects when Transak rejects the session', async () => {
    const wallet = createWallet({
      transakHeadlessGetQuote: jest.fn(() =>
        Promise.resolve({
          body: {error: {statusCode: 401, message: 'Unauthorized'}},
        }),
      ),
    });
    await expect(
      renewTransakHeadlessKycSession(
        wallet,
        quoteRequestData,
        'user-token',
        'LIGHT',
      ),
    ).rejects.toBeInstanceOf(TransakHeadlessError);
  });
});

describe('getTransakHeadlessCustomerMessage', () => {
  it("shows Transak's reason for a client error", () => {
    expect(
      getTransakHeadlessCustomerMessage(
        new TransakHeadlessError(
          'Minimum amount should be more than 30',
          422,
          4013,
        ),
      ),
    ).toBe('Minimum amount should be more than 30');
  });

  it('hides auth and server errors', () => {
    expect(
      getTransakHeadlessCustomerMessage(
        new TransakHeadlessError('Invalid token', 401, 1002),
      ),
    ).toBeUndefined();
    expect(
      getTransakHeadlessCustomerMessage(
        new TransakHeadlessError('Something went wrong', 500, 4021),
      ),
    ).toBeUndefined();
  });

  it('hides SDK codes, generic texts and other errors', () => {
    expect(
      getTransakHeadlessCustomerMessage(
        new TransakHeadlessError('PAYMENT_CAPTURE_FAILED'),
      ),
    ).toBeUndefined();
    expect(
      getTransakHeadlessCustomerMessage(
        new TransakHeadlessError('Request failed with status code 400', 400),
      ),
    ).toBeUndefined();
    expect(
      getTransakHeadlessCustomerMessage(new Error('network')),
    ).toBeUndefined();
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;

const tokenWithExp = (expSeconds: number): string =>
  [
    'header',
    Buffer.from(JSON.stringify({exp: expSeconds}))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/[=]+$/, ''),
    'signature',
  ].join('.');

describe('shouldRefreshTransakHeadlessUserAuth', () => {
  const now = 1_800_000_000_000;
  const userAuth = (expiresAt: number) => ({
    accessToken: 'token',
    expiresAt,
    email: 'user@example.com',
  });

  it('refreshes during the last week of the session', () => {
    expect(
      shouldRefreshTransakHeadlessUserAuth(userAuth(now + 3 * DAY_MS), now),
    ).toBe(true);
  });

  it('does not refresh a recent or an expired session', () => {
    expect(
      shouldRefreshTransakHeadlessUserAuth(userAuth(now + 20 * DAY_MS), now),
    ).toBe(false);
    expect(
      shouldRefreshTransakHeadlessUserAuth(userAuth(now - DAY_MS), now),
    ).toBe(false);
    expect(shouldRefreshTransakHeadlessUserAuth(undefined, now)).toBe(false);
  });
});

describe('getTransakHeadlessTokenExpiresAt', () => {
  it("reads the token's exp claim", () => {
    expect(getTransakHeadlessTokenExpiresAt(tokenWithExp(1_900_000_000))).toBe(
      1_900_000_000_000,
    );
  });

  it('is undefined for a token it cannot read', () => {
    expect(getTransakHeadlessTokenExpiresAt('not-a-jwt')).toBeUndefined();
    expect(getTransakHeadlessTokenExpiresAt('a.b.c')).toBeUndefined();
  });
});

describe('refreshTransakHeadlessUserAuthIfNeeded', () => {
  const run = (
    wallet: Wallet,
    stored: {accessToken: string; expiresAt: number; email: string},
  ) => {
    const dispatch = jest.fn();
    const getState = () =>
      ({
        BUY_CRYPTO: {tokens: {transakHeadlessUser: {sandbox: stored}}},
      } as any);
    return {
      dispatch,
      result: refreshTransakHeadlessUserAuthIfNeeded(wallet, 'sandbox')(
        dispatch,
        getState,
        undefined,
      ),
    };
  };

  it('saves a refreshed session that lasts longer', async () => {
    const newExp = Math.floor((Date.now() + 30 * DAY_MS) / 1000);
    const wallet = createWallet({
      transakHeadlessRefreshToken: jest.fn(() =>
        ok({accessToken: tokenWithExp(newExp)}),
      ),
    });
    const stored = {
      accessToken: 'old-token',
      expiresAt: Date.now() + 2 * DAY_MS,
      email: 'user@example.com',
    };
    const {dispatch, result} = run(wallet, stored);

    const renewed = await result;

    expect(renewed).toEqual({
      ...stored,
      accessToken: tokenWithExp(newExp),
      expiresAt: newExp * 1000,
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {env: 'sandbox', userAuth: renewed},
      }),
    );
  });

  it('keeps the current session when the refresh fails', async () => {
    const wallet = createWallet({
      transakHeadlessRefreshToken: jest.fn(() =>
        Promise.reject(new Error('network')),
      ),
    });
    const stored = {
      accessToken: 'old-token',
      expiresAt: Date.now() + 2 * DAY_MS,
      email: 'user@example.com',
    };
    const {dispatch, result} = run(wallet, stored);

    expect(await result).toBe(stored);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not restore a session removed while refreshing', async () => {
    const newExp = Math.floor((Date.now() + 30 * DAY_MS) / 1000);
    const stored = {
      accessToken: 'old-token',
      expiresAt: Date.now() + 2 * DAY_MS,
      email: 'user@example.com',
    };
    let current: typeof stored | undefined = stored;
    const wallet = createWallet({
      transakHeadlessRefreshToken: jest.fn(() => {
        current = undefined;
        return ok({accessToken: tokenWithExp(newExp)});
      }),
    });
    const dispatch = jest.fn();
    const getState = () =>
      ({
        BUY_CRYPTO: {tokens: {transakHeadlessUser: {sandbox: current}}},
      } as any);

    await refreshTransakHeadlessUserAuthIfNeeded(wallet, 'sandbox')(
      dispatch,
      getState,
      undefined,
    );

    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not refresh a session far from expiring', async () => {
    const refresh = jest.fn();
    const wallet = createWallet({transakHeadlessRefreshToken: refresh});
    const stored = {
      accessToken: 'token',
      expiresAt: Date.now() + 20 * DAY_MS,
      email: 'user@example.com',
    };

    expect(await run(wallet, stored).result).toBe(stored);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('forgetTransakHeadlessUserAuth', () => {
  const run = (storedAccessToken: string, rejectedAccessToken: string) => {
    const dispatch = jest.fn();
    const getState = () =>
      ({
        BUY_CRYPTO: {
          tokens: {
            transakHeadlessUser: {
              sandbox: {
                accessToken: storedAccessToken,
                expiresAt: Date.now() + DAY_MS,
                email: 'user@example.com',
              },
            },
          },
        },
      } as any);
    forgetTransakHeadlessUserAuth('sandbox', rejectedAccessToken)(
      dispatch,
      getState,
      undefined,
    );
    return dispatch;
  };

  it('clears the stored session when its token was rejected', () => {
    expect(run('token', 'token')).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: {env: 'sandbox', userAuth: undefined},
      }),
    );
  });

  it('keeps a session the customer signed in to again', () => {
    expect(run('new-token', 'old-token')).not.toHaveBeenCalled();
  });
});
