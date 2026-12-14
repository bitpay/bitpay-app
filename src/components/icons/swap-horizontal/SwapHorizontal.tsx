import React from 'react';
import {Path, Svg} from 'react-native-svg';

interface SwapProps {
  color: string;
}

const SwapHorizontal: React.FC<SwapProps> = ({color}) => {
  return (
    <Svg width="16" height="14" viewBox="0 0 16 14" fill="none">
      <Path
        d="M3.5 0.5L0.5 3.5L3.5 6.5"
        stroke={color}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <Path
        d="M12.5 3.5H0.5"
        stroke={color}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <Path
        d="M12.5 7.5L15.5 10.5L12.5 13.5"
        stroke={color}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <Path
        d="M3.5 10.5H15.5"
        stroke={color}
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </Svg>
  );
};

export default SwapHorizontal;
