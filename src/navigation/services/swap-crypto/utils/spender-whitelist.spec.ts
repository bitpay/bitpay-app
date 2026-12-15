import {
  findWhitelistedSpender,
  SpenderDataWhitelist,
} from './spender-whitelist';

const BASE_ROUTER = '0x0929222bC7Cc533aecC1ccFe9d9Bd6ecbB0CBF43';
const UNISWAP_V3 = '0xE592427A0AEce92De3Edee1F18E0157C05861564';

const whitelist: SpenderDataWhitelist[] = [
  {
    address: BASE_ROUTER,
    chain: 'base',
    contractName: 'swaps.xyz Router (Base)',
    name: 'MoonPay',
    url: 'https://www.moonpay.com',
  },
  {
    // An entry from a BWS that predates the chain field
    address: UNISWAP_V3,
    contractName: 'Uniswap V3: Router',
    name: 'Uniswap',
    url: 'https://app.uniswap.org',
  },
];

const spender = (address: string, chain: string, network = 'livenet') => ({
  address,
  chain,
  network,
});

describe('findWhitelistedSpender', () => {
  it('finds a spender listed for the wallet chain', () => {
    expect(
      findWhitelistedSpender(whitelist, spender(BASE_ROUTER, 'base')),
    ).toBe(whitelist[0]);
  });

  it('does not vouch for the same address on another chain', () => {
    expect(
      findWhitelistedSpender(whitelist, spender(BASE_ROUTER, 'eth')),
    ).toBeUndefined();
    expect(
      findWhitelistedSpender(whitelist, spender(BASE_ROUTER, 'arb')),
    ).toBeUndefined();
  });

  it('matches the address and the chain in any case', () => {
    expect(
      findWhitelistedSpender(
        whitelist,
        spender(BASE_ROUTER.toLowerCase(), 'BASE'),
      ),
    ).toBe(whitelist[0]);
    expect(
      findWhitelistedSpender(
        [{...whitelist[0], chain: 'Base'}],
        spender(BASE_ROUTER.toUpperCase().replace('0X', '0x'), 'base'),
      ),
    ).toBeDefined();
  });

  it('reads an entry with no chain as Ethereum only', () => {
    expect(findWhitelistedSpender(whitelist, spender(UNISWAP_V3, 'eth'))).toBe(
      whitelist[1],
    );
    expect(
      findWhitelistedSpender(whitelist, spender(UNISWAP_V3, 'matic')),
    ).toBeUndefined();
  });

  it('does not vouch for a spender on a testnet wallet', () => {
    expect(
      findWhitelistedSpender(
        whitelist,
        spender(BASE_ROUTER, 'base', 'testnet'),
      ),
    ).toBeUndefined();
    expect(
      findWhitelistedSpender(whitelist, spender(UNISWAP_V3, 'eth', 'regtest')),
    ).toBeUndefined();
  });

  it('does not match an unknown address', () => {
    expect(
      findWhitelistedSpender(
        whitelist,
        spender('0x0000000000000000000000000000000000000001', 'base'),
      ),
    ).toBeUndefined();
  });

  it('skips malformed entries', () => {
    const malformed = [
      null,
      {chain: 'base'},
      {address: 42, chain: 'base'},
      {address: BASE_ROUTER, chain: 8453},
      ...whitelist,
    ] as unknown as SpenderDataWhitelist[];
    expect(
      findWhitelistedSpender(malformed, spender(BASE_ROUTER, 'base')),
    ).toBe(whitelist[0]);
  });

  it('does not match without a spender address', () => {
    expect(
      findWhitelistedSpender(whitelist, spender('', 'base')),
    ).toBeUndefined();
  });
});
