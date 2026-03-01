#!/usr/bin/env python3
"""Local inspection server using Ollama + Moondream.

Endpoints (PUT JSON):
1) /generate_checklist (alias: /get_checklist)
   - Input: {"part": "hydraulic_excavator", "manual_hint": "GC" (optional)}
   - Behavior: find checklist manual PDF in checklists/<part>/, generate (or reuse)
     a markdown prompt, and initialize persistent checklist state.

2) /image
   - Input: image + part + optional transcript/audio.
   - Behavior: get detailed image description from Moondream, run local Ollama
     adjudication against the checklist prompt, and merge checklist fillout into
     persistent state.

3) /final-checklist
   - Input: {"part": "..."}
   - Behavior: return persistent checklist state and optional filled PDF.

Backwards compatibility:
- PUT / routes to /image.

Common image input (required for /image):
- one of image_path | image_base64 | image_data_url

Common audio input (optional for /image):
- transcript OR audio_path/audio_base64/audio_data_url/audio_m4a_base64
  (transcribed via fast-whisper when available, else command mode).
"""

from __future__ import annotations

import argparse
import base64
import difflib
import json
import mimetypes
import os
import re
import shlex
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import requests


CHECKLIST_SECTIONS = {
    "FROM THE GROUND",
    "ENGINE COMPARTMENT",
    "ON THE MACHINE, OUTSIDE THE CAB",
    "INSIDE THE CAB",
}

STATUS_MAP = {
    "PASS": "PASS",
    "OK": "PASS",
    "NORMAL": "PASS",
    "GOOD": "PASS",
    "FAIL": "FAIL",
    "FAILED": "FAIL",
    "MONITOR": "UNKNOWN",
    "UNKNOWN": "UNKNOWN",
    "UNCERTAIN": "UNKNOWN",
    "N/A": "UNKNOWN",
    "NA": "UNKNOWN",
}

DEFAULT_PROMPT_FILENAME = "generated_checklist_prompt.md"
DEFAULT_CHECKLIST_STATE_FILENAME = "persistent_checklist_state.json"
DEFAULT_MOONDREAM_QUESTION = "Give a detailed description of this image."
DEFAULT_WHISPER_MODEL = "base"
DEFAULT_WHISPER_DEVICE = "auto"
DEFAULT_WHISPER_COMPUTE_TYPE = "int8"

PROMPT_EXAMPLE_TEMPLATE = """# Caterpillar Inspection Prompt (Local)

## Goal
Analyze one machine image and determine the closest checklist item, then judge PASS/FAIL/UNKNOWN.

## Checklist Context
Use the provided checklist entries and definitions. Match to exactly one best item.

## Evaluation Rules
1. First, produce a detailed visual description of visible parts and condition.
2. Match the image to the single closest checklist entry.
3. Evaluate that entry's definition using visual evidence only.
4. If evidence is insufficient or part is not fully visible, output UNKNOWN.
5. Provide checklist_fillout entries for any additional visible/relevant items.

## Severity Rules
- If a clearly unsafe condition is visible (major crack, leak, missing hardware, severe corrosion, severe wear), return FAIL.
- Rust/corrosion on the matched item should bias strongly to FAIL.
- Do not mark PASS unless visual evidence is clear.

## Required Output (JSON only)
{
  "detailed_description": "string",
  "checklist_code": "string",
  "checklist_item": "string",
  "checklist_definition": "string",
  "status": "PASS|FAIL|UNKNOWN",
  "score": 0,
  "confidence": 0.0,
  "reason": "string",
  "inspector_directions": "string",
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
  ]
}
"""

_WHISPER_MODEL_CACHE: dict[str, Any] = {}


@dataclass
class ServerConfig:
    host: str
    port: int
    ollama_base_url: str
    ollama_model: str
    ollama_small_model: str
    moondream_endpoint: str
    checklist_root: Path
    request_timeout_s: int


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run local Ollama + Moondream inspection server")
    parser.add_argument("--host", default="0.0.0.0", help="Bind host")
    parser.add_argument("--port", type=int, default=8080, help="Bind port")
    parser.add_argument(
        "--ollama-base-url",
        default=os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434"),
        help="Ollama API base URL",
    )
    parser.add_argument(
        "--ollama-model",
        default=os.getenv("OLLAMA_MODEL", "lfm2.5-thinking"),
        help="Main Ollama model for /image",
    )
    parser.add_argument(
        "--ollama-small-model",
        default=os.getenv("OLLAMA_SMALL_MODEL", "lfm2.5-thinking"),
        help="Smaller Ollama model for /generate_checklist",
    )
    parser.add_argument(
        "--moondream-endpoint",
        default=os.getenv("MOONDREAM_ENDPOINT", "http://127.0.0.1:2021/v1"),
        help="Moondream Station endpoint (expects /query route under this base)",
    )
    parser.add_argument(
        "--checklist-root",
        default=os.getenv("CHECKLIST_ROOT", "checklists"),
        help="Root folder containing checklists/<part>/ subdirectories",
    )
    parser.add_argument(
        "--request-timeout",
        type=int,
        default=180,
        help="HTTP timeout in seconds for model/tool calls",
    )
    return parser.parse_args()


def _utc_now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _normalize_spaces(value: str) -> str:
    return " ".join(value.split())


def _normalize_label(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()


def _strip_code_fences(text: str) -> str:
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```[a-zA-Z0-9_-]*\n?", "", stripped)
        stripped = re.sub(r"\n?```$", "", stripped)
    return stripped.strip()


def _parse_json_object(text: str) -> dict[str, Any]:
    stripped = _strip_code_fences(text)
    if not stripped:
        raise ValueError("empty model response")

    try:
        obj = json.loads(stripped)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass

    start = stripped.find("{")
    if start < 0:
        raise ValueError("no JSON object found")

    depth = 0
    in_string = False
    escape = False
    end = -1

    for idx, ch in enumerate(stripped[start:], start=start):
        if in_string:
            if escape:
                escape = False
                continue
            if ch == "\\":
                escape = True
                continue
            if ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
            continue
        if ch == "{":
            depth += 1
            continue
        if ch == "}":
            depth -= 1
            if depth == 0:
                end = idx
                break

    if end < 0:
        raise ValueError("unterminated JSON object")

    obj = json.loads(stripped[start : end + 1])
    if not isinstance(obj, dict):
        raise ValueError("JSON response is not an object")
    return obj


def _normalize_status(value: Any) -> str:
    if not isinstance(value, str):
        return "UNKNOWN"
    return STATUS_MAP.get(value.strip().upper(), "UNKNOWN")


def _clamp_confidence(value: Any) -> float:
    try:
        fval = float(value)
    except Exception:
        return 0.0
    if fval < 0.0:
        return 0.0
    if fval > 1.0:
        return 1.0
    return fval


def _clamp_score(value: Any) -> int:
    try:
        ival = int(round(float(value)))
    except Exception:
        return 0
    if ival < 0:
        return 0
    if ival > 100:
        return 100
    return ival


def _decode_base64_payload(payload: str, fallback_mime: str) -> tuple[bytes, str]:
    m = re.match(r"^data:([^;]+);base64,(.*)$", payload, flags=re.IGNORECASE | re.DOTALL)
    if m:
        mime = m.group(1).strip() or fallback_mime
        raw_b64 = m.group(2)
    else:
        mime = fallback_mime
        raw_b64 = payload

    try:
        raw = base64.b64decode(raw_b64, validate=True)
    except Exception as exc:
        raise ValueError(f"invalid base64 payload: {exc}") from exc

    if not raw:
        raise ValueError("decoded base64 payload is empty")
    return raw, mime


def _guess_audio_extension(mime: str, raw: bytes) -> str:
    norm_mime = (mime or "").strip().lower()
    mime_map = {
        "audio/m4a": ".m4a",
        "audio/mp4": ".m4a",
        "audio/x-m4a": ".m4a",
        "audio/aac": ".aac",
        "audio/wav": ".wav",
        "audio/wave": ".wav",
        "audio/x-wav": ".wav",
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
        "audio/ogg": ".ogg",
        "audio/webm": ".webm",
    }
    if norm_mime in mime_map:
        return mime_map[norm_mime]

    guessed = mimetypes.guess_extension(norm_mime) if norm_mime else None
    if guessed in {".m4a", ".wav", ".mp3", ".aac", ".ogg", ".webm", ".mp4"}:
        return ".m4a" if guessed == ".mp4" else guessed

    if raw.startswith(b"RIFF") and len(raw) >= 12 and raw[8:12] == b"WAVE":
        return ".wav"
    if len(raw) >= 12 and raw[4:8] == b"ftyp":
        return ".m4a"
    if raw.startswith(b"ID3"):
        return ".mp3"

    return ".m4a"


def _to_data_url(raw: bytes, mime: str) -> str:
    encoded = base64.b64encode(raw).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def _image_payload_to_data(payload: dict[str, Any]) -> tuple[str, bytes, str]:
    direct = payload.get("image_data_url")
    if isinstance(direct, str) and direct.startswith("data:"):
        raw, mime = _decode_base64_payload(direct, "image/jpeg")
        return _to_data_url(raw, mime), raw, mime

    img_b64 = payload.get("image_base64")
    if isinstance(img_b64, str) and img_b64.strip():
        raw, mime = _decode_base64_payload(img_b64.strip(), "image/jpeg")
        return _to_data_url(raw, mime), raw, mime

    img_path = payload.get("image_path")
    if isinstance(img_path, str) and img_path.strip():
        path = Path(img_path).expanduser()
        if not path.exists():
            raise ValueError(f"image_path does not exist: {path}")
        raw = path.read_bytes()
        mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
        return _to_data_url(raw, mime), raw, mime

    raise ValueError("request must include image_path, image_base64, or image_data_url")


def _save_last_frame_jpg(part_dir: Path, image_raw: bytes) -> Path:
    stream_dir = part_dir / ".stream_state"
    stream_dir.mkdir(parents=True, exist_ok=True)
    output_path = stream_dir / "last_frame.jpg"

    try:
        from PIL import Image
        import io

        with Image.open(io.BytesIO(image_raw)) as image:
            image.convert("RGB").save(output_path, format="JPEG", quality=92)
    except Exception:
        output_path.write_bytes(image_raw)

    return output_path


def _save_last_audio_file(part_dir: Path, audio_path: Path) -> Path:
    stream_dir = part_dir / ".stream_state"
    stream_dir.mkdir(parents=True, exist_ok=True)
    for old in stream_dir.glob("last_audio*"):
        if old.is_file():
            old.unlink(missing_ok=True)

    ext = audio_path.suffix.strip().lower()
    if ext not in {".m4a", ".wav", ".mp3", ".aac", ".ogg", ".webm"}:
        ext = ".m4a"

    output_path = stream_dir / f"last_audio{ext}"
    output_path.write_bytes(audio_path.read_bytes())
    return output_path


def _save_empty_audio_marker(part_dir: Path) -> Path:
    stream_dir = part_dir / ".stream_state"
    stream_dir.mkdir(parents=True, exist_ok=True)
    for old in stream_dir.glob("last_audio*"):
        if old.is_file():
            old.unlink(missing_ok=True)
    output_path = stream_dir / "last_audio.EMPTY"
    output_path.write_text("EMPTY\n", encoding="utf-8")
    return output_path


def _sanitize_request_for_debug(payload: dict[str, Any]) -> dict[str, Any]:
    redacted_fields = {
        "image_base64",
        "image_data_url",
        "audio_base64",
        "audio_data_url",
        "audio_m4a_base64",
    }
    out: dict[str, Any] = {}
    for key in sorted(payload.keys()):
        value = payload.get(key)
        if key in redacted_fields and isinstance(value, str):
            out[key] = f"<omitted len={len(value)}>"
            continue
        if isinstance(value, (str, int, float, bool)) or value is None:
            out[key] = value
            continue
        if isinstance(value, list):
            out[key] = f"<list len={len(value)}>"
            continue
        if isinstance(value, dict):
            out[key] = f"<object keys={len(value)}>"
            continue
        out[key] = f"<{type(value).__name__}>"
    return out


def _dump_last_request_json(part_dir: Path, payload: dict[str, Any]) -> Path:
    stream_dir = part_dir / ".stream_state"
    stream_dir.mkdir(parents=True, exist_ok=True)
    output_path = stream_dir / "last_request.json"
    body = {
        "timestamp_utc": _utc_now_iso(),
        "payload_keys": sorted(payload.keys()),
        "payload_sanitized": _sanitize_request_for_debug(payload),
    }
    output_path.write_text(json.dumps(body, ensure_ascii=True, indent=2), encoding="utf-8")
    return output_path


def _run_transcribe_command(command_template: str, audio_path: Path) -> str:
    tokens = shlex.split(command_template)
    if not tokens:
        raise ValueError("transcribe_command is empty")

    command: list[str] = []
    placeholder_used = False

    for token in tokens:
        if "{audio_path}" in token:
            placeholder_used = True
        command.append(token.format(audio_path=str(audio_path)))

    if not placeholder_used:
        command.append(str(audio_path))

    proc = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    if proc.returncode != 0:
        detail = proc.stderr.strip() or proc.stdout.strip() or "unknown error"
        raise RuntimeError(f"transcription command failed: {detail}")

    output = proc.stdout.strip()
    if not output:
        raise RuntimeError("transcription command returned empty stdout")

    if output.startswith("{"):
        try:
            obj = json.loads(output)
            for key in ("transcript", "text", "result"):
                value = obj.get(key)
                if isinstance(value, str) and value.strip():
                    return value.strip()
        except Exception:
            pass

    return output


def _load_whisper_model_cached(model_name: str, device: str, compute_type: str) -> Any:
    key = f"{model_name}|{device}|{compute_type}"
    if _WHISPER_MODEL_CACHE.get("key") == key and _WHISPER_MODEL_CACHE.get("model") is not None:
        return _WHISPER_MODEL_CACHE["model"]

    try:
        from faster_whisper import WhisperModel
    except Exception as exc:
        raise RuntimeError(
            f"faster-whisper is not available: {exc}. Install with: pip install faster-whisper"
        ) from exc

    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    _WHISPER_MODEL_CACHE.clear()
    _WHISPER_MODEL_CACHE.update({"key": key, "model": model})
    return model


def _transcribe_with_fast_whisper(audio_path: Path, payload: dict[str, Any]) -> str:
    model_name = str(payload.get("whisper_model") or DEFAULT_WHISPER_MODEL).strip()
    device = str(payload.get("whisper_device") or DEFAULT_WHISPER_DEVICE).strip()
    compute_type = str(payload.get("whisper_compute_type") or DEFAULT_WHISPER_COMPUTE_TYPE).strip()

    try:
        beam_size = int(payload.get("whisper_beam_size") or 5)
    except Exception as exc:
        raise ValueError(f"invalid whisper_beam_size: {exc}") from exc
    try:
        best_of = int(payload.get("whisper_best_of") or 5)
    except Exception as exc:
        raise ValueError(f"invalid whisper_best_of: {exc}") from exc

    language_raw = payload.get("whisper_language")
    language = str(language_raw).strip() if isinstance(language_raw, str) and language_raw.strip() else None
    vad_filter = bool(payload.get("whisper_vad_filter", True))

    model = _load_whisper_model_cached(model_name, device, compute_type)
    kwargs: dict[str, Any] = {
        "beam_size": beam_size,
        "best_of": best_of,
        "vad_filter": vad_filter,
    }
    if language:
        kwargs["language"] = language

    segments, _info = model.transcribe(str(audio_path), **kwargs)
    parts: list[str] = []
    for seg in segments:
        text = str(getattr(seg, "text", "") or "").strip()
        if text:
            parts.append(text)

    transcript = " ".join(parts).strip()
    if not transcript:
        raise RuntimeError("fast-whisper returned empty transcript")
    return transcript


def _resolve_transcript(
    payload: dict[str, Any],
) -> tuple[str | None, str | None, Path | None, Path | None]:
    provided = payload.get("transcript")
    if isinstance(provided, str) and provided.strip():
        return provided.strip(), "provided", None, None

    temp_path: Path | None = None
    audio_path: Path | None = None

    audio_path_value = payload.get("audio_path")
    if not isinstance(audio_path_value, str) or not audio_path_value.strip():
        audio_path_value = payload.get("audio_m4a_path")
    if isinstance(audio_path_value, str) and audio_path_value.strip():
        audio_path = Path(audio_path_value).expanduser()
        if not audio_path.exists():
            raise ValueError(f"audio_path does not exist: {audio_path}")
    else:
        audio_inline = None
        for key in ("audio_data_url", "audio_m4a_base64", "audio_base64"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                audio_inline = value.strip()
                break
        if isinstance(audio_inline, str) and audio_inline:
            raw, mime = _decode_base64_payload(audio_inline, "audio/m4a")
            ext = _guess_audio_extension(mime, raw)
            with tempfile.NamedTemporaryFile(
                delete=False,
                prefix="agent_audio_",
                suffix=ext,
            ) as tmp:
                tmp.write(raw)
                temp_path = Path(tmp.name)
            audio_path = temp_path

    if audio_path is None:
        return None, None, None, None

    transcribe_mode = str(payload.get("transcribe_mode") or "fast-whisper").strip().lower()
    if transcribe_mode in {"fast-whisper", "faster-whisper", "whisper"}:
        try:
            transcript = _transcribe_with_fast_whisper(audio_path, payload)
            return transcript, "fast-whisper", temp_path, audio_path
        except Exception as whisper_exc:
            command_template = payload.get("transcribe_command")
            if not isinstance(command_template, str) or not command_template.strip():
                command_template = os.getenv("AUDIO_TRANSCRIBE_COMMAND", "").strip()
            if command_template:
                transcript = _run_transcribe_command(command_template, audio_path)
                return transcript, "command-fallback", temp_path, audio_path
            raise RuntimeError(f"fast-whisper transcription failed: {whisper_exc}") from whisper_exc

    if transcribe_mode == "command":
        command_template = payload.get("transcribe_command")
        if not isinstance(command_template, str) or not command_template.strip():
            command_template = os.getenv("AUDIO_TRANSCRIBE_COMMAND", "").strip()
        if not command_template:
            raise ValueError(
                "transcribe_mode=command but no transcribe_command is configured."
            )
        transcript = _run_transcribe_command(command_template, audio_path)
        return transcript, "command", temp_path, audio_path

    raise ValueError(
        f"unsupported transcribe_mode='{transcribe_mode}'. Use 'fast-whisper' or 'command'."
    )


def _extract_pdf_text_with_ghostscript(pdf_path: Path) -> str:
    command = [
        "gs",
        "-q",
        "-dNOPAUSE",
        "-dBATCH",
        "-sDEVICE=txtwrite",
        "-sOutputFile=-",
        str(pdf_path),
    ]
    proc = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    if proc.returncode != 0:
        detail = proc.stderr.strip() or proc.stdout.strip() or "unknown error"
        raise RuntimeError(f"failed to extract checklist PDF text: {detail}")

    text = proc.stdout.strip()
    if not text:
        raise RuntimeError("checklist PDF text extraction returned empty output")
    return text


def _parse_checklist_items(raw_text: str) -> list[dict[str, str]]:
    items: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    section = "UNKNOWN"
    pending_idx: int | None = None

    report_item_pattern = re.compile(
        r"^[lI1]\s*(\d+\.\d+)\s+(.+?)\s+(NORMAL|PASS|FAIL|MONITOR|UNKNOWN)$",
        flags=re.IGNORECASE,
    )
    md_item_pattern = re.compile(r"^- \[[ xX]\]\s*(.+?)(?:\s+[-\u2014]\s+(.*))?$")
    table_row_pattern = re.compile(r"^\s*(.+?)\s{2,}(.+?)\s*$")

    def _normalize_section_heading(upper_line: str) -> str | None:
        if upper_line in CHECKLIST_SECTIONS:
            return upper_line
        if upper_line.startswith("FROM THE GROUND"):
            return "FROM THE GROUND"
        if upper_line.startswith("ENGINE COMPARTMENT"):
            return "ENGINE COMPARTMENT"
        if upper_line.startswith("ON THE MACHINE"):
            return "ON THE MACHINE, OUTSIDE THE CAB"
        if upper_line.startswith("INSIDE THE CAB"):
            return "INSIDE THE CAB"
        return None

    def _is_non_item_line(upper_line: str) -> bool:
        bad_prefixes = (
            "HYDRAULIC EXCAVATOR",
            "SAFETY & MAINTENANCE INSPECTION",
            "OPERATOR/INSPECTOR",
            "SERIAL NUMBER",
            "WHAT ARE YOU INSPECTING?",
            "WHAT ARE YOU LOOKING FOR?",
            "EVALUATOR COMMENTS",
            "NOTES:",
            "INSPECTED BY:",
            "© ",
        )
        if any(upper_line.startswith(x) for x in bad_prefixes):
            return True
        if upper_line.startswith("•"):
            return True
        return False

    def _is_probable_table_row(left: str, right: str) -> bool:
        left_upper = left.upper()
        right_upper = right.upper()
        if len(left) < 3 or len(right) < 3:
            return False
        if _is_non_item_line(left_upper) or _is_non_item_line(right_upper):
            return False
        if left_upper in {"√", "X"} or right_upper in {"√", "X"}:
            return False
        if not re.search(r"[A-Za-z]", left):
            return False
        if not re.search(r"[A-Za-z]", right):
            return False
        return True

    for raw_line in raw_text.splitlines():
        line = raw_line.rstrip()
        cleaned = _normalize_spaces(line)
        if not cleaned:
            continue

        upper = cleaned.upper()
        maybe_section = _normalize_section_heading(upper)
        if maybe_section is not None:
            section = maybe_section
            pending_idx = None
            continue

        if _is_non_item_line(upper):
            pending_idx = None
            continue

        m = report_item_pattern.match(cleaned)
        if m:
            code = m.group(1).strip()
            item = m.group(2).strip(" :-")
            key = (code, _normalize_label(item))
            if key in seen:
                pending_idx = None
                continue
            seen.add(key)
            items.append(
                {
                    "code": code,
                    "item": item,
                    "section": section,
                    "definition": "",
                }
            )
            pending_idx = len(items) - 1
            continue

        if cleaned.startswith("### "):
            section = cleaned.replace("### ", "").strip().upper()
            pending_idx = None
            continue

        mm = md_item_pattern.match(cleaned)
        if mm:
            item = mm.group(1).strip()
            definition = (mm.group(2) or "").strip()
            key = ("", _normalize_label(item))
            if key in seen:
                pending_idx = None
                continue
            seen.add(key)
            items.append(
                {
                    "code": "",
                    "item": item,
                    "section": section,
                    "definition": definition,
                }
            )
            pending_idx = len(items) - 1
            continue

        tm = table_row_pattern.match(line)
        if tm:
            left = _normalize_spaces(tm.group(1))
            right = _normalize_spaces(tm.group(2))
            if _is_probable_table_row(left, right):
                if left.startswith("(") and pending_idx is not None:
                    items[pending_idx]["item"] = _normalize_spaces(
                        f"{items[pending_idx]['item']} {left}"
                    )
                    if right:
                        items[pending_idx]["definition"] = _normalize_spaces(
                            f"{items[pending_idx].get('definition', '')} {right}"
                        )
                    continue

                key = ("", _normalize_label(left))
                if key in seen:
                    pending_idx = None
                    continue
                seen.add(key)
                items.append(
                    {
                        "code": "",
                        "item": left,
                        "section": section,
                        "definition": right,
                    }
                )
                pending_idx = len(items) - 1
                continue

        if pending_idx is not None:
            current = items[pending_idx]
            current["definition"] = _normalize_spaces(
                f"{current.get('definition', '')} {cleaned}"
            )

    return items


def _enrich_definitions_from_reference(
    items: list[dict[str, str]],
    reference_items: list[dict[str, str]],
) -> None:
    candidates = [x for x in reference_items if x.get("definition", "").strip()]
    if not candidates:
        for item in items:
            if not item.get("definition", "").strip():
                item["definition"] = item.get("item", "")
        return

    for item in items:
        if item.get("definition", "").strip():
            continue

        current_label = _normalize_label(item.get("item", ""))
        section = item.get("section", "UNKNOWN")

        scoped = [x for x in candidates if x.get("section", "UNKNOWN") == section]
        pool = scoped or candidates

        best: dict[str, str] | None = None
        best_ratio = 0.0
        for candidate in pool:
            ratio = difflib.SequenceMatcher(
                None,
                current_label,
                _normalize_label(candidate.get("item", "")),
            ).ratio()
            if ratio > best_ratio:
                best_ratio = ratio
                best = candidate

        if best is not None and best_ratio >= 0.68:
            item["definition"] = best.get("definition", "").strip()

        if not item.get("definition", "").strip():
            item["definition"] = item.get("item", "")


def _load_checklist_context(pdf_path: Path) -> tuple[str, list[dict[str, str]], str]:
    if not pdf_path.exists():
        raise ValueError(f"checklist PDF not found: {pdf_path}")

    try:
        text = _extract_pdf_text_with_ghostscript(pdf_path)
        source = f"pdf:{pdf_path}"
    except Exception:
        fallback_md = Path("checklist_pipeline/GC_WL_Safety_Maint_Inspection.md")
        if not fallback_md.exists():
            raise
        text = fallback_md.read_text(encoding="utf-8")
        source = f"markdown:{fallback_md}"

    items = _parse_checklist_items(text)

    fallback_md = Path("checklist_pipeline/GC_WL_Safety_Maint_Inspection.md")
    if fallback_md.exists():
        reference_text = fallback_md.read_text(encoding="utf-8")
        reference_items = _parse_checklist_items(reference_text)
        _enrich_definitions_from_reference(items, reference_items)

    return text, items, source


def _format_checklist_for_prompt(items: list[dict[str, str]], raw_text: str) -> str:
    if items:
        lines = []
        for item in items[:120]:
            code = item.get("code", "").strip() or "n/a"
            section = item.get("section", "UNKNOWN")
            label = item.get("item", "")
            definition = item.get("definition", "").strip() or label
            lines.append(
                f"- code={code} | section={section} | item={label} | definition={definition}"
            )
        return "\n".join(lines)

    return raw_text[:10000]


def _resolve_part_dir(checklist_root: Path, part: str) -> Path:
    clean = part.strip()
    if not clean:
        raise ValueError("'part' is required")

    root = checklist_root.expanduser().resolve()
    part_dir = (root / clean).resolve()
    try:
        part_dir.relative_to(root)
    except Exception as exc:
        raise ValueError(f"invalid part path: {part}") from exc
    return part_dir


def _find_manual_pdfs(part_dir: Path) -> list[Path]:
    files = [p for p in part_dir.glob("*.pdf") if p.is_file()]
    files = [
        p
        for p in files
        if "final_checklist_filled" not in p.name.lower()
        and "filled" not in p.name.lower()
        and "safety_fillable" not in p.name.lower()
    ]
    return sorted(files, key=lambda x: x.name.lower())


def _choose_manual_pdf(pdf_files: list[Path], manual_hint: str | None) -> Path:
    if not pdf_files:
        raise ValueError("no manual PDF files found in part directory")

    if manual_hint:
        hint = manual_hint.lower().strip()
        filtered = [p for p in pdf_files if hint in p.name.lower()]
        if filtered:
            return filtered[0]

    for preferred in ("inspection", "safety", "maint"):
        for p in pdf_files:
            if preferred in p.name.lower():
                return p

    return pdf_files[0]


def _checklist_state_path(part_dir: Path) -> Path:
    return part_dir / DEFAULT_CHECKLIST_STATE_FILENAME


def _build_checklist_state(
    part: str,
    source_manual: str,
    checklist_items: list[dict[str, str]],
) -> dict[str, Any]:
    state_items: list[dict[str, Any]] = []
    for idx, item in enumerate(checklist_items):
        code = str(item.get("code") or "").strip()
        label = str(item.get("item") or "").strip()
        definition = str(item.get("definition") or "").strip()
        section = str(item.get("section") or "UNKNOWN").strip() or "UNKNOWN"
        if not label and not definition and not code:
            continue

        state_items.append(
            {
                "id": idx + 1,
                "checklist_code": code,
                "checklist_item": label,
                "checklist_definition": definition or label,
                "section": section,
                "status": "UNKNOWN",
                "score": 0,
                "confidence": 0.0,
                "reason": "",
                "observed_evidence": "",
                "recommended_action": "",
                "updates": 0,
                "last_updated_utc": None,
            }
        )

    return {
        "part": part,
        "source_manual": source_manual,
        "created_at_utc": _utc_now_iso(),
        "updated_at_utc": _utc_now_iso(),
        "inspector_notes": [],
        "items": state_items,
    }


def _save_checklist_state(path: Path, state: dict[str, Any]) -> None:
    path.write_text(json.dumps(state, ensure_ascii=True, indent=2), encoding="utf-8")


def _load_checklist_state(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("persistent checklist state is not a JSON object")
    items = data.get("items")
    if not isinstance(items, list):
        raise ValueError("persistent checklist state missing items list")
    notes = data.get("inspector_notes")
    if notes is None:
        data["inspector_notes"] = []
    elif not isinstance(notes, list):
        raise ValueError("persistent checklist state has invalid inspector_notes")
    return data


def _checklist_items_from_state_items(items: list[dict[str, Any]]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for row in items:
        if not isinstance(row, dict):
            continue
        out.append(
            {
                "code": str(row.get("checklist_code") or "").strip(),
                "item": str(row.get("checklist_item") or "").strip(),
                "section": str(row.get("section") or "UNKNOWN").strip() or "UNKNOWN",
                "definition": str(row.get("checklist_definition") or "").strip(),
            }
        )
    return out


def _append_inspector_note(
    state: dict[str, Any],
    note_text: str,
    source: str,
    image_path: str | None = None,
) -> dict[str, Any]:
    notes = state.get("inspector_notes")
    if not isinstance(notes, list):
        notes = []
        state["inspector_notes"] = notes

    entry = {
        "timestamp_utc": _utc_now_iso(),
        "source": source,
        "note": note_text.strip(),
    }
    if image_path:
        entry["image_path"] = image_path

    notes.append(entry)
    state["updated_at_utc"] = _utc_now_iso()
    return entry


def _checklist_state_summary(items: list[dict[str, Any]]) -> dict[str, int]:
    pass_count = 0
    fail_count = 0
    unknown_count = 0
    updated_count = 0

    for item in items:
        status = _normalize_status(item.get("status"))
        if status == "PASS":
            pass_count += 1
        elif status == "FAIL":
            fail_count += 1
        else:
            unknown_count += 1
        try:
            updates = int(item.get("updates") or 0)
        except Exception:
            updates = 0
        if updates > 0:
            updated_count += 1

    return {
        "total_items": len(items),
        "pass_count": pass_count,
        "fail_count": fail_count,
        "unknown_count": unknown_count,
        "updated_items": updated_count,
        "pending_items": max(0, len(items) - updated_count),
    }


def _build_final_checklist_executive_summary(
    *,
    part: str,
    source_manual: str,
    summary: dict[str, int],
    items: list[dict[str, Any]],
    inspector_notes: list[dict[str, Any]],
) -> str:
    del summary
    del inspector_notes

    part_label = part.replace("_", " ").strip().title() or part

    if not items:
        return f"Needs clear improvement in: none identified yet for {part_label} ({source_manual})."

    def _clean_text(value: Any, max_len: int = 180) -> str:
        text = re.sub(r"\s+", " ", str(value or "").strip())
        if len(text) <= max_len:
            return text
        return text[: max_len - 3].rstrip() + "..."

    def _row_label(row: dict[str, Any]) -> str:
        return _clean_text(
            row.get("checklist_item") or row.get("checklist_code") or "Unnamed item",
            max_len=70,
        )

    def _row_detail(row: dict[str, Any]) -> str:
        definition = _clean_text(row.get("checklist_definition"), max_len=110)
        evidence = _clean_text(row.get("observed_evidence"), max_len=130)
        reason = _clean_text(row.get("reason"), max_len=130)
        detail = evidence or reason or definition
        if not detail:
            detail = definition or "no additional detail provided"
        return detail

    fail_rows: list[dict[str, Any]] = []
    unknown_rows: list[dict[str, Any]] = []
    for row_raw in items:
        if not isinstance(row_raw, dict):
            continue
        status = _normalize_status(row_raw.get("status"))
        if status == "FAIL":
            fail_rows.append(row_raw)
        else:
            unknown_rows.append(row_raw)

    fail_desc: list[str] = []
    seen: set[str] = set()
    for row in fail_rows:
        label = _row_label(row)
        norm = _normalize_label(label)
        if norm in seen:
            continue
        seen.add(norm)
        fail_desc.append(f"{label} ({_row_detail(row)})")
        if len(fail_desc) >= 8:
            break

    summary_lines: list[str] = []
    if fail_desc:
        summary_lines.append("Needs clear improvement in: " + "; ".join(fail_desc) + ".")
    else:
        summary_lines.append(
            f"Needs clear improvement in: none identified yet for {part_label} ({source_manual})."
        )

    next_steps: list[str] = []
    if fail_rows:
        fail_labels = [_row_label(r) for r in fail_rows[:5]]
        next_steps.append("Address and repair failed areas first: " + "; ".join(fail_labels) + ".")
    else:
        next_steps.append("No repair actions are listed yet; continue collecting inspection evidence.")

    if unknown_rows:
        unknown_labels = [_row_label(r) for r in unknown_rows[:5]]
        next_steps.append(
            "Capture clearer, closer images for unresolved items: " + "; ".join(unknown_labels) + "."
        )

    if next_steps:
        summary_lines.append("Recommended next steps: " + " ".join(next_steps))

    return " ".join(summary_lines).strip()


def _merge_fillout_into_checklist_state(
    state: dict[str, Any],
    checklist_fillout: list[dict[str, Any]],
) -> dict[str, int]:
    state_items = state.get("items")
    if not isinstance(state_items, list):
        raise ValueError("persistent checklist state has invalid items")

    code_to_indices: dict[str, list[int]] = {}
    item_to_indices: dict[str, list[int]] = {}
    for idx, row in enumerate(state_items):
        code = str(row.get("checklist_code") or "").strip()
        label = str(row.get("checklist_item") or "").strip()
        if code:
            code_to_indices.setdefault(code, []).append(idx)
        if label:
            item_to_indices.setdefault(_normalize_label(label), []).append(idx)

    updated_existing = 0
    appended_new = 0

    for update in checklist_fillout:
        update_code = str(update.get("checklist_code") or "").strip()
        update_item = str(update.get("checklist_item") or "").strip()
        update_item_norm = _normalize_label(update_item) if update_item else ""

        target_idx: int | None = None
        if update_code and update_code in code_to_indices:
            target_idx = code_to_indices[update_code][0]
        elif update_item_norm and update_item_norm in item_to_indices:
            target_idx = item_to_indices[update_item_norm][0]

        if target_idx is None:
            target_idx = len(state_items)
            new_row = {
                "id": target_idx + 1,
                "checklist_code": update_code,
                "checklist_item": update_item,
                "checklist_definition": str(update.get("checklist_definition") or "").strip() or update_item,
                "section": "UNMAPPED",
                "status": "UNKNOWN",
                "score": 0,
                "confidence": 0.0,
                "reason": "",
                "observed_evidence": "",
                "recommended_action": "",
                "updates": 0,
                "last_updated_utc": None,
            }
            state_items.append(new_row)
            if update_code:
                code_to_indices.setdefault(update_code, []).append(target_idx)
            if update_item_norm:
                item_to_indices.setdefault(update_item_norm, []).append(target_idx)
            appended_new += 1
        else:
            updated_existing += 1

        row = state_items[target_idx]
        row["status"] = _normalize_status(update.get("status"))
        row["score"] = _clamp_score(update.get("score"))
        row["confidence"] = _clamp_confidence(update.get("confidence"))

        update_def = str(update.get("checklist_definition") or "").strip()
        if update_def:
            row["checklist_definition"] = update_def

        observed = str(update.get("observed_evidence") or "").strip()
        if observed:
            row["observed_evidence"] = observed

        reason = str(update.get("reason") or "").strip()
        if reason:
            row["reason"] = reason

        action = str(update.get("recommended_action") or "").strip()
        if action:
            row["recommended_action"] = action

        row["last_updated_utc"] = _utc_now_iso()
        try:
            row["updates"] = int(row.get("updates") or 0) + 1
        except Exception:
            row["updates"] = 1

    state["updated_at_utc"] = _utc_now_iso()
    return {
        "updated_existing_items": updated_existing,
        "appended_new_items": appended_new,
    }


def _fill_pdf_with_pdfmaker(
    *,
    state_json_path: Path,
    template_pdf_path: Path,
    output_pdf_path: Path,
    inspector_name: str,
    serial_number: str,
    machine_hours: str,
    timeout_s: int,
) -> dict[str, Any]:
    script_path = Path(__file__).resolve().parent / "pdfmaker.py"
    if not script_path.exists():
        raise FileNotFoundError(f"pdfmaker script not found: {script_path}")

    state_path = state_json_path.expanduser().resolve()
    template_path = template_pdf_path.expanduser().resolve()
    output_path = output_pdf_path.expanduser().resolve()

    if not state_path.exists():
        raise FileNotFoundError(f"state JSON not found: {state_path}")
    if not template_path.exists():
        raise FileNotFoundError(f"PDF template not found: {template_path}")

    output_path.parent.mkdir(parents=True, exist_ok=True)

    command = [
        sys.executable,
        str(script_path),
        "--pdf",
        str(template_path),
        "--json",
        str(state_path),
        "--out",
        str(output_path),
        "--inspector-name",
        inspector_name,
        "--serial-number",
        serial_number,
        "--machine-hours",
        machine_hours,
    ]

    proc = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=max(10, int(timeout_s)),
        check=False,
    )
    if proc.returncode != 0:
        detail = proc.stderr.strip() or proc.stdout.strip() or "unknown error"
        raise RuntimeError(f"pdfmaker failed: {detail}")
    if not output_path.exists():
        raise RuntimeError(f"pdfmaker completed but output file not found: {output_path}")

    return {
        "template_pdf_path": str(template_path),
        "output_pdf_path": str(output_path),
        "stdout": proc.stdout.strip() or None,
    }


def _find_existing_prompt_file(part_dir: Path) -> Path | None:
    prompt_path = part_dir / DEFAULT_PROMPT_FILENAME
    if prompt_path.exists() and prompt_path.is_file():
        return prompt_path
    return None


def _build_prompt_file_content(*, prompt_text: str, part: str, source_manual: str, model: str) -> str:
    lines = [
        f"<!-- part: {part} -->",
        f"<!-- source_manual: {source_manual} -->",
        f"<!-- generator_model: {model} -->",
        "",
        prompt_text.strip(),
        "",
    ]
    return "\n".join(lines)


def _load_prompt_file(path: Path) -> tuple[str, dict[str, str]]:
    text = path.read_text(encoding="utf-8")
    meta: dict[str, str] = {}
    body_lines: list[str] = []
    meta_pattern = re.compile(r"^<!--\s*([a-zA-Z0-9_\-]+)\s*:\s*(.*?)\s*-->\s*$")

    for line in text.splitlines():
        m = meta_pattern.match(line.strip())
        if m:
            meta[m.group(1)] = m.group(2)
        else:
            body_lines.append(line)

    body = "\n".join(body_lines).strip()
    if not body:
        body = text.strip()
    return body, meta


def _count_prompt_item_mentions(prompt: str, checklist_items: list[dict[str, str]]) -> int:
    prompt_norm = _normalize_label(prompt)
    count = 0
    seen: set[str] = set()
    for item in checklist_items:
        label = _normalize_label(str(item.get("item") or ""))
        if not label or label in seen:
            continue
        seen.add(label)
        if label in prompt_norm:
            count += 1
    return count


def _build_part_specific_fallback_prompt(part: str, checklist_items: list[dict[str, str]]) -> str:
    lines: list[str] = []
    for item in checklist_items[:140]:
        code = str(item.get("code") or "").strip() or "n/a"
        section = str(item.get("section") or "UNKNOWN").strip()
        label = str(item.get("item") or "").strip()
        definition = str(item.get("definition") or "").strip() or label
        lines.append(f"- code={code} | section={section} | item={label} | definition={definition}")

    checklist_block = "\n".join(lines)
    return (
        f"# {part.replace('_', ' ').title()} Inspection Prompt\n\n"
        "## Goal\n"
        "Analyze one machine image and determine the closest checklist item, then judge PASS/FAIL/UNKNOWN.\n\n"
        "## Checklist Context\n"
        "Use the provided checklist entries and definitions. Match to exactly one best item.\n\n"
        "## Rules\n"
        "1. Start with a detailed image description.\n"
        "2. Match one closest checklist entry.\n"
        "3. Evaluate using visual evidence only.\n"
        "4. If not visible or unclear, return UNKNOWN.\n"
        "5. Include checklist_fillout entries for other relevant visible components.\n\n"
        "## Strictness\n"
        "- Unsafe visible defects (major cracks, leaks, missing hardware, severe wear/corrosion) -> FAIL.\n"
        "- Do not return PASS unless evidence is clear.\n\n"
        "## Checklist Entries\n"
        f"{checklist_block}\n\n"
        "## Required Output\n"
        "Return JSON only with fields: detailed_description, checklist_code, checklist_item, "
        "checklist_definition, status, score, confidence, reason, inspector_directions, checklist_fillout."
    )


def _call_ollama_chat(
    base_url: str,
    model: str,
    messages: list[dict[str, str]],
    timeout_s: int,
    expect_json: bool = False,
) -> str:
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": False,
    }
    if expect_json:
        payload["format"] = "json"

    url = f"{base_url.rstrip('/')}/api/chat"
    response = requests.post(url, json=payload, timeout=timeout_s)
    response.raise_for_status()

    body = response.json()
    message = body.get("message")
    if not isinstance(message, dict):
        raise RuntimeError("Ollama response missing 'message'")
    content = message.get("content")
    if not isinstance(content, str):
        raise RuntimeError("Ollama response missing message.content")
    return content.strip()


def _call_ollama_generate_prompt(
    *,
    base_url: str,
    model: str,
    part: str,
    manual_filename: str,
    checklist_for_prompt: str,
    manual_text_excerpt: str,
    timeout_s: int,
) -> str:
    messages = [
        {
            "role": "system",
            "content": (
                "You create concise, high-quality checklist inspection prompts for machine image analysis. "
                "Return only markdown prompt text, no explanations, no code fences."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Create a markdown inspection prompt for part '{part}' from manual '{manual_filename}'.\n\n"
                "The prompt must:\n"
                "1) Ask for a detailed description first.\n"
                "2) Match one closest checklist item.\n"
                "3) Decide PASS/FAIL/UNKNOWN using the checklist definition.\n"
                "4) Include checklist_fillout with additional relevant items.\n"
                "5) Return strict JSON only.\n\n"
                "Reference format:\n"
                f"{PROMPT_EXAMPLE_TEMPLATE}\n\n"
                "Checklist entries:\n"
                f"{checklist_for_prompt}\n\n"
                "Manual excerpt:\n"
                f"{manual_text_excerpt}"
            ),
        },
    ]

    raw = _call_ollama_chat(
        base_url=base_url,
        model=model,
        messages=messages,
        timeout_s=timeout_s,
        expect_json=False,
    )
    return _strip_code_fences(raw)


def _call_moondream(endpoint: str, image_data_url: str, question: str, timeout_s: int) -> dict[str, Any]:
    url = f"{endpoint.rstrip('/')}/query"
    payload = {"image_url": image_data_url, "question": question, "stream": False}
    response = requests.post(url, json=payload, timeout=timeout_s)
    response.raise_for_status()
    result = response.json()
    if not isinstance(result, dict):
        raise RuntimeError("Moondream response is not a JSON object")
    return result


def _extract_moondream_description(response: dict[str, Any]) -> str:
    answer = response.get("answer")
    if isinstance(answer, str) and answer.strip():
        return answer.strip()
    return json.dumps(response, ensure_ascii=True)


def _pick_best_checklist_match(
    wanted_code: str,
    wanted_item: str,
    items: list[dict[str, str]],
) -> tuple[str, str, str]:
    clean_code = wanted_code.strip()
    clean_item = wanted_item.strip()

    if clean_code:
        for item in items:
            if item.get("code", "").strip() == clean_code:
                return (
                    item.get("code", ""),
                    item.get("item", ""),
                    item.get("definition", ""),
                )

    if clean_item:
        norm_wanted = _normalize_label(clean_item)
        best_ratio = 0.0
        best: dict[str, str] | None = None
        for item in items:
            candidate = item.get("item", "")
            ratio = difflib.SequenceMatcher(
                None,
                norm_wanted,
                _normalize_label(candidate),
            ).ratio()
            if ratio > best_ratio:
                best_ratio = ratio
                best = item

        if best is not None and best_ratio >= 0.45:
            return (
                best.get("code", ""),
                best.get("item", ""),
                best.get("definition", ""),
            )

    return clean_code, clean_item, ""


class InspectionAgent:
    def __init__(self, config: ServerConfig) -> None:
        self.config = config

    def _final_decision(
        self,
        *,
        ollama_base_url: str,
        ollama_model: str,
        generated_prompt: str,
        checklist_for_prompt: str,
        moondream_description: str,
        transcript: str | None,
    ) -> dict[str, Any]:
        transcript_block = transcript or "(none)"

        messages = [
            {
                "role": "system",
                "content": (
                    "You are an inspection adjudication assistant. "
                    "Follow the provided inspection prompt and return JSON only."
                ),
            },
            {
                "role": "user",
                "content": (
                    "Generated inspection prompt:\n"
                    f"{generated_prompt}\n\n"
                    "Checklist entries:\n"
                    f"{checklist_for_prompt}\n\n"
                    "Detailed image description from tool (Moondream):\n"
                    f"{moondream_description}\n\n"
                    "Audio transcript (optional):\n"
                    f"{transcript_block}\n\n"
                    "Return JSON only with fields:\n"
                    "detailed_description, checklist_code, checklist_item, checklist_definition, "
                    "status, score, confidence, reason, inspector_directions, checklist_fillout.\n"
                    "status must be PASS, FAIL, or UNKNOWN."
                ),
            },
        ]

        raw = _call_ollama_chat(
            base_url=ollama_base_url,
            model=ollama_model,
            messages=messages,
            timeout_s=self.config.request_timeout_s,
            expect_json=True,
        )
        return _parse_json_object(raw)

    def handle_generate_checklist(self, payload: dict[str, Any]) -> dict[str, Any]:
        started = time.time()

        part = str(payload.get("part") or "").strip()
        if not part:
            raise ValueError("'part' is required for /generate_checklist")
        force_regenerate = bool(payload.get("force_regenerate") or False)

        part_dir = _resolve_part_dir(self.config.checklist_root, part)
        if not part_dir.exists() or not part_dir.is_dir():
            raise ValueError(f"part directory not found: {part_dir}")

        manual_hint = payload.get("manual_hint")
        manual_hint_str = str(manual_hint).strip() if isinstance(manual_hint, str) else None

        pdf_files = _find_manual_pdfs(part_dir)
        selected_pdf = _choose_manual_pdf(pdf_files, manual_hint=manual_hint_str)

        manual_text, checklist_items, checklist_source = _load_checklist_context(selected_pdf)
        checklist_for_prompt = _format_checklist_for_prompt(checklist_items, manual_text)
        manual_excerpt = manual_text[:28000]

        if not checklist_items:
            raise RuntimeError(
                "No checklist items could be extracted from the selected manual. "
                "Cannot generate a part-specific prompt."
            )

        state_path = _checklist_state_path(part_dir)
        existing_notes: list[dict[str, Any]] = []
        if state_path.exists():
            try:
                existing_state = _load_checklist_state(state_path)
                loaded_notes = existing_state.get("inspector_notes")
                if isinstance(loaded_notes, list):
                    existing_notes = [n for n in loaded_notes if isinstance(n, dict)]
            except Exception:
                existing_notes = []

        state = _build_checklist_state(
            part=part_dir.name,
            source_manual=selected_pdf.name,
            checklist_items=checklist_items,
        )
        if existing_notes:
            state["inspector_notes"] = existing_notes
        _save_checklist_state(state_path, state)

        existing_prompt = _find_existing_prompt_file(part_dir)
        if existing_prompt is not None and not force_regenerate:
            prompt_text, meta = _load_prompt_file(existing_prompt)
            elapsed_ms = int((time.time() - started) * 1000)
            return {
                "created": False,
                "part": part_dir.name,
                "prompt_path": str(existing_prompt),
                "source_manual": meta.get("source_manual") or selected_pdf.name,
                "generator_model": meta.get("generator_model"),
                "prompt": prompt_text,
                "example_prompt": PROMPT_EXAMPLE_TEMPLATE,
                "metadata": {
                    "reason": "existing prompt found; skipped LLM generation",
                    "checklist_items_extracted": len(checklist_items),
                    "checklist_source": checklist_source,
                    "persistent_checklist_reset": True,
                    "preserved_inspector_notes": len(existing_notes),
                    "persistent_checklist_path": str(state_path),
                    "elapsed_ms": elapsed_ms,
                },
            }

        ollama_base_url = str(payload.get("ollama_base_url") or self.config.ollama_base_url)
        small_model = str(payload.get("ollama_small_model") or self.config.ollama_small_model)

        generated_prompt = _call_ollama_generate_prompt(
            base_url=ollama_base_url,
            model=small_model,
            part=part_dir.name,
            manual_filename=selected_pdf.name,
            checklist_for_prompt=checklist_for_prompt,
            manual_text_excerpt=manual_excerpt,
            timeout_s=self.config.request_timeout_s,
        ).strip()

        if not generated_prompt:
            generated_prompt = _build_part_specific_fallback_prompt(part=part_dir.name, checklist_items=checklist_items)

        mention_count = _count_prompt_item_mentions(generated_prompt, checklist_items)
        required_mentions_default = max(8, min(40, max(1, len(checklist_items) // 4)))
        required_mentions = int(payload.get("min_prompt_item_mentions") or required_mentions_default)
        used_fallback_prompt = False
        if mention_count < required_mentions:
            generated_prompt = _build_part_specific_fallback_prompt(
                part=part_dir.name,
                checklist_items=checklist_items,
            )
            used_fallback_prompt = True

        output_file = part_dir / DEFAULT_PROMPT_FILENAME
        output_content = _build_prompt_file_content(
            prompt_text=generated_prompt,
            part=part_dir.name,
            source_manual=selected_pdf.name,
            model=small_model,
        )
        output_file.write_text(output_content, encoding="utf-8")

        elapsed_ms = int((time.time() - started) * 1000)
        return {
            "created": True,
            "part": part_dir.name,
            "prompt_path": str(output_file),
            "source_manual": selected_pdf.name,
            "generator_model": small_model,
            "prompt": generated_prompt,
            "example_prompt": PROMPT_EXAMPLE_TEMPLATE,
            "metadata": {
                "checklist_items_extracted": len(checklist_items),
                "checklist_source": checklist_source,
                "force_regenerate": force_regenerate,
                "prompt_item_mentions": mention_count,
                "min_prompt_item_mentions": required_mentions,
                "used_fallback_prompt": used_fallback_prompt,
                "persistent_checklist_reset": True,
                "preserved_inspector_notes": len(existing_notes),
                "persistent_checklist_path": str(state_path),
                "elapsed_ms": elapsed_ms,
            },
        }

    def handle_image(self, payload: dict[str, Any]) -> dict[str, Any]:
        started = time.time()

        part = str(payload.get("part") or "").strip()
        if not part:
            raise ValueError("'part' is required for /image")

        part_dir = _resolve_part_dir(self.config.checklist_root, part)
        if not part_dir.exists() or not part_dir.is_dir():
            raise ValueError(f"part directory not found: {part_dir}")

        prompt_file = _find_existing_prompt_file(part_dir)
        if prompt_file is None:
            raise ValueError(f"No prompt found in {part_dir}. Call /generate_checklist first.")

        generated_prompt, prompt_meta = _load_prompt_file(prompt_file)
        if not generated_prompt.strip():
            raise ValueError(f"prompt file is empty: {prompt_file}")

        image_data_url, image_raw, _image_mime = _image_payload_to_data(payload)
        last_frame_path = _save_last_frame_jpg(part_dir, image_raw)

        request_dump_path = _dump_last_request_json(part_dir, payload)

        manual_hint_from_meta = prompt_meta.get("source_manual")
        manual_hint_from_payload = payload.get("manual_hint")
        manual_hint: str | None = None
        if isinstance(manual_hint_from_payload, str) and manual_hint_from_payload.strip():
            manual_hint = manual_hint_from_payload.strip()
        elif isinstance(manual_hint_from_meta, str) and manual_hint_from_meta.strip():
            manual_hint = manual_hint_from_meta.strip()

        state_path = _checklist_state_path(part_dir)
        checklist_items: list[dict[str, str]] = []
        manual_text = ""
        source_manual_name = str(manual_hint_from_meta or "").strip()

        if state_path.exists():
            state = _load_checklist_state(state_path)
            state_items = state.get("items")
            if isinstance(state_items, list):
                checklist_items = _checklist_items_from_state_items(state_items)
            source_manual_name = str(state.get("source_manual") or source_manual_name).strip()
        else:
            state = {}

        if not checklist_items:
            pdf_files = _find_manual_pdfs(part_dir)
            selected_pdf = _choose_manual_pdf(pdf_files, manual_hint=manual_hint)
            source_manual_name = selected_pdf.name
            manual_text, checklist_items, _checklist_source = _load_checklist_context(selected_pdf)
            if not checklist_items:
                raise RuntimeError(
                    "No checklist items could be extracted from the selected manual. "
                    "Cannot run /image evaluation reliably."
                )
            existing_notes = state.get("inspector_notes") if isinstance(state, dict) else None
            state = _build_checklist_state(
                part=part_dir.name,
                source_manual=source_manual_name,
                checklist_items=checklist_items,
            )
            if isinstance(existing_notes, list):
                state["inspector_notes"] = existing_notes
            _save_checklist_state(state_path, state)

        checklist_for_prompt = _format_checklist_for_prompt(checklist_items, manual_text)

        transcript, transcript_source, temp_audio_path, resolved_audio_path = _resolve_transcript(payload)
        last_audio_path: Path | None = None
        audio_dump_error = ""
        try:
            if resolved_audio_path is not None:
                last_audio_path = _save_last_audio_file(part_dir, resolved_audio_path)
            else:
                last_audio_path = _save_empty_audio_marker(part_dir)
        except Exception as exc:
            audio_dump_error = str(exc)

        ollama_base_url = str(payload.get("ollama_base_url") or self.config.ollama_base_url)
        ollama_model = str(payload.get("ollama_model") or self.config.ollama_model)
        moondream_endpoint = str(payload.get("moondream_endpoint") or self.config.moondream_endpoint)
        tool_question = str(payload.get("tool_question") or DEFAULT_MOONDREAM_QUESTION)

        moondream_raw = _call_moondream(
            endpoint=moondream_endpoint,
            image_data_url=image_data_url,
            question=tool_question,
            timeout_s=self.config.request_timeout_s,
        )
        moondream_description = _extract_moondream_description(moondream_raw)

        try:
            decision_raw = self._final_decision(
                ollama_base_url=ollama_base_url,
                ollama_model=ollama_model,
                generated_prompt=generated_prompt,
                checklist_for_prompt=checklist_for_prompt,
                moondream_description=moondream_description,
                transcript=transcript,
            )
        except Exception as exc:
            decision_raw = {
                "detailed_description": moondream_description,
                "checklist_code": "",
                "checklist_item": "",
                "checklist_definition": "",
                "status": "UNKNOWN",
                "score": 0,
                "confidence": 0.0,
                "reason": f"Failed to get final model decision: {exc}",
                "inspector_directions": "Capture a clearer image and retry.",
                "checklist_fillout": [],
            }

        raw_code = str(decision_raw.get("checklist_code") or "").strip()
        raw_item = str(decision_raw.get("checklist_item") or "").strip()
        checklist_code, checklist_item, matched_definition = _pick_best_checklist_match(
            wanted_code=raw_code,
            wanted_item=raw_item,
            items=checklist_items,
        )

        checklist_definition = str(decision_raw.get("checklist_definition") or "").strip()
        if matched_definition.strip():
            checklist_definition = matched_definition.strip()
        if not checklist_definition:
            checklist_definition = checklist_item

        status = _normalize_status(decision_raw.get("status"))
        score = _clamp_score(decision_raw.get("score"))
        confidence = _clamp_confidence(decision_raw.get("confidence"))
        reason = str(decision_raw.get("reason") or "").strip()
        if not reason:
            reason = "No explicit rationale returned by adjudication model."

        detailed_description = str(decision_raw.get("detailed_description") or "").strip()
        if not detailed_description:
            detailed_description = moondream_description

        inspector_directions = str(decision_raw.get("inspector_directions") or "").strip()
        if not inspector_directions:
            if status == "FAIL":
                inspector_directions = "Inspect and repair the failed component before operation."
            elif status == "PASS":
                inspector_directions = "No immediate action required for the matched item."
            else:
                inspector_directions = "Capture a clearer, closer image of the component."

        checklist_fillout_raw = decision_raw.get("checklist_fillout")
        checklist_fillout: list[dict[str, Any]] = []
        if isinstance(checklist_fillout_raw, list):
            for entry in checklist_fillout_raw:
                if not isinstance(entry, dict):
                    continue
                entry_code_raw = str(entry.get("checklist_code") or "").strip()
                entry_item_raw = str(entry.get("checklist_item") or "").strip()
                m_code, m_item, m_def = _pick_best_checklist_match(
                    wanted_code=entry_code_raw,
                    wanted_item=entry_item_raw,
                    items=checklist_items,
                )
                entry_def = str(entry.get("checklist_definition") or "").strip() or m_def or m_item
                checklist_fillout.append(
                    {
                        "checklist_code": m_code,
                        "checklist_item": m_item,
                        "checklist_definition": entry_def,
                        "observed_evidence": str(entry.get("observed_evidence") or detailed_description).strip(),
                        "status": _normalize_status(entry.get("status")),
                        "score": _clamp_score(entry.get("score")),
                        "confidence": _clamp_confidence(entry.get("confidence")),
                        "reason": str(entry.get("reason") or reason).strip(),
                        "recommended_action": str(entry.get("recommended_action") or "").strip(),
                    }
                )

        primary_fillout_entry = {
            "checklist_code": checklist_code,
            "checklist_item": checklist_item,
            "checklist_definition": checklist_definition,
            "observed_evidence": detailed_description,
            "status": status,
            "score": score,
            "confidence": confidence,
            "reason": reason,
            "recommended_action": inspector_directions,
        }

        if not checklist_fillout:
            checklist_fillout = [primary_fillout_entry]
        else:
            has_primary = False
            norm_primary_item = _normalize_label(checklist_item)
            for entry in checklist_fillout:
                entry_code = str(entry.get("checklist_code") or "").strip()
                entry_item = str(entry.get("checklist_item") or "").strip()
                if checklist_code and entry_code == checklist_code:
                    has_primary = True
                    break
                if norm_primary_item and _normalize_label(entry_item) == norm_primary_item:
                    has_primary = True
                    break
            if not has_primary:
                checklist_fillout.insert(0, primary_fillout_entry)

        merge_stats = _merge_fillout_into_checklist_state(state=state, checklist_fillout=checklist_fillout)

        inspector_note_entry = _append_inspector_note(
            state=state,
            note_text=f"{status}: {reason}",
            source=transcript_source or "moondream+ollama",
            image_path=str(last_frame_path),
        )

        _save_checklist_state(state_path, state)
        state_summary = _checklist_state_summary(
            state.get("items", []) if isinstance(state.get("items"), list) else []
        )

        elapsed_ms = int((time.time() - started) * 1000)
        out = {
            "status": status,
            "score": score,
            "checklist_code": checklist_code,
            "checklist_item": checklist_item,
            "checklist_definition": checklist_definition,
            "confidence": confidence,
            "reason": reason,
            "inspector_directions": inspector_directions,
            "audio_transcript": transcript,
            "detailed_description": detailed_description,
            "moondream_description": moondream_description,
            "checklist_fillout": checklist_fillout,
            "metadata": {
                "part": part_dir.name,
                "prompt_path": str(prompt_file),
                "source_manual": source_manual_name,
                "checklist_items_extracted": len(checklist_items),
                "transcript_source": transcript_source,
                "last_audio_path": str(last_audio_path) if last_audio_path is not None else None,
                "audio_dump_error": audio_dump_error or None,
                "request_dump_path": str(request_dump_path),
                "tool_question": tool_question,
                "ollama_model": ollama_model,
                "ollama_base_url": ollama_base_url,
                "moondream_endpoint": moondream_endpoint,
                "last_frame_jpg_path": str(last_frame_path),
                "persistent_checklist_path": str(state_path),
                "persistent_checklist_summary": state_summary,
                "persistent_checklist_merge": merge_stats,
                "inspector_note_added": inspector_note_entry is not None,
                "inspector_notes_count": len(
                    state.get("inspector_notes", []) if isinstance(state.get("inspector_notes"), list) else []
                ),
                "elapsed_ms": elapsed_ms,
            },
            "inspector_note": inspector_note_entry,
        }

        if temp_audio_path is not None:
            try:
                temp_audio_path.unlink(missing_ok=True)
            except Exception:
                pass

        return out

    def handle_final_checklist(self, payload: dict[str, Any]) -> dict[str, Any]:
        started = time.time()

        part = str(payload.get("part") or "").strip()
        if not part:
            raise ValueError("'part' is required for /final-checklist")

        part_dir = _resolve_part_dir(self.config.checklist_root, part)
        if not part_dir.exists() or not part_dir.is_dir():
            raise ValueError(f"part directory not found: {part_dir}")

        manual_hint = payload.get("manual_hint")
        manual_hint_str = str(manual_hint).strip() if isinstance(manual_hint, str) else None
        pdf_files = _find_manual_pdfs(part_dir)
        selected_pdf = _choose_manual_pdf(pdf_files, manual_hint=manual_hint_str)

        state_path = _checklist_state_path(part_dir)
        if state_path.exists():
            state = _load_checklist_state(state_path)
            created_now = False
        else:
            manual_text, checklist_items, _source = _load_checklist_context(selected_pdf)
            if not checklist_items:
                raise RuntimeError(
                    "No checklist items could be extracted from the selected manual. "
                    "Cannot build final checklist."
                )
            state = _build_checklist_state(
                part=part_dir.name,
                source_manual=selected_pdf.name,
                checklist_items=checklist_items,
            )
            _save_checklist_state(state_path, state)
            created_now = True

        state_items = state.get("items", [])
        if not isinstance(state_items, list):
            raise ValueError("persistent checklist state has invalid items")
        inspector_notes = state.get("inspector_notes", [])
        if not isinstance(inspector_notes, list):
            raise ValueError("persistent checklist state has invalid inspector_notes")

        generate_pdf = bool(payload.get("generate_pdf", True))
        template_pdf_path = Path(
            str(payload.get("pdf_template_path") or (Path(__file__).resolve().parent / "safety_fillable.pdf"))
        ).expanduser()
        output_pdf_path = Path(
            str(payload.get("pdf_output_path") or (part_dir / "final_checklist_filled.pdf"))
        ).expanduser()
        inspector_name = str(payload.get("inspector_name") or "AI Inspector").strip() or "AI Inspector"
        serial_number = str(payload.get("serial_number") or state.get("serial_number") or "").strip()
        machine_hours = str(payload.get("machine_hours") or state.get("machine_hours") or "").strip()

        pdf_info: dict[str, Any] | None = None
        pdf_error = ""
        t_pdf = time.perf_counter()
        if generate_pdf:
            try:
                pdf_info = _fill_pdf_with_pdfmaker(
                    state_json_path=state_path,
                    template_pdf_path=template_pdf_path,
                    output_pdf_path=output_pdf_path,
                    inspector_name=inspector_name,
                    serial_number=serial_number,
                    machine_hours=machine_hours,
                    timeout_s=self.config.request_timeout_s,
                )
            except Exception as exc:
                pdf_error = str(exc)
        pdf_generation_ms = int((time.perf_counter() - t_pdf) * 1000)

        source_manual_name = str(state.get("source_manual") or selected_pdf.name)
        summary = _checklist_state_summary(state_items)
        executive_summary = _build_final_checklist_executive_summary(
            part=part_dir.name,
            source_manual=source_manual_name,
            summary=summary,
            items=state_items,
            inspector_notes=inspector_notes,
        )

        elapsed_ms = int((time.time() - started) * 1000)
        return {
            "part": part_dir.name,
            "source_manual": source_manual_name,
            "persistent_checklist_path": str(state_path),
            "created_now": created_now,
            "pdf_generated": pdf_info is not None,
            "filled_pdf_path": str(pdf_info.get("output_pdf_path")) if isinstance(pdf_info, dict) else None,
            "executive_summary": executive_summary,
            "summary": summary,
            "inspector_note_section": {
                "title": "Inspector Note",
                "count": len(inspector_notes),
                "notes": inspector_notes,
            },
            "inspector_notes": inspector_notes,
            "items": state_items,
            "metadata": {
                "updated_at_utc": state.get("updated_at_utc"),
                "generate_pdf": generate_pdf,
                "pdf_template_path": str(template_pdf_path),
                "pdf_output_path": str(output_pdf_path),
                "pdf_generation_error": pdf_error or None,
                "pdf_generation_ms": pdf_generation_ms,
                "pdfmaker_stdout": pdf_info.get("stdout") if isinstance(pdf_info, dict) else None,
                "elapsed_ms": elapsed_ms,
            },
        }


class InspectionHandler(BaseHTTPRequestHandler):
    agent: InspectionAgent | None = None

    def _write_json(self, status_code: int, body: dict[str, Any]) -> None:
        encoded = json.dumps(body, ensure_ascii=True, indent=2).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self) -> None:
        path = self.path.rstrip("/") or "/"
        if path == "/health":
            self._write_json(200, {"ok": True})
            return
        self._write_json(404, {"error": "not found", "path": self.path})

    def do_PUT(self) -> None:
        if self.agent is None:
            self._write_json(500, {"error": "server not initialized"})
            return

        content_length = self.headers.get("Content-Length", "0")
        try:
            body_len = int(content_length)
        except Exception:
            self._write_json(400, {"error": "invalid Content-Length"})
            return

        raw = self.rfile.read(body_len) if body_len > 0 else b""
        if not raw:
            self._write_json(400, {"error": "empty request body"})
            return

        try:
            payload = json.loads(raw.decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("request body must be a JSON object")
        except Exception as exc:
            self._write_json(400, {"error": f"invalid JSON body: {exc}"})
            return

        path = self.path.rstrip("/") or "/"
        try:
            if path in {"/generate_checklist", "/get_checklist"}:
                result = self.agent.handle_generate_checklist(payload)
                self._write_json(200, result)
                return

            if path in {"/image", "/"}:
                result = self.agent.handle_image(payload)
                self._write_json(200, result)
                return

            if path == "/final-checklist":
                result = self.agent.handle_final_checklist(payload)
                self._write_json(200, result)
                return

            self._write_json(404, {"error": "not found", "path": self.path})
        except ValueError as exc:
            self._write_json(400, {"error": str(exc)})
        except requests.RequestException as exc:
            self._write_json(502, {"error": f"upstream request failed: {exc}"})
        except subprocess.TimeoutExpired as exc:
            self._write_json(504, {"error": f"subprocess timed out: {exc}"})
        except Exception as exc:
            self._write_json(500, {"error": f"internal error: {exc}"})


def make_handler(agent: InspectionAgent) -> type[InspectionHandler]:
    class BoundHandler(InspectionHandler):
        pass

    BoundHandler.agent = agent
    return BoundHandler


def main() -> int:
    args = parse_args()
    config = ServerConfig(
        host=args.host,
        port=args.port,
        ollama_base_url=args.ollama_base_url,
        ollama_model=args.ollama_model,
        ollama_small_model=args.ollama_small_model,
        moondream_endpoint=args.moondream_endpoint,
        checklist_root=Path(args.checklist_root).expanduser(),
        request_timeout_s=args.request_timeout,
    )

    agent = InspectionAgent(config)
    handler = make_handler(agent)

    server = ThreadingHTTPServer((config.host, config.port), handler)
    print(
        "Local agent server listening on "
        f"http://{config.host}:{config.port} | "
        f"/generate_checklist, /image, /final-checklist | "
        f"ollama_model={config.ollama_model} small_model={config.ollama_small_model} | "
        f"moondream={config.moondream_endpoint}",
        flush=True,
    )

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
