import {
  canKeepSwapAmount,
  combineSwapLimits,
  createSwapLimitsLoader,
  formatSwapLimit,
  getSwapAmountError,
  getSwapLimitsCacheKey,
  getSwapSendMaxCap,
  isQuotedSwapAmount,
  isSameWalletPick,
  isSwapAssetListed,
  isSwapPartnerEligible,
  isSwapToStillSupported,
  shouldAutoOpenSwapAmount,
  SwapAmountLimits,
  SwapLimitsReply,
  withSwapLimitsTimeout,
} from './swap-limits';

const fulfilled = (
  exchange: string,
  value: SwapAmountLimits | undefined,
): SwapLimitsReply => ({exchange, result: {status: 'fulfilled', value}});
const rejected = (exchange: string): SwapLimitsReply => ({
  exchange,
  result: {status: 'rejected', reason: 'boom'},
});

const btc = {currencyAbbreviation: 'btc', chain: 'btc'};
const eth = {currencyAbbreviation: 'eth', chain: 'eth'};
const usdc = {
  currencyAbbreviation: 'usdc',
  chain: 'eth',
  tokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
};

describe('swap-limits', () => {
  describe('getSwapLimitsCacheKey', () => {
    it('ignores the order of the partners and the case of the asset', () => {
      expect(getSwapLimitsCacheKey(btc, eth, ['moonpay', 'changelly'])).toEqual(
        getSwapLimitsCacheKey(
          {currencyAbbreviation: 'BTC', chain: 'BTC'},
          eth,
          ['changelly', 'moonpay'],
        ),
      );
    });

    it('tells apart direction, token and partner set', () => {
      const key = getSwapLimitsCacheKey(btc, eth, ['changelly']);
      expect(getSwapLimitsCacheKey(eth, btc, ['changelly'])).not.toEqual(key);
      expect(getSwapLimitsCacheKey(btc, usdc, ['changelly'])).not.toEqual(
        getSwapLimitsCacheKey(btc, eth, ['changelly']),
      );
      expect(
        getSwapLimitsCacheKey(btc, eth, ['changelly', 'moonpay']),
      ).not.toEqual(key);
    });
  });

  describe('combineSwapLimits', () => {
    it('takes the widest range when every partner has both limits', () => {
      const combined = combineSwapLimits([
        fulfilled('changelly', {minAmount: 0.002, maxAmount: 5}),
        fulfilled('moonpay', {minAmount: 0.001, maxAmount: 2}),
      ]);
      expect(combined.limits).toEqual({minAmount: 0.001, maxAmount: 5});
      expect(combined.byExchange).toEqual({
        changelly: {min: 0.002, max: 5},
        moonpay: {min: 0.001, max: 2},
      });
      expect(combined.complete).toBe(true);
    });

    it('leaves the range open when a partner has no limits (Thorswap)', () => {
      const combined = combineSwapLimits([
        fulfilled('changelly', {minAmount: 0.002, maxAmount: 5}),
        fulfilled('thorswap', {minAmount: undefined, maxAmount: undefined}),
      ]);
      expect(combined.limits).toEqual({
        minAmount: undefined,
        maxAmount: undefined,
      });
      expect(combined.byExchange.changelly).toEqual({min: 0.002, max: 5});
      expect(combined.byExchange.thorswap).toEqual({
        min: undefined,
        max: undefined,
      });
      expect(combined.complete).toBe(true);
    });

    it('ignores failed partners instead of throwing on them', () => {
      const combined = combineSwapLimits([
        fulfilled('changelly', undefined),
        rejected('thorswap'),
        fulfilled('moonpay', {minAmount: 0.001, maxAmount: 2}),
      ]);
      expect(combined.byExchange.changelly).toBeUndefined();
      expect(combined.byExchange.thorswap).toBeUndefined();
      expect(combined.byExchange.moonpay).toEqual({min: 0.001, max: 2});
      expect(combined.complete).toBe(false);
    });

    it('does not enforce the range of the partners that answered when one failed', () => {
      // Changelly needs 0.01; MoonPay's limits call failed, and it may well
      // take 0.005: the combined range must not turn that amount away
      const combined = combineSwapLimits([
        fulfilled('changelly', {minAmount: 0.01, maxAmount: 5}),
        rejected('moonpay'),
      ]);
      expect(combined.limits).toEqual({
        minAmount: undefined,
        maxAmount: undefined,
      });
      expect(combined.byExchange.changelly).toEqual({min: 0.01, max: 5});
      expect(combined.complete).toBe(false);
    });

    it('treats no partner at all as unknown, not as a complete open range', () => {
      const combined = combineSwapLimits([]);
      expect(combined.limits).toEqual({
        minAmount: undefined,
        maxAmount: undefined,
      });
      expect(combined.complete).toBe(false);
    });

    it('has no limits when every partner failed', () => {
      const combined = combineSwapLimits([
        rejected('changelly'),
        fulfilled('moonpay', undefined),
      ]);
      expect(combined.limits).toEqual({
        minAmount: undefined,
        maxAmount: undefined,
      });
      expect(combined.complete).toBe(false);
    });

    it('treats a zero limit as none', () => {
      const combined = combineSwapLimits([
        fulfilled('changelly', {minAmount: 0, maxAmount: 5}),
      ]);
      expect(combined.byExchange.changelly).toEqual({min: undefined, max: 5});
      expect(combined.complete).toBe(true);
    });

    it('treats an unreadable limit as unknown, not as none', () => {
      [NaN, -1, 'N/A' as unknown as number].forEach(bad => {
        const combined = combineSwapLimits([
          fulfilled('changelly', {minAmount: bad, maxAmount: 5}),
          fulfilled('moonpay', {minAmount: 0.001, maxAmount: 2}),
        ]);
        expect(combined.complete).toBe(false);
        expect(combined.limits).toEqual({
          minAmount: undefined,
          maxAmount: undefined,
        });
      });
    });

    it('treats a min above the max as unknown for that partner', () => {
      const combined = combineSwapLimits([
        fulfilled('changelly', {minAmount: 5, maxAmount: 1}),
        fulfilled('moonpay', {minAmount: 0.001, maxAmount: 2}),
      ]);
      expect(combined.complete).toBe(false);
      expect(combined.byExchange.changelly).toEqual({
        min: undefined,
        max: undefined,
      });
      expect(combined.limits).toEqual({
        minAmount: undefined,
        maxAmount: undefined,
      });
    });
  });

  describe('createSwapLimitsLoader', () => {
    it('does not cache a reply with a min above the max', async () => {
      const loader = createSwapLimitsLoader();
      const combined = await loader.load(
        loader.start(),
        'btc|eth',
        ['changelly'],
        () => Promise.resolve({minAmount: 5, maxAmount: 1}),
      );
      expect(combined?.complete).toBe(false);
      expect(loader.getCached('btc|eth')).toBeUndefined();
    });

    it('drops a reply that arrives after the screen is gone', async () => {
      const loader = createSwapLimitsLoader();
      let resolveSlow: (limits: SwapAmountLimits) => void = () => {};
      const slowLimits = new Promise<SwapAmountLimits>(resolve => {
        resolveSlow = resolve;
      });
      const pending = loader.load(
        loader.start(),
        'btc|eth',
        ['changelly'],
        () => slowLimits,
      );
      // The swap screen unmounts while the partner is still answering
      loader.cancel();
      resolveSlow({minAmount: 0.002, maxAmount: 5});

      expect(await pending).toBeUndefined();
      expect(loader.getCached('btc|eth')).toBeUndefined();
    });

    it('makes an earlier request stale once a new one starts', () => {
      const loader = createSwapLimitsLoader();
      const btcToEth = loader.start();
      expect(loader.isCurrent(btcToEth)).toBe(true);
      const btcToUsdc = loader.start();
      expect(loader.isCurrent(btcToEth)).toBe(false);
      expect(loader.isCurrent(btcToUsdc)).toBe(true);
    });

    it('drops a late reply for the previous pair and does not cache it', async () => {
      const loader = createSwapLimitsLoader();
      let resolveSlow: (limits: SwapAmountLimits) => void = () => {};
      const slowLimits = new Promise<SwapAmountLimits>(resolve => {
        resolveSlow = resolve;
      });

      // The user picks BTC -> ETH, then BTC -> USDC before ETH's range arrives
      const btcToEth = loader.load(
        loader.start(),
        'btc|eth',
        ['changelly'],
        () => slowLimits,
      );
      const btcToUsdc = await loader.load(
        loader.start(),
        'btc|usdc',
        ['changelly'],
        () => Promise.resolve({minAmount: 0.002, maxAmount: 5}),
      );
      resolveSlow({minAmount: 0.5, maxAmount: 1});

      expect(await btcToEth).toBeUndefined();
      expect(btcToUsdc?.limits).toEqual({minAmount: 0.002, maxAmount: 5});
      expect(loader.getCached('btc|usdc')).toBe(btcToUsdc);
      expect(loader.getCached('btc|eth')).toBeUndefined();
    });

    it('counts a partner that never answers as unknown', async () => {
      const loader = createSwapLimitsLoader();
      const combined = await loader.load(
        loader.start(),
        'btc|eth',
        ['changelly', 'moonpay'],
        exchange =>
          exchange === 'changelly'
            ? Promise.resolve({minAmount: 0.01, maxAmount: 5})
            : new Promise<SwapAmountLimits>(() => {}),
        {timeoutMs: 10},
      );
      expect(combined?.complete).toBe(false);
      expect(combined?.limits).toEqual({
        minAmount: undefined,
        maxAmount: undefined,
      });
      expect(loader.getCached('btc|eth')).toBeUndefined();
    });

    it('turns a partner that throws into a failed reply', async () => {
      const loader = createSwapLimitsLoader();
      const combined = await loader.load(
        loader.start(),
        'btc|eth',
        ['changelly'],
        () => {
          throw new Error('boom');
        },
      );
      expect(combined?.complete).toBe(false);
    });

    it('asks again once a cached range is a few minutes old', () => {
      let time = 0;
      const loader = createSwapLimitsLoader({ttlMs: 1000, now: () => time});
      const complete = combineSwapLimits([
        fulfilled('changelly', {minAmount: 0.002, maxAmount: 5}),
      ]);
      loader.store('btc|eth', complete);
      time = 1000;
      expect(loader.getCached('btc|eth')).toBe(complete);
      time = 1001;
      expect(loader.getCached('btc|eth')).toBeUndefined();
    });

    it('caches only complete replies, per key', () => {
      const loader = createSwapLimitsLoader();
      const complete = combineSwapLimits([
        fulfilled('changelly', {minAmount: 0.002, maxAmount: 5}),
      ]);
      const partial = combineSwapLimits([rejected('changelly')]);

      loader.store('btc|eth', complete);
      loader.store('btc|usdc', partial);

      expect(loader.getCached('btc|eth')).toBe(complete);
      expect(loader.getCached('btc|usdc')).toBeUndefined();
      expect(loader.getCached('eth|btc')).toBeUndefined();
    });

    it('does not cache an empty partner set', () => {
      const loader = createSwapLimitsLoader();
      loader.store('btc|eth', combineSwapLimits([]));
      expect(loader.getCached('btc|eth')).toBeUndefined();
    });
  });

  describe('withSwapLimitsTimeout', () => {
    it('passes a reply through and rejects one that takes too long', async () => {
      await expect(withSwapLimitsTimeout(Promise.resolve(1), 10)).resolves.toBe(
        1,
      );
      await expect(
        withSwapLimitsTimeout(new Promise(() => {}), 10),
      ).rejects.toThrow('timed out');
    });
  });

  describe('getSwapAmountError', () => {
    const limits = {minAmount: 0.01, maxAmount: 2};

    it('accepts an amount in range', () => {
      expect(getSwapAmountError({amount: 1, spendable: 3, limits})).toBe(
        undefined,
      );
    });

    it('checks the balance first, then the min and the max', () => {
      expect(getSwapAmountError({amount: 2.5, spendable: 1, limits})).toBe(
        'insufficient',
      );
      expect(getSwapAmountError({amount: 0.001, spendable: 3, limits})).toBe(
        'belowMin',
      );
      expect(getSwapAmountError({amount: 2.5, spendable: 3, limits})).toBe(
        'aboveMax',
      );
    });

    it('says nothing for an empty amount or unknown limits', () => {
      expect(getSwapAmountError({amount: 0, spendable: 3, limits})).toBe(
        undefined,
      );
      expect(getSwapAmountError({amount: 100})).toBe(undefined);
    });

    it('treats a zero balance as known, not as unknown', () => {
      expect(getSwapAmountError({amount: 0.5, spendable: 0, limits})).toBe(
        'insufficient',
      );
    });
  });

  describe('formatSwapLimit', () => {
    it('trims trailing zeros', () => {
      expect(formatSwapLimit(5, 'max')).toBe('5');
      expect(formatSwapLimit(0.0025, 'min')).toBe('0.0025');
      expect(formatSwapLimit(0.00000001, 'min')).toBe('0.00000001');
      expect(formatSwapLimit(0.00002232, 'min')).toBe('0.00002232');
    });

    it('rounds a min up and a max down, so the shown limit is accepted', () => {
      expect(formatSwapLimit(0.000000015, 'min')).toBe('0.00000002');
      expect(formatSwapLimit(0.000000015, 'max')).toBe('0.00000001');
      expect(formatSwapLimit(1.234567891, 'min')).toBe('1.2345679');
      expect(formatSwapLimit(1.234567899, 'max')).toBe('1.23456789');
    });

    it('does not move a limit that is exact but stored with float noise', () => {
      expect(formatSwapLimit(0.1 + 0.2, 'max')).toBe('0.3');
      expect(formatSwapLimit(0.07, 'min')).toBe('0.07');
    });

    it('hides a limit too small to show', () => {
      expect(formatSwapLimit(1e-18, 'min')).toBeUndefined();
      expect(formatSwapLimit(undefined, 'min')).toBeUndefined();
    });
  });

  describe('isSameWalletPick', () => {
    const selected = {id: 'eth-wallet', balance: {satSpendable: 1}};

    it('treats the selected wallet, or a refreshed copy of it, as no change', () => {
      // A no-op keeps the quote and the checkout (slide button) in place
      expect(isSameWalletPick(selected, selected)).toBe(true);
      expect(
        isSameWalletPick(
          {id: 'eth-wallet', balance: {satSpendable: 2}} as any,
          selected,
        ),
      ).toBe(true);
    });

    it('treats another wallet, or a first pick, as a change', () => {
      expect(isSameWalletPick({id: 'btc-wallet'}, selected)).toBe(false);
      expect(isSameWalletPick(selected, undefined)).toBe(false);
      expect(isSameWalletPick({}, {})).toBe(false);
    });
  });

  describe('isSwapToStillSupported', () => {
    it('keeps a To the new From can still swap into', () => {
      expect(isSwapToStillSupported('eth', 'btc', ['eth', 'usdc_e'])).toBe(
        true,
      );
    });

    it('drops a To the new From cannot reach, or that is the new From', () => {
      expect(isSwapToStillSupported('doge', 'btc', ['eth'])).toBe(false);
      expect(isSwapToStillSupported('eth', 'eth', ['eth'])).toBe(false);
      expect(isSwapToStillSupported(undefined, 'btc', ['eth'])).toBe(false);
    });
  });

  describe('isSwapAssetListed', () => {
    const coins = [
      {
        symbol: 'usdc',
        tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      },
      {symbol: 'eth'},
    ];

    it('matches the token contract, ignoring its case', () => {
      expect(isSwapAssetListed('usdc', usdc.tokenAddress, coins)).toBe(true);
      expect(isSwapAssetListed('usdc', '0xdeadbeef', coins)).toBe(false);
    });

    it('matches by symbol when either side has no contract', () => {
      expect(isSwapAssetListed('eth', undefined, coins)).toBe(true);
      expect(isSwapAssetListed('doge', undefined, coins)).toBe(false);
    });
  });

  describe('canKeepSwapAmount', () => {
    const base = {
      previousFrom: btc,
      nextFrom: {currencyAbbreviation: 'BTC', chain: 'btc'},
      amount: 0.5,
      spendable: 1,
      useSendMax: false,
    };

    it('keeps the amount for another wallet of the same asset that covers it', () => {
      expect(canKeepSwapAmount(base)).toBe(true);
    });

    it('clears it for another asset, a short balance or a MAX amount', () => {
      expect(canKeepSwapAmount({...base, nextFrom: eth})).toBe(false);
      expect(
        canKeepSwapAmount({...base, nextFrom: usdc, previousFrom: eth}),
      ).toBe(false);
      expect(canKeepSwapAmount({...base, spendable: 0.4})).toBe(false);
      expect(canKeepSwapAmount({...base, spendable: undefined})).toBe(false);
      expect(canKeepSwapAmount({...base, useSendMax: true})).toBe(false);
      expect(canKeepSwapAmount({...base, amount: 0})).toBe(false);
    });
  });

  describe('isSwapPartnerEligible', () => {
    const usdcOnEth = {
      symbol: 'usdc',
      tokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    };
    const coins = [
      {symbol: 'btc'},
      {symbol: 'eth'},
      {symbol: 'usdc', tokenAddress: usdcOnEth.tokenAddress.toLowerCase()},
    ];
    const base = {
      exchange: 'changelly',
      from: {symbol: 'btc'},
      to: usdcOnEth,
      supportedCoins: coins,
    };

    it('takes a partner that lists both sides, matching token contracts', () => {
      expect(isSwapPartnerEligible(base)).toBe(true);
      expect(
        isSwapPartnerEligible({...base, from: usdcOnEth, to: {symbol: 'btc'}}),
      ).toBe(true);
    });

    it('drops one that lists the symbol for another contract, on either side', () => {
      const otherUsdc = {symbol: 'usdc', tokenAddress: '0xdeadbeef'};
      expect(isSwapPartnerEligible({...base, to: otherUsdc})).toBe(false);
      expect(
        isSwapPartnerEligible({...base, from: otherUsdc, to: {symbol: 'btc'}}),
      ).toBe(false);
    });

    it('drops one not listing a side, with no coins, removed or out of a preset', () => {
      expect(isSwapPartnerEligible({...base, to: {symbol: 'sol'}})).toBe(false);
      expect(isSwapPartnerEligible({...base, supportedCoins: []})).toBe(false);
      expect(isSwapPartnerEligible({...base, supportedCoins: undefined})).toBe(
        false,
      );
      expect(isSwapPartnerEligible({...base, removed: true})).toBe(false);
      expect(isSwapPartnerEligible({...base, unsupportedMultisig: true})).toBe(
        false,
      );
      expect(isSwapPartnerEligible({...base, preSetPartner: 'moonpay'})).toBe(
        false,
      );
      expect(isSwapPartnerEligible({...base, preSetPartner: 'changelly'})).toBe(
        true,
      );
    });
  });

  describe('isQuotedSwapAmount', () => {
    it('matches the amount the rate was quoted for', () => {
      expect(isQuotedSwapAmount('1', 1)).toBe(true);
      expect(isQuotedSwapAmount('0.1', 0.1)).toBe(true);
      expect(isQuotedSwapAmount(0.30000000000000004, 0.3)).toBe(true);
    });

    it('catches an amount Changelly adjusted at checkout', () => {
      // Entered 1, Changelly expected 0.999: the new From was quoted for 1
      expect(isQuotedSwapAmount('1', 0.999)).toBe(false);
      expect(isQuotedSwapAmount('0.999', 1)).toBe(false);
    });

    it('passes when there is no quoted amount to compare', () => {
      expect(isQuotedSwapAmount(undefined, 1)).toBe(true);
      expect(isQuotedSwapAmount('', 1)).toBe(true);
      expect(isQuotedSwapAmount('N/A', 1)).toBe(true);
    });
  });

  describe('getSwapSendMaxCap', () => {
    it('caps an amount over the max at the max as shown', () => {
      expect(getSwapSendMaxCap(10, 5)).toBe(5);
      expect(getSwapSendMaxCap(10, 1.234567899)).toBe(1.23456789);
    });

    it('leaves an amount within the max, or with no max', () => {
      expect(getSwapSendMaxCap(5, 5)).toBeUndefined();
      expect(getSwapSendMaxCap(4, 5)).toBeUndefined();
      expect(getSwapSendMaxCap(10, undefined)).toBeUndefined();
    });

    it("rounds down to the coin's decimals when it has fewer than 8", () => {
      // 6-decimal USDC: 1.2345678 would be sent as 1.234568, over the max
      expect(getSwapSendMaxCap(10, 1.2345678, 6)).toBe(1.234567);
      expect(getSwapSendMaxCap(10, 1.13, 2)).toBe(1.13);
      expect(getSwapSendMaxCap(10, 7.9, 0)).toBe(7);
      expect(getSwapSendMaxCap(10, 3.999999999, 0)).toBe(3);
      // 8 or more decimals: the 8-decimal cap as before
      expect(getSwapSendMaxCap(10, 1.234567899, 18)).toBe(1.23456789);
      expect(getSwapSendMaxCap(10, 1.234567899, 8)).toBe(1.23456789);
    });

    it('keeps the 8-decimal cap when the max is under one base unit', () => {
      expect(getSwapSendMaxCap(10, 0.0000004, 6)).toBe(0.0000004);
    });

    it('never caps above the max', () => {
      for (const decimals of [0, 2, 6, 8, 18]) {
        for (const max of [0.1, 1.13, 1.2345678, 3.999999999, 1234.56789]) {
          const cap = getSwapSendMaxCap(1e9, max, decimals)!;
          expect(cap).toBeLessThanOrEqual(max);
        }
      }
    });
  });

  describe('shouldAutoOpenSwapAmount', () => {
    const ready = {
      pendingPick: true,
      hasFrom: true,
      hasTo: true,
      amount: undefined,
      useSendMax: false,
      loading: false,
      anotherSheetVisible: false,
    };

    it('opens once a pick completes the pair with no amount', () => {
      expect(shouldAutoOpenSwapAmount(ready)).toBe(true);
      expect(shouldAutoOpenSwapAmount({...ready, amount: 0})).toBe(true);
    });

    it('does not open without a user pick (preselection on mount)', () => {
      expect(shouldAutoOpenSwapAmount({...ready, pendingPick: false})).toBe(
        false,
      );
    });

    it('waits for both wallets', () => {
      expect(shouldAutoOpenSwapAmount({...ready, hasFrom: false})).toBe(false);
      expect(shouldAutoOpenSwapAmount({...ready, hasTo: false})).toBe(false);
    });

    it('leaves an amount already set alone', () => {
      expect(shouldAutoOpenSwapAmount({...ready, amount: 0.01})).toBe(false);
      expect(shouldAutoOpenSwapAmount({...ready, useSendMax: true})).toBe(
        false,
      );
    });

    it('waits while loading or while another sheet is open', () => {
      expect(shouldAutoOpenSwapAmount({...ready, loading: true})).toBe(false);
      expect(
        shouldAutoOpenSwapAmount({...ready, anotherSheetVisible: true}),
      ).toBe(false);
    });
  });
});
