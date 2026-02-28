#!/usr/bin/env python3
"""Convert final checklist JSON into a PDF report.

Usage examples:
1) From a saved JSON file:
   python final_checklist_to_pdf.py \
     --input-json /path/to/final_checklist.json \
     --output /path/to/final_checklist.pdf

2) Directly from running server:
   python final_checklist_to_pdf.py \
     --server-url http://127.0.0.1:8080 \
     --part hydraulic_excavator \
     --output /path/to/final_checklist.pdf

When Pillow is available, status markers are rendered as true emoji:
- PASS: ✅
- FAIL: ❌
- UNKNOWN: 🟨
"""

from __future__ import annotations

import argparse
import json
import textwrap
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

try:
    from PIL import Image, ImageDraw, ImageFont

    PIL_AVAILABLE = True
except Exception:
    Image = None  # type: ignore[assignment]
    ImageDraw = None  # type: ignore[assignment]
    ImageFont = None  # type: ignore[assignment]
    PIL_AVAILABLE = False


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Export final checklist JSON to PDF")
    parser.add_argument(
        "--input-json",
        help="Path to final checklist JSON (if omitted, fetch from server)",
    )
    parser.add_argument(
        "--server-url",
        default="http://127.0.0.1:8080",
        help="Server base URL for /final-checklist",
    )
    parser.add_argument("--part", help="Checklist part name, e.g. hydraulic_excavator")
    parser.add_argument("--manual-hint", help="Optional manual hint for /final-checklist")
    parser.add_argument(
        "--output",
        default="final_checklist.pdf",
        help="Output PDF path",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=90,
        help="HTTP timeout (seconds) when fetching from server",
    )
    return parser.parse_args()


def _fetch_final_checklist(
    server_url: str,
    part: str,
    manual_hint: str | None,
    timeout_s: int,
) -> dict[str, Any]:
    payload: dict[str, Any] = {"part": part}
    if manual_hint:
        payload["manual_hint"] = manual_hint

    base = server_url.rstrip("/")
    url = f"{base}/final-checklist"
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url=url,
        data=body,
        method="PUT",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            raw = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace") if exc.fp else str(exc)
        raise RuntimeError(f"HTTP {exc.code} from {url}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Failed to reach {url}: {exc}") from exc

    data = json.loads(raw)
    if not isinstance(data, dict):
        raise RuntimeError("Server returned non-object JSON for /final-checklist")
    return data


def _load_json_file(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise RuntimeError(f"JSON file is not an object: {path}")
    return data


def _to_text(value: Any) -> str:
    if value is None:
        return ""
    return str(value)


def _wrap_line(prefix: str, text: str, width: int = 96) -> list[str]:
    joined = f"{prefix}{text}".rstrip()
    if not joined:
        return [""]
    wrapped = textwrap.wrap(
        joined,
        width=width,
        break_long_words=True,
        break_on_hyphens=False,
    )
    return wrapped if wrapped else [joined]


def _build_report_lines(data: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    part = _to_text(data.get("part"))
    source_manual = _to_text(data.get("source_manual"))
    summary = data.get("summary") if isinstance(data.get("summary"), dict) else {}
    items = data.get("items") if isinstance(data.get("items"), list) else []

    lines.append("FINAL CHECKLIST REPORT")
    lines.append("")
    lines.append(f"Part: {part}")
    lines.append(f"Source Manual: {source_manual}")
    lines.append(f"State Path: {_to_text(data.get('persistent_checklist_path'))}")
    lines.append("")

    lines.append("SUMMARY")
    lines.append(
        "Total={total} PASS={pass_count} FAIL={fail_count} UNKNOWN={unknown_count} "
        "Updated={updated_items} Pending={pending_items}".format(
            total=_to_text(summary.get("total_items")),
            pass_count=_to_text(summary.get("pass_count")),
            fail_count=_to_text(summary.get("fail_count")),
            unknown_count=_to_text(summary.get("unknown_count")),
            updated_items=_to_text(summary.get("updated_items")),
            pending_items=_to_text(summary.get("pending_items")),
        )
    )
    lines.append("")

    inspector_notes: list[dict[str, Any]] = []
    if isinstance(data.get("inspector_note_section"), dict):
        notes = data["inspector_note_section"].get("notes")
        if isinstance(notes, list):
            inspector_notes = [n for n in notes if isinstance(n, dict)]
    if not inspector_notes and isinstance(data.get("inspector_notes"), list):
        inspector_notes = [n for n in data["inspector_notes"] if isinstance(n, dict)]

    lines.append("INSPECTOR NOTE")
    if inspector_notes:
        for idx, note in enumerate(inspector_notes, start=1):
            ts = _to_text(note.get("timestamp_utc"))
            src = _to_text(note.get("source"))
            text = _to_text(note.get("note"))
            img = _to_text(note.get("image_path"))
            lines.append(f"{idx}. [{ts}] source={src}")
            for w in _wrap_line("   ", text):
                lines.append(w)
            if img:
                lines.append(f"   image={img}")
    else:
        lines.append("(none)")
    lines.append("")

    lines.append("CHECKLIST ITEMS")
    if not items:
        lines.append("(none)")
        return lines

    for item in items:
        if not isinstance(item, dict):
            continue
        item_id = _to_text(item.get("id"))
        code = _to_text(item.get("checklist_code")) or "-"
        label = _to_text(item.get("checklist_item"))
        status = _to_text(item.get("status")) or "UNKNOWN"
        score = _to_text(item.get("score"))
        conf = _to_text(item.get("confidence"))
        updates = _to_text(item.get("updates"))
        section = _to_text(item.get("section"))

        normalized_status = status.upper().strip() if status else "UNKNOWN"
        if normalized_status not in {"PASS", "FAIL", "UNKNOWN"}:
            normalized_status = "UNKNOWN"

        lines.append(
            f"[STATUS={normalized_status}] "
            f"[{item_id}] ({code}) {label} | status={status} score={score} "
            f"confidence={conf} updates={updates} section={section}"
        )
        definition = _to_text(item.get("checklist_definition"))
        evidence = _to_text(item.get("observed_evidence"))
        reason = _to_text(item.get("reason"))
        action = _to_text(item.get("recommended_action"))
        if definition:
            lines.extend(_wrap_line("  definition: ", definition))
        if evidence:
            lines.extend(_wrap_line("  evidence: ", evidence))
        if reason:
            lines.extend(_wrap_line("  reason: ", reason))
        if action:
            lines.extend(_wrap_line("  action: ", action))
        lines.append("")

    return lines


def _split_status_marker(line: str) -> tuple[str | None, str]:
    markers = {
        "[STATUS=FAIL] ": "❌",
        "[STATUS=PASS] ": "✅",
        "[STATUS=UNKNOWN] ": "🟨",
    }
    for prefix, marker in markers.items():
        if line.startswith(prefix):
            return marker, line[len(prefix) :]
    return None, line


def _load_font(candidates: list[str], size: int):
    if not PIL_AVAILABLE:
        return None
    for candidate in candidates:
        p = Path(candidate)
        if not p.exists():
            continue
        try:
            return ImageFont.truetype(str(p), size=size)
        except Exception:
            continue
    try:
        return ImageFont.load_default()
    except Exception:
        return None


def _font_supports_status_emoji(font: Any) -> bool:
    if not PIL_AVAILABLE:
        return False
    try:
        # If all three glyphs render to the same shape, it is usually tofu fallback.
        signatures: list[bytes] = []
        for ch in ("✅", "❌", "🟨"):
            canvas = Image.new("L", (128, 128), 0)
            draw = ImageDraw.Draw(canvas)
            draw.text((8, 8), ch, font=font, fill=255)
            bbox = canvas.getbbox()
            if bbox is None:
                return False
            glyph = canvas.crop(bbox)
            signatures.append(glyph.tobytes())
        return len(set(signatures)) == 3
    except Exception:
        return False


def _load_emoji_font():
    if not PIL_AVAILABLE:
        return None, None, None
    candidates = [
        "/System/Library/Fonts/Apple Color Emoji.ttc",
        "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf",
        "/usr/share/fonts/noto/NotoColorEmoji.ttf",
    ]
    pixel_sizes = [160, 128, 96, 64, 48, 40, 32, 24]
    for candidate in candidates:
        p = Path(candidate)
        if not p.exists():
            continue
        for size in pixel_sizes:
            try:
                font = ImageFont.truetype(str(p), size=size)
            except Exception:
                continue
            if _font_supports_status_emoji(font):
                return font, str(p), size
    return None, None, None


def _render_emoji_icon(marker: str, emoji_font: Any, target_height: int) -> Any:
    if not PIL_AVAILABLE:
        return None
    try:
        canvas = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
        draw = ImageDraw.Draw(canvas)
        _draw_text(
            draw,
            (0, 0),
            marker,
            emoji_font,
            (0, 0, 0),
            embedded_color=True,
        )
        bbox = canvas.getbbox()
        if bbox is None:
            return None
        glyph = canvas.crop(bbox)
        if glyph.height <= 0:
            return None
        scale = target_height / float(glyph.height)
        target_w = max(1, int(round(glyph.width * scale)))
        resample = getattr(Image, "Resampling", Image).LANCZOS
        return glyph.resize((target_w, target_height), resample)
    except Exception:
        return None


def _draw_text(
    draw: Any,
    xy: tuple[int, int],
    text: str,
    font: Any,
    fill: tuple[int, int, int],
    embedded_color: bool = False,
) -> None:
    try:
        draw.text(xy, text, font=font, fill=fill, embedded_color=embedded_color)
    except TypeError:
        draw.text(xy, text, font=font, fill=fill)


def _text_width(draw: Any, text: str, font: Any) -> int:
    try:
        return int(draw.textlength(text, font=font))
    except Exception:
        bbox = draw.textbbox((0, 0), text, font=font)
        return int(bbox[2] - bbox[0])


def _render_pdf_with_pillow(lines: list[str], output_path: Path) -> bool:
    if not PIL_AVAILABLE:
        return False

    body_font = _load_font(
        [
            "/System/Library/Fonts/Supplemental/Menlo.ttc",
            "/System/Library/Fonts/Supplemental/Courier New.ttf",
            "/System/Library/Fonts/Supplemental/Helvetica.ttc",
            "/Library/Fonts/Arial Unicode.ttf",
        ],
        size=20,
    )
    emoji_font, emoji_font_path, emoji_font_size = _load_emoji_font()
    if body_font is None:
        return False
    if emoji_font_path:
        print(f"Emoji font: {emoji_font_path} (size={emoji_font_size})")
    else:
        print("Emoji font unavailable; using colored text fallback markers.")

    page_w = 1275   # 8.5in * 150dpi
    page_h = 1650   # 11in * 150dpi
    margin_x = 70
    margin_y = 80
    line_gap = 8

    try:
        ascent, descent = body_font.getmetrics()
        line_height = max(26, ascent + descent + line_gap)
    except Exception:
        line_height = 30

    pages: list[Any] = []

    def _new_page() -> tuple[Any, Any]:
        page = Image.new("RGB", (page_w, page_h), (255, 255, 255))
        return page, ImageDraw.Draw(page)

    page, draw = _new_page()
    y = margin_y
    emoji_cache: dict[str, Any] = {}
    marker_height = 24

    for line in lines:
        if y + line_height > page_h - margin_y:
            pages.append(page)
            page, draw = _new_page()
            y = margin_y

        marker, rest = _split_status_marker(line)
        if marker:
            if emoji_font is not None:
                icon = emoji_cache.get(marker)
                if icon is None:
                    icon = _render_emoji_icon(marker, emoji_font, target_height=marker_height)
                    emoji_cache[marker] = icon
                if icon is not None:
                    icon_y = y + max(0, (line_height - icon.height) // 2)
                    page.paste(icon, (margin_x, icon_y), icon)
                    marker_w = icon.width
                else:
                    fallback_map = {
                        "✅": "[PASS]",
                        "❌": "[FAIL]",
                        "🟨": "[UNK]",
                    }
                    color_map = {
                        "✅": (16, 125, 47),
                        "❌": (180, 25, 25),
                        "🟨": (170, 130, 20),
                    }
                    fallback = fallback_map.get(marker, "[?]")
                    color = color_map.get(marker, (0, 0, 0))
                    _draw_text(
                        draw,
                        (margin_x, y),
                        fallback,
                        body_font,
                        color,
                        embedded_color=False,
                    )
                    marker_w = _text_width(draw, fallback, body_font)
            else:
                fallback_map = {
                    "✅": "[PASS]",
                    "❌": "[FAIL]",
                    "🟨": "[UNK]",
                }
                color_map = {
                    "✅": (16, 125, 47),
                    "❌": (180, 25, 25),
                    "🟨": (170, 130, 20),
                }
                fallback = fallback_map.get(marker, "[?]")
                color = color_map.get(marker, (0, 0, 0))
                _draw_text(
                    draw,
                    (margin_x, y),
                    fallback,
                    body_font,
                    color,
                    embedded_color=False,
                )
                marker_w = _text_width(draw, fallback, body_font)
            _draw_text(
                draw,
                (margin_x + marker_w + 12, y),
                rest,
                body_font,
                (0, 0, 0),
                embedded_color=False,
            )
        else:
            _draw_text(
                draw,
                (margin_x, y),
                line,
                body_font,
                (0, 0, 0),
                embedded_color=False,
            )
        y += line_height

    pages.append(page)
    if not pages:
        return False

    first_page = pages[0]
    other_pages = pages[1:]
    first_page.save(
        str(output_path),
        "PDF",
        resolution=150.0,
        save_all=True,
        append_images=other_pages,
    )
    return True


def _pdf_escape_text(value: str) -> str:
    clean = value.encode("latin-1", errors="replace").decode("latin-1")
    return clean.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _style_line_for_fallback(line: str) -> tuple[str, tuple[float, float, float]]:
    prefix_map: dict[str, tuple[str, tuple[float, float, float]]] = {
        "[STATUS=FAIL] ": ("[FAIL] ", (0.86, 0.12, 0.12)),
        "[STATUS=PASS] ": ("[PASS] ", (0.10, 0.60, 0.18)),
        "[STATUS=UNKNOWN] ": ("[UNK] ", (0.82, 0.62, 0.02)),
    }
    for prefix, (marker, color) in prefix_map.items():
        if line.startswith(prefix):
            return f"{marker}{line[len(prefix):]}", color
    return line, (0.0, 0.0, 0.0)


def _build_pdf_bytes_fallback(lines: list[str]) -> bytes:
    page_w = 612
    page_h = 792
    margin = 54
    font_size = 10
    line_height = 13
    start_y = page_h - margin
    lines_per_page = max(1, int((page_h - (margin * 2)) // line_height))

    pages: list[list[str]] = []
    for i in range(0, len(lines), lines_per_page):
        pages.append(lines[i : i + lines_per_page])
    if not pages:
        pages = [[]]

    objects: list[tuple[int, bytes]] = []
    page_ids: list[int] = []
    font_id = 3 + (len(pages) * 2)

    objects.append((1, b"<< /Type /Catalog /Pages 2 0 R >>"))

    for idx, page_lines in enumerate(pages):
        page_id = 3 + (idx * 2)
        content_id = page_id + 1
        page_ids.append(page_id)

        content_lines = [f"BT /F1 {font_size} Tf {line_height} TL {margin} {start_y} Td"]
        if page_lines:
            for i, line in enumerate(page_lines):
                styled_line, rgb = _style_line_for_fallback(line)
                escaped = _pdf_escape_text(styled_line)
                r, g, b = rgb
                if i == 0:
                    content_lines.append(f"{r:.3f} {g:.3f} {b:.3f} rg ({escaped}) Tj")
                else:
                    content_lines.append(f"T* {r:.3f} {g:.3f} {b:.3f} rg ({escaped}) Tj")
        content_lines.append("ET")
        stream_text = "\n".join(content_lines).encode("latin-1", errors="replace")
        content_obj = (
            b"<< /Length " + str(len(stream_text)).encode("ascii") + b" >>\nstream\n"
            + stream_text
            + b"\nendstream"
        )
        objects.append((content_id, content_obj))

        page_obj_text = (
            "<< /Type /Page /Parent 2 0 R "
            f"/MediaBox [0 0 {page_w} {page_h}] "
            f"/Resources << /Font << /F1 {font_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        )
        objects.append((page_id, page_obj_text.encode("ascii")))

    kids = " ".join([f"{pid} 0 R" for pid in page_ids])
    pages_obj = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
    objects.append((2, pages_obj))
    objects.append((font_id, b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"))

    objects.sort(key=lambda x: x[0])
    max_obj_id = max(obj_id for obj_id, _ in objects)
    xref_offsets = [0] * (max_obj_id + 1)

    out = bytearray()
    out.extend(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")

    for obj_id, payload in objects:
        xref_offsets[obj_id] = len(out)
        out.extend(f"{obj_id} 0 obj\n".encode("ascii"))
        out.extend(payload)
        out.extend(b"\nendobj\n")

    xref_start = len(out)
    out.extend(f"xref\n0 {max_obj_id + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for obj_id in range(1, max_obj_id + 1):
        out.extend(f"{xref_offsets[obj_id]:010d} 00000 n \n".encode("ascii"))

    out.extend(b"trailer\n")
    out.extend(f"<< /Size {max_obj_id + 1} /Root 1 0 R >>".encode("ascii"))
    out.extend(b"\nstartxref\n")
    out.extend(f"{xref_start}\n".encode("ascii"))
    out.extend(b"%%EOF\n")
    return bytes(out)


def main() -> int:
    args = parse_args()
    output_path = Path(args.output).expanduser()

    if args.input_json:
        src_path = Path(args.input_json).expanduser()
        if not src_path.exists():
            raise FileNotFoundError(f"--input-json does not exist: {src_path}")
        data = _load_json_file(src_path)
    else:
        if not args.part:
            raise ValueError("Provide --part when --input-json is not set.")
        data = _fetch_final_checklist(
            server_url=args.server_url,
            part=args.part,
            manual_hint=args.manual_hint,
            timeout_s=args.timeout,
        )

    lines = _build_report_lines(data)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    used_pillow = _render_pdf_with_pillow(lines, output_path)
    if not used_pillow:
        pdf_bytes = _build_pdf_bytes_fallback(lines)
        output_path.write_bytes(pdf_bytes)
        print("Wrote fallback PDF renderer (no Pillow emoji support available).")

    print(f"Wrote PDF: {output_path}")
    print(f"Lines: {len(lines)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
