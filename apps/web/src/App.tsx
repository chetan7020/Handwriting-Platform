import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import note from "../../../fixtures/demo/sample-note.txt?raw";
import {
  json,
  payload,
  request,
  saveFile,
  verifiedPdf,
  type Profile,
} from "./api";
import { CapturePanel } from "./CapturePanel";
import "./style.css";

const pageMarker = "\n--- page break ---\n";
const demo =
  note.trim() +
  pageMarker +
  "A note for tomorrow\n\nLeave a little space for an unexpected idea.\nWrite down one thing worth remembering.";
const initialTitle = "The art of noticing";
const maxText = 100_000;
const emptyDraft = { title: initialTitle, text: demo };

type Draft = typeof emptyDraft;
type RenderJob = {
  id: string;
  state: string;
  pageCount?: number;
  missingGlyphs?: string[];
  pdfSha256?: string;
  error?: string;
};

const renderFailureMessages = new Map([
  [
    "invalid_font",
    "The saved handwriting font could not be verified. Try another profile or Kalam.",
  ],
  [
    "capture_runtime_unavailable",
    "The captured-font renderer is unavailable. Restart the local workspace or try Kalam.",
  ],
  [
    "invalid_render_input",
    "The renderer rejected this note, font, or page setup. Try Kalam to check whether the handwriting profile is involved.",
  ],
  [
    "invalid_document",
    "The saved note could not be loaded. Generate the preview again.",
  ],
  [
    "resource_limit",
    "The render exceeded a processing limit. Try a shorter note.",
  ],
  ["invalid_artifact", "The preview could not be verified. Generate it again."],
  ["render_failed", "The render did not complete. Try again."],
  [
    "worker_failed",
    "The render worker stopped before finishing. Restart the local workspace and try again.",
  ],
]);

function renderFailure(job: RenderJob, id: string) {
  if (job.state === "cancelled") return "The render was cancelled.";
  const message = job.error && renderFailureMessages.get(job.error);
  const reference = /^[a-z0-9-]{1,64}$/i.test(id)
    ? ` Render reference: ${id}.`
    : "";
  if (message) return `${message} Error: ${job.error}.${reference}`;
  return `The render did not complete. Adjust the note or try again.${reference}`;
}

function restoreDraft() {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem("handwriting-draft") ?? "null",
    ) as Draft | null;
    if (
      saved &&
      typeof saved.title === "string" &&
      typeof saved.text === "string" &&
      saved.text.length <= maxText
    )
      return saved;
  } catch {
    // Session storage is optional.
  }
  return emptyDraft;
}

function blocks(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split(pageMarker)
    .flatMap((part, index) => [
      ...(index ? [{ type: "page-break" }] : []),
      { type: "paragraph", text: part },
    ]);
}

function PageImage({
  token,
  id,
  page,
}: {
  token: string;
  id: string;
  page: number;
}) {
  const [url, setUrl] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    const work = new AbortController();
    let current = "";
    setUrl("");
    setError(false);
    void request(token, `/jobs/${id}/preview/${page}`, { signal: work.signal })
      .then((response) => response.blob())
      .then((blob) => {
        if (work.signal.aborted) return;
        current = URL.createObjectURL(blob);
        setUrl(current);
      })
      .catch(() => {
        if (!work.signal.aborted) setError(true);
      });
    return () => {
      work.abort();
      if (current) URL.revokeObjectURL(current);
    };
  }, [token, id, page, retryCount]);

  if (error) {
    return (
      <div className="preview-error">
        <p role="alert">Page preview unavailable.</p>
        <button
          type="button"
          className="quiet"
          onClick={() => setRetryCount((count) => count + 1)}
        >
          Retry page preview
        </button>
      </div>
    );
  }
  return url ? (
    <img src={url} alt={`Rendered page ${page}`} />
  ) : (
    <p role="status">Loading page…</p>
  );
}

export function App() {
  const [draft, setDraft] = useState(restoreDraft);
  const [remember, setRemember] = useState(() => {
    try {
      return sessionStorage.getItem("handwriting-draft") !== null;
    } catch {
      return false;
    }
  });
  const [entry, setEntry] = useState("");
  const [token, setToken] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const authentication = useRef<AbortController | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const cacheProfile = useCallback(
    (profile: Profile) =>
      setProfiles((items) =>
        items.some((item) => item.id === profile.id)
          ? items.map((item) => (item.id === profile.id ? profile : item))
          : [profile, ...items],
      ),
    [],
  );
  const [profileId, setProfileId] = useState("");
  const [ink, setInk] = useState("#182536");
  const [ruling, setRuling] = useState("ruled");
  const [fontSize, setFontSize] = useState(16);
  const [margin, setMargin] = useState(20);
  const [spacing, setSpacing] = useState(1.5);
  const [variation, setVariation] = useState(0.35);
  const [paperColor, setPaperColor] = useState("#ffffff");
  const [marginLine, setMarginLine] = useState(false);
  const [pageNumbers, setPageNumbers] = useState(false);
  const [seed, setSeed] = useState(42);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<{
    id: string;
    pages: number;
    missingGlyphs: string[];
    pdfSha256?: string;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const current = useRef<AbortController | null>(null);
  const activeJob = useRef<string | null>(null);
  const retry = useRef<{ key: string; documentId?: string } | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (nextCaret.current === null || !editor.current) return;
    editor.current.focus();
    editor.current.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  }, [draft.text]);
  const draftIntent = useRef(0);
  const canRender = token && draft.title.trim() && draft.text.trim();
  const wordCount = draft.text.trim().split(/\s+/).filter(Boolean).length;

  useEffect(() => {
    try {
      if (remember)
        sessionStorage.setItem("handwriting-draft", JSON.stringify(draft));
      else sessionStorage.removeItem("handwriting-draft");
    } catch {
      // The editor stays usable when storage is disabled.
    }
  }, [draft, remember]);

  useEffect(
    () => () => {
      current.current?.abort();
      authentication.current?.abort();
      draftIntent.current++;
    },
    [],
  );

  async function unlock(event: FormEvent) {
    event.preventDefault();
    if (authentication.current || !entry.trim()) return;
    const candidate = entry.trim();
    const work = new AbortController();
    authentication.current = work;
    setUnlocking(true);
    setError("");
    try {
      const profiles = await json<Profile[]>(candidate, "/profiles", {
        signal: work.signal,
      });
      if (work.signal.aborted) return;
      setProfiles(profiles);
      setToken(candidate);
      setEntry("");
    } catch (reason) {
      if (!work.signal.aborted) setError((reason as Error).message);
    } finally {
      if (authentication.current === work) {
        authentication.current = null;
        if (!work.signal.aborted) setUnlocking(false);
      }
    }
  }

  function resetRender() {
    current.current?.abort();
    current.current = null;
    if (activeJob.current && token) {
      void request(token, `/jobs/${activeJob.current}`, {
        method: "DELETE",
      }).catch(() => {});
      activeJob.current = null;
    }
    retry.current = null;
    clearPreview();
  }

  function clearPreview() {
    latest.current = null;
    setResult(null);
    setPage(1);
    setStatus("");
    setError("");
  }

  function edit(next: Draft) {
    draftIntent.current++;
    resetRender();
    setDraft(next);
  }

  async function importText(file: File | undefined) {
    if (!file) return;
    const intent = ++draftIntent.current;
    try {
      if (!/\.txt$/i.test(file.name) || file.size > 400_000)
        throw new Error("Choose a UTF-8 .txt file under 400 KB.");
      const text = new TextDecoder("utf-8", { fatal: true })
        .decode(await file.arrayBuffer())
        .replace(/\r\n?/g, "\n");
      if (text.length > maxText || text.includes("\0"))
        throw new Error(
          "The text exceeds the document limit or contains an invalid character.",
        );
      if (intent === draftIntent.current) {
        edit({ title: file.name.replace(/\.txt$/i, "").slice(0, 120), text });
      }
    } catch (reason) {
      if (intent !== draftIntent.current) return;
      setError(
        reason instanceof TypeError
          ? "This file is not valid UTF-8. Your draft is unchanged."
          : (reason as Error).message,
      );
    }
  }

  async function generate(event: FormEvent) {
    event.preventDefault();
    if (!canRender || current.current) return;
    clearPreview();
    const work = new AbortController();
    current.current = work;
    setStatus("Submitting render…");
    try {
      const attempt = retry.current ?? { key: crypto.randomUUID() };
      retry.current = attempt;
      if (!attempt.documentId) {
        const doc = await json<{ id: string }>(token, "/documents", {
          ...payload({
            title: draft.title,
            document: { version: 1, blocks: blocks(draft.text) },
          }),
          signal: work.signal,
        });
        if (work.signal.aborted) return;
        attempt.documentId = doc.id;
      }
      const started = await json<RenderJob>(token, "/render-jobs", {
        ...payload(
          {
            documentId: attempt.documentId,
            ...(profileId && { profileId }),
            style: {
              version: 1,
              ruling,
              inkColor: ink,
              fontSizePt: fontSize,
              marginMm: margin,
              lineHeight: spacing,
              variation,
              paperColor,
              marginLine,
              pageNumbers,
              seed,
            },
          },
          { "idempotency-key": attempt.key },
        ),
        signal: work.signal,
      });
      if (work.signal.aborted) return;
      activeJob.current = started.id;
      for (let attempt = 0; attempt < 240; attempt++) {
        const job = await json<RenderJob>(token, `/jobs/${started.id}`, {
          signal: work.signal,
        });
        if (work.signal.aborted) return;
        if (job.state === "succeeded" && job.pageCount) {
          activeJob.current = null;
          retry.current = null;
          setResult({
            id: job.id,
            pages: job.pageCount,
            pdfSha256: job.pdfSha256,
            missingGlyphs: job.missingGlyphs ?? [],
          });
          setStatus(
            `${job.pageCount} ${job.pageCount === 1 ? "page" : "pages"} ready`,
          );
          return;
        }
        if (job.state === "failed" || job.state === "cancelled") {
          activeJob.current = null;
          retry.current = null;
          throw new Error(renderFailure(job, started.id));
        }
        setStatus(
          job.state === "queued"
            ? "Waiting for the renderer…"
            : "Rendering pages…",
        );
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
      throw new Error("The render timed out. Try again.");
    } catch (reason) {
      if (!work.signal.aborted) {
        setStatus("");
        setError((reason as Error).message);
      }
    } finally {
      if (current.current === work) current.current = null;
    }
  }

  async function download() {
    if (!result) return;
    const snapshot = result.id;
    const revision = draft;
    try {
      const pdf = await request(token, `/jobs/${snapshot}/pdf`).then(
        (response) => verifiedPdf(response, result.pdfSha256),
      );
      if (latest.current?.id !== snapshot) return;
      const name = revision.title
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 80);
      saveFile(pdf, (name || "handwriting") + ".pdf");
    } catch (reason) {
      if (latest.current?.id === snapshot) setError((reason as Error).message);
    }
  }
  const latest = useRef(result);
  latest.current = result;
  const busy = status !== "" && !result;

  return (
    <>
      <nav className="skip-links" aria-label="Skip links">
        <a
          href="#notebook"
          onClick={() => document.getElementById("notebook")?.focus()}
        >
          Skip to notebook
        </a>
        <a
          href="#print-preview"
          onClick={() => document.getElementById("print-preview")?.focus()}
        >
          Skip to print preview
        </a>
      </nav>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            h
          </span>
          <div>
            <span className="brand-name">Handwriting</span>
            <span className="brand-sub">PRIVATE WORKSPACE</span>
          </div>
        </div>
        {token ? (
          <button
            className="quiet"
            onClick={() => {
              setToken("");
              setProfiles([]);
              setProfileId("");
              setRemember(false);
              edit(emptyDraft);
            }}
          >
            Lock workspace
          </button>
        ) : (
          <form className="access" onSubmit={(event) => void unlock(event)}>
            <label htmlFor="token">Local access token</label>
            <input
              id="token"
              type="password"
              autoComplete="off"
              disabled={unlocking}
              value={entry}
              onChange={(event) => setEntry(event.target.value)}
              required
            />
            <button className="quiet" type="submit" disabled={unlocking}>
              {unlocking ? "Checking access…" : "Unlock workspace"}
            </button>
          </form>
        )}
      </header>
      <main className="studio">
        <div className="masthead">
          <div>
            <h1>
              Write it by hand<span>.</span>
            </h1>
            <p>Turn a note into printable handwriting.</p>
          </div>
          <button className="quiet" onClick={() => edit(emptyDraft)}>
            Load demo
          </button>
        </div>
        <div className="workspace">
          <section
            id="notebook"
            className="panel editor-panel"
            aria-labelledby="notebook-heading"
            tabIndex={-1}
          >
            <form onSubmit={generate}>
              <div className="panel-heading">
                <h2 id="notebook-heading">Notebook</h2>
                <label className="file-button">
                  Import UTF-8 text
                  <input
                    type="file"
                    accept=".txt,text/plain"
                    onChange={(event) => {
                      void importText(event.currentTarget.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>
              <label className="field title-field">
                Note title
                <input
                  maxLength={120}
                  value={draft.title}
                  onChange={(event) =>
                    edit({ ...draft, title: event.target.value })
                  }
                />
              </label>
              <label className="field text-field">
                Note text
                <textarea
                  ref={editor}
                  maxLength={maxText}
                  value={draft.text}
                  onChange={(event) =>
                    edit({ ...draft, text: event.target.value })
                  }
                />
              </label>
              <div className="editor-tools">
                <span>{wordCount.toLocaleString()} words</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    const at =
                      editor.current?.selectionStart ?? draft.text.length;
                    if (draft.text.length + pageMarker.length <= maxText) {
                      nextCaret.current = at + pageMarker.length;
                      edit({
                        ...draft,
                        text:
                          draft.text.slice(0, at) +
                          pageMarker +
                          draft.text.slice(at),
                      });
                    }
                  }}
                >
                  Insert page break
                </button>
              </div>
              <div className="controls">
                <label className="field">
                  Handwriting
                  <select
                    value={profileId}
                    onChange={(event) => {
                      resetRender();
                      setProfileId(event.target.value);
                    }}
                  >
                    <option value="">Kalam · licensed demo</option>
                    {profiles
                      .filter((profile) => profile.state === "ready")
                      .map((profile) => (
                        <option value={profile.id} key={profile.id}>
                          {profile.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="field">
                  Paper
                  <select
                    value={ruling}
                    onChange={(event) => {
                      resetRender();
                      setRuling(event.target.value);
                    }}
                  >
                    <option value="ruled">Ruled A4</option>
                    <option value="plain">Plain A4</option>
                  </select>
                </label>
                <label className="field">
                  Ink
                  <select
                    value={ink}
                    onChange={(event) => {
                      resetRender();
                      setInk(event.target.value);
                    }}
                  >
                    <option value="#182536">Midnight</option>
                    <option value="#17574f">Pine green</option>
                    <option value="#243c61">Blue ink</option>
                    <option value="#853c43">Burgundy</option>
                  </select>
                </label>
                <label className="field">
                  Size (pt)
                  <input
                    type="number"
                    min={6}
                    max={72}
                    value={fontSize}
                    onChange={(event) => {
                      resetRender();
                      setFontSize(Number(event.target.value));
                    }}
                  />
                </label>
                <label className="field">
                  Margin (mm)
                  <input
                    type="number"
                    min={5}
                    max={50}
                    value={margin}
                    onChange={(event) => {
                      resetRender();
                      setMargin(Number(event.target.value));
                    }}
                  />
                </label>
                <label className="field">
                  Line spacing
                  <input
                    type="number"
                    min={1}
                    max={3}
                    step={0.05}
                    value={spacing}
                    onChange={(event) => {
                      resetRender();
                      setSpacing(Number(event.target.value));
                    }}
                  />
                </label>
                <label className="field">
                  Paper color
                  <select
                    value={paperColor}
                    onChange={(event) => {
                      resetRender();
                      setPaperColor(event.target.value);
                    }}
                  >
                    <option value="#ffffff">White</option>
                    <option value="#fffdf7">Ivory</option>
                  </select>
                </label>
                <label className="field">
                  Variation seed
                  <input
                    type="number"
                    min={0}
                    max={4294967295}
                    step={1}
                    value={seed}
                    onChange={(event) => {
                      resetRender();
                      setSeed(Number(event.target.value));
                    }}
                  />
                </label>
                <div className="field paper-marks">
                  <label>
                    <input
                      type="checkbox"
                      checked={marginLine}
                      onChange={(event) => {
                        resetRender();
                        setMarginLine(event.target.checked);
                      }}
                    />{" "}
                    Margin guide
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={pageNumbers}
                      onChange={(event) => {
                        resetRender();
                        setPageNumbers(event.target.checked);
                      }}
                    />{" "}
                    Page numbers
                  </label>
                </div>
                <label className="field variation">
                  Natural variation{" "}
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={variation}
                    onChange={(event) => {
                      resetRender();
                      setVariation(Number(event.target.value));
                    }}
                  />
                </label>
              </div>
              <label className="remember">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />{" "}
                Keep draft in this tab after reload
              </label>
              <div className="render-action">
                <button
                  type="submit"
                  className="primary"
                  disabled={!canRender || busy}
                >
                  Generate preview
                </button>
                {busy && (
                  <button className="quiet" type="button" onClick={resetRender}>
                    Cancel render
                  </button>
                )}
              </div>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
            </form>
          </section>
          <section
            id="print-preview"
            tabIndex={-1}
            className="panel preview-panel"
            aria-labelledby="paper-preview"
          >
            <div className="panel-heading">
              <div>
                <h2 id="paper-preview">Print preview</h2>
                <p role="status">{status || "A4 · 210 × 297 mm"}</p>
              </div>
              <button
                className="quiet"
                onClick={() => void download()}
                disabled={!result}
              >
                Download PDF
              </button>
            </div>
            <div className="preview-tools">
              <button
                className="icon-button"
                aria-label="Previous page"
                disabled={!result || page <= 1}
                onClick={() => setPage(page - 1)}
              >
                ‹
              </button>
              {result ? (
                <label className="page-select">
                  <span>Page</span>
                  <select
                    aria-label="Preview page"
                    value={page}
                    onChange={(event) => setPage(Number(event.target.value))}
                  >
                    {Array.from(
                      { length: result.pages },
                      (_, index) => index + 1,
                    ).map((number) => (
                      <option key={number} value={number}>
                        {number}
                      </option>
                    ))}
                  </select>
                  <span>of {result.pages}</span>
                </label>
              ) : (
                <span>— / —</span>
              )}
              <button
                className="icon-button"
                aria-label="Next page"
                disabled={!result || page >= result.pages}
                onClick={() => setPage(page + 1)}
              >
                ›
              </button>
              <label>
                Zoom{" "}
                <select
                  value={zoom}
                  onChange={(event) => setZoom(Number(event.target.value))}
                >
                  <option value={75}>75%</option>
                  <option value={100}>Fit</option>
                  <option value={125}>125%</option>
                </select>
              </label>
            </div>
            {result && result.missingGlyphs.length > 0 && (
              <p className="fallback" role="status">
                Replaced{" "}
                {result.missingGlyphs
                  .slice(0, 12)
                  .map((character) => JSON.stringify(character))
                  .join(", ")}
                {result.missingGlyphs.length > 12
                  ? " and other unsupported characters"
                  : ""}{" "}
                with ?.
              </p>
            )}
            <div className="paper-stage">
              <div
                className={`paper ${result ? "" : "paper-empty"}`}
                style={{ width: `${zoom}%` }}
              >
                {result ? (
                  <PageImage
                    key={result.id + ":" + page}
                    token={token}
                    id={result.id}
                    page={page}
                  />
                ) : (
                  <p>
                    {token
                      ? "Generate a preview to see your rendered pages."
                      : "Unlock to preview and export your note."}
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
        {token && (
          <CapturePanel
            token={token}
            profiles={profiles}
            onProfile={cacheProfile}
            onUse={(profile) => {
              resetRender();
              setProfileId(profile.id);
              editor.current?.focus();
            }}
          />
        )}
      </main>
    </>
  );
}
