import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useNavigation, useRoute} from '@react-navigation/native';
import {RouteProp} from '@react-navigation/core';
import {useHeaderHeight} from '@react-navigation/elements';
import {useTranslation} from 'react-i18next';
import {ShareOptions} from 'react-native-share';
import RNFS from 'react-native-fs';
import {BaseText, HeaderTitle} from '../../../../components/styled/Text';
import BoxInput from '../../../../components/form/BoxInput';
import Button, {ButtonState} from '../../../../components/button/Button';
import {
  PasswordStrength,
  getPasswordStrength,
} from '../../../../components/backup/PasswordStrength';
import {useBackupColors} from '../../../../components/backup/colors';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import {
  isAndroidStoragePermissionGranted,
  sleep,
} from '../../../../utils/helper-methods';
import {shareFile} from '../../../../utils/share';
import {APP_NAME_UPPERCASE} from '../../../../constants/config';
import {logManager} from '../../../../managers/LogManager';
import {WalletActions} from '../../../../store/wallet';
import {encryptKeyshareBackup} from '../../../../store/wallet/effects/cloud-backup/cloud-backup';
import {WalletGroupParamList} from '../../WalletGroup';

export type ExportTSSWalletParamList = {
  keyId: string;
  decryptPassword?: string;
  withoutPrivateKey?: boolean;
};

const styles = StyleSheet.create({
  container: {flex: 1},
  content: {gap: 18, paddingTop: 10, paddingHorizontal: 12, paddingBottom: 20},
  paragraph: {fontSize: 16, lineHeight: 25},
  footer: {paddingHorizontal: 12, paddingTop: 12},
});

const ExportTSSWallet = () => {
  const {t} = useTranslation();
  const {
    params: {keyId, decryptPassword, withoutPrivateKey},
  } = useRoute<RouteProp<WalletGroupParamList, 'ExportTSSWallet'>>();
  const dispatch = useAppDispatch();
  const navigation = useNavigation();
  const colors = useBackupColors();
  const headerHeight = useHeaderHeight();
  const key = useAppSelector(({WALLET}) => WALLET.keys[keyId]);
  const confirmPasswordRef = useRef<TextInput>(null);
  const sharingRef = useRef(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string>();
  const [confirmError, setConfirmError] = useState<string>();
  const [shareButtonState, setShareButtonState] = useState<ButtonState>();

  const headerTitle = useMemo(() => {
    return () => <HeaderTitle>{t('Create Backup Password')}</HeaderTitle>;
  }, [t]);

  useLayoutEffect(() => {
    navigation.setOptions({headerTitle});
  }, [navigation, headerTitle]);

  const finishBackup = async () => {
    setShareButtonState('success');
    await sleep(500);
    setShareButtonState(undefined);
    if (!withoutPrivateKey) {
      dispatch(WalletActions.setBackupComplete(keyId));
    }
    if (navigation.isFocused()) {
      navigation.goBack();
    }
  };

  const shareKeyshareFile = async () => {
    if (sharingRef.current) {
      return;
    }
    sharingRef.current = true;
    let filePath: string | undefined;
    try {
      setShareButtonState('loading');
      await sleep(500);

      if (Platform.OS === 'android' && Platform.Version < 30) {
        await isAndroidStoragePermissionGranted(dispatch);
      }

      const encryptedKeyshare = encryptKeyshareBackup(key, password, {
        decryptPassword,
        withoutPrivateKey,
      });

      const walletName = key?.wallets?.[0]?.walletName || 'SharedWallet';
      const displayName = withoutPrivateKey
        ? `${walletName} ${t('(No Private Key)')}`
        : walletName;
      const filename = `${APP_NAME_UPPERCASE}-Keyshare-${displayName}.txt`;

      const rootPath = RNFS.TemporaryDirectoryPath;

      filePath = `${rootPath}/${filename.replace(/[/:#?%]/g, '_')}`;

      const txt = t(
        'Here is the encrypted keyshare backup for wallet: {{name}}\n\n{{keyshare}}\n\nTo import this backup, copy all text between {...}, including the symbols {}',
        {name: displayName, keyshare: encryptedKeyshare},
      );

      await RNFS.writeFile(filePath, txt, 'utf8');

      const opts: ShareOptions = {
        title: filename,
        url: Platform.OS === 'android' ? `file://${filePath}` : filePath,
        subject: `${walletName} Keyshare Backup`,
        type: 'text/plain',
      };

      await dispatch(shareFile(opts));

      RNFS.unlink(filePath).catch(() => {});

      await finishBackup();
    } catch (err: any) {
      logManager.debug(`[shareKeyshareFile]: ${err.message}`);
      if (filePath) {
        RNFS.unlink(filePath).catch(() => {});
      }
      // On Android, react-native-share throws "User did not share" even when the user picks an
      // email app — Treat it as success on Android since the file was already handed off to the target app
      if (
        err &&
        err.message === 'User did not share' &&
        Platform.OS === 'android'
      ) {
        await finishBackup();
      } else if (err && err.message === 'User did not share') {
        setShareButtonState(undefined);
      } else {
        setShareButtonState('failed');
        await sleep(500);
        setShareButtonState(undefined);
      }
    } finally {
      sharingRef.current = false;
    }
  };

  const onSubmit = () => {
    if (!password) {
      setPasswordError(t('Required'));
      return;
    }
    if (getPasswordStrength(password).level !== 3) {
      setPasswordError(t('Choose a stronger password'));
      return;
    }
    if (password !== confirmPassword) {
      setConfirmError(t('Passwords don’t match'));
      return;
    }
    shareKeyshareFile();
  };

  return (
    <SafeAreaView edges={['bottom']} style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={headerHeight}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          <BaseText style={[styles.paragraph, {color: colors.textDescription}]}>
            {t('Create a password to encrypt your keyshare backup file.')}
          </BaseText>
          <BoxInput
            testID="keyshare-file-password-input"
            label={t('BACKUP PASSWORD')}
            type={'password'}
            value={password}
            onChangeText={(text: string) => {
              setPassword(text);
              setPasswordError(undefined);
            }}
            error={passwordError}
            returnKeyType={'next'}
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
            blurOnSubmit={false}
          />
          {password ? <PasswordStrength value={password} /> : null}
          <BoxInput
            testID="keyshare-file-confirm-password-input"
            ref={confirmPasswordRef}
            label={t('CONFIRM BACKUP PASSWORD')}
            type={'password'}
            value={confirmPassword}
            onChangeText={(text: string) => {
              setConfirmPassword(text);
              setConfirmError(undefined);
            }}
            error={confirmError}
            onSubmitEditing={onSubmit}
          />
        </ScrollView>
        <View style={styles.footer}>
          <Button
            testID="save-keyshare-file-button"
            state={shareButtonState}
            onPress={onSubmit}>
            {t('Save Backup File')}
          </Button>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default ExportTSSWallet;
