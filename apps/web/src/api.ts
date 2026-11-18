export type Profile = {
  id: string;
  name: string;
  state: "queued" | "running" | "ready" | "failed" | "needs_correction";
  previousId: string | null;
  error: string | null;
  report: {
    coverage: number;
    total: number;
    cells: {
      character: string;
      confidence: "clear" | "review" | "missing";
      warnings: string[];
    }[];
    corrections: { character: string; applied: boolean; warnings: string[] }[];
  } | null;
};

const messages: Record<string, string> = {
  rate_limited:
    "The workspace is handling too many requests. Wait a moment and try again.",
  queue_full:
    "Your pending job limit is reached. Wait for a job to finish and try again.",
  unauthorized:
    "The access token was rejected. Check the token and unlock again.",
  too_large: "This file exceeds the upload limit.",
  invalid_capture: "Choose a valid PNG or JPEG capture.",
  recapture_required:
    "Capture the full sheet again with all four markers visible.",
  profile_not_ready: "This profile is still processing or needs a correction.",
};

export async function request(
  token: string,
  route: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  const response = await fetch("/v1" + route, { ...init, headers });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { code?: string };
    throw new Error(
      messages[body.code ?? ""] ??
        "The local workspace could not complete the request. Try again.",
    );
  }
  return response;
}

export async function json<T>(
  token: string,
  route: string,
  init?: RequestInit,
): Promise<T> {
  return (await request(token, route, init)).json() as Promise<T>;
}

export function payload(
  value: unknown,
  extra: Record<string, string> = {},
): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...extra },
    body: JSON.stringify(value),
  };
}

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function verifiedPdf(
  response: Response,
  expected: string | undefined,
) {
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error("The render did not provide a PDF checksum.");
  }
  if (!crypto.subtle)
    throw new Error(
      "PDF verification requires a trusted local or HTTPS origin.",
    );
  const limit = 32 * 1024 * 1024;
  if (Number(response.headers.get("content-length")) > limit) {
    throw new Error("The PDF exceeds the download limit.");
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > limit)
    throw new Error("The PDF exceeds the download limit.");
  const signature = new TextDecoder().decode(bytes.slice(0, 5));
  if (signature !== "%PDF-") throw new Error("The export is not a valid PDF.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (hex !== expected)
    throw new Error(
      "The PDF does not match this preview. Generate the preview again.",
    );
  return new Blob([bytes], { type: "application/pdf" });
}
