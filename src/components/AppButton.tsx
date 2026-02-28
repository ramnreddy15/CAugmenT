import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated from 'react-native-reanimated';
import { useAppTheme } from '@/hooks/useAppTheme';
import { usePressScale } from '@/hooks/usePressScale';

type Variant = 'primary' | 'secondary' | 'danger';

type Props = {
  label: string;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  compact?: boolean;
};

export const AppButton = ({
  label,
  variant = 'primary',
  loading = false,
  disabled = false,
  onPress,
  compact = false,
}: Props) => {
  const { colors } = useAppTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale();
  const off = disabled || loading;

  const bg =
    variant === 'primary'
      ? colors.accent
      : variant === 'danger'
        ? colors.red
        : colors.card;

  const fg =
    variant === 'primary'
      ? '#000000'
      : variant === 'danger'
        ? '#FFFFFF'
        : colors.text;

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        disabled={off}
        onPress={async () => {
          await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onPress();
        }}
        style={[
          styles.base,
          compact && styles.compact,
          { backgroundColor: bg, opacity: off ? 0.4 : 1 },
        ]}
      >
        {loading ? (
          <View style={styles.row}>
            <ActivityIndicator size="small" color={fg} />
          </View>
        ) : (
          <Text style={[styles.label, { color: fg }]}>{label}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  base: {
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  compact: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 18,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 0.15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
