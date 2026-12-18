import React from 'react';
import {render} from '@testing-library/react-native';
import ExchangeRateScreenLayout from './ExchangeRateScreenLayout';
import {Analytics} from '../../../../store/analytics/analytics.effects';

const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate}),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: (s: string) => s}),
}));
jest.mock('../../../../contexts', () => ({
  useTheme: () => ({dark: false, colors: {background: 'white', text: 'black'}}),
}));
jest.mock('../../../../utils/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: () => false,
}));
jest.mock('../../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: jest.fn()},
}));
jest.mock('../../../../store/wallet/effects/send/send', () => ({}));
jest.mock('../../../../components/safe-area/SafeAreaView', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('../../../../components/currency-image/CurrencyImage', () => ({
  CurrencyImage: () => null,
}));
jest.mock('../../../../components/charts/ChartChangeRow', () => () => null);
jest.mock('../../../../components/archax/archax-footer', () => () => null);
jest.mock('../../../../components/styled/Containers', () => ({
  CardContainer: require('react-native').View,
  ScreenGutter: '16',
}));
jest.mock('../../../../components/styled/Text', () => {
  const {Text} = require('react-native');
  return {BaseText: Text, H2: Text, H5: Text, Link: Text};
});
jest.mock('../../../services/ExternalServicesGroup', () => ({
  ExternalServicesScreens: {ROOT_BUY_AND_SELL: 'BuyAndSellRoot'},
}));
const mockButtons = jest.fn();
jest.mock(
  '../../../tabs/home/components/LinkingButtons',
  () => (props: any) => {
    mockButtons(props);
    return null;
  },
);

it.each(['PriceAlertPush', 'Watchlist', 'HomeRoot', undefined])(
  'passes %s to the existing trade event and downstream screen',
  tradeSource => {
    jest.clearAllMocks();
    const assetContext = tradeSource
      ? {currencyAbbreviation: 'usdc', chain: 'eth', tokenAddress: '0x123'}
      : {currencyAbbreviation: 'eth', chain: 'eth'};
    const shared = {
      currencyAbbreviation: assetContext.currencyAbbreviation.toUpperCase(),
      currencyName: tradeSource ? 'USD Coin' : 'Ethereum',
      assetContext,
      tradeSource,
      walletsForAsset: [],
    } as any;
    render(
      <ExchangeRateScreenLayout
        shared={shared}
        chartSection={null}
        isRefreshing={false}
        marketPriceDisplay="$10"
        onRefresh={jest.fn()}
        topValue="$10"
        topValueIsLarge={false}
      />,
    );
    for (const action of ['Buy', 'Sell', 'Swap']) {
      expect(mockButtons).toHaveBeenCalled();
      mockButtons.mock.calls[0][0][action.toLowerCase()].cta();
      expect(Analytics.track).toHaveBeenLastCalledWith(
        'Clicked ' + action + ' Crypto',
        {
          coin: assetContext.currencyAbbreviation,
          chain: 'eth',
          context: 'PriceChart',
          ...(tradeSource ? {source: tradeSource} : {}),
        },
      );
      expect(mockNavigate).toHaveBeenLastCalledWith(
        action === 'Swap' ? 'GlobalSelect' : 'BuyAndSellRoot',
        expect.objectContaining({
          context:
            action === 'Swap' ? 'swapFrom' : action.toLowerCase() + 'Crypto',
          tradeSource,
          ...(action === 'Swap' ? {assetContext} : assetContext),
        }),
      );
    }
  },
);
