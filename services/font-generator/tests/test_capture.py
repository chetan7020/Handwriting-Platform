import json
import subprocess
import sys

import pytest


def cli(*args):
    return subprocess.run(
        [sys.executable, "-m", "font_generator", *map(str, args)],
        capture_output=True,
        text=True,
    )


def test_printable_template_publishes_a4_geometry_pdf_and_png(tmp_path):
    output = tmp_path / "sheet"
    result = cli("template", output)
    assert result.returncode == 0, result.stderr
    spec = json.loads((output / "template.json").read_text())
    assert spec["version"] == 1
    assert spec["pageMm"] == [210, 297]
    assert len(spec["cells"]) == 76
    assert len({cell["character"] for cell in spec["cells"]}) == 76
    assert len(spec["markers"]) == 4
    assert all(
        cell["sampleMm"][1] < cell["baselineMm"] < cell["sampleMm"][3]
        for cell in spec["cells"]
    )
    assert (output / "template.pdf").read_bytes().startswith(b"%PDF-")
    assert (output / "template.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n")


def test_malformed_capture_requests_a_valid_full_sheet(tmp_path):
    malformed = tmp_path / "bad.png"
    malformed.write_bytes(b"this is not PNG")
    output = tmp_path / "capture.json"
    result = cli("capture", malformed, output)
    assert result.returncode == 2
    assert "PNG or JPEG" in result.stderr
    assert not output.exists()


def filled_sheet(sheet, output, omit="", distorted=False, shadowed=False):
    from pathlib import Path

    import cv2
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont

    spec = json.loads((sheet / "template.json").read_text())
    scale = spec["pixelsPerMm"]
    image = Image.open(sheet / "template.png").convert("L")
    draw = ImageDraw.Draw(image)
    repo = Path(__file__).resolve().parents[3]
    font = ImageFont.truetype(repo / "fixtures/demo/fonts/Kalam-Regular.ttf", 54)
    for cell in spec["cells"]:
        ch = cell["character"]
        if ch not in omit:
            left, _, right, _ = cell["sampleMm"]
            draw.text(
                ((left + right) * scale / 2, cell["baselineMm"] * scale),
                ch,
                font=font,
                fill=20,
                anchor="ms",
            )
    array = np.asarray(image)
    if shadowed:
        shadow = np.linspace(0.56, 1, array.shape[1], dtype=np.float32)
        array = np.uint8(array * shadow)
    if distorted:
        height, width = array.shape
        src = np.float32(
            [[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]]
        )
        dst = np.float32(
            [[57, 80], [width + 45, 25], [width + 15, height + 12], [22, height + 50]]
        )
        array = cv2.warpPerspective(
            array,
            cv2.getPerspectiveTransform(src, dst),
            (width + 90, height + 90),
            borderValue=220,
        )
        array = cv2.rotate(array, cv2.ROTATE_90_CLOCKWISE)
    Image.fromarray(array).save(output)


@pytest.mark.parametrize("rotated_marker", [False, True])
def test_phone_photo_with_locally_distorted_markers(tmp_path, rotated_marker):
    import cv2
    import numpy as np
    from PIL import Image
    from font_generator.template import MARKERS, MARKER_SIZE, PIXELS_PER_MM

    root = tmp_path / "sheet"
    assert cli("template", root).returncode == 0
    source = tmp_path / "filled.png"
    filled_sheet(root, source)
    paper = cv2.imread(str(source))
    size = MARKER_SIZE * PIXELS_PER_MM
    for marker, scale in [(10, 0.82), (12, 1.18)]:
        x, y = (n * PIXELS_PER_MM for n in MARKERS[marker])
        pattern = paper[y : y + size, x : x + size].copy()
        side = round(scale * size)
        offset = (size - side) // 2
        paper[y : y + size, x : x + size] = 255
        paper[y + offset : y + offset + side, x + offset : x + offset + side] = (
            cv2.resize(pattern, (side, side), interpolation=cv2.INTER_NEAREST)
        )

    if rotated_marker:
        x, y = (n * PIXELS_PER_MM for n in MARKERS[11])
        marker = paper[y : y + size, x : x + size]
        marker[:] = cv2.rotate(marker, cv2.ROTATE_90_CLOCKWISE)

    height, width = paper.shape[:2]
    photo_width, photo_height = 1450, 2100
    corners = np.float32([[0, 0], [width, 0], [width, height], [0, height]])
    photographed = np.float32([[50, 150], [1350, 105], [1400, 1990], [35, 1950]])
    transform = cv2.getPerspectiveTransform(corners, photographed)
    yy, xx = np.indices((photo_height, photo_width))
    texture = np.uint8(125 + 12 * ((xx // 60 + yy // 40) % 2))
    photo = np.stack((texture, texture + 35, texture), axis=-1)
    cv2.warpPerspective(
        paper,
        transform,
        (photo_width, photo_height),
        dst=photo,
        borderMode=cv2.BORDER_TRANSPARENT,
    )
    shade = np.linspace(0.95, 0.65, photo_height)[:, None, None]
    photo = np.uint8(photo * shade)
    image = tmp_path / "phone.jpg"
    Image.fromarray(cv2.cvtColor(photo, cv2.COLOR_BGR2RGB)).save(image, quality=82)

    report = tmp_path / "capture.json"
    result = cli("capture", image, report)
    if rotated_marker:
        assert result.returncode == 2
        assert "Could not align" in result.stderr
        assert not report.exists()
        return

    assert result.returncode == 0, result.stderr
    document = json.loads(report.read_text())
    assert document["coverage"] >= 74
    assert (
        next(cell for cell in document["cells"] if cell["character"] == "?")[
            "confidence"
        ]
        == "clear"
    )
    font = tmp_path / "font.ttf"
    result = cli("build", report, font, "--name", "Synthetic phone capture")
    assert result.returncode == 0, result.stderr
    assert font.read_bytes().startswith(b"\x00\x01\x00\x00")


def test_capture_and_regenerate_only_selected_cells(tmp_path):
    root = tmp_path / "sheet"
    assert cli("template", root).returncode == 0
    clean = tmp_path / "clean.png"
    filled_sheet(root, clean, omit="A")
    first = tmp_path / "first.json"
    result = cli("capture", clean, first)
    assert result.returncode == 0, result.stderr
    base = json.loads(first.read_text())
    cells = {cell["character"]: cell for cell in base["cells"]}
    assert cells["A"]["warnings"] == ["missing"]
    assert base["coverage"] == 75, [
        (c["character"], c["warnings"]) for c in base["cells"] if c["warnings"]
    ]

    angled = tmp_path / "angled.jpg"
    filled_sheet(root, angled, distorted=True, shadowed=True)
    corrected = tmp_path / "corrected.json"
    result = cli("capture", angled, corrected, "--base", first, "--characters", "A")
    assert result.returncode == 0, result.stderr
    update = json.loads(corrected.read_text())
    new_cells = {cell["character"]: cell for cell in update["cells"]}
    assert update["coverage"] == 76
    assert new_cells["A"]["paths"] and not new_cells["A"]["warnings"]
    assert new_cells["A"]["sourceSha256"] != new_cells["B"]["sourceSha256"]
    assert new_cells["B"] == cells["B"]

    failed_update = tmp_path / "failed-update.json"
    result = cli(
        "capture",
        root / "template.png",
        failed_update,
        "--base",
        corrected,
        "--characters",
        "A",
    )
    assert result.returncode == 0, result.stderr
    failed = json.loads(failed_update.read_text())
    assert failed["cells"] == update["cells"]
    assert failed["corrections"] == [
        {"character": "A", "applied": False, "warnings": ["missing"]}
    ]

    font_path = tmp_path / "generated.ttf"
    result = cli(
        "build",
        corrected,
        font_path,
        "--name",
        "Synthetic Note",
        "--alternates",
        corrected,
    )
    assert result.returncode == 0, result.stderr
    from fontTools.ttLib import TTFont

    malformed_profile = tmp_path / "malformed-profile.json"
    update["cells"][0]["paths"][0][0] = [500, 500]
    malformed_profile.write_text(json.dumps(update))
    result = cli(
        "build",
        malformed_profile,
        tmp_path / "invalid.ttf",
        "--name",
        "Invalid Outline",
    )
    assert result.returncode == 2 and "Invalid outline coordinate" in result.stderr

    with TTFont(font_path) as font:
        assert font["head"].unitsPerEm == 1000
        assert font.getBestCmap()[ord("?")] in font.getGlyphOrder()
        assert "space" in font.getGlyphOrder()
        assert font["glyf"][font.getBestCmap()[ord("A")]].numberOfContours > 0
        assert font["hmtx"][font.getBestCmap()[ord("A")]][0] > 0
        assert font["name"].getDebugName(1) == "Synthetic Note"
        assert [
            record.FeatureTag for record in font["GSUB"].table.FeatureList.FeatureRecord
        ] == ["salt"]


def test_blank_low_resolution_and_missing_marker_cases(tmp_path):
    from PIL import Image

    root = tmp_path / "sheet"
    assert cli("template", root).returncode == 0
    sheet = root / "template.png"
    blank = tmp_path / "blank.json"
    result = cli("capture", sheet, blank)
    assert result.returncode == 0, result.stderr
    assert json.loads(blank.read_text())["coverage"] == 0

    tiny = tmp_path / "tiny.png"
    Image.open(sheet).resize((500, 700)).save(tiny)
    result = cli("capture", tiny, tmp_path / "tiny.json")
    assert result.returncode == 2 and "900 px" in result.stderr

    cropped = tmp_path / "cropped.png"
    image = Image.open(sheet)
    image.crop((0, 0, image.width, image.height - 150)).save(cropped)
    result = cli("capture", cropped, tmp_path / "cropped.json")
    assert result.returncode == 2 and "four v1 markers" in result.stderr


def test_generated_font_renders_three_pages_with_opt_in_alternates(tmp_path):
    import os
    from pathlib import Path

    import pytest

    path = os.environ.get("HANDWRITING_RENDERER")
    if not path:
        pytest.skip(
            "set HANDWRITING_RENDERER to run the generated-font PDF integration"
        )
    renderer = Path(path).resolve()
    root = tmp_path / "sheet"
    assert cli("template", root).returncode == 0
    image = tmp_path / "synthetic.png"
    filled_sheet(root, image)
    captured = tmp_path / "capture.json"
    assert cli("capture", image, captured).returncode == 0

    font = tmp_path / "synthetic.ttf"
    result = cli(
        "build", captured, font, "--name", "Synthetic Capture", "--alternates", captured
    )
    assert result.returncode == 0, result.stderr
    repeat = tmp_path / "repeat.ttf"
    assert (
        cli(
            "build",
            captured,
            repeat,
            "--name",
            "Synthetic Capture",
            "--alternates",
            captured,
        ).returncode
        == 0
    )
    assert font.read_bytes() == repeat.read_bytes()
    note = "Office notes. Call Sam at 10:30."
    document = tmp_path / "document.json"
    entries = []
    for index in range(3):
        if index:
            entries.append({"type": "page-break"})
        entries.append({"type": "paragraph", "text": note})
    document.write_text(json.dumps({"version": 1, "blocks": entries}))
    layouts = []
    for enabled in (False, True):
        style = tmp_path / "style.json"
        style.write_text(json.dumps({"version": 1, "stylisticAlternates": enabled}))
        pdf = tmp_path / f"alternate-{enabled}.pdf"
        diag = tmp_path / f"alternate-{enabled}.json"
        subprocess.run(
            [renderer, "render", document, style, font, pdf, diag], check=True
        )
        layout = json.loads(diag.read_text())
        layouts.append(layout)
        assert len(layout["pages"]) == 3 and not layout["warnings"]
        subprocess.run(["qpdf", "--check", pdf], check=True)
        extracted = subprocess.check_output(
            ["pdftotext", "-nopgbrk", pdf, "-"], text=True
        )
        assert extracted.split() == (note + " ").split() * 3
    assert layouts[1]["effective_features"]["stylistic_alternates"] is True
    assert (
        layouts[0]["pages"][0]["lines"][0]["glyphs"][0]["id"]
        != layouts[1]["pages"][0]["lines"][0]["glyphs"][0]["id"]
    )

    demo_font = (
        Path(__file__).resolve().parents[3] / "fixtures/demo/fonts/Kalam-Regular.ttf"
    )
    rejected = subprocess.run(
        [
            renderer,
            "render",
            document,
            style,
            demo_font,
            tmp_path / "rejected.pdf",
            tmp_path / "rejected.json",
        ],
        capture_output=True,
        text=True,
    )
    assert rejected.returncode == 2 and "Latin OpenType salt" in rejected.stderr
    assert not (tmp_path / "rejected.pdf").exists()


def test_captured_font_missing_a_digit_renders_numbered_preview(tmp_path):
    import os
    from pathlib import Path

    from fontTools.ttLib import TTFont
    from PIL import Image, ImageChops

    path = os.environ.get("HANDWRITING_RENDERER")
    if not path:
        pytest.skip("set HANDWRITING_RENDERER to run the numbered PDF integration")
    renderer = Path(path).resolve()
    sheet = tmp_path / "sheet"
    assert cli("template", sheet).returncode == 0
    image = tmp_path / "partial.png"
    filled_sheet(sheet, image, omit="1")
    report = tmp_path / "report.json"
    assert cli("capture", image, report).returncode == 0
    font = tmp_path / "captured.ttf"
    assert cli("build", report, font, "--name", "Partial Capture").returncode == 0
    with TTFont(font) as captured:
        assert ord("1") not in captured.getBestCmap()

    note = (
        "This morning I left a short note by the window. "
        "Please check the garden before lunch and bring the small blue notebook. "
        "There is a spare pen near the door if you need to write anything down before dinner."
    )
    assert len(note.split()) == 39
    document = tmp_path / "note.json"
    document.write_text(
        json.dumps({"version": 1, "blocks": [{"type": "paragraph", "text": note}]})
    )
    style = tmp_path / "style.json"
    style.write_text(json.dumps({"version": 1, "pageNumbers": True}))
    pdf = tmp_path / "note.pdf"
    layout = tmp_path / "layout.json"
    rendered = subprocess.run(
        [renderer, "render", document, style, font, pdf, layout],
        capture_output=True,
        text=True,
    )
    assert rendered.returncode == 0, rendered.stderr
    assert json.loads(layout.read_text())["warnings"] == []
    subprocess.run(["qpdf", "--check", pdf], check=True)
    fonts = subprocess.check_output(["pdffonts", pdf], text=True)
    assert "PartialCapture" in fonts
    extracted = subprocess.check_output(["pdftotext", pdf, "-"], text=True)
    # The footer is an outlined decoration, so it stays out of text extraction.
    assert extracted.split() == note.split()
    repo = Path(__file__).resolve().parents[3]
    demo_pdf = tmp_path / "demo.pdf"
    subprocess.run(
        [
            renderer,
            "render",
            document,
            style,
            repo / "fixtures/demo/fonts/Kalam-Regular.ttf",
            demo_pdf,
            tmp_path / "demo-layout.json",
        ],
        check=True,
    )
    preview = repo / "scripts/render_preview.py"
    footers = []
    for export in (pdf, demo_pdf):
        output = tmp_path / (export.stem + "-preview")
        subprocess.run([sys.executable, preview, export, output], check=True)
        with Image.open(output / "page-1.png") as page:
            footers.append(page.convert("RGB").crop((750, 1217, 910, 1287)))
    assert ImageChops.difference(*footers).getbbox() is None
    assert (
        ImageChops.difference(
            footers[0], Image.new("RGB", footers[0].size, "white")
        ).getbbox()
        is not None
    )
