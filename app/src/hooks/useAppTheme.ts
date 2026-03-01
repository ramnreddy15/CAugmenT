import { useMemo } from 'react';
import { buildTheme } from '@/theme/theme';

export const useAppTheme = () => {
  return useMemo(() => buildTheme('light'), []);
};
