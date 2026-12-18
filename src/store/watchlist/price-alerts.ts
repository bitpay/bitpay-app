import {
  PriceAlertsError,
  priceAlertsError,
  type PriceAlertsApi,
} from '../../api/price-alerts';
import type {
  PriceAlert,
  PriceAlertRegistration,
  PriceAlertThreshold,
  PriceAlertsResponse,
  PriceAlertPreferences,
} from '../../api/price-alerts/price-alerts.types';
import {reviewSheet} from './alert-form';
import {
  alertCurrency,
  selectorKey,
  watchlistId,
  watchlistCoin,
  type CoinCatalog,
} from './coins';
import {checkWatchlistCapacity} from './watchlist.groups';
import {
  RegistrationWriter,
  updateAlertCurrency,
} from './price-alerts.preferences';
import {
  emptyAlertContext,
  type AlertContextState,
  type AlertRequest,
  type WatchlistCoin,
  type WatchlistState,
} from './watchlist.models';

export interface AlertEnvironment {
  context?: string;
  externalUserId?: string;
  pushEnabled?: boolean;
  currency: string;
}
type Api = Pick<PriceAlertsApi, 'list' | 'register' | 'save' | 'remove'>;
interface Dependencies {
  read: () => WatchlistState;
  write: (state: WatchlistState) => void;
  catalog: () => CoinCatalog;
  environment: () => AlertEnvironment;
  api: () => Api;
  getBrazeDeviceId: () => Promise<string | null>;
}

// Display metadata can change while a delete is pending. Preserve the
// selector of this particular addition until the user removes the row.
function refreshItems(items: WatchlistCoin[], catalog: CoinCatalog) {
  return items.map(item => {
    const updated = catalog.fromSelector(item.selector);
    return updated?.id === item.id
      ? {...updated, selector: item.selector}
      : item;
  });
}

function applyRules(
  state: WatchlistState,
  key: string,
  context: AlertContextState,
  catalog: CoinCatalog,
) {
  const items = refreshItems(state.items, catalog);
  const known = new Set(items.map(item => item.id));
  const alerts: AlertContextState['alerts'] = {};
  const unresolved: PriceAlert[] = [];
  for (const rule of [
    ...Object.values(context.alerts).map(entry => entry.alert),
    ...context.unresolved,
  ]) {
    const id = watchlistId(rule);
    if (!known.has(id)) {
      const coin = catalog.fromSelector(rule);
      if (!coin) {
        unresolved.push(rule);
        continue;
      }
      items.push(coin);
      known.add(id);
    }
    alerts[id] = {alert: rule};
  }
  return reviewSheet({
    ...state,
    items,
    contexts: {...state.contexts, [key]: {...context, alerts, unresolved}},
  });
}

export class PriceAlerts {
  private readonly writers = new Map<string, RegistrationWriter>();
  // Rules belong to the signing identity and endpoint, across Braze profiles.
  private readonly ruleWrites = new Map<string, Promise<unknown>>();
  constructor(private readonly deps: Dependencies) {}

  private writer(key: string) {
    let writer = this.writers.get(key);
    if (!writer) {
      writer = new RegistrationWriter(this.context(key).registration);
      this.writers.set(key, writer);
    }
    return writer;
  }

  private current(req: AlertRequest) {
    const env = this.deps.environment();
    return (
      this.deps.read().request === req &&
      env.context === req.key &&
      env.externalUserId === req.user
    );
  }
  private context(key: string) {
    return this.deps.read().contexts[key] ?? emptyAlertContext();
  }

  private updateContext(
    key: string,
    patch: Partial<AlertContextState>,
    changes: Partial<WatchlistState> = {},
  ) {
    const state = this.deps.read();
    this.deps.write({
      ...state,
      ...changes,
      contexts: {...state.contexts, [key]: {...this.context(key), ...patch}},
    });
  }

  // One active request per signing identity. Conflicting operations fail fast;
  // a late completion cannot update the state of a replacement request.
  private async run<T>(
    status: 'loading' | 'preferences' | 'saving' | 'deleting',
    work: (req: AlertRequest, api: Api) => Promise<T>,
    targetId?: string,
  ) {
    const {
      context: key,
      externalUserId: user,
      pushEnabled,
      currency,
    } = this.deps.environment();
    const state = this.deps.read();
    const previous = state.request;
    if (
      !key ||
      (status !== 'loading' &&
        (!previous || previous.status !== 'ready' || !this.current(previous)))
    )
      throw new PriceAlertsError('NOT_READY');
    const changed = previous?.key !== key || previous.user !== user;
    const req: AlertRequest = {
      ...(changed ? {} : previous),
      key,
      user,
      status,
      targetId,
      ...(this.ruleWrites.has(key) && {uncertain: true}),
    };
    this.deps.write({
      ...state,
      request: req,
      activeContext: key,
      ...(changed && {confirmedDeviceId: undefined}),
      ...(changed && previous ? {alertSheet: undefined} : {}),
    });
    const finish = (next: Partial<AlertRequest>) => {
      if (this.current(req))
        this.deps.write({
          ...this.deps.read(),
          request: {...req, ...next, targetId: undefined},
        });
    };
    try {
      if (!this.current(req)) return;
      const value = await work(req, this.deps.api());
      if (!this.current(req)) return;
      finish({
        status: 'ready',
        uncertain: false,
        checkedAt: status === 'loading' ? Date.now() : req.checkedAt,
      });
      return value;
    } catch (cause) {
      if (!this.current(req)) return;
      const error = priceAlertsError(cause);
      const uncertain =
        req.uncertain || (status !== 'loading' && error.outcomeUnknown);
      finish({
        status:
          error.code === 'PRICE_ALERTS_DISABLED'
            ? 'disabled'
            : status === 'loading' ||
              uncertain ||
              error.code === 'PRICE_ALERTS_UNREGISTERED'
            ? 'error'
            : 'ready',
        uncertain,
      });
      // An unacknowledged write may have landed. Only re-read, never replay it.
      if (
        status !== 'loading' &&
        (uncertain || error.code === 'PRICE_ALERTS_UNREGISTERED')
      ) {
        void this.sync('recover');
      }
      throw error;
    } finally {
      const latest = this.deps.environment();
      if (
        status !== 'loading' &&
        latest.context === key &&
        latest.externalUserId === user &&
        (latest.pushEnabled !== pushEnabled || latest.currency !== currency)
      )
        void this.preferencesChanged();
    }
  }

  private publishRegistration(
    key: string,
    registration: PriceAlertRegistration,
  ) {
    const active = this.deps.environment();
    if (active.context !== key || !registration.registered) return;
    // Never show a previous Braze account as the active destination.
    const {priceAlertsEnabled} = registration;
    if (registration.externalUserId === active.externalUserId)
      this.updateContext(key, {registration}, {priceAlertsEnabled});
    else if (this.deps.read().priceAlertsEnabled !== priceAlertsEnabled)
      this.deps.write({...this.deps.read(), priceAlertsEnabled});
  }

  private async writeRule<T>(req: AlertRequest, send: () => Promise<T>) {
    if (!this.current(req) || this.ruleWrites.has(req.key))
      throw new PriceAlertsError('NOT_READY');
    const pending = send();
    this.ruleWrites.set(req.key, pending);
    try {
      return await pending;
    } finally {
      this.ruleWrites.delete(req.key);
    }
  }

  private async submitRegistration(
    key: string,
    api: Api,
    prepare: () => Partial<PriceAlertPreferences> | undefined,
  ) {
    const writer = this.writer(key);
    try {
      return await writer.write(
        api,
        () => (this.deps.environment().context === key ? prepare() : undefined),
        value => this.publishRegistration(key, value),
      );
    } finally {
      // A cached registration can describe an old device. Only trust a target
      // checked against the native SDK and BWS in this session.
      const state = this.deps.read();
      const active = this.deps.environment();
      if (active.context === key && state.activeContext === key) {
        const current = writer.confirmed;
        const confirmedDeviceId =
          current?.registered &&
          current.externalUserId === active.externalUserId &&
          current.brazeDeviceId === writer.deviceId
            ? writer.deviceId ?? undefined
            : undefined;
        if (state.confirmedDeviceId !== confirmedDeviceId)
          this.deps.write({...state, confirmedDeviceId});
      }
    }
  }

  private async writeRegistration(
    key: string,
    prepare: () => Partial<PriceAlertPreferences> | undefined,
  ) {
    const registration = await this.submitRegistration(
      key,
      this.deps.api(),
      prepare,
    );
    // Acknowledge the write immediately. Keep any correction with this
    // result so the rest of the sync can use it even after it settles.
    const repair = registration ? this.reconcileDevice(key) : true;
    return {registration, repair};
  }

  private deviceSettings(key: string) {
    const {context, externalUserId, pushEnabled} = this.deps.environment();
    if (context !== key || !externalUserId || pushEnabled === undefined) return;
    const brazeDeviceId = this.writer(key).deviceId;
    return {
      externalUserId,
      pushEnabled,
      ...(brazeDeviceId !== undefined ? {brazeDeviceId} : {}),
    };
  }

  private reconcileDevice(key: string) {
    const writer = this.writer(key);
    const device = this.deviceSettings(key);
    if (!device) return false;
    return writer.reconcile(device, async current => {
      const api = this.deps.api();
      // A direct push opt-out skips the SDK. Check this device before
      // associating a new account with a previously stored device ID.
      if (
        current.externalUserId !== device.externalUserId &&
        device.brazeDeviceId === undefined
      )
        await writer.readDevice(this.deps.getBrazeDeviceId);

      // Re-read the device fields at dispatch. This write publishes its
      // result without starting another repair or touching the alert toggle.
      return this.submitRegistration(key, api, () =>
        writer.confirmed?.registered ? this.deviceSettings(key) : undefined,
      );
    });
  }

  private async refreshDevice(key: string, request?: AlertRequest) {
    const writer = this.writer(key);
    await writer.readDevice(this.deps.getBrazeDeviceId);
    if (this.deps.environment().context !== key) return;
    return this.writeRegistration(key, () => {
      if (request && !this.current(request)) return;
      if (!request && !writer.registered) return;
      if (!this.deps.environment().externalUserId)
        throw new PriceAlertsError('MISSING_BRAZE_ID');
      const device = this.deviceSettings(key);
      if (!device || writer.registered) return device;
      // Only a confirmed absence permits creation defaults, even if another
      // registration write became uncertain while waiting for the writer.
      if (writer.confirmed?.registered !== false)
        throw new PriceAlertsError('NOT_READY');
      return {
        ...device,
        priceAlertsEnabled: this.deps.read().priceAlertsEnabled,
      };
    });
  }

  private async ensureRegistration(req: AlertRequest) {
    const writer = this.writer(req.key);
    if (!writer.registered && !writer.confirmed) {
      await writer.readRegistration(this.deps.api(), value =>
        this.publishRegistration(req.key, value),
      );
      if (!this.current(req)) {
        void this.reconcileDevice(req.key);
        return;
      }
    }
    const registration = (await this.refreshDevice(req.key, req))?.registration;
    if (!this.current(req)) return;
    const env = this.deps.environment();
    if (
      !registration?.registered ||
      registration.externalUserId !== env.externalUserId ||
      registration.brazeDeviceId !== writer.deviceId ||
      registration.pushEnabled !== env.pushEnabled
    )
      throw new PriceAlertsError('PRICE_ALERTS_REQUEST_FAILED');
  }

  async sync(mode: 'refresh' | 'preferences' | 'recover' = 'refresh') {
    const {context: key, externalUserId: user} = this.deps.environment();
    const state = this.deps.read();
    if (!key) {
      if (state.request)
        this.deps.write({
          ...state,
          request: undefined,
          activeContext: undefined,
          confirmedDeviceId: undefined,
          alertSheet: undefined,
        });
      return;
    }
    const req = state.request;
    if (req?.key === key && req.user === user) {
      if (req.status !== 'ready' && req.status !== 'error') {
        if (mode === 'preferences' && req.status !== 'disabled')
          await this.preferencesChanged();
        return;
      }
      if (
        req.status === 'ready' &&
        req.checkedAt &&
        Date.now() - req.checkedAt < 60000
      ) {
        if (mode === 'preferences') await this.preferencesChanged();
        return;
      }
    }
    const pending = this.ruleWrites.get(key);
    const list = this.loadRules(key, pending);
    if (mode === 'recover') {
      if (await list) void this.reconcileDevice(key);
      return;
    }
    // Switching profiles can refresh the destination immediately. Currency
    // changes must use a list fetched after the previous profile's write.
    if (pending || (mode === 'preferences' && this.writer(key).canOptOut)) {
      return this.syncPreferences(key, list);
    }
    if ((await list) || this.writer(key).canOptOut)
      await this.preferencesChanged();
  }

  private async loadRules(key: string, pending?: Promise<unknown>) {
    try {
      return await this.run('loading', async (request, api) => {
        if (pending) {
          // Re-read even on an uncertain outcome. Never replay a superseded write.
          await pending.catch(() => undefined);
          if (!this.current(request)) return;
        }
        const writer = this.writer(key);
        const before = writer.revision;
        const response: PriceAlertsResponse = await api.list();
        if (!this.current(request)) return;
        const registration = writer.observe(before, response.registration);
        const {alerts} = response;
        const latest = this.deps.read();
        this.deps.write(
          applyRules(
            registration.registered
              ? {...latest, priceAlertsEnabled: registration.priceAlertsEnabled}
              : latest,
            key,
            {registration, alerts: {}, unresolved: alerts},
            this.deps.catalog(),
          ),
        );
        return true;
      });
    } catch {
      // Retain the previous rules for display until a fresh read succeeds.
      return false;
    }
  }

  private async syncPreferences(
    key: string,
    list?: Promise<boolean | undefined>,
  ) {
    const {context, pushEnabled} = this.deps.environment();
    if (context !== key || pushEnabled === undefined) return;
    const writer = this.writer(key);
    let result;
    try {
      if (!pushEnabled && writer.needsPushOptOut) {
        result = await this.writeRegistration(key, () =>
          writer.canOptOut && this.deps.environment().pushEnabled === false
            ? {pushEnabled: false}
            : undefined,
        );
      } else {
        result = await this.refreshDevice(key);
      }
    } catch {
      // Registration and rule writes share the BWS mutation limiter. Stop
      // this pass on a failed registration, including a 429.
      return;
    }
    if (!result?.repair) return;
    const {registration, repair} = result;
    const active = this.deps.environment();
    if (
      active.context !== key ||
      (registration && registration.externalUserId !== active.externalUserId)
    )
      return;

    if (!list && repair === true) return this.updateCurrencies(key);

    // Only currency writes wait for the list and any repair. A synchronous
    // true means no repair started, so a late list can still trigger one.
    const finish = async () => {
      if (list && !(await list)) return;
      const ready = repair === true ? this.reconcileDevice(key) : repair;
      if (await ready) await this.updateCurrencies(key);
    };
    void finish();
  }

  async preferencesChanged() {
    const key = this.deps.environment().context;
    if (key) await this.syncPreferences(key);
  }

  private async updateCurrencies(key: string) {
    const {currency, context: activeKey} = this.deps.environment();
    if (
      activeKey !== key ||
      this.deps.read().request?.status !== 'ready' ||
      !Object.values(this.context(key).alerts).some(
        ({alert}) => alert.code !== alertCurrency(currency),
      )
    )
      return;
    try {
      await this.run('preferences', async (req, api) => {
        for (const [id, {alert}] of Object.entries(this.context(key).alerts)) {
          if (
            !this.current(req) ||
            this.deps.environment().currency !== currency
          )
            return;
          if (alert.code === alertCurrency(currency)) continue;
          let saved: PriceAlert;
          try {
            saved = await this.writeRule(req, () =>
              updateAlertCurrency(api, alert, currency),
            );
          } catch (cause) {
            const error = priceAlertsError(cause);
            // BWS validates each rule, including thresholds no longer offered.
            // Keep a rejected rule unchanged. Shared failures stop the pass.
            if (
              !error.outcomeUnknown &&
              error.code === 'PRICE_ALERTS_REQUEST_FAILED' &&
              (error.status === 400 || error.status === 422)
            )
              continue;
            throw error;
          }
          if (!this.current(req)) return;
          if (selectorKey(saved) !== selectorKey(alert))
            throw new PriceAlertsError(
              'PRICE_ALERTS_REQUEST_FAILED',
              undefined,
              true,
            );
          const alerts = {...this.context(key).alerts, [id]: {alert: saved}};
          this.updateContext(key, {alerts});
        }
      });
    } catch {
      /* Foreground refresh will retry preference changes. */
    }
  }

  async setEnabled(enabled: boolean) {
    const key = this.deps.environment().context;
    if (!key || !this.writer(key).canOptOut) {
      if (
        ['loading', 'saving'].includes(this.deps.read().request?.status ?? '')
      )
        throw new PriceAlertsError('NOT_READY');
      this.deps.write({...this.deps.read(), priceAlertsEnabled: enabled});
      return;
    }
    await this.writeRegistration(key, () => ({priceAlertsEnabled: enabled}));
  }

  catalogChanged() {
    const state = this.deps.read(),
      catalog = this.deps.catalog();
    const key = this.deps.environment().context;
    this.deps.write(
      key
        ? applyRules(state, key, this.context(key), catalog)
        : {
            ...state,
            items: refreshItems(state.items, catalog),
          },
    );
  }

  async save(coin: WatchlistCoin, threshold: PriceAlertThreshold) {
    const state = this.deps.read(),
      sheet = state.alertSheet;
    const env = this.deps.environment();
    if (env.pushEnabled === undefined) throw new PriceAlertsError('NOT_READY');
    const valid = () => {
      const current = this.deps.read();
      if (sheet) {
        if (
          !sheet.open ||
          sheet.saved ||
          sheet.coin.id !== coin.id ||
          sheet.identity !== this.deps.environment().context ||
          current.alertSheet?.nonce !== sheet.nonce ||
          !current.alertSheet.open
        )
          return false;
        const reviewed = reviewSheet(current);
        if (reviewed !== current) {
          this.deps.write(reviewed);
          return false;
        }
      }
      checkWatchlistCapacity(current.items, this.deps.catalog(), coin);
      return true;
    };
    if (!valid()) return;
    return this.run('saving', async (req, api) => {
      await this.ensureRegistration(req);
      if (!this.current(req) || !valid()) return;
      const saved = await this.writeRule(req, () =>
        api.save(
          coin.selector,
          threshold,
          alertCurrency(this.deps.environment().currency),
        ),
      );
      if (!this.current(req)) return;
      if (!saved || selectorKey(saved) !== selectorKey(coin.selector))
        throw new PriceAlertsError(
          'PRICE_ALERTS_REQUEST_FAILED',
          undefined,
          true,
        );
      const latest = this.deps.read();
      const items = latest.items.some(item => item.id === coin.id)
        ? latest.items
        : [...latest.items, watchlistCoin(coin)];
      const alerts = {
        ...this.context(req.key).alerts,
        [coin.id]: {alert: saved},
      };
      this.updateContext(
        req.key,
        {alerts},
        {
          items,
          ...(sheet && latest.alertSheet?.nonce === sheet.nonce
            ? {alertSheet: {...latest.alertSheet, saved: true}}
            : {}),
        },
      );
      return saved;
    });
  }

  async turnOff(coin: WatchlistCoin, removeRow = false) {
    const state = this.deps.read(),
      key = this.deps.environment().context;
    const context = key && this.context(key);
    const alert = context ? context.alerts[coin.id]?.alert : undefined;
    const watched = state.items.find(item => item.id === coin.id);
    const remaining = () =>
      this.deps
        .read()
        .items.filter(
          item => item.id !== coin.id || item.selector !== watched?.selector,
        );
    if (!alert) {
      if (!removeRow) return;
      if (
        !state.request ||
        !this.current(state.request) ||
        state.request.uncertain ||
        (state.request.status !== 'disabled' &&
          (!context ||
            !context.registration ||
            !['ready', 'error'].includes(state.request.status)))
      )
        throw new PriceAlertsError('NOT_READY');
      this.deps.write({...state, items: remaining()});
      return;
    }
    return this.run(
      'deleting',
      async (req, api) => {
        const result = await this.writeRule(req, () => api.remove(alert));
        if (result?.disabled !== true)
          throw new PriceAlertsError(
            'PRICE_ALERTS_REQUEST_FAILED',
            undefined,
            true,
          );
        // A profile change supersedes the UI request, but the acknowledged
        // deletion still belongs to this app key. Never affect another rule.
        if (
          this.deps.environment().context !== req.key ||
          this.deps.read().activeContext !== req.key ||
          this.context(req.key).alerts[coin.id]?.alert !== alert
        )
          return;
        const alerts = {...this.context(req.key).alerts};
        delete alerts[coin.id];
        this.updateContext(
          req.key,
          {alerts},
          removeRow ? {items: remaining()} : {},
        );
        return alert;
      },
      coin.id,
    );
  }

  remove(coin: WatchlistCoin) {
    return this.turnOff(coin, true);
  }
}
