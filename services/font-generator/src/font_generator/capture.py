"""Decode a controlled capture, rectify it to A4, and trace each sample cell."""

import hashlib
import io
import json
import re

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from .template import (
    ALPHABET,
    MARKERS,
    PIXELS_PER_MM,
    SHEET,
    VERSION,
    definition,
    dictionary,
    marker_corners,
)

MAX_IMAGE_BYTES = 20 * 1024 * 1024
MAX_PROFILE_BYTES = 8 * 1024 * 1024
MAX_CELL_POINTS = 1200
RECAPTURE = "Recapture the full sheet in good light with all four v1 markers visible."


def bounded_bytes(path, maximum):
    with path.open("rb") as handle:
        data = handle.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError(f"{path.name} exceeds its {maximum}-byte limit")
    return data


def decode(data):
    if not (data.startswith(b"\x89PNG\r\n\x1a\n") or data.startswith(b"\xff\xd8\xff")):
        raise ValueError(f"Use a valid PNG or JPEG. {RECAPTURE}")
    try:
        with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as image:
            width, height = image.size
            if min(width, height) < 900 or width * height > 24_000_000:
                raise ValueError(
                    f"Expected at least 900 px on the shorter side and at most 24 megapixels. {RECAPTURE}"
                )
            if getattr(image, "n_frames", 1) != 1:
                raise ValueError("Use a single-frame PNG or JPEG.")
            oriented = ImageOps.exif_transpose(image)
            if "A" in oriented.getbands() or "transparency" in oriented.info:
                rgba = oriented.convert("RGBA")
                paper = Image.new("RGBA", rgba.size, "white")
                paper.alpha_composite(rgba)
                oriented = paper
            return np.asarray(oriented.convert("RGB"))
    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        OSError,
        SyntaxError,
    ) as error:
        raise ValueError(f"Could not decode PNG or JPEG. {RECAPTURE}") from error


def align(rgb):
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    corners, ids, _ = cv2.aruco.ArucoDetector(dictionary()).detectMarkers(gray)
    if ids is None:
        raise ValueError(RECAPTURE)
    observed = {}
    for marker, detected in zip(ids.flatten(), corners, strict=True):
        if marker in MARKERS:
            if marker in observed:
                raise ValueError(RECAPTURE)
            observed[marker] = detected.reshape(4, 2)
    if observed.keys() != MARKERS.keys():
        raise ValueError(RECAPTURE)
    source = np.concatenate([observed[marker] for marker in MARKERS])
    target = (
        np.asarray(
            [point for marker in MARKERS for point in marker_corners(marker)],
            dtype=np.float32,
        )
        * PIXELS_PER_MM
    )
    transform, inliers = cv2.findHomography(source, target, cv2.RANSAC, 3.5)
    if (
        transform is None
        or inliers is None
        or any(sum(group) < 3 for group in inliers.reshape(-1, 4))
    ):
        # Mild paper curl can distort a marker's corners while leaving its
        # center usable. Check all corners against the center-based fit.
        centers = source.reshape(4, 4, 2).mean(axis=1)
        if not cv2.isContourConvex(centers):
            raise ValueError(f"Could not align the capture reliably. {RECAPTURE}")
        target_centers = target.reshape(4, 4, 2).mean(axis=1)
        transform = cv2.getPerspectiveTransform(centers, target_centers)
        projected = cv2.perspectiveTransform(source[None, :, :], transform)[0]
        corner_error = np.linalg.norm(projected - target, axis=1)
        # Keep the fallback within 1.5 mm of every expected marker corner.
        if not np.all(corner_error <= 1.5 * PIXELS_PER_MM):
            raise ValueError(f"Could not align the capture reliably. {RECAPTURE}")
    return cv2.warpPerspective(rgb, transform, SHEET, borderValue=(255, 255, 255))


def blue_ink_mask(rgb, mask):
    # Keep whole connected strokes so their less saturated edges survive.
    red, green, blue = cv2.split(rgb)
    blue_pixels = (cv2.subtract(blue, cv2.max(red, green)) >= 6) & (mask != 0)
    if np.count_nonzero(blue_pixels) < 4:
        return mask
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    votes = np.bincount(labels[blue_pixels], minlength=count)
    blue_components = (votes >= 4) & (votes * 5 >= stats[:, cv2.CC_STAT_AREA])
    if not np.any(blue_components):
        return mask
    return np.uint8(blue_components[labels]) * 255


def extract_cell(rgb, cell, source_hash):
    x, y, right, bottom = (round(n * PIXELS_PER_MM) for n in cell["sampleMm"])
    color = rgb[y:bottom, x:right]
    sample = cv2.cvtColor(color, cv2.COLOR_RGB2GRAY)
    background = cv2.morphologyEx(sample, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
    signal = cv2.subtract(background, sample)
    mask = np.uint8((signal >= 30) & (sample < 195)) * 255
    mask = blue_ink_mask(color, mask)
    contours, _ = cv2.findContours(mask, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    baseline = round(cell["baselineMm"] * PIXELS_PER_MM) - y
    paths = []
    for contour in contours:
        if cv2.contourArea(contour) < 3:
            continue
        points = cv2.approxPolyDP(contour, 0.65, True).reshape(-1, 2)
        if len(points) >= 3:
            paths.append([[int(px), baseline - int(py)] for px, py in points])
    warnings = []
    if sum(map(len, paths)) > MAX_CELL_POINTS:
        paths.clear()
        warnings.append("too-complex")
    elif not paths:
        warnings.append("missing")
    elif np.any(mask[[0, -1], :]) or np.any(mask[:, [0, -1]]):
        warnings.append("ink-at-cell-edge")
    return {
        "character": cell["character"],
        "cell": cell["index"],
        "sourceSha256": source_hash,
        "confidence": "missing"
        if warnings == ["missing"]
        else "review"
        if warnings
        else "clear",
        "warnings": warnings,
        "paths": paths,
    }


def profile(path):
    try:
        result = json.loads(bounded_bytes(path, MAX_PROFILE_BYTES))
    except (ValueError, RecursionError) as error:
        raise ValueError("Invalid capture profile JSON") from error
    if (
        not isinstance(result, dict)
        or type(result.get("version")) is not int
        or result["version"] != VERSION
    ):
        raise ValueError("Expected a version-1 capture profile")
    cells = result.get("cells")
    if not isinstance(cells, list) or len(cells) != len(ALPHABET):
        raise ValueError("Capture profile must contain each template cell")
    for index, (character, cell) in enumerate(zip(ALPHABET, cells, strict=True)):
        if (
            not isinstance(cell, dict)
            or cell.get("character") != character
            or type(cell.get("cell")) is not int
            or cell["cell"] != index
        ):
            raise ValueError("Capture profile cell mapping is incompatible")
        paths = cell.get("paths")
        confidence = cell.get("confidence")
        warnings = cell.get("warnings")
        if (
            not isinstance(paths, list)
            or len(paths) > MAX_CELL_POINTS // 3
            or confidence not in ("missing", "review", "clear")
            or not isinstance(warnings, list)
            or any(
                warning not in ("missing", "ink-at-cell-edge", "too-complex")
                for warning in warnings
            )
            or not isinstance(cell.get("sourceSha256"), str)
            or not re.fullmatch(r"[0-9a-f]{64}", cell["sourceSha256"])
            or (confidence == "clear" and (warnings or not paths))
            or (confidence == "missing" and (paths or warnings != ["missing"]))
            or (
                confidence == "review"
                and not (
                    (paths and warnings == ["ink-at-cell-edge"])
                    or (not paths and warnings == ["too-complex"])
                )
            )
        ):
            raise ValueError(f"Invalid confidence or outline metadata for cell {index}")
        for path in paths:
            if (
                not isinstance(path, list)
                or not 3 <= len(path) <= MAX_CELL_POINTS
                or any(
                    not isinstance(point, list)
                    or len(point) != 2
                    or any(type(value) is not int for value in point)
                    or not 0 <= point[0] < 84
                    or not -34 <= point[1] <= 90
                    for point in path
                )
            ):
                raise ValueError(f"Invalid outline coordinate in cell {index}")
        if sum(map(len, paths)) > MAX_CELL_POINTS:
            raise ValueError(f"Too many outline coordinates in cell {index}")
    return result


def capture(image, output, base=None, characters=None):
    if (
        (base is None) != (characters is None)
        or (characters and any(c not in ALPHABET for c in characters))
        or characters == ""
    ):
        raise ValueError(
            "Corrections require --base and nonempty --characters from the template alphabet"
        )
    saved = profile(base)["cells"] if base else None
    data = bounded_bytes(image, MAX_IMAGE_BYTES)
    cv2.setNumThreads(1)
    rgb = align(decode(data))
    source_hash = hashlib.sha256(data).hexdigest()
    cells = []
    corrections = []
    for cell in definition()["cells"]:
        if saved is None or cell["character"] in characters:
            captured = extract_cell(rgb, cell, source_hash)
            if saved is not None:
                corrections.append(
                    {
                        "character": cell["character"],
                        "applied": not captured["warnings"],
                        "warnings": captured["warnings"],
                    }
                )
                if captured["warnings"]:
                    captured = saved[cell["index"]]
        else:
            captured = saved[cell["index"]]
        cells.append(captured)
    document = {
        "version": VERSION,
        "coverage": sum(cell.get("confidence") == "clear" for cell in cells),
        "total": len(cells),
        "cells": cells,
        "corrections": corrections,
    }
    with output.open("x", encoding="utf-8") as handle:
        json.dump(document, handle, separators=(",", ":"))
