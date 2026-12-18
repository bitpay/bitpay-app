import React from 'react';
import {Provider} from 'react-redux';
import {act, render} from '@test/render';
import configureTestStore from '@test/store';
import {setDefaultAltCurrency} from '../../../../store/app/app.actions';
import {successGetRates} from '../../../../store/rate/rate.actions';
import * as assets from '../../../../utils/portfolio/assets';
import AssetsSection from './AssetsSection';

let mockFocusToken = 0;
jest.mock('../hooks/useScreenFocusRefreshToken', () => () => mockFocusToken);

const hour = 60 * 60 * 1000;
const renderSection = () => {
  const store = configureTestStore({});
  const preview = jest.spyOn(assets, 'buildAssetPreviewRowItemsFromWallets');
  const section = (active: boolean) => (
    <Provider store={store}>
      <AssetsSection active={active} />
    </Provider>
  );
  const view = render(section(true));
  return {
    store,
    setActive: (active: boolean) => view.rerender(section(active)),
    latest: () => preview.mock.calls[preview.mock.calls.length - 1][0],
  };
};

describe('AssetsSection', () => {
  beforeEach(() => {
    mockFocusToken = 0;
    jest.useFakeTimers().setSystemTime(25 * hour);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('keeps the last active rates and currency until Home returns', () => {
    const {store, setActive, latest} = renderSection();
    const originalRates = latest().rates;
    setActive(false);
    act(() => {
      store.dispatch(successGetRates({rates: {btc: []}, lastDayRates: {}}));
      store.dispatch(setDefaultAltCurrency({isoCode: 'EUR', name: 'Euro'}));
    });
    expect(latest().rates).toBe(originalRates);
    expect(latest().quoteCurrency).toBe('USD');

    setActive(true);
    expect(latest().rates).toBe(store.getState().RATE.rates);
    expect(latest().quoteCurrency).toBe('EUR');
  });

  it('keeps the one-day baseline until the currency changes or Home regains focus', () => {
    const {store, setActive, latest} = renderSection();
    expect(latest().baselineTimestampMs).toBe(hour);
    jest.setSystemTime(26 * hour);
    act(() => {
      store.dispatch(successGetRates({rates: {btc: []}, lastDayRates: {}}));
    });
    expect(latest().baselineTimestampMs).toBe(hour);
    act(() => {
      store.dispatch(setDefaultAltCurrency({isoCode: 'EUR', name: 'Euro'}));
    });
    expect(latest().baselineTimestampMs).toBe(2 * hour);

    setActive(false);
    jest.setSystemTime(27 * hour);
    mockFocusToken++;
    setActive(true);
    expect(latest().baselineTimestampMs).toBe(3 * hour);
  });
});
