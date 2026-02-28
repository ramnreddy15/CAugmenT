#!/usr/bin/env python3
"""Start moondream service, run checklist prompts, write outputs, stop service."""

import argparse
import base64
import json
import mimetypes
import time
from pathlib import Path

import requests
from moondream_station.core.config import ConfigManager
from moondream_station.core.manifest import ManifestManager
from moondream_station.core.models import ModelManager
from moondream_station.core.service import ServiceManager


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--image", required=True)
    p.add_argument("--prompts", default="checklist_pipeline/prompts.json")
    p.add_argument("--out", default="checklist_pipeline/results.json")
    p.add_argument("--report", default="checklist_pipeline/report.md")
    return p.parse_args()


def to_data_url(path: Path) -> str:
    raw = path.read_bytes()
    mime = mimetypes.guess_type(path.name)[0] or "image/png"
    return f"data:{mime};base64,{base64.b64encode(raw).decode('utf-8')}"


def run_query(endpoint: str, image_url: str, prompt: str) -> dict:
    payload = {"image_url": image_url, "question": prompt, "stream": False}
    r = requests.post(f"{endpoint}/query", json=payload, timeout=120)
    r.raise_for_status()
    return r.json()


def parse_answer(resp: dict) -> tuple[dict | None, str | None]:
    answer = resp.get("answer")
    if not isinstance(answer, str):
        return None, "missing answer field"
    try:
        return json.loads(answer), None
    except Exception:
        return None, "answer is not valid JSON"


def main() -> int:
    args = parse_args()
    prompts = json.loads(Path(args.prompts).read_text(encoding="utf-8"))
    image_url = to_data_url(Path(args.image))

    cfg = ConfigManager()
    manifest = ManifestManager(cfg)
    manifest.load_manifest(
        cfg.get(
            "last_manifest_source",
            "https://m87-md-prod-assets.s3.us-west-2.amazonaws.com/station/mds2/production_manifest.json",
        )
    )
    models = ModelManager(cfg, manifest)
    model = cfg.get("current_model") or manifest.get_available_default_model()
    if model:
        models.switch_model(model)
    service = ServiceManager(cfg, manifest)
    port = cfg.get("service_port", 2021)

    started = service.start(model, port)
    if not started:
        print("Failed to start local moondream service.")
        return 1

    endpoint = f"http://127.0.0.1:{port}/v1"
    results = []
    try:
        for i, entry in enumerate(prompts, start=1):
            print(f"[{i}/{len(prompts)}] {entry['id']}")
            row = {
                "id": entry["id"],
                "section": entry["section"],
                "checklist_item": entry["checklist_item"],
                "inspection_focus": entry["inspection_focus"],
                "prompt": entry["prompt"],
            }
            resp = None
            err = None
            for _ in range(2):
                try:
                    resp = run_query(endpoint, image_url, entry["prompt"])
                    break
                except Exception as exc:
                    err = str(exc)
                    time.sleep(1)
            if resp is None:
                row["ok"] = False
                row["error"] = err or "request failed"
                results.append(row)
                continue
            row["raw_response"] = resp
            parsed, parse_err = parse_answer(resp)
            if parsed is None:
                row["ok"] = False
                row["error"] = parse_err
                results.append(row)
                continue
            row["ok"] = True
            row["model_assessment"] = parsed
            results.append(row)
    finally:
        service.stop()

    Path(args.out).write_text(json.dumps(results, indent=2), encoding="utf-8")

    counts = {"PASS": 0, "MONITOR": 0, "FAIL": 0, "ERROR": 0}
    for r in results:
        if not r.get("ok"):
            counts["ERROR"] += 1
            continue
        status = r["model_assessment"].get("status")
        if status in counts:
            counts[status] += 1
        else:
            counts["ERROR"] += 1

    lines = [
        "# Wheel Loader Checklist Run Report",
        "",
        f"- Total prompts: {len(results)}",
        f"- PASS: {counts['PASS']}",
        f"- MONITOR: {counts['MONITOR']}",
        f"- FAIL: {counts['FAIL']}",
        f"- Errors: {counts['ERROR']}",
        "",
        "## Item Results",
    ]
    for r in results:
        if not r.get("ok"):
            lines.append(f"- `{r['id']}`: ERROR | {r.get('error', 'unknown')}")
        else:
            ma = r["model_assessment"]
            lines.append(
                f"- `{r['id']}`: {ma.get('status', 'UNKNOWN')} | {ma.get('component', 'n/a')} | {ma.get('required_comment', 'n/a')}"
            )
    Path(args.report).write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")
    print(f"Wrote {args.report}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
