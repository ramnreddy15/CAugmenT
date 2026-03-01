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
  bg: '#FBFAF9',
  bgRaised: '#FBFAF9',
  card: '#FFFFFF',
  text: '#212121',
  textSoft: '#5E5E5E',
  textMuted: '#8C8C8C',
  accent: '#FFC400',
  accentSoft: 'rgba(255,196,0,0.16)',
  // Kept semantic keys for compatibility; mapped to CAT-style neutrals.
  red: '#212121',
  redSoft: 'rgba(33,33,33,0.10)',
  green: '#212121',
  greenSoft: 'rgba(33,33,33,0.08)',
  separator: 'rgba(33,33,33,0.10)',
  glass: 'rgba(251,250,249,0.88)',
  glassHeavy: 'rgba(251,250,249,0.96)',
};

const light: ThemeColors = {
  bg: '#FBFAF9',
  bgRaised: '#FBFAF9',
  card: '#FFFFFF',
  text: '#212121',
  textSoft: '#5E5E5E',
  textMuted: '#8C8C8C',
  accent: '#FFC400',
  accentSoft: 'rgba(255,196,0,0.22)',
  red: '#212121',
  redSoft: 'rgba(33,33,33,0.12)',
  green: '#212121',
  greenSoft: 'rgba(33,33,33,0.08)',
  separator: 'rgba(33,33,33,0.08)',
  glass: 'rgba(251,250,249,0.78)',
  glassHeavy: 'rgba(251,250,249,0.92)',
};

export const buildTheme = (scheme: ColorSchemeName): AppTheme => ({
  dark: scheme !== 'light',
  colors: scheme !== 'light' ? dark : light,
});
