"""Build and verify a TrueType font from reviewed, baseline-relative outlines."""

import io
import re

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, TTLibError

from .capture import profile
from .template import PIXELS_PER_MM, definition

UNITS = 1000
BEARING = 55
SCALE = UNITS / (definition()["emMm"] * PIXELS_PER_MM)
EPOCH = 2082844800


def outline(paths):
    pen = TTGlyphPen(None)
    left = min(x for path in paths for x, _ in path)
    right = 0
    for path in paths:
        points = [
            (round((x - left) * SCALE) + BEARING, round(y * SCALE)) for x, y in path
        ]
        pen.moveTo(points[0])
        for x, y in points[1:]:
            pen.lineTo((x, y))
        pen.closePath()
        right = max(right, max(x for x, _ in points))
    glyph = pen.glyph()
    glyph.recalcBounds(None)
    return glyph, (right + BEARING, glyph.xMin)


def build(input_path, output, name, alternates=None):
    if (
        not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 -]{0,47}", name)
        or name != name.strip()
    ):
        raise ValueError(
            "Font name must be 1–48 ASCII letters, digits, spaces or hyphens"
        )
    cells = profile(input_path)["cells"]
    if not any(
        cell["character"] == "?" and cell["confidence"] == "clear" for cell in cells
    ):
        raise ValueError(
            "Capture a clear question mark before building a renderer-compatible font"
        )

    cmap = {ord(" "): "space"}
    glyphs = {name: TTGlyphPen(None).glyph() for name in (".notdef", "space")}
    metrics = {".notdef": (500, 0), "space": (300, 0)}
    for cell in cells:
        if cell["confidence"] == "clear":
            codepoint = ord(cell["character"])
            glyph_name = f"uni{codepoint:04X}"
            cmap[codepoint] = glyph_name
            glyphs[glyph_name], metrics[glyph_name] = outline(cell["paths"])

    features = []
    if alternates is not None:
        for cell in profile(alternates)["cells"]:
            primary = cmap.get(ord(cell["character"]))
            if primary and cell["confidence"] == "clear":
                alternate = primary + ".alt"
                glyphs[alternate], metrics[alternate] = outline(cell["paths"])
                features.append(f"sub {primary} from [{alternate}];")
        if not features:
            raise ValueError(
                "Alternate profile has no clear samples matching primary glyphs"
            )

    outlined = [glyph for glyph in glyphs.values() if glyph.numberOfContours]
    ascender = max(800, max(glyph.yMax for glyph in outlined))
    descender = min(-200, min(glyph.yMin for glyph in outlined))
    ps_name = re.sub(r"[^A-Za-z0-9-]", "", name) + "-Regular"
    builder = FontBuilder(UNITS, isTTF=True)
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap(cmap)
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics(metrics)
    builder.setupHorizontalHeader(ascent=ascender, descent=descender)
    builder.setupNameTable(
        {
            "familyName": name,
            "styleName": "Regular",
            "fullName": f"{name} Regular",
            "uniqueFontIdentifier": f"{ps_name};1.000",
            "psName": ps_name,
            "version": "Version 1.000",
        }
    )
    builder.setupOS2(
        sTypoAscender=ascender,
        sTypoDescender=descender,
        usWinAscent=ascender,
        usWinDescent=-descender,
    )
    builder.setupPost()
    if features:
        addOpenTypeFeaturesFromString(
            builder.font,
            "languagesystem DFLT dflt; languagesystem latn dflt; feature salt { "
            + " ".join(features)
            + " } salt;",
        )

    builder.font.recalcTimestamp = False
    builder.font["head"].created = EPOCH
    builder.font["head"].modified = EPOCH
    buffer = io.BytesIO()
    try:
        builder.save(buffer)
        buffer.seek(0)
        with TTFont(buffer, checkChecksums=2) as generated:
            generated.ensureDecompiled()
            if generated.getBestCmap() != cmap or generated["head"].unitsPerEm != UNITS:
                raise ValueError("Generated font failed cmap or units validation")
    except TTLibError as error:
        raise ValueError(f"Generated font failed validation: {error}") from error
    with output.open("xb") as handle:
        handle.write(buffer.getvalue())
