"""Rasterize a local renderer export and bind the preview manifest to its PDF bytes."""

import argparse
import hashlib
import json
import math
import os
import re
import struct
import subprocess
import tempfile
from pathlib import Path

DPI = 110
MAX_BYTES = 32 * 1024 * 1024
MAX_PAGES = 250


def poppler(command, *args):
    return subprocess.run(
        [command, *args],
        check=True,
        stdout=subprocess.PIPE,
        encoding="utf-8",
        env={**os.environ, "LC_ALL": "C"},
        timeout=120,
    ).stdout


def pdf_dimensions(pdf):
    metadata = poppler("pdfinfo", pdf)
    count = re.search(r"^Pages:\s+(\d+)$", metadata, re.M)
    if not count or not 1 <= int(count[1]) <= MAX_PAGES:
        raise ValueError("expected a PDF with 1 to 250 pages")
    info = poppler("pdfinfo", "-f", "1", "-l", count[1], pdf)
    dimensions = re.findall(
        r"^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+) pts", info, re.M
    )
    sizes = [(int(number), float(w), float(h)) for number, w, h in dimensions]
    if len(sizes) != int(count[1]) or any(
        number != index or abs(w - 595.276) > 0.01 or abs(h - 841.89) > 0.01
        for index, (number, w, h) in enumerate(sizes, 1)
    ):
        raise ValueError("expected consistently ordered A4 pages")
    return sizes


def png_dimensions(path):
    with path.open("rb") as file:
        header = file.read(24)
    if len(header) != 24 or header[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
        raise ValueError(f"invalid PNG header for {path.name}")
    return struct.unpack(">II", header[16:24])


def generate(pdf_path, output):
    with pdf_path.open("rb") as file:
        pdf_bytes = file.read(MAX_BYTES + 1)
    if len(pdf_bytes) > MAX_BYTES:
        raise ValueError("PDF exceeds the 32 MiB preview limit")

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temporary:
        stage = Path(temporary)
        pdf = stage / "input.pdf"
        pdf.write_bytes(pdf_bytes)
        sizes = pdf_dimensions(pdf)
        poppler("pdftoppm", "-r", str(DPI), "-png", pdf, stage / "page")
        pages = []
        for number, width, height in sizes:
            name = f"page-{number:0{len(str(len(sizes)))}d}.png"
            width_px, height_px = png_dimensions(stage / name)
            if (width_px, height_px) != (
                math.ceil(width * DPI / 72),
                math.ceil(height * DPI / 72),
            ):
                raise ValueError(f"unexpected raster dimensions for {name}")
            pages.append(
                {
                    "number": number,
                    "file": name,
                    "widthPt": width,
                    "heightPt": height,
                    "widthPx": width_px,
                    "heightPx": height_px,
                }
            )

        manifest = stage / "manifest.json"
        manifest.write_text(
            json.dumps(
                {
                    "version": 1,
                    "pdfSha256": hashlib.sha256(pdf_bytes).hexdigest(),
                    "dpi": DPI,
                    "pages": pages,
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        output.mkdir(exist_ok=False)
        for page in pages:
            name = page["file"]
            (stage / name).replace(output / name)
        manifest.replace(output / "manifest.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("output", type=Path, help="a new preview directory")
    args = parser.parse_args()
    try:
        generate(args.pdf, args.output)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, f"Preview failed: {error}\n")


if __name__ == "__main__":
    main()
