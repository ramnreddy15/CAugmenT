import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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

  const fallbackSummary = {
    totalItems: report.anomalies.length,
    passCount: report.anomalies.filter((item) => item.severity === 'Normal').length,
    failCount: report.anomalies.filter(
      (item) => item.severity === 'Critical' || item.severity === 'Monitor'
    ).length,
    unknownCount: report.anomalies.filter((item) => item.severity === 'Unknown').length,
    updatedItems: report.anomalies.filter((item) => (item.updates ?? 0) > 0).length,
    pendingItems: report.anomalies.filter((item) => item.severity === 'Unknown').length,
  };

  const analytics = report.finalChecklist?.summary ?? fallbackSummary;
  const inspectorNotes = report.finalChecklist?.inspectorNotes ?? [];
  const hasFinalChecklist = report.finalChecklist !== null;
  const analyticsCards = [
    { label: 'Total', value: analytics.totalItems },
    { label: 'PASS', value: analytics.passCount },
    { label: 'FAIL', value: analytics.failCount },
    { label: 'UNKNOWN', value: analytics.unknownCount },
    { label: 'Updated', value: analytics.updatedItems },
    { label: 'Pending', value: analytics.pendingItems },
  ];

  return (
    <AppScreen>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <AppHeader
          title="Inspection Summary"
          backLabel="Back"
          onBack={() => router.back()}
        />

        <StatusBanner report={report} />

        <View style={[styles.analyticsWrap, { backgroundColor: colors.card, borderColor: colors.separator }]}>
          <Text style={[styles.analyticsTitle, { color: colors.text }]}>Checklist Analytics</Text>
          {hasFinalChecklist && report.finalChecklist?.executiveSummary ? (
            <Text style={[styles.executiveSummary, { color: colors.textSoft }]}>
              {report.finalChecklist.executiveSummary}
            </Text>
          ) : (
            <Text style={[styles.executiveSummary, { color: colors.textMuted }]}>
              Final checklist analytics are based on current captured findings.
            </Text>
          )}

          <View style={styles.analyticsGrid}>
            {analyticsCards.map((card) => (
              <View
                key={card.label}
                style={[styles.analyticsCard, { backgroundColor: colors.bgRaised, borderColor: colors.separator }]}
              >
                <Text style={[styles.analyticsValue, { color: colors.text }]}>{card.value}</Text>
                <Text style={[styles.analyticsLabel, { color: colors.textMuted }]}>{card.label}</Text>
              </View>
            ))}
          </View>

          {hasFinalChecklist ? (
            <Text style={[styles.analyticsMeta, { color: colors.textMuted }]}>
              Part: {report.finalChecklist?.part} · Manual: {report.finalChecklist?.sourceManual} · PDF:{' '}
              {report.finalChecklist?.pdfGenerated ? 'Generated' : 'Not generated'}
            </Text>
          ) : null}
        </View>

        {inspectorNotes.length > 0 ? (
          <View style={styles.notesWrap}>
            <Text style={[styles.section, { color: colors.textSoft }]}>INSPECTOR NOTES</Text>
            <View style={styles.notesList}>
              {inspectorNotes.map((note, idx) => (
                <View
                  key={`${note.timestampUtc}-${idx}`}
                  style={[styles.noteCard, { borderColor: colors.separator, backgroundColor: colors.card }]}
                >
                  <Text style={[styles.noteText, { color: colors.text }]}>{note.note}</Text>
                  <Text style={[styles.noteMeta, { color: colors.textMuted }]}>
                    {note.source} · {new Date(note.timestampUtc).toLocaleString()}
                  </Text>
                  {note.imagePath ? (
                    <Text style={[styles.noteMeta, { color: colors.textMuted }]}>Image: {note.imagePath}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}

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
          <View style={styles.findingsList}>
            {knownRows.length === 0 ? (
              <View style={styles.emptyFindings}>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  No scored inspection results.
                </Text>
              </View>
            ) : (
              knownRows.map((row) => (
                <FindingCard
                  key={`${row.anomaly.component}-${row.index}`}
                  anomaly={row.anomaly}
                  index={row.index}
                  onSeverityChange={handleSeverityChange}
                  onScoreChange={handleScoreChange}
                />
              ))
            )}

            {unknownRows.length > 0 ? (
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
            ) : null}
          </View>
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
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 28,
  },
  analyticsWrap: {
    marginTop: 14,
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 12,
  },
  analyticsTitle: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  executiveSummary: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 18,
  },
  analyticsGrid: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  analyticsCard: {
    width: '31%',
    minWidth: 92,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  analyticsValue: {
    fontSize: 17,
    fontWeight: '700',
  },
  analyticsLabel: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  analyticsMeta: {
    marginTop: 10,
    fontSize: 11,
    lineHeight: 16,
  },
  notesWrap: {
    marginTop: 14,
  },
  notesList: {
    marginTop: 8,
    rowGap: 8,
  },
  noteCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  noteMeta: {
    marginTop: 4,
    fontSize: 11,
    lineHeight: 15,
  },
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
  findingsList: {
    marginTop: 2,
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
    marginTop: 14,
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
