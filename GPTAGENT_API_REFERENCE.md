# GPT Agent API Reference

All endpoints are served by `gptagent.py`.

- Default host/port: `0.0.0.0:8081` (configurable via CLI flags)
- Content-Type: `application/json`
- Primary method: `PUT` (except health check)

## Endpoints

1. `GET /health` - server liveness check
2. `PUT /generate_checklist` - create/reuse part-specific checklist prompt
3. `PUT /get_checklist` - alias of `/generate_checklist`
4. `PUT /image` - evaluate one image against checklist and update persistent state
5. `PUT /part-pick` - identify closest catalog part from an image
6. `PUT /engine` - run local engine-audio novelty inference (WAV only)
7. `PUT /final-checklist` - return final persistent checklist and generate filled PDF

## Common Error Response

```json
{
  "error": "string",
  "path": "/requested/path"
}
```

Notes:
- `400`: invalid input/body
- `404`: route not found
- `502`: upstream model request error
- `504`: subprocess timeout
- `500`: internal server error

---

## 1) GET /health

Brief description: simple health check.

Response schema:

```json
{
  "ok": true
}
```

---

## 2) PUT /generate_checklist (and /get_checklist)

Brief description: finds manual PDF under `checklists/<part>/`, extracts checklist items, and creates (or reuses) `generated_checklist_prompt.md`.

### Request JSON

```json
{
  "part": "hydraulic_excavator",
  "manual_hint": "GC",
  "force_regenerate": false,
  "openai_api_key": "sk-...",
  "openai_base_url": "https://api.openai.com/v1",
  "openai_small_model": "gpt-4o-mini",
  "small_model": "gpt-4o-mini",
  "max_retries": 3,
  "min_prompt_item_mentions": 12
}
```

Required:
- `part` (string)

### Response schema

```json
{
  "created": true,
  "part": "string",
  "prompt_path": "string",
  "source_manual": "string",
  "generator_model": "string",
  "prompt": "string",
  "example_prompt": "string",
  "metadata": {
    "reason": "string or null",
    "checklist_items_extracted": 0,
    "checklist_cache_hit": false,
    "prompt_cache_hit": false,
    "force_regenerate": false,
    "prompt_item_mentions": 0,
    "min_prompt_item_mentions": 0,
    "used_fallback_prompt": false,
    "persistent_checklist_reset": true,
    "preserved_inspector_notes": 0,
    "persistent_checklist_path": "string",
    "elapsed_ms": 0
  }
}
```

Notes:
- If a prompt already exists and `force_regenerate=false`, `created=false` and generation is skipped.

---

## 3) PUT /image

Brief description: runs image inspection with OpenAI vision, merges output into persistent checklist state, appends inspector notes, and returns adjudication + checklist fillout.

### Request JSON

```json
{
  "part": "hydraulic_excavator",
  "image_path": "/abs/path/image.jpg",
  "image_base64": "base64_or_data_url",
  "image_data_url": "data:image/jpeg;base64,...",

  "audio_path": "/abs/path/audio.wav",
  "audio_m4a_path": "/abs/path/audio.m4a",
  "audio_base64": "base64_or_data_url",
  "audio_m4a_base64": "base64_or_data_url",
  "audio_data_url": "data:audio/m4a;base64,...",
  "transcript": "optional direct transcript",

  "openai_api_key": "sk-...",
  "openai_base_url": "https://api.openai.com/v1",
  "openai_model": "gpt-4o",
  "image_detail": "auto",
  "model_image_max_side": 640,
  "model_image_jpeg_quality": 70,
  "max_retries": 3,

  "strict_mode": true,
  "pass_confidence_threshold": 0.6,

  "expert_enabled": true,
  "expert_module": "expert",
  "expert_model_path": "/abs/path/tiny_pass_fail_cnn.pth",
  "expert_threshold": 0.5,
  "expert_min_confidence_for_prompt": 0.6,

  "transcribe_mode": "fast-whisper",
  "whisper_model": "base",
  "whisper_device": "auto",
  "whisper_compute_type": "int8",
  "whisper_beam_size": 5,
  "whisper_best_of": 5,
  "whisper_language": "en",
  "whisper_vad_filter": true,
  "whisper_temperature": 0.0,
  "transcribe_command": "my_transcriber {audio_path}",

  "write_raw_payload_to_prompt_md": false,
  "prompt_log_path": "/abs/path/gpt_prompt.log"
}
```

Required:
- `part` (string)
- One image input: `image_path` or `image_base64` or `image_data_url`

### Response schema

```json
{
  "status": "PASS|FAIL|UNKNOWN",
  "score": 0,
  "checklist_code": "string",
  "checklist_item": "string",
  "checklist_definition": "string",
  "confidence": 0.0,
  "reason": "string",
  "inspector_directions": "string",
  "audio_transcript": "string or null",
  "detailed_description": "string",
  "hints": {
    "expert": {
      "enabled": true,
      "error": "string or null",
      "threshold": 0.5,
      "hint_status": "PASS|FAIL|UNKNOWN",
      "prob_pass": 0.0,
      "hint_confidence": 0.0
    }
  },
  "checklist_fillout": [
    {
      "checklist_code": "string",
      "checklist_item": "string",
      "checklist_definition": "string",
      "observed_evidence": "string",
      "status": "PASS|FAIL|UNKNOWN",
      "score": 0,
      "confidence": 0.0,
      "reason": "string",
      "recommended_action": "string"
    }
  ],
  "metadata": {
    "part": "string",
    "prompt_path": "string",
    "source_manual": "string",
    "checklist_items_extracted": 0,
    "prompt_cache_hit": false,
    "checklist_pdf_cache_hit": false,
    "checklist_loaded_from_state_items": false,
    "transcript_source": "provided|fast-whisper|command|command-fallback|null",
    "last_audio_path": "string or null",
    "audio_dump_error": "string or null",
    "request_dump_path": "string or null",
    "request_dump_error": "string or null",
    "openai_model": "string",
    "openai_base_url": "string",
    "image_detail": "string",
    "last_frame_jpg_path": "string",
    "model_image_resize": {
      "enabled": true,
      "max_side": 640,
      "jpeg_quality": 70,
      "applied": true
    },
    "original_image_data_url_len": 0,
    "model_image_data_url_len": 0,
    "persistent_checklist_path": "string",
    "persistent_checklist_summary": {
      "total_items": 0,
      "pass_count": 0,
      "fail_count": 0,
      "unknown_count": 0,
      "updated_items": 0,
      "pending_items": 0
    },
    "persistent_checklist_merge": {
      "updated_existing_items": 0,
      "appended_new_items": 0
    },
    "inspector_note_added": true,
    "inspector_notes_count": 0,
    "prompt_log_path": "string",
    "max_retries": 3,
    "expert_enabled": true,
    "expert_module": "string",
    "expert_model_path": "string",
    "expert_threshold": 0.5,
    "expert_min_confidence_for_prompt": 0.6,
    "expert_hint_used_in_prompt": true,
    "strict_mode": true,
    "pass_confidence_threshold": 0.6,
    "write_raw_payload_to_prompt_md": false,
    "timings_ms": {
      "total_ms": 0
    },
    "elapsed_ms": 0
  },
  "inspector_note": {
    "timestamp_utc": "string",
    "source": "string",
    "note": "string",
    "image_path": "string"
  }
}
```

---

## 4) PUT /part-pick

Brief description: creates image-derived physical profile and chooses top matching catalog entries from `cat_parts_all.jsonl` using an LLM full-catalog selector.

### Request JSON

```json
{
  "image_path": "/abs/path/part.jpg",
  "image_base64": "base64_or_data_url",
  "image_data_url": "data:image/jpeg;base64,...",

  "openai_api_key": "sk-...",
  "openai_base_url": "https://api.openai.com/v1",
  "openai_small_model": "gpt-4o-mini",
  "small_model": "gpt-4o-mini",
  "image_detail": "auto",
  "model_image_max_side": 640,
  "model_image_jpeg_quality": 70,
  "max_retries": 3,

  "catalog_jsonl_path": "/abs/path/cat_parts_all.jsonl",
  "catalog_characteristics_path": "/abs/path/cat_parts_characteristics.jsonl",
  "catalog_vectorstore_path": "/abs/path/.vectorstore/cat_parts_store.json",
  "catalog_candidate_limit": 240,
  "catalog_top_k": 3,

  "catalog_llm_pick_enabled": true,
  "catalog_llm_pick_model": "gpt-4o-mini",
  "catalog_llm_pick_full_catalog": true,
  "catalog_fallback_vector_pool_size": 25,
  "part_hint": "optional textual hint"
}
```

Required:
- One image input: `image_path` or `image_base64` or `image_data_url`

### Response schema

```json
{
  "physical_characteristics": "string",
  "color_signature": "string",
  "geometry_signature": "string",
  "material_signature": "string",
  "interface_signature": "string",
  "condition_signature": "string",
  "subsystem_context": "string",
  "distinctive_features": ["string"],
  "visual_keywords": ["string"],
  "retrieval_query": "string",
  "closest_part": {
    "part_number": "string",
    "part_name": "string",
    "url": "string",
    "category": "string",
    "short_desc": "string",
    "characteristics": "string"
  },
  "closest_part_name": "string",
  "closest_part_url": "string",
  "matches": [
    {
      "part_number": "string",
      "part_name": "string",
      "url": "string",
      "category": "string",
      "short_desc": "string",
      "characteristics": "string",
      "similarity": 0.0
    }
  ],
  "metadata": {
    "openai_base_url": "string",
    "openai_small_model": "string",
    "image_detail": "string",
    "catalog_jsonl_path": "string",
    "catalog_characteristics_path": "string or null",
    "catalog_vectorstore_path": "string",
    "catalog_candidate_limit": 240,
    "catalog_top_k": 3,
    "catalog_doc_count": 0,
    "catalog_characteristics_used_count": 0,
    "catalog_characteristics_source_path": "string or null",
    "catalog_vectorstore_cache_hit_memory": false,
    "catalog_vectorstore_cache_hit_disk": false,
    "catalog_vectorstore_rebuilt": false,
    "catalog_llm_pick_enabled": true,
    "catalog_llm_pick_model": "string",
    "catalog_llm_pick_strategy": "full_catalog_select",
    "catalog_llm_pick_pool_size": 25,
    "catalog_llm_pick_full_catalog": true,
    "catalog_llm_pick_candidate_count": 0,
    "catalog_llm_pick_used": true,
    "catalog_llm_pick_selected_indices": [1, 2, 3],
    "catalog_llm_pick_selected_index": 1,
    "catalog_llm_pick_confidence": 0.0,
    "catalog_llm_pick_reason": "string or null",
    "catalog_llm_pick_error": "string or null",
    "catalog_fallback_used": false,
    "catalog_fallback_vector_pool_size": 25,
    "catalog_fallback_vector_candidates": 0,
    "profile_error": "string or null",
    "model_image_resize": {
      "enabled": true,
      "max_side": 640,
      "jpeg_quality": 70,
      "applied": true
    },
    "original_image_data_url_len": 0,
    "model_image_data_url_len": 0,
    "matches_count": 0,
    "timings_ms": {
      "total_ms": 0
    },
    "elapsed_ms": 0
  }
}
```

---

## 5) PUT /engine

Brief description: runs local CLAP embedding + baseline novelty scoring on a WAV engine recording using `engine_inference.py` and returns anomaly-style inference details.

### Request JSON

```json
{
  "audio_path": "/abs/path/engine.wav",
  "audio_wav_path": "/abs/path/engine.wav",
  "audio_base64": "base64_or_data_url_for_wav",
  "audio_wav_base64": "base64_or_data_url_for_wav",
  "audio_data_url": "data:audio/wav;base64,...",

  "baseline_path": "/Users/neil/Development/eaglezero/baseline_3066t.npz",
  "engine_device": "auto",
  "engine_sr": 0,
  "engine_win_s": 0.0,
  "engine_hop_s": 0.0,
  "engine_whole_clip": false,
  "engine_top_windows": 3,
  "engine_thresh": 0.0,
  "engine_with_prompts": true,
  "engine_topk": 5,
  "engine_prompts_file": "/abs/path/prompts.txt",
  "engine_prompts": ["diesel engine idling smoothly", "deep metallic knocking sound from engine"],
  "engine_include_all_windows": false
}
```

Required:
- WAV audio via one of:
  - `audio_path` / `audio_wav_path`
  - `audio_base64` / `audio_wav_base64`
  - `audio_data_url`

### Response schema

```json
{
  "engine_inference": {
    "audio_path": "string",
    "baseline_path": "string",
    "device": "cpu|cuda",
    "duration_s": 0.0,
    "sample_rate_hz": 48000,
    "windowing": {
      "whole_clip": false,
      "win_s": 4.0,
      "hop_s": 2.0,
      "window_count": 0
    },
    "novelty": {
      "min": 0.0,
      "mean": 0.0,
      "max": 0.0,
      "threshold": 0.0,
      "windows_above_threshold": 0,
      "is_anomalous_by_max": false
    },
    "top_windows": [
      {
        "window_index": 0,
        "start_s": 0.0,
        "end_s": 4.0,
        "score": 0.0,
        "cluster": 0,
        "above_threshold": false
      }
    ],
    "whole_clip_descriptions": [
      {
        "label": "string",
        "similarity": 0.0
      }
    ],
    "top_window_descriptions": [
      {
        "window_index": 0,
        "start_s": 0.0,
        "end_s": 4.0,
        "score": 0.0,
        "descriptions": [
          {
            "label": "string",
            "similarity": 0.0
          }
        ]
      }
    ],
    "prompts_used_count": 0,
    "all_windows": [
      {
        "window_index": 0,
        "start_s": 0.0,
        "end_s": 4.0,
        "score": 0.0,
        "cluster": 0
      }
    ]
  },
  "metadata": {
    "endpoint": "/engine",
    "audio_source": "path|audio_data_url|audio_wav_base64|audio_base64|null",
    "baseline_path": "string",
    "engine_device": "auto|cpu|cuda",
    "engine_with_prompts": true,
    "engine_include_all_windows": false,
    "elapsed_ms": 0,
    "timings_ms": {
      "total_ms": 0
    }
  }
}
```

Notes:
- Endpoint validates WAV header (`RIFF`/`WAVE`) and rejects non-WAV input.
- `all_windows` is present only when `engine_include_all_windows=true`.

---

## 6) PUT /final-checklist

Brief description: returns the persistent checklist state (`persistent_checklist_state.json`) and optionally generates a filled PDF via `pdfmaker.py`.

### Request JSON

```json
{
  "part": "hydraulic_excavator",
  "manual_hint": "GC",
  "generate_pdf": true,
  "pdf_template_path": "/abs/path/safety_fillable.pdf",
  "pdf_output_path": "/abs/path/checklists/hydraulic_excavator/final_checklist_filled.pdf",
  "inspector_name": "AI Inspector",
  "serial_number": "ABC123",
  "machine_hours": "2450"
}
```

Required:
- `part` (string)

### Response schema

```json
{
  "part": "string",
  "source_manual": "string",
  "persistent_checklist_path": "string",
  "created_now": false,
  "pdf_generated": true,
  "filled_pdf_path": "string or null",
  "executive_summary": "string",
  "summary": {
    "total_items": 0,
    "pass_count": 0,
    "fail_count": 0,
    "unknown_count": 0,
    "updated_items": 0,
    "pending_items": 0
  },
  "inspector_note_section": {
    "title": "Inspector Note",
    "count": 0,
    "notes": [
      {
        "timestamp_utc": "string",
        "source": "string",
        "note": "string",
        "image_path": "string"
      }
    ]
  },
  "inspector_notes": [
    {
      "timestamp_utc": "string",
      "source": "string",
      "note": "string",
      "image_path": "string"
    }
  ],
  "items": [
    {
      "id": 1,
      "checklist_code": "string",
      "checklist_item": "string",
      "checklist_definition": "string",
      "section": "string",
      "status": "PASS|FAIL|UNKNOWN",
      "score": 0,
      "confidence": 0.0,
      "reason": "string",
      "observed_evidence": "string",
      "recommended_action": "string",
      "updates": 0,
      "last_updated_utc": "string or null"
    }
  ],
  "metadata": {
    "updated_at_utc": "string",
    "generate_pdf": true,
    "pdf_template_path": "string",
    "pdf_output_path": "string",
    "pdf_generation_error": "string or null",
    "pdf_generation_ms": 0,
    "pdfmaker_stdout": "string or null",
    "elapsed_ms": 0
  }
}
```
