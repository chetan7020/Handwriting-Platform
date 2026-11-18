"""Verify and rasterize the M2 demo, short note, boundary stress and fallback fixtures."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FONT = ROOT / "fixtures/demo/fonts/Kalam-Regular.ttf"


def run(*args):
    result = subprocess.run(
        args,
        check=True,
        capture_output=True,
        encoding="utf-8",
        env={**os.environ, "LC_ALL": "C"},
    )
    return result.stdout


def check_fixture(renderer, output, blocks, expected_pages, style):
    output.mkdir()
    doc = output / "document.json"
    doc.write_text(json.dumps({"version": 1, "blocks": blocks}), encoding="utf-8")
    style_path = output / "style.json"
    style_path.write_text(json.dumps({"version": 1, **style}), encoding="utf-8")
    pdf = output / "export.pdf"
    diagnostics = output / "layout.json"
    run(renderer, "render", doc, style_path, FONT, pdf, diagnostics)
    print(run("qpdf", "--check", pdf), end="")
    layout = json.loads(diagnostics.read_text(encoding="utf-8"))
    assert len(layout["pages"]) == expected_pages
    extracted = run("pdftotext", "-enc", "UTF-8", pdf, "-").split("\f")[:-1]
    assert len(extracted) == expected_pages, extracted
    for page, text in zip(layout["pages"], extracted, strict=True):
        expected = "".join(line["text"] for line in page["lines"]).replace("🦀", "?")
        assert "".join(text.split()) == "".join(expected.split()), (text, expected)
    assert len(run("pdfimages", "-list", pdf).splitlines()) == 2
    if style.get("pageNumbers"):
        # Vector decorations must exist in the exported PDF. Outlined numbers
        # must not appear in the document text extracted above.
        content = run("qpdf", "--show-pages", pdf)
        streams = re.findall(r"^\s+(\d+) 0 R\s*$", content, re.M)
        assert len(streams) >= expected_pages, content
        assert any(
            re.search(
                r"(^|\s)(re|l)\s",
                run("qpdf", f"--show-object={stream}", "--filtered-stream-data", pdf),
            )
            for stream in streams
        ), content

    previews = output / "preview"
    subprocess.run(
        [sys.executable, ROOT / "scripts/render_preview.py", pdf, previews],
        check=True,
    )
    manifest = json.loads((previews / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["pdfSha256"] == hashlib.sha256(pdf.read_bytes()).hexdigest()
    assert len(manifest["pages"]) == expected_pages
    for number, page in enumerate(manifest["pages"], 1):
        assert page["number"] == number
        assert abs(page["widthPt"] - layout["width"]) < 0.01
        assert abs(page["heightPt"] - layout["height"]) < 0.01
        assert (previews / page["file"]).is_file()
    print(f"{output.name}: {expected_pages} pages, ordered text and matching previews")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("renderer", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    renderer = args.renderer.resolve()
    note = (ROOT / "fixtures/demo/sample-note.txt").read_text(encoding="utf-8")

    def paragraph(text):
        return {"type": "paragraph", "text": text}

    demo = []
    for index in range(3):
        if index:
            demo.append({"type": "page-break"})
        demo.append(paragraph(f"Section {index + 1}\n\n{note.rstrip()}"))
    check_fixture(
        renderer,
        output / "demo",
        demo,
        3,
        {
            "fontSizePt": 10,
            "ruling": "ruled",
            "paperColor": "#fffdf7",
            "marginLine": True,
            "pageNumbers": True,
            "variation": 0.6,
            "seed": 42,
            "letterSpacingPt": 0.1,
            "wordSpacingPt": 0.3,
        },
    )
    check_fixture(
        renderer,
        output / "short",
        [paragraph("  Office notes\r\n\r\n\tCall Sam.")],
        1,
        {},
    )
    check_fixture(
        renderer,
        output / "boundary",
        [paragraph("W" * 30), paragraph("Ágyp!")],
        2,
        {
            "fontSizePt": 72,
            "marginMm": 50,
            "lineHeight": 2,
            "variation": 1,
            "seed": 99,
            "letterSpacingPt": 2,
            "paragraphSpacingPt": 24,
        },
    )
    check_fixture(
        renderer,
        output / "missing",
        [paragraph("Café office 🦀!")],
        1,
        {
            "ruling": "ruled",
            "inkColor": "#17574f",
        },
    )


if __name__ == "__main__":
    main()
