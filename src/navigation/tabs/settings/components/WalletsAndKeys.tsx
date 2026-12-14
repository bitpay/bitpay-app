import {NavigationProp, useNavigation} from '@react-navigation/native';
import React from 'react';
import {useTranslation} from 'react-i18next';
import {StyleSheet, View} from 'react-native';
import Button from '../../../../components/button/Button';
import {
  ActiveOpacity,
  Hr,
  Setting,
  SettingTitle,
} from '../../../../components/styled/Containers';
import {Link} from '../../../../components/styled/Text';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {StatusTag} from '../../../../components/backup/BackupCards';
import {showBottomNotificationModal} from '../../../../store/app/app.actions';
import {Key} from '../../../../store/wallet/wallet.models';
import {useAppDispatch, useAppSelector} from '../../../../utils/hooks';
import {keyBackupRequired} from '../../home/components/Crypto';
import {isTSSKey} from '../../../../store/wallet/effects/tss-send/tss-send';
import {SettingsComponent} from '../SettingsRoot';
import {resolveKeySettingsAccountList} from '../../../wallet/screens/keySettingsAccountListCache';
import {
  filterTestnetWallets,
  isKeyVisibleForTestnetMode,
} from '../../../../store/wallet/utils/testnet';

const styles = StyleSheet.create({
  createOrImportLink: {
    fontWeight: '500',
    fontSize: 18,
  },
  keyStatusButton: {
    flexShrink: 0,
  },
});

const CreateOrImportLink = ({
  style,
  ...rest
}: React.ComponentProps<typeof Link>) => (
  <Link style={[styles.createOrImportLink, style]} {...rest} />
);

const KeyStatusButton = ({
  style,
  ...rest
}: React.ComponentProps<typeof Button>) => (
  <Button style={[styles.keyStatusButton, style]} {...rest} />
);

const WalletsAndKeys = () => {
  const {t} = useTranslation();
  const navigation = useNavigation<NavigationProp<any>>();
  const dispatch = useAppDispatch();
  const keys = useAppSelector(({WALLET}) => WALLET.keys) as Record<string, Key>;
  const defaultAltCurrencyIsoCode = useAppSelector(
    ({APP}) => APP.defaultAltCurrency.isoCode,
  );
  const keyList: Key[] = Object.values(keys).filter(key =>
    isKeyVisibleForTestnetMode(key),
  );

  const warmKeySettingsAccountList = (key: Key) => {
    resolveKeySettingsAccountList({
      key,
      defaultAltCurrencyIsoCode,
      dispatch,
    });
  };

  const onPressKey = (key: Key) => {
    warmKeySettingsAccountList(key);
    navigation.navigate('KeySettings', {keyId: key.id});
  };

  const onPressBackup = (key: Key) => {
    if (isTSSKey(key)) {
      dispatch(
        showBottomNotificationModal(
          keyBackupRequired(key, navigation, dispatch, 'settings'),
        ),
      );
      return;
    }
    navigation.navigate('BackupOnboarding', {
      keyId: key.id,
      context: 'settings',
    });
  };

  return (
    <SettingsComponent>
      {keyList.length
        ? keyList.map(key => (
            <View key={key.id}>
              <Setting
                onPressIn={() => warmKeySettingsAccountList(key)}
                onPress={() => onPressKey(key)}>
                <SettingTitle>{key.keyName}</SettingTitle>
                {key.backupComplete || key.wallets[0]?.pendingTssSession ? (
                  <KeyStatusButton
                    buttonType={'pill'}
                    onPressIn={() => warmKeySettingsAccountList(key)}
                    onPress={() => onPressKey(key)}>
                    {t('{{count}} wallet', {
                      count: filterTestnetWallets(key.wallets).length,
                    })}
                  </KeyStatusButton>
                ) : (
                  // Same "Backup Required" tag as Home and Key Settings; tapping
                  // it starts the backup. hitSlop grows the 22pt tag to 44pt.
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={t('Backup Required')}
                    activeOpacity={ActiveOpacity}
                    hitSlop={{top: 11, bottom: 11, left: 8, right: 8}}
                    style={styles.keyStatusButton}
                    onPress={() => onPressBackup(key)}>
                    <StatusTag tone="warning">{t('Backup Required')}</StatusTag>
                  </TouchableOpacity>
                )}
              </Setting>
              <Hr />
            </View>
          ))
        : null}
      <Setting
        style={{justifyContent: 'center'}}
        onPress={() => navigation.navigate('CreationOptions')}
        activeOpacity={ActiveOpacity}>
        <CreateOrImportLink>{t('Create or Import Key')}</CreateOrImportLink>
      </Setting>
    </SettingsComponent>
  );
};

export default WalletsAndKeys;
