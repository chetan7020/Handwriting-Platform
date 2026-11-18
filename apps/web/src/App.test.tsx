import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it("loads synthetic text and leaves the draft intact when a text file is invalid", async () => {
  render(<App />);
  const text = screen.getByLabelText("Note text") as HTMLTextAreaElement;
  expect(text.value).toContain("The art of noticing");
  fireEvent.change(text, { target: { value: "Keep my draft" } });
  const file = {
    name: "invalid.txt",
    size: 2,
    arrayBuffer: async () => Uint8Array.of(0xc0, 0xaf).buffer,
  };
  fireEvent.change(screen.getByLabelText("Import UTF-8 text"), {
    target: { files: [file] },
  });
  expect((await screen.findByRole("alert")).textContent).toContain("UTF-8");
  expect(text.value).toBe("Keep my draft");
});

it("opens the latest preview and invalidates it when the document changes", async () => {
  const fetcher = vi.fn(async (path: string) => {
    if (path === "/v1/profiles") return Response.json([]);
    if (path === "/v1/documents") return Response.json({ id: "doc" });
    if (path === "/v1/render-jobs") return Response.json({ id: "job" });
    if (path === "/v1/jobs/job")
      return Response.json({ id: "job", state: "succeeded", pageCount: 2 });
    if (path.startsWith("/v1/jobs/job/preview/"))
      return new Response(new Blob(["image"]));
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:preview",
    revokeObjectURL: vi.fn(),
  });
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "test-token".repeat(5) },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("button", { name: "Lock workspace" });
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  expect(
    await screen.findByRole("img", { name: "Rendered page 1" }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(
    await screen.findByRole("img", { name: "Rendered page 2" }),
  ).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Note text"), {
    target: { value: "A new revision" },
  });
  await waitFor(() => expect(screen.queryByRole("img")).toBeNull());
  expect(
    (screen.getByRole("button", { name: "Download PDF" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

it("offers an authenticated capture template and labelled capture inputs", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json([])),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "test-token".repeat(5) },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  expect(
    await screen.findByRole("button", { name: "Download A4 template" }),
  ).toBeTruthy();
  expect(screen.getByLabelText("Profile name")).toBeTruthy();
  expect(screen.getByLabelText("Capture image", { exact: true })).toBeTruthy();
});

it("keeps the workspace locked when the server rejects a token", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ code: "unauthorized" }, { status: 401 })),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "wrong-token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "access token was rejected",
  );
  expect(screen.queryByRole("button", { name: "Lock workspace" })).toBeNull();
  expect(
    (
      screen.getByRole("button", {
        name: "Generate preview",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

it("submits paper, guides, page numbers and the selected render seed", async () => {
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/v1/profiles") return Response.json([]);
    if (path === "/v1/documents") return Response.json({ id: "doc" });
    if (path === "/v1/render-jobs") {
      expect(JSON.parse(String(init?.body)).style).toMatchObject({
        paperColor: "#fffdf7",
        marginLine: true,
        pageNumbers: true,
        seed: 123,
      });
      return Response.json({ id: "job" });
    }
    return Response.json({ state: "failed" });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("button", { name: "Lock workspace" });
  fireEvent.change(screen.getByLabelText("Paper color"), {
    target: { value: "#fffdf7" },
  });
  fireEvent.click(screen.getByLabelText("Margin guide"));
  fireEvent.click(screen.getByLabelText("Page numbers"));
  fireEvent.change(screen.getByLabelText("Variation seed"), {
    target: { value: "123" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "The render did not complete",
  );
});

it("shows the safe job reference for a failed captured-font render", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/v1/profiles") {
        return Response.json([
          { id: "synthetic-profile", name: "Sample profile", state: "ready" },
        ]);
      }
      if (path === "/v1/documents") return Response.json({ id: "doc" });
      if (path === "/v1/render-jobs")
        return Response.json({ id: "render-ref" });
      return Response.json({
        id: "render-ref",
        state: "failed",
        error: "invalid_font",
      });
    }),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("option", { name: "Sample profile" });
  fireEvent.change(screen.getByLabelText("Handwriting"), {
    target: { value: "synthetic-profile" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  const message = (await screen.findByRole("alert")).textContent;
  expect(message).toContain("saved handwriting font");
  expect(message).toContain("render-ref");
  expect(message).toContain("invalid_font");
});

it("keeps edits and newer imports when an older file read finishes late", async () => {
  render(<App />);
  const text = screen.getByLabelText("Note text") as HTMLTextAreaElement;
  const control = screen.getByLabelText("Import UTF-8 text");
  let finish: (bytes: ArrayBuffer) => void = () => {};
  const slow = () =>
    new Promise<ArrayBuffer>((resolve) => {
      finish = resolve;
    });
  const upload = (name: string, arrayBuffer: () => Promise<ArrayBuffer>) =>
    fireEvent.change(control, {
      target: { files: [{ name, size: 12, arrayBuffer }] },
    });
  const bytes = (value: string) => new TextEncoder().encode(value).buffer;
  upload("older.txt", slow);
  fireEvent.change(text, { target: { value: "Typed right now" } });
  await act(async () => finish(bytes("Old file")));
  expect(text.value).toBe("Typed right now");

  upload("another-old.txt", slow);
  upload("latest.txt", async () => bytes("Latest file"));
  await waitFor(() => expect(text.value).toBe("Latest file"));
  await act(async () => finish(bytes("Stale again")));
  expect(text.value).toBe("Latest file");
});

it("reuses the render request after losing the submission response", async () => {
  const submissions: [string | null, string][] = [];
  let documents = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/v1/profiles") return Response.json([]);
      if (path === "/v1/documents")
        return Response.json({ id: "doc-" + ++documents });
      if (path === "/v1/render-jobs") {
        submissions.push([
          new Headers(init?.headers).get("idempotency-key"),
          String(init?.body),
        ]);
        if (submissions.length === 1)
          throw new TypeError("Connection interrupted");
        return Response.json({ id: "job" });
      }
      return Response.json({ id: "job", state: "failed" });
    }),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("button", { name: "Lock workspace" });
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Connection interrupted",
  );
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  await waitFor(() => expect(submissions).toHaveLength(2));
  expect(submissions[1]).toEqual(submissions[0]);
  expect(documents).toBe(1);
});

it("retries a failed preview page without submitting another render", async () => {
  let previews = 0;
  let submissions = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/v1/profiles") return Response.json([]);
      if (path === "/v1/documents") return Response.json({ id: "doc" });
      if (path === "/v1/render-jobs") {
        submissions++;
        return Response.json({ id: "job" });
      }
      if (path === "/v1/jobs/job")
        return Response.json({ id: "job", state: "succeeded", pageCount: 1 });
      if (++previews === 1) return new Response(null, { status: 503 });
      return new Response(new Blob(["image"]));
    }),
  );
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:preview",
    revokeObjectURL: vi.fn(),
  });
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("button", { name: "Lock workspace" });
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Retry page preview" }),
  );
  expect(
    await screen.findByRole("img", { name: "Rendered page 1" }),
  ).toBeTruthy();
  expect(submissions).toBe(1);
});

it("returns the caret to the note after inserting a page break", () => {
  render(<App />);
  const text = screen.getByLabelText("Note text") as HTMLTextAreaElement;
  fireEvent.change(text, { target: { value: "FirstSecond" } });
  text.setSelectionRange(5, 5);
  const button = screen.getByRole("button", { name: "Insert page break" });
  button.focus();
  fireEvent.click(button);
  expect(text.value).toBe("First\n--- page break ---\nSecond");
  expect(document.activeElement).toBe(text);
  expect(text.selectionStart).toBe(text.value.indexOf("Second"));
});

it("provides keyboard shortcuts to the notebook and print preview regions", () => {
  render(<App />);
  for (const [link, region] of [
    ["Skip to notebook", "Notebook"],
    ["Skip to print preview", "Print preview"],
  ]) {
    const shortcut = screen.getByRole("link", { name: link });
    fireEvent.click(shortcut);
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: region }),
    );
  }
});

it("resumes a capture already queued when the workspace was unlocked", async () => {
  const pending = {
    id: "resume",
    name: "Resumable",
    previousId: null,
    state: "queued",
    report: null,
    error: null,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/v1/profiles") return Response.json([pending]);
      if (path === "/v1/profiles/resume")
        return Response.json({ ...pending, state: "ready" });
      return new Response(null, { status: 404 });
    }),
  );
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("option", { name: /Resumable/ });
  fireEvent.change(screen.getByLabelText("Profile version"), {
    target: { value: "resume" },
  });
  expect(
    await screen.findByRole("button", { name: "Use this profile" }),
  ).toBeTruthy();
});

it("jumps to a page directly while keeping the same render job", async () => {
  const fetcher = vi.fn(async (path: string) => {
    if (path === "/v1/profiles") return Response.json([]);
    if (path === "/v1/documents") return Response.json({ id: "doc" });
    if (path === "/v1/render-jobs") return Response.json({ id: "job" });
    if (path === "/v1/jobs/job")
      return Response.json({ id: "job", state: "succeeded", pageCount: 5 });
    return new Response(new Blob(["image"]));
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:preview",
    revokeObjectURL: vi.fn(),
  });
  render(<App />);
  fireEvent.change(screen.getByLabelText("Local access token"), {
    target: { value: "token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Unlock workspace" }));
  await screen.findByRole("button", { name: "Lock workspace" });
  fireEvent.click(screen.getByRole("button", { name: "Generate preview" }));
  fireEvent.change(await screen.findByLabelText("Preview page"), {
    target: { value: "5" },
  });
  expect(
    await screen.findByRole("img", { name: "Rendered page 5" }),
  ).toBeTruthy();
  expect(
    fetcher.mock.calls.filter(([url]) => url === "/v1/render-jobs"),
  ).toHaveLength(1);
});
