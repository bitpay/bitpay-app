import React, {useCallback, useMemo} from 'react';
import {StyleSheet} from 'react-native';
import {
  CloseButtonContainer,
  WIDTH,
} from '../../../components/styled/Containers';
import PaymentCompleteSvg from '../../../../assets/img/wallet/payment-complete.svg';
import {BaseText} from '../../../components/styled/Text';
import haptic from '../../../components/haptic-feedback/haptic';
import {useTranslation} from 'react-i18next';
import {View, ViewStyle} from 'react-native';
import SheetModal from '../../../components/modal/base/sheet/SheetModal';
import useModalContentLifecycle from '../../../components/modal/base/useModalContentLifecycle';
import {
  usePaymentSentActions,
  usePaymentSentState,
  useTheme,
} from '../../../contexts';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: WIDTH,
  },
  paymentSentHero: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  paymentSentFooter: {
    borderTopWidth: 1,
    alignItems: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '500',
    marginTop: 15,
  },
  closeText: {
    fontWeight: '500',
    fontSize: 18,
    paddingBottom: 10,
  },
});

const centerViewStyle: ViewStyle = {
  flex: 1,
  justifyContent: 'center',
  alignItems: 'center',
};

const closeButtonStyle: ViewStyle = {
  paddingBottom: 20,
  marginTop: 25,
};

const PaymentSentContentComponent = ({
  onModalHide,
}: {
  onModalHide: () => void;
}) => {
  const {t} = useTranslation();
  const theme = useTheme();
  const {isVisible, title, onCloseModal} = usePaymentSentState();
  const {hidePaymentSent} = usePaymentSentActions();

  const handleClose = useCallback(() => {
    haptic('impactLight');
    hidePaymentSent();
    onCloseModal?.();
  }, [onCloseModal, hidePaymentSent]);

  const displayTitle = useMemo(() => title || t('Payment Sent'), [title, t]);

  const closeButtonText = useMemo(() => t('CLOSE'), [t]);

  return (
    <SheetModal
      modalLibrary={'modal'}
      isVisible={isVisible}
      onModalHide={onModalHide}
      onBackdropPress={handleClose}>
      {/* Success fill behind white text (Green700 in both modes, 5.7:1);
          white on the bright Success green was 2.0:1. */}
      <View
        style={[styles.container, {backgroundColor: theme.colors.bgSuccess}]}>
        <View style={centerViewStyle}>
          <View style={styles.paymentSentHero}>
            <PaymentCompleteSvg />
            <BaseText
              style={[styles.title, {color: theme.colors.textOnAction}]}>
              {displayTitle}
            </BaseText>
          </View>
        </View>
        <View
          style={[
            styles.paymentSentFooter,
            {borderTopColor: theme.colors.textOnAction},
          ]}>
          <CloseButtonContainer
            testID="payment-sent-close"
            accessibilityRole="button"
            style={closeButtonStyle}
            onPress={handleClose}>
            <BaseText
              style={[styles.closeText, {color: theme.colors.textOnAction}]}>
              {closeButtonText}
            </BaseText>
          </CloseButtonContainer>
        </View>
      </View>
    </SheetModal>
  );
};

const PaymentSentContent = React.memo(PaymentSentContentComponent);

const PaymentSent = React.memo(() => {
  const {isVisible} = usePaymentSentState();
  const {shouldRenderModal, handleModalHide} =
    useModalContentLifecycle(isVisible);

  return shouldRenderModal ? (
    <PaymentSentContent onModalHide={handleModalHide} />
  ) : null;
});

export default PaymentSent;
