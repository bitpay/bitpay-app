import {
  getMoonpayEmbeddedCheckFallbackReason,
  getMoonpayEmbeddedDisabledReason,
  getMoonpayEmbeddedUnavailableReason,
  getMoonpayUnavailableReason,
  isMoonpayEmbeddedPaymentMethodEnabled,
  isMoonpayEmbeddedPaymentMethodKey,
} from './moonpay-utils';
import {BuyCryptoConfig} from '../../../../store/external-services/external-services.types';

const allSupported = {
  applePaySupported: true,
  googlePaySupported: true,
  sepaHeadlessSupported: true,
};

describe('getMoonpayEmbeddedUnavailableReason', () => {
  it('gives no reason when the method can run embedded', () => {
    expect(
      getMoonpayEmbeddedUnavailableReason('creditCard', undefined),
    ).toBeUndefined();
    expect(
      getMoonpayEmbeddedUnavailableReason('debitCard', {}, allSupported),
    ).toBeUndefined();
    expect(
      getMoonpayEmbeddedUnavailableReason('applePay', {}, allSupported),
    ).toBeUndefined();
    expect(
      getMoonpayEmbeddedUnavailableReason('googlePay', {}, allSupported),
    ).toBeUndefined();
    expect(
      getMoonpayEmbeddedUnavailableReason('sepaBankTransfer', {}, allSupported),
    ).toBeUndefined();
  });

  it('tells why the method cannot run embedded', () => {
    expect(
      getMoonpayEmbeddedUnavailableReason(
        'creditCard',
        {moonpay: {config: {embeddedBuyDisabled: true}}},
        allSupported,
      ),
    ).toBe('embedded disabled');
    expect(
      getMoonpayEmbeddedUnavailableReason(
        'creditCard',
        {moonpay: {config: {paymentMethods: {cardEmbedded: {disabled: true}}}}},
        allSupported,
      ),
    ).toBe('payment method disabled');
    expect(getMoonpayEmbeddedUnavailableReason('applePay', {})).toBe(
      'wallet not supported',
    );
    expect(getMoonpayEmbeddedUnavailableReason('googlePay', {})).toBe(
      'wallet not supported',
    );
    expect(getMoonpayEmbeddedUnavailableReason('sepaBankTransfer', {})).toBe(
      'sepa requires widget',
    );
    expect(
      getMoonpayEmbeddedUnavailableReason('paypal', {}, allSupported),
    ).toBe('unsupported payment method');
  });
});

describe('isMoonpayEmbeddedPaymentMethodEnabled', () => {
  it('is enabled only when there is no reason against it', () => {
    const config: BuyCryptoConfig = {
      moonpay: {
        config: {
          paymentMethods: {
            applePayEmbedded: {disabled: true},
            sepaEmbedded: {disabled: true},
          },
        },
      },
    };
    expect(
      isMoonpayEmbeddedPaymentMethodEnabled('creditCard', config, {}),
    ).toBe(true);
    expect(
      isMoonpayEmbeddedPaymentMethodEnabled('googlePay', config, allSupported),
    ).toBe(true);
    expect(
      isMoonpayEmbeddedPaymentMethodEnabled('applePay', config, allSupported),
    ).toBe(false);
    expect(
      isMoonpayEmbeddedPaymentMethodEnabled(
        'sepaBankTransfer',
        config,
        allSupported,
      ),
    ).toBe(false);
    expect(
      isMoonpayEmbeddedPaymentMethodEnabled('googlePay', config, {
        googlePaySupported: false,
      }),
    ).toBe(false);
    expect(
      isMoonpayEmbeddedPaymentMethodEnabled('venmo', config, allSupported),
    ).toBe(false);
  });
});

describe('isMoonpayEmbeddedPaymentMethodKey', () => {
  it('only accepts the methods the embedded flow supports', () => {
    expect(isMoonpayEmbeddedPaymentMethodKey('applePay')).toBe(true);
    expect(isMoonpayEmbeddedPaymentMethodKey('debitCard')).toBe(true);
    expect(isMoonpayEmbeddedPaymentMethodKey('sepaBankTransfer')).toBe(true);
    expect(isMoonpayEmbeddedPaymentMethodKey('paypal')).toBe(false);
    expect(isMoonpayEmbeddedPaymentMethodKey(undefined)).toBe(false);
  });
});

describe('getMoonpayEmbeddedDisabledReason', () => {
  const base = {
    country: 'US',
    customerId: 'eid',
    buyCryptoConfig: {} as BuyCryptoConfig,
    configLoaded: true,
    support: {applePaySupported: true},
  };

  it('gives no reason when embedded can be used', () => {
    expect(getMoonpayEmbeddedDisabledReason(base)).toBeUndefined();
    expect(
      getMoonpayEmbeddedDisabledReason({
        ...base,
        buyCryptoConfig: {moonpay: {config: {embeddedBuyDisabled: true}}},
        configLoaded: false,
      }),
    ).toBeUndefined();
  });

  it('tells why embedded cannot be used', () => {
    expect(
      getMoonpayEmbeddedDisabledReason({...base, country: undefined}),
    ).toBe('unknown country');
    expect(getMoonpayEmbeddedDisabledReason({...base, country: 'GB'})).toBe(
      'unsupported country',
    );
    expect(
      getMoonpayEmbeddedDisabledReason({...base, customerId: undefined}),
    ).toBe('no customer id');
    expect(
      getMoonpayEmbeddedDisabledReason({
        ...base,
        buyCryptoConfig: {moonpay: {config: {embeddedBuyDisabled: true}}},
      }),
    ).toBe('embedded disabled');
    expect(
      getMoonpayEmbeddedDisabledReason({
        ...base,
        buyCryptoConfig: {
          moonpay: {
            config: {
              paymentMethods: {
                applePayEmbedded: {disabled: true},
                googlePayEmbedded: {disabled: true},
                cardEmbedded: {disabled: true},
                sepaEmbedded: {disabled: true},
              },
            },
          },
        },
      }),
    ).toBe('no embedded payment method');
  });
});

describe('getMoonpayUnavailableReason', () => {
  it('keeps the reasons MoonPay documents and maps the rest to generic', () => {
    expect(getMoonpayUnavailableReason('unsupportedRegion')).toBe(
      'unsupportedRegion',
    );
    expect(getMoonpayUnavailableReason('duplicateAccount')).toBe(
      'duplicateAccount',
    );
    expect(getMoonpayUnavailableReason('somethingNew')).toBe('generic');
    expect(getMoonpayUnavailableReason(undefined)).toBe('generic');
  });
});

describe('getMoonpayEmbeddedCheckFallbackReason', () => {
  it('describes each check result that sends the purchase to the widget', () => {
    expect(getMoonpayEmbeddedCheckFallbackReason('active', undefined)).toBe(
      'credentials expired',
    );
    expect(
      getMoonpayEmbeddedCheckFallbackReason('connectionRequired', undefined),
    ).toBe('no anonymous credentials');
    expect(getMoonpayEmbeddedCheckFallbackReason('pending', undefined)).toBe(
      'check pending',
    );
    expect(
      getMoonpayEmbeddedCheckFallbackReason('unavailable', 'unsupportedRegion'),
    ).toBe('check unavailable: unsupportedRegion');
    expect(getMoonpayEmbeddedCheckFallbackReason('failed', undefined)).toBe(
      'check failed',
    );
    expect(
      getMoonpayEmbeddedCheckFallbackReason(
        'termsAcceptanceRequired',
        undefined,
      ),
    ).toBe('check terms acceptance required');
    expect(getMoonpayEmbeddedCheckFallbackReason('error', 'timeout')).toBe(
      'check error: timeout',
    );
    expect(getMoonpayEmbeddedCheckFallbackReason('checking', undefined)).toBe(
      'check in progress',
    );
    expect(
      getMoonpayEmbeddedCheckFallbackReason(undefined, 'no eligible wallet'),
    ).toBe('check not run: no eligible wallet');
    expect(getMoonpayEmbeddedCheckFallbackReason(undefined, undefined)).toBe(
      'check not run',
    );
  });
});
