import {moonpayGetQuoteEmbedded} from './moonpay';
import {logManager} from '../../../../managers/LogManager';

jest.mock('../../../../constants/config', () => ({
  BASE_BWS_URL: 'https://bws.test',
}));

jest.mock(
  '../../../../navigation/services/sell-crypto/utils/moonpay-sell-utils',
  () => ({moonpaySellEnv: 'sandbox'}),
);

jest.mock('../../../../managers/LogManager', () => ({
  logManager: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const requestData = {
  accessToken: 'access',
  destinationAddress: 'address',
  currencyAbbreviation: 'btc',
  baseCurrencyAmount: 100,
  baseCurrencyCode: 'usd',
  paymentMethod: 'apple_pay' as const,
  areFeesIncluded: true,
  env: 'sandbox',
};

describe('moonpayGetQuoteEmbedded', () => {
  const originalFetch = global.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('returns the quote MoonPay sent', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({data: {signature: 'signature'}}),
    });
    await expect(moonpayGetQuoteEmbedded(requestData)).resolves.toEqual({
      signature: 'signature',
    });
  });

  it('rejects with the code MoonPay sent when the quote is refused', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        code: 'asset_not_available_in_region',
        message: 'Asset not available',
      }),
    });
    await expect(moonpayGetQuoteEmbedded(requestData)).rejects.toMatchObject({
      code: 'asset_not_available_in_region',
      status: 400,
    });
    expect(logManager.error).toHaveBeenCalled();
  });

  it('keeps the status when the error response is not JSON', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('JSON Parse error: Unexpected character: <');
      },
    });
    await expect(moonpayGetQuoteEmbedded(requestData)).rejects.toMatchObject({
      status: 502,
      message: '502 unknown: no message',
    });
  });

  it('rejects when a successful response is not JSON', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('JSON Parse error: Unexpected character: <');
      },
    });
    await expect(moonpayGetQuoteEmbedded(requestData)).rejects.toBeInstanceOf(
      SyntaxError,
    );
  });
});
