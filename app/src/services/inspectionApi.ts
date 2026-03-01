import { File } from 'expo-file-system';
import {
  AiFeedEntry,
  Anomaly,
  ApiChecklistFilloutItem,
  ApiEngineResponse,
  ApiFinalChecklistItem,
  ApiFinalChecklistResponse,
  ApiInspectionResult,
  ApiPartPickResponse,
  FinalChecklistSnapshot,
  Severity,
} from '@/types/inspection';

const API_BASE_URL = 'https://rogers-arbitrary-til-wrapped.trycloudflare.com';

const nextId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const stripFileScheme = (uri: string) => (
  uri.startsWith('file://') ? uri.slice('file://'.length) : uri
);

const isObject = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null
);

const isApiStatus = (value: string): value is 'PASS' | 'FAIL' | 'UNKNOWN' => (
  value === 'PASS' || value === 'FAIL' || value === 'UNKNOWN'
);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function inferImageMime(uri: string): string {
  const ext = (uri.split('.').pop() || '').toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'heic') return 'image/heic';
  return 'image/jpeg';
}

function inferAudioMime(uri: string): string {
  const ext = (uri.split('.').pop() || '').toLowerCase();
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'm4a') return 'audio/mp4';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'aac') return 'audio/aac';
  if (ext === 'caf') return 'audio/x-caf';
  return 'application/octet-stream';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

async function fileUriToBytes(uri: string): Promise<Uint8Array> {
  const file = new File(uri);
  const arrayBuffer = await file.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

async function fileUriToBase64(uri: string): Promise<string> {
  const bytes = await fileUriToBytes(uri);
  return bytesToBase64(bytes);
}

function isWavBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  const wave = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
  return riff === 'RIFF' && wave === 'WAVE';
}

function apiStatusToSeverity(status: string, score: number): Severity {
  if (status === 'UNKNOWN') return 'Unknown';
  if (status === 'FAIL' && score < 50) return 'Critical';
  if (status === 'FAIL') return 'Monitor';
  return 'Normal';
}

function apiResultToAnomaly(result: ApiInspectionResult, imageUri?: string): Anomaly {
  const severity = apiStatusToSeverity(result.status, result.score);
  const fillout = result.checklist_fillout?.[0];
  const reason = fillout?.reason ?? result.reason;

  return {
    component: result.checklist_item,
    severity,
    description: reason,
    detailedDescription: result.detailed_description,
    audioTranscript: result.audio_transcript ?? null,
    recommendedAction:
      fillout?.recommended_action ??
      (severity === 'Normal' ? 'No action required' : 'Inspection recommended'),
    reason,
    score: result.status === 'UNKNOWN' ? null : result.score,
    checklistCode: result.checklist_code,
    checklistItem: result.checklist_item,
    checklistDefinition: result.checklist_definition,
    confidence: result.confidence,
    elapsedMs: result.metadata.elapsed_ms,
    inspectorDirections: result.inspector_directions ?? null,
    imageUri: imageUri ?? null,
  };
}

function checklistItemToAnomaly(item: ApiChecklistFilloutItem): Anomaly {
  const severity = apiStatusToSeverity(item.status, item.score);
  return {
    component: item.checklist_item,
    severity,
    description: item.reason,
    detailedDescription: item.observed_evidence,
    recommendedAction:
      item.recommended_action ??
      (severity === 'Normal' ? 'No action required' : 'Inspection recommended'),
    reason: item.reason,
    score: item.status === 'UNKNOWN' ? null : item.score,
    checklistCode: item.checklist_code,
    checklistItem: item.checklist_item,
    checklistDefinition: item.checklist_definition,
    confidence: item.confidence,
    elapsedMs: 0,
    inspectorDirections: null,
    imageUri: null,
  };
}

function finalChecklistItemToAnomaly(item: ApiFinalChecklistItem): Anomaly {
  const severity = apiStatusToSeverity(item.status, item.score);
  return {
    component: item.checklist_item,
    severity,
    description: item.reason,
    detailedDescription: item.observed_evidence,
    recommendedAction:
      item.recommended_action ??
      (severity === 'Normal' ? 'No action required' : 'Inspection recommended'),
    reason: item.reason,
    score: item.status === 'UNKNOWN' ? null : item.score,
    checklistCode: item.checklist_code,
    checklistItem: item.checklist_item,
    checklistDefinition: item.checklist_definition,
    confidence: item.confidence,
    elapsedMs: 0,
    inspectorDirections: null,
    imageUri: null,
    updates: item.updates,
    lastUpdatedUtc: item.last_updated_utc,
    section: item.section,
  };
}

function toChecklistItem(raw: unknown): ApiChecklistFilloutItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<ApiChecklistFilloutItem> & Record<string, unknown>;
  const checklistItem = typeof item.checklist_item === 'string' ? item.checklist_item : null;
  const status = typeof item.status === 'string' ? item.status.toUpperCase() : null;
  if (!checklistItem || (status !== 'PASS' && status !== 'FAIL' && status !== 'UNKNOWN')) {
    return null;
  }
  return {
    checklist_code: typeof item.checklist_code === 'string' ? item.checklist_code : '',
    checklist_item: checklistItem,
    checklist_definition:
      typeof item.checklist_definition === 'string' ? item.checklist_definition : '',
    observed_evidence:
      typeof item.observed_evidence === 'string'
        ? item.observed_evidence
        : (typeof item.detailed_description === 'string' ? item.detailed_description : ''),
    status,
    score: typeof item.score === 'number' ? item.score : 0,
    confidence: typeof item.confidence === 'number' ? item.confidence : 0,
    reason: typeof item.reason === 'string' ? item.reason : '',
    recommended_action:
      typeof item.recommended_action === 'string' ? item.recommended_action : '',
  };
}

function toFinalChecklistItem(raw: unknown, index: number): ApiFinalChecklistItem | null {
  if (!isObject(raw)) return null;
  const statusRaw = typeof raw.status === 'string' ? raw.status.toUpperCase() : '';
  if (!isApiStatus(statusRaw)) return null;
  if (typeof raw.checklist_item !== 'string') return null;

  const score = typeof raw.score === 'number' ? clamp(Math.round(raw.score), 0, 100) : 0;
  const confidence = typeof raw.confidence === 'number'
    ? clamp(raw.confidence, 0, 1)
    : 0;

  return {
    id: typeof raw.id === 'number' ? raw.id : index + 1,
    checklist_code: typeof raw.checklist_code === 'string' ? raw.checklist_code : '',
    checklist_item: raw.checklist_item,
    checklist_definition: typeof raw.checklist_definition === 'string' ? raw.checklist_definition : '',
    section: typeof raw.section === 'string' ? raw.section : '',
    status: statusRaw,
    score,
    confidence,
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    observed_evidence: typeof raw.observed_evidence === 'string'
      ? raw.observed_evidence
      : '',
    recommended_action: typeof raw.recommended_action === 'string'
      ? raw.recommended_action
      : '',
    updates: typeof raw.updates === 'number' ? raw.updates : 0,
    last_updated_utc: typeof raw.last_updated_utc === 'string' ? raw.last_updated_utc : null,
  };
}

function toInspectorNote(raw: unknown): {
  timestamp_utc: string;
  source: string;
  note: string;
  image_path?: string;
} | null {
  if (!isObject(raw)) return null;
  if (typeof raw.timestamp_utc !== 'string') return null;
  if (typeof raw.source !== 'string') return null;
  if (typeof raw.note !== 'string') return null;

  return {
    timestamp_utc: raw.timestamp_utc,
    source: raw.source,
    note: raw.note,
    ...(typeof raw.image_path === 'string' ? { image_path: raw.image_path } : {}),
  };
}

function normalizeFinalChecklistPayload(payload: unknown): ApiFinalChecklistResponse {
  if (!isObject(payload)) {
    throw new Error('Invalid final checklist payload: expected object');
  }

  const summaryObj = isObject(payload.summary) ? payload.summary : null;
  const metadataObj = isObject(payload.metadata) ? payload.metadata : null;
  if (!summaryObj || !metadataObj) {
    throw new Error('Invalid final checklist payload: missing summary/metadata');
  }

  const itemsRaw = Array.isArray(payload.items) ? payload.items : [];
  const items = itemsRaw
    .map((item, index) => toFinalChecklistItem(item, index))
    .filter((item): item is ApiFinalChecklistItem => item !== null);

  const inspectorNotesRaw = Array.isArray(payload.inspector_notes) ? payload.inspector_notes : [];
  const inspectorNotes = inspectorNotesRaw
    .map((note) => toInspectorNote(note))
    .filter((note): note is NonNullable<ReturnType<typeof toInspectorNote>> => note !== null);

  const noteSectionObj = isObject(payload.inspector_note_section) ? payload.inspector_note_section : null;
  const noteSectionNotesRaw = noteSectionObj && Array.isArray(noteSectionObj.notes)
    ? noteSectionObj.notes
    : [];
  const noteSectionNotes = noteSectionNotesRaw
    .map((note) => toInspectorNote(note))
    .filter((note): note is NonNullable<ReturnType<typeof toInspectorNote>> => note !== null);

  return {
    part: typeof payload.part === 'string' ? payload.part : '',
    source_manual: typeof payload.source_manual === 'string' ? payload.source_manual : '',
    persistent_checklist_path: typeof payload.persistent_checklist_path === 'string'
      ? payload.persistent_checklist_path
      : '',
    created_now: Boolean(payload.created_now),
    pdf_generated: Boolean(payload.pdf_generated),
    filled_pdf_path: typeof payload.filled_pdf_path === 'string' ? payload.filled_pdf_path : null,
    executive_summary: typeof payload.executive_summary === 'string' ? payload.executive_summary : '',
    summary: {
      total_items: typeof summaryObj.total_items === 'number' ? summaryObj.total_items : items.length,
      pass_count: typeof summaryObj.pass_count === 'number' ? summaryObj.pass_count : 0,
      fail_count: typeof summaryObj.fail_count === 'number' ? summaryObj.fail_count : 0,
      unknown_count: typeof summaryObj.unknown_count === 'number' ? summaryObj.unknown_count : 0,
      updated_items: typeof summaryObj.updated_items === 'number' ? summaryObj.updated_items : 0,
      pending_items: typeof summaryObj.pending_items === 'number' ? summaryObj.pending_items : 0,
    },
    inspector_note_section: {
      title: noteSectionObj && typeof noteSectionObj.title === 'string'
        ? noteSectionObj.title
        : 'Inspector Note',
      count: noteSectionObj && typeof noteSectionObj.count === 'number'
        ? noteSectionObj.count
        : noteSectionNotes.length,
      notes: noteSectionNotes,
    },
    inspector_notes: inspectorNotes,
    items,
    metadata: {
      updated_at_utc: typeof metadataObj.updated_at_utc === 'string' ? metadataObj.updated_at_utc : null,
      generate_pdf: Boolean(metadataObj.generate_pdf),
      pdf_template_path: typeof metadataObj.pdf_template_path === 'string'
        ? metadataObj.pdf_template_path
        : '',
      pdf_output_path: typeof metadataObj.pdf_output_path === 'string'
        ? metadataObj.pdf_output_path
        : '',
      pdf_generation_error: typeof metadataObj.pdf_generation_error === 'string'
        ? metadataObj.pdf_generation_error
        : null,
      pdf_generation_ms: typeof metadataObj.pdf_generation_ms === 'number'
        ? metadataObj.pdf_generation_ms
        : 0,
      pdfmaker_stdout: typeof metadataObj.pdfmaker_stdout === 'string'
        ? metadataObj.pdfmaker_stdout
        : null,
      elapsed_ms: typeof metadataObj.elapsed_ms === 'number' ? metadataObj.elapsed_ms : 0,
    },
  };
}

function toFinalChecklistSnapshot(payload: ApiFinalChecklistResponse): FinalChecklistSnapshot {
  const mapNote = (note: {
    timestamp_utc: string;
    source: string;
    note: string;
    image_path?: string;
  }) => ({
    timestampUtc: note.timestamp_utc,
    source: note.source,
    note: note.note,
    ...(note.image_path ? { imagePath: note.image_path } : {}),
  });

  return {
    part: payload.part,
    sourceManual: payload.source_manual,
    persistentChecklistPath: payload.persistent_checklist_path,
    createdNow: payload.created_now,
    pdfGenerated: payload.pdf_generated,
    filledPdfPath: payload.filled_pdf_path,
    executiveSummary: payload.executive_summary,
    summary: {
      totalItems: payload.summary.total_items,
      passCount: payload.summary.pass_count,
      failCount: payload.summary.fail_count,
      unknownCount: payload.summary.unknown_count,
      updatedItems: payload.summary.updated_items,
      pendingItems: payload.summary.pending_items,
    },
    inspectorNoteSection: {
      title: payload.inspector_note_section.title,
      count: payload.inspector_note_section.count,
      notes: payload.inspector_note_section.notes.map(mapNote),
    },
    inspectorNotes: payload.inspector_notes.map(mapNote),
    metadata: {
      updatedAtUtc: payload.metadata.updated_at_utc,
      generatePdf: payload.metadata.generate_pdf,
      pdfTemplatePath: payload.metadata.pdf_template_path,
      pdfOutputPath: payload.metadata.pdf_output_path,
      pdfGenerationError: payload.metadata.pdf_generation_error,
      pdfGenerationMs: payload.metadata.pdf_generation_ms,
      pdfmakerStdout: payload.metadata.pdfmaker_stdout,
      elapsedMs: payload.metadata.elapsed_ms,
    },
  };
}

function computeOverallStatusFromSummary(summary: ApiFinalChecklistResponse['summary']): 'Passed' | 'Failed' {
  return summary.fail_count > 0 ? 'Failed' : 'Passed';
}

function computeOverallScoreFromItems(items: ApiFinalChecklistItem[]): number {
  const scored = items.filter((item) => item.status !== 'UNKNOWN');
  if (scored.length === 0) return 100;
  const total = scored.reduce((sum, item) => sum + item.score, 0);
  return Math.round(total / scored.length);
}

function extractChecklistFillout(payload: unknown): ApiChecklistFilloutItem[] {
  const asObject = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const dataObject =
    asObject && asObject.data && typeof asObject.data === 'object'
      ? (asObject.data as Record<string, unknown>)
      : null;

  const candidateLists: unknown[] = [
    payload,
    asObject?.checklist_fillout,
    dataObject?.checklist_fillout,
    asObject?.results,
    dataObject?.results,
    asObject?.items,
    dataObject?.items,
    asObject?.checklist,
    dataObject?.checklist,
  ];

  for (const candidate of candidateLists) {
    if (!Array.isArray(candidate)) continue;
    const mapped = candidate
      .map((item) => toChecklistItem(item))
      .filter((item): item is ApiChecklistFilloutItem => item !== null);
    if (mapped.length > 0) return mapped;
  }

  const single =
    toChecklistItem(payload) ??
    toChecklistItem(asObject?.item) ??
    toChecklistItem(dataObject?.item);
  return single ? [single] : [];
}

export type FinalChecklistInput = {
  part: string;
  onFeedStep?: (entry: AiFeedEntry) => void;
};

export type FinalChecklistResult = {
  anomalies: Anomaly[];
  overallStatus?: 'Passed' | 'Failed';
  overallScore?: number;
  finalChecklist: FinalChecklistSnapshot;
};

export async function fetchFinalChecklist({
  part,
  onFeedStep,
}: FinalChecklistInput): Promise<FinalChecklistResult> {
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: 'Requesting final checklist summary...',
  });

  const response = await fetch(`${API_BASE_URL}/final-checklist`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ part }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Final checklist error ${response.status}: ${text}`);
  }

  const payload = (await response.json()) as unknown;
  const normalized = normalizeFinalChecklistPayload(payload);
  const items = normalized.items;

  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: [
      `Final checklist received: ${normalized.summary.pass_count} pass`,
      `${normalized.summary.fail_count} fail`,
      `${normalized.summary.unknown_count} unknown`,
      `(${items.length} item${items.length === 1 ? '' : 's'})`,
    ].join(', '),
  });

  const finalChecklist = toFinalChecklistSnapshot(normalized);

  return {
    anomalies: items.map(finalChecklistItemToAnomaly),
    overallStatus: computeOverallStatusFromSummary(normalized.summary),
    overallScore: computeOverallScoreFromItems(items),
    finalChecklist,
  };
}

export type AnalyzeFrameInput = {
  part: string;
  imageUri: string;
  audioUri?: string;
  transcribeMode?: 'fast-whisper' | 'openai-whisper';
  whisperModel?: string;
  whisperDevice?: 'auto' | 'cpu' | 'cuda';
  whisperComputeType?: string;
  openAiModel?: string;
  onFeedStep?: (entry: AiFeedEntry) => void;
};

export async function analyzeFrame({
  part,
  imageUri,
  audioUri,
  transcribeMode = 'fast-whisper',
  whisperModel = 'base',
  whisperDevice = 'auto',
  whisperComputeType = 'int8',
  openAiModel = 'gpt-4o-mini',
  onFeedStep,
}: AnalyzeFrameInput): Promise<Anomaly | null> {
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: 'Capturing frame for analysis...',
  });

  const imageBase64 = await fileUriToBase64(imageUri);
  const imageMime = inferImageMime(imageUri);

  let audioPayload: Record<string, unknown> = {};
  if (audioUri) {
    const normalizedAudioPath = stripFileScheme(audioUri);
    const audioMime = inferAudioMime(audioUri);

    try {
      const audioBase64 = await fileUriToBase64(audioUri);

      audioPayload = {
        audio_path: normalizedAudioPath,
        // Send inline audio to support remote backend deployments where device paths are not readable.
        audio_data_url: `data:${audioMime};base64,${audioBase64}`,
        transcribe_mode: transcribeMode,
        whisper_model: whisperModel,
        whisper_device: whisperDevice,
        whisper_compute_type: whisperComputeType,
      };
    } catch {
      audioPayload = {
        audio_path: normalizedAudioPath,
        transcribe_mode: transcribeMode,
        whisper_model: whisperModel,
        whisper_device: whisperDevice,
        whisper_compute_type: whisperComputeType,
      };
      onFeedStep?.({
        id: nextId(),
        role: 'system',
        text: 'Audio encoding failed; sending path-only audio payload.',
      });
    }
  }

  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: 'Sending to Cat AI inspection engine...',
  });

  const response = await fetch(`${API_BASE_URL}/image`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      part,
      image_path: stripFileScheme(imageUri),
      image_base64: imageBase64,
      image_data_url: `data:${imageMime};base64,${imageBase64}`,
      ...audioPayload,
      similarity_threshold: 0.5,
      similarity_mode: 'below',
      openai_model: openAiModel,
      max_retries: 3,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`API error ${response.status}: ${text}`);
  }

  const result: ApiInspectionResult = await response.json();
  const audioTranscript = typeof result.audio_transcript === 'string'
    ? result.audio_transcript.trim()
    : '';

  if (audioTranscript) {
    onFeedStep?.({
      id: nextId(),
      role: 'operator',
      text: `Audio insight: "${audioTranscript}"`,
    });
  }

  if (result.status === 'UNKNOWN') {
    onFeedStep?.({
      id: nextId(),
      role: 'system',
      text: `${result.checklist_item || 'Unknown check'}: UNKNOWN — keeping for inspector follow-up`,
    });
  }

  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text:
      result.status === 'UNKNOWN'
        ? `${result.checklist_item}: ⏺️ ${result.reason}`
        : `${result.checklist_item}: ${result.status === 'FAIL' ? '⚠️ ' : '✅ '}${result.reason}`,
  });

  return apiResultToAnomaly(result, imageUri);
}

export type PartPickInput = {
  imageUri: string;
  catalogTopK?: number;
  onFeedStep?: (entry: AiFeedEntry) => void;
};

export async function pickPartFromImage({
  imageUri,
  catalogTopK = 3,
  onFeedStep,
}: PartPickInput): Promise<ApiPartPickResponse> {
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: 'Preparing image for part picker...',
  });

  const imageBase64 = await fileUriToBase64(imageUri);
  const imageMime = inferImageMime(imageUri);
  const normalizedPath = stripFileScheme(imageUri);

  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: `Running catalog match (top ${catalogTopK})...`,
  });

  const response = await fetch(`${API_BASE_URL}/part-pick`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image_path: normalizedPath,
      image_base64: imageBase64,
      image_data_url: `data:${imageMime};base64,${imageBase64}`,
      catalog_top_k: catalogTopK,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Part picker error ${response.status}: ${text}`);
  }

  const payload = (await response.json()) as unknown;
  if (!isObject(payload) || !Array.isArray(payload.matches)) {
    throw new Error('Part picker returned an unexpected payload');
  }

  const result = payload as ApiPartPickResponse;
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: `Top part: ${result.closest_part?.part_number ?? 'n/a'} ${result.closest_part?.part_name ?? ''}`.trim(),
  });
  return result;
}

export type EngineDiagnoseInput = {
  audioUri: string;
  baselinePath?: string;
  engineDevice?: 'auto' | 'cpu' | 'cuda';
  engineTopWindows?: number;
  engineThreshold?: number;
  engineWithPrompts?: boolean;
  engineIncludeAllWindows?: boolean;
  onFeedStep?: (entry: AiFeedEntry) => void;
};

export async function runEngineDiagnosis({
  audioUri,
  baselinePath,
  engineDevice = 'auto',
  engineTopWindows = 3,
  engineThreshold = 0.95,
  engineWithPrompts = true,
  engineIncludeAllWindows = false,
  onFeedStep,
}: EngineDiagnoseInput): Promise<ApiEngineResponse> {
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: 'Validating engine audio as WAV...',
  });

  const audioBytes = await fileUriToBytes(audioUri);
  if (!isWavBytes(audioBytes)) {
    throw new Error('Engine endpoint requires WAV audio (RIFF/WAVE). Please provide a WAV recording.');
  }

  const audioBase64 = bytesToBase64(audioBytes);

  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: 'Encoding WAV and sending to engine analyzer...',
  });

  const response = await fetch(`${API_BASE_URL}/engine`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audio_wav_base64: audioBase64,
      audio_data_url: `data:audio/wav;base64,${audioBase64}`,
      ...(baselinePath ? { baseline_path: baselinePath } : {}),
      engine_device: engineDevice,
      engine_top_windows: engineTopWindows,
      engine_thresh: engineThreshold,
      engine_with_prompts: engineWithPrompts,
      engine_include_all_windows: engineIncludeAllWindows,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Engine diagnoser error ${response.status}: ${text}`);
  }

  const payload = (await response.json()) as unknown;
  if (!isObject(payload) || !isObject(payload.engine_inference) || !isObject(payload.metadata)) {
    throw new Error('Engine diagnoser returned an unexpected payload');
  }
  const result = payload as ApiEngineResponse;

  const windowsAbove = result.engine_inference.novelty.windows_above_threshold;
  const anomalyLabel = result.engine_inference.novelty.is_anomalous_by_max ? 'anomaly detected' : 'no anomaly';
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: `Engine diagnosis complete: ${anomalyLabel}, ${windowsAbove} window(s) above threshold.`,
  });

  return result;
}

export type GenerateChecklistInput = {
  part: string;
  manualHint?: string;
  forceRegenerate?: boolean;
  onFeedStep?: (entry: AiFeedEntry) => void;
};

export async function generateChecklist({
  part,
  manualHint = 'GC',
  forceRegenerate = false,
  onFeedStep,
}: GenerateChecklistInput): Promise<void> {
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: `Preparing checklist for ${part}...`,
  });

  const response = await fetch(`${API_BASE_URL}/generate_checklist`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      part,
      manual_hint: manualHint,
      force_regenerate: forceRegenerate,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Checklist error ${response.status}: ${text}`);
  }

  const payload = await response.json();
  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: payload.created
      ? `Checklist ready (${payload.source_manual ?? 'manual'})`
      : 'Checklist already prepared',
  });
}
