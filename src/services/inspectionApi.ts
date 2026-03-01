import { File } from 'expo-file-system';
import {
  AiFeedEntry,
  Anomaly,
  ApiChecklistFilloutItem,
  ApiInspectionResult,
  Severity,
} from '@/types/inspection';

const API_BASE_URL = 'https://rogers-arbitrary-til-wrapped.trycloudflare.com';

const nextId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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
  const items = extractChecklistFillout(payload);

  onFeedStep?.({
    id: nextId(),
    role: 'system',
    text: `Final checklist received (${items.length} item${items.length === 1 ? '' : 's'})`,
  });

  const payloadObj =
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const overallStatusRaw =
    payloadObj && typeof payloadObj.overall_status === 'string'
      ? payloadObj.overall_status.toUpperCase()
      : null;
  const overallStatus =
    overallStatusRaw === 'FAIL' || overallStatusRaw === 'FAILED'
      ? 'Failed'
      : overallStatusRaw === 'PASS' || overallStatusRaw === 'PASSED'
        ? 'Passed'
        : undefined;
  const overallScore =
    payloadObj && typeof payloadObj.overall_score === 'number'
      ? payloadObj.overall_score
      : undefined;

  return {
    anomalies: items.map(checklistItemToAnomaly),
    overallStatus,
    overallScore,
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

  const file = new File(imageUri);
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const base64 = btoa(binary);

  let audioPayload: Record<string, unknown> = {};
  if (audioUri) {
    const normalizedAudioPath = audioUri.startsWith('file://')
      ? audioUri.slice('file://'.length)
      : audioUri;
    const ext = (audioUri.split('.').pop() || '').toLowerCase();
    const audioMime =
      ext === 'wav'
        ? 'audio/wav'
        : ext === 'm4a'
          ? 'audio/mp4'
          : ext === 'mp3'
            ? 'audio/mpeg'
            : ext === 'aac'
              ? 'audio/aac'
              : ext === 'caf'
                ? 'audio/x-caf'
                : 'application/octet-stream';

    try {
      const audioFile = new File(audioUri);
      const audioBuffer = await audioFile.arrayBuffer();
      const audioBytes = new Uint8Array(audioBuffer);
      let audioBinary = '';
      for (let i = 0; i < audioBytes.length; i++) {
        audioBinary += String.fromCharCode(audioBytes[i]!);
      }
      const audioBase64 = btoa(audioBinary);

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
      image_path: imageUri,
      image_base64: base64,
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
