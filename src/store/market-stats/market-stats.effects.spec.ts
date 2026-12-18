import axios from 'axios';
import {fetchMarketStats, getMarketStatsCacheKey} from './market-stats.effects';

jest.mock('axios');
jest.mock('../../managers/LogManager', () => ({
  logManager: {info: jest.fn(), warn: jest.fn()},
}));

const token = {
  fiatCode: 'usd',
  coin: 'uni',
  chain: 'eth',
  tokenAddress: '0x' + 'aB'.repeat(20),
};

it('isolates market stats by fiat and exact contract even after a ticker change', () => {
  const key = getMarketStatsCacheKey(token);
  expect(key).toBe('USD:token:eth:0x' + 'ab'.repeat(20));
  expect(
    getMarketStatsCacheKey({
      ...token,
      coin: 'new',
      chain: 'ETH',
      tokenAddress: token.tokenAddress.slice(2),
    }),
  ).toBe(key);
  for (const other of [
    {chain: 'base'},
    {fiatCode: 'EUR'},
    {tokenAddress: '0x' + 'cd'.repeat(20)},
  ]) {
    expect(getMarketStatsCacheKey({...token, ...other})).not.toBe(key);
  }
  expect(getMarketStatsCacheKey({fiatCode: 'usd', coin: 'ETH'})).toBe(
    'USD:eth',
  );
  const sol = {...token, chain: 'sol', tokenAddress: 'MiNt'};
  expect(getMarketStatsCacheKey(sol)).not.toBe(
    getMarketStatsCacheKey({...sol, tokenAddress: 'mint'}),
  );
});

it('requests a token by chain and address even when the displayed ticker differs from the provider', async () => {
  const dispatch = jest.fn();
  jest.mocked(axios.get).mockResolvedValueOnce({data: [{marketCap: 123}]});
  await (fetchMarketStats({...token, coin: 'alias'}) as any)(dispatch);
  expect(axios.get).toHaveBeenCalledWith(
    expect.stringMatching(
      /\/v1\/marketstats\/USD\?chain=eth&tokenAddress=0x[a-fA-F0-9]{40}$/,
    ),
  );
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      payload: {key: getMarketStatsCacheKey(token), data: {marketCap: 123}},
    }),
  );
});
