import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AppButton } from '@/components/AppButton';
import { AppHeader } from '@/components/AppHeader';
import { AppScreen } from '@/components/AppScreen';
import { FindingCard } from '@/components/FindingCard';
import { StatusBanner } from '@/components/StatusBanner';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useInspectionStore } from '@/store/inspectionStore';
import { Severity } from '@/types/inspection';

export default function Report() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const report = useInspectionStore((s) => s.latestReport);
  const updateSeverity = useInspectionStore((s) => s.updateAnomalySeverity);
  const updateScore = useInspectionStore((s) => s.updateAnomalyScore);
  const clear = useInspectionStore((s) => s.clearSession);
  const [showUnknown, setShowUnknown] = useState(false);

  const handleSeverityChange = (index: number, severity: Severity) => {
    updateSeverity(index, severity);
  };

  const handleScoreChange = (index: number, score: number | null) => {
    updateScore(index, score);
  };

  if (!report) {
    return (
      <AppScreen>
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.textSoft }]}>
            Complete an inspection to view the report.
          </Text>
          <AppButton label="Back" variant="secondary" onPress={() => router.replace('/')} />
        </View>
      </AppScreen>
    );
  }

  const rows = report.anomalies.map((anomaly, index) => ({ anomaly, index }));
  const knownRows = rows.filter((row) => row.anomaly.severity !== 'Unknown');
  const unknownRows = rows.filter((row) => row.anomaly.severity === 'Unknown');

  return (
    <AppScreen>
      <AppHeader
        title="Inspection Summary"
        backLabel="Back"
        onBack={() => router.back()}
      />

      <StatusBanner report={report} />

      <Text style={[styles.section, { color: colors.textSoft }]}>INSPECTION RESULTS</Text>
      <Text style={[styles.sectionHint, { color: colors.textMuted }]}>
        Tap an item to review AI analysis. Unknown items are grouped below.
      </Text>

      {report.anomalies.length === 0 ? (
        <View style={styles.emptyFindings}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            No inspection results available.
          </Text>
        </View>
      ) : (
        <FlatList
          data={knownRows}
          keyExtractor={(row) => `${row.anomaly.component}-${row.index}`}
          renderItem={({ item }) => (
            <FindingCard
              anomaly={item.anomaly}
              index={item.index}
              onSeverityChange={handleSeverityChange}
              onScoreChange={handleScoreChange}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyFindings}>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No scored inspection results.
              </Text>
            </View>
          }
          ListFooterComponent={
            unknownRows.length > 0 ? (
              <View style={styles.unknownSection}>
                <Pressable
                  style={[styles.unknownToggle, { borderColor: colors.separator, backgroundColor: colors.bgRaised }]}
                  onPress={() => setShowUnknown((prev) => !prev)}
                >
                  <Text style={[styles.unknownTitle, { color: colors.text }]}>
                    UNKNOWN / UNSCORED ({unknownRows.length})
                  </Text>
                  <Text style={[styles.unknownToggleText, { color: colors.accent }]}>
                    {showUnknown ? 'Hide' : 'Show'}
                  </Text>
                </Pressable>
                {showUnknown ? (
                  <View style={styles.unknownList}>
                    {unknownRows.map((row) => (
                      <FindingCard
                        key={`${row.anomaly.component}-${row.index}`}
                        anomaly={row.anomaly}
                        index={row.index}
                        onSeverityChange={handleSeverityChange}
                        onScoreChange={handleScoreChange}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null
          }
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        />
      )}

      <View style={styles.footer}>
        <AppButton
          label="SUBMIT TO CAT INSPECT"
          variant="secondary"
          onPress={() => {
            clear();
            router.replace('/');
          }}
        />
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  section: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: 24,
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: 13,
    marginBottom: 14,
  },
  list: {
    paddingBottom: 100,
  },
  unknownSection: {
    marginTop: 10,
  },
  unknownToggle: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  unknownTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  unknownToggleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  unknownList: {
    marginTop: 10,
  },
  footer: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 24,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    rowGap: 16,
  },
  emptyFindings: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 15,
    textAlign: 'center',
  },
});
