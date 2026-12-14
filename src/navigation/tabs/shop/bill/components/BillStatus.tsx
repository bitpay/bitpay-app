import React from 'react';
import {t} from 'i18next';
import moment from 'moment';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../../../../../contexts';
import {Paragraph} from '../../../../../components/styled/Text';
import {
  Action,
  Caution,
  Caution25,
  Slate30,
  SlateDark,
  LightBlack,
  LinkBlue,
  LightBlue,
  Success25,
  SuccessDark,
  Warning25,
  Amber700,
  White,
} from '../../../../../styles/colors';
import {
  BillPayAccount,
  BillPayment,
} from '../../../../../store/shop/shop.models';

export type BillStatusString =
  | 'dueSoon'
  | 'dueLater'
  | 'complete'
  | 'processing';
interface BillStatusProps {
  account: BillPayAccount;
  payment?: BillPayment;
}
interface BillStatusStyleProps {
  status: BillStatusString;
  darkTheme?: any;
}

const statusFields = {
  dueNow: {
    backgroundColor: Caution25,
    color: Caution,
    text: () => t('Due in 1 day'),
  },
  dueSoon: {
    backgroundColor: Warning25,
    // 700 step on the warning tint (5.7:1); the previous brown would be 4.4:1.
    color: Amber700,
    text: () => t('Due in 1 day'),
  },
  dueLater: {
    backgroundColor: White,
    color: SlateDark,
    text: () => t('Due in 15 days'),
    darkTheme: {
      color: Slate30,
      backgroundColor: 'transparent',
    },
  },
  failed: {
    backgroundColor: Caution25,
    color: Caution,
    text: () => t('Failed'),
  },
  canceled: {
    backgroundColor: Caution25,
    color: Caution,
    text: () => t('Canceled'),
  },
  reversed: {
    backgroundColor: Caution25,
    color: Caution,
    text: () => t('Failed'),
  },
  reversalRequired: {
    backgroundColor: Caution25,
    color: Caution,
    text: () => t('Failed'),
  },
  reversalProcessing: {
    backgroundColor: Caution25,
    color: Caution,
    text: () => t('Failed'),
  },
  complete: {
    backgroundColor: Success25,
    color: SuccessDark,
    text: () => t('Completed'),
    darkTheme: {
      backgroundColor: '#076A46',
      color: '#4FEFC4',
    },
  },
  sent: {
    backgroundColor: Success25,
    color: SuccessDark,
    text: () => t('Sent'),
    darkTheme: {
      backgroundColor: '#076A46',
      color: '#4FEFC4',
    },
  },
  refunded: {
    backgroundColor: LightBlue,
    color: Action,
    text: () => t('Refunded'),
    darkTheme: {
      backgroundColor: '#071A6A',
      color: LinkBlue,
    },
  },
  refundCreated: {
    backgroundColor: LightBlue,
    color: Action,
    text: () => t('Refunding'),
    darkTheme: {
      backgroundColor: '#071A6A',
      color: LinkBlue,
    },
  },
  processing: {
    backgroundColor: LightBlue,
    color: Action,
    text: () => t('Processing'),
    darkTheme: {
      backgroundColor: '#071A6A',
      color: LinkBlue,
    },
  },
  pending: {
    backgroundColor: LightBlue,
    color: Action,
    text: () => t('Processing'),
    darkTheme: {
      backgroundColor: '#071A6A',
      color: LinkBlue,
    },
  },
  connecting: {
    backgroundColor: LightBlue,
    color: Action,
    text: () => t('Connecting'),
    darkTheme: {
      backgroundColor: '#071A6A',
      color: LinkBlue,
    },
  },
  default: {
    backgroundColor: LightBlue,
    color: Action,
    darkTheme: {
      backgroundColor: '#071A6A',
      color: LinkBlue,
    },
  },
};

const getStatusStyle = (status: string, style: string, isDark: boolean) => {
  const statusObj = statusFields[status] || statusFields.default;
  return isDark && statusObj.darkTheme
    ? statusObj.darkTheme[style]
    : statusObj[style];
};

const styles = StyleSheet.create({
  statusContainer: {
    borderRadius: 6,
    paddingHorizontal: 10,
  },
  statusText: {
    fontSize: 14,
    textTransform: 'capitalize',
  },
});

const StatusContainer = ({
  status,
  style,
  ...rest
}: BillStatusStyleProps & React.ComponentProps<typeof View>) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.statusContainer,
        {
          backgroundColor: getStatusStyle(
            status,
            'backgroundColor',
            theme.dark,
          ),
        },
        status === 'dueLater'
          ? {
              borderWidth: 1,
              borderColor: theme.dark ? LightBlack : Slate30,
            }
          : null,
        style,
      ]}
      {...rest}
    />
  );
};

const StatusText = ({
  status,
  style,
  ...rest
}: BillStatusStyleProps & React.ComponentProps<typeof Paragraph>) => {
  const theme = useTheme();
  return (
    <Paragraph
      style={[
        styles.statusText,
        {color: getStatusStyle(status, 'color', theme.dark)},
        style,
      ]}
      {...rest}
    />
  );
};

const getBillStatus = (account: BillPayAccount) => {
  if (account.paymentStatus === 'activating') {
    return {status: 'connecting', statusText: t('Connecting')};
  }
  const nextPaymentDueDate = account[account.type].paddedNextPaymentDueDate;
  if (!nextPaymentDueDate) {
    return {status: 'dueLater', statusText: t('No payment due')};
  }
  const now = new Date();
  const dueDate = moment(nextPaymentDueDate).utc().toDate();
  const fourDaysFromNow = moment(now).add(5, 'days').toDate();
  const fourteenDaysFromNow = moment(now).add(14, 'days').toDate();
  const dueDateString = moment(dueDate).utc().format('MM/DD/YY');
  const dueStatusString = t('Due {{date}}', {date: dueDateString});
  if (fourDaysFromNow > dueDate) {
    return {status: 'dueNow', statusText: dueStatusString};
  }
  if (fourteenDaysFromNow > dueDate) {
    return {status: 'dueSoon', statusText: dueStatusString};
  }
  return {status: 'dueLater', statusText: dueStatusString};
};

export default ({account, payment}: BillStatusProps) => {
  const paymentStatusStyle =
    payment && statusFields[payment.status]
      ? payment.status || 'processing'
      : 'processing';
  const paymentStatusText =
    statusFields[payment && payment.status]?.text?.() ||
    payment?.status ||
    t('Processing');
  const statusStyle = payment
    ? paymentStatusStyle
    : getBillStatus(account).status;
  const statusText = payment
    ? paymentStatusText
    : getBillStatus(account).statusText;
  return (
    <StatusContainer status={statusStyle as BillStatusString}>
      <StatusText status={statusStyle as BillStatusString}>
        {statusText}
      </StatusText>
    </StatusContainer>
  );
};
