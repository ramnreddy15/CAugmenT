import { create } from 'zustand';
import { AiFeedEntry, Anomaly, InspectionReport, MachineFamily, Severity } from '@/types/inspection';

function computeOverallStatus(anomalies: Anomaly[]): { overallStatus: 'Passed' | 'Failed'; overallScore: number } {
  if (anomalies.length === 0) return { overallStatus: 'Passed', overallScore: 100 };
  const scored = anomalies.filter((a) => typeof a.score === 'number');
  const avgScore =
    scored.length > 0
      ? scored.reduce((sum, a) => sum + (a.score ?? 0), 0) / scored.length
      : 100;
  const hasCritical = anomalies.some((a) => a.severity === 'Critical');
  return {
    overallStatus: hasCritical || (scored.length > 0 && avgScore < 60) ? 'Failed' : 'Passed',
    overallScore: Math.round(avgScore),
  };
}

type InspectionState = {
  activeMachine: MachineFamily | null;
  feed: AiFeedEntry[];
  latestReport: InspectionReport | null;
  feedError: string | null;
  setActiveMachine: (machine: MachineFamily) => void;
  pushFeedEntry: (entry: AiFeedEntry) => void;
  setReport: (report: InspectionReport | null) => void;
  addAnomaly: (anomaly: Anomaly) => void;
  setFeedError: (message: string | null) => void;
  updateAnomalySeverity: (index: number, severity: Severity) => void;
  updateAnomalyScore: (index: number, score: number | null) => void;
  clearSession: () => void;
};

export const useInspectionStore = create<InspectionState>((set) => ({
  activeMachine: null,
  feed: [],
  latestReport: null,
  feedError: null,

  setActiveMachine: (machine) =>
    set({
      activeMachine: machine,
      latestReport: {
        machineId: machine.id,
        machineLabel: machine.label,
        inspectedAt: new Date().toISOString(),
        overallStatus: 'Passed',
        overallScore: 100,
        anomalies: [],
        finalChecklist: null,
      },
      feed: [],
      feedError: null,
    }),

  pushFeedEntry: (entry) => set((state) => ({ feed: [...state.feed, entry] })),

  setReport: (report) => set({ latestReport: report }),

  addAnomaly: (anomaly) =>
    set((state) => {
      if (!state.latestReport) return state;
      const existing = state.latestReport.anomalies;
      const dupeIndex = existing.findIndex(
        (a) => a.checklistItem.toLowerCase() === anomaly.checklistItem.toLowerCase()
      );
      const anomalies =
        dupeIndex >= 0
          ? existing.map((a, i) => (i === dupeIndex ? anomaly : a))
          : [...existing, anomaly];
      const { overallStatus, overallScore } = computeOverallStatus(anomalies);
      return {
        latestReport: {
          ...state.latestReport,
          anomalies,
          overallStatus,
          overallScore,
          inspectedAt: new Date().toISOString(),
        },
      };
    }),

  setFeedError: (message) => set({ feedError: message }),

  updateAnomalySeverity: (index, severity) =>
    set((state) => {
      if (!state.latestReport) return state;
      const anomalies = [...state.latestReport.anomalies];
      const target = anomalies[index];
      if (!target) return state;
      anomalies[index] = {
        ...target,
        severity,
        score: severity === 'Unknown' ? null : target.score,
      };
      const { overallStatus, overallScore } = computeOverallStatus(anomalies);
      return {
        latestReport: {
          ...state.latestReport,
          anomalies,
          overallStatus,
          overallScore,
        },
      };
    }),

  updateAnomalyScore: (index, score) =>
    set((state) => {
      if (!state.latestReport) return state;
      const anomalies = [...state.latestReport.anomalies];
      const target = anomalies[index];
      if (!target) return state;
      const nextScore = typeof score === 'number' ? Math.max(0, Math.min(100, Math.round(score))) : null;
      anomalies[index] = { ...target, score: nextScore };
      const { overallStatus, overallScore } = computeOverallStatus(anomalies);
      return {
        latestReport: {
          ...state.latestReport,
          anomalies,
          overallStatus,
          overallScore,
        },
      };
    }),

  clearSession: () => set({ activeMachine: null, feed: [], latestReport: null, feedError: null }),
}));
