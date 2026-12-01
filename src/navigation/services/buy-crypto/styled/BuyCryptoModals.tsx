import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {BaseText} from '../../../../components/styled/Text';

const styles = StyleSheet.create({
  modalHeader: {
    marginVertical: 10,
    marginHorizontal: 0,
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  modalHeaderText: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  modalHeaderRight: {
    position: 'absolute',
    right: 0,
  },
});

export const ModalHeader = React.forwardRef<
  View,
  React.ComponentProps<typeof View>
>(({style, ...rest}, ref) => (
  <View ref={ref} style={[styles.modalHeader, style]} {...rest} />
));
ModalHeader.displayName = 'ModalHeader';

export const ModalHeaderText = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => (
  <BaseText ref={ref} style={[styles.modalHeaderText, style]} {...rest} />
));
ModalHeaderText.displayName = 'ModalHeaderText';

export const ModalHeaderRight = React.forwardRef<
  Text,
  React.ComponentProps<typeof BaseText>
>(({style, ...rest}, ref) => (
  <BaseText ref={ref} style={[styles.modalHeaderRight, style]} {...rest} />
));
ModalHeaderRight.displayName = 'ModalHeaderRight';
