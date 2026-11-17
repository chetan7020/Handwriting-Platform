# M5 contract — web workspace and complete flow

Prerequisites: API/jobs/private asset access and renderer-derived previews. Read UX contract and fixtures. Trace DEMO-001, DOC-001/002, FONT-002/003/004, STYLE-001/002 and RENDER-001/004.

## Scope

React/TypeScript workspace: demo mode, editor/text upload, profile creation/correction/reuse, controls, page previews, progress/error states and multi-page PDF download. Make desktop and mobile usable.

## Acceptance

- M5-AC-01: A first-time visitor uses synthetic demo text and a licensed ready profile without supplying handwriting.
- M5-AC-02: Text entry and UTF-8 .txt upload preserve the documented content policy; size/encoding errors do not destroy the draft.
- M5-AC-03: Template download -> sample upload -> extraction review/correction -> font/profile ready -> select/reuse works against the actual pipeline. Distinguish processing, correction and failure.
- M5-AC-04: Supported controls apply validated settings. Show which font features are available and how missing glyphs fall back.
- M5-AC-05: Preview navigation/zoom works for multiple pages; superseded requests cannot replace newer results; current export matches the visible document revision.
- M5-AC-06: Export downloads a parsed, structurally checked, multi-page PDF. Test failure/retry and safe filename.
- M5-AC-07: Keyboard/focus behavior, dialog accessibility, statuses, contrast and touch capture pass relevant tests at mobile and desktop sizes.
- M5-AC-08: Playwright runs both demo path and synthetic capture-to-font path; verify persistence/reload behavior and documented storage limits. Real handwriting quality requires separate human review.

Record actual test results, downloaded PDF diagnostics and visual review status. An attractive mock-up or browser-only fake download does not complete M5. Backup import/export and recent history are optional enhancements after the core path. Next: M6.
