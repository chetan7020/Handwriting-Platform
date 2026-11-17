# ADR 0001: Quality-first rendering and the prototype boundary

Status: existing production direction retained; PDF backend decision pending M1 evidence.

## Context

The owner prefers Node.js for the backend, delegates engineering and prioritizes professional print output. The repository plan separates Node API/job orchestration from native font processing/rendering. The independent Inkwell experiment demonstrated interactions quickly using pdf-lib/fontkit and PNG glyphs, but did not implement font generation or a shaping-preserving renderer.

## Decision

Keep Node.js/TypeScript API and worker, the planned Python font-generation pipeline and the Rust renderer spike. Do not interpret the historical Node-compatible Workers demo as approval to replace the production architecture or as a plain Node server deployment.

M1 must evaluate a small shaping/rendering path with a legally usable TTF. Establish glyph/cluster advances, vector output, font embedding, text extraction behavior, page layout, reproducibility and practical Windows/WSL/Linux setup before selecting the PDF backend. Rustybuzz and relevant PDF/Cairo integrations are candidates already identified in planning, not validated dependencies.

## Evidence to collect

Use one synthetic three-page fixture, punctuation/ligatures supported by the chosen font, long words and boundary layouts. Record pinned versions, font hash/license, layout diagnostics, structural-check output, raster pages, text-extraction results, runtime/build constraints and observed performance. Missing-glyph behavior must be explicit.

## Consequences

The browser experiment can inform UI and settings. Its independent character drawing, raster normalization and IndexedDB persistence do not establish production correctness, tenant security, font quality or deployment readiness. If the chosen rendering stack blocks quality or feasibility, write a measured alternative and seek approval for a major architecture change; do not silently switch or manufacture benchmark results.

Fonts and realistic output must not rely on external paid AI APIs. Keep pipeline processes isolated and bounded. Minimize deployment components initially; there is no requirement to add microservices, Kubernetes or Kafka.
