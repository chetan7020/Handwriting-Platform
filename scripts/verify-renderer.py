"""Render the synthetic M1 fixture and verify the exported PDF with qpdf and Poppler."""

import argparse
import json
import re
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(*args):
    result = subprocess.run(args, check=True, capture_output=True, text=True)
    if result.stderr:
        print(result.stderr, end="")
    return result.stdout


def without_whitespace(value):
    return "".join(value.split())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("renderer", type=Path)
    parser.add_argument(
        "output", type=Path, help="directory for synthetic review artifacts"
    )
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)

    note = (ROOT / "fixtures/demo/sample-note.txt").read_text(encoding="utf-8")
    blocks = [
        f"Section {number}\n\n{note.rstrip()}" for number in ("one", "two", "three")
    ]
    blocks.append("Office, flowers, AV! Café. Unsupported: 🦀.\n\n" + "W" * 250)
    document = output / "document.json"
    document.write_text(
        json.dumps(
            {
                "version": 1,
                "blocks": [{"type": "paragraph", "text": text} for text in blocks],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    style = output / "style.json"
    style.write_text(
        json.dumps({"version": 1, "fontSizePt": 20, "seed": 42}), encoding="utf-8"
    )
    pdf = output / "fixture.pdf"
    diagnostics = output / "layout.json"
    font = ROOT / "fixtures/demo/fonts/Kalam-Regular.ttf"
    start = time.perf_counter()
    run(args.renderer.resolve(), "render", document, style, font, pdf, diagnostics)
    elapsed = time.perf_counter() - start

    print(run("qpdf", "--version"), end="")
    print(run("qpdf", "--check", pdf), end="")
    page_count = int(run("qpdf", "--show-npages", pdf))
    layout = json.loads(diagnostics.read_text(encoding="utf-8"))
    assert page_count >= 3 and page_count == len(layout["pages"])

    info = run("pdfinfo", "-f", "1", "-l", str(page_count), pdf)
    dimensions = re.findall(r"^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts", info, re.M)
    assert len(dimensions) == page_count, info
    for width, height in dimensions:
        assert abs(float(width) - 595.276) < 0.01
        assert abs(float(height) - 841.89) < 0.01

    fonts = run("pdffonts", pdf)
    assert re.search(r"Kalam.*CID TrueType.*Identity-H\s+yes\s+yes\s+yes", fonts), fonts
    print(fonts, end="")
    images = run("pdfimages", "-list", pdf)
    assert len(images.splitlines()) == 2, images

    extracted = run("pdftotext", "-enc", "UTF-8", "-nopgbrk", pdf, "-")
    # Extractors may insert whitespace when wrapping, including inside long words.
    expected = "\n".join(blocks).replace("🦀", "?")
    assert without_whitespace(extracted) == without_whitespace(expected), extracted
    (output / "extracted.txt").write_text(extracted, encoding="utf-8")

    run("pdftoppm", "-r", "110", "-png", pdf, output / "page")
    for index in range(1, page_count + 1):
        image = output / f"page-{index:0{len(str(page_count))}d}.png"
        assert image.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), image
    print(
        f"{page_count} A4 pages rasterized. Text matched in order. "
        f"Render: {elapsed:.3f}s. PDF: {pdf.stat().st_size} bytes."
    )


if __name__ == "__main__":
    main()
