# Historical Inkwell prototype record

This is a reconstruction of observed work in the ChatGPT prototype session on 17 November 2026. It is not a source-code import or a claim that these capabilities exist in this repository.

## Experience

A cream/ivory writing workspace with a dark green Inkwell identity: navigation for Studio, My handwriting and Recent exports; note editor; central paginated preview; handwriting and paper inspectors. The note title supplied the PDF filename. Drafts, saved styles and the last eight export snapshots used IndexedDB.

Starter styles:

- Sunday notes: Caveat.
- Everyday ink: Kalam.
- The journal: Patrick Hand.

The experiment used Latin WOFF files from the corresponding @fontsource packages, copied font licenses, registered those same fonts in the browser, and embedded them through @pdf-lib/fontkit/pdf-lib. These assets are not included here; obtain legally usable font files and retain licenses during M1.

## Custom handwriting mechanism

The 76-character set was:
abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?;:'"-()&@/

Two variants per character were permitted. Users could draw into a 600 × 400 canvas with baseline y=300 and em normalization 240, or upload the completed Inkwell grid. Extraction thresholded dark ink, cropped a glyph bounding box and stored transparent PNG plus width, height and descent ratios. Missing glyphs used the chosen base font.

The template experiment was 2000 × 1910 pixels: 100-pixel header, ten 200 × 220 cells per row, eight rows, 50-pixel footer. Each cell had a label near y=30, writing baseline y=175, and extracted interior x=14, y=44, width=172, height=160. Ratios were normalized against 140 pixels. It rejected images below 600 × 500 or visibly incompatible aspect ratio. No perspective correction was implemented.

The filled sample was generated from the licensed demo typeface for testing. It was not a real user's handwriting, a learned model, or evidence of matching quality.

## Renderer mechanism

POST /api/render computed a canonical page/glyph layout; the canvas preview drew those marks. POST /api/pdf used the same layout. Plain/ruled/dotted paper, ivory/white tone, A4/Letter, margin guide and page numbers were available.

Seeded variation changed size, baseline, tilt, opacity and alternate selection. The historical defaults and ranges are documented in the UX contract and fixture JSON. Export embedded demo font subsets and custom PNG glyphs. Custom PNGs were recolored in the browser before submission.

Prototype limits: 40,000 characters, up to 80 pages, two glyph variants, roughly 6 MB aggregate sample data. These are starting measurements, not production safety guarantees. Body size checks depended partly on Content-Length and need replacement by enforced streaming limits.

## Historical validation ledger

| Check                                  | Observed result                                                                                                                                             | Limit                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Browser initial sample                 | Three pages previewed                                                                                                                                       | Local development only                                             |
| Filled template extraction             | 76/76 characters extracted                                                                                                                                  | Synthetic, aligned template                                        |
| Style save/select/reuse                | Succeeded in browser                                                                                                                                        | IndexedDB only                                                     |
| Ink setting and PDF download           | Green-ink custom-style PDF downloaded                                                                                                                       | Other settings not fully checked                                   |
| PDF metadata/size                      | Three A4 pages; PDF 1.7; 190,158 bytes                                                                                                                      | pdfinfo is not a complete validity/security check                  |
| PDF image review                       | First page rasterized at 1000 px and inspected                                                                                                              | No approved golden/print review; custom strokes need closer review |
| TypeScript                             | npx tsc --noEmit exited 0 after typing fixes                                                                                                                | Historical, pruned inputs                                          |
| Temporary engine assertions            | Passed for three demo fonts, metadata/page counts, determinism, zero variation, bounds, long words, warnings, Letter/dotted output, page breaks, validation | Not current repository tests; no preserved source revision         |
| Text-file upload                       | Attempt interrupted                                                                                                                                         | Not verified                                                       |
| Production build/deployment            | Not completed                                                                                                                                               | No live URL or saved Site version                                  |
| Mobile/a11y/security/storage isolation | Not executed                                                                                                                                                | Required later                                                     |

Historical test invocation bundled tests/document.test.ts using esbuild, then ran node .sites-runtime/document.test.mjs. It was a one-off test harness. Do not add a fake package test script that reports these results without implementing and executing the new suite.

## Current recoverability

Automated workspace cleanup removed the standalone source before it had been pushed or packaged. A search found no corresponding saved Inkwell/Handwriting source artifact. One temporary PDF-page PNG survived, but it is not an approved visual baseline. The GitHub repository remains the durable source of truth.

The private Site record appgprj_6afc8cd501fc8191b3a6ee871b3a992f was checked during handoff: owner-private access, version count 0, null live and preview URLs. No new Site, deployment or access change was made for this handoff. Never store Site credentials, bypass tokens or signed asset URLs in this repository.
