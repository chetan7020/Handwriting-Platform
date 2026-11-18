"""Single physical geometry shared by printing and capture alignment."""

import json

import cv2
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.units import mm
from reportlab.pdfgen.canvas import Canvas

VERSION = 1
ALPHABET = (
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?;:'\"-()&@/"
)
PAGE = (210, 297)
PIXELS_PER_MM = 6
SHEET = tuple(dimension * PIXELS_PER_MM for dimension in PAGE)
MARKER_SIZE = 10
MARKERS = {10: (9, 10), 11: (191, 10), 12: (191, 277), 13: (9, 277)}


def dictionary():
    return cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)


def marker_corners(marker_id):
    x, y = MARKERS[marker_id]
    return [
        (x, y),
        (x + MARKER_SIZE, y),
        (x + MARKER_SIZE, y + MARKER_SIZE),
        (x, y + MARKER_SIZE),
    ]


def definition():
    cells = []
    for index, character in enumerate(ALPHABET):
        row, column = divmod(index, 10)
        x = 12 + column * 18.6
        y = 38 + row * 29
        cells.append(
            {
                "index": index,
                "character": character,
                "boxMm": [x, y, x + 18.6, y + 29],
                "sampleMm": [x + 2.5, y + 6, x + 16.1, y + 25.5],
                "baselineMm": y + 20.5,
            }
        )
    return {
        "version": VERSION,
        "pageMm": list(PAGE),
        "pixelsPerMm": PIXELS_PER_MM,
        "emMm": 11,
        "markers": [{"id": i, "cornersMm": marker_corners(i)} for i in MARKERS],
        "cells": cells,
    }


def instructions():
    yield (14, 24, 4, "Handwriting capture sheet v1")
    yield (
        14,
        30,
        2.7,
        "Print at actual size. Use dark ink. Write inside each cell, aligned with its ticks.",
    )
    yield (
        14,
        34,
        2.7,
        "Photograph the full sheet in good light. Keep all four markers visible.",
    )
    for cell in definition()["cells"]:
        x, y, _, _ = cell["boxMm"]
        yield (x + 1.5, y + 1.1, 3, cell["character"])


def guide_marks():
    for cell in definition()["cells"]:
        x, y, right, bottom = cell["boxMm"]
        yield (x, y, right, bottom, (184, 192, 201), False)
        baseline = cell["baselineMm"]
        yield (x + 0.5, baseline, x + 2, baseline + 0.2, (128, 139, 151), True)
        yield (right - 2, baseline, right - 0.5, baseline + 0.2, (128, 139, 151), True)
    step = MARKER_SIZE / 6
    for marker, (x, y) in MARKERS.items():
        grid = cv2.aruco.generateImageMarker(dictionary(), marker, 6)
        for row, stripe in enumerate(grid):
            for column, value in enumerate(stripe):
                if value == 0:
                    yield (
                        x + column * step,
                        y + row * step,
                        x + (column + 1) * step,
                        y + (row + 1) * step,
                        (0, 0, 0),
                        True,
                    )


def write_template(output):
    output.mkdir(parents=True, exist_ok=False)
    png = Image.new("RGB", SHEET, "white")
    raster = ImageDraw.Draw(png)
    pdf = Canvas(
        str(output / "template.pdf"), pagesize=tuple(n * mm for n in PAGE), invariant=1
    )
    pdf.setTitle("Handwriting capture sheet v1")
    pdf.setLineWidth(0.35)
    for x, y, right, bottom, rgb, filled in guide_marks():
        pixels = [round(n * PIXELS_PER_MM) for n in (x, y, right, bottom)]
        if filled:
            pixels[2] -= 1
            pixels[3] -= 1
        raster.rectangle(
            pixels, fill=rgb if filled else None, outline=None if filled else rgb
        )
        pdf.setStrokeColorRGB(*(n / 255 for n in rgb))
        pdf.setFillColorRGB(*(n / 255 for n in rgb))
        pdf.rect(
            x * mm,
            (PAGE[1] - bottom) * mm,
            (right - x) * mm,
            (bottom - y) * mm,
            stroke=int(not filled),
            fill=int(filled),
        )
    for x, y, size, text in instructions():
        raster.text(
            (x * PIXELS_PER_MM, y * PIXELS_PER_MM),
            text,
            font=ImageFont.load_default(size=round(size * PIXELS_PER_MM)),
            fill="black",
            anchor="lt",
        )
        pdf.setFillColorRGB(0, 0, 0)
        pdf.setFont("Helvetica", size * mm)
        pdf.drawString(x * mm, (PAGE[1] - y - size * 0.75) * mm, text)
    pdf.save()
    png.save(output / "template.png", dpi=(PIXELS_PER_MM * 25.4,) * 2)
    (output / "template.json").write_text(
        json.dumps(definition(), indent=2) + "\n", encoding="utf-8"
    )
