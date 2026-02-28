#!/usr/bin/env python3
"""Agentic inspection server using Ollama + Moondream tool.

PUT JSON body (example):
{
  "image_path": "engine.png",
  "audio_path": "note.m4a",
  "transcript": "optional precomputed transcript",
  "moondream_endpoint": "http://127.0.0.1:2021/v1",
  "ollama_base_url": "http://127.0.0.1:11434",
  "ollama_model": "lfm2.5-thinking",
  "checklist_pdf_path": "inspection_report_W8210127_20250628 (7) (1).pdf",
  "transcribe_command": "python transcribe.py --audio {audio_path}"
}

Required input: one of image_path | image_base64 | image_data_url.
Audio is optional. If audio is provided and transcript is not, set
`transcribe_command` in the request or `AUDIO_TRANSCRIBE_COMMAND` in env.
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

DEFAULT_MOONDREAM_QUESTION = (
    "Give a detailed description of this image."
)


@dataclass
class ServerConfig:
    host: str
    port: int
    ollama_base_url: str
    ollama_model: str
    moondream_endpoint: str
    checklist_pdf_path: Path
    request_timeout_s: int


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run the agentic inspection PUT server")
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
        help="Ollama model name",
    )
    parser.add_argument(
        "--moondream-endpoint",
        default=os.getenv("MOONDREAM_ENDPOINT", "http://127.0.0.1:2021/v1"),
        help="Moondream Station endpoint (expects /query route under this base)",
    )
    parser.add_argument(
        "--checklist-pdf",
        default=os.getenv(
            "CHECKLIST_PDF",
            "inspection_report_W8210127_20250628 (7) (1).pdf",
        ),
        help="Checklist PDF path",
    )
    parser.add_argument(
        "--request-timeout",
        type=int,
        default=180,
        help="HTTP timeout in seconds for model/tool calls",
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
    try:
        fval = float(value)
    except Exception:
        return 0.0
    if fval < 0.0:
        return 0.0
    if fval > 1.0:
        return 1.0
    return fval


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


def _to_data_url(raw: bytes, mime: str) -> str:
    encoded = base64.b64encode(raw).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def _image_payload_to_data_url(payload: dict[str, Any]) -> str:
    direct = payload.get("image_data_url")
    if isinstance(direct, str) and direct.startswith("data:"):
        return direct

    img_b64 = payload.get("image_base64")
    if isinstance(img_b64, str) and img_b64.strip():
        raw, mime = _decode_base64_payload(img_b64.strip(), "image/jpeg")
        return _to_data_url(raw, mime)

    img_path = payload.get("image_path")
    if isinstance(img_path, str) and img_path.strip():
        path = Path(img_path).expanduser()
        if not path.exists():
            raise ValueError(f"image_path does not exist: {path}")
        raw = path.read_bytes()
        mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
        return _to_data_url(raw, mime)

    raise ValueError("request must include image_path, image_base64, or image_data_url")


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


def _resolve_transcript(payload: dict[str, Any]) -> tuple[str | None, str | None, Path | None]:
    provided = payload.get("transcript")
    if isinstance(provided, str) and provided.strip():
        return provided.strip(), "provided", None

    temp_path: Path | None = None
    audio_path: Path | None = None

    audio_path_value = payload.get("audio_path")
    if isinstance(audio_path_value, str) and audio_path_value.strip():
        audio_path = Path(audio_path_value).expanduser()
        if not audio_path.exists():
            raise ValueError(f"audio_path does not exist: {audio_path}")
    else:
        audio_b64 = payload.get("audio_base64")
        if isinstance(audio_b64, str) and audio_b64.strip():
            raw, mime = _decode_base64_payload(audio_b64.strip(), "audio/wav")
            ext = mimetypes.guess_extension(mime) or ".wav"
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

    command_template = payload.get("transcribe_command")
    if not isinstance(command_template, str) or not command_template.strip():
        command_template = os.getenv("AUDIO_TRANSCRIBE_COMMAND", "").strip()

    if not command_template:
        raise ValueError(
            "audio was provided but no transcription method is configured. "
            "Provide transcript directly or set transcribe_command/AUDIO_TRANSCRIBE_COMMAND."
        )

    transcript = _run_transcribe_command(command_template, audio_path)
    return transcript, "command", temp_path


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

    report_item_pattern = re.compile(
        r"^[lI1]\s*(\d+\.\d+)\s+(.+?)\s+(NORMAL|PASS|FAIL|MONITOR|UNKNOWN)$",
        flags=re.IGNORECASE,
    )
    md_item_pattern = re.compile(r"^- \[[ xX]\]\s*(.+?)(?:\s+[-\u2014]\s+(.*))?$")

    for line in raw_text.splitlines():
        cleaned = _normalize_spaces(line)
        if not cleaned:
            continue

        upper = cleaned.upper()
        if upper in CHECKLIST_SECTIONS:
            section = upper
            continue

        m = report_item_pattern.match(cleaned)
        if m:
            code = m.group(1).strip()
            item = m.group(2).strip(" :-")
            key = (code, _normalize_label(item))
            if key in seen:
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
            continue

        if cleaned.startswith("### "):
            section = cleaned.replace("### ", "").strip().upper()
            continue

        mm = md_item_pattern.match(cleaned)
        if mm:
            item = mm.group(1).strip()
            definition = (mm.group(2) or "").strip()
            key = ("", _normalize_label(item))
            if key in seen:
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
        ollama_base_url: str,
        ollama_model: str,
        checklist_for_prompt: str,
        moondream_description: str,
        transcript: str | None,
    ) -> dict[str, Any]:
        transcript_block = transcript or "(none)"
        messages = [
            {
                "role": "system",
                "content": (
                    "You are an inspection adjudication agent. "
                    "Your task is to find the single closest checklist entry match for the "
                    "image evidence, then decide pass/fail from that checklist item's definition. "
                    "Output JSON only: "
                    "{checklist_code, checklist_item, checklist_definition, status, confidence, reason}. "
                    "status must be exactly PASS, FAIL, or UNKNOWN. "
                    "Use UNKNOWN when evidence is insufficient or ambiguous."
                ),
            },
            {
                "role": "user",
                "content": (
                    "Checklist entries:\n"
                    f"{checklist_for_prompt}\n\n"
                    "Moondream full description:\n"
                    f"{moondream_description}\n\n"
                    "Audio transcript (optional):\n"
                    f"{transcript_block}\n\n"
                    "1) Select the closest checklist item.\n"
                    "2) Use that checklist definition to evaluate the moondream description.\n"
                    "3) Return PASS, FAIL, or UNKNOWN."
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

    def handle_request(self, payload: dict[str, Any]) -> dict[str, Any]:
        started = time.time()

        ollama_base_url = str(payload.get("ollama_base_url") or self.config.ollama_base_url)
        ollama_model = str(payload.get("ollama_model") or self.config.ollama_model)
        moondream_endpoint = str(
            payload.get("moondream_endpoint") or self.config.moondream_endpoint
        )

        checklist_pdf = Path(
            str(payload.get("checklist_pdf_path") or self.config.checklist_pdf_path)
        ).expanduser()

        image_data_url = _image_payload_to_data_url(payload)

        temp_audio_path: Path | None = None
        transcript: str | None = None
        transcript_source: str | None = None

        try:
            transcript, transcript_source, temp_audio_path = _resolve_transcript(payload)

            checklist_text, checklist_items, checklist_source = _load_checklist_context(
                checklist_pdf
            )
            checklist_for_prompt = _format_checklist_for_prompt(
                checklist_items,
                checklist_text,
            )
            tool_question = DEFAULT_MOONDREAM_QUESTION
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
                    checklist_for_prompt=checklist_for_prompt,
                    moondream_description=moondream_description,
                    transcript=transcript,
                )
            except Exception as exc:
                decision_raw = {
                    "checklist_code": "",
                    "checklist_item": "",
                    "checklist_definition": "",
                    "status": "UNKNOWN",
                    "confidence": 0.0,
                    "reason": f"Failed to get final model decision: {exc}",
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
            confidence = _clamp_confidence(decision_raw.get("confidence"))
            reason = str(decision_raw.get("reason") or "").strip()
            if not reason:
                reason = "No explicit rationale returned by adjudication model."

            elapsed_ms = int((time.time() - started) * 1000)

            return {
                "status": status,
                "checklist_code": checklist_code,
                "checklist_item": checklist_item,
                "checklist_definition": checklist_definition,
                "confidence": confidence,
                "reason": reason,
                "audio_transcript": transcript,
                "moondream_description": moondream_description,
                "metadata": {
                    "checklist_source": checklist_source,
                    "transcript_source": transcript_source,
                    "tool_question": tool_question,
                    "ollama_model": ollama_model,
                    "ollama_base_url": ollama_base_url,
                    "moondream_endpoint": moondream_endpoint,
                    "elapsed_ms": elapsed_ms,
                },
            }
        finally:
            if temp_audio_path is not None:
                try:
                    temp_audio_path.unlink(missing_ok=True)
                except Exception:
                    pass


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
        if self.path.rstrip("/") != "/health":
            self._write_json(404, {"error": "not found", "path": self.path})
            return
        self._write_json(200, {"ok": True})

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

        try:
            result = self.agent.handle_request(payload)
            self._write_json(200, result)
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
        moondream_endpoint=args.moondream_endpoint,
        checklist_pdf_path=Path(args.checklist_pdf).expanduser(),
        request_timeout_s=args.request_timeout,
    )

    agent = InspectionAgent(config)
    handler = make_handler(agent)

    server = ThreadingHTTPServer((config.host, config.port), handler)
    print(
        "Agent server listening on "
        f"http://{config.host}:{config.port} | "
        f"Ollama={config.ollama_model} @ {config.ollama_base_url} | "
        f"Moondream={config.moondream_endpoint}",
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
