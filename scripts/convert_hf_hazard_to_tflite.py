#!/usr/bin/env python3
"""
Convert yihong1120/Construction-Hazard-Detection checkpoints to TFLite.

Designed to run in Google Colab (or any Linux Python env with Ultralytics installed).

Example:
  python scripts/convert_hf_hazard_to_tflite.py \
    --repo-id yihong1120/Construction-Hazard-Detection \
    --weight-path models/yolo26/pt/yolo26n.pt \
    --quant int8 \
    --out-dir /content/exported
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

from huggingface_hub import hf_hub_download
from ultralytics import YOLO


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Download HF YOLO checkpoint and export quantized TFLite."
    )
    parser.add_argument(
        "--repo-id",
        default="yihong1120/Construction-Hazard-Detection",
        help="Hugging Face repo id.",
    )
    parser.add_argument(
        "--weight-path",
        default="models/yolo26/pt/yolo26n.pt",
        help="Path inside HF repo to .pt weight file.",
    )
    parser.add_argument(
        "--class-names-path",
        default="class_names.txt",
        help="Path inside HF repo to class name text file.",
    )
    parser.add_argument(
        "--quant",
        choices=["int8", "fp16", "fp32"],
        default="int8",
        help="TFLite quantization mode.",
    )
    parser.add_argument(
        "--imgsz",
        type=int,
        default=640,
        help="Export image size.",
    )
    parser.add_argument(
        "--data",
        default="coco8.yaml",
        help=(
            "Calibration dataset yaml for int8 export. "
            "Ignored for fp16/fp32. "
            "Use your own yaml for best int8 quality."
        ),
    )
    parser.add_argument(
        "--nms",
        action="store_true",
        help="Bake NMS into exported graph.",
    )
    parser.add_argument(
        "--out-dir",
        default="exported_tflite",
        help="Output directory for exported artifacts.",
    )
    parser.add_argument(
        "--out-name",
        default="",
        help="Output .tflite filename. Defaults to <weight>_<quant>.tflite",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Overwrite output directory if it exists.",
    )
    return parser.parse_args()


def read_class_names(path: Path) -> list[str]:
    lines = [line.strip() for line in path.read_text(encoding="utf-8").splitlines()]
    return [line for line in lines if line]


def main() -> int:
    args = parse_args()

    out_dir = Path(args.out_dir).resolve()
    if out_dir.exists() and any(out_dir.iterdir()) and not args.overwrite:
        print(
            f"[ERROR] Output directory is not empty: {out_dir}\n"
            "Use --overwrite or choose a new --out-dir.",
            file=sys.stderr,
        )
        return 1
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"[INFO] Downloading weights: {args.repo_id}/{args.weight_path}")
    try:
        weight_file = Path(
            hf_hub_download(repo_id=args.repo_id, filename=args.weight_path)
        )
    except Exception as exc:
        print(f"[ERROR] Failed to download weight file: {exc}", file=sys.stderr)
        return 1

    print(f"[INFO] Downloading class names: {args.repo_id}/{args.class_names_path}")
    try:
        class_file = Path(
            hf_hub_download(repo_id=args.repo_id, filename=args.class_names_path)
        )
    except Exception as exc:
        print(f"[ERROR] Failed to download class names: {exc}", file=sys.stderr)
        return 1

    try:
        class_names = read_class_names(class_file)
    except Exception as exc:
        print(f"[ERROR] Failed to parse class names: {exc}", file=sys.stderr)
        return 1

    print(f"[INFO] Loaded {len(class_names)} classes")

    print(f"[INFO] Loading model from: {weight_file}")
    try:
        model = YOLO(str(weight_file))
    except Exception as exc:
        print(
            "[ERROR] Ultralytics failed to load checkpoint.\n"
            "If this is a YOLO26 compatibility issue, try:\n"
            "  --weight-path models/yolo11/pt/yolo11n.pt\n"
            f"Original error: {exc}",
            file=sys.stderr,
        )
        return 1

    export_kwargs: dict[str, object] = {
        "format": "tflite",
        "imgsz": args.imgsz,
        "nms": args.nms,
    }
    if args.quant == "int8":
        export_kwargs["int8"] = True
        export_kwargs["data"] = args.data
    elif args.quant == "fp16":
        export_kwargs["half"] = True

    print(f"[INFO] Export args: {export_kwargs}")
    try:
        exported_path = Path(model.export(**export_kwargs))
    except Exception as exc:
        print(f"[ERROR] Export failed: {exc}", file=sys.stderr)
        return 1

    if args.out_name:
        out_model = out_dir / args.out_name
    else:
        out_model = out_dir / f"{weight_file.stem}_{args.quant}.tflite"
    shutil.copy2(exported_path, out_model)

    class_out = out_dir / "class_names.txt"
    shutil.copy2(class_file, class_out)

    info = {
        "repo_id": args.repo_id,
        "weight_path": args.weight_path,
        "class_names_path": args.class_names_path,
        "num_classes": len(class_names),
        "quant": args.quant,
        "imgsz": args.imgsz,
        "nms": args.nms,
        "exported_tflite": str(out_model),
        "class_names_file": str(class_out),
    }
    info_file = out_dir / "export_info.json"
    info_file.write_text(json.dumps(info, indent=2), encoding="utf-8")

    print("\n[SUCCESS] Export complete")
    print(f"  TFLite:      {out_model}")
    print(f"  Class names: {class_out}")
    print(f"  Info:        {info_file}")
    print("\nCopy the .tflite file into your app as assets/model.tflite")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
