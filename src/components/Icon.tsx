import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';

type Props = {
  name: 'bolt' | 'mic' | 'stop' | 'check' | 'chevron-right' | 'star' | 'star-outline' | 'camera' | 'refresh-cw';
  size?: number;
  color?: string;
};

export const Icon = ({ name, size = 24, color = '#FFFFFF' }: Props) => {
  switch (name) {
    case 'bolt':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M13 2L4.09 12.64a1 1 0 00.77 1.63H11v5.73a1 1 0 001.73.68l8.91-10.64a1 1 0 00-.77-1.63H13V2.27A1 1 0 0013 2z"
            fill={color}
          />
        </Svg>
      );
    case 'mic':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 1a3.5 3.5 0 00-3.5 3.5v7a3.5 3.5 0 007 0v-7A3.5 3.5 0 0012 1z"
            fill={color}
          />
          <Path
            d="M19 10v1.5a7 7 0 01-14 0V10"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
          />
          <Path d="M12 19v4M8 23h8" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
      );
    case 'stop':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M8 6a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2V8a2 2 0 00-2-2H8z"
            fill={color}
          />
        </Svg>
      );
    case 'check':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M5 13l4 4L19 7"
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'chevron-right':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M9 6l6 6-6 6"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'star':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z"
            fill={color}
          />
        </Svg>
      );
    case 'star-outline':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z"
            stroke={color}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'camera':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
          <Circle cx="12" cy="13" r="4" />
        </Svg>
      );
    case 'refresh-cw':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M23 4v6h-6" />
          <Path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </Svg>
      );
    default:
      return null;
  }
};
