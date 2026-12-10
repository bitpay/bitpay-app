// Resolves once isDone() holds, checked now and on every subscribe() change.
// Resolves anyway after timeoutMs, so a missed hide callback can't strand the
// caller. The result says which happened: true = done, false = timed out
export const waitUntil = (
  isDone: () => boolean,
  subscribe: (onChange: () => void) => () => void,
  timeoutMs: number,
): Promise<boolean> =>
  new Promise(resolve => {
    if (isDone()) {
      resolve(true);
      return;
    }
    let settled = false;
    let unsubscribe: (() => void) | undefined;
    const finish = (done: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      unsubscribe?.();
      resolve(done);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    unsubscribe = subscribe(() => {
      if (isDone()) {
        finish(true);
      }
    });
    // It may have flipped between the first check and the subscription
    if (isDone()) {
      finish(true);
    }
  });
