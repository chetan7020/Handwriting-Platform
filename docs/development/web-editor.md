# Local writing workspace

Start the local M4 API and worker, then run `npm run dev:web` from the
repository root. The Vite server proxies relative `/v1` requests to loopback
port 3000 by default. Set `HANDWRITING_WEB_API` for a different local API port.
The production build uses the same relative API routes.

The workspace starts with synthetic demo text and Kalam. Enter the local
API access token to render. The token stays in memory and is forgotten on
reload or lock. Opt in to keeping the title and text in this tab's session
storage. Locking clears that stored note. The browser intentionally keeps no
persistent token and does not retain a PDF across reloads.

Use the UTF-8 import control to load a .txt file. A failed decode or size
check preserves the current draft. Insert a page break to add a visible
marker line, which becomes an explicit page-break block at submission.
Generate a preview to submit the exact document and style. Each edit
invalidates the previous export and aborts its polling. Preview navigation
and downloads use the same successful job.

`npx --no-install vitest run --project web` demonstrated two expected failures
against the old scaffold. Both pass with the editor, including invalid text
import, two-page navigation, and stale-preview invalidation. The workspace
version and test dependencies share one React runtime. The web build passed.

## Release follow-up

Unlock now waits for the owner-scoped profile request to succeed. An invalid
token leaves rendering locked. Paper controls expose the renderer's white or
ivory background, margin guide, page numbers and variation seed. A draft edit
or a later import invalidates any pending file read, so the earlier result
cannot replace the current note.

An interrupted render request can be retried using the original document
revision and idempotency key for that unchanged draft. A terminal render or
an edited draft starts a new request. The browser verifies the downloaded
PDF's signature and SHA-256 against the selected successful render before
saving it. This verification uses a trusted browser origin, such as loopback
or HTTPS.

Focused tests first reproduced incorrect unlock, missing print controls,
out-of-order file imports, duplicate retry requests and missing checksum
verification. All passed after implementation.

## Navigation and recovery follow-up

A failed page image can be retried against the current job without submitting
another render. The preview selector can jump straight to any page. Narrow
viewports use 44 px preview controls and allow the toolbar to wrap.

The first keyboard links move focus to the notebook or preview. Inserting a
page break returns focus to the editor with the caret after the marker.
Selecting a queued or running profile resumes status updates after unlock
or reload. This watches the existing capture job.

The added component tests first failed on the missing retry, focus, resume,
or navigation behavior and then passed after implementation. The browser smoke
drives the keyboard shortcut, direct page selection and mobile target sizing in
addition to the existing end-to-end workflow.
