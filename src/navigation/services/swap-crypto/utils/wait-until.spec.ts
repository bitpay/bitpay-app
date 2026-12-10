import {waitUntil} from './wait-until';

const makeSource = () => {
  const listeners = new Set<() => void>();
  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    emit: () => listeners.forEach(fn => fn()),
    count: () => listeners.size,
  };
};

describe('waitUntil', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('resolves at once when already done, without subscribing', async () => {
    const source = makeSource();
    const subscribe = jest.fn(source.subscribe);
    await expect(waitUntil(() => true, subscribe, 1000)).resolves.toBe(true);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('resolves on the change that makes it done, then unsubscribes', async () => {
    const source = makeSource();
    let done = false;
    const p = waitUntil(() => done, source.subscribe, 1000);
    source.emit();
    expect(source.count()).toBe(1);
    done = true;
    source.emit();
    await expect(p).resolves.toBe(true);
    expect(source.count()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('resolves false after the timeout, then unsubscribes', async () => {
    const source = makeSource();
    const p = waitUntil(() => false, source.subscribe, 1000);
    jest.advanceTimersByTime(999);
    expect(source.count()).toBe(1);
    jest.advanceTimersByTime(1);
    await expect(p).resolves.toBe(false);
    expect(source.count()).toBe(0);
  });

  it('catches a flip between the first check and the subscription', async () => {
    const source = makeSource();
    let calls = 0;
    // false on the first check, true from then on
    const p = waitUntil(() => calls++ > 0, source.subscribe, 1000);
    await expect(p).resolves.toBe(true);
    expect(source.count()).toBe(0);
  });
});
