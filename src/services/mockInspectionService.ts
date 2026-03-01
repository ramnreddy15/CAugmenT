import { AI_LOADING_STEPS } from '@/constants/inspection';
import { AiFeedEntry, Anomaly, InspectionReport } from '@/types/inspection';

export type RunInspectionInput = {
  machineId: string;
  machineLabel: string;
  transcript: string;
  imageUri?: string;
  onFeedStep?: (entry: AiFeedEntry) => void;
};

const wait = async (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const nextId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const MOCK_ANOMALY_BASE = {
  checklistDefinition: 'Visual Inspection',
  elapsedMs: 0,
  confidence: 0,
} as const;

export const runMockInspection = async ({
  machineId,
  machineLabel,
  transcript,
  imageUri,
  onFeedStep,
}: RunInspectionInput): Promise<InspectionReport> => {
  onFeedStep?.({ id: nextId(), role: 'operator', text: `"${transcript}"` });

  for (const step of AI_LOADING_STEPS) {
    await wait(650);
    onFeedStep?.({ id: nextId(), role: 'system', text: step });
  }

  const normalized = transcript.toLowerCase();
  const hasStepIssue = normalized.includes('step') || normalized.includes('bent');

  const anomalies: Anomaly[] = hasStepIssue
    ? [
        {
          ...MOCK_ANOMALY_BASE,
          component: 'Lower Step',
          severity: 'Critical',
          description: 'Lower step is bent inward and compromises safe access.',
          detailedDescription: 'The lower step shows significant inward deformation that could compromise safe entry and exit from the cab.',
          recommendedAction: 'Immediate replacement before operation',
          reason: 'Structural deformation detected on access step.',
          score: 25,
          checklistCode: '2.3',
          checklistItem: 'Lower Step',
          partMatch: '4T-0522',
          dealer: 'Ziegler Cat',
          confidence: 0.95,
          imageUri: imageUri ?? null,
        },
        {
          ...MOCK_ANOMALY_BASE,
          component: 'Mirrors',
          severity: 'Normal',
          description: 'Good condition and visibility is clear.',
          detailedDescription: 'Both side mirrors are intact with no cracks, proper alignment, and clear visibility.',
          recommendedAction: 'No action required',
          reason: 'Mirrors in good working condition.',
          score: 95,
          checklistCode: '1.4',
          checklistItem: 'Mirrors',
          confidence: 0.98,
        },
      ]
    : [
        {
          ...MOCK_ANOMALY_BASE,
          component: 'Mirrors',
          severity: 'Normal',
          description: 'No cracking or mounting damage detected.',
          detailedDescription: 'Visual inspection reveals no cracking, chipping, or mounting looseness on any mirrors.',
          recommendedAction: 'No action required',
          reason: 'No defects observed.',
          score: 97,
          checklistCode: '1.4',
          checklistItem: 'Mirrors',
          confidence: 0.97,
          imageUri: imageUri ?? null,
        },
      ];

  const scored = anomalies.filter((a) => typeof a.score === 'number');
  const avgScore = Math.round(
    scored.length > 0
      ? scored.reduce((sum, item) => sum + (item.score ?? 0), 0) / scored.length
      : 100
  );

  return {
    machineId,
    machineLabel,
    inspectedAt: new Date().toISOString(),
    overallStatus: hasStepIssue ? 'Failed' : 'Passed',
    overallScore: avgScore,
    anomalies,
    finalChecklist: null,
  };
};
