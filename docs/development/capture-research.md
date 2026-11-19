# Handwriting capture and font fidelity

Research and local measurements on 18 November 2026. Implementation audited
at `816e452` (private main, including PR #33). Applies to FONT-002, FONT-003,
FONT-004, RENDER-002 and SEC-001.

## Recommendation

Treat **recovering the intended cell, preserving the writer's strokes, and
rendering the intended text** as separate acceptance criteria. Build a measured
baseline for all three before choosing a new algorithm. Keep template-guided,
local CPU processing as the default. The product owns the sheet geometry, so it
has stronger evidence than general document scanners. Use that evidence to
improve alignment, to show users what was extracted, and to ask for a targeted
correction when necessary.

The reported phone photo shows four visible tags, perspective, a patterned
surface, blue handwriting, and shading and curvature near the bottom. It is a
good acceptance scenario. Its exact processing stage and outcome on current
main remain unverified. The same original file should be retried locally
with the current build. The measurements below used synthetic data only.

## Current implementation and local evidence

| Stage              | Current behavior                                                                                                                                                                                                                                  | Important gap                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload and decode  | PNG/JPEG signature and size checks, one frame, EXIF orientation, alpha composited onto white, then grayscale. Up to 20 MiB and 24 MP, minimum short side 900 px.                                                                                  | A large frame can still have small markers or blurry strokes. Global dimensions say little about usable sheet resolution. Color information is lost before extraction.                                                       |
| Identify and align | Default OpenCV 4×4 ArUco detector. The four expected IDs must be unique. RANSAC fits 16 corners, with PR #33's checked four-center fallback.                                                                                                      | Both fits are global projective transforms. Markers may fit even when interior grid lines bend. The app has limited information about where the failure occurred.                                                            |
| Extract and review | Per-cell morphological background estimate, fixed local contrast and absolute intensity gates, polygon contours, and missing/edge/complexity warnings. Cell position supplies the label.                                                          | “Clear” describes a detected outline with no current warnings. It gives no assurance about character identity, registration, stroke preservation or print legibility. The existing report is primarily textual.              |
| Build and render   | Deterministic 1,000 UPM TTF, line-segment outlines, fixed side bearings and space advance, baseline from the template, fontTools checks, Rust shaping and PDF output. A captured question mark gates build and substitutes for unsupported input. | Coverage and font validity can coexist with incorrect characters, odd spacing or broken counters. A single unclear punctuation cell can block otherwise usable samples. Missing input can appear as a literal question mark. |
| Isolate            | Per-operation network-disabled container with CPU, memory, process, time and file limits. Owner-scoped source, profile and font storage.                                                                                                          | More robust algorithms must be measured under the real worker limits. Diagnostic metadata needs a safe allowlist.                                                                                                            |

Implementation references are [template.py](../../services/font-generator/src/font_generator/template.py),
[capture.py](../../services/font-generator/src/font_generator/capture.py),
[build_font.py](../../services/font-generator/src/font_generator/build_font.py),
[worker capture](../../apps/worker/src/capture.ts),
[workspace review](../../apps/web/src/CapturePanel.tsx) and
[renderer shaping](../../engine/renderer/src/layout.rs).

### Executed synthetic probe

Generated the v1 sheet with the repo CLI, filled it with the licensed Kalam
test helper, then submitted each variant through `capture` and, if a report
was produced, through `build --name "Synthetic Research"`. Compared polygons
rasterized per cell on the same baseline-aligned 84 × 125 grid, without
re-centering the glyph. IoU means intersection area divided by union area
against the extracted clean baseline. This exposes shifts as well as shape
changes. The clean extraction is a reference for this comparison. It does
not provide independent ground truth.

| Input                                                                      | Result                             | Observation                                                                                                                    |
| -------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Clean synthetic sheet                                                      | 76/76 clear, TTF built             | Control.                                                                                                                       |
| Blank v1 template                                                          | 0/76 clear, build exit 2           | Blank cells remained missing.                                                                                                  |
| Replace lowercase `a` with a drawn uppercase `Z`                           | 76/76 clear, TTF built             | The outline under `a` changed to the wrong shape. Cell `a` IoU was 0.294.                                                      |
| Remove marker 10                                                           | Capture exit 2, recapture required | Current policy requires four identified markers.                                                                               |
| Bend only the interior, vertical displacement up to 18 canonical px (3 mm) | 76/76 clear, TTF built             | Median IoU was 0.197. 71 of 76 cells were below 0.5. The corners stayed fixed but strokes shifted relative to their baselines. |
| Lower contrast with `round(150 + 0.40 × grayscale)`                        | 76/76 clear, TTF built             | Median IoU was 0.745. Coverage missed the mask changes.                                                                        |

For reproduction, start with `font_generator template` and the
`filled_sheet` helper in [test_capture.py](../../services/font-generator/tests/test_capture.py).
Use an inverse remap `source_y = y + 18 sin(πx/(W−1)) sin(πy/(H−1))` with
linear interpolation for the curved case. Copy the blank cell's sample
rectangle into the filled sheet before drawing `Z` at the original `a`
baseline. For the marker case, set marker 10's 60 × 60 px square to white.
These are six diagnostic cases. Their results do not estimate a user success
rate or characterize all phone photos.

## Research by stage

### Intake and quality feedback

- Retain the file-picker flow. Later, test optional camera framing feedback with
  explicit permission, a low-resolution preview stream, and analysis at a
  throttled rate. Use marker pixel size or estimated pixels per millimeter,
  page coverage, and edge sharpness to suggest a specific move. Assess blur
  near real marker edges and glare across the sheet. A global Laplacian score
  alone can be fooled by a sharp tablecloth and a blurry page. Camera
  constraints are requests, so handle unsupported resolutions and denied
  permissions. [MDN camera API documentation source](https://github.com/mdn/content/blob/main/files/en-us/web/api/mediadevices/getusermedia/index.md)
- Budget decoded pixels, copies and detection passes. Measure peak memory
  and latency on a reference CPU with a maximum-size input. Detection can
  run on a reduced image with bounded higher-resolution retries. Apply any
  resize and EXIF transform consistently when mapping corners back to the
  source. Preserve a private source per the existing lifecycle. Do not copy
  source metadata, image data, names or extracted glyphs into logs.
  [Pillow EXIF implementation](https://github.com/python-pillow/Pillow/blob/main/src/PIL/ImageOps.py)
- Give users different recovery paths for invalid input, unreadable tags,
  unreliable geometry, low quality in a region, blank cells and worker
  failure. Use structured, allowlisted codes from decoder through UI.
  Detector output and raw exception text stay inside the diagnostic boundary.
  Partial extraction should preserve good cells only when geometry is verified.

### Marker detection, page geometry and calibration

- **Near-term candidate**. Compare the existing ArUco detector with
  subpixel refinement and a bounded second pass with different adaptive
  threshold windows or scales. Examine rejected quadrilaterals with OpenCV's
  board refinement around a predicted location. Keep geometry and ID checks,
  guard against duplicate or conflicting markers, and test wrong templates
  and marker-like clutter before allowing any fallback. Widening correction
  trades recall against false identification. [OpenCV 4.12 ArUco documentation](https://github.com/opencv/opencv/blob/4.12.0/doc/tutorials/objdetect/aruco_detection/aruco_detection.markdown)
- **Interior geometry**. Detect faint known grid lines after rectification.
  Fit their intersections or line tracks with robust weighting. Evaluate
  held-out control points. Use residuals against expected locations to decide
  whether a homography is sufficient. Compare a regularized, monotonic
  piecewise-affine mesh with a smooth spline only when many reliable
  intersections exist. Check local scale, orientation and overlap. Abstain
  where data are sparse or folds prevent stable mapping. Restrict detection
  to expected neighborhoods so ink strokes cannot drive the warp.
- **Template v2 experiment**. Build compatibility into the plan. Print v1
  and candidate v2 on the same printers and hold handwriting area constant.
  Consider larger quiet zones, distributed coded anchors in margins, and
  reliable interior reference marks. OpenCV's ChArUco approach illustrates
  why refining accurately localized corners can improve geometry. AprilTag
  3 is a credible comparison for small-tag recall. Neither requires changing
  existing v1 sheets to run the initial software benchmark.
  [OpenCV ChArUco](https://github.com/opencv/opencv/blob/4.12.0/doc/tutorials/objdetect/charuco_detection/charuco_detection.markdown) · [AprilTag 3](https://github.com/AprilRobotics/apriltag)
- **Learned dewarping**. DewarpNet estimates document geometry and mapping
  with stacked networks. DocTr splits geometric unwarping and illumination
  correction. UVDoc predicts a deformation grid and provides real-photo
  and synthetic benchmarks. Compare a pinned offline candidate only if
  template-guided methods leave a substantial failure cohort. Validate against
  true cell location and stroke shape under the existing CPU budget. Preserve
  an abstention path. Check code, checkpoint and dataset rights separately.
  DocTr documents rotated examples in the DocUNet benchmark and different OCR
  subsets used by methods. UVDoc reports corrected scores after a benchmark
  subset error. Published OCR or image-similarity rankings do not establish
  handwriting capture reliability. [DewarpNet](https://github.com/cvlab-stonybrook/DewarpNet) · [DocTr](https://github.com/fh2019ustc/DocTr) · [UVDoc](https://github.com/tanguymagne/UVDoc)

### Ink segmentation, extraction and review

- **Compare three mask candidates** on the same rectified crop. Use the
  current morphology as the control. Compare Sauvola local thresholding
  and a background-normalized luminance mask with a conservative chroma
  cue for blue ink. Sauvola uses local mean and standard deviation. Window
  size, noise and faint guide lines can all affect it. Estimate background
  and ink color per sheet. Keep a grayscale path for black or gray ink.
  Mask known guide locations using alignment uncertainty and preserve any
  handwritten strokes that cross the guide. Test blue, black, graphite,
  pale print grids, low-contrast and strong-shadow cases separately.
  [Sauvola and Pietikäinen, 2000](<https://doi.org/10.1016/S0031-3203(99)00055-2>) · [scikit-image implementation and citation](https://github.com/scikit-image/scikit-image/blob/v0.25.2/skimage/filters/thresholding.py)
- **Measure topology and label confidence separately**. Per-class acceptance
  must preserve disconnected components of `i`, `j`, `!` and `:`, counters in
  letters and digits, descenders, and atypical but valid forms. Use contrast,
  mask disagreement, boundary contact and expected geometry as review
  signals. A handwriting classifier could flag likely cell mix-ups only.
  It should never silently relabel the writer's glyph and should be validated
  on writers unseen in training, with explicit tracking of erroneous flags.
- **Make review visual**. Show labeled thumbnails from the aligned crop
  and generated glyph, plus an overview overlay when alignment is suspect.
  Users can confirm a surprising shape or replace a targeted cell. Prioritize
  characters in the user's draft and keep previous ready revisions usable.
  Compare task completion and correction time against a full re-upload flow.
  Add direct per-character drawing as a recovery path if repeated photo
  correction is expensive. Keep image retrieval owner-scoped and bounded.

### Outline fidelity, typography and export

- **Vectorization**. Keep the present polygon tracer as the baseline.
  Compare contour-aware simplification and quadratic fitting with bounded
  edge error, preserving corners, winding and nested holes. Evaluate using
  mask IoU, symmetric boundary distance, connectivity and counter retention
  at native crop scale, then rasterize at typical printed font sizes. A
  Potrace run can provide a local comparison where its license permits.
  Its smoothing or speckle filtering can remove intentional pen details.
  Review licensing before shipping any dependency. [Potrace source mirror and licensing notes](https://github.com/skyrpex/potrace/blob/master/README)
- **Font metrics and text fidelity**. Audit `cmap`, `glyf`, `hmtx`, `head`,
  `hhea` and `OS/2`. Add spacing proofs for `AV`, `To`, `minimum`, uneven
  baseline samples, descenders, punctuation, and mixed digits. Compare
  default bearings with a small set of glyph-class-aware rules before
  attempting kerning. Separate missing-glyph display from literal `?`.
  Evaluate a dedicated missing-glyph outline or an explicit fallback font
  while preserving source text in PDF extraction and avoiding changes to
  cluster shaping. Verify PDF structure, text selection, line breaks,
  embedding and preview/export agreement. An offline OTS check can
  complement fontTools and renderer integration. [FontBuilder](https://github.com/fonttools/fonttools/blob/main/Lib/fontTools/fontBuilder.py) · [HarfBuzz shaping concepts](https://github.com/harfbuzz/harfbuzz/blob/main/docs/usermanual-shaping-concepts.xml) · [OpenType Sanitizer](https://github.com/khaledhosny/ots) · [OpenType specification reference](https://learn.microsoft.com/en-us/typography/opentype/spec/)
- **Natural variation**. Capture additional real variants per character
  before evaluating inferred variants. Store provenances, keep a stable
  seeded policy at valid shaping boundaries, and prefer word and sentence
  proofs over repeated alphabets. Few-shot research such as LF-Font and
  MX-Font generates missing glyphs from references. It answers a different
  question from preserving a user's exact sample. It adds licensing and
  evaluation work and can invent stylistically plausible but inaccurate
  shapes. Keep generated variants out of the core capture path.
  [Few-shot font generation benchmark](https://github.com/clovaai/fewshot-font-generation)

## Benchmark and delivery order

1. **Instrument and set a baseline**. Add a versioned synthetic manifest and
   a local runner reporting stage, safe failure code, wall time, memory,
   marker size, global and held-out interior alignment error, coverage, and
   outline metrics. Render known masks directly from licensed font geometry
   before corrupting the photo to obtain independent truth. Sweep perspective,
   curl, shadow, glare, focus, pen color, resolution, orientation and JPEG
   compression at several severities, with combinations and fixed seeds.
   Add blanks, swapped glyphs, wrong versions, missing tags and look-alike
   backgrounds. Treat generated transform families and writer/device sessions
   as groups when splitting development and holdout sets. Use the reported
   capture locally if available and consented real captures across different
   writers, phones, lighting, paper/printing and pen colors. Keep the real
   set outside Git and general-purpose logging. Identify which cases were
   actually tested and how many independent sessions they represent.
2. **Improve geometry and quality feedback**. Compare bounded detector
   retries and grid validation against PR #33 first. Report correct
   registrations, incorrect accepts and recapture rates by condition.
   Measure p50/p95 interior error in mm against independently marked
   intersections. Use the distance from a glyph to its cell boundary to
   choose a usable error threshold. Add local mesh correction only when
   registration data shows it is needed. Exercise original v1 sheets and
   test wrong-sheet rejection alongside recall improvements.
3. **Improve extraction and review**. Compare candidate masks on the same
   geometry. Report per-cell precision/recall, IoU and boundary error,
   missing strokes, retained holes and dots, and false-clear rates. Review
   confidence calibration by condition. Pilot targeted correction and compare
   first-upload success, success after correction and time to usable font.
   Validate print quality with anonymized, blinded comparisons against the
   writer's original and the previous pipeline.
4. **Improve font behavior**. Gate changes on font validation, text
   fidelity, no clipping, stable re-rendering, and PDF preview/export parity.
   Test missing characters prominently, including a missing question mark,
   accents, literal question marks and punctuation. Review sample words and
   longer notes in print. Keep optional ML and template redesign behind the
   results of the first three steps.

Proposed release criteria should be set after the baseline run. As initial
safety checks, require no accepted wrong sheets in the held-out negative
suite, no regression in clean captures, and no silent changes to document
characters. Report counts and uncertainty alongside rates. Synthetic tests
measure repeatable robustness and regressions. Real, consented trials and
human print comparisons are needed to assess usability and resemblance.

Source review used upstream documentation, author repositories and available
benchmark notes. Publisher and arXiv links were blocked in this environment,
so this report does not claim a full-text review of every cited paper. No
external model, public dataset or original user photo was run in the probe.
