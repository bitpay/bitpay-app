import React from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import {useTranslation} from 'react-i18next';
import {useTheme} from '../../../contexts';
import {BaseText} from '../../../components/styled/Text';
import {TouchableOpacity} from '../../../components/base/TouchableOpacity';
import PaymentMethodIcon from '../../../components/icons/payment-methods/payment-methods';
import {ModalHeaderText} from '../buy-crypto/styled/BuyCryptoModals';
import {TransakHeadlessSavedCard} from '../../../store/buy-crypto/buy-crypto.models';
import {PaymentMethodKey} from '../buy-crypto/constants/BuyCryptoConstants';
import {getTransakSavedCardLabel} from '../buy-crypto/utils/transak-utils';

interface TransakSelectCardModalProps {
  cards: TransakHeadlessSavedCard[];
  selectedCardId?: string;
  paymentMethodId: PaymentMethodKey;
  onSelectCard: (card: TransakHeadlessSavedCard) => void;
  onAddCard: () => void;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 0,
    paddingRight: 16,
    paddingBottom: 16,
    paddingLeft: 20,
  },
  header: {
    marginTop: 16,
    marginBottom: 12,
  },
  scrollView: {
    flex: 1,
  },
  cardRow: {
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 15,
  },
  cardTexts: {
    flex: 1,
  },
  cardLabel: {
    fontWeight: '500',
    fontSize: 16,
  },
  cardSubLabel: {
    fontSize: 13,
    marginTop: 4,
  },
  addCardRow: {
    paddingVertical: 20,
    paddingHorizontal: 10,
    marginBottom: 16,
    alignItems: 'center',
    borderTopWidth: 1,
  },
  addCardText: {
    fontWeight: '500',
  },
});

// Same layout as MoonpaySelectCardModal, for the cards Transak has saved for
// the customer. Plain content: the checkout shows it inside its own modal.
function TransakSelectCardModal({
  cards,
  selectedCardId,
  paymentMethodId,
  onSelectCard,
  onAddCard,
}: TransakSelectCardModalProps) {
  const {t} = useTranslation();
  const {colors} = useTheme();

  return (
    <View style={[styles.container, {backgroundColor: colors.bgSheet}]}>
      <ModalHeaderText style={styles.header}>
        {t('Transak linked cards')}
      </ModalHeaderText>
      <ScrollView style={styles.scrollView}>
        {cards.map(card => {
          const selected = card.paymentIdentifierId === selectedCardId;
          return (
            <TouchableOpacity
              key={card.paymentIdentifierId}
              style={[
                styles.cardRow,
                {
                  borderColor: selected
                    ? colors.borderSelected
                    : colors.borderDefault,
                  backgroundColor: selected
                    ? colors.bgHighlight
                    : 'transparent',
                },
              ]}
              onPress={() => onSelectCard(card)}>
              <View
                style={[
                  styles.cardIconCircle,
                  {backgroundColor: colors.bgSubtleOnSheet},
                ]}>
                <PaymentMethodIcon
                  paymentMethodId={paymentMethodId}
                  width={20}
                  height={20}
                  iconOnly={true}
                />
              </View>
              <View style={styles.cardTexts}>
                <BaseText
                  style={[styles.cardLabel, {color: colors.textPrimary}]}>
                  {getTransakSavedCardLabel(card)}
                </BaseText>
                {card.expiryMonth && card.expiryYear ? (
                  <BaseText
                    style={[
                      styles.cardSubLabel,
                      {color: colors.textSecondary},
                    ]}>
                    {t('Expires') +
                      ' ' +
                      String(card.expiryMonth).padStart(2, '0') +
                      '/' +
                      card.expiryYear}
                  </BaseText>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <TouchableOpacity
        style={[styles.addCardRow, {borderTopColor: colors.borderDefault}]}
        onPress={onAddCard}>
        <BaseText style={[styles.addCardText, {color: colors.textLink}]}>
          {t('Add a new card')}
        </BaseText>
      </TouchableOpacity>
    </View>
  );
}

export default TransakSelectCardModal;
