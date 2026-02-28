// API service for report generation and Moondream vision

import * as FileSystem from 'expo-file-system/legacy';

const MOONDREAM_ENDPOINT = 'https://chargers-courtesy-tags-camping.trycloudflare.com/v1';
const DEFAULT_QUESTION = 'What do you see in this image?';

const FAKE_DELAY = 2000; // Simulate network delay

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

export const apiService = {
  generateReport: generateFakeReport,
  identifyParts: identifyParts,
  queryImageWithMoondream,
};

export { queryImageWithMoondream, MOONDREAM_ENDPOINT };
