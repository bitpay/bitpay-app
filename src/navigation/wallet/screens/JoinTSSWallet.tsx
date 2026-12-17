import React, {useState, useEffect, useLayoutEffect, useRef} from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  TouchableOpacity as RNTouchableOpacity,
  View,
} from 'react-native';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../components/safe-area/SafeAreaView';
import {shareNative} from '../../../utils/share';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useTranslation} from 'react-i18next';
import QRCode from 'react-native-qrcode-svg';
import {useAndroidBackHandler} from 'react-navigation-backhandler';
import {useTheme} from '../../../contexts';
import {WalletGroupParamList, WalletScreens} from '../WalletGroup';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {requestDklsWorkerMount} from '../../../dkls/DklsWorker';
import {
  generateJoinerSessionId,
  joinTSSWithCode,
  validateJoinCode,
  cancelTSSCeremony,
} from '../../../store/wallet/effects/create-multisig/create-multisig';
import {
  White,
  SlateDark,
  LuckySevens,
  Action,
  Black,
  LinkBlue,
  Slate,
} from '../../../styles/colors';
import {BaseText, H5} from '../../../components/styled/Text';
import {
  CtaContainer,
  ScreenGutter,
  TSSQRSectionContainer as QRSectionContainer,
  TSSQRContainer as QRContainer,
  TSSShareContainer as ShareContainer,
  TSSShareButtonText as ShareButtonText,
  TSSStepsSection as StepsSection,
  TSSStepsContainer as StepsContainer,
  TSSStepRow as StepRow,
  TSSStepRowWithButton as StepRowWithButton,
  TSSStepContentWithButton as StepContentWithButton,
  TSSStepRail as StepRail,
  TSSStepIndicator as StepIndicator,
  TSSStepConnector as StepConnector,
  TSSStepContent as StepContent,
  TSSContinuePillButton as ContinuePillButton,
  TSSContinuePillText as ContinuePillText,
  TSSInputWrapper as InputWrapper,
  TSSStyledInput as StyledInput,
  TSSErrorText as ErrorText,
  TSSStepsSectionTitle as StepsSectionTitle,
  TSSStepNumber as StepNumber,
  TSSStepSubtitle as StepSubtitle,
  TSSStepTitle as StepTitle,
  TSSStatusText as SessionAcceptedText,
  TSSStatusSubText as SessionAcceptedSubText,
} from '../../../components/styled/Containers';
import Button from '../../../components/button/Button';
import TypewriterText from '../components/TypewriterText';
import {useLogger} from '../../../utils/hooks/useLogger';
import {showBottomNotificationModal} from '../../../store/app/app.actions';
import {Key} from '../../../store/wallet/wallet.models';
import ShareIcon from '../../../../assets/img/share-icon.svg';
import ClockLightIcon from '../../../../assets/img/clock-light-outline.svg';
import ClockDarkIcon from '../../../../assets/img/clock-darkmode-outline.svg';
import SuccessLightIcon from '../../../../assets/img/check-dark.svg';
import SuccessDarkIcon from '../../../../assets/img/check.svg';
import QrCodeLightSvg from '../../../../assets/img/qr-code-black.svg';
import QrCodeDarkSvg from '../../../../assets/img/qr-code-grey.svg';
import {ScanScreens} from '../../../navigation/scan/ScanGroup';
import {removePendingJoinerSession} from '../../../store/wallet/wallet.actions';
import {Controller, useForm} from 'react-hook-form';
import BoxInput from '../../../components/form/BoxInput';
import {sleep} from '../../../utils/helper-methods';
import {BitpaySupportedCoins} from '../../../constants/currencies';
import {IsEVMChain} from '../../../store/wallet/utils/currency';
import HeaderBackButton from '../../../components/back/HeaderBackButton';
import Settings from '../../../components/settings/Settings';
import SheetModal from '../../../components/modal/base/sheet/SheetModal';
import {
  SheetContainer,
  SheetParams,
} from '../../../components/styled/Containers';

const gutter = parseInt(ScreenGutter, 10);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  qrSection: {
    paddingVertical: 24,
    paddingHorizontal: gutter,
  },
  sessionAcceptedContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'column',
    flex: 1,
  },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  inviteCodeSection: {
    paddingHorizontal: gutter,
  },
  inviteCodeContainer: {
    borderRadius: 12,
    padding: 16,
    minHeight: 355,
    width: '100%',
    flex: 1,
  },
  inviteCodeLabel: {
    fontSize: 16,
    fontWeight: '400',
    marginBottom: 12,
  },
  scanButton: {
    padding: 4,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
  },
  buttonContainer: {
    paddingVertical: 16,
    paddingHorizontal: gutter,
  },
  inputContainer: {
    marginTop: 20,
  },
  optionContainer: {
    flexDirection: 'column',
    paddingTop: 16,
    paddingBottom: 16,
  },
  optionTitleText: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 6,
  },
  optionDescriptionText: {
    fontSize: 14,
    fontWeight: '400',
    lineHeight: 20,
  },
});

const Container: React.FC<React.ComponentProps<typeof SafeAreaView>> = ({
  style,
  ...rest
}) => <SafeAreaView style={[styles.container, style]} {...rest} />;

const Content: React.FC<React.ComponentProps<typeof ScrollView>> = ({
  style,
  ...rest
}) => <ScrollView style={[styles.content, style]} {...rest} />;

const QRSection: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.qrSection, style]} {...rest} />;

const SessionAcceptedContainer: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.sessionAcceptedContainer, style]} {...rest} />;

const ShareButton: React.FC<
  React.ComponentProps<typeof RNTouchableOpacity>
> = ({style, ...rest}) => (
  <RNTouchableOpacity style={[styles.shareButton, style]} {...rest} />
);

const InviteCodeSection: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.inviteCodeSection, style]} {...rest} />;

const InviteCodeContainer: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.inviteCodeContainer, style]} {...rest} />;

const InviteCodeLabel: React.FC<React.ComponentProps<typeof BaseText>> = ({
  style,
  ...rest
}) => {
  const theme = useTheme();
  return (
    <BaseText
      style={[
        styles.inviteCodeLabel,
        {color: theme.dark ? White : Black},
        style,
      ]}
      {...rest}
    />
  );
};

const ScanButton: React.FC<React.ComponentProps<typeof RNTouchableOpacity>> = ({
  style,
  ...rest
}) => <RNTouchableOpacity style={[styles.scanButton, style]} {...rest} />;

const LoadingContainer: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.loadingContainer, style]} {...rest} />;

const LoadingText: React.FC<React.ComponentProps<typeof H5>> = ({
  style,
  ...rest
}) => {
  const theme = useTheme();
  return (
    <H5 style={[{color: theme.dark ? White : SlateDark}, style]} {...rest} />
  );
};

const ButtonContainer: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.buttonContainer, style]} {...rest} />;

const InputContainer: React.FC<React.ComponentProps<typeof View>> = ({
  style,
  ...rest
}) => <View style={[styles.inputContainer, style]} {...rest} />;

const OptionContainer: React.FC<
  SheetParams & React.ComponentProps<typeof RNTouchableOpacity>
> = ({placement, style, ...rest}) => (
  <RNTouchableOpacity
    style={[
      placement
        ? {[`padding${placement === 'top' ? 'Top' : 'Bottom'}`]: 31}
        : null,
      styles.optionContainer,
      style,
    ]}
    {...rest}
  />
);

const OptionTitleText: React.FC<React.ComponentProps<typeof BaseText>> = ({
  style,
  ...rest
}) => {
  const theme = useTheme();
  return (
    <BaseText
      style={[
        styles.optionTitleText,
        {color: theme.dark ? White : Black},
        style,
      ]}
      {...rest}
    />
  );
};

const OptionDescriptionText: React.FC<
  React.ComponentProps<typeof BaseText>
> = ({style, ...rest}) => {
  const theme = useTheme();
  return (
    <BaseText
      style={[
        styles.optionDescriptionText,
        {color: theme.dark ? Slate : SlateDark},
        style,
      ]}
      {...rest}
    />
  );
};

type JoinFormValues = {
  myName: string;
};

type Props = NativeStackScreenProps<
  WalletGroupParamList,
  WalletScreens.JOIN_TSS_WALLET
>;

const JoinTSSWallet: React.FC<Props> = ({navigation, route}) => {
  // React Compiler opt-out: react-hook-form's `watch()` returns values the
  // compiler cannot memoize safely (it already skips this component for that
  // reason). Switching to `useWatch` would change the re-render subscription,
  // so keep the existing behaviour explicit until that is done deliberately.
  'use no memo';
  const dispatch = useAppDispatch();
  const {t} = useTranslation();
  const logger = useLogger();
  const theme = useTheme();
  const {
    control,
    handleSubmit,
    watch,
    resetField,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- reading isValid subscribes react-hook-form to validity updates; kept to preserve render behaviour
    formState: {errors, isValid},
  } = useForm<JoinFormValues>({
    mode: 'onChange',
    defaultValues: {myName: undefined},
  });
  // eslint-disable-next-line react-hooks/incompatible-library -- see 'use no memo' above
  const myNameValue = watch('myName');
  const isFormValid = myNameValue?.trim().length > 0;

  const [showSession, setShowSession] = useState(false);
  const [localCopayerName, setLocalCopayerName] = useState('');

  const ClockIconSvg = theme.dark ? ClockDarkIcon : ClockLightIcon;
  const SuccessIcon = theme.dark ? SuccessDarkIcon : SuccessLightIcon;
  const QrCodeSvg = theme.dark ? QrCodeDarkSvg : QrCodeLightSvg;
  const copayerName = localCopayerName;

  const pendingJoinerSession = useAppSelector(
    ({WALLET}) => WALLET.pendingJoinerSession,
  );

  const [sessionId, setSessionId] = useState<string>('');
  const [partyKey, setPartyKey] = useState<any>(null);
  const [isLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);

  useAndroidBackHandler(() => currentStep === 3);

  // const [showInviteInput, setShowInviteInput] = useState(false);
  const [showWaitingCopayers, setShowWaitingCopayers] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [isWalletReady, setIsWalletReady] = useState(false);
  const [createdKey, setCreatedKey] = useState<Key | null>(null);
  const [showProcessing, setShowProcessing] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isCeremonyInRounds, setIsCeremonyInRounds] = useState(false);
  const [showOptions, setShowOptions] = useState(false);

  const resumeKeyId = route.params?.keyId;
  const activeKeyIdRef = useRef<string | null>(resumeKeyId || null);
  // new-join only
  const cancelOnCreateRef = useRef(false);

  useEffect(() => {
    requestDklsWorkerMount();
  }, []);

  useEffect(() => {
    return () => {
      if (activeKeyIdRef.current) {
        dispatch(cancelTSSCeremony(activeKeyIdRef.current));
      } else {
        cancelOnCreateRef.current = true;
      }
    };
  }, [dispatch]);

  useEffect(() => {
    if (resumeKeyId || !pendingJoinerSession) return;
    setSessionId(pendingJoinerSession.sessionId);
    setPartyKey(pendingJoinerSession.partyKey);
    if (pendingJoinerSession.copayerName) {
      setLocalCopayerName(pendingJoinerSession.copayerName);
    }
    setShowSession(true);
    setCurrentStep(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount to restore a persisted joiner session
  }, []);

  useEffect(() => {
    if (resumeKeyId) {
      setShowSession(true);
      setCurrentStep(3);
      const resumeCeremony = async () => {
        try {
          const key = await dispatch(
            joinTSSWithCode({
              keyId: resumeKeyId,
              onRoundReady: () => setIsCeremonyInRounds(true),
            }),
          );
          setCreatedKey(key);
          setIsWalletReady(true);
        } catch (err: any) {
          if (
            err.message === 'CEREMONY_ALREADY_RUNNING' ||
            err.message === 'CEREMONY_CANCELLED'
          ) {
            return;
          }
          logger.error(`[TSS Join - resume] Error: ${err.message}`);
          const message =
            err.message === 'CEREMONY_TIMEOUT'
              ? t(
                  'The wallet creation timed out. This session is no longer valid — please ask the creator to start a new wallet.',
                )
              : err.message === 'CEREMONY_STUCK'
              ? t(
                  'Session out of sync with the server. This can happen if a device was restarted during the ceremony — please ask the creator to start a new wallet.',
                )
              : err.message === 'CEREMONY_VERSION_MISMATCH'
              ? t(
                  'A co-signer is running an incompatible app version. Everyone must update to the same version — please ask the creator to start a new wallet.',
                )
              : err.message || t('Failed to resume ceremony');
          dispatch(
            showBottomNotificationModal({
              type: 'error',
              title: t('Error'),
              message,
              enableBackdropDismiss: true,
              actions: [{text: t('OK'), action: () => {}, primary: true}],
            }),
          );
          navigation.goBack();
        }
      };
      resumeCeremony();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when resumeKeyId changes; t is omitted so a language change cannot restart the ceremony
  }, [resumeKeyId, dispatch, logger, navigation]);

  useEffect(() => {
    if (sessionId && currentStep === 0) {
      const timer = setTimeout(() => {
        setShowProcessing(false);
        setCurrentStep(1);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [sessionId, currentStep]);

  useEffect(() => {
    if (currentStep === 3) {
      const timer = setTimeout(() => {
        setShowWaitingCopayers(true);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [currentStep]);

  const handleShare = async () => {
    try {
      await dispatch(shareNative({message: sessionId}));
    } catch (err: any) {
      logger.error(`Share error: ${err.message}`);
    }
  };

  const handleScanQR = () => {
    navigation.navigate(ScanScreens.Root, {
      onScanComplete: (data: string) => {
        setInviteCode(data);
      },
    });
  };

  const joinWallet = async () => {
    setCurrentStep(3);

    try {
      dispatch(removePendingJoinerSession());

      const key = await dispatch(
        joinTSSWithCode({
          joinCode: inviteCode.trim(),
          partyKey,
          myName: copayerName,
          onRoundReady: () => setIsCeremonyInRounds(true),
          onKeyCreated: (keyId: string) => {
            activeKeyIdRef.current = keyId;
            if (cancelOnCreateRef.current) {
              dispatch(cancelTSSCeremony(keyId));
            }
          },
        }),
      );

      setCreatedKey(key);
      setIsWalletReady(true);
    } catch (err: any) {
      if (err.message === 'CEREMONY_CANCELLED') {
        return;
      }
      setCurrentStep(2);
      logger.error(`[TSS Join - handleJoin] Error: ${err.message}`);
      const joinErrMsg =
        err.message === 'CEREMONY_STUCK'
          ? t(
              'Session out of sync with the server. This can happen if a device was restarted during the ceremony — please ask the creator to start a new wallet.',
            )
          : err.message === 'CEREMONY_TIMEOUT'
          ? t(
              'The wallet creation timed out. This session is no longer valid — please ask the creator to start a new wallet.',
            )
          : err.message === 'CEREMONY_VERSION_MISMATCH'
          ? t(
              'A co-signer is running an incompatible app version. Everyone must update to the same version — please ask the creator to start a new wallet.',
            )
          : t('Failed to join wallet. Please try again.');
      setJoinError(joinErrMsg);
    }
  };

  const handleJoin = () => {
    setJoinError(null);
    if (!inviteCode.trim()) {
      setJoinError(t('Please enter the Invite Code'));
      return;
    }

    let joinCode: {chain: string; network: string; m: number; n: number};
    try {
      joinCode = dispatch(validateJoinCode(inviteCode.trim(), partyKey));
    } catch (err: any) {
      logger.error(`[TSS Join - validateJoinCode] Error: ${err.message}`);
      setJoinError(t('Invalid Invite Code. Please verify and try again.'));
      return;
    }

    const {chain, network, m, n} = joinCode;
    dispatch(
      showBottomNotificationModal({
        type: 'question',
        title: t('Join Threshold Wallet'),
        message: [
          `- ${t('Blockchain')}: ${
            IsEVMChain(chain)
              ? t('EVM-Compatible Wallet')
              : BitpaySupportedCoins[chain].name
          }`,
          `- ${t('Network')}: ${network}`,
          `- ${t('Any {{m}} of {{n}} can approve', {m, n})}`,
        ].join('\n'),
        enableBackdropDismiss: true,
        actions: [
          {text: t('Join'), action: joinWallet, primary: true},
          {text: t('Cancel'), action: () => {}},
        ],
      }),
    );
  };

  const onSubmitStart = async (values: JoinFormValues) => {
    const trimmedCopayerName = values.myName.trim();

    setLocalCopayerName(trimmedCopayerName);
    setShowSession(true);
    setShowProcessing(true);
    await sleep(200);
    try {
      const result = await dispatch(
        generateJoinerSessionId({name: trimmedCopayerName}),
      );

      setSessionId(result.sessionId);
      setPartyKey(result.partyKey);
    } catch (err: any) {
      logger.error(`[TSS Join - onSubmitStart] Error: ${err.message}`);
      setShowSession(false);
      setShowProcessing(false);
      dispatch(
        showBottomNotificationModal({
          type: 'error',
          title: t('Error'),
          message: err.message || t('Failed to generate session'),
          enableBackdropDismiss: true,
          actions: [{text: t('OK'), action: () => {}, primary: true}],
        }),
      );
    }
  };

  const handleContinue = () => {
    if (!createdKey) {
      return;
    }

    navigation.navigate(WalletScreens.BACKUP_SHARED_KEY, {
      context: 'joinTSSKey',
      key: createdKey,
    });
  };

  const handleStartOver = () => {
    setShowOptions(false);
    Alert.alert(
      t('Generate New Session?'),
      t(
        "If the leader already added your current session ID, that wallet creation will be invalid and they'll need to start a new one.",
      ),
      [
        {
          text: t('Cancel'),
          style: 'cancel',
        },
        {
          text: t('OK'),
          style: 'destructive',
          onPress: () => {
            dispatch(removePendingJoinerSession());
            setSessionId('');
            setPartyKey(null);
            setLocalCopayerName('');
            resetField('myName');
            setShowSession(false);
            setCurrentStep(0);
            setInviteCode('');
            setJoinError(null);
          },
        },
      ],
    );
  };

  useLayoutEffect(() => {
    const showMenu = currentStep === 1 || currentStep === 2;
    navigation.setOptions({
      gestureEnabled: currentStep !== 3,
      headerLeft:
        currentStep === 2
          ? () => <HeaderBackButton onPress={() => setCurrentStep(1)} />
          : currentStep === 3
          ? () => null
          : undefined,
      headerRight: showMenu
        ? () => <Settings onPress={() => setShowOptions(true)} />
        : undefined,
    });
  }, [navigation, currentStep]);

  if (isLoading) {
    return (
      <Container>
        <LoadingContainer>
          <LoadingText>{t('Generating Session...')}</LoadingText>
        </LoadingContainer>
      </Container>
    );
  }

  const renderStartForm = () => {
    return (
      <InviteCodeSection>
        <InputContainer>
          <Controller
            control={control}
            name="myName"
            rules={{
              required: t('Name is required'),
              validate: value => {
                const trimmed = value.trim();
                if (!trimmed) {
                  return t('Name is required');
                }
                return true;
              },
            }}
            render={({field: {onChange, onBlur, value}}) => (
              <BoxInput
                label={t('Your Name')}
                placeholder={t('Visible to co-signers')}
                onChangeText={onChange}
                onBlur={onBlur}
                value={value}
                error={errors.myName?.message}
              />
            )}
          />
        </InputContainer>
        <CtaContainer>
          <Button
            buttonStyle="primary"
            onPress={handleSubmit(onSubmitStart)}
            disabled={!isFormValid}>
            {t('Continue')}
          </Button>
        </CtaContainer>
      </InviteCodeSection>
    );
  };

  const renderTopSection = () => {
    if (currentStep === 0 && showProcessing) {
      return (
        <>
          <QRSection>
            <QRSectionContainer>
              <SessionAcceptedContainer>
                <StepIndicator active={true}>
                  <ClockIconSvg width={28} height={28} />
                </StepIndicator>
                <SessionAcceptedText>{t('Processing...')}</SessionAcceptedText>
                <SessionAcceptedSubText>
                  {t('Creating session ID')}
                </SessionAcceptedSubText>
              </SessionAcceptedContainer>
              <ShareContainer style={{opacity: 0, pointerEvents: 'none'}}>
                <ShareButton disabled>
                  <ShareIcon
                    width={20}
                    height={20}
                    fill={theme.dark ? LinkBlue : Action}
                  />
                  <ShareButtonText>{t('Share Session ID')}</ShareButtonText>
                </ShareButton>
              </ShareContainer>
            </QRSectionContainer>
          </QRSection>
        </>
      );
    }

    if (currentStep === 1) {
      return (
        <>
          <QRSection>
            <QRSectionContainer>
              {sessionId ? (
                <QRContainer>
                  <QRCode
                    value={sessionId}
                    size={220}
                    backgroundColor={White}
                  />
                </QRContainer>
              ) : null}
              <ShareContainer>
                <ShareButton onPress={handleShare}>
                  <ShareIcon
                    width={20}
                    height={20}
                    fill={theme.dark ? LinkBlue : Action}
                  />
                  <ShareButtonText>{t('Share Session ID')}</ShareButtonText>
                </ShareButton>
              </ShareContainer>
            </QRSectionContainer>
          </QRSection>
        </>
      );
    }

    if (currentStep === 2) {
      // if (showInviteInput) {
      return (
        <>
          <QRSection>
            <QRSectionContainer hideBorder fullWidth>
              <InviteCodeContainer>
                <InviteCodeLabel>{t("Leader's Invite Code")}</InviteCodeLabel>
                <InputWrapper>
                  <StyledInput
                    value={inviteCode}
                    onChangeText={text => {
                      setInviteCode(text);
                      setJoinError(null);
                    }}
                    placeholder=""
                    placeholderTextColor={LuckySevens}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <ScanButton onPress={handleScanQR}>
                    <QrCodeSvg width={24} height={24} />
                  </ScanButton>
                </InputWrapper>
                {joinError && <ErrorText>{joinError}</ErrorText>}
                <Button
                  buttonStyle="primary"
                  onPress={handleJoin}
                  disabled={!inviteCode.trim()}>
                  {t('Continue')}
                </Button>
              </InviteCodeContainer>
              <ShareContainer style={{opacity: 0, pointerEvents: 'none'}}>
                <ShareButton disabled>
                  <ShareIcon
                    width={20}
                    height={20}
                    fill={theme.dark ? LinkBlue : Action}
                  />
                  <ShareButtonText>{t('Share Session ID')}</ShareButtonText>
                </ShareButton>
              </ShareContainer>
            </QRSectionContainer>
          </QRSection>
        </>
      );
      // }

      // return (
      //   <QRSection>
      //     <QRSectionContainer>
      //       <SessionAcceptedContainer>
      //         <StepIndicator completed={true}>
      //           <SuccessIcon />
      //         </StepIndicator>
      //         <SessionAcceptedText style={{marginTop: 10}}>
      //           {t('Session ID accepted')}
      //         </SessionAcceptedText>
      //       </SessionAcceptedContainer>
      //     </QRSectionContainer>
      //   </QRSection>
      // );
    }

    if (isWalletReady) {
      return (
        <QRSection>
          <QRSectionContainer>
            <SessionAcceptedContainer>
              <StepIndicator completed={true}>
                <SuccessIcon />
              </StepIndicator>
              <SessionAcceptedText style={{marginTop: 10}}>
                {t('All co-signers joined')}
              </SessionAcceptedText>
            </SessionAcceptedContainer>
          </QRSectionContainer>
        </QRSection>
      );
    }

    if (showWaitingCopayers) {
      return (
        <QRSection>
          <QRSectionContainer>
            <SessionAcceptedContainer>
              <StepIndicator active={true}>
                <ClockIconSvg width={28} height={28} />
              </StepIndicator>
              <SessionAcceptedText style={{marginTop: 10}}>
                {t('Waiting for others to join')}
              </SessionAcceptedText>
              <SessionAcceptedSubText style={{marginTop: 4}}>
                {isCeremonyInRounds ? (
                  <TypewriterText text={t('Preparing the HODL chamber')} />
                ) : (
                  ' '
                )}
              </SessionAcceptedSubText>
            </SessionAcceptedContainer>
          </QRSectionContainer>
        </QRSection>
      );
    }

    return (
      <QRSection>
        <QRSectionContainer>
          <SessionAcceptedContainer>
            <StepIndicator completed={true}>
              <SuccessIcon />
            </StepIndicator>
            <SessionAcceptedText style={{marginTop: 10}}>
              {t('Joined Shared Wallet')}
            </SessionAcceptedText>
          </SessionAcceptedContainer>
        </QRSectionContainer>
      </QRSection>
    );
  };

  const renderStepSection = () => {
    return (
      <StepsSection>
        <StepsContainer>
          <StepsSectionTitle>{t('Setting Up Your Wallet')}</StepsSectionTitle>

          <StepRowWithButton>
            <StepRail>
              <StepIndicator
                active={currentStep === 1 || currentStep === 0}
                completed={currentStep > 1}>
                {currentStep === 1 || currentStep === 0 ? (
                  <ClockIconSvg width={28} height={28} />
                ) : (
                  <SuccessIcon />
                )}
              </StepIndicator>
              <StepConnector completed={currentStep > 1} />
            </StepRail>

            <StepContentWithButton>
              <StepTitle>{t('Share Session ID')}</StepTitle>
              <StepSubtitle>
                {t('Share your session ID with the leader')}
              </StepSubtitle>
            </StepContentWithButton>

            {currentStep === 1 && sessionId && (
              <ContinuePillButton onPress={() => setCurrentStep(2)}>
                <ContinuePillText>{t('Done')}</ContinuePillText>
              </ContinuePillButton>
            )}
          </StepRowWithButton>

          <StepRow>
            <StepRail>
              <StepIndicator
                active={currentStep === 2}
                completed={currentStep > 2}>
                {currentStep > 2 ? (
                  <SuccessIcon />
                ) : currentStep === 2 ? (
                  <ClockIconSvg width={28} height={28} />
                ) : (
                  <StepNumber>2</StepNumber>
                )}
              </StepIndicator>
              <StepConnector completed={currentStep > 2 || isWalletReady} />
            </StepRail>

            <StepContent>
              <StepTitle>{t('Join via Invite Code')}</StepTitle>
              <StepSubtitle>
                {t('Scan or paste the invite code from the leader')}
              </StepSubtitle>
            </StepContent>
          </StepRow>

          <StepRow>
            <StepRail>
              <StepIndicator
                active={currentStep === 3 && !isWalletReady}
                completed={isWalletReady}>
                {isWalletReady ? (
                  <SuccessIcon />
                ) : currentStep === 3 ? (
                  <ClockIconSvg width={28} height={28} />
                ) : (
                  <StepNumber>3</StepNumber>
                )}
              </StepIndicator>
            </StepRail>

            <StepContent>
              <StepTitle>{t('Wallet Setup')}</StepTitle>
              <StepSubtitle>
                {t('Waiting for other co-signers to join')}
              </StepSubtitle>
            </StepContent>
          </StepRow>
        </StepsContainer>
      </StepsSection>
    );
  };

  return (
    <Container edges={ALL_EDGES}>
      <Content>
        {!showSession ? renderStartForm() : renderTopSection()}
        {showSession ? renderStepSection() : null}
      </Content>

      {isWalletReady && (
        <ButtonContainer>
          <Button buttonStyle="primary" onPress={handleContinue}>
            {t('Continue')}
          </Button>
        </ButtonContainer>
      )}

      <SheetModal
        placement={'bottom'}
        isVisible={showOptions}
        onBackdropPress={() => setShowOptions(false)}>
        <SheetContainer placement={'bottom'}>
          <OptionContainer placement={'bottom'} onPress={handleStartOver}>
            <OptionTitleText>{t('Generate New Session ID')}</OptionTitleText>
            <OptionDescriptionText>
              {t(
                'This will restart the process. If the leader already added your current session ID, that wallet creation will be invalid.',
              )}
            </OptionDescriptionText>
          </OptionContainer>
        </SheetContainer>
      </SheetModal>
    </Container>
  );
};

export default JoinTSSWallet;
