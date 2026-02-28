import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { buildTheme } from '@/theme/theme';

export const useAppTheme = () => {
  const scheme = useColorScheme();
  return useMemo(() => buildTheme(scheme), [scheme]);
};
