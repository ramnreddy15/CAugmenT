import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAppTheme } from '@/hooks/useAppTheme';
import { InspectionReport } from '@/types/inspection';

type Props = { report: InspectionReport };

export const StatusBanner = ({ report }: Props) => {
  const { colors } = useAppTheme();
  const failed = report.overallStatus === 'Failed';
  const bg = failed ? colors.accent : colors.bgRaised;
  const borderColor = failed ? colors.accent : colors.separator;
  const primaryText = failed ? colors.bg : colors.text;
  const secondaryText = failed ? 'rgba(1,1,1,0.86)' : colors.textSoft;
  const tertiaryText = failed ? 'rgba(1,1,1,0.68)' : colors.textMuted;
  const statusLabel = failed ? 'STATUS: ACTION REQUIRED' : 'STATUS: PASSED';
  const time = new Date(report.inspectedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <Animated.View
      entering={FadeIn.duration(400)}
      style={[styles.banner, { backgroundColor: bg, borderColor }]}
    >
      <Text style={[styles.status, { color: primaryText }]}>{statusLabel}</Text>
      <Text style={[styles.score, { color: secondaryText }]}>Overall Score: {report.overallScore}/100</Text>
      <Text style={[styles.meta, { color: tertiaryText }]}>
        {report.machineLabel}  |  {time}  |  {report.anomalies.length} item{report.anomalies.length !== 1 ? 's' : ''}
      </Text>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  banner: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  status: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  score: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 4,
  },
  meta: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 4,
  },
});
