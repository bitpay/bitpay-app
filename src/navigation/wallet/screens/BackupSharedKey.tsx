import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {Modal, Platform, ScrollView, StyleSheet, View} from 'react-native';
import moment from 'moment';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../components/safe-area/SafeAreaView';
import {
  BaseText,
  H3,
  HeaderTitle,
  Paragraph,
} from '../../../components/styled/Text';
import {HeaderRightContainer} from '../../../components/styled/Containers';
import Button from '../../../components/button/Button';
import {useAndroidBackHandler} from 'react-navigation-backhandler';
import haptic from '../../../components/haptic-feedback/haptic';
import {
  showBottomNotificationModal,
  showPinModal,
} from '../../../store/app/app.actions';
import {WalletGroupParamList, WalletScreens} from '../WalletGroup';
import {Key} from '../../../store/wallet/wallet.models';
import {useNavigation} from '@react-navigation/native';
import {CommonActions} from '@react-navigation/native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {useTranslation} from 'react-i18next';
import {RootStacks} from '../../../Root';
import {TabsScreens} from '../../tabs/TabsStack';
import WalletCreatedSvg from '../../../../assets/img/shared-success.svg';
import Banner from '../../../components/banner/Banner';
import {checkPrivateKeyEncrypted} from '../../../store/wallet/utils/wallet';
import {getDecryptPassword} from '../../../store/wallet/effects';
import {verifyIdentity} from '../../../store/wallet/effects/send/send';
import {Analytics} from '../../../store/analytics/analytics.effects';
import {WrongPasswordError} from '../components/ErrorMessages';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {IsVMChain} from '../../../store/wallet/utils/currency';
import {useBackupColors} from '../../../components/backup/colors';
import {CloudGlyph, FileGlyph} from '../../../components/backup/glyphs';
import {
  AdvancedMethods,
  BackupMethodCard,
  BannerLink,
} from '../../../components/backup/BackupCards';
import {CloudBackupPasswordMode} from './CloudBackupPassword';

type BackupSharedKeyScreenProps = NativeStackScreenProps<
  WalletGroupParamList,
  WalletScreens.BACKUP_SHARED_KEY
>;

export type BackupSharedKeyParamList = {
  context: 'createNewTSSKey' | 'joinTSSKey' | 'backupExistingTSSKey';
  key: Key;
};

const styles = StyleSheet.create({
  container: {flex: 1},
  content: {gap: 14, paddingTop: 10, paddingHorizontal: 12, paddingBottom: 20},
  paragraph: {fontSize: 16, lineHeight: 25},
  sectionTitle: {fontSize: 18, lineHeight: 24, fontWeight: '700', marginTop: 6},
  banner: {marginTop: 6},
  footer: {paddingHorizontal: 12, paddingTop: 12, paddingBottom: 20},
  modalContainer: {flex: 1},
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 15,
  },
  modalTitle: {fontSize: 20, fontWeight: '700', textAlign: 'center'},
  modalContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
  },
  successImage: {marginBottom: 32},
  successTitle: {marginBottom: 16, textAlign: 'center', lineHeight: 47},
  successDescription: {textAlign: 'center'},
  modalFooter: {
    width: '100%',
    paddingTop: 16,
    paddingHorizontal: 15,
    paddingBottom: 32,
  },
});

const BackupSharedKeyScreen = ({route}: BackupSharedKeyScreenProps) => {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const navigation = useNavigation();
  const colors = useBackupColors();

  const {context, key: routeKey} = route.params;
  const key =
    useAppSelector(({WALLET}) => WALLET.keys[routeKey.id]) || routeKey;
  const biometricLockActive = useAppSelector(
    ({APP}) => APP.biometricLockActive,
  );
  const pinLockActive = useAppSelector(({APP}) => APP.pinLockActive);
  const hasAppLock = biometricLockActive || pinLockActive;
  const [identityVerified, setIdentityVerified] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const pendingBackup = useRef<symbol | undefined>(undefined);
  const creatingKey = context !== 'backupExistingTSSKey';
  const cloudName = Platform.OS === 'ios' ? 'iCloud' : 'Google Drive';
  const cloudBackedUp = !!key.cloudBackupTimestamp;
  const fileBackedUp = !!key.backupComplete && !key.cloudBackupTimestamp;

  const navigateToKeyOverview = () => {
    const baseRoutes = [
      {
        name: RootStacks.TABS,
        params: {screen: TabsScreens.HOME},
      },
    ];

    const AccountDetailsRoute = {
      name: WalletScreens.ACCOUNT_DETAILS,
      params: {
        keyId: key.id,
        selectedAccountAddress: key.wallets[0]?.receiveAddress,
      },
    };

    const walletDetailsRoute = {
      name: WalletScreens.WALLET_DETAILS,
      params: {
        walletId: key.wallets[0].id,
      },
    };

    const routes = !key.backupComplete
      ? [...baseRoutes]
      : IsVMChain(key.wallets[0].chain)
      ? [...baseRoutes, AccountDetailsRoute]
      : [...baseRoutes, walletDetailsRoute];

    navigation.dispatch(
      CommonActions.reset({
        index: routes.length - 1,
        routes,
      }),
    );
  };

  useEffect(() => {
    const cancelPendingBackup = () => {
      pendingBackup.current = undefined;
    };
    const unsubscribe = navigation.addListener('blur', cancelPendingBackup);
    return () => {
      unsubscribe();
      cancelPendingBackup();
    };
  }, [navigation]);

  const startBackup = async (open: (decryptPassword?: string) => void) => {
    if (pendingBackup.current || !navigation.isFocused()) {
      return;
    }
    const operation = Symbol();
    pendingBackup.current = operation;
    const isCurrentBackup = () =>
      pendingBackup.current === operation && navigation.isFocused();
    haptic('impactLight');
    try {
      if (!identityVerified) {
        try {
          await dispatch(verifyIdentity());
        } catch {
          dispatch(Analytics.track('Failed Backup Authentication', {context}));
          return;
        }
        dispatch(Analytics.track('Passed Backup Authentication', {context}));
        setIdentityVerified(true);
      }
      if (!isCurrentBackup()) {
        return;
      }
      if (!checkPrivateKeyEncrypted(key)) {
        open();
        return;
      }
      try {
        const decryptPassword = await dispatch(
          getDecryptPassword(key, () => {
            if (pendingBackup.current === operation) {
              pendingBackup.current = undefined;
            }
          }),
        );
        if (isCurrentBackup()) {
          open(decryptPassword);
        }
      } catch (err: any) {
        if (err.message === 'invalid password') {
          dispatch(showBottomNotificationModal(WrongPasswordError()));
        }
      }
    } finally {
      if (pendingBackup.current === operation) {
        pendingBackup.current = undefined;
      }
    }
  };

  const openCloudBackup = (mode: CloudBackupPasswordMode) =>
    startBackup(decryptPassword =>
      navigation.navigate('CloudBackupPassword', {
        keyId: key.id,
        mode,
        context,
        decryptPassword,
      }),
    );

  const openFileBackup = (withoutPrivateKey?: boolean) =>
    startBackup(decryptPassword =>
      navigation.navigate(WalletScreens.EXPORT_TSS_WALLET, {
        keyId: key.id,
        decryptPassword,
        withoutPrivateKey,
      }),
    );

  const headerTitle = useMemo(() => {
    return () => <HeaderTitle>{t('Back Up Keyshare')}</HeaderTitle>;
  }, [t]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle,
      gestureEnabled: !creatingKey,
      headerLeft: creatingKey ? () => null : undefined,
      headerRight: () =>
        creatingKey && !key.backupComplete ? (
          <HeaderRightContainer>
            <Button
              testID="skip-button"
              accessibilityLabel={t('Skip backup')}
              buttonType={'pill'}
              onPress={async () => {
                haptic('impactLight');
                dispatch(
                  showBottomNotificationModal({
                    type: 'warning',
                    title: t('Are you sure?'),
                    message: t(
                      'Without your keyshare backup, you may lose access to your funds if you lose this device.',
                    ),
                    enableBackdropDismiss: true,
                    actions: [
                      {
                        text: t('BACKUP KEYSHARE'),
                        action: () => {},
                        primary: true,
                      },
                      {
                        text: t('LATER'),
                        action: navigateToKeyOverview,
                      },
                    ],
                  }),
                );
              }}>
              {t('Skip')}
            </Button>
          </HeaderRightContainer>
        ) : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, headerTitle, t, creatingKey, key.backupComplete, dispatch]);

  useAndroidBackHandler(() => creatingKey);

  if (!hasAppLock) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <BaseText>
          {t('Set up an extra layer of security to keep your wallet secure.')}
        </BaseText>
        <Button
          onPress={() =>
            dispatch(
              showPinModal({
                type: 'set',
                onClose: checked => {
                  if (checked) {
                    setIdentityVerified(true);
                  }
                },
              }),
            )
          }>
          {t('Set a PIN')}
        </Button>
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={ALL_EDGES}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        testID="backup-shared-key-container">
        <BaseText style={[styles.paragraph, {color: colors.textDescription}]}>
          {t(
            'If you lose this phone, you’ll need your keyshare backup to get back into {{keyName}}. BitPay can’t recover it for you.',
            {keyName: key.keyName},
          )}
        </BaseText>
        <BaseText accessibilityRole="header" style={styles.sectionTitle}>
          {t('Back Up Methods')}
        </BaseText>
        <BackupMethodCard
          testID="cloud-backup-button"
          icon={<CloudGlyph color={colors.iconButtonGlyph} />}
          title={t('{{cloudName}} Backup', {cloudName})}
          tag={cloudBackedUp ? t('Completed') : t('Recommended')}
          tagTone={cloudBackedUp ? 'on' : 'rec'}
          description={
            cloudBackedUp
              ? t('Last backed up {{date}}.', {
                  date: moment(key.cloudBackupTimestamp).format('ll'),
                })
              : t(
                  'Saves an encrypted copy to {{cloudName}}, locked with a password you create.',
                  {cloudName},
                )
          }
          action={
            cloudBackedUp ? (
              <>
                <BannerLink onPress={() => openCloudBackup('again')}>
                  {t('Back Up Again')}
                </BannerLink>
                <BannerLink onPress={() => openCloudBackup('change')}>
                  {t('Change Backup Password')}
                </BannerLink>
              </>
            ) : null
          }
          onPress={cloudBackedUp ? undefined : () => openCloudBackup('create')}
        />
        <BackupMethodCard
          testID="file-backup-button"
          icon={<FileGlyph color={colors.iconButtonGlyph} />}
          title={t('Backup File')}
          tag={fileBackedUp ? t('Completed') : null}
          tagTone="on"
          description={t(
            'Save an encrypted file with your keyshare and keep it somewhere safe.',
          )}
          action={
            fileBackedUp ? (
              <BannerLink onPress={() => openFileBackup()}>
                {t('Save Again')}
              </BannerLink>
            ) : null
          }
          onPress={fileBackedUp ? undefined : () => openFileBackup()}
        />
        <AdvancedMethods
          title={t('Advanced Methods')}
          open={advancedOpen}
          onToggle={() => setAdvancedOpen(open => !open)}
          items={[
            {
              label: t('Save File Without Private Key'),
              onPress: () => openFileBackup(true),
            },
          ]}
        />
        <View style={styles.banner}>
          <Banner
            type={'info'}
            title={t("Don't lose access")}
            description={t(
              "Your shared wallet uses an M-of-N setup. If the required number of co-signers are lost or unavailable, you will not be able to sign transactions or recover assets. Back up your wallet securely. BitPay can't recover your wallet or access your private keys.",
            )}
          />
        </View>
      </ScrollView>

      {creatingKey && key.backupComplete ? (
        <View style={styles.footer}>
          <Button
            buttonStyle={'primary'}
            onPress={() => setShowSuccessModal(true)}>
            {t('Continue')}
          </Button>
        </View>
      ) : null}

      <Modal
        visible={showSuccessModal}
        animationType="slide"
        presentationStyle="fullScreen">
        <SafeAreaView
          style={[styles.modalContainer, {backgroundColor: colors.screenBg}]}>
          <View style={styles.modalHeader}>
            <BaseText style={[styles.modalTitle, {color: colors.textPrimary}]}>
              {t('Wallet Created')}
            </BaseText>
          </View>
          <View style={styles.modalContent}>
            <View style={styles.successImage}>
              <WalletCreatedSvg width={300} height={300} />
            </View>
            <H3 style={styles.successTitle}>{t('Success!')}</H3>
            <Paragraph
              style={[styles.successDescription, {color: colors.textSubtle}]}>
              {t(
                'Your shared wallet has successfully been created. Go check it out!',
              )}
            </Paragraph>
          </View>
          <View style={styles.modalFooter}>
            <Button
              buttonStyle={'primary'}
              onPress={() => {
                setShowSuccessModal(false);
                navigateToKeyOverview();
              }}
              touchableLibrary={'react-native'}>
              {t('View Shared Wallet')}
            </Button>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

export default BackupSharedKeyScreen;
