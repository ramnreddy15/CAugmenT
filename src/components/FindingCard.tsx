import React, { useMemo, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { AppButton } from '@/components/AppButton';
import { useAppTheme } from '@/hooks/useAppTheme';
import { findHydraulicPartForAnomaly } from '@/services/partsCatalog';
import { Anomaly, Severity } from '@/types/inspection';

const SEVERITY_OPTIONS: Severity[] = ['Unknown', 'Normal', 'Monitor', 'Critical'];

type Props = {
  anomaly: Anomaly;
  index: number;
  onSeverityChange: (index: number, severity: Severity) => void;
  onScoreChange: (index: number, score: number | null) => void;
};

export const FindingCard = ({ anomaly, index, onSeverityChange, onScoreChange }: Props) => {
  const { colors } = useAppTheme();
  const unknown = anomaly.severity === 'Unknown';
  const critical = anomaly.severity === 'Critical';
  const monitor = anomaly.severity === 'Monitor';
  const [expanded, setExpanded] = useState(critical);

  const accentColor = unknown
    ? colors.textMuted
    : critical
      ? colors.red
      : monitor
        ? colors.accent
        : colors.green;
  const bgColor = unknown
    ? colors.bgRaised
    : critical
      ? colors.redSoft
      : monitor
        ? colors.accentSoft
        : colors.greenSoft;

  const handleSeverityChange = (sev: Severity) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onSeverityChange(index, sev);
  };

  const handleScoreAdjust = (delta: number) => {
    const current = anomaly.score ?? 50;
    const next = Math.max(0, Math.min(100, current + delta));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onScoreChange(index, next);
  };

  const scoreColor =
    typeof anomaly.score !== 'number'
      ? colors.textMuted
      : anomaly.score >= 70
        ? colors.green
        : anomaly.score >= 50
          ? colors.accent
          : colors.red;
  const scoreLabel = typeof anomaly.score === 'number' ? `${anomaly.score}/100` : 'Unscored';
  const matchedHydraulicPart = useMemo(() => findHydraulicPartForAnomaly(anomaly), [anomaly]);

  return (
    <Animated.View
      entering={FadeIn.delay(index * 80).duration(350)}
      style={[styles.card, { backgroundColor: colors.card, borderColor: critical ? colors.red : colors.separator }]}
    >
      {/* Header */}
      <Pressable style={styles.header} onPress={() => setExpanded((p) => !p)}>
        <View style={[styles.severityBadge, { backgroundColor: bgColor }]}>
          <Text style={[styles.severityBadgeText, { color: accentColor }]}>
            {anomaly.severity.toUpperCase()}
          </Text>
        </View>
        <View style={styles.headerText}>
          <Text style={[styles.component, { color: colors.text }]} numberOfLines={1}>
            {anomaly.component}
          </Text>
          <Text style={[styles.checklistCode, { color: colors.textMuted }]}>
            {anomaly.checklistCode} · Score: {scoreLabel}
          </Text>
        </View>
        <Text style={[styles.chevron, { color: colors.textMuted }]}>{expanded ? '▾' : '›'}</Text>
      </Pressable>

      {expanded && (
        <View style={styles.details}>
          {/* Image + reason row */}
          {anomaly.imageUri ? (
            <View style={styles.mediaRow}>
              <Image source={{ uri: anomaly.imageUri }} style={styles.thumbnail} />
              <View style={styles.descWrap}>
                <Text style={[styles.reason, { color: colors.text }]}>{anomaly.reason}</Text>
              </View>
            </View>
          ) : (
            <Text style={[styles.reason, { color: colors.text, marginBottom: 12 }]}>{anomaly.reason}</Text>
          )}

          {/* Inspector directions */}
          {anomaly.inspectorDirections ? (
            <View style={[styles.directionsBlock, { backgroundColor: colors.accentSoft }]}>
              <Text style={[styles.blockLabel, { color: colors.accent }]}>INSPECTOR DIRECTIONS</Text>
              <Text style={[styles.detailedDesc, { color: colors.text }]}>
                {anomaly.inspectorDirections}
              </Text>
            </View>
          ) : null}

          {anomaly.audioTranscript ? (
            <View style={[styles.descBlock, { backgroundColor: colors.bgRaised }]}>
              <Text style={[styles.blockLabel, { color: colors.textMuted }]}>AUDIO EVIDENCE</Text>
              <Text style={[styles.detailedDesc, { color: colors.textSoft }]}>
                {anomaly.audioTranscript}
              </Text>
            </View>
          ) : null}

          {/* Detailed description */}
          <View style={[styles.descBlock, { backgroundColor: colors.bgRaised }]}>
            <Text style={[styles.blockLabel, { color: colors.textMuted }]}>DETAILED ANALYSIS</Text>
            <Text style={[styles.detailedDesc, { color: colors.textSoft }]}>
              {anomaly.detailedDescription}
            </Text>
          </View>

          {/* AI metrics */}
          <View style={[styles.metricsBlock, { backgroundColor: colors.bgRaised }]}>
            <Text style={[styles.blockLabel, { color: colors.textMuted }]}>AI METRICS</Text>

            <View style={styles.metricRow}>
              <Text style={[styles.metricKey, { color: colors.textSoft }]}>Score</Text>
              <Text style={[styles.metricValue, { color: scoreColor }]}>{scoreLabel}</Text>
            </View>

            <View style={styles.metricRow}>
              <Text style={[styles.metricKey, { color: colors.textSoft }]}>Confidence</Text>
              <Text style={[styles.metricValue, { color: colors.text }]}>
                {anomaly.confidence > 0 ? `${Math.round(anomaly.confidence * 100)}%` : 'N/A'}
              </Text>
            </View>

            <View style={styles.metricRow}>
              <Text style={[styles.metricKey, { color: colors.textSoft }]}>Checklist</Text>
              <Text style={[styles.metricValue, { color: colors.text }]}>{anomaly.checklistDefinition}</Text>
            </View>

            <View style={styles.metricRow}>
              <Text style={[styles.metricKey, { color: colors.textSoft }]}>Processing</Text>
              <Text style={[styles.metricValue, { color: colors.textMuted }]}>
                {(anomaly.elapsedMs / 1000).toFixed(1)}s
              </Text>
            </View>

            {anomaly.partMatch && (
              <View style={styles.metricRow}>
                <Text style={[styles.metricKey, { color: colors.textSoft }]}>Part Match</Text>
                <Text style={[styles.metricValue, { color: colors.accent }]}>#{anomaly.partMatch}</Text>
              </View>
            )}
          </View>

          {/* Severity override */}
          <View style={styles.overrideSection}>
            <Text style={[styles.blockLabel, { color: colors.textMuted }]}>INSPECTOR CLASSIFICATION</Text>
            <View style={styles.severityPicker}>
              {SEVERITY_OPTIONS.map((sev) => {
                const active = anomaly.severity === sev;
                const pillColor =
                  sev === 'Unknown'
                    ? colors.textMuted
                    : sev === 'Critical'
                      ? colors.red
                      : sev === 'Monitor'
                        ? colors.accent
                        : colors.green;
                const pillBg =
                  sev === 'Unknown'
                    ? colors.bgRaised
                    : sev === 'Critical'
                      ? colors.redSoft
                      : sev === 'Monitor'
                        ? colors.accentSoft
                        : colors.greenSoft;

                return (
                  <Pressable
                    key={sev}
                    onPress={() => handleSeverityChange(sev)}
                    style={[
                      styles.severityPill,
                      { backgroundColor: active ? pillBg : 'transparent', borderColor: active ? pillColor : colors.separator },
                    ]}
                  >
                    <Text style={[styles.severityPillText, { color: active ? pillColor : colors.textMuted }]}>
                      {sev}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.scoreOverrideSection}>
            <Text style={[styles.blockLabel, { color: colors.textMuted }]}>INSPECTOR SCORE</Text>
            <View style={styles.scoreControls}>
              <Pressable
                style={[styles.scoreBtn, { borderColor: colors.separator }]}
                onPress={() => handleScoreAdjust(-5)}
              >
                <Text style={[styles.scoreBtnText, { color: colors.text }]}>-5</Text>
              </Pressable>
              <Pressable
                style={[styles.scoreCenter, { borderColor: colors.separator }]}
                onPress={() => {
                  if (anomaly.score === null) {
                    onScoreChange(index, 50);
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }
                }}
              >
                <Text style={[styles.scoreCenterText, { color: scoreColor }]}>
                  {scoreLabel}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.scoreBtn, { borderColor: colors.separator }]}
                onPress={() => handleScoreAdjust(5)}
              >
                <Text style={[styles.scoreBtnText, { color: colors.text }]}>+5</Text>
              </Pressable>
            </View>
          </View>

          {(matchedHydraulicPart || anomaly.partMatch) && (
            <View style={styles.orderSection}>
              <View style={[styles.divider, { backgroundColor: colors.separator }]} />
              {matchedHydraulicPart ? (
                <>
                  <Text style={[styles.partText, { color: colors.textSoft }]}>
                    Suggested Hydraulic Part: #{matchedHydraulicPart.partNumber}
                  </Text>
                  <Text style={[styles.partMeta, { color: colors.textMuted }]}>
                    {matchedHydraulicPart.description || 'No part description available.'}
                  </Text>
                  <Text style={[styles.partCitation, { color: colors.textMuted }]}>
                    Source: {matchedHydraulicPart.source} (Hydraulic category)
                  </Text>
                </>
              ) : (
                <Text style={[styles.partText, { color: colors.textSoft }]}>
                  Suggested Part: #{anomaly.partMatch}
                </Text>
              )}
              <AppButton
                label={
                  matchedHydraulicPart
                    ? `Order Part #${matchedHydraulicPart.partNumber}`
                    : `Order from ${anomaly.dealer ?? 'Ziegler Cat'}`
                }
                compact
                onPress={() => {
                  if (matchedHydraulicPart?.url) {
                    Linking.openURL(matchedHydraulicPart.url).catch(() => undefined);
                    return;
                  }
                  if (anomaly.partMatch) {
                    Linking.openURL(`https://parts.cat.com/en/catcorp/${encodeURIComponent(anomaly.partMatch)}`)
                      .catch(() => undefined);
                  }
                }}
              />
            </View>
          )}
        </View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1.5,
    marginBottom: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },
  headerText: {
    flex: 1,
  },
  severityBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 10,
  },
  severityBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  component: {
    fontSize: 16,
    fontWeight: '600',
  },
  checklistCode: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  chevron: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  details: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  mediaRow: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  thumbnail: {
    width: 80,
    height: 80,
    borderRadius: 8,
    marginRight: 12,
  },
  descWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  reason: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
  directionsBlock: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  descBlock: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  blockLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  detailedDesc: {
    fontSize: 13,
    lineHeight: 19,
  },
  metricsBlock: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  metricKey: {
    fontSize: 13,
    fontWeight: '500',
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
    maxWidth: '55%',
  },
  overrideSection: {
    marginBottom: 12,
  },
  severityPicker: {
    flexDirection: 'row',
    columnGap: 8,
  },
  severityPill: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1.5,
    paddingVertical: 8,
    alignItems: 'center',
  },
  severityPillText: {
    fontSize: 13,
    fontWeight: '600',
  },
  scoreOverrideSection: {
    marginBottom: 8,
  },
  scoreControls: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 8,
  },
  scoreBtn: {
    width: 56,
    borderRadius: 8,
    borderWidth: 1.5,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  scoreCenter: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1.5,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreCenterText: {
    fontSize: 13,
    fontWeight: '700',
  },
  orderSection: {
    marginTop: 12,
    rowGap: 10,
  },
  divider: {
    height: 1,
  },
  partText: {
    fontSize: 14,
    fontWeight: '500',
  },
  partMeta: {
    fontSize: 12,
    lineHeight: 18,
  },
  partCitation: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
});
