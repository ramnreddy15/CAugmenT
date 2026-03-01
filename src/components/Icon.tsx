import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';

type Props = {
  name:
    | 'bolt'
    | 'mic'
    | 'stop'
    | 'check'
    | 'chevron-right'
    | 'star'
    | 'star-outline'
    | 'camera'
    | 'wrench';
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
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M7.2 5.5l1.4-2h6.8l1.4 2h2.2A2.5 2.5 0 0121.5 8v10A2.5 2.5 0 0119 20.5H5A2.5 2.5 0 012.5 18V8A2.5 2.5 0 015 5.5h2.2z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          <Circle cx="12" cy="13" r="3.5" stroke={color} strokeWidth={1.8} />
        </Svg>
      );
    case 'wrench':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M14.2 5.2a4.2 4.2 0 005.2 5.2l-9.8 9.8a2 2 0 11-2.8-2.8l9.8-9.8z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M17.4 3.8l2.8 2.8"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </Svg>
      );
    default:
      return null;
  }
};
