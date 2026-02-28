#!/usr/bin/env python3
"""Small CLI app to test a local Moondream Station endpoint."""

import argparse
import json
import sys

import moondream as md
from PIL import Image


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Query a local Moondream Station server."
    )
    parser.add_argument(
        "--endpoint",
        default="http://127.0.0.1:2021/v1",
        help="Local Moondream endpoint (default: http://127.0.0.1:2021/v1)",
    )
    parser.add_argument(
        "--image",
        default=None,
        help="Path to an image. If omitted, a generated test image is used.",
    )
    parser.add_argument(
        "--question",
        default="What do you see in this image?",
        help="Question to ask about the image.",
    )
    parser.add_argument(
        "--raw",
        action="store_true",
        help="Print full JSON response instead of just answer text.",
    )
    return parser.parse_args()


def load_or_create_image(image_path: str | None) -> Image.Image:
    if image_path:
        return Image.open(image_path).convert("RGB")
    return Image.new("RGB", (256, 256), color=(220, 20, 60))


def main() -> int:
    args = parse_args()

    try:
        image = load_or_create_image(args.image)
        model = md.vl(endpoint=args.endpoint)
        response = model.query(image, args.question)
    except Exception as exc:
        print(f"Request failed: {exc}", file=sys.stderr)
        print(
            "Tip: ensure moondream-station is running and endpoint is reachable.",
            file=sys.stderr,
        )
        return 1

    if args.raw:
        print(json.dumps(response, indent=2))
        return 0

    answer = response.get("answer") if isinstance(response, dict) else None
    if answer:
        print(answer)
    else:
        print("Response received but no 'answer' field found:")
        print(json.dumps(response, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
