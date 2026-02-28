import { ColorSchemeName } from 'react-native';

type ThemeColors = {
  bg: string;
  bgRaised: string;
  card: string;
  text: string;
  textSoft: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  red: string;
  redSoft: string;
  green: string;
  greenSoft: string;
  separator: string;
  glass: string;
  glassHeavy: string;
};

export type AppTheme = {
  dark: boolean;
  colors: ThemeColors;
};

const dark: ThemeColors = {
  bg: '#000000',
  bgRaised: '#0E0E0E',
  card: '#161618',
  text: '#F5F5F7',
  textSoft: '#8E8E93',
  textMuted: '#48484A',
  accent: '#FFB300',
  accentSoft: 'rgba(255,179,0,0.10)',
  red: '#FF453A',
  redSoft: 'rgba(255,69,58,0.10)',
  green: '#30D158',
  greenSoft: 'rgba(48,209,88,0.10)',
  separator: 'rgba(255,255,255,0.06)',
  glass: 'rgba(0,0,0,0.50)',
  glassHeavy: 'rgba(0,0,0,0.76)',
};

const light: ThemeColors = {
  bg: '#F2F2F7',
  bgRaised: '#FFFFFF',
  card: '#FFFFFF',
  text: '#000000',
  textSoft: '#6C6C70',
  textMuted: '#C7C7CC',
  accent: '#C99400',
  accentSoft: 'rgba(201,148,0,0.08)',
  red: '#FF3B30',
  redSoft: 'rgba(255,59,48,0.08)',
  green: '#34C759',
  greenSoft: 'rgba(52,199,89,0.08)',
  separator: 'rgba(0,0,0,0.06)',
  glass: 'rgba(255,255,255,0.60)',
  glassHeavy: 'rgba(255,255,255,0.85)',
};

export const buildTheme = (scheme: ColorSchemeName): AppTheme => ({
  dark: scheme !== 'light',
  colors: scheme !== 'light' ? dark : light,
});
