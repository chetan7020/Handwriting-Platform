# UX and style contract

Status: implementation specification. Prototype observations inform defaults; production behavior still requires tests. Units are PDF points (72 pt/in) unless explicitly stated.

## Core workspace

1. Editor: document title, plain-text input, UTF-8 .txt upload, word/character count, load sample. Preserve a documented whitespace policy and provide visible input errors. Markdown may be treated as plain text in a later extension; DOCX/PDF import is not MVP.
2. Handwriting: licensed starter profiles, personal profiles with coverage and extraction warnings, create/edit/reuse, correction path, backup export/import after format validation.
3. Preview: page count, previous/next/index navigation, fit/zoom, updating/error state. Prevent a stale preview from being mistaken for the current export; cancel/ignore superseded requests.
4. Export: download all pages in one PDF; filename from sanitized title; progress/errors/retry. Preserve a reproducible render seed.
5. Access/storage: private workspace. Be explicit whether data is local-only or server-persisted; no promise of cross-device recovery without implemented persistence.

## Settings

| Key           | Default | Prototype range / accepted values | Unit / behavior                                                              |
| ------------- | ------- | --------------------------------- | ---------------------------------------------------------------------------- |
| fontSize      | 20      | 12–30                             | pt; physical size, not CSS px                                                |
| lineHeight    | 1.75    | 1.25–2.3                          | multiplier; baseline step = fontSize × multiplier                            |
| letterSpacing | 0       | -0.4–2                            | pt; shaping-aware tracking with collision checks                             |
| wordSpacing   | 1       | 0–6                               | additional pt                                                                |
| margin        | 60      | 36–90                             | pt on each side; final schema may expose four sides                          |
| variation     | 0.35    | 0–1                               | bounded strength; zero disables stochastic changes                           |
| slant         | 0       | -12–12                            | degrees; prototype used rotation; distinguish rotation from real glyph slant |
| seed          | 42      | nonnegative bounded integer       | deterministic PRNG input                                                     |
| ink           | #243c61 | validated 6-digit hex             | include #282c2f, #17574f, #853c43 presets                                    |
| paper         | #fffdf7 | #fffdf7 or #ffffff                | ivory/white                                                                  |
| pattern       | ruled   | plain / ruled; dotted extension   | background lines must not obscure ink                                        |
| pageSize      | A4      | A4; Letter extension              | A4 595.276 × 841.89 pt; Letter 612 × 792 pt                                  |
| pageNumbers   | true    | boolean                           | outside printable content region                                             |
| marginLine    | false   | boolean                           | optional left guide                                                          |

Schema version 1 lives in fixtures/demo/default-style.v1.json. Canonicalize defaults, color casing, text line endings, feature flags and font/profile versions before hashing. Cache identity includes renderer version and exact font hash. Never use PDF bytes as the sole determinism check.

## Natural variation

Preserve shaping and clusters. Choose appropriate alternates at a documented deterministic stage and maintain valid advance/kerning relationships. Apply bounded variation to placement, size, baseline, rotation and ink density only when it does not clip, collide or damage legibility. Random per-character substitution inside ligatures or combining clusters is unacceptable.

The experimental ranges were ±5% size, ±1.4 pt baseline, ±2° rotation, ±0.3 pt x displacement and up to 13% opacity reduction at maximum strength, all multiplied by variation. Treat these as tunable experimental parameters. Prove geometric limits with the actual glyph outlines. Constrain typographic options that a selected font cannot support; show effective features rather than decorative switches.

## Capture and profile UX

- Start with a printable A4 template plus marker/version detection. Include lowercase, uppercase, digits and common punctuation; show exact supported set.
- Permit multiple samples/alternates. Capture coverage is distinct from extraction confidence and overall matching quality.
- Show original cell, extracted mask/outline, baseline and advance controls, missing/low-confidence warnings, and correction/re-upload.
- Keep a profile in draft/processing/needs-correction/ready/failed states.
- Publish a reusable, validated TTF/OTF-backed profile only after font construction, cmap/metrics checks and renderer smoke tests pass.
- A raster glyph fallback may exist as an explicitly labeled prototype mode. It does not satisfy FONT-004.
- No freeform OCR, automatic copying of arbitrary pages, cursive reconstruction or perfect handwriting promise.

## Layout and accessibility

Document newline, blank-line, tab, leading-space and long-word rules. Preserve text order and report unsupported codepoints without silent dropping. Support explicit page breaks through a defined document block, not an undocumented control character.

Use readable control text, sufficient contrast, keyboard operation, focus-managed dialogs, labeled sliders/file inputs, status announcements and touch-friendly capture. Test a narrow mobile screen and a desktop viewport. Preview/PDF agreement requires an identical canonical layout and the same outlines/metrics; production previews should be rasterized from the final renderer output to avoid browser-font divergence.
