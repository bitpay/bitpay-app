import {yupResolver} from '@hookform/resolvers/yup';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {useEffect, useRef, useState} from 'react';
import {Controller, useForm} from 'react-hook-form';
import {Trans, useTranslation} from 'react-i18next';
import {Keyboard, TextInput} from 'react-native';
import {SafeAreaView} from '../../../components/safe-area/SafeAreaView';
import A from '../../../components/anchor/Anchor';
import Button from '../../../components/button/Button';
import Checkbox from '../../../components/checkbox/Checkbox';
import BoxInput from '../../../components/form/BoxInput';
import {Link} from '../../../components/styled/Text';
import {Network, URL} from '../../../constants';
import {BASE_BITPAY_URLS} from '../../../constants/config';
import yup from '../../../lib/yup';
import {navigationRef} from '../../../Root';
import {AppActions} from '../../../store/app';
import {BitPayIdActions, BitPayIdEffects} from '../../../store/bitpay-id';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {
  isCommonWeakPassword,
  isLowEntropy,
  isBasedOnUserData,
} from '../../../utils/password';
import {AuthScreens, AuthGroupParamList} from '../AuthGroup';
import AuthFormContainer, {
  AuthActionRow,
  AuthActionsContainer,
  AuthActionText,
  AuthRowContainer,
  CheckboxControl,
  CheckboxError,
  CheckboxLabel,
} from '../components/AuthFormContainer';
import RecaptchaModal, {CaptchaRef} from '../components/RecaptchaModal';
import {Analytics} from '../../../store/analytics/analytics.effects';

export type CreateAccountScreenParamList = {} | undefined;

type CreateAccountScreenProps = NativeStackScreenProps<
  AuthGroupParamList,
  AuthScreens.CREATE_ACCOUNT
> & {
  route: {
    params?: {
      context?: string;
    };
  };
};

interface CreateAccountFieldValues {
  givenName: string;
  familyName: string;
  email: string;
  password: string;
  agreedToTOSandPP: boolean;
  agreedToMarketingCommunications: boolean;
}

const CreateAccountScreen: React.FC<CreateAccountScreenProps> = ({
  navigation,
  route,
}) => {
  const context = route?.params?.context;
  const {t} = useTranslation();
  const familyNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const network: Network = useAppSelector(({APP}) => APP.network);
  const session = useAppSelector(({BITPAY_ID}) => BITPAY_ID.session);
  const createAccountStatus = useAppSelector(
    ({BITPAY_ID}) => BITPAY_ID.createAccountStatus,
  );
  const createAccountError = useAppSelector(
    ({BITPAY_ID}) => BITPAY_ID.createAccountError,
  );
  const isVerified = useAppSelector(
    ({BITPAY_ID}) => BITPAY_ID.session.verified,
  );
  const dispatch = useAppDispatch();
  const [isRecaptchaVisible, setRecaptchaVisible] = useState(false);
  const captchaRef = useRef<CaptchaRef>(null);

  const passwordComplexityRegex =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[!@#$%^&*])(?=.{8,})/;

  const schema = yup.object().shape({
    givenName: yup.string().required().trim(),
    familyName: yup.string().required().trim(),
    email: yup.string().email().required().trim(),
    password: yup
      .string()
      .required('Password is required')
      // 1) Basic complexity
      .matches(
        passwordComplexityRegex,
        'Must contain at least 8 characters, one uppercase, one lowercase, one number and one special character',
      )
      // 2) Block very common / leaked-like passwords
      .test(
        'not-common-password',
        'Please choose a stronger password.',
        value => {
          if (!value) return false;
          return !isCommonWeakPassword(value);
        },
      )
      // 3) Block passwords based on user data (name / email)
      .test(
        'no-user-data-based-password',
        'Password must not contain your name or email.',
        function (value) {
          if (!value) return false;

          const {email, givenName, familyName} = this.parent;

          return !isBasedOnUserData(value, {
            email,
            givenName,
            familyName,
          });
        },
      )
      // 4) Block low-entropy patterns even if they pass complexity regex
      .test('no-low-entropy', 'Please choose a stronger password.', value => {
        if (!value) return false;
        return !isLowEntropy(value);
      }),
    agreedToTOSandPP: yup.boolean().oneOf([true], t('Required')),
    agreedToMarketingCommunications: yup.boolean(),
  });
  const {
    control,
    handleSubmit,
    formState: {errors},
    getValues,
    setValue,
  } = useForm<CreateAccountFieldValues>({resolver: yupResolver(schema)});

  useEffect(() => {
    dispatch(BitPayIdEffects.startFetchSession());

    return () => {
      dispatch(BitPayIdActions.updateCreateAccountStatus(null));
    };
  }, [dispatch]);

  useEffect(() => {
    if (createAccountStatus) {
      setValue('password', '');
    }
  }, [createAccountStatus, setValue]);

  useEffect(() => {
    if (createAccountStatus === 'success') {
      if (!isVerified) {
        navigation.navigate('VerifyEmail');
        return;
      }

      dispatch(BitPayIdActions.updateCreateAccountStatus(null));

      const navParent = navigation.getParent();

      if (navParent?.canGoBack()) {
        navParent.goBack();
      } else {
        navigationRef.navigate('BitPayIdProfile');
      }
    } else if (createAccountStatus === 'failed') {
      captchaRef.current?.reset();
      dispatch(
        AppActions.showBottomNotificationModal({
          type: 'error',
          title: t('Create account failed'),
          message: createAccountError || t('An unexpected error occurred.'),
          enableBackdropDismiss: false,
          actions: [
            {
              text: t('OK'),
              action: () => {
                dispatch(BitPayIdActions.updateCreateAccountStatus(null));
              },
            },
          ],
        }),
      );
      return;
    }
  }, [
    dispatch,
    navigation,
    createAccountStatus,
    isVerified,
    createAccountError,
    t,
  ]);

  const onSubmit = handleSubmit(
    formData => {
      Keyboard.dismiss();

      const {
        email,
        givenName,
        familyName,
        agreedToTOSandPP,
        password,
        agreedToMarketingCommunications,
      } = formData;

      if (!session.captchaDisabled) {
        setRecaptchaVisible(true);
        return;
      }

      dispatch(
        BitPayIdEffects.startCreateAccount({
          givenName,
          familyName,
          email,
          password,
          agreedToTOSandPP,
          agreedToMarketingCommunications,
        }),
      );
      dispatch(
        Analytics.track('Clicked Create Account', {
          context: context || 'Unknown',
        }),
      );
    },
    () => {
      Keyboard.dismiss();
    },
  );

  const onCaptchaResponse = (gCaptchaResponse: string) => {
    setRecaptchaVisible(false);

    const {
      givenName,
      familyName,
      email,
      password,
      agreedToTOSandPP,
      agreedToMarketingCommunications,
    } = getValues();

    dispatch(
      BitPayIdEffects.startCreateAccount({
        givenName,
        familyName,
        email,
        password,
        agreedToTOSandPP,
        gCaptchaResponse,
        agreedToMarketingCommunications,
      }),
    );
  };

  return (
    <SafeAreaView testID="create-account-view">
      <AuthFormContainer testID="auth-form-container">
        <AuthRowContainer>
          <Controller
            control={control}
            render={({field: {onChange, onBlur, value}}) => (
              <BoxInput
                testID="first-name-box-input"
                accessibilityLabel={t('FIRST NAME')}
                placeholder={'Satoshi'}
                label={t('FIRST NAME')}
                onBlur={onBlur}
                onChangeText={(text: string) => onChange(text)}
                error={errors.givenName?.message}
                value={value}
                returnKeyType="next"
                onSubmitEditing={() => familyNameRef.current?.focus()}
                submitBehavior="submit"
              />
            )}
            name="givenName"
            defaultValue=""
          />
        </AuthRowContainer>

        <AuthRowContainer>
          <Controller
            control={control}
            render={({field: {onChange, onBlur, value}}) => (
              <BoxInput
                testID="last-name-box-input"
                accessibilityLabel={t('LAST NAME')}
                ref={familyNameRef}
                placeholder={'Nakamoto'}
                label={t('LAST NAME')}
                onBlur={onBlur}
                onChangeText={(text: string) => onChange(text)}
                error={errors.familyName?.message}
                value={value}
                returnKeyType="next"
                onSubmitEditing={() => emailRef.current?.focus()}
                submitBehavior="submit"
              />
            )}
            name="familyName"
            defaultValue=""
          />
        </AuthRowContainer>

        <AuthRowContainer>
          <Controller
            control={control}
            render={({field: {onChange, onBlur, value}}) => (
              <BoxInput
                testID="email-box-input"
                accessibilityLabel={t('EMAIL ADDRESS')}
                ref={emailRef}
                placeholder={'satoshi@example.com'}
                label={t('EMAIL')}
                onBlur={onBlur}
                onChangeText={(text: string) => onChange(text)}
                error={errors.email?.message}
                value={value}
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                submitBehavior="submit"
              />
            )}
            name="email"
            defaultValue=""
          />
        </AuthRowContainer>

        <AuthRowContainer style={{marginBottom: 32}}>
          <Controller
            control={control}
            render={({field: {onChange, onBlur, value}}) => (
              <BoxInput
                testID="password-box-input"
                accessibilityLabel={t('PASSWORD')}
                ref={passwordRef}
                type="password"
                placeholder={'strongPassword123'}
                label={t('PASSWORD')}
                onBlur={onBlur}
                onChangeText={(text: string) => onChange(text)}
                error={errors.password?.message}
                value={value}
              />
            )}
            name="password"
            defaultValue=""
          />
        </AuthRowContainer>

        <AuthRowContainer>
          <Controller
            control={control}
            render={({field}) => (
              <>
                <CheckboxControl testID="agreed-terms-of-use-checkbox">
                  <Checkbox
                    testID="create-account-agree-terms-checkbox"
                    accessibilityLabel={t(
                      'Agree to terms of use and privacy policy',
                    )}
                    onPress={() =>
                      setValue('agreedToTOSandPP', !field.value, {
                        shouldValidate: true,
                      })
                    }
                    checked={field.value}
                  />

                  <CheckboxLabel>
                    <Trans
                      i18nKey={'IAgreeToTheArgAndArg'}
                      values={{
                        0: t('Terms of Use'),
                        1: t('Privacy Policy'),
                      }}
                      components={[
                        <A href={URL.TOU_BITPAY_ID} />,
                        <A href={URL.PRIVACY_POLICY} />,
                      ]}
                    />
                  </CheckboxLabel>
                </CheckboxControl>

                {errors.agreedToTOSandPP?.message ? (
                  <CheckboxControl>
                    <CheckboxError>
                      {errors.agreedToTOSandPP.message}
                    </CheckboxError>
                  </CheckboxControl>
                ) : null}
              </>
            )}
            name="agreedToTOSandPP"
            defaultValue={false}
          />
        </AuthRowContainer>

        <AuthRowContainer>
          <Controller
            control={control}
            render={({field}) => (
              <>
                <CheckboxControl testID="agreed-marketing-checkbox">
                  <Checkbox
                    testID="create-account-agree-marketing-checkbox"
                    accessibilityLabel={t(
                      'Agree to receive promotional emails',
                    )}
                    onPress={() =>
                      setValue('agreedToMarketingCommunications', !field.value)
                    }
                    checked={field.value}
                  />

                  <CheckboxLabel>
                    {t(
                      'Yes, I would like to receive promotional emails from BitPay.',
                    )}
                  </CheckboxLabel>
                </CheckboxControl>
              </>
            )}
            name="agreedToMarketingCommunications"
            defaultValue={false}
          />
        </AuthRowContainer>

        <AuthActionsContainer testID="auth-cta-container">
          <AuthActionRow>
            <Button
              testID="create-account-button"
              accessibilityLabel={t('Create Account')}
              onPress={onSubmit}>
              {t('Create Account')}
            </Button>
          </AuthActionRow>

          <AuthActionRow>
            <AuthActionText>
              {t('Already have an account?')}{' '}
              <Link
                testID="login-button"
                accessibilityLabel={t('Log In')}
                onPress={() => {
                  navigation.navigate('Login');
                }}>
                {t('Log In')}
              </Link>
            </AuthActionText>
          </AuthActionRow>
        </AuthActionsContainer>
      </AuthFormContainer>

      <RecaptchaModal
        ref={captchaRef}
        baseUrl={BASE_BITPAY_URLS[network]}
        sitekey={session.noCaptchaKey}
        isVisible={isRecaptchaVisible}
        onResponse={onCaptchaResponse}
        onCancel={() => setRecaptchaVisible(false)}
      />
    </SafeAreaView>
  );
};

export default CreateAccountScreen;
