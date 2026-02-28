#!/usr/bin/env python3
"""Inspection server using OpenAI models with three endpoints.

Endpoints (PUT JSON):
1) /generate_checklist
   - Input: {"part": "hydraulic_excavator", "manual_hint": "GC" (optional)}
   - Behavior: find checklist manual PDF in checklists/<part>/, generate a prompt
     with a smaller model, and save it as markdown in that part directory.
   - If prompt file already exists in that directory, it is reused and no model call is made.

2) /image
   - Input: image + part + optional transcript/audio.
   - Behavior: load generated prompt for that part, send prompt + image to GPT-4o-mini,
     and return scored inspection output.

3) /final-checklist
   - Input: {"part": "..."}
   - Behavior: return the persistent full checklist state for the part, updated
     across prior /image calls.

Common image input (required for /image):
- one of image_path | image_base64 | image_data_url

Common audio input (optional for /image):
- transcript OR audio_path/audio_base64/audio_data_url/audio_m4a_base64
  (transcribed via fast-whisper by default; .m4a supported)

OpenAI key lookup order:
- payload.openai_api_key
- env OPENAI_API_KEY
- .SECRETS file (OPENAI_API_KEY=... or raw sk-... line)
"""

from __future__ import annotations

import argparse
import base64
import difflib
import importlib
import json
import mimetypes
import os
import re
import shlex
import subprocess
import tempfile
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

DEFAULT_OPENAI_MODEL = "gpt-4o"
DEFAULT_OPENAI_SMALL_MODEL = "gpt-4o-mini"
DEFAULT_BASE_URL = "https://api.openai.com/v1"
DEFAULT_PROMPT_FILENAME = "generated_checklist_prompt.md"
DEFAULT_CHECKLIST_STATE_FILENAME = "persistent_checklist_state.json"
DEFAULT_EXPERT_MODEL_FILENAME = "tiny_pass_fail_cnn.pth"
DEFAULT_EXPERT_MODULE = "expert"
DEFAULT_WHISPER_MODEL = "base"
DEFAULT_WHISPER_DEVICE = "auto"
DEFAULT_WHISPER_COMPUTE_TYPE = "int8"

_EXPERT_MODEL_CACHE: dict[str, Any] = {}
_WHISPER_MODEL_CACHE: dict[str, Any] = {}

PROMPT_EXAMPLE_TEMPLATE = """# Caterpillar Inspection Prompt (Example)

## Goal
Analyze one machine image and determine the closest checklist item, then judge PASS/FAIL/UNKNOWN.

## Checklist Context
Use the provided checklist entries and definitions. Match to exactly one best item.

## Evaluation Rules
1. First, produce a detailed visual description of visible parts and condition.
2. Scrutinize every visible region (foreground/background/periphery), not just the most obvious object.
3. Match the image to the single closest checklist entry.
4. Evaluate that entry's definition using visual evidence only.
5. If evidence is insufficient or part is not fully visible, output UNKNOWN.

## Strictness Policy
- Be conservative: do not return PASS unless visual evidence clearly supports a good condition and the matched component is sufficiently visible.
- If there is any visible safety-critical defect (cracks, leaks, missing hardware, severe corrosion, severe wear), return FAIL.
- If uncertainty exists, prefer UNKNOWN over PASS.

## PASS Signals
- Condition appears intact, functional, clean enough for operation.
- No visible leaks, cracks, missing hardware, deformation, or critical wear for the matched item.

## FAIL Signals
- Clear damage, leak, severe wear, missing/loose hardware, unsafe condition, or non-functional state.

## UNKNOWN Signals
- The matched component is partially/fully obscured, not visible, or image is inconclusive.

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


@dataclass
class ServerConfig:
    host: str
    port: int
    openai_base_url: str
    openai_model: str
    openai_small_model: str
    checklist_root: Path
    request_timeout_s: int
    default_prompt_log_path: Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run GPT inspection server")
    parser.add_argument("--host", default="0.0.0.0", help="Bind host")
    parser.add_argument("--port", type=int, default=8081, help="Bind port")
    parser.add_argument(
        "--openai-base-url",
        default=os.getenv("OPENAI_BASE_URL", DEFAULT_BASE_URL),
        help="OpenAI API base URL",
    )
    parser.add_argument(
        "--openai-model",
        default=os.getenv("OPENAI_MODEL", DEFAULT_OPENAI_MODEL),
        help="Main model used for /image",
    )
    parser.add_argument(
        "--openai-small-model",
        default=os.getenv("OPENAI_SMALL_MODEL", DEFAULT_OPENAI_SMALL_MODEL),
        help="Smaller model used for /generate_checklist",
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
    parser.add_argument(
        "--prompt-log-path",
        default=os.getenv("OPENAI_PROMPT_LOG_PATH", "gpt_prompt.log"),
        help="Default file path for logging prompts sent to /image model",
    )
    return parser.parse_args()


def _normalize_spaces(value: str) -> str:
    return " ".join(value.split())


def _normalize_label(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", value.lower()).strip()


def _parse_json_object(text: str) -> dict[str, Any]:
    stripped = text.strip()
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
    if isinstance(value, (int, float)):
        fval = float(value)
    elif isinstance(value, str):
        raw = value.strip().lower()
        if not raw:
            return 0.0

        label_map = {
            "very low": 0.1,
            "low": 0.25,
            "medium": 0.5,
            "med": 0.5,
            "high": 0.8,
            "very high": 0.95,
        }
        if raw in label_map:
            return label_map[raw]

        percent_match = re.match(r"^\s*(-?\d+(?:\.\d+)?)\s*%\s*$", raw)
        if percent_match:
            try:
                fval = float(percent_match.group(1)) / 100.0
            except Exception:
                return 0.0
        else:
            number_match = re.search(r"-?\d+(?:\.\d+)?", raw)
            if not number_match:
                return 0.0
            try:
                fval = float(number_match.group(0))
            except Exception:
                return 0.0
    else:
        return 0.0

    if 1.0 < fval <= 2.0:
        fval = 1.0
    elif 2.0 < fval <= 100.0:
        fval /= 100.0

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

    # Magic bytes fallback when caller sends raw base64 with no MIME hint.
    if raw.startswith(b"RIFF") and len(raw) >= 12 and raw[8:12] == b"WAVE":
        return ".wav"
    if len(raw) >= 12 and raw[4:8] == b"ftyp":
        return ".m4a"
    if raw.startswith(b"ID3"):
        return ".mp3"

    # Default to m4a for the current workflow.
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


def _clamp_unit(value: Any) -> float:
    try:
        v = float(value)
    except Exception:
        return 0.0
    if v < 0.0:
        return 0.0
    if v > 1.0:
        return 1.0
    return v


def _normalize_expert_label(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    raw = value.strip().upper()
    if raw in {"PASS", "PASSED", "OK", "GOOD"}:
        return "PASS"
    if raw in {"FAIL", "FAILED", "BAD"}:
        return "FAIL"
    return None


def _load_expert_model_cached(
    module_name: str,
    model_path: Path,
) -> tuple[Any, Any, dict[str, Any]]:
    model_path_resolved = model_path.resolve()
    if not model_path_resolved.exists():
        raise FileNotFoundError(f"expert model file not found: {model_path_resolved}")

    mtime_ns = model_path_resolved.stat().st_mtime_ns
    cache_key = f"{module_name}|{model_path_resolved}|{mtime_ns}"
    cached_key = _EXPERT_MODEL_CACHE.get("key")
    if cached_key == cache_key:
        meta = dict(_EXPERT_MODEL_CACHE.get("load_meta") or {})
        meta["cache_hit"] = True
        return (
            _EXPERT_MODEL_CACHE["module"],
            _EXPERT_MODEL_CACHE["model"],
            meta,
        )

    expert_module = importlib.import_module(module_name)
    load_meta: dict[str, Any] = {"interface": "unknown", "cache_hit": False}

    try:
        import torch
    except Exception as exc:
        raise RuntimeError(f"torch import failed for expert model load: {exc}") from exc

    raw_state = torch.load(str(model_path_resolved), map_location="cpu")
    if isinstance(raw_state, dict) and "state_dict" in raw_state and isinstance(raw_state["state_dict"], dict):
        raw_state = raw_state["state_dict"]
    if not isinstance(raw_state, dict):
        raise RuntimeError("expert checkpoint must be a state_dict dictionary")

    state = raw_state
    if state and all(isinstance(k, str) and k.startswith("module.") for k in state.keys()):
        state = {str(k)[7:]: v for k, v in state.items()}

    tiny_required = {
        "features.0.weight",
        "features.2.weight",
        "features.4.weight",
        "classifier.weight",
        "classifier.bias",
    }
    state_keys = {str(k) for k in state.keys()}
    if tiny_required.issubset(state_keys):
        try:
            from torchvision import transforms
            import torch.nn as nn
        except Exception as exc:
            raise RuntimeError(f"torchvision/nn import failed for tiny expert load: {exc}") from exc

        class _InternalTinyCNN(nn.Module):
            def __init__(self) -> None:
                super().__init__()
                self.features = nn.Sequential(
                    nn.Conv2d(3, 8, kernel_size=3, stride=2, padding=1),
                    nn.ReLU(inplace=True),
                    nn.Conv2d(8, 16, kernel_size=3, stride=2, padding=1),
                    nn.ReLU(inplace=True),
                    nn.Conv2d(16, 16, kernel_size=3, stride=2, padding=1),
                    nn.ReLU(inplace=True),
                    nn.AdaptiveAvgPool2d((1, 1)),
                )
                self.classifier = nn.Linear(16, 1)

            def forward(self, x: Any) -> Any:
                x = self.features(x)
                x = x.flatten(1)
                return self.classifier(x)

        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        model = _InternalTinyCNN().to(device)
        model.load_state_dict(state, strict=True)
        model.eval()

        transform = transforms.Compose(
            [
                transforms.Resize((96, 96)),
                transforms.ToTensor(),
                transforms.Normalize(mean=(0.5, 0.5, 0.5), std=(0.5, 0.5, 0.5)),
            ]
        )
        bundle = {"model": model, "device": device, "transform": transform}
        load_meta.update(
            {
                "interface": "tiny_checkpoint_internal",
                "device": str(device),
                "img_size": 96,
            }
        )
        _EXPERT_MODEL_CACHE.clear()
        _EXPERT_MODEL_CACHE.update(
            {
                "key": cache_key,
                "module": expert_module,
                "model": bundle,
                "load_meta": load_meta,
            }
        )
        return expert_module, bundle, dict(load_meta)

    # New expert interface: predict(model, image_path) + OverfitCNN class.
    if hasattr(expert_module, "predict") and hasattr(expert_module, "OverfitCNN"):
        img_size = int(getattr(expert_module, "IMG_SIZE", 128))
        device = getattr(
            expert_module,
            "DEVICE",
            torch.device("cuda" if torch.cuda.is_available() else "cpu"),
        )
        model = expert_module.OverfitCNN(img_size=img_size)
        partial_load = False
        try:
            load_result = model.load_state_dict(state, strict=True)
            missing = list(getattr(load_result, "missing_keys", []) or [])
            unexpected = list(getattr(load_result, "unexpected_keys", []) or [])
        except Exception:
            load_result = model.load_state_dict(state, strict=False)
            partial_load = True
            missing = list(getattr(load_result, "missing_keys", []) or [])
            unexpected = list(getattr(load_result, "unexpected_keys", []) or [])

        model = model.to(device)
        model.eval()

        load_meta.update(
            {
                "interface": "predict(model,image_path)",
                "img_size": img_size,
                "device": str(device),
                "partial_load": partial_load,
                "missing_keys_count": len(missing),
                "unexpected_keys_count": len(unexpected),
            }
        )
        if missing:
            load_meta["missing_keys_sample"] = missing[:8]
        if unexpected:
            load_meta["unexpected_keys_sample"] = unexpected[:8]

        _EXPERT_MODEL_CACHE.clear()
        _EXPERT_MODEL_CACHE.update(
            {
                "key": cache_key,
                "module": expert_module,
                "model": model,
                "load_meta": load_meta,
            }
        )
        return expert_module, model, dict(load_meta)

    # Legacy interface: predict_pass_fail(image_path, model_path=..., threshold=...)
    if hasattr(expert_module, "predict_pass_fail"):
        _EXPERT_MODEL_CACHE.clear()
        _EXPERT_MODEL_CACHE.update(
            {
                "key": cache_key,
                "module": expert_module,
                "model": None,
                "load_meta": {"interface": "predict_pass_fail", "cache_hit": False},
            }
        )
        return expert_module, None, {"interface": "predict_pass_fail", "cache_hit": False}

    raise RuntimeError(
        "unsupported expert module interface; expected either "
        "predict_pass_fail(...) or predict(model, image_path) + OverfitCNN"
    )


def _run_expert_hint(
    image_path: Path,
    model_path: Path,
    threshold: float,
    module_name: str = DEFAULT_EXPERT_MODULE,
) -> dict[str, Any]:
    out: dict[str, Any] = {
        "enabled": True,
        "image_path": str(image_path),
        "model_path": str(model_path),
        "module_name": module_name,
        "threshold": float(threshold),
    }

    if not image_path.exists():
        out["enabled"] = False
        out["error"] = f"expert image file not found: {image_path}"
        return out

    try:
        expert_module, loaded_model, load_meta = _load_expert_model_cached(
            module_name=module_name,
            model_path=model_path,
        )
        out.update(load_meta)
    except Exception as exc:
        out["enabled"] = False
        out["error"] = f"failed to load expert module/model: {exc}"
        return out

    try:
        # Legacy drop-in API.
        if hasattr(expert_module, "predict_pass_fail"):
            pred, prob_pass = expert_module.predict_pass_fail(
                str(image_path),
                model_path=str(model_path),
                threshold=float(threshold),
            )
            pred_i = int(pred)
            prob_pass_f = _clamp_unit(prob_pass)
            pred_status = "PASS" if pred_i == 1 else "FAIL"
            pred_conf = prob_pass_f if pred_status == "PASS" else (1.0 - prob_pass_f)
            out.update(
                {
                    "pred": pred_i,
                    "hint_status": pred_status,
                    "prob_pass": prob_pass_f,
                    "hint_confidence": _clamp_unit(pred_conf),
                }
            )
            return out

        if out.get("interface") == "tiny_checkpoint_internal" and isinstance(loaded_model, dict):
            try:
                import torch
                from PIL import Image
            except Exception as exc:
                raise RuntimeError(f"tiny expert runtime imports failed: {exc}") from exc

            model = loaded_model.get("model")
            device = loaded_model.get("device")
            transform = loaded_model.get("transform")
            if model is None or device is None or transform is None:
                raise RuntimeError("tiny expert bundle missing model/device/transform")

            with Image.open(image_path).convert("RGB") as image:
                x = transform(image).unsqueeze(0).to(device)
            with torch.no_grad():
                logit = float(model(x).item())
                prob_pass_f = _clamp_unit(torch.sigmoid(torch.tensor(logit)).item())

            pred_i = 1 if prob_pass_f >= float(threshold) else 0
            pred_status = "PASS" if pred_i == 1 else "FAIL"
            pred_conf = prob_pass_f if pred_status == "PASS" else (1.0 - prob_pass_f)
            out.update(
                {
                    "pred": pred_i,
                    "hint_status": pred_status,
                    "prob_pass": prob_pass_f,
                    "hint_confidence": _clamp_unit(pred_conf),
                }
            )
            return out

        # New API: predict(model, image_path) -> (label_str, confidence/prob_pass)
        if hasattr(expert_module, "predict") and loaded_model is not None:
            label_raw, score_raw = expert_module.predict(loaded_model, str(image_path))
            label_norm = _normalize_expert_label(label_raw)
            prob_pass_f = _clamp_unit(score_raw)

            if label_norm is None:
                label_norm = "PASS" if prob_pass_f >= float(threshold) else "FAIL"

            pred_i = 1 if label_norm == "PASS" else 0
            pred_conf = prob_pass_f if label_norm == "PASS" else (1.0 - prob_pass_f)
            out.update(
                {
                    "label_raw": str(label_raw),
                    "pred": pred_i,
                    "hint_status": label_norm,
                    "prob_pass": prob_pass_f,
                    "hint_confidence": _clamp_unit(pred_conf),
                }
            )
            return out

        out["enabled"] = False
        out["error"] = "expert module loaded but no supported inference entrypoint found"
        return out
    except Exception as exc:
        out["enabled"] = False
        out["error"] = f"expert inference failed: {exc}"
        return out


def _format_expert_hints_for_prompt(hint: dict[str, Any] | None) -> str:
    if not hint:
        return "- Expert unavailable."

    if not bool(hint.get("enabled")):
        detail = str(hint.get("error") or "unknown expert error")
        return f"- Expert unavailable: {detail}"

    status = str(hint.get("hint_status") or "UNKNOWN")
    try:
        prob_pass = float(hint.get("prob_pass"))
    except Exception:
        prob_pass = 0.0
    try:
        conf = float(hint.get("hint_confidence"))
    except Exception:
        conf = 0.0
    try:
        threshold = float(hint.get("threshold"))
    except Exception:
        threshold = 0.5
    model_path = str(hint.get("model_path") or "")
    module_name = str(hint.get("module_name") or "")
    interface = str(hint.get("interface") or "")

    return (
        f"- Expert predicted {status} (binary pass/fail auxiliary model)\n"
        f"- prob_pass={prob_pass:.4f}, hint_confidence={conf:.4f}, threshold={threshold:.2f}\n"
        f"- expert_model={model_path}\n"
        f"- expert_module={module_name}, interface={interface}\n"
        "- Use this as a weak prior only; if visual evidence conflicts, prefer visual evidence."
    )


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


def _load_whisper_model_cached(
    model_name: str,
    device: str,
    compute_type: str,
) -> Any:
    key = f"{model_name}|{device}|{compute_type}"
    if _WHISPER_MODEL_CACHE.get("key") == key and _WHISPER_MODEL_CACHE.get("model") is not None:
        return _WHISPER_MODEL_CACHE["model"]

    try:
        from faster_whisper import WhisperModel
    except Exception as exc:
        raise RuntimeError(
            f"faster-whisper is not available: {exc}. "
            "Install with: pip install faster-whisper"
        ) from exc

    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    _WHISPER_MODEL_CACHE.clear()
    _WHISPER_MODEL_CACHE.update({"key": key, "model": model})
    return model


def _transcribe_with_fast_whisper(audio_path: Path, payload: dict[str, Any]) -> str:
    model_name = str(payload.get("whisper_model") or DEFAULT_WHISPER_MODEL).strip()
    device = str(payload.get("whisper_device") or DEFAULT_WHISPER_DEVICE).strip()
    compute_type = str(
        payload.get("whisper_compute_type") or DEFAULT_WHISPER_COMPUTE_TYPE
    ).strip()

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
    temperature = payload.get("whisper_temperature")
    if temperature is not None:
        try:
            temperature = float(temperature)
        except Exception as exc:
            raise ValueError(f"invalid whisper_temperature: {exc}") from exc

    model = _load_whisper_model_cached(model_name, device, compute_type)
    kwargs: dict[str, Any] = {
        "beam_size": beam_size,
        "best_of": best_of,
        "vad_filter": vad_filter,
    }
    if language:
        kwargs["language"] = language
    if temperature is not None:
        kwargs["temperature"] = temperature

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


def _resolve_transcript(payload: dict[str, Any]) -> tuple[str | None, str | None, Path | None]:
    provided = payload.get("transcript")
    if isinstance(provided, str) and provided.strip():
        return provided.strip(), "provided", None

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
        return None, None, None

    transcribe_mode = str(payload.get("transcribe_mode") or "fast-whisper").strip().lower()
    if transcribe_mode in {"fast-whisper", "faster-whisper", "whisper"}:
        try:
            transcript = _transcribe_with_fast_whisper(audio_path, payload)
            return transcript, "fast-whisper", temp_path
        except Exception as whisper_exc:
            command_template = payload.get("transcribe_command")
            if not isinstance(command_template, str) or not command_template.strip():
                command_template = os.getenv("AUDIO_TRANSCRIBE_COMMAND", "").strip()
            if command_template:
                transcript = _run_transcribe_command(command_template, audio_path)
                return transcript, "command-fallback", temp_path
            raise RuntimeError(
                f"fast-whisper transcription failed: {whisper_exc}"
            ) from whisper_exc

    if transcribe_mode == "command":
        command_template = payload.get("transcribe_command")
        if not isinstance(command_template, str) or not command_template.strip():
            command_template = os.getenv("AUDIO_TRANSCRIBE_COMMAND", "").strip()
        if not command_template:
            raise ValueError(
                "transcribe_mode=command but no transcribe_command is configured."
            )
        transcript = _run_transcribe_command(command_template, audio_path)
        return transcript, "command", temp_path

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
                # Handle manual rows that wrap part labels, e.g. "(if equipped)".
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

        # Continuation line for wrapped definitions.
        if pending_idx is not None:
            current = items[pending_idx]
            current["definition"] = _normalize_spaces(
                f"{current.get('definition', '')} {cleaned}"
            )
            continue

    return items


def _build_part_specific_fallback_prompt(part: str, checklist_items: list[dict[str, str]]) -> str:
    lines = [
        f"# {part.replace('_', ' ').title()} Inspection Prompt",
        "",
        "## Goal",
        "Analyze one machine image and determine the closest checklist item, then judge PASS/FAIL/UNKNOWN.",
        "",
        "## Checklist Entries (Use These Exact Items)",
    ]

    for item in checklist_items:
        code = item.get("code", "").strip() or "n/a"
        section = item.get("section", "UNKNOWN")
        label = item.get("item", "")
        definition = item.get("definition", "").strip() or label
        lines.append(f"- [{code}] ({section}) {label} :: {definition}")

    lines.extend(
        [
            "",
            "## Evaluation Rules",
            "1. First, provide a detailed visual description and scrutinize every visible region.",
            "2. Select exactly one closest checklist item from the list above.",
            "3. Evaluate PASS/FAIL/UNKNOWN based on the matched checklist definition only.",
            "4. Be conservative: if uncertain or visibility is incomplete, choose UNKNOWN instead of PASS.",
            "5. Any clear safety-critical defect should lead to FAIL.",
            "6. Fill out checklist items in depth for all relevant visible components (not only one line item).",
            "",
            "## Required Output (JSON only)",
            "{",
            '  "detailed_description": "string",',
            '  "checklist_code": "string",',
            '  "checklist_item": "string",',
            '  "checklist_definition": "string",',
            '  "status": "PASS|FAIL|UNKNOWN",',
            '  "score": 0,',
            '  "confidence": 0.0,',
            '  "reason": "string",',
            '  "inspector_directions": "string",',
            '  "checklist_fillout": [',
            "    {",
            '      "checklist_code": "string",',
            '      "checklist_item": "string",',
            '      "checklist_definition": "string",',
            '      "observed_evidence": "string",',
            '      "status": "PASS|FAIL|UNKNOWN",',
            '      "score": 0,',
            '      "confidence": 0.0,',
            '      "reason": "string",',
            '      "recommended_action": "string"',
            "    }",
            "  ]",
            "}",
            "",
        ]
    )
    return "\n".join(lines)


def _count_prompt_item_mentions(prompt_text: str, checklist_items: list[dict[str, str]]) -> int:
    text = prompt_text.lower()
    seen = set()
    for item in checklist_items:
        name = item.get("item", "").strip().lower()
        if len(name) < 6:
            continue
        if name in text:
            seen.add(name)
    return len(seen)


def _default_inspector_directions(status: str, confidence: float) -> str:
    conf = _clamp_confidence(confidence)
    low_confidence = (status == "UNKNOWN") or (conf < 0.6)

    if status == "PASS":
        msg = "I found this and it looked okay to me."
    elif status == "FAIL":
        msg = "I found this and it looked bad to me."
    else:
        msg = "I found this and it looked uncertain to me."

    if low_confidence:
        msg = f"{msg} Please inspect clearly if you want to double-check."
    return msg


def _format_checklist_for_prompt(items: list[dict[str, str]], raw_text: str) -> str:
    if items:
        lines = []
        for item in items:
            code = item.get("code", "").strip() or "n/a"
            section = item.get("section", "UNKNOWN")
            label = item.get("item", "")
            definition = item.get("definition", "").strip() or label
            lines.append(
                f"- code={code} | section={section} | item={label} | definition={definition}"
            )
        return "\n".join(lines)

    return raw_text[:12000]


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


def _normalize_checklist_fillout(
    value: Any, items: list[dict[str, str]]
) -> list[dict[str, Any]]:
    if isinstance(value, list):
        raw_entries = value
    elif isinstance(value, dict):
        raw_entries = [value]
    else:
        raw_entries = []

    out: list[dict[str, Any]] = []
    for raw in raw_entries[:25]:
        if not isinstance(raw, dict):
            continue

        raw_code = str(raw.get("checklist_code") or raw.get("code") or "").strip()
        raw_item = str(raw.get("checklist_item") or raw.get("item") or "").strip()
        code, item, matched_definition = _pick_best_checklist_match(
            wanted_code=raw_code,
            wanted_item=raw_item,
            items=items,
        )

        definition = str(
            raw.get("checklist_definition") or raw.get("definition") or ""
        ).strip()
        if matched_definition.strip():
            definition = matched_definition.strip()
        if not definition:
            definition = item

        observed_evidence = str(
            raw.get("observed_evidence")
            or raw.get("evidence")
            or raw.get("observation")
            or ""
        ).strip()
        reason = str(raw.get("reason") or "").strip()
        recommended_action = str(
            raw.get("recommended_action") or raw.get("action") or ""
        ).strip()

        if not (code or item or definition or observed_evidence or reason):
            continue

        out.append(
            {
                "checklist_code": code,
                "checklist_item": item,
                "checklist_definition": definition,
                "observed_evidence": observed_evidence,
                "status": _normalize_status(raw.get("status")),
                "score": _clamp_score(raw.get("score")),
                "confidence": _clamp_confidence(raw.get("confidence")),
                "reason": reason,
                "recommended_action": recommended_action,
            }
        )

    return out


def _utc_now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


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
                "checklist_definition": str(update.get("checklist_definition") or "").strip()
                or update_item,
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


def _parse_secrets_file(path: Path) -> str | None:
    if not path.exists():
        return None

    for raw_line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue

        if line.startswith("export "):
            line = line[len("export ") :].strip()

        if "=" in line:
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key in {"OPENAI_API_KEY", "OPENAI_KEY", "API_KEY"} and value:
                return value
            continue

        if line.startswith("sk-"):
            return line

    return None


def _load_openai_api_key(payload: dict[str, Any]) -> str:
    direct = payload.get("openai_api_key")
    if isinstance(direct, str) and direct.strip():
        return direct.strip()

    env_key = os.getenv("OPENAI_API_KEY", "").strip()
    if env_key:
        return env_key

    secrets_path = Path(str(payload.get("secrets_path") or ".SECRETS")).expanduser()
    file_key = _parse_secrets_file(secrets_path)
    if file_key:
        return file_key

    raise ValueError(
        "OpenAI API key not found. Set OPENAI_API_KEY env, pass openai_api_key in request, "
        "or put it in .SECRETS."
    )


def _extract_message_content(body: dict[str, Any]) -> str:
    choices = body.get("choices")
    if not isinstance(choices, list) or not choices:
        raise RuntimeError("OpenAI response missing choices")

    msg = choices[0].get("message")
    if not isinstance(msg, dict):
        raise RuntimeError("OpenAI response missing choices[0].message")

    refusal = msg.get("refusal")
    if isinstance(refusal, str) and refusal.strip():
        raise RuntimeError(f"OpenAI model refusal: {refusal.strip()}")

    content = msg.get("content")
    if isinstance(content, str):
        return content.strip()

    if isinstance(content, list):
        chunks: list[str] = []
        refusals: list[str] = []
        for part in content:
            if not isinstance(part, dict):
                continue

            ptype = str(part.get("type") or "").strip().lower()
            text_val = part.get("text")

            if ptype in {"text", "output_text"}:
                if isinstance(text_val, str):
                    chunks.append(text_val)
                elif isinstance(text_val, dict):
                    nested = text_val.get("value")
                    if isinstance(nested, str):
                        chunks.append(nested)
                continue

            if ptype == "refusal":
                r = part.get("refusal")
                if isinstance(r, str) and r.strip():
                    refusals.append(r.strip())
                elif isinstance(text_val, str) and text_val.strip():
                    refusals.append(text_val.strip())
                continue

            # Fallback for nonstandard wrappers that still carry text.
            if isinstance(text_val, str) and text_val.strip():
                chunks.append(text_val)
            elif isinstance(part.get("content"), str) and str(part.get("content")).strip():
                chunks.append(str(part.get("content")).strip())

        merged = "\n".join([c.strip() for c in chunks if c.strip()])
        if merged:
            return merged
        if refusals:
            raise RuntimeError(f"OpenAI model refusal: {' | '.join(refusals)}")
        return ""

    return ""


def _extract_openai_error(response: requests.Response) -> str:
    try:
        data = response.json()
    except Exception:
        text = response.text.strip()
        return text[:400] if text else f"HTTP {response.status_code}"

    err = data.get("error")
    if not isinstance(err, dict):
        return f"HTTP {response.status_code}"

    message = str(err.get("message") or "").strip()
    err_type = str(err.get("type") or "").strip()
    err_code = str(err.get("code") or "").strip()

    parts = []
    if err_type:
        parts.append(f"type={err_type}")
    if err_code:
        parts.append(f"code={err_code}")
    if message:
        parts.append(f"message={message}")
    return " | ".join(parts) if parts else f"HTTP {response.status_code}"


def _is_gpt5_family_model(model: str) -> bool:
    return model.strip().lower().startswith("gpt-5")


def _apply_model_compat_payload_fields(
    payload: dict[str, Any],
    model: str,
    *,
    max_output_tokens: int,
    temperature: float | None = None,
    force_json_response: bool = False,
) -> dict[str, Any]:
    payload["model"] = model
    if _is_gpt5_family_model(model):
        # GPT-5 chat-completions compatibility: avoid knobs that often 400.
        payload["max_completion_tokens"] = int(max_output_tokens)
        payload.pop("max_tokens", None)
        payload.pop("temperature", None)
        payload.pop("response_format", None)
    else:
        payload["max_tokens"] = int(max_output_tokens)
        payload.pop("max_completion_tokens", None)
        if temperature is not None:
            payload["temperature"] = float(temperature)
        if force_json_response:
            payload["response_format"] = {"type": "json_object"}
    return payload


def _post_openai_chat(
    base_url: str,
    api_key: str,
    payload: dict[str, Any],
    timeout_s: int,
    max_retries: int,
) -> dict[str, Any]:
    url = f"{base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    retries = max(0, int(max_retries))
    attempts = retries + 1
    last_response: requests.Response | None = None

    for attempt in range(attempts):
        response = requests.post(url, headers=headers, json=payload, timeout=timeout_s)
        last_response = response
        if response.status_code == 429:
            if attempt >= attempts - 1:
                break

            retry_after_header = response.headers.get("Retry-After", "").strip()
            wait_s: float
            try:
                wait_s = float(retry_after_header)
            except Exception:
                wait_s = float(min(2 ** attempt, 20))
            if wait_s < 0:
                wait_s = 0.0
            time.sleep(wait_s)
            continue

        if response.status_code >= 400:
            detail = _extract_openai_error(response)
            raise requests.HTTPError(
                f"OpenAI request failed (status {response.status_code}): {detail}",
                response=response,
            )

        try:
            return response.json()
        except Exception:
            raise requests.HTTPError(
                f"OpenAI response was not valid JSON (status {response.status_code})",
                response=response,
            )

    if last_response is None:
        raise RuntimeError("OpenAI request failed before receiving any response")

    detail = _extract_openai_error(last_response)
    raise requests.HTTPError(
        f"OpenAI request failed after retries (status {last_response.status_code}): {detail}",
        response=last_response,
    )


def _write_openai_prompt_to_file(
    log_path: Path,
    model: str,
    system_prompt: str,
    user_text: str,
    image_data_url: str,
    image_detail: str,
) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)

    image_mime = "unknown"
    if image_data_url.startswith("data:"):
        m = re.match(r"^data:([^;]+);base64,", image_data_url, flags=re.IGNORECASE)
        if m:
            image_mime = m.group(1).strip() or "unknown"

    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    lines = [
        "=== OPENAI PROMPT START ===",
        f"timestamp: {ts}",
        f"model: {model}",
        "--- system ---",
        system_prompt,
        "--- user ---",
        user_text,
        "--- image ---",
        f"detail={image_detail}",
        f"mime={image_mime}",
        f"data_url_len={len(image_data_url)}",
        "data_url=<omitted>",
        "=== OPENAI PROMPT END ===",
        "",
    ]
    with log_path.open("a", encoding="utf-8") as f:
        f.write("\n".join(lines))


def _strip_code_fences(text: str) -> str:
    t = text.strip()
    if not t.startswith("```"):
        return t

    lines = t.splitlines()
    if lines and lines[0].startswith("```"):
        lines = lines[1:]
    while lines and lines[-1].strip().startswith("```"):
        lines = lines[:-1]
    return "\n".join(lines).strip()


def _resolve_part_dir(checklist_root: Path, part: str) -> Path:
    raw = part.strip()
    if not raw:
        raise ValueError("'part' is required")

    safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", raw.lower()).strip("._")
    if not safe or safe in {".", ".."}:
        raise ValueError("invalid part name")

    root = checklist_root.expanduser().resolve()
    part_dir = (root / safe).resolve()

    if root not in part_dir.parents:
        raise ValueError("invalid part path")
    return part_dir


def _find_manual_pdfs(part_dir: Path) -> list[Path]:
    return sorted([p for p in part_dir.iterdir() if p.is_file() and p.suffix.lower() == ".pdf"])


def _choose_manual_pdf(pdf_files: list[Path], manual_hint: str | None = None) -> Path:
    if not pdf_files:
        raise ValueError("no manual PDF files found in part directory")

    if manual_hint:
        hint = _normalize_label(manual_hint)
        if hint:
            best: Path | None = None
            best_ratio = 0.0
            for pdf in pdf_files:
                label = _normalize_label(pdf.name)
                if hint in label:
                    return pdf
                ratio = difflib.SequenceMatcher(None, hint, label).ratio()
                if ratio > best_ratio:
                    best_ratio = ratio
                    best = pdf
            if best is not None and best_ratio >= 0.2:
                return best

    # Default preference: safety/maintenance inspection forms.
    preferred_keywords = [
        "safety",
        "maint",
        "inspection",
    ]
    scored: list[tuple[int, Path]] = []
    for pdf in pdf_files:
        name = pdf.name.lower()
        score = sum(1 for k in preferred_keywords if k in name)
        scored.append((score, pdf))
    scored.sort(key=lambda x: (-x[0], x[1].name))
    return scored[0][1]


def _find_existing_prompt_file(part_dir: Path) -> Path | None:
    default_path = part_dir / DEFAULT_PROMPT_FILENAME
    if default_path.exists():
        return default_path

    candidates = []
    for p in sorted(part_dir.iterdir()):
        if not p.is_file():
            continue
        if p.suffix.lower() not in {".md", ".txt"}:
            continue
        if "prompt" in p.name.lower():
            candidates.append(p)

    return candidates[0] if candidates else None


def _build_prompt_file_content(prompt_text: str, part: str, source_manual: str, model: str) -> str:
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
    metadata: dict[str, str] = {}
    out_lines: list[str] = []

    meta_pattern = re.compile(r"^<!--\s*([a-zA-Z0-9_\-]+)\s*:\s*(.*?)\s*-->$")
    for line in text.splitlines():
        m = meta_pattern.match(line.strip())
        if m:
            metadata[m.group(1).strip()] = m.group(2).strip()
            continue
        out_lines.append(line)

    prompt_text = "\n".join(out_lines).strip()
    return prompt_text, metadata


def _call_small_model_generate_prompt(
    base_url: str,
    api_key: str,
    model: str,
    part: str,
    manual_filename: str,
    checklist_for_prompt: str,
    manual_text_excerpt: str,
    timeout_s: int,
    max_retries: int,
) -> str:
    system_prompt = (
        "You create concise, high-quality checklist inspection prompts for machine image analysis. "
        "Return only markdown prompt text, no explanations, no code fences."
    )

    user_prompt = (
        f"Create a markdown prompt for part '{part}' using manual '{manual_filename}'.\n\n"
        "The generated prompt must follow the same pass/fail structured style as good PASS/FAIL prompt examples.\n"
        "It must tell the vision model to:\n"
        "1) Describe the image in detail first, scrutinizing every visible region.\n"
        "2) Match exactly one closest checklist item.\n"
        "3) Evaluate PASS/FAIL/UNKNOWN using that item definition.\n"
        "4) Enforce conservative logic: do not PASS unless evidence is clear and visibility is sufficient; use UNKNOWN on uncertainty.\n"
        "5) Include checklist_fillout with multiple detailed checklist entries for visible/relevant components.\n"
        "6) Return strict JSON with fields: detailed_description, checklist_code, checklist_item, checklist_definition, status, score, confidence, reason, inspector_directions, checklist_fillout.\n"
        "7) score is 0-100, confidence is 0.0-1.0.\n\n"
        "Use this example format reference:\n"
        f"{PROMPT_EXAMPLE_TEMPLATE}\n\n"
        "Checklist entries extracted from manual:\n"
        f"{checklist_for_prompt}\n\n"
        "Manual text excerpt (context):\n"
        f"{manual_text_excerpt}\n"
    )

    payload: dict[str, Any] = {
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    payload = _apply_model_compat_payload_fields(
        payload,
        model,
        max_output_tokens=1400,
        temperature=0.2,
        force_json_response=False,
    )

    body = _post_openai_chat(
        base_url=base_url,
        api_key=api_key,
        payload=payload,
        timeout_s=timeout_s,
        max_retries=max_retries,
    )
    return _strip_code_fences(_extract_message_content(body))


def _call_openai_vision_with_prompt(
    base_url: str,
    api_key: str,
    model: str,
    generated_prompt: str,
    checklist_for_prompt: str,
    expert_hint: dict[str, Any] | None,
    image_data_url: str,
    image_detail: str,
    prompt_log_path: Path,
    timeout_s: int,
    max_retries: int,
) -> dict[str, Any]:
    expert_hints_block = _format_expert_hints_for_prompt(expert_hint)

    system_prompt = (
        "You are an inspection adjudication assistant. "
        "Follow the user-provided generated inspection prompt. "
        "Return JSON only with fields: detailed_description, checklist_code, checklist_item, "
        "checklist_definition, status, score, confidence, reason, inspector_directions, checklist_fillout. "
        "status must be exactly PASS, FAIL, or UNKNOWN. "
        "score must be an integer 0-100. confidence must be numeric 0.0 to 1.0. "
        "Be conservative: inspect every visible region and do not output PASS unless evidence is clear."
    )

    user_text = (
        "Generated inspection prompt to apply:\n"
        f"{generated_prompt}\n\n"
        "Checklist entry reference:\n"
        f"{checklist_for_prompt}\n\n"
        "Inspection strictness requirements:\n"
        "- Scrutinize every visible part/region of the image before deciding.\n"
        "- Treat uncertainty or incomplete visibility as UNKNOWN, not PASS.\n"
        "- Any clear safety-critical defect should be FAIL.\n"
        "- Fill out checklist_fillout in depth with multiple relevant checklist entries when visible.\n\n"
        "Expert hints (auxiliary):\n"
        f"{expert_hints_block}\n"
    )

    detail_value = image_detail if image_detail in {"low", "high", "auto"} else "auto"
    _write_openai_prompt_to_file(
        log_path=prompt_log_path,
        model=model,
        system_prompt=system_prompt,
        user_text=user_text,
        image_data_url=image_data_url,
        image_detail=detail_value,
    )

    payload: dict[str, Any] = {
        "messages": [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_text},
                    {
                        "type": "image_url",
                        "image_url": {"url": image_data_url, "detail": detail_value},
                    },
                ],
            },
        ],
    }
    payload = _apply_model_compat_payload_fields(
        payload,
        model,
        max_output_tokens=1000,
        temperature=0.1,
        force_json_response=True,
    )

    body = _post_openai_chat(
        base_url=base_url,
        api_key=api_key,
        payload=payload,
        timeout_s=timeout_s,
        max_retries=max_retries,
    )
    content = _extract_message_content(body)
    if content.strip():
        return _parse_json_object(content)

    # Some models occasionally return empty content in JSON mode.
    # Retry once without response_format and parse free-form JSON.
    fallback_payload = {
        "messages": payload["messages"],
    }
    fallback_payload = _apply_model_compat_payload_fields(
        fallback_payload,
        model,
        max_output_tokens=1000,
        temperature=0.1,
        force_json_response=False,
    )
    fallback_body = _post_openai_chat(
        base_url=base_url,
        api_key=api_key,
        payload=fallback_payload,
        timeout_s=timeout_s,
        max_retries=max_retries,
    )
    fallback_content = _extract_message_content(fallback_body)
    if not fallback_content.strip():
        raise RuntimeError(
            "OpenAI model returned empty content (including fallback without JSON mode)."
        )
    return _parse_json_object(fallback_content)


class GPTInspectionAgent:
    def __init__(self, config: ServerConfig) -> None:
        self.config = config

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

        manual_text = _extract_pdf_text_with_ghostscript(selected_pdf)
        checklist_items = _parse_checklist_items(manual_text)
        checklist_for_prompt = _format_checklist_for_prompt(checklist_items, manual_text)
        manual_excerpt = manual_text[:28000]

        if not checklist_items:
            raise RuntimeError(
                "No checklist items could be extracted from the selected manual. "
                "Cannot generate a part-specific prompt."
            )

        state_path = _checklist_state_path(part_dir)
        state = _build_checklist_state(
            part=part_dir.name,
            source_manual=selected_pdf.name,
            checklist_items=checklist_items,
        )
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
                    "persistent_checklist_reset": True,
                    "persistent_checklist_path": str(state_path),
                    "elapsed_ms": elapsed_ms,
                },
            }

        api_key = _load_openai_api_key(payload)
        base_url = str(payload.get("openai_base_url") or self.config.openai_base_url)
        small_model = str(
            payload.get("openai_small_model")
            or payload.get("small_model")
            or self.config.openai_small_model
        )
        max_retries = int(payload.get("max_retries") or 3)

        generated_prompt = _call_small_model_generate_prompt(
            base_url=base_url,
            api_key=api_key,
            model=small_model,
            part=part_dir.name,
            manual_filename=selected_pdf.name,
            checklist_for_prompt=checklist_for_prompt,
            manual_text_excerpt=manual_excerpt,
            timeout_s=self.config.request_timeout_s,
            max_retries=max_retries,
        ).strip()

        if not generated_prompt:
            raise RuntimeError("small model returned empty generated prompt")

        mention_count = _count_prompt_item_mentions(generated_prompt, checklist_items)
        required_mentions_default = max(
            8,
            min(40, max(1, len(checklist_items) // 4)),
        )
        required_mentions = int(
            payload.get("min_prompt_item_mentions") or required_mentions_default
        )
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
                "force_regenerate": force_regenerate,
                "prompt_item_mentions": mention_count,
                "min_prompt_item_mentions": required_mentions,
                "used_fallback_prompt": used_fallback_prompt,
                "persistent_checklist_reset": True,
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
            raise ValueError(
                f"No prompt found in {part_dir}. Call /generate_checklist first."
            )

        generated_prompt, prompt_meta = _load_prompt_file(prompt_file)
        if not generated_prompt.strip():
            raise ValueError(f"prompt file is empty: {prompt_file}")

        image_data_url, image_raw, _image_mime = _image_payload_to_data(payload)
        last_frame_path = _save_last_frame_jpg(part_dir, image_raw)

        manual_hint_from_meta = prompt_meta.get("source_manual")
        manual_hint_from_payload = payload.get("manual_hint")
        manual_hint = None
        if isinstance(manual_hint_from_payload, str) and manual_hint_from_payload.strip():
            manual_hint = manual_hint_from_payload.strip()
        elif isinstance(manual_hint_from_meta, str) and manual_hint_from_meta.strip():
            manual_hint = manual_hint_from_meta.strip()

        pdf_files = _find_manual_pdfs(part_dir)
        selected_pdf = _choose_manual_pdf(pdf_files, manual_hint=manual_hint)
        manual_text = _extract_pdf_text_with_ghostscript(selected_pdf)
        checklist_items = _parse_checklist_items(manual_text)
        if not checklist_items:
            raise RuntimeError(
                "No checklist items could be extracted from the selected manual. "
                "Cannot run /image evaluation reliably."
            )
        checklist_for_prompt = _format_checklist_for_prompt(checklist_items, manual_text)
        state_path = _checklist_state_path(part_dir)
        if state_path.exists():
            state = _load_checklist_state(state_path)
        else:
            state = _build_checklist_state(
                part=part_dir.name,
                source_manual=selected_pdf.name,
                checklist_items=checklist_items,
            )
            _save_checklist_state(state_path, state)

        api_key = _load_openai_api_key(payload)
        transcript, transcript_source, temp_audio_path = _resolve_transcript(payload)
        inspector_note_entry: dict[str, Any] | None = None
        if isinstance(transcript, str) and transcript.strip():
            inspector_note_entry = _append_inspector_note(
                state=state,
                note_text=transcript.strip(),
                source=transcript_source or "fast-whisper",
                image_path=str(last_frame_path),
            )
            _save_checklist_state(state_path, state)

        try:
            openai_base_url = str(payload.get("openai_base_url") or self.config.openai_base_url)
            openai_model = str(payload.get("openai_model") or self.config.openai_model)
            image_detail = str(payload.get("image_detail") or "auto").strip().lower()
            prompt_log_path = Path(
                str(payload.get("prompt_log_path") or self.config.default_prompt_log_path)
            ).expanduser()
            max_retries = int(payload.get("max_retries") or 3)
            strict_mode = bool(payload.get("strict_mode", True))
            expert_enabled = bool(payload.get("expert_enabled", True))
            expert_module_name = str(payload.get("expert_module") or DEFAULT_EXPERT_MODULE).strip()
            expert_model_path = Path(
                str(
                    payload.get("expert_model_path")
                    or (Path(__file__).resolve().parent / DEFAULT_EXPERT_MODEL_FILENAME)
                )
            ).expanduser()
            try:
                expert_threshold = float(payload.get("expert_threshold") or 0.5)
            except Exception as exc:
                raise ValueError(f"invalid expert_threshold: {exc}") from exc
            try:
                pass_confidence_threshold = float(payload.get("pass_confidence_threshold") or 0.85)
            except Exception as exc:
                raise ValueError(f"invalid pass_confidence_threshold: {exc}") from exc

            expert_hint: dict[str, Any] | None = None
            if expert_enabled:
                expert_hint = _run_expert_hint(
                    image_path=last_frame_path,
                    model_path=expert_model_path,
                    threshold=expert_threshold,
                    module_name=expert_module_name,
                )

            decision_raw = _call_openai_vision_with_prompt(
                base_url=openai_base_url,
                api_key=api_key,
                model=openai_model,
                generated_prompt=generated_prompt,
                checklist_for_prompt=checklist_for_prompt,
                expert_hint=expert_hint,
                image_data_url=image_data_url,
                image_detail=image_detail,
                prompt_log_path=prompt_log_path,
                timeout_s=self.config.request_timeout_s,
                max_retries=max_retries,
            )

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
            confidence = _clamp_confidence(decision_raw.get("confidence"))
            score = _clamp_score(decision_raw.get("score"))

            reason = str(decision_raw.get("reason") or "").strip()
            if not reason:
                reason = "No explicit rationale returned by GPT model."

            if strict_mode and status == "PASS" and confidence < pass_confidence_threshold:
                status = "UNKNOWN"
                reason = (
                    f"{reason} Downgraded to UNKNOWN by strict mode because "
                    f"confidence {confidence:.2f} < threshold {pass_confidence_threshold:.2f}."
                )

            inspector_directions = _default_inspector_directions(
                status=status,
                confidence=confidence,
            )

            detailed_description = str(decision_raw.get("detailed_description") or "").strip()
            if not detailed_description:
                detailed_description = "No detailed description returned by GPT model."

            checklist_fillout = _normalize_checklist_fillout(
                decision_raw.get("checklist_fillout"),
                checklist_items,
            )
            if strict_mode:
                for entry in checklist_fillout:
                    if (
                        entry.get("status") == "PASS"
                        and float(entry.get("confidence") or 0.0) < pass_confidence_threshold
                    ):
                        entry["status"] = "UNKNOWN"
                        entry_reason = str(entry.get("reason") or "").strip()
                        entry["reason"] = (
                            f"{entry_reason} Downgraded to UNKNOWN by strict mode because "
                            f"confidence {float(entry.get('confidence') or 0.0):.2f} < "
                            f"threshold {pass_confidence_threshold:.2f}."
                        ).strip()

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

            merge_stats = _merge_fillout_into_checklist_state(
                state=state,
                checklist_fillout=checklist_fillout,
            )
            _save_checklist_state(state_path, state)
            state_summary = _checklist_state_summary(
                state.get("items", []) if isinstance(state.get("items"), list) else []
            )

            elapsed_ms = int((time.time() - started) * 1000)
            return {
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
                "hints": {"expert": expert_hint},
                "checklist_fillout": checklist_fillout,
                "metadata": {
                    "part": part_dir.name,
                    "prompt_path": str(prompt_file),
                    "source_manual": selected_pdf.name,
                    "checklist_items_extracted": len(checklist_items),
                    "transcript_source": transcript_source,
                    "openai_model": openai_model,
                    "openai_base_url": openai_base_url,
                    "image_detail": image_detail,
                    "last_frame_jpg_path": str(last_frame_path),
                    "persistent_checklist_path": str(state_path),
                    "persistent_checklist_summary": state_summary,
                    "persistent_checklist_merge": merge_stats,
                    "inspector_note_added": inspector_note_entry is not None,
                    "inspector_notes_count": len(
                        state.get("inspector_notes", [])
                        if isinstance(state.get("inspector_notes"), list)
                        else []
                    ),
                    "prompt_log_path": str(prompt_log_path),
                    "max_retries": max_retries,
                    "expert_enabled": expert_enabled,
                    "expert_module": expert_module_name,
                    "expert_model_path": str(expert_model_path),
                    "expert_threshold": expert_threshold,
                    "strict_mode": strict_mode,
                    "pass_confidence_threshold": pass_confidence_threshold,
                    "elapsed_ms": elapsed_ms,
                },
                "inspector_note": inspector_note_entry,
            }
        finally:
            if temp_audio_path is not None:
                try:
                    temp_audio_path.unlink(missing_ok=True)
                except Exception:
                    pass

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
            manual_text = _extract_pdf_text_with_ghostscript(selected_pdf)
            checklist_items = _parse_checklist_items(manual_text)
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

        summary = _checklist_state_summary(state_items)
        elapsed_ms = int((time.time() - started) * 1000)
        return {
            "part": part_dir.name,
            "source_manual": state.get("source_manual") or selected_pdf.name,
            "persistent_checklist_path": str(state_path),
            "created_now": created_now,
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
                "elapsed_ms": elapsed_ms,
            },
        }


class InspectionHandler(BaseHTTPRequestHandler):
    agent: GPTInspectionAgent | None = None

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
            if path == "/generate_checklist":
                result = self.agent.handle_generate_checklist(payload)
                self._write_json(200, result)
                return
            if path == "/get_checklist":
                result = self.agent.handle_generate_checklist(payload)
                self._write_json(200, result)
                return

            if path == "/image":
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


def make_handler(agent: GPTInspectionAgent) -> type[InspectionHandler]:
    class BoundHandler(InspectionHandler):
        pass

    BoundHandler.agent = agent
    return BoundHandler


def main() -> int:
    args = parse_args()
    config = ServerConfig(
        host=args.host,
        port=args.port,
        openai_base_url=args.openai_base_url,
        openai_model=args.openai_model,
        openai_small_model=args.openai_small_model,
        checklist_root=Path(args.checklist_root).expanduser(),
        request_timeout_s=args.request_timeout,
        default_prompt_log_path=Path(args.prompt_log_path).expanduser(),
    )

    agent = GPTInspectionAgent(config)
    handler = make_handler(agent)

    server = ThreadingHTTPServer((config.host, config.port), handler)
    print(
        "GPT agent server listening on "
        f"http://{config.host}:{config.port} | "
        f"/generate_checklist, /image, and /final-checklist | "
        f"model={config.openai_model} small_model={config.openai_small_model}",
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
