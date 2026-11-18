import { describe, expect, it } from "vitest";
import { LocalAccess } from "./access.js";

const alice = "alice_".repeat(8);
const bob = "bob_".repeat(8);
const configured = JSON.stringify({ alice, bob });

describe("M6 private request admission", () => {
  it("maps only configured tokens and rejects an unusable token configuration", () => {
    const access = new LocalAccess(configured);
    expect(access.authenticate(`Bearer ${alice}`)).toBe("alice");
    expect(access.authenticate(`Bearer ${bob}`)).toBe("bob");
    expect(access.authenticate("Bearer unknown")).toBeUndefined();
    expect(
      () => new LocalAccess(JSON.stringify({ alice: "a ".repeat(32) })),
    ).toThrow();
  });

  it("bounds simultaneous image requests globally and releases capacity once", () => {
    const access = new LocalAccess(configured, {
      requests: 30,
      perOwner: 4,
      images: 1,
    });
    const first = access.admit("alice", true);
    expect(first.allowed).toBe(true);
    if (!first.allowed) throw new Error("test setup rejected");
    expect(access.admit("bob", true)).toEqual({
      allowed: false,
      retryAfter: 1,
    });
    first.release();
    first.release();
    const next = access.admit("bob", true);
    expect(next.allowed).toBe(true);
    expect(access.admit("alice", true)).toEqual({
      allowed: false,
      retryAfter: 1,
    });
  });

  it("limits bursts per owner and refreshes the window independently", () => {
    let now = 0;
    const access = new LocalAccess(
      configured,
      { requests: 2, perOwner: 1, images: 1 },
      () => now,
    );
    const first = access.admit("alice", false);
    if (!first.allowed) throw new Error("test setup rejected");
    expect(access.admit("alice", false)).toEqual({
      allowed: false,
      retryAfter: 1,
    });
    first.release();
    const second = access.admit("alice", false);
    if (!second.allowed) throw new Error("test setup rejected");
    second.release();
    expect(access.admit("alice", false)).toEqual({
      allowed: false,
      retryAfter: 60,
    });
    expect(access.admit("bob", false).allowed).toBe(true);
    now = 60_000;
    expect(access.admit("alice", false).allowed).toBe(true);
  });
});
