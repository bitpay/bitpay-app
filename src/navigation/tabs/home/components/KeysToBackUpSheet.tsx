import React, {useMemo} from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTranslation} from 'react-i18next';
import SheetModal from '../../../../components/modal/base/sheet/SheetModal';
import Button from '../../../../components/button/Button';
import {
  Hr,
  Setting,
  SettingTitle,
} from '../../../../components/styled/Containers';
import {BaseText} from '../../../../components/styled/Text';
import {LightBlack, White} from '../../../../styles/colors';
import {useTheme} from '../../../../contexts';
import {Key} from '../../../../store/wallet/wallet.models';
import {filterTestnetWallets} from '../../../../store/wallet/utils/testnet';
import {
  getCloudBackupKeys,
  openKeyBackup,
} from '../../../../store/app/app.effects';
import {useAppSelector} from '../../../../utils/hooks';

const styles = StyleSheet.create({
  container: {
    borderTopLeftRadius: 17,
    borderTopRightRadius: 17,
    flexGrow: 0,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 14,
  },
  row: {paddingLeft: 0, paddingRight: 0},
  walletCount: {flexShrink: 0},
});

export const KeysToBackUpSheet = ({
  title,
  isVisible,
  keys,
  onClose,
  onSelectKey,
}: {
  title?: string;
  isVisible: boolean;
  keys: Key[];
  onClose: () => void;
  onSelectKey: (key: Key) => void;
}) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const {height} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const backgroundColor = theme.dark ? LightBlack : White;
  return (
    <SheetModal
      modalLibrary={'bottom-sheet'}
      isVisible={isVisible}
      onBackdropPress={onClose}
      backgroundColor={backgroundColor}>
      <ScrollView
        style={[
          styles.container,
          {
            backgroundColor,
            maxHeight: height - insets.top - insets.bottom - 20,
          },
        ]}
        contentContainerStyle={{
          paddingHorizontal: 30,
          paddingTop: 30,
          paddingBottom: Math.max(30, insets.bottom),
        }}>
        <BaseText style={styles.title}>
          {title ?? t('Choose a Key to Back Up')}
        </BaseText>
        {keys.map((key, i) => {
          const select = () => {
            onClose();
            onSelectKey(key);
          };
          return (
            <React.Fragment key={key.id}>
              <Setting
                testID={`key-to-back-up-${key.id}`}
                style={styles.row}
                onPress={select}>
                <SettingTitle>{key.keyName}</SettingTitle>
                <Button
                  buttonType={'pill'}
                  style={styles.walletCount}
                  onPress={select}>
                  {key.cloudBackupTimestamp
                    ? t('Completed')
                    : t('{{count}} wallet', {
                        count: filterTestnetWallets(key.wallets).length,
                      })}
                </Button>
              </Setting>
              {i < keys.length - 1 ? <Hr /> : null}
            </React.Fragment>
          );
        })}
      </ScrollView>
    </SheetModal>
  );
};

export const CloudBackupKeysSheet = ({
  isVisible,
  onClose,
}: {
  isVisible: boolean;
  onClose: () => void;
}) => {
  const {t} = useTranslation();
  const keys = useAppSelector(({WALLET}) => WALLET.keys);
  const cloudBackupKeys = useMemo(() => getCloudBackupKeys(keys), [keys]);
  return (
    <KeysToBackUpSheet
      title={t('{{cloudName}} Backup', {
        cloudName: Platform.OS === 'ios' ? 'iCloud' : 'Google Drive',
      })}
      isVisible={isVisible}
      keys={cloudBackupKeys}
      onClose={onClose}
      onSelectKey={openKeyBackup}
    />
  );
};
