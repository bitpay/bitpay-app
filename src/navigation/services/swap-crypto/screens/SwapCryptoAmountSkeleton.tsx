import React from 'react';
import {useTheme} from '../../../../contexts';
import {LightBlack} from '../../../../styles/colors';
import SkeletonPlaceholder from 'react-native-skeleton-placeholder';

// Stands in for the receive amount while it loads, the same way the rest of
// the card shows skeletons
const SwapCryptoAmountSkeleton = () => {
  const theme = useTheme();

  return (
    <SkeletonPlaceholder
      backgroundColor={theme.dark ? LightBlack : '#E1E9EE'}
      highlightColor={theme.dark ? '#333333' : '#F2F8FC'}>
      <SkeletonPlaceholder.Item width={140} height={28} borderRadius={6} />
    </SkeletonPlaceholder>
  );
};

export default SwapCryptoAmountSkeleton;
