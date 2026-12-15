import {getPhoneCountryCodes} from './gift-card';

describe('getPhoneCountryCodes', () => {
  it('returns one entry per phone code sorted by country name', () => {
    expect(getPhoneCountryCodes(['US', 'DO'])).toEqual([
      {name: 'Dominican Republic', phone: '1809', countryCode: 'DO'},
      {name: 'Dominican Republic', phone: '1829', countryCode: 'DO'},
      {name: 'Dominican Republic', phone: '1849', countryCode: 'DO'},
      {name: 'United States', phone: '1', countryCode: 'US'},
    ]);
  });

  it('excludes Antarctica', () => {
    expect(getPhoneCountryCodes(['AQ'])).toEqual([]);
  });
});
