import {
  captureGenerations,
  classifySwapError,
  createCheckoutLock,
  getMoonpayCheckoutErrorStage,
  getSwapCreateTxErrorMessage,
  getSwapErrorRecovery,
  getSwapErrorText,
  getSwapErrorUserMessage,
  getSwapUserErrorMessage,
  isSwapQuoteExpired,
  parseSwapExpiry,
  runAfterBroadcast,
  runExclusive,
  runSwapRetry,
  shouldHandleQuoteExpiry,
  swapUserError,
} from './swap-error-recovery';

describe('swap-error-recovery', () => {
  describe('getSwapErrorRecovery', () => {
    it('lets the user retry while nothing has been signed', () => {
      expect(getSwapErrorRecovery('quote')).toBe('retry');
      expect(getSwapErrorRecovery('checkout')).toBe('retry');
    });

    it('never retries once an approve or the swap tx may be out', () => {
      expect(getSwapErrorRecovery('approval')).toBe('eject');
      expect(getSwapErrorRecovery('broadcast')).toBe('eject');
    });

    it('ejects when there is nothing to swap with', () => {
      expect(getSwapErrorRecovery('config')).toBe('eject');
    });

    it('sends amount and balance problems to the amount editor, not a retry', () => {
      for (const kind of ['amountOutOfRange', 'insufficientFunds'] as const) {
        expect(getSwapErrorRecovery('quote', {kind})).toBe('editAmount');
        expect(getSwapErrorRecovery('checkout', {kind})).toBe('editAmount');
        // Never once something may be signed
        expect(
          getSwapErrorRecovery('checkout', {kind, signAttempted: true}),
        ).toBe('eject');
        expect(getSwapErrorRecovery('approval', {kind})).toBe('eject');
      }
      expect(getSwapErrorRecovery('checkout', {kind: 'rateExpired'})).toBe(
        'retry',
      );
      expect(getSwapErrorRecovery('checkout', {kind: 'unknown'})).toBe('retry');
    });

    it('never retries once publishAndSign was attempted, whatever the stage', () => {
      expect(getSwapErrorRecovery('quote', {signAttempted: true})).toBe(
        'eject',
      );
      expect(getSwapErrorRecovery('checkout', {signAttempted: true})).toBe(
        'eject',
      );
      expect(getSwapErrorRecovery('checkout', {signAttempted: false})).toBe(
        'retry',
      );
    });
  });

  describe('getMoonpayCheckoutErrorStage', () => {
    it('makes every checkout error after a confirmed approval terminal', () => {
      expect(getMoonpayCheckoutErrorStage(true)).toBe('approval');
      expect(getSwapErrorRecovery(getMoonpayCheckoutErrorStage(true))).toBe(
        'eject',
      );
    });

    it('keeps the retry before any approval', () => {
      expect(getMoonpayCheckoutErrorStage(false)).toBe('checkout');
      expect(getMoonpayCheckoutErrorStage(undefined)).toBe('checkout');
      expect(getSwapErrorRecovery(getMoonpayCheckoutErrorStage())).toBe(
        'retry',
      );
    });
  });

  describe('shouldHandleQuoteExpiry', () => {
    it('opens the new-quote panel for a fresh expiry', () => {
      expect(
        shouldHandleQuoteExpiry({
          signAttempted: false,
          expiresAt: 100,
          checkoutGen: 1,
        }),
      ).toBe(true);
    });

    it('ignores an expiry while signing, so no retry is offered', () => {
      expect(
        shouldHandleQuoteExpiry({
          signAttempted: true,
          expiresAt: 100,
          checkoutGen: 1,
        }),
      ).toBe(false);
    });

    it('handles each expiry once, even if the countdown remounts', () => {
      expect(
        shouldHandleQuoteExpiry({
          signAttempted: false,
          expiresAt: 100,
          checkoutGen: 1,
          handledFor: {checkoutGen: 1, expiresAt: 100},
        }),
      ).toBe(false);
      expect(
        shouldHandleQuoteExpiry({
          signAttempted: false,
          expiresAt: 200,
          checkoutGen: 1,
          handledFor: {checkoutGen: 1, expiresAt: 100},
        }),
      ).toBe(true);
    });

    it('handles a retried order that kept the same payTill', () => {
      // Changelly can hand the new order the old order's payTill: the new
      // checkout must still expire and offer a new quote
      expect(
        shouldHandleQuoteExpiry({
          signAttempted: false,
          expiresAt: 100,
          checkoutGen: 2,
          handledFor: {checkoutGen: 1, expiresAt: 100},
        }),
      ).toBe(true);
    });

    it('does nothing without a known expiry', () => {
      expect(
        shouldHandleQuoteExpiry({signAttempted: false, checkoutGen: 1}),
      ).toBe(false);
    });
  });

  describe('isSwapQuoteExpired', () => {
    it('counts 00:00 as expired, so a slide at the boundary is refused', () => {
      expect(isSwapQuoteExpired(100, 99)).toBe(false);
      expect(isSwapQuoteExpired(100, 100)).toBe(true);
      expect(isSwapQuoteExpired(100, 101)).toBe(true);
      expect(isSwapQuoteExpired(undefined, 101)).toBe(false);
    });
  });

  describe('parseSwapExpiry', () => {
    it('reads an ISO date as unix seconds', () => {
      expect(parseSwapExpiry('2026-01-01T00:00:10.500Z')).toBe(1767225610);
    });

    it('treats a missing or unparseable payTill as no expiry', () => {
      expect(parseSwapExpiry('not a date')).toBeUndefined();
      expect(parseSwapExpiry(undefined)).toBeUndefined();
      expect(parseSwapExpiry(null)).toBeUndefined();
    });
  });

  describe('captureGenerations', () => {
    it('reports a replaced checkout, so a stale error sheet is dropped', () => {
      const changelly = {current: 3};
      const moonpay = {current: 7};
      const replaced = captureGenerations([changelly, moonpay]);
      expect(replaced()).toBe(false);
      moonpay.current++;
      expect(replaced()).toBe(true);
    });

    it('stays current while nothing restarts', () => {
      const gen = {current: 1};
      const replaced = captureGenerations([gen]);
      expect(replaced()).toBe(false);
      expect(replaced()).toBe(false);
    });
  });

  describe('runExclusive', () => {
    it('drops a second retry while the first is still running', async () => {
      const inFlight = {current: false};
      let release: () => void = () => {};
      const fn = jest.fn(
        () =>
          new Promise<void>(resolve => {
            release = resolve;
          }),
      );
      const first = runExclusive(inFlight, fn);
      const second = runExclusive(inFlight, fn);
      await expect(second).resolves.toBe(false);
      expect(fn).toHaveBeenCalledTimes(1);
      release();
      await expect(first).resolves.toBe(true);
      expect(inFlight.current).toBe(false);
      await expect(runExclusive(inFlight, async () => {})).resolves.toBe(true);
    });

    it('frees the guard when the run throws', async () => {
      const inFlight = {current: false};
      await expect(
        runExclusive(inFlight, async () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(inFlight.current).toBe(false);
    });
  });

  describe('createCheckoutLock', () => {
    it('locks the checkout from the approve swipe until the allowance is in', () => {
      const onChange = jest.fn();
      const lock = createCheckoutLock(onChange);
      expect(lock.isLocked()).toBe(false);

      lock.setApproveAttempted(true);
      expect(lock.isLocked()).toBe(true);
      expect(lock.isApproveAttempted()).toBe(true);
      expect(onChange).toHaveBeenLastCalledWith({
        signAttempted: false,
        approveAttempted: true,
      });

      // Allowance confirmed: the swap sign takes the lock over
      lock.setApproveAttempted(false);
      expect(lock.isLocked()).toBe(false);
      lock.setSignAttempted(true);
      expect(lock.isLocked()).toBe(true);
      expect(lock.getState()).toEqual({
        signAttempted: true,
        approveAttempted: false,
      });
    });

    it('stays locked while either phase holds it', () => {
      const lock = createCheckoutLock();
      lock.setApproveAttempted(true);
      lock.setSignAttempted(true);
      lock.setSignAttempted(false);
      expect(lock.isLocked()).toBe(true);
    });
  });

  describe('runSwapRetry', () => {
    const setup = () => {
      const gen = {current: 1};
      let releaseSheet: () => void = () => {};
      const opts = {
        inFlightRef: {current: false},
        isLocked: jest.fn(() => false),
        isMounted: jest.fn(() => true),
        generations: [gen],
        waitForSheet: jest.fn(
          () =>
            new Promise<void>(resolve => {
              releaseSheet = resolve;
            }),
        ),
        restart: jest.fn(),
      };
      return {gen, opts, release: () => releaseSheet()};
    };

    it('restarts the quote when nothing changed', async () => {
      const {opts, release} = setup();
      const run = runSwapRetry(opts);
      await Promise.resolve();
      release();
      await expect(run).resolves.toBe(true);
      expect(opts.restart).toHaveBeenCalledTimes(1);
    });

    it('refuses when the checkout was replaced during the wait', async () => {
      const {gen, opts, release} = setup();
      const run = runSwapRetry(opts);
      await Promise.resolve();
      gen.current++;
      release();
      await expect(run).resolves.toBe(false);
      expect(opts.restart).not.toHaveBeenCalled();
      expect(opts.inFlightRef.current).toBe(false);
    });

    it('refuses when the checkout was locked during the wait', async () => {
      const {opts, release} = setup();
      const run = runSwapRetry(opts);
      await Promise.resolve();
      opts.isLocked.mockReturnValue(true);
      release();
      await expect(run).resolves.toBe(false);
      expect(opts.restart).not.toHaveBeenCalled();
    });

    it("refuses up front when the caller's checkout is gone", async () => {
      const {opts} = setup();
      await expect(
        runSwapRetry({...opts, isReplaced: () => true}),
      ).resolves.toBe(false);
      expect(opts.waitForSheet).not.toHaveBeenCalled();
      expect(opts.restart).not.toHaveBeenCalled();
    });
  });

  describe('runAfterBroadcast', () => {
    it('logs a failed step, runs its fallback and carries on', async () => {
      const order: string[] = [];
      const onError = jest.fn();
      await expect(
        runAfterBroadcast(
          [
            {
              name: 'record',
              run: () => {
                throw new Error('storage full');
              },
            },
            {
              name: 'paymentSent',
              run: async () => {
                throw new Error('no modal');
              },
              fallback: () => order.push('fallback'),
            },
            {name: 'leave', run: () => order.push('leave')},
          ],
          onError,
        ),
      ).resolves.toBeUndefined();
      expect(order).toEqual(['fallback', 'leave']);
      expect(onError.mock.calls.map(([name]) => name)).toEqual([
        'record',
        'paymentSent',
      ]);
    });

    it('never throws, even when the fallback or the logger does', async () => {
      await expect(
        runAfterBroadcast(
          [
            {
              name: 'paymentSent',
              run: () => {
                throw new Error('a');
              },
              fallback: () => {
                throw new Error('b');
              },
            },
          ],
          () => {
            throw new Error('logger');
          },
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('swapUserError', () => {
    it('only lets our own messages through', () => {
      expect(
        getSwapUserErrorMessage(swapUserError('Insufficient funds for fee.')),
      ).toBe('Insufficient funds for fee.');
      expect(
        getSwapUserErrorMessage(new Error('Cannot convert x to a BigInt')),
      ).toBeUndefined();
      expect(getSwapUserErrorMessage('raw')).toBeUndefined();
      expect(getSwapUserErrorMessage(undefined)).toBeUndefined();
    });
  });

  describe('getSwapErrorText', () => {
    it('reads the provider wording from the usual shapes', () => {
      expect(getSwapErrorText('raw')).toBe('raw');
      expect(getSwapErrorText({error: {message: 'a', code: -32602}})).toBe('a');
      expect(getSwapErrorText({error: {error: 'b'}})).toBe('b');
      expect(getSwapErrorText({error: 'c'})).toBe('c');
      expect(getSwapErrorText({response: {data: {message: 'd'}}})).toBe('d');
      expect(getSwapErrorText(new Error('e'))).toBe('e');
      expect(getSwapErrorText({foo: 1})).toBe('{"foo":1}');
      expect(getSwapErrorText(undefined)).toBe('');
      expect(getSwapErrorText(null)).toBe('');
    });
  });

  describe('classifySwapError', () => {
    it('treats the Changelly fixed-rate codes as an expired rate only without other wording', () => {
      expect(classifySwapError({error: {code: -32603}})).toBe('rateExpired');
      expect(classifySwapError({code: -32602, message: ''})).toBe(
        'rateExpired',
      );
      expect(
        classifySwapError({code: -32602, message: 'Invalid rate id'}),
      ).toBe('rateExpired');
      expect(classifySwapError({code: -32603, message: 'Offer expired'})).toBe(
        'rateExpired',
      );
    });

    it('does not read every invalid-params error as an expired rate', () => {
      // Same JSON-RPC codes, but about the request, not the rate: retrying
      // the quote would not help
      expect(
        classifySwapError({code: -32603, message: 'Rate limit exceeded'}),
      ).not.toBe('rateExpired');
      expect(classifySwapError({code: -32603, message: 'ratelimit'})).not.toBe(
        'rateExpired',
      );
      expect(classifySwapError({code: -32602, message: 'whatever'})).toBe(
        'unknown',
      );
      expect(
        classifySwapError({code: -32602, message: 'Invalid address'}),
      ).toBe('unknown');
    });

    it('reads the wording before the generic JSON-RPC codes', () => {
      expect(
        classifySwapError({
          error: {
            code: -32602,
            message: 'Invalid amount: minimal amount is 0.05',
          },
        }),
      ).toBe('amountOutOfRange');
      expect(
        classifySwapError({code: -32603, message: 'Insufficient balance'}),
      ).toBe('insufficientFunds');
      expect(
        classifySwapError({code: -32602, message: "Can't exchange this pair"}),
      ).toBe('pairUnavailable');
    });

    it('reads insufficient funds before a gateway status', () => {
      expect(
        classifySwapError({
          status: 503,
          response: {status: 503, data: {message: 'Insufficient funds'}},
        }),
      ).toBe('insufficientFunds');
    });

    it('does not read fee or liquidity shortfalls as the user balance', () => {
      expect(classifySwapError('Insufficient funds for fee')).toBe('unknown');
      expect(classifySwapError('Insufficient liquidity')).toBe('unknown');
    });

    it('does not read slippage or rate limits as amount limits', () => {
      expect(classifySwapError('Slippage too high')).toBe('unknown');
      expect(
        classifySwapError('You reached the maximum number of requests'),
      ).toBe('unknown');
    });

    it('needs a rate, quote or offer to call something expired', () => {
      expect(classifySwapError('Token expired')).toBe('unknown');
      expect(classifySwapError('Request expired')).toBe('unknown');
      expect(classifySwapError('The quote has expired')).toBe('rateExpired');
      expect(classifySwapError('Invalid rate id')).toBe('rateExpired');
    });

    it('treats gateway and timeout statuses as network errors', () => {
      expect(classifySwapError({response: {status: 504}})).toBe('network');
      expect(classifySwapError({status: 503})).toBe('network');
    });

    it('classifies by the provider wording', () => {
      expect(classifySwapError('Rate expired')).toBe('rateExpired');
      expect(classifySwapError('rateId already used')).toBe('rateExpired');
      expect(classifySwapError('Insufficient balance')).toBe(
        'insufficientFunds',
      );
      expect(classifySwapError('Amount is less than minimum 0.01')).toBe(
        'amountOutOfRange',
      );
      expect(classifySwapError('Amount too high')).toBe('amountOutOfRange');
      expect(classifySwapError("Can't exchange this pair")).toBe(
        'pairUnavailable',
      );
      expect(classifySwapError('No route found')).toBe('pairUnavailable');
      expect(classifySwapError(new Error('Network request failed'))).toBe(
        'network',
      );
      expect(classifySwapError('timeout of 15000ms exceeded')).toBe('network');
    });

    it('reads only transport failures as network errors', () => {
      expect(classifySwapError('Network error')).toBe('network');
      expect(classifySwapError('connect ECONNREFUSED 10.0.0.1:443')).toBe(
        'network',
      );
      expect(classifySwapError('socket hang up')).toBe('network');
      expect(classifySwapError('Request timed out')).toBe('network');
      // The coin's network, not the connection, and not an expired rate
      // either, whatever the JSON-RPC code
      expect(
        classifySwapError({code: -32602, message: 'Invalid network: trx'}),
      ).toBe('unknown');
      expect(classifySwapError('Invalid network')).toBe('unknown');
      expect(classifySwapError('Connection to the partner is disabled')).toBe(
        'unknown',
      );
    });

    it('reads "already used" as expired only for a rate, quote or offer', () => {
      expect(classifySwapError('Quote already used')).toBe('rateExpired');
      expect(classifySwapError('The rate id was already used')).toBe(
        'rateExpired',
      );
      expect(classifySwapError('Address already used')).toBe('unknown');
      expect(classifySwapError('Nonce already used')).toBe('unknown');
    });

    it('reads not supported as a pair problem only for a pair or currency', () => {
      expect(classifySwapError('Pair is not supported')).toBe(
        'pairUnavailable',
      );
      expect(classifySwapError('Unsupported currency')).toBe('pairUnavailable');
      expect(classifySwapError('This token is not supported')).toBe(
        'pairUnavailable',
      );
      expect(classifySwapError('Currency XYZ is unsupported')).toBe(
        'pairUnavailable',
      );
      expect(classifySwapError('Network not supported')).toBe('unknown');
      expect(classifySwapError('Unsupported address format')).toBe('unknown');
      expect(classifySwapError('Method not supported')).toBe('unknown');
    });

    it('does not read an expired session as an expired quote', () => {
      expect(classifySwapError('Session expired')).toBe('unknown');
    });

    it('falls back to unknown', () => {
      expect(classifySwapError('Internal server error')).toBe('unknown');
      expect(classifySwapError(undefined)).toBe('unknown');
      expect(classifySwapError({})).toBe('unknown');
    });
  });

  describe('getSwapErrorUserMessage', () => {
    it('maps each kind to a short message instead of the raw text', () => {
      expect(getSwapErrorUserMessage({code: -32602})).toBe(
        'This quote expired. Get a new quote to continue.',
      );
      expect(getSwapErrorUserMessage('Amount is below minimum')).toBe(
        "This amount is outside the partner's limits. Try a different amount.",
      );
      expect(getSwapErrorUserMessage('Insufficient funds in wallet')).toBe(
        'Insufficient funds',
      );
      expect(getSwapErrorUserMessage('pair is disabled')).toBe(
        "Can't exchange this currencies, please try again later.",
      );
      expect(getSwapErrorUserMessage('ECONNRESET')).toBe(
        'Could not reach the swap partner. Check your connection and try again.',
      );
    });

    it('uses the generic or the given fallback for unknown errors', () => {
      expect(getSwapErrorUserMessage('Internal error XYZ-123')).toBe(
        'Could not prepare the swap. Please try again.',
      );
      expect(getSwapErrorUserMessage('Internal error', 'Fallback')).toBe(
        'Fallback',
      );
    });
  });

  describe('getSwapCreateTxErrorMessage', () => {
    it('shows the translated BWS reason from a createTx notification', () => {
      expect(
        getSwapCreateTxErrorMessage({
          type: 'error',
          title: 'Error',
          message: 'Not enough gas',
        }),
      ).toBe('Error creating transaction: Not enough gas');
    });

    it('maps anything else and keeps the createTx title as fallback', () => {
      expect(getSwapCreateTxErrorMessage(new Error('socket hang up'))).toBe(
        'Could not reach the swap partner. Check your connection and try again.',
      );
      expect(getSwapCreateTxErrorMessage(new Error('boom'))).toBe(
        'Error creating transaction',
      );
      expect(getSwapCreateTxErrorMessage(undefined)).toBe(
        'Error creating transaction',
      );
    });
  });
});
