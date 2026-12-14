import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../../../contexts';
import {SheetContainer} from '../../../components/styled/Containers';
import SheetModal from '../../../components/modal/base/sheet/SheetModal';
import CautionSvg from '../../../../assets/img/error.svg';
import {H4, Link, Paragraph} from '../../../components/styled/Text';
import haptic from '../../../components/haptic-feedback/haptic';
import {TouchableOpacity} from '@components/base/TouchableOpacity';
import {useTranslation} from 'react-i18next';

interface ConfirmationModalProps {
  description: string;
  onPressOk: () => void;
  isVisible: boolean;
  onPressCancel: () => void;
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    marginLeft: 10,
  },
  deleteModalParagraph: {
    marginTop: 15,
    marginBottom: 20,
  },
  actionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 20,
  },
});

const DeleteConfirmationModal = ({
  description,
  onPressOk,
  isVisible,
  onPressCancel,
}: ConfirmationModalProps) => {
  const {t} = useTranslation();
  const {colors} = useTheme();
  return (
    <SheetModal
      modalLibrary={'bottom-sheet'}
      isVisible={isVisible}
      onBackdropPress={onPressCancel}>
      <SheetContainer>
        <View style={styles.header}>
          <CautionSvg color={colors.iconDanger} />
          <H4 style={styles.title}>{t('Warning!')}</H4>
        </View>

        <Paragraph
          style={[styles.deleteModalParagraph, {color: colors.textSecondary}]}>
          {description}
        </Paragraph>

        <View
          style={[
            styles.actionsContainer,
            {borderTopColor: colors.borderDefault},
          ]}>
          <TouchableOpacity
            onPress={() => {
              haptic('impactLight');
              onPressOk();
            }}>
            <Link style={{color: colors.textDanger}}>{t('DELETE')}</Link>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              haptic('impactLight');
              onPressCancel();
            }}>
            <Link style={{color: colors.textSecondary}}>{t('NEVERMIND')}</Link>
          </TouchableOpacity>
        </View>
      </SheetContainer>
    </SheetModal>
  );
};

export default DeleteConfirmationModal;
