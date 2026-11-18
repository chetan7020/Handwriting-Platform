# M3 capture-to-font

The Python CLI makes a printable capture sheet, aligns a submitted sheet using
four orientation-aware ArUco markers, and traces samples into a TrueType font.
The Node worker and secure asset storage are M4 work.

## Local workflow

Use Python 3.12, the licensed demo font for synthetic tests, and the pinned
dependencies in `services/font-generator/pyproject.toml`. Use an ignored,
private directory for all generated artifacts and captures.

```sh
python3 -m venv services/font-generator/.venv
services/font-generator/.venv/bin/pip install -r services/font-generator/requirements-dev.txt
services/font-generator/.venv/bin/pip install --no-build-isolation -e services/font-generator
mkdir -p artifacts/capture
services/font-generator/.venv/bin/python -m font_generator template artifacts/capture/sheet
```

Print `template.pdf` at actual size. The PDF, PNG, and JSON share a 210 ×
297 mm definition. The JSON specifies the exact 76 supported characters,
sample rectangles, baselines, marker corners and version. Write in dark ink
inside the cells and photograph the entire sheet in good light. Capture
accepts single-frame PNG or JPEG up to 20 MiB and 24 megapixels, with a
shorter side of at least 900 px. An undecodable image or missing marker
produces an actionable recapture error.

With a controlled local capture file:

```sh
services/font-generator/.venv/bin/python -m font_generator capture capture.jpg artifacts/capture/profile.json
services/font-generator/.venv/bin/python -m font_generator capture correction.jpg artifacts/capture/corrected.json \
  --base artifacts/capture/profile.json --characters A
services/font-generator/.venv/bin/python -m font_generator build artifacts/capture/corrected.json \
  artifacts/capture/profile.ttf --name "Private Note"
```

Profile JSON contains per-cell source hashes, coverage, confidence, warnings
and outline data. A selected replacement is applied only when it passes
cell checks. Other samples and earlier revisions are retained. Missing,
edge-touching and overly complex samples need review or recapture. The
thresholds assess capture quality, with no character recognition or accuracy
guarantee. A clear question mark is required for renderer fallback. The font
contains only clear samples and a space. Use a new output path on each run.

The font stores baseline-relative vector contours, Unicode cmap, 1,000
units per em, ink-dependent glyph bounds, advances, and vertical metrics.
The builder reopens and validates the resulting font before writing it.
Pass a second profile with `--alternates` to add one alternate per matching
clear glyph as OpenType `salt`. The renderer selects those alternates only
with `"stylisticAlternates": true` and rejects the option if the chosen font
lacks the applicable feature. Identities and placement remain deterministic
and shaping continues to operate on clusters.

## Tests and evidence

```sh
cargo build --release --locked --manifest-path engine/renderer/Cargo.toml
HANDWRITING_RENDERER=engine/renderer/target/release/renderer \
  services/font-generator/.venv/bin/python -m pytest services/font-generator/tests -q \
  --basetemp "$(mktemp -d artifacts/m3-review.XXXXXX)"
```

Run with qpdf and Poppler installed. The generated-font integration test
reports a skip when `HANDWRITING_RENDERER` is unset. The optional
`--basetemp` above uses a newly created directory since pytest clears the
directory it is given.

| Check on 18 November 2026       | Observed result                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tests first                     | The first template and malformed-input checks failed against the M0 CLI. The build and renderer alternate checks separately failed at their missing command and unknown setting before implementation.                                                                                                                                                                            |
| Ruff and Python integration     | Ruff passed and all 7 tests passed with the renderer enabled. The synthetic clean sheet had 75/76 coverage with one omitted sample. A rotated JPEG with perspective distortion and a shadow gradient restored that sample to 76/76. A blank correction preserved the previous samples. Low-resolution, cropped-marker, malformed-image and invalid-outline inputs were exercised. |
| A4 template                     | qpdf 12.2.0 found no syntax or stream encoding errors. Poppler reported one A4 page at 595.276 × 841.89 pt.                                                                                                                                                                                                                                                                       |
| Generated TrueType and renderer | fontTools validated cmap, dimensions, glyph names, outlines and alternate metadata. Repeated builds from the same profile matched. The renderer produced two three-page PDFs, with and without alternates. qpdf and text extraction passed for both. The alternate export was rasterized and reviewed alongside the template.                                                     |
| Human review                    | The sheet contained only licensed synthetic sample text and shapes. Real captures, printed legibility, and golden approval remain unverified.                                                                                                                                                                                                                                     |

The visual review files from this run were written under `artifacts/m3-final/`.
Keep captures, profile JSON and user-derived fonts private and out of Git.
Markers must be visible, and severe glare, wrinkles, blur, very thick strokes
or arbitrary freeform photos fall outside the validated capture conditions.
The CLI bounds local inputs. Authorization, upload isolation and worker-level
resource limits are required before accepting uploads through an API.

## Phone-photo alignment

Capture first fits the template against all 16 marker corners. If that fit
fails, it can align from the centers of the four identified markers, provided
they form a convex quadrilateral and every projected corner lands within
1.5 mm of its expected position. This allows mild local distortion while
rejecting an incorrectly oriented marker.

The synthetic JPEG regression in `services/font-generator/tests/test_capture.py`
includes perspective, a textured background, a shadow gradient and local marker
distortion. Before the change, the CLI rejected it as an alignment error.
After the change it extracted 76/76 clear samples and built a TrueType font.
The rotated-marker variant was rejected. The locally rebuilt capture container
also extracted 76/76 and built the font under the worker's isolation limits.

Ruff passed. The test command above passed all 9 tests with the renderer,
qpdf and Poppler on PATH. `npm run lint`, `npm run typecheck` and `npm test`
passed with 36 JavaScript and TypeScript tests. The artifacts were synthetic
and temporary. The original user capture still needs a local retry.

## Blue ink under uneven lighting

The grayscale foreground mask can include neutral paper and print artifacts.
When a cell contains enough blue evidence, the extractor now retains whole
connected components with blue support before tracing and checking crop
boundaries. Whole components preserve less saturated edges. Cells without
strong blue evidence use the grayscale path. Clipping checks still apply to
retained components. Mixed pen colors within one letter remain unverified.

The regression in `services/font-generator/tests/test_capture.py` failed
before the fix because a neutral edge mark flagged an otherwise clear blue
glyph. It now verifies that the blue glyph and its disconnected dot survive,
a clipped blue stroke still needs review, and a black-ink cell still uses
the grayscale checks. Ruff and all 10 Python tests passed with the renderer,
qpdf and Poppler enabled. An owner-approved phone JPEG was checked privately
through capture, TTF build, PDF export and previews. The capture image,
outlines, font and rendered files were kept outside Git.
