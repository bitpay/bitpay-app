import * as appActions from '../app/app.actions';
import {Analytics} from '../analytics/analytics.effects';
import {BuyCryptoActions} from '../buy-crypto';
import {logManager} from '../../managers/LogManager';
import * as Root from '../../Root';
import * as PayPro from '../wallet/effects/paypro/paypro';
import {incomingData, setBuyerProvidedEmail} from './scan.effects';
import configureTestStore from '@test/store';
import axios from 'axios';
import {BwcProvider} from '@/lib/bwc';
import {
  GetAddressNetwork,
  bitcoreLibs,
} from '../wallet/effects/address/address';
import {
  BitpaySupportedEvmCoins,
  BitpaySupportedSvmCoins,
} from '@/constants/currencies';
import {waitFor} from '@testing-library/react-native';
import BitPayIdApi from '../../api/bitpay';
import {Network} from '../../constants';
import {Wallet} from '../wallet/wallet.models';

/**
 * incomingData Tests
 */
jest.setTimeout(30000);

describe('incomingData', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.skip('Should handle plain text', async () => {
    const data = ['Gabriel was here'];
    const store = configureTestStore({});
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([false]); // TODO: should be true when we add a text handler
  });

  it('Should handle Join Wallet without created keys', async () => {
    const data =
      '9QRqDLbtasN5Wd37tRag7TKxMJVnCc2979pgs5CEBmGRmYU7kNrVynHdNtuBYxgfNgdj3EEJkHLbtc';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data (redirect): Code to join to a multisig wallet',
    );
    expect(promiseResult).toBe(true);
    expect(navigationSpy).toHaveBeenCalledWith('JoinMultisig', {
      invitationCode: data,
    });
  });

  it('Should handle Join Wallet with one created key', async () => {
    const data =
      '9QRqDLbtasN5Wd37tRag7TKxMJVnCc2979pgs5CEBmGRmYU7kNrVynHdNtuBYxgfNgdj3EEJkHLbtc';
    const key = {id: 'key-1', wallets: []};
    const store = configureTestStore({
      WALLET: {keys: {[key.id]: key}},
    });
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data (redirect): Code to join to a multisig wallet',
    );
    expect(promiseResult).toBe(true);
    expect(navigationSpy).toHaveBeenCalledWith('JoinMultisig', {
      key,
      invitationCode: data,
    });
  });

  it('Should handle Join Wallet with more than one created key', async () => {
    const data =
      '9QRqDLbtasN5Wd37tRag7TKxMJVnCc2979pgs5CEBmGRmYU7kNrVynHdNtuBYxgfNgdj3EEJkHLbtc';
    const store = configureTestStore({
      WALLET: {
        keys: {
          'key-1': {id: 'key-1', wallets: []},
          'key-2': {id: 'key-2', wallets: []},
        },
      },
    });
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data (redirect): Code to join to a multisig wallet',
    );
    expect(promiseResult).toBe(true);
    expect(navigationSpy).toHaveBeenNthCalledWith(1, 'KeyGlobalSelect', {
      onKeySelect: expect.any(Function),
    });
  }, 20000);

  it('Should handle old Join Wallet', async () => {
    const data =
      'RTpopkn5KBnkxuT7x4ummDKx3Lu1LvbntddBC4ssDgaqP7DkojT8ccxaFQEXY4f3huFyMewhHZLbtc';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data (redirect): Code to join to a multisig wallet',
    );
    expect(promiseResult).toBe(true);
  });

  it('Should handle QR Code Export feature', async () => {
    const data = [
      "1|sick arch glare wheat anchor innocent garbage tape raccoon already obey ability|testnet|m/44'/1'/0'|false",
      '2|',
      '3|',
      '1|sick arch glare wheat anchor innocent garbage tape raccoon already obey ability|null|null|false|null',
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true, true, true]);
    for (let i = 0; i < 3; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data (redirect): QR code export feature',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'Import', {
        importQrCodeData: data[i],
      });
    }
  });

  it('Should handle BitPay Invoices with different coins', async () => {
    const data = [
      'bitcoin:?r=https://bitpay.com/i/CtcM753gnZ4Wpr5pmXU6i9',
      'bitcoincash:?r=https://bitpay.com/i/Rtz1RwWA7kdRRU3Wyo4YDY',
      'ethereum:?r=https://test.bitpay.com/i/VPDDwaG7eaGvFtbyDBq8NR',
    ];
    const mockPayProOptions: PayPro.PayProOptions = {
      paymentId: '10',
      time: '10',
      expires: '2019-11-05T16:29:31.754Z',
      memo: 'Payment request for BitPay invoice FQLHDgV8YWoy4vT8n4pKQe for merchant Johnco',
      payProUrl: 'https://test.bitpay.com/i/FQLHDgV8YWoy4vT8n4pKQe',
      paymentOptions: [
        {
          chain: 'BTC',
          currency: 'BTC',
          decimals: 8,
          estimatedAmount: 10800,
          minerFee: 100,
          network: 'testnet',
          requiredFeeRate: 1,
          selected: false,
        },
        {
          chain: 'BCH',
          currency: 'BCH',
          decimals: 8,
          estimatedAmount: 339800,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 1,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'ETH',
          decimals: 18,
          estimatedAmount: 5255000000000000,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'USDC',
          decimals: 6,
          estimatedAmount: 1000000,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'GUSD',
          decimals: 2,
          estimatedAmount: 100,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'PAX',
          decimals: 18,
          estimatedAmount: 1000000000000000000,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
      ],
      verified: true,
    };
    const store = configureTestStore({});
    const mockData = {data: 'Your mock response data'}; // Your mock response
    (axios.get as jest.Mock).mockResolvedValue(mockData);
    const loggerSpy = jest.spyOn(logManager, 'info');
    const payproSpy = jest.spyOn(PayPro, 'GetPayProOptions');
    (
      payproSpy as jest.MockedFunction<typeof PayPro.GetPayProOptions>
    ).mockImplementation(() => () => Promise.resolve(mockPayProOptions));
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true, true]);
    for (let i = 0; i < 3; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Payment Protocol request',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'PayProConfirm', {
        payProOptions: mockPayProOptions,
      });
    }
  });

  it('Should handle BitPay Invoices v4 with buyerProvidedEmail', async () => {
    const data = ['https://bitpay.com/i/J13BQxZvokLTg8aSedbk44?c=u'];
    const mockPayProOptions: PayPro.PayProOptions = {
      paymentId: '10',
      time: '10',
      expires: '2019-11-05T16:29:31.754Z',
      memo: 'Payment request for BitPay invoice FQLHDgV8YWoy4vT8n4pKQe for merchant Johnco',
      payProUrl: 'https://test.bitpay.com/i/FQLHDgV8YWoy4vT8n4pKQe',
      paymentOptions: [
        {
          chain: 'BTC',
          currency: 'BTC',
          decimals: 8,
          estimatedAmount: 10800,
          minerFee: 100,
          network: 'testnet',
          requiredFeeRate: 1,
          selected: false,
        },
        {
          chain: 'BCH',
          currency: 'BCH',
          decimals: 8,
          estimatedAmount: 339800,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 1,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'ETH',
          decimals: 18,
          estimatedAmount: 5255000000000000,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'USDC',
          decimals: 6,
          estimatedAmount: 1000000,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'GUSD',
          decimals: 2,
          estimatedAmount: 100,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
        {
          chain: 'ETH',
          currency: 'PAX',
          decimals: 18,
          estimatedAmount: 1000000000000000000,
          minerFee: 0,
          network: 'testnet',
          requiredFeeRate: 4000000000,
          selected: false,
        },
      ],
      verified: true,
    };
    const store = configureTestStore({});
    const mockData = {
      data: {
        invoice: {
          buyerProvidedInfo: {
            emailAddress: 'email.com',
          },
          buyerProvidedEmail: 'email.com2',
          status: 'new',
        },
      },
    }; // Your mock response
    (axios.get as jest.Mock).mockResolvedValue(mockData);
    const loggerSpy = jest.spyOn(logManager, 'info');
    const payproSpy = jest.spyOn(PayPro, 'GetPayProOptions');
    (
      payproSpy as jest.MockedFunction<typeof PayPro.GetPayProOptions>
    ).mockImplementation(() => () => Promise.resolve(mockPayProOptions));
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: BitPay invoice',
      );
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 2,
        '[scan] Incoming-data: Payment Protocol request',
      );
    }
  });

  it('Should handle BitPay Invoices v4 without buyerProvidedEmail', async () => {
    const data = ['https://bitpay.com/i/J13BQxZvokLTg8aSedbk44?c=u'];
    const mockPayProOptions: PayPro.PayProOptions = {
      paymentId: '10',
      time: '10',
      expires: '2019-11-05T16:29:31.754Z',
      memo: 'Payment request for BitPay invoice FQLHDgV8YWoy4vT8n4pKQe for merchant Johnco',
      payProUrl: 'https://test.bitpay.com/i/FQLHDgV8YWoy4vT8n4pKQe',
      paymentOptions: [
        {
          chain: 'BTC',
          currency: 'BTC',
          decimals: 8,
          estimatedAmount: 10800,
          minerFee: 100,
          network: 'testnet',
          requiredFeeRate: 1,
          selected: false,
        },
      ],
      verified: true,
    };
    const store = configureTestStore({});
    const mockData = {
      data: {
        invoice: {
          buyerProvidedInfo: {
            emailAddress: undefined,
          },
          buyerProvidedEmail: undefined,
          status: 'new',
        },
      },
    }; // Your mock response
    (axios.get as jest.Mock).mockResolvedValue(mockData);
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const payproSpy = jest.spyOn(PayPro, 'GetPayProOptions');
    (
      payproSpy as jest.MockedFunction<typeof PayPro.GetPayProOptions>
    ).mockImplementation(() => () => Promise.resolve(mockPayProOptions));
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: BitPay invoice',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(
        i + 1,
        'EnterBuyerProvidedEmail',
        {
          data: data[i],
        },
      );
    }
  });

  it('Should handle BitPay invoice web urls', async () => {
    const data = [
      'https://bitpay.com/invoice?v=3&id=J13BQxZvokLTg8aSedbk44&lang=en-US',
    ];
    const mockPayProOptions: PayPro.PayProOptions = {
      paymentId: '10',
      time: '10',
      expires: '2019-11-05T16:29:31.754Z',
      memo: 'Payment request for BitPay invoice FQLHDgV8YWoy4vT8n4pKQe for merchant Johnco',
      payProUrl: 'https://test.bitpay.com/i/FQLHDgV8YWoy4vT8n4pKQe',
      paymentOptions: [
        {
          chain: 'BTC',
          currency: 'BTC',
          decimals: 8,
          estimatedAmount: 10800,
          minerFee: 100,
          network: 'testnet',
          requiredFeeRate: 1,
          selected: false,
        },
      ],
      verified: true,
    };
    const store = configureTestStore({});
    const mockData = {
      data: {
        invoice: {
          buyerProvidedInfo: {
            emailAddress: 'email.com',
          },
          buyerProvidedEmail: 'email.com2',
          status: 'new',
        },
      },
    }; // Your mock response
    (axios.get as jest.Mock).mockResolvedValue(mockData);
    const loggerSpy = jest.spyOn(logManager, 'info');
    const payproSpy = jest.spyOn(PayPro, 'GetPayProOptions');
    (
      payproSpy as jest.MockedFunction<typeof PayPro.GetPayProOptions>
    ).mockImplementation(() => () => Promise.resolve(mockPayProOptions));
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: BitPay invoice',
      );
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 2,
        '[scan] Incoming-data: Payment Protocol request',
      );
    }
  });

  it('Should handle BitPay Invoice error', async () => {
    const data = ['bitcoin:?r=https://bitpay.com/i/CtcM753gnZ4Wpr5pmXU6i9'];
    const store = configureTestStore({});
    const mockData = {data: 'Your mock response data'}; // Your mock response
    (axios.get as jest.Mock).mockResolvedValue(mockData);
    const loggerSpy = jest.spyOn(logManager, 'info');
    const payproSpy = jest.spyOn(PayPro, 'GetPayProOptions');
    (
      payproSpy as jest.MockedFunction<typeof PayPro.GetPayProOptions>
    ).mockImplementation(() => () => {
      throw new Error('paypro error');
    });
    const showBottomNotificationModalSpy = jest.spyOn(
      appActions,
      'showBottomNotificationModal',
    );
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data: Payment Protocol request',
    );
    expect(showBottomNotificationModalSpy).toHaveBeenCalledWith({
      type: 'warning',
      title: 'Something went wrong',
      message: 'paypro error',
      enableBackdropDismiss: true,
      actions: [
        {
          text: 'OK',
          action: expect.any(Function),
          primary: true,
        },
      ],
    });
  });

  it('Should handle Bitcoin cash Copay/BitPay format and CashAddr format plain Address', async () => {
    const data = [
      'qr00upv8qjgkym8zng3f663n9qte9ljuqqcs8eep5w',
      'CcnxtMfvBHGTwoKGPSuezEuYNpGPJH6tjN',
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: BCH chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'bch',
          currency: 'bch',
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: 'livenet',
          opts: {
            feePerKb: undefined,
            message: '',
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle ETH plain Address', async () => {
    const data = ['0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: ETH chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'eth',
          currency: 'eth',
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: undefined, // for showing testnet and livenet wallets
          opts: {
            showEVMWalletsAndTokens: true,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle MATIC plain Address', async () => {
    const data = ['0x0be264522706C703a2c6dDb61488F309a510eA26'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: ETH chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'eth', // yes eth for simplicity
          currency: 'eth', // yes eth for simplicity
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: undefined, // for showing testnet and livenet wallets
          opts: {
            showEVMWalletsAndTokens: true,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle XRP plain Address', async () => {
    const data = ['rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: XRP chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'xrp',
          currency: 'xrp',
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: undefined, // for showing testnet and livenet wallets
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle DOGECOIN plain Address', async () => {
    const data = ['DQmgVRe3RJLz6UNoy1hkjuKdYCWCP6VXSW'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: DOGE chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'doge',
          currency: 'doge',
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: 'livenet',
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle LITECOIN plain Address', async () => {
    const data = [
      'LMbBz1rbFoXfBTBEdtTGHq1mk4r6iKnHze',
      'ltc1qesyhcljmtnfge44j7kcc0jvqxzcy4r4gz84m9l3etym2kndqwtxsakkxma',
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: LTC chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'ltc',
          currency: 'ltc',
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: 'livenet',
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle Bitcoin cash Copay/BitPay format and CashAddr format URI', async () => {
    const data = [
      'bitcoincash:CcnxtMfvBHGTwoKGPSuezEuYNpGPJH6tjN',
      'bitcoincash:qr00upv8qjgkym8zng3f663n9qte9ljuqqcs8eep5w',
      'bchtest:pzpaleegjrc0cffrmh3nf43lt3e3gu8awqyxxjuew3',
    ];

    const expected = [
      {
        log: '[scan] Incoming-data: BitcoinCash URI',
        network: 'livenet',
      },
      {
        log: '[scan] Incoming-data: BCH chain plain address',
        network: 'livenet',
      },
      {
        log: '[scan] Incoming-data: BCH chain plain address',
        network: 'testnet',
      },
    ];

    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true, true]);
    for (let i = 0; i < 3; i++) {
      const parsed = BwcProvider.getInstance().getBitcoreCash().URI(data[i]);
      let addr = parsed.address ? parsed.address.toString() : '';

      // keep address in original format
      if (parsed.address && data[i].indexOf(addr) < 0) {
        addr = parsed.address.toCashAddress();
      }
      expect(loggerSpy).toHaveBeenNthCalledWith(i + 1, expected[i].log);
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: addr,
          chain: 'bch',
          currency: 'bch',
          network: expected[i].network, // for showing testnet and livenet wallets
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle ETH URI as address without amount', async () => {
    const data = ['ethereum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Ethereum URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
          chain: 'eth',
          currency: 'eth',
          destinationTag: undefined,
          email: undefined,
          name: undefined,
          network: undefined, // for showing testnet and livenet wallets
          opts: {
            feePerKb: undefined,
            message: '',
            showEVMWalletsAndTokens: true,
            showSVMWalletsAndTokens: false,
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle XRP URI as address without amount', async () => {
    const data = ['ripple:rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    for (let i = 0; i < 1; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Ripple URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: 'rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR',
          chain: 'xrp',
          currency: 'xrp',
          destinationTag: undefined,
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle DOGE URI as address without amount', async () => {
    const data = [
      'dogecoin:D6NoBXsE7YMy6mS9H31ds9svGNn7qpjiew',
      'dogecoin:nVj1YZn1Mx1Q4JaxEXQMFJAmqGBQQsYvRS',
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Dogecoin URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i].replace('dogecoin:', ''),
          chain: 'doge',
          currency: 'doge',
          network: i === 0 ? 'livenet' : 'testnet',
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle LITECOIN URI as address without amount', async () => {
    const data = [
      'litecoin:LMbBz1rbFoXfBTBEdtTGHq1mk4r6iKnHze',
      'litecoin:tltc1q0hpcxfptshfddxuzpewrm4kp8528y5jk9nc4ur',
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Litecoin URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i].replace('litecoin:', ''),
          chain: 'ltc',
          currency: 'ltc',
          network: i === 0 ? 'livenet' : 'testnet',
          opts: {
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            feePerKb: undefined,
            message: '',
          },
          type: 'address',
        },
      });
    }
  });

  it('Should handle ETH URI with amount (value)', async () => {
    const data = [
      {
        uri: 'ethereum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000',
        stateParams: {
          amount: '1.543',
          context: 'scanner',
          recipient: {
            address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
            chain: 'eth',
            currency: 'eth',
            opts: {
              message: '',
              feePerKb: undefined,
              showEVMWalletsAndTokens: true,
              showSVMWalletsAndTokens: false,
              solanaPayOpts: undefined,
            },
            type: 'address',
          },
        },
      },
      {
        uri: 'ethereum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000?gasPrice=0000400000000000000',
        stateParams: {
          amount: '1.543',
          context: 'scanner',
          recipient: {
            address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
            chain: 'eth',
            currency: 'eth',
            opts: {
              feePerKb: 400000000000000,
              message: '',
              showEVMWalletsAndTokens: true,
              showSVMWalletsAndTokens: false,
              solanaPayOpts: undefined,
            },
            type: 'address',
          },
        },
      },
    ];

    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element.uri))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Ethereum URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(
        i + 1,
        'GlobalSelect',
        data[i].stateParams,
      );
    }
  });

  it('Should handle MATIC URI with amount (value)', async () => {
    const data = [
      {
        uri: 'matic:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000',
        stateParams: {
          amount: '1.543',
          context: 'scanner',
          recipient: {
            address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
            chain: 'matic',
            currency: 'pol',
            opts: {
              feePerKb: undefined,
              message: '',
              showEVMWalletsAndTokens: false,
              showSVMWalletsAndTokens: false,
              solanaPayOpts: undefined,
            },
            type: 'address',
          },
        },
      },
      {
        uri: 'matic:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000?gasPrice=0000400000000000000',
        stateParams: {
          amount: '1.543',
          context: 'scanner',
          recipient: {
            address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
            chain: 'matic',
            currency: 'pol',
            opts: {
              feePerKb: 400000000000000,
              message: '',
              showEVMWalletsAndTokens: false,
              showSVMWalletsAndTokens: false,
              solanaPayOpts: undefined,
            },
            type: 'address',
          },
        },
      },
    ];

    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element.uri))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Matic URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(
        i + 1,
        'GlobalSelect',
        data[i].stateParams,
      );
    }
  });

  it('Should handle XRP URI with amount', async () => {
    const data = [
      {
        uri: 'ripple:rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR?amount=15',
        stateParams: {
          amount: 15,
          context: 'scanner',
          recipient: {
            address: 'rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR',
            chain: 'xrp',
            currency: 'xrp',
            opts: {
              feePerKb: undefined,
              message: '',
              showEVMWalletsAndTokens: false,
              showSVMWalletsAndTokens: false,
              solanaPayOpts: undefined,
            },
            type: 'address',
            destinationTag: undefined,
          },
        },
      },
      {
        uri: 'ripple:rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR?amount=15&dt=123456',
        stateParams: {
          amount: 15,
          context: 'scanner',
          recipient: {
            address: 'rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR',
            chain: 'xrp',
            currency: 'xrp',
            opts: {
              feePerKb: undefined,
              message: '',
              showEVMWalletsAndTokens: false,
              showSVMWalletsAndTokens: false,
              solanaPayOpts: undefined,
            },
            type: 'address',
            destinationTag: 123456,
          },
        },
      },
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element.uri))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Ripple URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(
        i + 1,
        'GlobalSelect',
        data[i].stateParams,
      );
    }
  });

  it('Should handle Bitcoin cash Copay/BitPay format and CashAddr format URI with amount', async () => {
    const data = [
      'BITCOINCASH:QZCY06MXSK7HW0RU4KZWTRKXDS6VF8Y34VRM5SF9Z7?amount=1.00000000',
      'bchtest:pzpaleegjrc0cffrmh3nf43lt3e3gu8awqyxxjuew3?amount=12.00000000',
    ];

    const expected = [
      {
        log: '[scan] Incoming-data: BitcoinCash URI',
        amount: '1',
        network: 'livenet',
      },
      {
        log: '[scan] Incoming-data: BitcoinCash URI',
        amount: '12',
        network: 'testnet',
      },
    ];

    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      const parsed = BwcProvider.getInstance().getBitcoreCash().URI(data[i]);
      let addr = parsed.address ? parsed.address.toString() : '';

      // keep address in original format
      if (parsed.address && data[i].indexOf(addr) < 0) {
        addr = parsed.address.toCashAddress();
      }
      expect(loggerSpy).toHaveBeenNthCalledWith(i + 1, expected[i].log);
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        amount: expected[i].amount,
        context: 'scanner',
        recipient: {
          address: addr,
          chain: 'bch',
          currency: 'bch',
          network: expected[i].network,
          type: 'address',
          opts: {
            feePerKb: undefined,
            message: '',
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            solanaPayOpts: undefined,
          },
        },
      });
    }
  });

  it('Should handle Bitcoin URI', async () => {
    const data = [
      'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', // Genesis Bitcoin Address
      'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa?message=test%20message', // Bitcoin Address with message and not amount
      'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa?amount=1.0000', // Bitcoin Address with amount
      'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa?amount=1.0000&label=Genesis%20Bitcoin%20Address&message=test%20message', // Basic Payment Protocol
    ];
    const expected = [
      {amount: undefined},
      {amount: undefined},
      {amount: '1'},
      {amount: '1'},
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true, true, true]);
    for (let i = 0; i < 4; i++) {
      const parsed = BwcProvider.getInstance().getBitcore().URI(data[i]);
      const addr = parsed.address ? parsed.address.toString() : '';
      const message = parsed.message || '';
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: Bitcoin URI',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        amount: expected[i].amount,
        context: 'scanner',
        recipient: {
          address: addr,
          chain: 'btc',
          currency: 'btc',
          network: 'livenet',
          type: 'address',
          opts: {
            feePerKb: undefined,
            message,
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
            solanaPayOpts: undefined,
          },
        },
      });
    }
  });

  it('Should Handle Bitcoin Cash URI with legacy address', async () => {
    const data = 'bitcoincash:1ML5KKKrJEHw3fQqhhajQjHWkh3yKhNZpa';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const result = await store.dispatch(incomingData(data));
    expect(result).toStrictEqual(true);
    expect(loggerSpy).toHaveBeenNthCalledWith(
      1,
      '[scan] Incoming-data: BitcoinCash URI with legacy address',
    );
    expect(loggerSpy).toHaveBeenNthCalledWith(
      2,
      '[scan] Legacy Bitcoin Address translated to: bitcoincash:qr00upv8qjgkym8zng3f663n9qte9ljuqqcs8eep5w',
    );
    const parsed = BwcProvider.getInstance()
      .getBitcore()
      .URI(data.replace(/^bitcoincash:/, 'bitcoin:'));
    const oldAddr = parsed.address ? parsed.address.toString() : '';
    const a = BwcProvider.getInstance()
      .getBitcore()
      .Address(oldAddr)
      .toObject();
    const addr = BwcProvider.getInstance()
      .getBitcoreCash()
      .Address.fromObject(a)
      .toString();

    expect(navigationSpy).toHaveBeenCalledWith('GlobalSelect', {
      context: 'scanner',
      recipient: {
        address: addr,
        chain: 'bch',
        currency: 'bch',
        network: 'livenet',
        type: 'address',
        opts: {
          feePerKb: undefined,
          message: '',
          showEVMWalletsAndTokens: false,
          showSVMWalletsAndTokens: false,
        },
      },
    });
  });

  // TODO: fix this test
  it.skip('Should Handle Testnet Bitcoin Cash URI with legacy address', async () => {
    const data = 'bchtest:mu7ns6LXun5rQiyTJx7yY1QxTzndob4bhJ';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const result = await store.dispatch(incomingData(data));
    expect(result).toStrictEqual(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data: BitcoinCash URI with legacy address',
    );
    const parsed = BwcProvider.getInstance()
      .getBitcore()
      .URI(data.replace(/^bchtest:/, 'bitcoin:'));
    const oldAddr = parsed.address ? parsed.address.toString() : '';
    const a = BwcProvider.getInstance()
      .getBitcore()
      .Address(oldAddr)
      .toObject();
    const addr = BwcProvider.getInstance()
      .getBitcoreCash()
      .Address.fromObject(a)
      .toString();

    expect(navigationSpy).toHaveBeenCalledWith('GlobalSelect', {
      context: 'scanner',
      recipient: {
        address: addr,
        chain: 'bch',
        currency: 'bch',
        network: 'testnet',
        type: 'address',
        opts: {
          feePerKb: undefined,
          message: '',
          showEVMWalletsAndTokens: false,
        },
      },
    });
  });

  it('Should handle any type of address/coin using BitPay URI', async () => {
    const extractAddress = (data: string) => {
      const address = data.replace(/^[a-z]+:/i, '').replace(/\?.*/, '');
      const params = /([?&]+[a-z]+=(\d+([,.]\d+)?))+/i;
      return address.replace(params, '');
    };

    const data = [
      'bitpay:mrNYDWy8ZgmgXVKDb4MM71LmfZWBwGztUK?coin=btc&chain=btc&amount=0.0002&message=asd',
      'bitpay:1HZJoc4ZKMvyAYcYCU1vbmwm3KzZq34EmU?coin=btc&chain=btc&amount=0.0002&message=asd',
      'bitpay:0xDF5C0dd7656bB976aD7285a3Fb80C0F6B9604576?coin=eth&chain=eth&amount=0.0002&message=asd',
      'bitpay:bchtest:qp2gujqu2dsp6zs4kp0pevm2yl8ydx723q2kvfn7tc?coin=bch&chain=bch&amount=0.0002&message=asd',
      'bitpay:bitcoincash:qpcc9qe5ja73k7ekkqrnjfp9tya0r3d5tvpm2yfa0d?coin=bch&chain=bch&amount=0.0002&message=asd',
      'bitpay:rKMATNRkXgxSQMJTpiC4yRNPMMJkz9hjte?coin=xrp&chain=xrp&amount=0.0002&message=asd',
      'bitpay:0xDF5C0dd7656bB976aD7285a3Fb80C0F6B9604576?coin=usdt&chain=eth&amount=0.0002&message=asd&gasPrice=1000000000',
      'bitpay:0x0be264522706C703a2c6dDb61488F309a510eA26?coin=matic&chain=matic&amount=0.0002&message=asd',
      'bitpay:0x0be264522706C703a2c6dDb61488F309a510eA26?coin=usdc&chain=matic&amount=0.0002&message=asd',
    ];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    for (let i = 0; i < 9; i++) {
      const address = extractAddress(data[i]);
      let params: URLSearchParams = new URLSearchParams(
        data[i].replace(`bitpay:${address}`, ''),
      );
      const message = params.get('message');
      const coin = params.get('coin')!.toLowerCase();
      const chain = params.get('chain');
      const network = Object.keys(bitcoreLibs).includes(coin)
        ? GetAddressNetwork(address, coin as any)
        : undefined;
      let feePerKb;
      if (params.get('gasPrice')) {
        feePerKb = Number(params.get('gasPrice'));
      }
      const showEVMWalletsAndTokens =
        !!BitpaySupportedEvmCoins[coin.toLowerCase()];
      const showSVMWalletsAndTokens =
        !!BitpaySupportedSvmCoins[coin.toLowerCase()];
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: BitPay URI',
        data[i],
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        amount: 0.0002,
        context: 'scanner',
        recipient: {
          address,
          chain: chain,
          currency: coin,
          network,
          type: 'address',
          opts: {
            showEVMWalletsAndTokens,
            showSVMWalletsAndTokens,
            message,
            feePerKb,
            solanaPayOpts: undefined,
          },
        },
      });
    }
  });

  it('Should not handle BitPay URI if address or coin is missing (ScanPage)', async () => {
    const data = [
      'bitpay:?coin=btc&amount=0.0002&message=asd',
      'bitpay:1HZJoc4ZKMvyAYcYCU1vbmwm3KzZq34EmU?amount=0.0002&message=asd',
      'bitpay:0xDF5C0dd7656bB976aD7285a3Fb80C0F6B9604576?amount=0.0002&message=asd',
      'bitpay:bchtest:qp2gujqu2dsp6zs4kp0pevm2yl8ydx723q2kvfn7tc?amount=0.0002&message=asd',
      'bitpay:?coin=bch&amount=0.0002&message=asd',
    ];
    const store = configureTestStore({});
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([false, false, false, false, false]);
  });

  it('Should not handle BitPay URI if address or coin is missing (SendPage)', async () => {
    const data = [
      'bitpay:?coin=btc&amount=0.0002&message=asd',
      'bitpay:1HZJoc4ZKMvyAYcYCU1vbmwm3KzZq34EmU?amount=0.0002&message=asd',
      'bitpay:?coin=eth&amount=0.0002&message=asd',
      'bitpay:bchtest:qp2gujqu2dsp6zs4kp0pevm2yl8ydx723q2kvfn7tc?amount=0.0002&message=asd',
      'bitpay:?coin=bch&amount=0.0002&message=asd',
    ];
    const store = configureTestStore({});
    const promises: any[] = [];
    const wallet = {id: 'wallet-1', chain: 'btc'} as Wallet;
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element, {wallet}))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([false, false, false, false, false]);
  });

  it('Should handle Bitcoin Livenet and Testnet Plain Address', async () => {
    const data = [
      '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', // Genesis Bitcoin Address
      'mpXwg4jMtRhuSpVq4xS3HFHmCmWp9NyGKt', // Genesis Testnet3 Bitcoin Address
    ];
    const expected = ['livenet', 'testnet'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true, true]);
    for (let i = 0; i < 2; i++) {
      expect(loggerSpy).toHaveBeenNthCalledWith(
        i + 1,
        '[scan] Incoming-data: BTC chain plain address',
      );
      expect(navigationSpy).toHaveBeenNthCalledWith(i + 1, 'GlobalSelect', {
        context: 'scanner',
        recipient: {
          address: data[i],
          chain: 'btc',
          currency: 'btc',
          network: expected[i],
          type: 'address',
          opts: {
            feePerKb: undefined,
            message: '',
            showEVMWalletsAndTokens: false,
            showSVMWalletsAndTokens: false,
          },
        },
      });
    }
  });

  it('Should handle private keys and redir to PaperWallet page [testnet]', async () => {
    const data = 'cQ8jwsnoGCwfgpbaqUnPy5eC11SCgEbK8GybFjn7R81zdUJCMbh3';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(loggerSpy).toHaveBeenCalledWith('[scan] Incoming-data: private key');
    expect(promiseResult).toBe(true);
    expect(navigationSpy).toHaveBeenNthCalledWith(1, 'PaperWallet', {
      scannedPrivateKey: 'cQ8jwsnoGCwfgpbaqUnPy5eC11SCgEbK8GybFjn7R81zdUJCMbh3',
    });
  });

  it('Should handle private keys and redir to PaperWallet page [livenet]', async () => {
    const data = 'KxF1dRg147vdwM5v9k74Jz4Qv6Wi1uxQwkWXZ5TwdzspUWz7jA7F';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(loggerSpy).toHaveBeenCalledWith('[scan] Incoming-data: private key');
    expect(promiseResult).toBe(true);
    expect(navigationSpy).toHaveBeenNthCalledWith(1, 'PaperWallet', {
      scannedPrivateKey: 'KxF1dRg147vdwM5v9k74Jz4Qv6Wi1uxQwkWXZ5TwdzspUWz7jA7F',
    });
  });

  it('Should return false for unrecognized data', async () => {
    const data = 'this is not a valid uri or address';
    const store = configureTestStore({});
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(false);
  });

  it('Should not handle SOL plain address when @solana/kit is mocked (IsValidSVMAddress returns false)', async () => {
    // @solana/kit is mocked as {} in tests — the `address()` function is not present.
    // SolValidation.validateAddress() therefore throws and returns false.
    // So a raw Solana address (44-char base58) is unrecognized by incomingData.
    const data = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const store = configureTestStore({});
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(false);
  });

  it('Should handle ARB URI as address without amount', async () => {
    // ARB validation uses regex /arbitrum/i, so the URI prefix must be "arbitrum:"
    // currency is 'eth' and BitpaySupportedEvmCoins['eth'] is truthy → showEVMWalletsAndTokens: true
    const data = ['arbitrum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    expect(loggerSpy).toHaveBeenNthCalledWith(
      1,
      '[scan] Incoming-data: Arb URI',
    );
    expect(navigationSpy).toHaveBeenNthCalledWith(1, 'GlobalSelect', {
      context: 'scanner',
      recipient: {
        address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
        chain: 'arb',
        currency: 'eth',
        opts: {
          showEVMWalletsAndTokens: true, // eth is in BitpaySupportedEvmCoins
          showSVMWalletsAndTokens: false,
          feePerKb: undefined,
          message: '',
        },
        type: 'address',
      },
    });
  });

  it('Should handle BASE URI as address without amount', async () => {
    // BASE validation uses regex /base/i, so "base:" prefix works
    // currency is 'eth' and BitpaySupportedEvmCoins['eth'] is truthy → showEVMWalletsAndTokens: true
    const data = ['base:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    expect(loggerSpy).toHaveBeenNthCalledWith(
      1,
      '[scan] Incoming-data: Base URI',
    );
    expect(navigationSpy).toHaveBeenNthCalledWith(1, 'GlobalSelect', {
      context: 'scanner',
      recipient: {
        address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
        chain: 'base',
        currency: 'eth',
        opts: {
          showEVMWalletsAndTokens: true, // eth is in BitpaySupportedEvmCoins
          showSVMWalletsAndTokens: false,
          feePerKb: undefined,
          message: '',
        },
        type: 'address',
      },
    });
  });

  it('Should handle OP URI as address without amount', async () => {
    // OP validation uses regex /optimism/i, so "optimism:" prefix is needed
    // currency is 'eth' and BitpaySupportedEvmCoins['eth'] is truthy → showEVMWalletsAndTokens: true
    const data = ['optimism:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    expect(loggerSpy).toHaveBeenNthCalledWith(
      1,
      '[scan] Incoming-data: Op URI',
    );
    expect(navigationSpy).toHaveBeenNthCalledWith(1, 'GlobalSelect', {
      context: 'scanner',
      recipient: {
        address: '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd',
        chain: 'op',
        currency: 'eth',
        opts: {
          showEVMWalletsAndTokens: true, // eth is in BitpaySupportedEvmCoins
          showSVMWalletsAndTokens: false,
          feePerKb: undefined,
          message: '',
        },
        type: 'address',
      },
    });
  });

  it.each([
    ['a BTC address', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'],
    ['an EVM address', '0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'],
    ['a Bitcoin URI', 'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'],
    [
      'a Bitcoin URI with amount',
      'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa?amount=1.0000',
    ],
    [
      'a Bitcoin Cash URI',
      'bitcoincash:qr00upv8qjgkym8zng3f663n9qte9ljuqqcs8eep5w',
    ],
    [
      'a Bitcoin Cash URI with a legacy address',
      'bitcoincash:CcnxtMfvBHGTwoKGPSuezEuYNpGPJH6tjN',
    ],
    ['an Ethereum URI', 'ethereum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'],
    [
      'an Ethereum URI with value',
      'ethereum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000',
    ],
    [
      'a Matic URI with value',
      'matic:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000',
    ],
    ['an Arbitrum URI', 'arbitrum:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'],
    ['a Base URI', 'base:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd'],
    [
      'an Optimism URI with value',
      'optimism:0xb506c911deE6379e3d4c4d0F4A429a70523960Fd?value=1543000000000000000',
    ],
    ['a Ripple URI', 'ripple:rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR'],
    [
      'a Ripple URI with amount',
      'ripple:rh3VLyj1GbQjX7eA15BwUagEhSrPHmLkSR?amount=15',
    ],
    ['a Dogecoin URI', 'dogecoin:D6NoBXsE7YMy6mS9H31ds9svGNn7qpjiew'],
    ['a Litecoin URI', 'litecoin:LMbBz1rbFoXfBTBEdtTGHq1mk4r6iKnHze'],
    [
      'a BitPay URI with amount',
      'bitpay:1HZJoc4ZKMvyAYcYCU1vbmwm3KzZq34EmU?coin=btc&chain=btc&amount=0.0002&message=asd',
    ],
    ['a Solana Pay URI', 'solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
  ])(
    'Should keep the account scope for %s when no wallet is selected',
    async (_label, data) => {
      const selectedAccountAddress =
        '0x1111111111111111111111111111111111111111';
      const store = configureTestStore({});
      const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');

      const handled = await store.dispatch(
        incomingData(data, {selectedAccountAddress}),
      );

      expect(handled).toBe(true);
      expect(navigationSpy).toHaveBeenLastCalledWith(
        'GlobalSelect',
        expect.objectContaining({context: 'scanner', selectedAccountAddress}),
      );
    },
  );

  it('Should handle SolanaPay URI (solana: prefix intercepts IsValidSolUri)', async () => {
    // solana: URIs always match IsValidSolanaPay when the address is valid (PublicKey mock never throws),
    // so they are dispatched to handleSolanaPay, not handleSolUri
    const data = ['solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'];
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const promises: any[] = [];
    data.forEach(element =>
      promises.push(store.dispatch(incomingData(element))),
    );
    const promisesResult = await Promise.all(promises);
    expect(promisesResult).toStrictEqual([true]);
    expect(loggerSpy).toHaveBeenNthCalledWith(
      1,
      '[scan] Incoming-data: SolanaPay URI',
    );
  });

  it('Should keep Solana Pay options when the amount is entered later', async () => {
    const store = configureTestStore({});
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');

    await store.dispatch(
      incomingData(
        'solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v?reference=REF&memo=MEMO&label=Shop&message=Thanks',
      ),
    );

    expect(navigationSpy).toHaveBeenCalledWith(
      'GlobalSelect',
      expect.objectContaining({
        recipient: expect.objectContaining({
          opts: expect.objectContaining({
            solanaPayOpts: {
              reference: 'REF',
              memo: 'MEMO',
              label: 'Shop',
              message: 'Thanks',
            },
          }),
        }),
      }),
    );
  });

  it('Should handle buyCrypto URI and reset navigation', async () => {
    const data = 'bitpay://buy?coin=btc&chain=btc&amount=100';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Buy crypto pre-set'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it('Should handle sellCrypto URI and reset navigation', async () => {
    const data = 'bitpay://sell?coin=btc&chain=btc&amount=100';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Sell crypto pre-set'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it('Should handle swapCrypto URI and reset navigation', async () => {
    const data = 'bitpay://swap?partner=thorswap';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Swap crypto pre-set'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it('Should handle banxa URI that is cancelled — early return without navigation', async () => {
    const data = 'bitpay://banxaCancelled?something=1';
    const store = configureTestStore({});
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle banxa URI with no externalId — logs warn and returns early', async () => {
    const data = 'bitpay://banxa?someOtherParam=123';
    const store = configureTestStore({});
    const loggerWarnSpy = jest.spyOn(logManager, 'warn');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      'No banxaExternalId present. Do not redir',
    );
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle banxa URI with externalId and reset navigation', async () => {
    const data = 'bitpay://banxa?externalId=abc123&orderStatus=pending';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Banxa URL'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it('Should handle moonpay URI with no externalId — logs warn and returns early', async () => {
    const data = 'bitpay://moonpay?someOtherParam=123';
    const store = configureTestStore({});
    const loggerWarnSpy = jest.spyOn(logManager, 'warn');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      'No externalId present. Do not redir',
    );
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle moonpay buy URI with externalId and reset navigation', async () => {
    const data =
      'bitpay://moonpay?externalId=ext123&transactionId=tx456&transactionStatus=completed';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Moonpay URL'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it.each([
    ['embedded', true, true],
    ['widget', false, false],
  ])(
    'Should track a MoonPay %s purchase with isEmbedded from the stored order',
    async (_flow, isEmbeddedOrder, isEmbedded) => {
      const store = configureTestStore({});
      store.dispatch(
        BuyCryptoActions.successPaymentRequestMoonpay({
          moonpayPaymentData: {
            address: 'address1',
            chain: 'eth',
            created_on: 1,
            crypto_amount: 0.01,
            coin: 'ETH',
            env: 'dev',
            fiat_base_amount: 95,
            fiat_total_amount: 100,
            fiat_total_amount_currency: 'USD',
            payment_method: 'creditCard',
            external_id: 'ext123',
            status: 'paymentRequestSent',
            user_id: 'wallet1',
            is_embedded: isEmbeddedOrder,
            tradeSource: 'PriceAlertPush',
          },
        }),
      );
      const trackSpy = jest.spyOn(Analytics, 'track');
      await store.dispatch(
        incomingData(
          'bitpay://moonpay?externalId=ext123&transactionId=tx456&transactionStatus=completed',
        ),
      );
      expect(trackSpy).toHaveBeenCalledWith(
        'Purchased Buy Crypto',
        expect.objectContaining({
          exchange: 'moonpay',
          isEmbedded,
          source: 'PriceAlertPush',
        }),
      );
      trackSpy.mockRestore();
    },
  );

  it('Should handle ramp URI with no rampExternalId — logs warn and returns early', async () => {
    const data = 'bitpay://ramp?someOtherParam=123';
    const store = configureTestStore({});
    const loggerWarnSpy = jest.spyOn(logManager, 'warn');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      'No rampExternalId present. Do not redir',
    );
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle ramp URI with rampExternalId and reset navigation', async () => {
    const data =
      'bitpay://ramp?rampExternalId=ramp123&walletId=w1&status=success';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Ramp URL'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it('matches Sardine completions to the local order even when redirects arrive out of order', async () => {
    const store = configureTestStore({});
    store.dispatch(BuyCryptoActions.rememberSardineSource('a', 'HomeRoot'));
    store.dispatch(BuyCryptoActions.rememberSardineSource('b', 'Watchlist'));
    const spy = jest.spyOn(Analytics, 'track');
    try {
      for (const id of ['b', 'a', 'unknown']) {
        await store.dispatch(
          incomingData(
            `bitpay://sardine?sardineExternalId=${id}&order_id=paid&coin=ETH&chain=eth&tradeSource=PriceAlertPush`,
          ),
        );
      }
      const purchases = spy.mock.calls.filter(
        ([name]) => name === 'Purchased Buy Crypto',
      );
      expect(purchases.map(([, properties]) => properties?.source)).toEqual([
        'Watchlist',
        'HomeRoot',
        undefined,
      ]);
      expect(store.getState().BUY_CRYPTO.pendingSardineSources).toEqual({});
    } finally {
      spy.mockRestore();
    }
  });

  it('Should handle sardine URI with no sardineExternalId — logs warn and returns early', async () => {
    const data = 'bitpay://sardine?someOtherParam=123';
    const store = configureTestStore({});
    const loggerWarnSpy = jest.spyOn(logManager, 'warn');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      'No sardineExternalId present. Do not redir',
    );
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle simplex URI with no paymentId (buy flow) — logs warn and returns early', async () => {
    const data = 'bitpay://simplex?someOtherParam=123';
    const store = configureTestStore({});
    const loggerWarnSpy = jest.spyOn(logManager, 'warn');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      'No paymentId present. Do not redir',
    );
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle simplex buy URI with paymentId and reset navigation', async () => {
    const data =
      'bitpay://simplex?paymentId=pay123&quoteId=q456&userId=u789&success=true';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Simplex URL'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it.each([
    ['&success=false', 'failed'],
    ['', 'failed'],
    ['&success=true', 'success'],
  ])(
    'tracks only successful Simplex buys and always returns to the order (%s)',
    async (query, status) => {
      const store = configureTestStore({
        BUY_CRYPTO: {
          simplex: {pay123: {payment_id: 'pay123', tradeSource: 'Watchlist'}},
        },
      });
      const track = jest.spyOn(Analytics, 'track');
      const reset = jest.spyOn(Root.navigationRef, 'reset');
      try {
        await store.dispatch(
          incomingData(`bitpay://simplex?paymentId=pay123${query}`),
        );
        expect(store.getState().BUY_CRYPTO.simplex.pay123.status).toBe(status);
        expect(reset).toHaveBeenCalledWith(
          expect.objectContaining({
            routes: expect.arrayContaining([
              expect.objectContaining({name: 'SimplexSettings'}),
            ]),
          }),
        );
        const purchases = track.mock.calls.filter(
          ([name]) => name === 'Purchased Buy Crypto',
        );
        if (status === 'success') {
          expect(purchases).toEqual([
            [
              'Purchased Buy Crypto',
              expect.objectContaining({
                exchange: 'simplex',
                source: 'Watchlist',
              }),
            ],
          ]);
        } else {
          expect(purchases).toHaveLength(0);
        }
      } finally {
        track.mockRestore();
      }
    },
  );

  it('Should handle transak URI with no transakExternalId — logs warn and returns early', async () => {
    const data = 'bitpay://transak?someOtherParam=123';
    const store = configureTestStore({});
    const loggerWarnSpy = jest.spyOn(logManager, 'warn');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerWarnSpy).toHaveBeenCalledWith(
      'No transakExternalId present. Do not redir',
    );
    expect(navigationResetSpy).not.toHaveBeenCalled();
  });

  it('Should handle transak URI with transakExternalId and reset navigation', async () => {
    const data =
      'bitpay://transak?partnerOrderId=ord123&orderId=t456&status=completed';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('Incoming-data (redirect): Transak URL'),
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it.each([
    ['headless', true, true],
    ['widget', undefined, false],
  ])(
    'Should track a Transak %s purchase with isEmbedded from the stored order',
    async (_flow, isHeadless, isEmbedded) => {
      const store = configureTestStore({});
      store.dispatch(
        BuyCryptoActions.successPaymentRequestTransak({
          transakPaymentData: {
            address: 'address1',
            chain: 'eth',
            created_on: 1,
            crypto_amount: 0.01,
            coin: 'ETH',
            env: 'dev',
            fiat_base_amount: 95,
            fiat_total_amount: 100,
            fiat_total_amount_currency: 'USD',
            external_id: 'ord123',
            status: 'paymentRequestSent',
            user_id: 'wallet1',
            payment_method: 'creditCard',
            is_headless: isHeadless,
            tradeSource: 'Watchlist',
          },
        }),
      );
      const trackSpy = jest.spyOn(Analytics, 'track');
      await store.dispatch(
        incomingData(
          'bitpay://transak?partnerOrderId=ord123&orderId=t456&status=COMPLETED',
        ),
      );
      expect(trackSpy).toHaveBeenCalledWith(
        'Purchased Buy Crypto',
        expect.objectContaining({
          exchange: 'transak',
          isEmbedded,
          source: 'Watchlist',
        }),
      );
      trackSpy.mockRestore();
    },
  );

  it('Should handle AddKey path URI and reset navigation', async () => {
    const data = 'bitpay://addKey';
    const store = configureTestStore({});
    const loggerSpy = jest.spyOn(logManager, 'info');
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    expect(loggerSpy).toHaveBeenCalledWith(
      '[scan] Incoming-data: Go to Add key path',
      data,
    );
    expect(navigationResetSpy).toHaveBeenCalled();
  });

  it.each([
    ['bitpay://buy?coin=xrp', 'xrp'],
    ['bitpay://buy-crypto?coin=xrp&amount=100', 'xrp'],
    ['bitpay://buy?coin=eth&amount=50', 'eth'],
    ['bitpay://buy?coin=sol', 'sol'],
  ])(
    'Should handle buyCrypto URI with native non-UTXO coin (no chain) — chain becomes coin: %s',
    async (data, coin) => {
      const store = configureTestStore({});
      const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
      const promiseResult = await store.dispatch(incomingData(data));
      expect(promiseResult).toBe(true);
      const resetCall = navigationResetSpy.mock.calls[0][0] as any;
      const params = resetCall?.routes?.[1]?.params;
      expect(params?.currencyAbbreviation).toBe(coin);
      expect(params?.chain).toBe(coin);
    },
  );

  it('Should handle buyCrypto URI with token coin (no chain) — coin becomes undefined', async () => {
    // usdc exists on several chains, so without chain param the coin should be dropped
    const data = 'bitpay://buy?coin=usdc&amount=50';
    const store = configureTestStore({});
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    const resetCall = navigationResetSpy.mock.calls[0][0] as any;
    const params = resetCall?.routes?.[1]?.params;
    expect(params?.currencyAbbreviation).toBeUndefined();
    expect(params?.chain).toBeUndefined();
  });

  it('Should handle sellCrypto URI with native non-UTXO coin but no chain — chain becomes coin', async () => {
    const data = 'bitpay://sell?coin=xrp&amount=50';
    const store = configureTestStore({});
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    const resetCall = navigationResetSpy.mock.calls[0][0] as any;
    const params = resetCall?.routes?.[1]?.params;
    expect(params?.currencyAbbreviation).toBe('xrp');
    expect(params?.chain).toBe('xrp');
  });

  it('Should handle sellCrypto URI with UTXO coin but no chain — chain becomes coin', async () => {
    const data = 'bitpay://sell?coin=btc&amount=50';
    const store = configureTestStore({});
    const navigationResetSpy = jest.spyOn(Root.navigationRef, 'reset');
    const promiseResult = await store.dispatch(incomingData(data));
    expect(promiseResult).toBe(true);
    const resetCall = navigationResetSpy.mock.calls[0][0] as any;
    const params = resetCall?.routes?.[1]?.params;
    expect(params?.chain).toBe('btc');
  });
});

describe('PayPro account scope', () => {
  const selectedAccountAddress = '0x1111111111111111111111111111111111111111';
  const wallet = {
    id: 'selected-wallet',
    receiveAddress: selectedAccountAddress,
  } as Wallet;
  const invoiceUrl = 'https://bitpay.com/i/TestInvoiceId123';
  const embeddedPayProUris = [
    `bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa?r=${invoiceUrl}`,
    `bitcoincash:qr00upv8qjgkym8zng3f663n9qte9ljuqqcs8eep5w?r=${invoiceUrl}`,
    `bitcoincash:CcnxtMfvBHGTwoKGPSuezEuYNpGPJH6tjN?r=${invoiceUrl}`,
    `dogecoin:D6NoBXsE7YMy6mS9H31ds9svGNn7qpjiew?r=${invoiceUrl}`,
    `litecoin:LMbBz1rbFoXfBTBEdtTGHq1mk4r6iKnHze?r=${invoiceUrl}`,
  ];
  const invoice = {
    id: 'TestInvoiceId123',
    price: 10,
    currency: 'USD',
    status: 'new',
    buyerProvidedInfo: {},
  };
  const payProOptions: PayPro.PayProOptions = {
    paymentId: '10',
    time: '10',
    expires: '2019-11-05T16:29:31.754Z',
    memo: 'test memo',
    payProUrl: invoiceUrl,
    paymentOptions: [],
    verified: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(PayPro, 'GetPayProOptions')
      .mockImplementation(() => () => Promise.resolve(payProOptions));
    (axios.get as jest.Mock).mockReset().mockResolvedValue({
      data: {data: invoice},
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    `bitcoin:?r=${invoiceUrl}`,
    `ethereum:?r=${invoiceUrl}`,
    `bitpay:?r=${invoiceUrl}`,
    ...embeddedPayProUris,
  ])('keeps the selected account for %s', async data => {
    const store = configureTestStore({});
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');

    await store.dispatch(incomingData(data, {selectedAccountAddress}));

    await waitFor(() =>
      expect(navigationSpy).toHaveBeenCalledWith('PayProConfirm', {
        payProOptions,
        invoice,
        selectedAccountAddress,
      }),
    );
  });

  it.each(embeddedPayProUris)(
    'keeps the wallet selector for embedded PayPro URI %s',
    async data => {
      const store = configureTestStore({});
      const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');

      await store.dispatch(incomingData(data, {wallet}));

      await waitFor(() =>
        expect(navigationSpy).toHaveBeenCalledWith('PayProConfirm', {
          payProOptions,
          invoice,
          wallet: undefined,
        }),
      );
    },
  );

  it.each([invoiceUrl, `bitcoin:?r=${invoiceUrl}`])(
    'keeps the existing wallet preselection for %s',
    async data => {
      const store = configureTestStore({});
      const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
      if (data === invoiceUrl) {
        (axios.get as jest.Mock).mockResolvedValueOnce({data: {invoice}});
      }

      await store.dispatch(incomingData(data, {wallet}));

      await waitFor(() =>
        expect(navigationSpy).toHaveBeenCalledWith(
          'PayProConfirm',
          expect.objectContaining({payProOptions, wallet}),
        ),
      );
    },
  );

  it.each([
    invoiceUrl,
    `${invoiceUrl}?c=u`,
    'https://bitpay.com/invoice?v=3&id=TestInvoiceId123',
  ])('keeps the selected account when opening invoice %s', async data => {
    const store = configureTestStore({});
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    (axios.get as jest.Mock).mockResolvedValueOnce({
      data: {invoice: {...invoice, buyerProvidedEmail: 'test@example.com'}},
    });

    await store.dispatch(incomingData(data, {selectedAccountAddress}));

    await waitFor(() =>
      expect(navigationSpy).toHaveBeenCalledWith(
        'PayProConfirm',
        expect.objectContaining({payProOptions, selectedAccountAddress}),
      ),
    );
  });

  it('keeps the selected account after unlocking an invoice', async () => {
    const state = configureTestStore({}).getState();
    const store = configureTestStore({
      BITPAY_ID: {
        ...state.BITPAY_ID,
        apiToken: {
          ...state.BITPAY_ID.apiToken,
          [Network.mainnet]: 'test-token',
        },
      },
    });
    const request = jest
      .fn()
      .mockResolvedValueOnce({
        data: [{facade: 'userShopper', token: 'shopper-token'}],
      })
      .mockResolvedValueOnce({data: {data: {meetsRequiredTier: true}}});
    jest
      .spyOn(BitPayIdApi, 'getInstance')
      .mockReturnValue({request} as unknown as BitPayIdApi);
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');

    await store.dispatch(incomingData(invoiceUrl, {selectedAccountAddress}));

    await waitFor(() =>
      expect(navigationSpy).toHaveBeenCalledWith('PayProConfirm', {
        payProOptions,
        invoice,
        selectedAccountAddress,
      }),
    );
    expect(request).toHaveBeenCalledWith('unlockInvoice', 'shopper-token', {
      invoiceId: invoice.id,
    });
  });

  it('keeps the selected account when invoice data cannot be fetched', async () => {
    const store = configureTestStore({});
    const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
    (axios.get as jest.Mock).mockRejectedValueOnce(new Error('unavailable'));

    await store.dispatch(
      incomingData(`${invoiceUrl}?c=u`, {selectedAccountAddress}),
    );

    await waitFor(() =>
      expect(navigationSpy).toHaveBeenCalledWith(
        'PayProConfirm',
        expect.objectContaining({selectedAccountAddress}),
      ),
    );
  });

  it.each([undefined, selectedAccountAddress])(
    'keeps account scope %s and the wallet selector after login',
    async accountAddress => {
      const store = configureTestStore({});
      const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
      (axios.get as jest.Mock).mockRejectedValueOnce(new Error('unavailable'));

      await store.dispatch(
        incomingData(invoiceUrl, {
          wallet,
          selectedAccountAddress: accountAddress,
        }),
      );

      await waitFor(() =>
        expect(navigationSpy).toHaveBeenCalledWith('Login', {
          onLoginSuccess: expect.any(Function),
        }),
      );
      (axios.get as jest.Mock).mockResolvedValueOnce({data: {invoice}});
      const [, {onLoginSuccess}] = navigationSpy.mock.calls[0] as unknown as [
        string,
        {onLoginSuccess: () => void},
      ];
      onLoginSuccess();

      await waitFor(() =>
        expect(navigationSpy).toHaveBeenCalledWith(
          'PayProConfirm',
          expect.objectContaining({
            wallet: undefined,
            selectedAccountAddress: accountAddress,
          }),
        ),
      );
    },
  );

  it.each([undefined, selectedAccountAddress])(
    'keeps account scope %s and the wallet selector through the buyer email step',
    async accountAddress => {
      const store = configureTestStore({});
      const data = `${invoiceUrl}?c=u`;
      const navigationSpy = jest.spyOn(Root.navigationRef, 'navigate');
      const dispatchSpy = jest.spyOn(Root.navigationRef, 'dispatch');
      (axios.get as jest.Mock).mockResolvedValueOnce({data: {invoice}});

      await store.dispatch(
        incomingData(data, {wallet, selectedAccountAddress: accountAddress}),
      );

      await waitFor(() =>
        expect(navigationSpy).toHaveBeenCalledWith('EnterBuyerProvidedEmail', {
          data,
          selectedAccountAddress: accountAddress,
        }),
      );
      (axios.post as jest.Mock).mockResolvedValue({data: {status: 'success'}});

      await store.dispatch(
        setBuyerProvidedEmail(data, 'test@example.com', accountAddress),
      );

      await waitFor(() =>
        expect(dispatchSpy).toHaveBeenCalledWith({
          type: 'REPLACE',
          payload: {
            name: 'PayProConfirm',
            params: {
              payProOptions,
              invoice,
              wallet: undefined,
              selectedAccountAddress: accountAddress,
            },
          },
        }),
      );
    },
  );
});

describe('setBuyerProvidedEmail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('Should resolve and navigate to PayPro when status is success', async () => {
    const invoiceUrl = 'https://bitpay.com/i/TestInvoiceId123';
    const email = 'test@example.com';

    const mockPayProOptions: PayPro.PayProOptions = {
      paymentId: '10',
      time: '10',
      expires: '2019-11-05T16:29:31.754Z',
      memo: 'test memo',
      payProUrl: 'https://bitpay.com/i/TestInvoiceId123',
      paymentOptions: [],
      verified: true,
    };

    const store = configureTestStore({});

    (axios.post as jest.Mock).mockResolvedValue({
      data: {status: 'success'},
    });

    const payproSpy = jest.spyOn(PayPro, 'GetPayProOptions');
    (
      payproSpy as jest.MockedFunction<typeof PayPro.GetPayProOptions>
    ).mockImplementation(() => () => Promise.resolve(mockPayProOptions));

    (axios.get as jest.Mock).mockResolvedValue({
      data: {data: {}},
    });

    await expect(
      store.dispatch(setBuyerProvidedEmail(invoiceUrl, email)),
    ).resolves.toBeUndefined();
  });

  it('Should reject when status is not success', async () => {
    const invoiceUrl = 'https://bitpay.com/i/TestInvoiceId123';
    const email = 'test@example.com';

    const store = configureTestStore({});

    (axios.post as jest.Mock).mockResolvedValue({
      data: {status: 'error'},
    });

    await expect(
      store.dispatch(setBuyerProvidedEmail(invoiceUrl, email)),
    ).rejects.toBeUndefined();
  });

  it('Should reject when axios.post throws', async () => {
    const invoiceUrl = 'https://bitpay.com/i/TestInvoiceId123';
    const email = 'test@example.com';

    const store = configureTestStore({});

    (axios.post as jest.Mock).mockRejectedValue(new Error('network error'));

    await expect(
      store.dispatch(setBuyerProvidedEmail(invoiceUrl, email)),
    ).rejects.toBeUndefined();
  });
});
