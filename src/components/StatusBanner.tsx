import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAppTheme } from '@/hooks/useAppTheme';
import { InspectionReport } from '@/types/inspection';

type Props = { report: InspectionReport };

export const StatusBanner = ({ report }: Props) => {
  const { colors } = useAppTheme();
  const failed = report.overallStatus === 'Failed';
  const bg = failed ? colors.red : colors.green;
  const statusLabel = failed ? 'STATUS: ACTION REQUIRED' : 'STATUS: PASSED';
  const time = new Date(report.inspectedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <Animated.View
      entering={FadeIn.duration(400)}
      style={[styles.banner, { backgroundColor: bg }]}
    >
      <Text style={styles.status}>{statusLabel}</Text>
      <Text style={styles.score}>Overall Score: {report.overallScore}/100</Text>
      <Text style={styles.meta}>
        {report.machineLabel}  |  {time}  |  {report.anomalies.length} item{report.anomalies.length !== 1 ? 's' : ''}
      </Text>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  banner: {
    borderRadius: 12,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  status: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  score: {
    color: 'rgba(255,255,255,0.95)',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 4,
  },
  meta: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 4,
  },
});
