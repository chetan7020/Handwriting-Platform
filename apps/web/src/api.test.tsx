import { createHash, webcrypto } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { verifiedPdf } from "./api";

const pdf = "%PDF-1.7\nsynthetic";
const digest = createHash("sha256").update(pdf).digest("hex");
const response = (body: string) =>
  new Response(body, { headers: { "content-type": "application/pdf" } });

afterEach(() => vi.unstubAllGlobals());

it("accepts an export only when the bytes match the rendered revision", async () => {
  vi.stubGlobal("crypto", webcrypto);
  expect((await verifiedPdf(response(pdf), digest)).type).toBe(
    "application/pdf",
  );
  await expect(
    verifiedPdf(response("%PDF-1.7\naltered"), digest),
  ).rejects.toThrow(/match/);
});

it("rejects a missing digest or non-PDF response", async () => {
  vi.stubGlobal("crypto", webcrypto);
  await expect(verifiedPdf(response(pdf), undefined)).rejects.toThrow(
    /checksum/,
  );
  await expect(verifiedPdf(response("wrong"), digest)).rejects.toThrow(
    /valid PDF/,
  );
});
