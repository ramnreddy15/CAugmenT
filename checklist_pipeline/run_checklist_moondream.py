#!/usr/bin/env python3
"""Run Moondream against each generated checklist prompt."""

import argparse
import base64
import io
import json
import time
from pathlib import Path

import requests
from PIL import Image


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--image", required=True, help="Image path to inspect")
    p.add_argument(
        "--endpoint",
        default="http://127.0.0.1:2021/v1",
        help="Local Moondream endpoint",
    )
    p.add_argument(
        "--prompts",
        default="checklist_pipeline/prompts.json",
        help="Prompt JSON file",
    )
    p.add_argument(
        "--out",
        default="checklist_pipeline/results.json",
        help="Output results JSON path",
    )
    p.add_argument(
        "--report",
        default="checklist_pipeline/report.md",
        help="Output markdown report path",
    )
    return p.parse_args()


def image_to_data_url(image_path: Path) -> str:
    image = Image.open(image_path).convert("RGB")
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=95)
    b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
    return f"data:image/jpeg;base64,{b64}"


def query_once(endpoint: str, image_url: str, prompt: str, timeout_s: int = 90) -> dict:
    payload = {"image_url": image_url, "question": prompt, "stream": False}
    r = requests.post(f"{endpoint}/query", json=payload, timeout=timeout_s)
    r.raise_for_status()
    return r.json()


def try_parse_answer_json(response: dict) -> tuple[dict | None, str | None]:
    answer = response.get("answer")
    if not isinstance(answer, str):
        return None, "missing answer string"
    try:
        parsed = json.loads(answer)
    except Exception:
        return None, "answer is not valid JSON"
    return parsed, None


def main() -> int:
    args = parse_args()
    prompts = json.loads(Path(args.prompts).read_text(encoding="utf-8"))
    image_url = image_to_data_url(Path(args.image))

    results = []
    for i, entry in enumerate(prompts, start=1):
        row = {
            "id": entry["id"],
            "section": entry["section"],
            "checklist_item": entry["checklist_item"],
            "inspection_focus": entry["inspection_focus"],
            "prompt": entry["prompt"],
        }
        print(f"[{i}/{len(prompts)}] {entry['id']}")

        last_error = None
        response = None
        for _ in range(2):
            try:
                response = query_once(args.endpoint, image_url, entry["prompt"])
                break
            except Exception as exc:
                last_error = str(exc)
                time.sleep(1.5)

        if response is None:
            row["ok"] = False
            row["error"] = last_error or "request failed"
            results.append(row)
            continue

        row["raw_response"] = response
        parsed, parse_error = try_parse_answer_json(response)
        if parsed is None:
            row["ok"] = False
            row["error"] = parse_error
            results.append(row)
            continue

        row["ok"] = True
        row["model_assessment"] = parsed
        results.append(row)

    out_path = Path(args.out)
    out_path.write_text(json.dumps(results, indent=2), encoding="utf-8")

    passed = sum(
        1
        for r in results
        if r.get("ok")
        and isinstance(r.get("model_assessment"), dict)
        and r["model_assessment"].get("status") == "PASS"
    )
    monitor = sum(
        1
        for r in results
        if r.get("ok")
        and isinstance(r.get("model_assessment"), dict)
        and r["model_assessment"].get("status") == "MONITOR"
    )
    fail = sum(
        1
        for r in results
        if r.get("ok")
        and isinstance(r.get("model_assessment"), dict)
        and r["model_assessment"].get("status") == "FAIL"
    )
    errors = sum(1 for r in results if not r.get("ok"))

    report_lines = [
        "# Wheel Loader Checklist Run Report",
        "",
        f"- Total prompts: {len(results)}",
        f"- PASS: {passed}",
        f"- MONITOR: {monitor}",
        f"- FAIL: {fail}",
        f"- Errors: {errors}",
        "",
        "## Item Results",
    ]
    for r in results:
        if r.get("ok"):
            ma = r["model_assessment"]
            report_lines.append(
                f"- `{r['id']}`: {ma.get('status', 'UNKNOWN')} | {ma.get('component', 'n/a')} | {ma.get('required_comment', 'n/a')}"
            )
        else:
            report_lines.append(f"- `{r['id']}`: ERROR | {r.get('error', 'unknown')}")

    Path(args.report).write_text("\n".join(report_lines) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")
    print(f"Wrote {args.report}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
