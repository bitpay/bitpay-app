import React from 'react';
import {act, render} from '@testing-library/react-native';
import WalletSelector from './externalServicesWalletSelector';
import {getExternalServiceSymbol} from '../utils/external-services-utils';

const mockDispatch = jest.fn();
const mockAdd = jest.fn();
const mockError = jest.fn();
let mockDismiss: (wallet?: unknown, create?: unknown) => void;
let mockHide: () => void;
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (s: string) => s}),
}));
jest.mock('@/contexts', () => ({
  useOngoingProcess: () => ({
    hideOngoingProcess: jest.fn(),
    showOngoingProcess: jest.fn(),
  }),
  useTheme: () => ({dark: false, colors: {background: 'white', text: 'black'}}),
}));
jest.mock('@/utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (select: any) => select(mockState),
  useLogger: () => ({debug: jest.fn()}),
}));
jest.mock('@/components/currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));
jest.mock('@/components/styled/Text', () => ({
  BaseText: require('react-native').Text,
}));
jest.mock('@/components/modal/base/sheet/SheetModal', () => (props: any) => {
  mockHide = props.onModalHide;
  return props.children;
});
jest.mock(
  '@/navigation/wallet/screens/usePreloadedCustomGlobalSelectList',
  () => () => ({preloadedListRef: {current: null}}),
);
jest.mock('@/navigation/wallet/screens/GlobalSelect', () => (props: any) => {
  mockDismiss = props.globalSelectOnDismiss;
  return null;
});
jest.mock('@/store/wallet/effects/create/create', () => ({
  addWallet: (data: unknown) => mockAdd(data),
}));
jest.mock('@/store/wallet/effects/errors/errors', () => ({
  showWalletError: (type: string) => mockError(type),
}));
jest.mock('@/store/wallet/effects/tss-send/tss-send', () => ({
  isTSSKey: () => false,
}));
jest.mock('@/navigation/wallet/components/ErrorMessages', () => ({}));
jest.mock('./ExternalServicesLoadingWalletSkeleton', () => () => null);
jest.mock('../buy-crypto/utils/buy-crypto-utils', () => ({
  getLastPurchaseWalletIdForRequest: () => 'previous',
}));
jest.mock('@/utils/helper-methods', () => ({
  getBadgeImg: () => '',
  getCurrencyAbbreviation: (coin: string, chain: string) =>
    coin === chain ? coin : coin + '_e',
  sleep: () => Promise.resolve(),
}));
jest.mock('@/store/wallet/effects/send/send', () => ({}));
jest.mock('@/store/wallet/effects/fee/fee', () => ({}));
jest.mock('@/store/app/app.actions', () => ({}));
jest.mock('@/store/analytics/analytics.effects', () => ({
  Analytics: {track: jest.fn()},
}));
jest.mock('@/store/wallet/wallet.actions', () => ({}));

const previous = {
  id: 'previous',
  keyId: 'key',
  network: 'livenet',
  walletName: 'USDC',
  currencyAbbreviation: 'usdc',
  chain: 'eth',
  tokenAddress: '0xaaa',
  balance: {satSpendable: 100},
  credentials: {},
  isComplete: () => true,
};
const target = {...previous, id: 'target', tokenAddress: '0xbbb'};
const mockState = {
  WALLET: {
    keys: {key: {id: 'key', backupComplete: true, wallets: [previous, target]}},
  },
  BUY_CRYPTO: {opts: {}},
  APP: {homeCarouselConfig: []},
};
const open = (context: 'buyCrypto' | 'sellCrypto', listed: string) => {
  const selected = jest.fn();
  const symbol = getExternalServiceSymbol('usdc', 'eth');
  const currencies = [
    {
      currencyAbbreviation: 'usdc',
      symbol,
      chain: 'eth',
      name: 'USD Coin',
      tokenAddress: listed,
    },
  ];
  const params = {
    currencyAbbreviation: 'usdc',
    chain: 'eth',
    tokenAddress: '0xBBB',
  };
  render(
    <WalletSelector
      navigation={{}}
      route={{params}}
      context={context}
      {...params}
      buyCryptoSupportedCoins={[symbol]}
      buyCryptoSupportedCoinsFullObj={currencies}
      sellCryptoSupportedCoins={[symbol]}
      sellCryptoSupportedCoinsFullObj={currencies}
      onWalletSelected={selected}
    />,
  );
  return selected;
};

describe.each(['buyCrypto', 'sellCrypto'] as const)(
  '%s from a chart',
  context => {
    it('skips a previously used namesake and selects the exact contract', () => {
      expect(open(context, '0xbbb')).toHaveBeenCalledWith(target);
    });
    it('leaves an unsupported contract unselected', () => {
      expect(open(context, '0xaaa')).not.toHaveBeenCalled();
    });
    it('does not substitute the only available wallet when the requested one is missing', () => {
      mockState.WALLET.keys.key.wallets = [previous];
      try {
        expect(open(context, '0xbbb')).not.toHaveBeenCalled();
      } finally {
        mockState.WALLET.keys.key.wallets = [previous, target];
      }
    });
  },
);

describe('explicit Buy picker selection from a native chart', () => {
  const coin = {
    currencyAbbreviation: 'usdc',
    chain: 'eth',
    name: 'USD Coin',
    symbol: 'usdc_e',
    tokenAddress: target.tokenAddress,
  };
  const key = mockState.WALLET.keys.key;
  const btc = {
    ...previous,
    id: 'btc',
    currencyAbbreviation: 'btc',
    chain: 'btc',
    tokenAddress: undefined,
  };
  const select = async (
    existing?: typeof target,
    address = coin.tokenAddress,
  ) => {
    const onWalletSelected = jest.fn();
    mockAdd.mockReturnValue({type: 'CREATE'});
    mockDispatch.mockImplementation(action =>
      action?.type === 'CREATE' ? target : action,
    );
    const params = {
      context: 'buyCrypto' as const,
      chain: 'btc',
      currencyAbbreviation: 'btc',
      tokenAddress: null,
    };
    render(
      <WalletSelector
        route={{params}}
        navigation={{}}
        {...params}
        buyCryptoSupportedCoins={['btc', 'usdc_e']}
        buyCryptoSupportedCoinsFullObj={[
          {...btc, name: 'Bitcoin', symbol: 'btc'},
          coin,
        ]}
        sellCryptoSupportedCoins={[]}
        onWalletSelected={onWalletSelected}
      />,
    );
    expect(onWalletSelected).toHaveBeenCalledWith(btc);
    await act(async () => {
      mockDismiss(
        existing,
        existing
          ? undefined
          : {
              key,
              currency: {...coin, tokenAddress: address, isToken: true},
              options: {},
            },
      );
      mockHide();
    });
    return onWalletSelected;
  };
  beforeEach(() => {
    jest.clearAllMocks();
    key.wallets = [btc as any];
  });
  afterEach(() => {
    key.wallets = [previous, target];
  });
  it('allows choosing and creating a supported token instead of BTC', async () => {
    const selectWallet = await select();
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockError).not.toHaveBeenCalled();
    expect(selectWallet).toHaveBeenLastCalledWith(target);
  });
  it('accepts an existing supported wallet chosen by the user', async () => {
    key.wallets.push(target);
    const selectWallet = await select(target);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(selectWallet).toHaveBeenLastCalledWith(target);
  });
  it('rejects a namesake before dispatching wallet creation', async () => {
    const selectWallet = await select(undefined, previous.tokenAddress);
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockError).toHaveBeenCalledWith('walletNotSupportedToBuy');
    expect(selectWallet).toHaveBeenCalledTimes(1);
  });
});
