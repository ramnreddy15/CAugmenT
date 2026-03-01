import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';

type Props = {
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
};

export const AppHeader = ({ title, subtitle, backLabel, onBack }: Props) => {
  const { colors } = useAppTheme();

  return (
    <View style={styles.container}>
      {onBack ? (
        <Pressable onPress={onBack} hitSlop={12} style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>{backLabel ?? 'Back'}</Text>
        </Pressable>
      ) : null}
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      {subtitle ? (
        <Text style={[styles.subtitle, { color: colors.textSoft }]}>{subtitle}</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingTop: 12,
    paddingBottom: 20,
  },
  back: {
    marginBottom: 16,
  },
  backText: {
    fontSize: 16,
    fontWeight: '500',
  },
  title: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: 0.35,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 15,
    fontWeight: '400',
  },
});
