# GPT Agent API Reference

All endpoints are served by `gptagent.py`.

- Default bind: `0.0.0.0:8081` (configurable via CLI flags)
- Content-Type: `application/json`
- Primary method: PUT (except health check)

## Error Responses

All endpoints return errors in the following format:

```json
{
  "error": "string",
  "path": "/requested/path"
}
```

Status codes: 400 (invalid input), 404 (route not found), 500 (internal error), 502 (upstream model error), 504 (subprocess timeout).

---

## GET /health

Server liveness check.

**Response:**

```json
{ "ok": true }
```

---

## PUT /generate_checklist

Locates the equipment PDF manual under `checklists/<part>/`, extracts checklist items, and generates (or reuses) a tailored LLM evaluation prompt at `generated_checklist_prompt.md`.

**Required parameters:**

| Field | Type | Description |
|---|---|---|
| `part` | string | Machine part identifier (e.g., `hydraulic_excavator`) |

**Optional parameters:**

| Field | Type | Default | Description |
|---|---|---|---|
| `manual_hint` | string | -- | Hint to select the correct manual PDF |
| `force_regenerate` | boolean | false | Force regeneration even if a cached prompt exists |
| `openai_api_key` | string | -- | OpenAI API key |
| `openai_small_model` | string | `gpt-4o-mini` | Model used for checklist extraction |
| `max_retries` | integer | 3 | Maximum LLM call retries |
| `min_prompt_item_mentions` | integer | 12 | Minimum checklist item references required in prompt |

**Response:**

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

If a prompt already exists and `force_regenerate` is false, `created` is false and generation is skipped.

---

## PUT /image

Evaluates a single frame against the checklist using GPT-4o Vision, merges the result into persistent checklist state, and returns the adjudication with checklist fillout.

**Required parameters:**

| Field | Type | Description |
|---|---|---|
| `part` | string | Machine part identifier |
| image input | string | One of: `image_path`, `image_base64`, or `image_data_url` |

**Optional parameters:**

| Field | Type | Default | Description |
|---|---|---|---|
| `audio_path` | string | -- | Path to audio file for transcription |
| `audio_m4a_path` | string | -- | Path to M4A audio file |
| `audio_base64` | string | -- | Base64-encoded audio |
| `audio_data_url` | string | -- | Data URL encoded audio |
| `transcript` | string | -- | Pre-computed transcript (skips transcription) |
| `openai_model` | string | `gpt-4o` | Vision model for adjudication |
| `image_detail` | string | `auto` | OpenAI image detail level |
| `model_image_max_side` | integer | 640 | Max image dimension before compression |
| `model_image_jpeg_quality` | integer | 70 | JPEG quality for compressed image |
| `strict_mode` | boolean | true | Enforce strict scoring thresholds |
| `pass_confidence_threshold` | float | 0.6 | Minimum confidence to accept a PASS |
| `expert_enabled` | boolean | true | Enable CNN expert hint |
| `expert_model_path` | string | -- | Path to CNN model weights |
| `expert_threshold` | float | 0.5 | CNN binary classification threshold |
| `transcribe_mode` | string | `fast-whisper` | Transcription backend |
| `whisper_model` | string | `base` | Whisper model size |
| `whisper_device` | string | `auto` | Compute device (`auto`, `cpu`, `cuda`) |
| `whisper_compute_type` | string | `int8` | CTranslate2 compute type |

**Response:**

```json
{
  "status": "PASS | FAIL | UNKNOWN",
  "score": 0,
  "checklist_code": "string",
  "checklist_item": "string",
  "checklist_definition": "string",
  "confidence": 0.0,
  "reason": "string",
  "inspector_directions": "string or null",
  "audio_transcript": "string or null",
  "detailed_description": "string",
  "hints": {
    "expert": {
      "enabled": true,
      "error": "string or null",
      "threshold": 0.5,
      "hint_status": "PASS | FAIL | UNKNOWN",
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
      "status": "PASS | FAIL | UNKNOWN",
      "score": 0,
      "confidence": 0.0,
      "reason": "string",
      "recommended_action": "string"
    }
  ],
  "inspector_note": {
    "timestamp_utc": "string",
    "source": "string",
    "note": "string",
    "image_path": "string"
  },
  "metadata": { ... }
}
```

---

## PUT /part-pick

Generates an image-derived physical profile and selects the top matching catalog entries from `cat_parts_all.jsonl` using an LLM full-catalog selector.

**Required parameters:**

| Field | Type | Description |
|---|---|---|
| image input | string | One of: `image_path`, `image_base64`, or `image_data_url` |

**Optional parameters:**

| Field | Type | Default | Description |
|---|---|---|---|
| `openai_small_model` | string | `gpt-4o-mini` | Model for physical profiling |
| `catalog_candidate_limit` | integer | 240 | Maximum vector retrieval candidates |
| `catalog_top_k` | integer | 3 | Number of top matches to return |
| `catalog_llm_pick_enabled` | boolean | true | Enable LLM ranking pass |
| `catalog_llm_pick_full_catalog` | boolean | true | Use full catalog for LLM selection |
| `part_hint` | string | -- | Optional textual hint to guide matching |

**Response:**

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
  "metadata": { ... }
}
```

---

## PUT /engine

Runs CLAP embedding extraction and baseline novelty scoring on a WAV engine recording.

**Required parameters:**

| Field | Type | Description |
|---|---|---|
| WAV audio input | string | One of: `audio_path`, `audio_wav_path`, `audio_base64`, `audio_wav_base64`, or `audio_data_url` |

The endpoint validates the RIFF/WAVE header and rejects non-WAV input.

**Optional parameters:**

| Field | Type | Default | Description |
|---|---|---|---|
| `baseline_path` | string | -- | Path to baseline acoustic tensor (.npz) |
| `engine_device` | string | `auto` | Compute device |
| `engine_win_s` | float | 4.0 | Window duration in seconds |
| `engine_hop_s` | float | 2.0 | Hop duration in seconds |
| `engine_whole_clip` | boolean | false | Analyze entire clip as single window |
| `engine_top_windows` | integer | 3 | Number of top anomalous windows to return |
| `engine_thresh` | float | -- | Novelty score threshold |
| `engine_with_prompts` | boolean | true | Include CLAP text prompt descriptions |
| `engine_topk` | integer | 5 | Top-k prompt descriptions per window |
| `engine_include_all_windows` | boolean | false | Include all windows in response |

**Response:**

```json
{
  "engine_inference": {
    "audio_path": "string",
    "baseline_path": "string",
    "device": "cpu | cuda",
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
      { "label": "string", "similarity": 0.0 }
    ],
    "top_window_descriptions": [
      {
        "window_index": 0,
        "start_s": 0.0,
        "end_s": 4.0,
        "score": 0.0,
        "descriptions": [
          { "label": "string", "similarity": 0.0 }
        ]
      }
    ]
  },
  "metadata": { ... }
}
```

---

## PUT /final-checklist

Returns the persistent checklist state and optionally generates a filled safety PDF.

**Required parameters:**

| Field | Type | Description |
|---|---|---|
| `part` | string | Machine part identifier |

**Optional parameters:**

| Field | Type | Default | Description |
|---|---|---|---|
| `generate_pdf` | boolean | true | Generate filled PDF |
| `pdf_template_path` | string | -- | Path to fillable PDF template |
| `pdf_output_path` | string | -- | Output path for filled PDF |
| `inspector_name` | string | `AI Inspector` | Inspector name for PDF |
| `serial_number` | string | -- | Machine serial number |
| `machine_hours` | string | -- | Machine hours reading |

**Response:**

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
  "items": [
    {
      "id": 1,
      "checklist_code": "string",
      "checklist_item": "string",
      "checklist_definition": "string",
      "section": "string",
      "status": "PASS | FAIL | UNKNOWN",
      "score": 0,
      "confidence": 0.0,
      "reason": "string",
      "observed_evidence": "string",
      "recommended_action": "string",
      "updates": 0,
      "last_updated_utc": "string or null"
    }
  ],
  "metadata": { ... }
}
```
