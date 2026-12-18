import Braze from '@braze/react-native-sdk';
import {
  BRAZE_API_ENDPOINT,
  BRAZE_API_KEY_ANDROID,
  BRAZE_API_KEY_IOS,
} from '@env';
import {checkNotifications, RESULTS} from 'react-native-permissions';
import {NativeModules, Platform} from 'react-native';
import {logManager} from '../../managers/LogManager';

const nonCustomAttributes = [
  'country',
  'dateOfBirth',
  'email',
  'firstName',
  'gender',
  'homeCity',
  'language',
  'lastName',
  'phoneNumber',
] as const;

const safeSet = (fn: () => void, attributeName: string) => {
  try {
    fn();
  } catch (error) {
    console.error(`Error setting ${attributeName}:`, error);
  }
};

const setUserAttributes = (attributes: BrazeUserAttributes) => {
  const {
    country,
    dateOfBirth,
    email,
    firstName,
    gender,
    homeCity,
    language,
    lastName,
    phoneNumber,
    ...customAttributes
  } = attributes;

  if (typeof country !== 'undefined') {
    safeSet(() => Braze.setCountry(country), 'country');
  }

  if (typeof dateOfBirth !== 'undefined') {
    const asDate = new Date(dateOfBirth);
    const year = asDate.getFullYear();
    const month = (asDate.getMonth() + 1) as Braze.MonthsAsNumber;
    const day = asDate.getDate();
    safeSet(() => Braze.setDateOfBirth(year, month, day), 'dateOfBirth');
  }

  if (email) {
    safeSet(() => Braze.setEmail(email), 'email');
  }

  if (firstName) {
    safeSet(() => Braze.setFirstName(firstName), 'firstName');
  }

  if (gender) {
    const supportedGenders = ['m', 'f', 'n', 'o', 'p', 'u'];
    const isSupported = supportedGenders.indexOf(gender) > -1;

    if (isSupported) {
      safeSet(
        () =>
          Braze.setGender(gender as Braze.GenderTypes[keyof Braze.GenderTypes]),
        'gender',
      );
    }
  }

  if (homeCity) {
    safeSet(() => Braze.setHomeCity(homeCity), 'homeCity');
  }

  if (language) {
    safeSet(() => Braze.setLanguage(language), 'language');
  }

  if (lastName) {
    safeSet(() => Braze.setLastName(lastName), 'lastName');
  }

  if (phoneNumber) {
    safeSet(() => Braze.setPhoneNumber(phoneNumber), 'phoneNumber');
  }

  Object.entries(customAttributes).forEach(([k, v]) => {
    const isValidCustomAttribute = nonCustomAttributes.indexOf(k as any) < 0;
    if (isValidCustomAttribute) {
      safeSet(
        () => Braze.setCustomUserAttribute(k, v),
        `custom attribute ${k}`,
      );
    }
  });
};

export type BrazeUserAttributes = {
  [K in (typeof nonCustomAttributes)[number]]?: string;
} & Record<string, any>;

export type BrazeStatus =
  | 'idle'
  | 'initializing'
  | 'ready'
  | 'disabled'
  | 'failed';

export class BrazeClientWrapper {
  private status: BrazeStatus = 'idle';
  private initPromise: Promise<void> | null = null;
  private initError: unknown = null;
  private lastSeenIdentity: {
    userId?: string;
    attributes?: BrazeUserAttributes;
  } = {};

  async init(): Promise<void> {
    if (this.status === 'ready' || this.status === 'disabled') {
      return;
    }

    if (!this.hasSdkConfiguration()) {
      this.status = 'disabled';
      this.initError = null;
      logManager.warn(
        '[Braze] disabled because the API key or endpoint is not configured',
      );
      return;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    this.status = 'initializing';

    this.initPromise = (async () => {
      try {
        await this.initializeSdk();
        this.status = 'ready';
        this.initError = null;
        logManager.debug('[Braze] initialized successfully');
      } catch (err) {
        this.status = 'failed';
        this.initError = err;
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error('[Braze] initialization failed', errMsg);
        throw err;
      } finally {
        if (this.status !== 'initializing') {
          this.initPromise = null;
        }
      }
    })();

    return this.initPromise;
  }

  isReady(): boolean {
    return this.status === 'ready';
  }

  getStatus(): BrazeStatus {
    return this.status;
  }

  getInitError(): unknown {
    return this.initError;
  }

  async getDeviceId(): Promise<string | null> {
    if (!(await this.ensureReady())) {
      return null;
    }
    return new Promise(resolve => {
      // A missing native callback must not block the price alert queue.
      const timeout = setTimeout(() => resolve(null), 2000);
      try {
        Braze.getDeviceId((error, id) => {
          clearTimeout(timeout);
          if (
            error ||
            typeof id !== 'string' ||
            !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ||
            id === '00000000-0000-0000-0000-000000000000'
          ) {
            resolve(null);
            return;
          }
          resolve(id.toLowerCase());
        });
      } catch {
        clearTimeout(timeout);
        resolve(null);
      }
    });
  }

  async identify(
    userId: string | undefined,
    attributes?: BrazeUserAttributes,
    isCurrent: () => boolean = () => true,
  ): Promise<void> {
    if (!(await this.ensureReady()) || !isCurrent()) {
      return;
    }

    if (
      this.lastSeenIdentity.userId === userId &&
      this.lastSeenIdentity.attributes === attributes
    ) {
      return;
    }

    if (userId) {
      // Flush buffered events for the current user before switching, so they
      // land on Braze servers under the old EID and can be captured by a
      // subsequent server-side merge call.
      Braze.requestImmediateDataFlush();
      Braze.changeUser(userId);
      // The previous identity no longer matches the SDK, even if another
      // login interrupts this permission check before we apply the traits.
      this.lastSeenIdentity = {};
      const {status} = await checkNotifications().catch(() => ({
        status: null,
      }));
      if (!isCurrent()) return;
      const normalized = status?.toLowerCase?.();
      const granted =
        normalized === RESULTS.GRANTED || normalized === RESULTS.LIMITED;

      if (granted) {
        Braze.requestPushPermission();

        if (Platform.OS === 'ios') {
          await NativeModules.PushPermissionManager.askForPermission();
          if (!isCurrent()) return;
        }
      }
    }

    if (attributes) {
      setUserAttributes(attributes);
    }

    this.lastSeenIdentity = {
      userId,
      attributes,
    };
  }

  async screen(name: string, properties: Record<string, any> = {}) {
    if (!(await this.ensureReady())) {
      return;
    }

    const screenName = `Viewed ${name} Screen`;
    Braze.logCustomEvent(screenName, properties);
  }

  async track(eventName: string, properties: Record<string, any> = {}) {
    if (!(await this.ensureReady())) {
      return;
    }

    Braze.logCustomEvent(eventName, properties);
  }

  private async ensureReady(): Promise<boolean> {
    if (this.status === 'disabled') {
      return false;
    }

    if (this.status === 'ready') {
      return true;
    }

    if (this.initPromise) {
      try {
        await this.initPromise;
        return this.getStatus() === 'ready';
      } catch {
        return false;
      }
    }

    logManager.warn('[Braze] called before SDK was ready');
    return false;
  }

  private hasSdkConfiguration(): boolean {
    const apiKey =
      Platform.OS === 'ios' ? BRAZE_API_KEY_IOS : BRAZE_API_KEY_ANDROID;
    return Boolean(apiKey && BRAZE_API_ENDPOINT);
  }

  private async initializeSdk(): Promise<void> {
    const apiKey =
      Platform.OS === 'ios' ? BRAZE_API_KEY_IOS : BRAZE_API_KEY_ANDROID;
    Braze.initialize(apiKey, BRAZE_API_ENDPOINT);
  }
}

export const BrazeWrapper = new BrazeClientWrapper();
