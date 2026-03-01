export type Severity = 'Unknown' | 'Normal' | 'Monitor' | 'Critical';
export type OverallStatus = 'Passed' | 'Failed';
export type ApiStatus = 'PASS' | 'FAIL' | 'UNKNOWN';

export type InspectionMetadata = {
  checklist_source?: string | null;
  transcript_source: string | null;
  openai_model: string;
  openai_base_url: string;
  image_detail: string;
  prompt_log_path: string;
  max_retries: number;
  elapsed_ms: number;
  part?: string;
  prompt_path?: string;
  source_manual?: string;
  checklist_items_extracted?: number;
};

export type ApiInspectionResult = {
  status: ApiStatus;
  score: number;
  checklist_code: string;
  checklist_item: string;
  checklist_definition: string;
  confidence: number;
  reason: string;
  inspector_directions: string | null;
  audio_transcript: string | null;
  detailed_description: string;
  checklist_fillout?: ApiChecklistFilloutItem[] | null;
  metadata: InspectionMetadata;
};

export type ApiChecklistFilloutItem = {
  checklist_code: string;
  checklist_item: string;
  checklist_definition: string;
  observed_evidence: string;
  status: ApiStatus;
  score: number;
  confidence: number;
  reason: string;
  recommended_action: string;
};

export type Anomaly = {
  component: string;
  severity: Severity;
  description: string;
  detailedDescription: string;
  audioTranscript?: string | null;
  recommendedAction: string;
  reason: string;
  score: number | null;
  checklistCode: string;
  checklistItem: string;
  checklistDefinition: string;
  confidence: number;
  elapsedMs: number;
  inspectorDirections?: string | null;
  partMatch?: string;
  dealer?: string;
  imageUri?: string | null;
};

export type InspectionReport = {
  machineId: string;
  machineLabel: string;
  inspectedAt: string;
  overallStatus: OverallStatus;
  overallScore: number;
  anomalies: Anomaly[];
};

export type MachineFamily = {
  id: string;
  label: string;
  category: 'standard' | 'application';
  apiPart: string;
  manualHint?: string;
};

export type AiFeedEntry = {
  id: string;
  role: 'operator' | 'system';
  text: string;
};
