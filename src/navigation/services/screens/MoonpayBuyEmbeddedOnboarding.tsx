import React, {useLayoutEffect, useRef, useState} from 'react';
import {
  StyleSheet,
  Text,
  View,
  ViewProps,
  TextProps,
  ScrollView,
} from 'react-native';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../components/safe-area/SafeAreaView';
import {useNavigation} from '@react-navigation/native';
import Button, {ButtonState} from '../../../components/button/Button';
import {BaseText} from '../../../components/styled/Text';
import {
  Action,
  LightBlack,
  LinkBlue,
  NeutralSlate,
  Slate30,
  SlateDark,
  White,
} from '../../../styles/colors';
import {useTranslation} from 'react-i18next';
import {useAppDispatch, useAppSelector, useLogger} from '../../../utils/hooks';
import {AppEffects} from '../../../store/app';
import WebView, {
  WebViewMessageEvent,
  WebViewNavigation,
} from 'react-native-webview';
import Modal from 'react-native-modal';
import {HEIGHT, WIDTH} from '../../../components/styled/Containers';
import {IS_ANDROID} from '../../../constants';
import {useTheme} from '../../../contexts';
import {TouchableOpacity} from '../../../components/base/TouchableOpacity';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  decryptClientCredentials,
  generateChannelId,
  generateKeyPair,
  MoonpayClientCredentials,
  MoonpayKeyPair,
} from '../utils/moonpayFrameCrypto';
import {User} from '../../../store/bitpay-id/bitpay-id.models';
import {APP_DEEPLINK_PREFIX} from '../../../constants/config';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {
  ExternalServicesGroupParamList,
  ExternalServicesScreens,
} from '../ExternalServicesGroup';
import MoonpayConnectImage from '../../../components/icons/external-services/moonpay/moonpay-connect';
import MoonpayConnectIcon from '../../../components/icons/external-services/moonpay/moonpay-connect-icons';
import {FrameMessage} from '../components/MoonPayWebView';
import {getErrorString} from '../../../utils/helper-methods';
import {Analytics} from '../../../store/analytics/analytics.effects';
import {
  getMoonpayUnavailableReason,
  MOONPAY_DEFAULT_FRAME_ORIGIN,
} from '../buy-crypto/utils/moonpay-utils';
import {setMoonpayEmbeddedStatus} from '../../../store/buy-crypto/buy-crypto.effects';

const MOONPAY_TERMS_URL = 'https://www.moonpay.com/legal/terms_of_use_usa';
const MOONPAY_PRIVACY_URL = 'https://www.moonpay.com/legal/privacy_policy';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    margin: 14,
  },
  headerContainer: {
    marginBottom: 32,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 31,
    fontWeight: '700',
    textAlign: 'left',
    lineHeight: 38,
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 16,
    fontWeight: '400',
    textAlign: 'left',
    lineHeight: 24,
  },
  featuresCard: {
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 0,
  },
  featureIcon: {
    marginRight: 6,
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureText: {
    fontSize: 13,
    flex: 1,
  },
  bottomSection: {
    padding: 16,
  },
  legalText: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 20,
  },
  webViewModalContainer: {
    flex: 1,
    justifyContent: 'center',
    overflow: 'scroll',
  },
  webViewModalHeader: {
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 15,
    borderBottomWidth: 1,
  },
  webViewCloseButton: {
    padding: 10,
  },
  webViewCloseText: {
    fontSize: 24,
  },
});

const Container: React.FC<ViewProps> = ({style, ...rest}) => (
  <SafeAreaView style={[styles.container, style]} edges={ALL_EDGES} {...rest} />
);

const HeaderContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.headerContainer, style]} {...rest} />
);

const IconRow: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.iconRow, style]} {...rest} />
);

const Title = React.forwardRef<Text, React.ComponentProps<typeof BaseText>>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <BaseText
        ref={ref}
        style={[styles.title, {color: theme.dark ? White : SlateDark}, style]}
        {...rest}
      />
    );
  },
);
Title.displayName = 'Title';

const Subtitle = React.forwardRef<Text, React.ComponentProps<typeof BaseText>>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <BaseText
        ref={ref}
        style={[
          styles.subtitle,
          {color: theme.dark ? Slate30 : SlateDark},
          style,
        ]}
        {...rest}
      />
    );
  },
);
Subtitle.displayName = 'Subtitle';

const FeaturesCard: React.FC<ViewProps> = ({style, ...rest}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.featuresCard,
        {backgroundColor: theme.dark ? LightBlack : NeutralSlate},
        style,
      ]}
      {...rest}
    />
  );
};

const FeatureRow: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.featureRow, style]} {...rest} />
);

const FeatureIcon: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.featureIcon, style]} {...rest} />
);

const FeatureText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <BaseText
      ref={ref}
      style={[
        styles.featureText,
        {color: theme.dark ? Slate30 : SlateDark},
        style,
      ]}
      {...rest}
    />
  );
});
FeatureText.displayName = 'FeatureText';

const BottomSection: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.bottomSection, style]} {...rest} />
);

const LegalText = React.forwardRef<Text, React.ComponentProps<typeof BaseText>>(
  ({style, ...rest}, ref) => {
    const theme = useTheme();
    return (
      <BaseText
        ref={ref}
        style={[
          styles.legalText,
          {color: theme.dark ? Slate30 : SlateDark},
          style,
        ]}
        {...rest}
      />
    );
  },
);
LegalText.displayName = 'LegalText';

const LegalLink = React.forwardRef<Text, TextProps>(({style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <Text
      ref={ref}
      style={[{color: theme.dark ? LinkBlue : Action}, style]}
      {...rest}
    />
  );
});
LegalLink.displayName = 'LegalLink';

const WebViewModalContainer: React.FC<ViewProps> = ({style, ...rest}) => (
  <View style={[styles.webViewModalContainer, style]} {...rest} />
);

const WebViewModalHeader: React.FC<ViewProps & {topInset: number}> = ({
  style,
  topInset,
  ...rest
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.webViewModalHeader,
        {
          marginTop: topInset,
          backgroundColor: theme.dark ? '#1a1a1a' : '#f8f8f8',
          borderBottomColor: theme.dark ? '#333' : '#ddd',
        },
        style,
      ]}
      {...rest}
    />
  );
};

const WebViewCloseButton: React.FC<
  React.ComponentProps<typeof TouchableOpacity>
> = ({style, ...rest}) => (
  <TouchableOpacity style={[styles.webViewCloseButton, style]} {...rest} />
);

const WebViewCloseText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => {
  const theme = useTheme();
  return (
    <BaseText
      ref={ref}
      style={[
        styles.webViewCloseText,
        {color: theme.dark ? '#ccc' : '#333'},
        style,
      ]}
      {...rest}
    />
  );
});
WebViewCloseText.displayName = 'WebViewCloseText';

export interface MoonpayBuyEmbeddedOnboardingProps {
  route?: any;
  context: 'buyAndSellRoot' | 'connections' | 'moonpayDetails';
  user: User | undefined;
  anonymousCredentials: MoonpayClientCredentials;
  onConnectAccount: (newCredentials: MoonpayClientCredentials) => void;
  onSkipConnection: (manualSkip: boolean, reason?: string) => void;
}

const MoonpayBuyEmbeddedOnboarding = ({
  route,
}: NativeStackScreenProps<
  ExternalServicesGroupParamList,
  ExternalServicesScreens.MOONPAY_BUY_EMBEDDED_ONBOARDING
>) => {
  const {t} = useTranslation();
  const navigation = useNavigation();
  const logger = useLogger();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const locationData = useAppSelector(({LOCATION}) => LOCATION.locationData);

  const user = route.params?.user;
  const context = route.params?.context;
  const anonymousCredentials = route.params?.anonymousCredentials;
  const onConnectAccount = route.params?.onConnectAccount;
  const onSkipConnection = route.params?.onSkipConnection;

  const [openingBrowser, setOpeningBrowser] = useState(false);
  const [buttonState, setButtonState] = useState<ButtonState>();

  const connectWebViewRef = useRef<WebView>(null);

  const [moonpayConnectSession, setMoonpayConnectSession] = useState<
    | {
        keyPair: MoonpayKeyPair;
        channelId: string;
      }
    | undefined
  >();

  const [connectModalWebView, setConnectModalWebView] = useState<{
    open: boolean;
    url: string | undefined;
  }>({open: false, url: undefined});

  const isWebViewDebugEnabled = __DEV__;

  const sanitizeUrlForLog = (url?: string) => {
    if (!url) {
      return 'unknown-url';
    }
    try {
      const parsedUrl = new URL(url);
      // Avoid logging sensitive query params (tokens, keys, channel ids).
      return `${parsedUrl.origin}${parsedUrl.pathname}`;
    } catch {
      return url;
    }
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: '',
    });
  }, [navigation]);

  const initConnection = async () => {
    try {
      logger.debug(
        `[MoonpayConnectFrame] initConnection: opening connect frame`,
      );

      dispatch(
        Analytics.track('Moonpay Connect Frame: init connection', {
          user: user?.eid ?? '',
          context,
          bitpayIdLocationCountry: user?.country ?? '',
          bitpayIdLocationState: user?.state ?? '',
          currentLocationCountry: locationData?.countryShortCode ?? '',
          currentLocationState: locationData?.stateShortCode ?? '',
        }),
      );

      // Generate a fresh ephemeral keypair and channelId for the connect frame
      const connectKeyPair = generateKeyPair();
      const connectChannelId = generateChannelId();
      setMoonpayConnectSession({
        keyPair: connectKeyPair,
        channelId: connectChannelId,
      });

      const connectParams = new URLSearchParams({
        clientToken: anonymousCredentials.clientToken,
        publicKey: connectKeyPair.publicKeyHex,
        channelId: connectChannelId,
        theme: theme.dark ? 'dark' : 'light',
      });
      const connectUrl = `${MOONPAY_DEFAULT_FRAME_ORIGIN}/platform/v1/connect?${connectParams.toString()}`;

      setConnectModalWebView(_current => ({
        open: true,
        url: connectUrl,
      }));
    } catch (err) {
      logger.error(
        `[MoonpayConnectFrame] initConnection failed: ${getErrorString(err)}`,
      );
      setConnectModalWebView({open: false, url: undefined});
      setOpeningBrowser(false);
      setButtonState(undefined);
    }
  };

  const closeConnectFrame = () => {
    setConnectModalWebView({open: false, url: undefined});
    setOpeningBrowser(false);
    setButtonState(undefined);
  };

  const skipConnection = () => {
    dispatch(
      Analytics.track('Moonpay Connect Frame: manual skip connection', {
        user: user?.eid ?? '',
        context,
      }),
    );
    onSkipConnection ? onSkipConnection(true) : null;
  };

  const openUrl = (url: string) => {
    dispatch(AppEffects.openUrlWithInAppBrowser(url));
  };

  const handleMoonpayConnectionMessage = async (event: WebViewMessageEvent) => {
    const rawData = event?.nativeEvent?.data;
    if (!rawData || typeof rawData !== 'string') {
      return;
    }

    let message: FrameMessage;
    try {
      message = JSON.parse(rawData);
    } catch {
      return;
    }

    if (!message?.meta?.channelId || !message?.kind) {
      return;
    }

    // Validate frames protocol v2 envelope
    if (message?.version !== 2) {
      logger.warn(
        `[MoonpayConnectFrame] possible invalid message format - missing or unsupported version: ${message?.version}`,
      );
    }

    // Ignore messages from a different channel
    if (
      moonpayConnectSession &&
      message.meta.channelId !== moonpayConnectSession.channelId
    ) {
      return;
    }

    const {kind, payload} = message;

    switch (kind) {
      case 'handshake': {
        // The frame requests a bi-directional channel — reply with ack
        const ack = JSON.stringify({
          version: 2,
          meta: {channelId: message.meta.channelId},
          kind: 'ack',
        });
        connectWebViewRef.current?.postMessage(ack);
        break;
      }

      case 'complete': {
        const {
          status,
          credentials,
          reason,
        }: {status?: string; credentials?: string; reason?: string} =
          payload ?? {};

        dispatch(
          Analytics.track('Moonpay Connect Frame: connection complete', {
            user: user?.eid ?? '',
            context,
            status: status ?? 'unknown',
            reason: reason ?? 'none',
            bitpayIdLocationCountry: user?.country ?? '',
            bitpayIdLocationState: user?.state ?? '',
            currentLocationCountry: locationData?.countryShortCode ?? '',
            currentLocationState: locationData?.stateShortCode ?? '',
          }),
        );

        switch (status) {
          case 'active': {
            // An active status means the connection is valid and can be used. Active connections typically remain live for 180 days without revalidation. If the connection expires, refresh it via the connect flow.
            if (
              !credentials ||
              !moonpayConnectSession?.keyPair?.privateKeyHex
            ) {
              logger.error(
                `[MoonpayConnectFrame]: missing credentials (${!!credentials}) or private key (${!!moonpayConnectSession
                  ?.keyPair?.privateKeyHex}) for active connection.`,
              );
              setConnectModalWebView({open: false, url: undefined});
              setOpeningBrowser(false);
              setButtonState(undefined);
              onSkipConnection
                ? onSkipConnection(false, 'connect credentials missing')
                : null;
              break;
            }
            try {
              const decrypted: MoonpayClientCredentials =
                decryptClientCredentials(
                  credentials,
                  moonpayConnectSession.keyPair.privateKeyHex,
                );
              logger.debug(
                `[MoonpayConnectFrame] complete: status=active, has accessToken=${!!decrypted.accessToken}`,
              );

              setConnectModalWebView(_current => ({
                open: false,
                url: undefined,
              }));

              onConnectAccount ? onConnectAccount(decrypted) : null;
            } catch (err) {
              logger.error(
                `[MoonpayConnectFrame]: decryption failed: ${getErrorString(
                  err,
                )}`,
              );
              setConnectModalWebView({open: false, url: undefined});
              setOpeningBrowser(false);
              setButtonState(undefined);
              onSkipConnection
                ? onSkipConnection(false, 'connect credentials invalid')
                : null;
            }
            break;
          }

          case 'pending': {
            // A pending status typically occurs for customers whose KYC decisions are delayed. Often these cases are resolved out of band and the customer can connect on a subsequent visit to the app.
            logger.debug(
              `[MoonpayConnectFrame] status=pending: ${
                reason ?? 'Unknown reason'
              }`,
            );
            setConnectModalWebView({open: false, url: undefined});
            setOpeningBrowser(false);
            setButtonState(undefined);
            onSkipConnection
              ? onSkipConnection(false, 'connect pending')
              : null;
            break;
          }

          case 'unavailable': {
            // An unavailable status means the connection cannot be used at the current time. This typically occurs when a KYC-verified customer is using a device or application from a restricted location.
            logger.debug(
              `[MoonpayConnectFrame] status=unavailable: ${
                reason ?? 'Unknown reason'
              }`,
            );
            setConnectModalWebView({open: false, url: undefined});
            setOpeningBrowser(false);
            setButtonState(undefined);
            onSkipConnection
              ? onSkipConnection(
                  false,
                  `connect unavailable: ${getMoonpayUnavailableReason(reason)}`,
                )
              : null;
            break;
          }

          case 'failed': {
            // A failed status is a terminal state. This usually happens if the customer fails KYC or cannot be onboarded to MoonPay. It can also happen if the customer rejects the connection. In these cases, direct the customer to an alternate flow in the app.
            logger.error(
              `[MoonpayConnectFrame] status=failed: ${
                reason ?? 'Unknown reason'
              }`,
            );
            setConnectModalWebView({open: false, url: undefined});
            setOpeningBrowser(false);
            setButtonState(undefined);
            onSkipConnection ? onSkipConnection(false, 'connect failed') : null;
            break;
          }

          case 'termsAcceptanceRequired': {
            // An existing customer must accept MoonPay's updated terms, which
            // the connect frame does not show yet. They can accept them on
            // MoonPay's website; the next purchase checks the connection again.
            logger.warn(
              '[MoonpayConnectFrame] status=termsAcceptanceRequired: MoonPay terms must be accepted again.',
            );
            setMoonpayEmbeddedStatus('termsAcceptanceRequired');
            closeConnectFrame();
            onSkipConnection
              ? onSkipConnection(false, 'connect terms acceptance required')
              : null;
            break;
          }

          default: {
            logger.error(
              `[MoonpayConnectFrame] unexpected status: ${status ?? 'none'}`,
            );
            closeConnectFrame();
            onSkipConnection
              ? onSkipConnection(false, 'connect unknown status')
              : null;
            break;
          }
        }
        break;
      }

      case 'error': {
        const {
          code,
          message: errorPayloadMessage,
          errors,
        }: {
          code?: string;
          message?: string;
          errors?: {code?: string; message?: string}[];
        } = payload ?? {};
        const errMessage = `code=${code ?? 'unknown'}; message=${
          getErrorString(errorPayloadMessage) ?? 'no message'
        }`;
        const invalidParams = Array.isArray(errors)
          ? errors
              .map(e => `${e?.code ?? 'unknown'} (${e?.message ?? '-'})`)
              .join(', ')
          : '';
        logger.error(
          `[MoonpayConnectFrame] status=error: ${errMessage}${
            invalidParams ? `; errors=${invalidParams}` : ''
          }`,
        );

        dispatch(
          Analytics.track('Moonpay Connect Frame: connection error', {
            user: user?.eid ?? '',
            context,
            errorCode: code ?? 'unknown',
            errorMessage: errMessage ?? 'no message',
            bitpayIdLocationCountry: user?.country ?? '',
            bitpayIdLocationState: user?.state ?? '',
            currentLocationCountry: locationData?.countryShortCode ?? '',
            currentLocationState: locationData?.stateShortCode ?? '',
          }),
        );

        setConnectModalWebView({open: false, url: undefined});
        setOpeningBrowser(false);
        setButtonState(undefined);
        onSkipConnection
          ? onSkipConnection(false, `connect error: ${code ?? 'unknown'}`)
          : null;
        break;
      }

      case 'close':
        closeConnectFrame();
        break;
    }
  };

  const handleMoonpayBuyNavigation = (event: WebViewNavigation): boolean => {
    const {url} = event;
    if (url.startsWith(APP_DEEPLINK_PREFIX)) {
      setConnectModalWebView({open: false, url: undefined});
      dispatch(AppEffects.openExternalUrl(url, false));
      navigation.goBack();
      return false;
    }
    return true;
  };

  return (
    <Container>
      <ScrollView>
        <HeaderContainer>
          <IconRow>
            <MoonpayConnectImage width={120} height={70} />
          </IconRow>

          <Title>{t('Connect a MoonPay account')}</Title>
          <Subtitle>
            {t(
              'BitPay partners with MoonPay so you can use your saved payment methods and verified identity at MoonPay. No need to re-enter your details each time.',
            )}
          </Subtitle>
        </HeaderContainer>

        <FeaturesCard>
          <FeatureRow>
            <FeatureIcon>
              <MoonpayConnectIcon icon="wallet" />
            </FeatureIcon>
            <FeatureText>{t('Secure card & bank payments')}</FeatureText>
          </FeatureRow>
          <FeatureRow>
            <FeatureIcon>
              <MoonpayConnectIcon icon="verified" />
            </FeatureIcon>
            <FeatureText>{t('Verified identity where required')}</FeatureText>
          </FeatureRow>
          <FeatureRow>
            <FeatureIcon>
              <MoonpayConnectIcon icon="favorite" />
            </FeatureIcon>
            <FeatureText>{t('Global support & fast checkout')}</FeatureText>
          </FeatureRow>
        </FeaturesCard>
      </ScrollView>

      <BottomSection>
        <LegalText>
          {t('By creating an account, you agree to')}{' '}
          <LegalLink onPress={() => openUrl(MOONPAY_TERMS_URL)}>
            {t("MoonPay's Terms of Use")}
          </LegalLink>{' '}
          {t('and')}{' '}
          <LegalLink onPress={() => openUrl(MOONPAY_PRIVACY_URL)}>
            {t('Privacy Policy')}
          </LegalLink>
          {'.'}
        </LegalText>

        <Button
          onPress={initConnection}
          disabled={openingBrowser}
          state={buttonState}
          borderRadius={100}
          style={{borderRadius: 100, marginBottom: 12}}
          backgroundColor={'#7D00FF'}
          height={50}>
          {t('Connect a MoonPay Account')}
        </Button>
        <Button
          onPress={skipConnection}
          disabled={openingBrowser}
          buttonStyle={'secondary'}
          borderRadius={100}
          height={50}
          backgroundColor={'#7D00FF'}>
          {t('Skip')}
        </Button>
      </BottomSection>

      <Modal
        deviceHeight={HEIGHT}
        deviceWidth={WIDTH}
        backdropTransitionOutTiming={0}
        backdropOpacity={0.85}
        useNativeDriverForBackdrop={true}
        useNativeDriver={true}
        animationIn={'fadeInUp'}
        animationOut={'fadeOutDown'}
        isVisible={connectModalWebView.open}
        style={{
          margin: 0,
          padding: 0,
        }}>
        <WebViewModalContainer>
          <WebViewModalHeader topInset={insets.top}>
            <WebViewCloseButton onPress={closeConnectFrame}>
              <WebViewCloseText>✕</WebViewCloseText>
            </WebViewCloseButton>
          </WebViewModalHeader>
          <WebView
            // Re-mount the WebView when the URL changes (e.g. check → connect → apple-pay
            // frames), so each frame starts with a clean state and no shared history/cache.
            key={connectModalWebView.url}
            ref={connectWebViewRef}
            style={{
              paddingBottom: insets.bottom,
            }}
            source={{uri: connectModalWebView.url ?? ''}}
            scrollEnabled={true}
            onLoadStart={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.debug(
                `[MoonpayConnectFrame][WebView][Dev-only] loadStart: ${sanitizeUrlForLog(
                  event?.nativeEvent?.url,
                )}`,
              );
            }}
            onLoadProgress={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.debug(
                `[MoonpayConnectFrame][WebView][Dev-only] progress=${
                  event?.nativeEvent?.progress ?? 0
                }`,
              );
            }}
            onNavigationStateChange={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.debug(
                `[MoonpayConnectFrame][WebView][Dev-only] navState: url=${sanitizeUrlForLog(
                  event.url,
                )} loading=${event.loading} canGoBack=${event.canGoBack}`,
              );
            }}
            onLoad={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.debug(
                `[MoonpayConnectFrame][WebView][Dev-only] load: ${sanitizeUrlForLog(
                  event?.nativeEvent?.url,
                )}`,
              );
            }}
            onLoadEnd={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.debug(
                `[MoonpayConnectFrame][WebView][Dev-only] loadEnd: ${sanitizeUrlForLog(
                  event?.nativeEvent?.url,
                )}`,
              );
            }}
            onHttpError={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.error(
                `[MoonpayConnectFrame][WebView][Dev-only] httpError: status=${
                  event?.nativeEvent?.statusCode
                } description=${
                  event?.nativeEvent?.description ?? 'no-description'
                } url=${sanitizeUrlForLog(event?.nativeEvent?.url)}`,
              );
            }}
            onError={event => {
              if (!isWebViewDebugEnabled) {
                return;
              }
              logger.error(
                `[MoonpayConnectFrame][WebView][Dev-only] error: code=${
                  event?.nativeEvent?.code
                } description=${
                  event?.nativeEvent?.description ?? 'no-description'
                } url=${sanitizeUrlForLog(event?.nativeEvent?.url)}`,
              );
            }}
            onShouldStartLoadWithRequest={event => {
              // On iOS, window.open() triggers a navigation with
              // navigationType === 'other'. Allow those navigations to load
              // inside the same WebView instead of being blocked, so that
              // MoonPay can open popups / new pages it needs (e.g. 3DS, oauth).
              // We only do this when the URL is different from the current one
              // to avoid re-loading the frame itself.
              if (
                event.navigationType === 'other' &&
                event.url !== connectModalWebView.url
              ) {
                return true;
              }
              // For all other navigations (deeplinks, redirects, etc.)
              // delegate to the existing handler which intercepts bitpay://
              // deeplinks and lets normal https navigations through.
              return handleMoonpayBuyNavigation(event);
            }}
            onMessage={(e: WebViewMessageEvent) => {
              handleMoonpayConnectionMessage(e);
            }}
            originWhitelist={['*']}
            automaticallyAdjustContentInsets
            allowsInlineMediaPlayback={true}
            // autoplay
            mediaPlaybackRequiresUserAction={false}
            // camera — iOS: grant automatically for the same host (accelerometer/gyroscope included)
            mediaCapturePermissionGrantType={'grantIfSameHostElsePrompt'}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            cacheEnabled={false}
            cacheMode={IS_ANDROID ? 'LOAD_NO_CACHE' : undefined}
            forceDarkOn={IS_ANDROID && theme.dark}
            injectedJavaScriptBeforeContentLoaded={`
                document.documentElement.style.colorScheme = '${
                  theme.dark ? 'dark' : 'light'
                }';
                true;
              `}
          />
        </WebViewModalContainer>
      </Modal>
    </Container>
  );
};

export default MoonpayBuyEmbeddedOnboarding;
