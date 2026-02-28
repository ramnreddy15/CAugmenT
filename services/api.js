// API service for report generation and Moondream vision

import * as FileSystem from 'expo-file-system/legacy';

const MOONDREAM_ENDPOINT = 'https://chargers-courtesy-tags-camping.trycloudflare.com/v1';
const STRUCTURED_INSPECT_BASE_URL = 'https://another-restrictions-stream-hartford.trycloudflare.com';
const DEFAULT_MOONDREAM_INTERNAL_ENDPOINT = 'http://127.0.0.1:2021/v1';
const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const DEFAULT_QUESTION = 'What do you see in this image?';
const DEFAULT_AUDIO_QUESTION = 'Transcribe and summarize this recording.';

const FAKE_DELAY = 2000; // Simulate network delay
const CAT_LOADING_LINES = [
  'Analyzing structural integrity...',
  'Cross-referencing Cat standard DB...',
  'Verifying component tolerance bands...',
];

const generateFakeReport = async (photos, metadata) => {
  // Simulate API delay
  await new Promise(resolve => setTimeout(resolve, FAKE_DELAY));

  // Generate fake inspection report
  const issues = [
    {
      id: 1,
      type: 'safety',
      severity: 'high',
      title: 'Hydraulic Leak Detected',
      description: 'Visible hydraulic fluid leak detected near the main cylinder. Immediate attention required.',
      location: 'Front loader assembly',
      recommendation: 'Inspect hydraulic lines and seals. Replace damaged components before operation.',
      confidence: 0.92,
    },
    {
      id: 2,
      type: 'maintenance',
      severity: 'medium',
      title: 'Wear on Tracks',
      description: 'Moderate wear observed on track pads. Monitor closely for further deterioration.',
      location: 'Undercarriage',
      recommendation: 'Schedule track pad replacement within next 200 operating hours.',
      confidence: 0.85,
    },
    {
      id: 3,
      type: 'safety',
      severity: 'low',
      title: 'Minor Paint Damage',
      description: 'Surface paint damage detected. No structural concerns identified.',
      location: 'Cab exterior',
      recommendation: 'Touch up paint to prevent rust formation.',
      confidence: 0.78,
    },
  ];

  const parts = [
    {
      id: 1,
      partNumber: 'CAT-12345-ABC',
      name: 'Hydraulic Seal Kit',
      fitment: 0.95,
      description: 'Complete seal kit for main hydraulic cylinder',
      price: '$245.00',
      availability: 'In Stock',
    },
    {
      id: 2,
      partNumber: 'CAT-67890-XYZ',
      name: 'Track Pad Set',
      fitment: 0.88,
      description: 'Heavy-duty track pads for excavator undercarriage',
      price: '$1,250.00',
      availability: '2-3 Days',
    },
  ];

  const summary = {
    overallStatus: 'needs_attention',
    totalIssues: issues.length,
    criticalIssues: issues.filter(i => i.severity === 'high').length,
    inspectionDate: new Date().toISOString(),
    equipmentModel: metadata?.equipmentModel || 'CAT 320 Excavator',
    operatorName: metadata?.operatorName || 'Field Inspector',
    location: metadata?.location || 'Construction Site A',
  };

  return {
    id: `report-${Date.now()}`,
    summary,
    issues,
    parts,
    photos: photos.map((photo, index) => ({
      id: `photo-${index}`,
      uri: photo.uri,
      timestamp: photo.timestamp || new Date().toISOString(),
      analysis: `Photo ${index + 1} analysis: ${issues[index % issues.length]?.title || 'No issues detected'}`,
    })),
    aiInsights: {
      efficiencyScore: 78,
      safetyScore: 65,
      recommendations: [
        'Schedule immediate maintenance for hydraulic system',
        'Monitor track wear progression weekly',
        'Consider preventive maintenance program',
      ],
    },
  };
};

/**
 * Send an image to the Moondream endpoint and get a text answer.
 * Uses the same format as the Python script: image + question -> { answer }.
 * @param {string} imageUri - Local file URI of the image
 * @param {string} [question] - Question to ask (default: "What do you see in this image?")
 * @returns {Promise<{ answer?: string, request_id?: string, error?: string }>}
 */
const queryImageWithMoondream = async (imageUri, question = DEFAULT_QUESTION) => {
  try {
    const base64 = await FileSystem.readAsStringAsync(imageUri, {
      encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
    });
    const ext = (imageUri.split('.').pop() || 'jpg').toLowerCase();
    const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
    const imageUrl = `data:${mime};base64,${base64}`;

    const res = await fetch(`${MOONDREAM_ENDPOINT}/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: imageUrl, question }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { error: data.error || data.message || `Request failed: ${res.status}`, answer: null };
    }
    return { answer: data.answer ?? null, request_id: data.request_id };
  } catch (e) {
    return { error: e.message || 'Failed to query image', answer: null };
  }
};

/**
 * Send an audio clip to the same backend and get a text answer.
 * @param {string} audioUri - Local file URI of the recording
 * @param {string} [question] - Prompt to ask about the recording
 * @returns {Promise<{ answer?: string, request_id?: string, error?: string }>}
 */
const queryAudioWithMoondream = async (
  audioUri,
  question = DEFAULT_AUDIO_QUESTION
) => {
  try {
    const base64 = await FileSystem.readAsStringAsync(audioUri, {
      encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
    });
    const ext = (audioUri.split('.').pop() || 'm4a').toLowerCase();
    const mime =
      ext === 'wav'
        ? 'audio/wav'
        : ext === 'mp3'
          ? 'audio/mpeg'
          : ext === 'aac'
            ? 'audio/aac'
            : ext === 'caf'
              ? 'audio/x-caf'
              : 'audio/mp4';
    const audioUrl = `data:${mime};base64,${base64}`;

    const res = await fetch(`${MOONDREAM_ENDPOINT}/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_url: audioUrl, question }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { error: data.error || data.message || `Request failed: ${res.status}`, answer: null };
    }

    const answer = data.answer ?? data.transcript ?? data.text ?? null;
    return { answer, request_id: data.request_id };
  } catch (e) {
    return { error: e.message || 'Failed to query audio', answer: null };
  }
};

/**
 * Request structured inspection output from the /inspect API.
 * The backend accepts either image_path or audio_path plus model endpoint settings.
 * @param {{imageUri?: string, audioUri?: string, moondreamEndpoint?: string, ollamaBaseUrl?: string}} params
 * @returns {Promise<{ data?: object, error?: string }>}
 */
const inspectStructuredMedia = async ({
  imageUri,
  audioUri,
  moondreamEndpoint = DEFAULT_MOONDREAM_INTERNAL_ENDPOINT,
  ollamaBaseUrl = DEFAULT_OLLAMA_BASE_URL,
}) => {
  try {
    const body = {
      moondream_endpoint: moondreamEndpoint,
      ollama_base_url: ollamaBaseUrl,
    };

    if (imageUri) {
      const isServerAbsolutePath =
        imageUri.startsWith('/') && !imageUri.startsWith('//');

      if (isServerAbsolutePath) {
        body.image_path = imageUri;
      } else {
        const base64 = await FileSystem.readAsStringAsync(imageUri, {
          encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
        });
        const ext = (imageUri.split('.').pop() || 'jpg').toLowerCase();
        const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
        body.image_data_url = `data:${mime};base64,${base64}`;
      }
    }

    if (audioUri) {
      body.audio_path = audioUri;
    }

    const res = await fetch(`${STRUCTURED_INSPECT_BASE_URL}/inspect`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { error: data.error || data.message || `Request failed: ${res.status}` };
    }

    return { data };
  } catch (e) {
    return { error: e.message || 'Failed to request structured inspection' };
  }
};

const identifyParts = async (photo) => {
  await new Promise(resolve => setTimeout(resolve, 1500));

  return [
    {
      partNumber: 'CAT-12345-ABC',
      name: 'Hydraulic Seal Kit',
      fitment: 0.95,
      confidence: 0.92,
      description: 'Complete seal kit for main hydraulic cylinder',
    },
    {
      partNumber: 'CAT-67890-XYZ',
      name: 'Track Pad Set',
      fitment: 0.88,
      confidence: 0.85,
      description: 'Heavy-duty track pads for excavator undercarriage',
    },
    {
      partNumber: 'CAT-11111-DEF',
      name: 'Cylinder Rod',
      fitment: 0.72,
      confidence: 0.68,
      description: 'Replacement cylinder rod assembly',
    },
  ];
};

/**
 * Hackathon-safe wizard-of-oz inspection flow.
 * Captures transcript + image metadata and returns Cat-style JSON.
 * @param {{ transcript: string, imageUri?: string, onStatus?: (message: string) => void }} params
 */
const runMockInspectionTurn = async ({ transcript, imageUri, onStatus }) => {
  try {
    for (const line of CAT_LOADING_LINES) {
      onStatus?.(line);
      await new Promise((resolve) => setTimeout(resolve, 700));
    }

    const lowerTranscript = String(transcript || '').toLowerCase();
    const mentionsStep = lowerTranscript.includes('step');

    const anomalies = [
      {
        component: mentionsStep ? 'Lower Step' : 'Mirrors',
        severity: mentionsStep ? 'Critical' : 'Normal',
        description: mentionsStep
          ? 'Bent inward compromising safe access.'
          : 'No cracks or visibility issues observed.',
        recommended_action: mentionsStep ? 'Immediate replacement' : 'Continue monitoring',
        partMatch: mentionsStep ? '4T-0522' : null,
        dealer: mentionsStep ? 'Ziegler Cat' : null,
        imageUri: imageUri || null,
      },
    ];

    return {
      data: {
        machineId: '320-EXC-04',
        overallStatus: mentionsStep ? 'Failed' : 'Passed',
        anomalies,
        inspectedAt: new Date().toISOString(),
      },
    };
  } catch (e) {
    return { error: e.message || 'Failed to run mock inspection turn' };
  }
};

export const apiService = {
  generateReport: generateFakeReport,
  identifyParts: identifyParts,
  queryImageWithMoondream,
  queryAudioWithMoondream,
  inspectStructuredMedia,
  runMockInspectionTurn,
};

export {
  queryImageWithMoondream,
  queryAudioWithMoondream,
  inspectStructuredMedia,
  runMockInspectionTurn,
  MOONDREAM_ENDPOINT,
};
