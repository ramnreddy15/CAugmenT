// Fake API service for report generation
// Replace this with actual API calls when backend is ready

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
};
