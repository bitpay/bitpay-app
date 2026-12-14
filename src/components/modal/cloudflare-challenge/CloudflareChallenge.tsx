import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaView} from '../../safe-area/SafeAreaView';
import {
  WebView,
  WebViewMessageEvent,
  WebViewNavigation,
} from 'react-native-webview';
import CookieManager from '@preeternal/react-native-cookie-manager';
import {useTranslation} from 'react-i18next';
import {IS_ANDROID} from '../../../constants';
import {LightBlack, SlateDark, White} from '../../../styles/colors';
import {useTheme} from '../../../contexts';
import {BaseText} from '../../styled/Text';
import SheetModal from '../base/sheet/SheetModal';
import {logManager} from '../../../managers/LogManager';
import {
  cloudflareChallengeManager,
  CloudflareChallengeState,
} from '../../../managers/CloudflareChallengeManager';
import {
  CHALLENGE_PAGE_PROBE_SCRIPT,
  challengeOriginFor,
  readChallengePageProbe,
} from '../../../utils/cloudflare';

// Cookie Cloudflare sets once a challenge is cleared.
const CLEARANCE_COOKIE = 'cf_clearance';

// How often to re-check for the clearance cookie while the challenge is up.
// Turnstile can set the cookie without a navigation event, so load callbacks
// alone aren't a reliable success signal.
const CLEARANCE_POLL_MS = 1000;

// How long a loaded page that isn't a challenge stays up before the modal
// settles on its own. Long enough for the clearance poll to run at least once
// and for iOS to copy a fresh cf_clearance from the WebView into the shared
// cookie store, which happens asynchronously.
const NO_CHALLENGE_GRACE_MS = 1500;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  cancelButton: {
    padding: 8,
  },
  cancelText: {
    fontSize: 16,
  },
  loader: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

const CloudflareChallengeModal: React.FC = () => {
  const {t} = useTranslation();
  const theme = useTheme();
  const [state, setState] = useState<CloudflareChallengeState>(
    cloudflareChallengeManager.getState(),
  );
  const [loading, setLoading] = useState(true);
  // The URL being solved. Kept in local state rather than read straight off
  // the manager so the WebView survives the hide animation after resolve()
  // clears the manager's url, and so the sheet stays mounted through hide
  // rather than being torn out mid-animation.
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);
  // Guards against resolving twice when the cookie check and a navigation
  // event land together.
  const settled = useRef(false);
  // cf_clearance value present BEFORE the user solved anything. A stale
  // clearance cookie (plausibly the reason Cloudflare challenged us at all)
  // must not read as success — only a new value counts. `undefined` means the
  // snapshot hasn't been taken yet, so success checks hold off.
  const priorClearance = useRef<string | null | undefined>(undefined);
  const webViewRef = useRef<WebView>(null);
  // Whether a challenge page has loaded during this presentation. Only used to
  // say in the log why the modal settled.
  const sawChallenge = useRef(false);
  // Pending settle after a page that isn't a challenge loaded.
  const noChallengeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearNoChallengeTimer = useCallback(() => {
    if (noChallengeTimer.current) {
      clearTimeout(noChallengeTimer.current);
      noChallengeTimer.current = null;
    }
  }, []);

  useEffect(() => cloudflareChallengeManager.subscribe(setState), []);

  // Cookies are host-scoped, so clearance is read against the origin — but the
  // WebView loads the challenged URL itself, which is what Cloudflare actually
  // has a rule for. Loading the bare origin may not re-trigger a path-scoped
  // challenge, leaving the user with nothing to solve.
  const origin = displayUrl ? challengeOriginFor(displayUrl) : null;

  const finish = useCallback(
    (solved: boolean) => {
      if (settled.current) {
        return;
      }
      settled.current = true;
      clearNoChallengeTimer();
      cloudflareChallengeManager.resolve(solved);
    },
    [clearNoChallengeTimer],
  );

  useEffect(() => {
    if (!state.isVisible) {
      clearNoChallengeTimer();
      return;
    }

    settled.current = false;
    sawChallenge.current = false;
    clearNoChallengeTimer();
    setLoading(true);

    const nextOrigin = state.url ? challengeOriginFor(state.url) : null;
    if (!state.url || !nextOrigin) {
      // Nothing solvable to show. Resolve instead of leaving the caller
      // awaiting present() forever.
      logManager.error(
        '[Cloudflare] Challenge URL missing or malformed:',
        String(state.url),
      );
      finish(false);
      return;
    }

    setDisplayUrl(state.url);

    // Snapshot any pre-existing clearance so it can't be mistaken for success.
    priorClearance.current = undefined;
    CookieManager.get(nextOrigin, false)
      .then(cookies => {
        priorClearance.current = cookies?.[CLEARANCE_COOKIE]?.value ?? null;
      })
      .catch(() => {
        priorClearance.current = null;
      });
  }, [state.isVisible, state.url, finish, clearNoChallengeTimer]);

  useEffect(() => clearNoChallengeTimer, [clearNoChallengeTimer]);

  /**
   * Cloudflare clears a challenge by setting a fresh `cf_clearance`. On iOS the
   * WebView writes to the shared NSHTTPCookieStorage (via sharedCookiesEnabled)
   * that fetch/axios read, so useWebKit is false here; on Android the WebView
   * and OkHttp already share a cookie jar.
   */
  const checkCleared = useCallback(async () => {
    if (!origin || settled.current || priorClearance.current === undefined) {
      return;
    }
    try {
      const cookies = await CookieManager.get(origin, false);
      const clearance = cookies?.[CLEARANCE_COOKIE]?.value;
      if (clearance && clearance !== priorClearance.current) {
        logManager.debug('[Cloudflare] Challenge cleared.');
        finish(true);
      }
    } catch (err) {
      const errStr = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error('[Cloudflare] Failed reading cookies:', errStr);
    }
  }, [origin, finish]);

  useEffect(() => {
    if (!state.isVisible) {
      return;
    }
    const poll = setInterval(checkCleared, CLEARANCE_POLL_MS);
    return () => clearInterval(poll);
  }, [state.isVisible, checkCleared]);

  /**
   * Result of CHALLENGE_PAGE_PROBE_SCRIPT for the page that just loaded.
   *
   * The only success signal is a fresh cf_clearance, which never comes when
   * there is nothing to solve: Cloudflare can challenge the app's POST yet
   * serve the WebView's GET of the same URL directly (a plain 401 for
   * /auth/login). A page that isn't a challenge therefore settles the modal as
   * cleared, so the caller retries once instead of waiting on the timeout. If
   * the retry is challenged again, the caller shows its friendly error, since
   * retries never present a second time. The same path covers the page
   * Cloudflare redirects to once the user passes a challenge.
   */
  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const {data, url} = event.nativeEvent;
      if (settled.current || !origin || challengeOriginFor(url) !== origin) {
        return;
      }
      const isChallenge = readChallengePageProbe(data);
      if (isChallenge === null) {
        return;
      }
      if (isChallenge) {
        sawChallenge.current = true;
        clearNoChallengeTimer();
        return;
      }
      if (noChallengeTimer.current) {
        return;
      }
      noChallengeTimer.current = setTimeout(() => {
        noChallengeTimer.current = null;
        if (settled.current) {
          return;
        }
        logManager.info(
          sawChallenge.current
            ? '[Cloudflare] Challenge passed without a new clearance cookie; continuing.'
            : '[Cloudflare] No challenge to solve in the WebView; retrying the request.',
        );
        finish(true);
      }, NO_CHALLENGE_GRACE_MS);
    },
    [origin, finish, clearNoChallengeTimer],
  );

  const onNavigationStateChange = useCallback(
    (nav: WebViewNavigation) => {
      if (!nav.loading) {
        checkCleared();
      }
    },
    [checkCleared],
  );

  return (
    <SheetModal
      modalLibrary={'bottom-sheet'}
      isVisible={state.isVisible && !!origin}
      fullscreen={true}
      backdropOpacity={0.85}
      // A stray backdrop tap must not abandon a challenge mid-solve. Matches
      // RecaptchaModal, the sibling bot-challenge sheet in this same flow.
      enableBackdropDismiss={false}
      onBackdropPress={() => {}}
      paddingTop={0}
      onModalHide={() => {
        // Keep the WebView if another present() raced in during the hide
        // animation; otherwise release it.
        if (!cloudflareChallengeManager.getState().isVisible) {
          setDisplayUrl(null);
        }
      }}>
      {displayUrl && origin ? (
        <SafeAreaView
          style={[
            styles.container,
            {backgroundColor: theme.dark ? LightBlack : White},
          ]}>
          <View style={styles.header}>
            <BaseText
              style={[styles.title, {color: theme.dark ? White : SlateDark}]}>
              {t('Verifying your browser')}
            </BaseText>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => finish(false)}
              accessibilityLabel={t('Cancel verification')}>
              <BaseText
                style={[
                  styles.cancelText,
                  {color: theme.dark ? White : SlateDark},
                ]}>
                {t('Cancel')}
              </BaseText>
            </TouchableOpacity>
          </View>

          <WebView
            ref={webViewRef}
            source={{uri: displayUrl}}
            // iOS: write to the cookie store fetch/axios read from.
            sharedCookiesEnabled={true}
            thirdPartyCookiesEnabled={true}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            originWhitelist={['*']}
            // A cached challenge page is a stale challenge page.
            cacheEnabled={false}
            cacheMode={IS_ANDROID ? 'LOAD_NO_CACHE' : undefined}
            // No userAgent override on purpose. Cloudflare scores the UA against
            // the TLS/HTTP2 fingerprint, so claiming to be Safari from a WebView
            // makes a challenge likelier to fail, not likelier to clear.
            onLoadStart={() => {
              setLoading(true);
              // A new navigation supersedes the last page's probe result: the
              // challenge page reloads itself while it is being solved.
              clearNoChallengeTimer();
            }}
            onLoadEnd={() => {
              setLoading(false);
              checkCleared();
              webViewRef.current?.injectJavaScript(CHALLENGE_PAGE_PROBE_SCRIPT);
            }}
            onMessage={onMessage}
            onNavigationStateChange={onNavigationStateChange}
            onError={syntheticEvent => {
              const {nativeEvent} = syntheticEvent;
              logManager.error(
                '[Cloudflare] WebView error:',
                nativeEvent.description,
              );
            }}
          />

          {loading ? (
            <View style={styles.loader} pointerEvents={'none'}>
              <ActivityIndicator />
            </View>
          ) : null}
        </SafeAreaView>
      ) : null}
    </SheetModal>
  );
};

export default CloudflareChallengeModal;
