export type Severity = 'Unknown' | 'Normal' | 'Monitor' | 'Critical';
export type OverallStatus = 'Passed' | 'Failed';
export type ApiStatus = 'PASS' | 'FAIL' | 'UNKNOWN';

export type FinalChecklistSummary = {
  totalItems: number;
  passCount: number;
  failCount: number;
  unknownCount: number;
  updatedItems: number;
  pendingItems: number;
};

export type FinalChecklistInspectorNote = {
  timestampUtc: string;
  source: string;
  note: string;
  imagePath?: string;
};

export type FinalChecklistMetadata = {
  updatedAtUtc: string | null;
  generatePdf: boolean;
  pdfTemplatePath: string;
  pdfOutputPath: string;
  pdfGenerationError: string | null;
  pdfGenerationMs: number;
  pdfmakerStdout: string | null;
  elapsedMs: number;
};

export type FinalChecklistSnapshot = {
  part: string;
  sourceManual: string;
  persistentChecklistPath: string;
  createdNow: boolean;
  pdfGenerated: boolean;
  filledPdfPath: string | null;
  executiveSummary: string;
  summary: FinalChecklistSummary;
  inspectorNoteSection: {
    title: string;
    count: number;
    notes: FinalChecklistInspectorNote[];
  };
  inspectorNotes: FinalChecklistInspectorNote[];
  metadata: FinalChecklistMetadata;
};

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
  updates?: number;
  lastUpdatedUtc?: string | null;
  section?: string;
};

export type InspectionReport = {
  machineId: string;
  machineLabel: string;
  inspectedAt: string;
  overallStatus: OverallStatus;
  overallScore: number;
  anomalies: Anomaly[];
  finalChecklist: FinalChecklistSnapshot | null;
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

export type ApiFinalChecklistItem = {
  id: number;
  checklist_code: string;
  checklist_item: string;
  checklist_definition: string;
  section: string;
  status: ApiStatus;
  score: number;
  confidence: number;
  reason: string;
  observed_evidence: string;
  recommended_action: string;
  updates: number;
  last_updated_utc: string | null;
};

export type ApiFinalChecklistResponse = {
  part: string;
  source_manual: string;
  persistent_checklist_path: string;
  created_now: boolean;
  pdf_generated: boolean;
  filled_pdf_path: string | null;
  executive_summary: string;
  summary: {
    total_items: number;
    pass_count: number;
    fail_count: number;
    unknown_count: number;
    updated_items: number;
    pending_items: number;
  };
  inspector_note_section: {
    title: string;
    count: number;
    notes: {
      timestamp_utc: string;
      source: string;
      note: string;
      image_path?: string;
    }[];
  };
  inspector_notes: {
    timestamp_utc: string;
    source: string;
    note: string;
    image_path?: string;
  }[];
  items: ApiFinalChecklistItem[];
  metadata: {
    updated_at_utc: string | null;
    generate_pdf: boolean;
    pdf_template_path: string;
    pdf_output_path: string;
    pdf_generation_error: string | null;
    pdf_generation_ms: number;
    pdfmaker_stdout: string | null;
    elapsed_ms: number;
  };
};

export type ApiPartPickMatch = {
  part_number: string;
  part_name: string;
  url: string;
  category: string;
  short_desc: string;
  characteristics: string;
  similarity: number;
};

export type ApiPartPickResponse = {
  physical_characteristics: string;
  color_signature: string;
  geometry_signature: string;
  material_signature: string;
  interface_signature: string;
  condition_signature: string;
  subsystem_context: string;
  distinctive_features: string[];
  visual_keywords: string[];
  retrieval_query: string;
  closest_part: Omit<ApiPartPickMatch, 'similarity'>;
  closest_part_name: string;
  closest_part_url: string;
  matches: ApiPartPickMatch[];
  metadata: {
    openai_base_url: string;
    openai_small_model: string;
    image_detail: string;
    catalog_jsonl_path: string;
    catalog_characteristics_path: string | null;
    catalog_vectorstore_path: string;
    catalog_candidate_limit: number;
    catalog_top_k: number;
    catalog_doc_count: number;
    catalog_characteristics_used_count: number;
    catalog_characteristics_source_path: string | null;
    catalog_vectorstore_cache_hit_memory: boolean;
    catalog_vectorstore_cache_hit_disk: boolean;
    catalog_vectorstore_rebuilt: boolean;
    catalog_llm_pick_enabled: boolean;
    catalog_llm_pick_model: string;
    catalog_llm_pick_strategy: string;
    catalog_llm_pick_pool_size: number;
    catalog_llm_pick_full_catalog: boolean;
    catalog_llm_pick_candidate_count: number;
    catalog_llm_pick_used: boolean;
    catalog_llm_pick_selected_indices: number[];
    catalog_llm_pick_selected_index: number;
    catalog_llm_pick_confidence: number;
    catalog_llm_pick_reason: string | null;
    catalog_llm_pick_error: string | null;
    catalog_fallback_used: boolean;
    catalog_fallback_vector_pool_size: number;
    catalog_fallback_vector_candidates: number;
    profile_error: string | null;
    model_image_resize: {
      enabled: boolean;
      max_side: number;
      jpeg_quality: number;
      applied: boolean;
    };
    original_image_data_url_len: number;
    model_image_data_url_len: number;
    matches_count: number;
    timings_ms: {
      total_ms: number;
    };
    elapsed_ms: number;
  };
};

export type ApiEngineWindow = {
  window_index: number;
  start_s: number;
  end_s: number;
  score: number;
  cluster?: number;
  above_threshold?: boolean;
};

export type ApiEngineDescription = {
  label: string;
  similarity: number;
};

export type ApiEngineResponse = {
  engine_inference: {
    audio_path: string;
    baseline_path: string;
    device: 'cpu' | 'cuda';
    duration_s: number;
    sample_rate_hz: number;
    windowing: {
      whole_clip: boolean;
      win_s: number;
      hop_s: number;
      window_count: number;
    };
    novelty: {
      min: number;
      mean: number;
      max: number;
      threshold: number;
      windows_above_threshold: number;
      is_anomalous_by_max: boolean;
    };
    top_windows: ApiEngineWindow[];
    whole_clip_descriptions: ApiEngineDescription[];
    top_window_descriptions: Array<{
      window_index: number;
      start_s: number;
      end_s: number;
      score: number;
      descriptions: ApiEngineDescription[];
    }>;
    prompts_used_count: number;
    all_windows?: ApiEngineWindow[];
  };
  metadata: {
    endpoint: '/engine';
    audio_source: string | null;
    baseline_path: string;
    engine_device: 'auto' | 'cpu' | 'cuda';
    engine_with_prompts: boolean;
    engine_include_all_windows: boolean;
    elapsed_ms: number;
    timings_ms: {
      total_ms: number;
    };
  };
};
