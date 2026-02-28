import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Icon } from '@/components/Icon';
import { useAppTheme } from '@/hooks/useAppTheme';

type Props = { active: boolean };

export const VoiceOrb = ({ active }: Props) => {
  const { colors } = useAppTheme();
  const scale = useSharedValue(1);
  const ringOpacity = useSharedValue(0);

  useEffect(() => {
    if (active) {
      ringOpacity.value = withTiming(0.6, { duration: 200 });
      scale.value = withRepeat(
        withSequence(
          withTiming(1.2, { duration: 600, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 600, easing: Easing.inOut(Easing.ease) })
        ),
        -1
      );
    } else {
      ringOpacity.value = withTiming(0, { duration: 200 });
      scale.value = withTiming(1, { duration: 200 });
    }
  }, [active, scale, ringOpacity]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: ringOpacity.value,
  }));

  return (
    <View style={styles.wrap}>
      <Animated.View style={[styles.ring, ringStyle, { borderColor: colors.red }]} />
      <View style={[styles.core, { backgroundColor: active ? colors.red : colors.card }]}>
        {active ? (
          <Icon name="stop" size={20} color="#FFFFFF" />
        ) : (
          <Icon name="mic" size={22} color={colors.text} />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 2,
  },
  core: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
