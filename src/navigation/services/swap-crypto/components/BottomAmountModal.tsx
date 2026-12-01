import React from 'react';
import {gestureHandlerRootHOC} from 'react-native-gesture-handler';
import {useTheme} from '../../../../contexts';
import BottomAmount, {BottomAmountProps, LimitsOpts} from './BottomAmount';
import {Platform, StyleSheet, ViewProps} from 'react-native';
import {
  ALL_EDGES,
  SafeAreaView,
} from '../../../../components/safe-area/SafeAreaView';
import SheetModal from '../../../../components/modal/base/sheet/SheetModal';
import {KEYPAD_BACKDROP_OPACITY} from '../../../../components/modal/base/backdrop';
import {BottomAmountPillsProps} from './BottomAmountPills';

const styles = StyleSheet.create({
  // No flex: 1 here. The sheet sizes itself to its content, and a flexible
  // root has no height of its own, so the sheet would measure as 0 tall.
  amountModalContainer: {
    marginBottom: Platform.OS === 'ios' ? 25 : 10,
    // Top edge of the keypad: with no dim behind it, this line separates it
    // from the swap form (same as Hr).
    borderTopWidth: 1,
  },
});

const StyledAmountModalContainer: React.FC<ViewProps> = ({style, ...rest}) => {
  const theme = useTheme();
  return (
    <SafeAreaView
      edges={ALL_EDGES}
      style={[
        styles.amountModalContainer,
        {
          backgroundColor: theme.colors.bgScreen,
          borderTopColor: theme.colors.borderDefault,
        },
        style,
      ]}
      {...rest}
    />
  );
};

type BottomAmountModalProps = BottomAmountProps & {
  isVisible: boolean;
  onBackdropPress: () => void;
  modalTitle?: string;
  limitsOpts?: LimitsOpts;
  onSendMaxPressed?: () => any;
  initialAmount?: number;
  /** Callback fired on each amount change with validity status */
  onAmountChange?: (
    amount: number,
    displayAmount: string,
    fromPill?: boolean,
    isValid?: boolean,
  ) => void;
  pillsOpts?: BottomAmountPillsProps;
};

const AmountModalContainerHOC = gestureHandlerRootHOC(
  (props: React.PropsWithChildren) => {
    return (
      <StyledAmountModalContainer>{props.children}</StyledAmountModalContainer>
    );
  },
  // gestureHandlerRootHOC defaults the root to flex: 1; size it to content.
  {flex: 0},
);

const BottomAmountModal: React.FC<BottomAmountModalProps> = props => {
  const theme = useTheme();
  const {
    onBackdropPress,
    onSendMaxPressed,
    isVisible,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructured only to keep modalTitle out of amountProps
    modalTitle: _modalTitle,
    limitsOpts,
    initialAmount,
    onAmountChange,
    pillsOpts,
    ...amountProps
  } = props;

  return (
    <SheetModal
      modalLibrary={'bottom-sheet'}
      isVisible={isVisible}
      // No dim: the amount you type shows on the swap form behind it.
      backdropOpacity={KEYPAD_BACKDROP_OPACITY}
      // Same color as its content (screen color), so no lighter band shows
      // around it now that default sheets use bgSheet.
      backgroundColor={theme.colors.bgScreen}
      onBackdropPress={onBackdropPress}>
      <AmountModalContainerHOC>
        <BottomAmount
          {...amountProps}
          limitsOpts={limitsOpts}
          onSendMaxPressed={onSendMaxPressed}
          initialAmount={initialAmount}
          onAmountChange={onAmountChange}
          pillsOpts={pillsOpts}
        />
      </AmountModalContainerHOC>
    </SheetModal>
  );
};

export default BottomAmountModal;
