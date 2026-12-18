import {SupportedCurrencyOptions} from '../../constants/SupportedCurrencyOptions';
import {
  buildCoinCatalog,
  alertCurrency,
  alertsDeliverable,
  DEFAULT_WATCHLIST,
} from './coins';

const empty = {tokenOptionsByAddress: {}, tokenDataByAddress: {}};
describe('watchlist coin catalog', () => {
  it('groups built-ins across chains, with native selectors and aliases', () => {
    const catalog = buildCoinCatalog(SupportedCurrencyOptions, empty);
    for (const symbol of DEFAULT_WATCHLIST) {
      expect(catalog.fromSelector({coin: symbol})?.selector).toEqual({
        coin: symbol,
      });
    }
    expect(
      catalog.match({currencyAbbreviation: 'eth', chain: 'base'})?.id,
    ).toBe('coin:eth');
    expect(
      catalog.match({currencyAbbreviation: 'matic', chain: 'matic'})?.id,
    ).toBe('coin:pol');
    expect(
      catalog.match({currencyAbbreviation: 'EURC', chain: 'eth'})?.id,
    ).toBe('token:eth:0x1abaea1f7c830bd89acc67ec4af516284b1bc33c');
    expect(catalog.fromSelector({coin: 'usdc'})?.selector).toEqual({
      chain: 'eth',
      tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    });
  });
  it('groups markets across chains, using an Ethereum representative and keeping exact actions', () => {
    const token = {
      name: 'Example',
      symbol: 'EX',
      logoURI: 'https://example.test/ex.png',
      decimals: 18,
    };
    const catalog = buildCoinCatalog(
      SupportedCurrencyOptions,
      {
        ...empty,
        tokenOptionsByAddress: {
          '0xabc_m': {...token, address: '0xABC'},
          '0xdef_e': {...token, address: '0xDEF'},
          '0xaaa_base': {...token, address: '0xAAA', logoURI: 'different'},
        },
      },
      {
        'token:eth:0xdef': {
          marketId: 'ex',
          marketCapUsd: 1,
          isStableCoin: false,
        },
        'token:matic:0xabc': {
          marketId: 'ex',
          marketCapUsd: 1,
          isStableCoin: false,
        },
      },
    );
    const [coin, other] = catalog.coins.filter(entry => entry.symbol === 'EX');
    expect(coin.selector).toEqual({chain: 'eth', tokenAddress: '0xdef'});
    expect(coin.image).toEqual({uri: token.logoURI});
    expect(other.selector).toEqual({chain: 'base', tokenAddress: '0xaaa'});
    expect(
      catalog.match({
        currencyAbbreviation: 'ex',
        chain: 'matic',
        tokenAddress: '0xAbC',
      })?.id,
    ).toBe('token:matic:0xabc');
  });
  it('keeps native assets identifiable when listed tokens reuse their symbol', () => {
    const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {
        '0xabc_e': {
          name: 'Different ETH token',
          symbol: 'ETH',
          address: '0xabc',
          decimals: 18,
          logoURI: 'other.png',
        },
      },
    });
    expect(catalog.match({currencyAbbreviation: 'ETH', chain: 'eth'})?.id).toBe(
      'coin:eth',
    );
    expect(
      catalog.match({
        currencyAbbreviation: 'ETH',
        chain: 'eth',
        tokenAddress: '0xabc',
      })?.id,
    ).toBe('token:eth:0xabc');
    expect(
      catalog.match({
        currencyAbbreviation: 'ETH',
        chain: 'eth',
        tokenAddress: '0xunlisted',
      }),
    ).toBeUndefined();
  });
  it('matches built-in token names and rejects testnet or unlisted custom tokens', () => {
    const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {
        '0xabc_base': {
          name: 'USD Coin',
          symbol: 'USDC',
          address: '0xabc',
          decimals: 6,
          logoURI: 'usdc.png',
        },
      },
    });
    expect(
      catalog.match({
        currencyAbbreviation: 'usdc',
        chain: 'base',
        tokenAddress: '0xabc',
      })?.id,
    ).toBe('token:base:0xabc');
    expect(
      catalog.match({
        currencyAbbreviation: 'btc',
        chain: 'btc',
        network: 'testnet',
      }),
    ).toBeUndefined();
    expect(
      catalog.match({
        currencyAbbreviation: 'usdc',
        chain: 'eth',
        tokenAddress: '0xunlisted',
      }),
    ).toBeUndefined();
  });
  it('keeps Solana address case and a stable id as registry order changes', () => {
    const token = {
      name: 'Example',
      symbol: 'EX',
      logoURI: 'ex.png',
      decimals: 6,
    };
    const tokens = {
      AbCd_sol: {...token, address: 'AbCd'},
      '0xabc_m': {...token, address: '0xabc'},
    };
    const markets = {
      'token:sol:AbCd': {
        marketId: 'example',
        marketCapUsd: null,
        isStableCoin: false,
      },
      'token:matic:0xabc': {
        marketId: 'example',
        marketCapUsd: null,
        isStableCoin: false,
      },
    };
    const a = buildCoinCatalog(
      [],
      {...empty, tokenOptionsByAddress: tokens},
      markets,
    );
    const b = buildCoinCatalog(
      [],
      {
        ...empty,
        tokenOptionsByAddress: Object.fromEntries(
          Object.entries(tokens).reverse(),
        ),
      },
      markets,
    );
    expect(a.coins[0].id).toBe(b.coins[0].id);
    expect(a.coins[0].selector).toEqual({
      chain: 'matic',
      tokenAddress: '0xabc',
    });
    expect(
      a.match({currencyAbbreviation: 'ex', chain: 'sol', tokenAddress: 'abcd'}),
    ).toBeUndefined();
  });
  it('falls back to USD and separates push permission from delivery preferences', () => {
    expect(alertCurrency('eur')).toBe('EUR');
    expect(alertCurrency('CHF')).toBe('USD');
    expect(alertsDeliverable(true, true, false)).toBe(false);
    expect(alertsDeliverable(true, true, true)).toBe(true);
  });
});

describe('repair 2.8: built-in default selectors', () => {
  it('keeps the built-in USDC contract when a listed lookalike sorts before it', () => {
    const before = buildCoinCatalog(
      SupportedCurrencyOptions,
      empty,
    ).fromSelector({coin: 'usdc'})!;
    const after = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {
        '0x0000_e': {
          name: 'USD Coin',
          symbol: 'USDC',
          address: '0x0000',
          decimals: 6,
          logoURI: 'lookalike.png',
        },
      },
    });
    expect(after.fromSelector({coin: 'usdc'})?.selector).toEqual(
      before.selector,
    );
    expect(
      after.match({
        chain: 'eth',
        currencyAbbreviation: 'usdc',
        tokenAddress: '0x0000',
      })?.id,
    ).toBe('token:eth:0x0000');
    expect(after.fromSelector({coin: 'usdc'})?.image).toEqual(before.image);
  });
  it('defaults WETH to its built-in Polygon contract before and after Ethereum details load', () => {
    const expected = {
      chain: 'matic',
      tokenAddress: '0x7ceb23fd6bc0add59e62ac25578270cff1b9f619',
    };
    const before = buildCoinCatalog(SupportedCurrencyOptions, empty);
    expect(before.fromSelector({coin: 'weth'})?.selector).toEqual(expected);
    const after = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {
        '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2_e': {
          name: 'Wrapped Ether',
          symbol: 'WETH',
          address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
          decimals: 18,
          logoURI: 'weth.png',
        },
      },
    });
    expect(after.fromSelector({coin: 'weth'})?.selector).toEqual(expected);
    expect(
      !!after.resolveAsset({
        chain: 'eth',
        tokenAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
      }),
    ).toBe(true);
  });
});

describe('chain-and-ticker lookup priority', () => {
  const token = (name: string, symbol: string, address: string) => ({
    name,
    symbol,
    address,
    decimals: 6,
    logoURI: name + '.png',
  });
  const lookalike = token('Listed USDC lookalike', 'USDC', '0xlookalike');
  const builtins = buildCoinCatalog(SupportedCurrencyOptions, empty);
  const ethUsdc = {chain: 'eth', currencyAbbreviation: 'usdc'};
  const polygonUsdc = {chain: 'matic', currencyAbbreviation: 'usdc'};

  it.each([0, 1, 2])(
    'keeps Ethereum USDC when the listed lookalike is at position %s',
    position => {
      const entries: Array<[string, ReturnType<typeof token>]> = [
        ['0xfirst_e', token('First token', 'FIRST', '0xfirst')],
        ['0xlast_e', token('Last token', 'LAST', '0xlast')],
      ];
      entries.splice(position, 0, ['0xlookalike_e', lookalike]);
      const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
        ...empty,
        tokenOptionsByAddress: Object.fromEntries(entries),
      });
      expect(catalog.resolveAsset(ethUsdc)).toEqual(
        builtins.resolveAsset(ethUsdc),
      );
    },
  );

  it('keeps the existing Polygon USDC choice after adding a listed lookalike', () => {
    const before = builtins.resolveAsset(polygonUsdc);
    const after = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {'0xlookalike_m': lookalike},
    });
    expect(after.resolveAsset(polygonUsdc)).toEqual(before);
  });

  it('preserves the last built-in Polygon USDC choice rather than USDC.e', () => {
    expect(builtins.resolveAsset(polygonUsdc)).toMatchObject({
      builtIn: true,
      asset: {
        ...polygonUsdc,
        tokenAddress: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359',
      },
    });
  });

  it('resolves explicit addresses to their own built-in or listed assets', () => {
    const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {
        '0xlookalike_e': lookalike,
        '0xlookalike_m': lookalike,
      },
    });
    for (const input of [ethUsdc, polygonUsdc]) {
      const builtin = builtins.resolveAsset(input)!;
      expect(catalog.resolveAsset(builtin.asset)).toEqual(builtin);
      expect(
        catalog.resolveAsset({...input, tokenAddress: lookalike.address}),
      ).toMatchObject({
        builtIn: false,
        name: lookalike.name,
        image: {uri: lookalike.logoURI},
        asset: {...input, tokenAddress: lookalike.address},
      });
    }
  });

  it('keeps different listed entries with one chain and ticker ambiguous', () => {
    const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
      ...empty,
      tokenOptionsByAddress: {
        '0xa_e': token('First', 'SAME', '0xa'),
        '0xb_e': token('Second', 'SAME', '0xb'),
      },
    });
    expect(
      catalog.resolveAsset({chain: 'eth', currencyAbbreviation: 'same'}),
    ).toBeUndefined();
    expect(
      catalog.resolveAsset({chain: 'eth', tokenAddress: '0xa'})?.name,
    ).toBe('First');
    expect(
      catalog.resolveAsset({chain: 'eth', tokenAddress: '0xb'})?.name,
    ).toBe('Second');
  });

  it.each([false, true])(
    'never guesses between identical-looking listed contracts (reversed: %s)',
    reversed => {
      const entries: Array<[string, ReturnType<typeof token>]> = [
        ['0xa_e', token('Same token', 'SAME', '0xa')],
        ['0xb_e', token('Same token', 'SAME', '0xb')],
      ];
      if (reversed) entries.reverse();
      const catalog = buildCoinCatalog(SupportedCurrencyOptions, {
        ...empty,
        tokenOptionsByAddress: Object.fromEntries(entries),
      });
      expect(
        catalog.resolveAsset({chain: 'eth', currencyAbbreviation: 'same'}),
      ).toBeUndefined();
      expect(catalog.coins.filter(x => x.symbol === 'SAME')).toHaveLength(2);
    },
  );
});
